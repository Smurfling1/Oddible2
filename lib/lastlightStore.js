// LAST LIGHT store: what can be bought, and where ownership is kept.
// Prices are NEVER sent by the game: the server picks the Stripe price for an item ID it knows.
import crypto from "node:crypto";

export const CATALOG = {
  // item id         display name             Stripe Price ID comes from this env variable
  map_lighthouse: { name: "The Lighthouse (map)", priceEnv: "STRIPE_PRICE_MAP_LIGHTHOUSE" },
};

export function validPlayerId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(id);
}

// ---------- ownership database (Upstash Redis / Vercel KV REST API) ----------
function redisEnv() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

async function redis(...cmd) {
  const env = redisEnv();
  if (!env) throw new Error("store database not configured");
  const r = await fetch(env.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`database error ${r.status}`);
  return (await r.json()).result;
}

export async function grant(playerId, item, sessionId, email) {
  // idempotent: Stripe can deliver the same webhook more than once
  const first = await redis("SET", `ll:session:${sessionId}`, JSON.stringify({ playerId, item, email, at: Date.now() }), "NX");
  await redis("SADD", `ll:owned:${playerId}`, item);
  if (email) await redis("SADD", `ll:email:${email.toLowerCase()}`, item);
  return first === "OK";
}

export async function owned(playerId) {
  const items = await redis("SMEMBERS", `ll:owned:${playerId}`);
  return Array.isArray(items) ? items.filter((i) => CATALOG[i]) : [];
}

// ---------- Stripe ----------
export async function stripe(path, form) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("payments not configured");
  const r = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || `stripe error ${r.status}`);
  return j;
}

// Verifies the Stripe-Signature header (HMAC-SHA256 of "timestamp.payload" with the webhook secret)
export function verifyStripeSignature(payload, header, secret, toleranceSec = 300) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => { const i = p.indexOf("="); return [p.slice(0, i), p.slice(i + 1)]; }));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${payload}`, "utf8").digest("hex");
  const sigs = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}
