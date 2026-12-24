// Stripe calls this after a payment. Only a correctly signed event from Stripe can add or take away anything.
import { verifyStripeSignature, grant, refund, CATALOG, validPlayerId } from "../../../../lib/lastlightStore";
export const runtime = "nodejs";

export async function POST(req) {
  const payload = await req.text();   // raw body: needed to check the signature
  if (!verifyStripeSignature(payload, req.headers.get("stripe-signature"), process.env.STRIPE_WEBHOOK_SECRET))
    return new Response("bad signature", { status: 400 });

  const event = JSON.parse(payload);
  const o = event.data?.object || {};
  // an error here answers 500, and Stripe tries again later: a payment is never lost because the database blinked
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    if (o.payment_status !== "paid") return Response.json({ received: true, pending: true });
    const playerId = o.metadata?.playerId, item = o.metadata?.item;
    if (!validPlayerId(playerId) || !Object.hasOwn(CATALOG, item || "")) return Response.json({ received: true, ignored: true });
    await grant({ sessionId: o.id, playerId, item, email: o.customer_details?.email, pi: o.payment_intent });
  } else if (event.type === "charge.refunded" && o.refunded === true) {
    await refund(o.payment_intent);
  }
  return Response.json({ received: true });
}
