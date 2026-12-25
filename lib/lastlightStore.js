// LAST LIGHT store: what can be bought, and where ownership is kept.
// Prices are NEVER sent by the game: the server picks the Stripe price for an item ID it knows.
import crypto from "node:crypto";

// Cosmetic Gold only: every map is free. Amounts in pence. Changing a price here is all it takes.
export const CATALOG = {
  gold_100: { name: "100 Gold", gold: 100, pence: 99 },
  gold_550: { name: "550 Gold", gold: 550, pence: 499 },
  gold_1200: { name: "1,200 Gold", gold: 1200, pence: 999 },
};

// Everything it needs: Stripe's key, the webhook's secret, and the database
export const configured = () => !!process.env.STRIPE_SECRET_KEY && !!process.env.STRIPE_WEBHOOK_SECRET && !!redisEnv();
export const isLive = () => /^(sk|rk)_live_/.test((process.env.STRIPE_SECRET_KEY || "").trim());

// With Stripe's practice keys the shop stays shut for players: practice cards are free, so that would be free Gold.
// It opens only in a browser that has visited /api/lastlight/shop-test?code=<SHOP_TEST_CODE from Vercel>.
const testPass = () => crypto.createHmac("sha256", process.env.STRIPE_WEBHOOK_SECRET || "").update("shop-test:" + (process.env.SHOP_TEST_CODE || "")).digest("hex");
export const TEST_COOKIE = "ll_shop_test";
export function testCookieFor(code) {
  const want = process.env.SHOP_TEST_CODE;
  if (!configured() || isLive() || !want || want.length < 6 || typeof code !== "string") return null;
  const h = (x) => crypto.createHash("sha256").update(x).digest();
  return crypto.timingSafeEqual(h(code), h(want)) ? testPass() : null;
}
export function storeOpen(req) {
  if (!configured()) return false;
  if (isLive()) return true;
  if (!process.env.SHOP_TEST_CODE) return false;
  const c = (req?.headers?.get("cookie") || "").split(/;\s*/).find((x) => x.startsWith(TEST_COOKIE + "="));
  return !!c && c.slice(TEST_COOKIE.length + 1) === testPass();
}

export function validPlayerId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(id);
}

// ---------- ownership database (Upstash Redis / Vercel KV REST API) ----------
function redisEnv() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

export const databaseReady = () => !!redisEnv();
export async function redis(...cmd) {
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

// A purchase is one record, kept under Stripe's own id for it:
//   ll:buy:<session>        { item, gold, playerId, email, code, at, pi, moves, refunded }
//   ll:buys:<playerId>      the set of sessions belonging to that player
//   ll:restore:<code>       code -> session, to bring a purchase over to a new device or a cleared browser
//   ll:pi:<payment intent>  payment -> session, for refunds
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I
function newCode() {
  const b = crypto.randomBytes(12);
  const c = Array.from(b, (x) => CODE_LETTERS[x % CODE_LETTERS.length]).join("");
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8, 12)}`;
}
export const MAX_MOVES = 3;

export async function purchase(sessionId) {
  const raw = await redis("GET", `ll:buy:${sessionId}`);
  return raw ? JSON.parse(raw) : null;
}

export async function grant({ sessionId, playerId, item, email, pi }) {
  const entry = CATALOG[item];
  if (!entry) return null;
  const rec = { item, gold: entry.gold, playerId, email: email || null, code: newCode(), at: Date.now(), pi: pi || null, moves: 0, refunded: false };
  // Stripe can deliver the same event more than once: the first one makes the record, the rest only finish the job
  const first = await redis("SET", `ll:buy:${sessionId}`, JSON.stringify(rec), "NX");
  const kept = first === "OK" ? rec : await purchase(sessionId);
  await redis("SET", `ll:restore:${kept.code}`, sessionId);
  if (kept.pi) await redis("SET", `ll:pi:${kept.pi}`, sessionId);
  await redis("SADD", `ll:buys:${kept.playerId}`, sessionId);
  return kept;
}

// What the game may add to this player's Gold. It remembers which ids it has already added.
export async function purchases(playerId) {
  const ids = await redis("SMEMBERS", `ll:buys:${playerId}`);
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const raws = await redis("MGET", ...ids.map((i) => `ll:buy:${i}`));
  const live = isLive();
  const out = [];
  raws.forEach((r, i) => {
    if (!r || (live && ids[i].startsWith("cs_test_"))) return;      // practice purchases stop counting once it's real
    const p = JSON.parse(r);
    if (!p.refunded && p.playerId === playerId) out.push({ id: shortId(ids[i]), gold: p.gold });
  });
  return out;
}
// The game never needs Stripe's full id
export const shortId = (sessionId) => crypto.createHash("sha256").update(sessionId).digest("hex").slice(0, 16);

export async function restore(playerId, code) {
  const clean = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length !== 12) return { error: "That code doesn't look right" };
  const sessionId = await redis("GET", `ll:restore:${clean.slice(0, 4)}-${clean.slice(4, 8)}-${clean.slice(8)}`);
  const p = sessionId ? await purchase(sessionId) : null;
  if (!p || p.refunded || (isLive() && sessionId.startsWith("cs_test_"))) return { error: "No purchase with that code" };
  if (p.playerId === playerId) return { ok: true, gold: p.gold };
  if (p.moves >= MAX_MOVES) return { error: "That purchase has been moved too many times" };
  const old = p.playerId;
  p.playerId = playerId; p.moves += 1;
  await redis("SET", `ll:buy:${sessionId}`, JSON.stringify(p));
  await redis("SADD", `ll:buys:${playerId}`, sessionId);
  await redis("SREM", `ll:buys:${old}`, sessionId);
  return { ok: true, gold: p.gold };
}

export async function refund(pi) {
  const sessionId = pi ? await redis("GET", `ll:pi:${pi}`) : null;
  const p = sessionId ? await purchase(sessionId) : null;
  if (!p) return false;
  p.refunded = true;
  await redis("SET", `ll:buy:${sessionId}`, JSON.stringify(p));
  return true;
}

// A few tries a minute per connection, so nobody can sit and guess codes
export async function allowed(ip, what, max, seconds) {
  const k = `ll:rate:${what}:${ip || "unknown"}`;
  const n = await redis("INCR", k);
  if (n === 1) await redis("EXPIRE", k, seconds);
  return n <= max;
}

// ---------- Stripe ----------
export async function stripe(path, form) {
  const key = (process.env.STRIPE_SECRET_KEY || "").trim();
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

// Why a payment page would not open, in plain words for the owner while testing. Never includes any part of a key.
export function whyNot(e) {
  const key = (process.env.STRIPE_SECRET_KEY || "").trim();
  if (/^pk_/.test(key)) return "STRIPE_SECRET_KEY holds the publishable key (pk_), it needs the secret one (sk_test_)";
  if (/^whsec_/.test(key)) return "STRIPE_SECRET_KEY holds the webhook secret, it needs the secret key (sk_test_)";
  if (!/^(sk|rk)_test_/.test(key)) return "STRIPE_SECRET_KEY does not start with sk_test_";
  const m = String(e?.message || "unknown");
  if (/api key/i.test(m)) return "Stripe does not accept STRIPE_SECRET_KEY, copy it again";
  return m.replace(/(sk|rk|pk|whsec)_\S+/g, "(key)").slice(0, 160);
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
