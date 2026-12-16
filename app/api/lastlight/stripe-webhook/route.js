// Stripe calls this after a payment. Only a correctly signed event from Stripe can unlock anything.
import { verifyStripeSignature, grant, CATALOG, validPlayerId } from "../../../../lib/lastlightStore";
export const runtime = "nodejs";

export async function POST(req) {
  const payload = await req.text();   // raw body: needed to check the signature
  if (!verifyStripeSignature(payload, req.headers.get("stripe-signature"), process.env.STRIPE_WEBHOOK_SECRET))
    return new Response("bad signature", { status: 400 });

  const event = JSON.parse(payload);
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const s = event.data.object;
    if (s.payment_status !== "paid") return Response.json({ received: true, pending: true });
    const playerId = s.metadata?.playerId || s.client_reference_id;
    const item = s.metadata?.item;
    if (!validPlayerId(playerId) || !CATALOG[item]) return Response.json({ received: true, ignored: true });
    await grant(playerId, item, s.id, s.customer_details?.email);
  }
  return Response.json({ received: true });
}
