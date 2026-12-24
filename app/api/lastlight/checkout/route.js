// The game asks for a checkout page for one Gold pack; the player pays on Stripe's own page.
import { CATALOG, validPlayerId, stripe, storeOpen, isLive, whyNot } from "../../../../lib/lastlightStore";
export const runtime = "nodejs";

const recent = new Map();

export async function POST(req) {
  let body = {};
  try { body = await req.json(); } catch { return Response.json({ error: "bad request" }, { status: 400 }); }
  const { playerId, item } = body || {};
  const entry = typeof item === "string" && Object.hasOwn(CATALOG, item) ? CATALOG[item] : null;
  if (!validPlayerId(playerId) || !entry) return Response.json({ error: "unknown item or player" }, { status: 400 });
  if (!storeOpen(req)) return Response.json({ error: "store not open yet" }, { status: 503 });

  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  const now = Date.now();
  if (now - (recent.get(ip) || 0) < 3000) return Response.json({ error: "slow down" }, { status: 429 });
  recent.set(ip, now); if (recent.size > 5000) recent.clear();

  const site = process.env.SITE_URL || "https://oddible.co.uk";
  try {
    const s = await stripe("checkout/sessions", {
      mode: "payment",
      // Stripe turns "Managed Payments" on by default for new accounts. It adds tax on top of the price and bans the terms text below.
      "managed_payments[enabled]": "false",
      "line_items[0][price_data][currency]": "gbp",
      "line_items[0][price_data][unit_amount]": String(entry.pence),
      "line_items[0][price_data][product_data][name]": `LAST LIGHT: ${entry.name}`,
      "line_items[0][price_data][product_data][description]": "In-game currency for skins, camos and emotes. Cosmetic only.",
      "line_items[0][quantity]": "1",
      client_reference_id: playerId,
      "metadata[playerId]": playerId,
      "metadata[item]": item,
      "payment_intent_data[metadata][playerId]": playerId,
      "payment_intent_data[metadata][item]": item,
      "custom_text[submit][message]": `Your Gold is added straight away. By paying you agree to that and to the [terms and refunds](${site}/lastlight/terms). Under 18? Ask a parent or guardian first.`,
      success_url: `${site}/lastlight/purchase?ok=1&s={CHECKOUT_SESSION_ID}`,
      cancel_url: `${site}/lastlight/purchase?ok=0`,
    });
    return Response.json({ url: s.url });
  } catch (e) {
    const why = whyNot(e);
    console.error("lastlight checkout:", why);
    return Response.json({ error: isLive() ? "could not start checkout" : why }, { status: 502 });
  }
}
