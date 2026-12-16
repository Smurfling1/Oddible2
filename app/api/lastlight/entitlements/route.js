// The game asks: what does this player own? (answered from the server's records, never from the game)
import { owned, validPlayerId, CATALOG } from "../../../../lib/lastlightStore";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req) {
  const playerId = new URL(req.url).searchParams.get("playerId");
  if (!validPlayerId(playerId)) return Response.json({ owned: [] }, { status: 400 });
  // Until payments are switched on (Stripe key + database added in Vercel), every map is free for everyone.
  const storeOpen = !!process.env.STRIPE_SECRET_KEY && !!(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL);
  if (!storeOpen) return Response.json({ owned: Object.keys(CATALOG), storeOpen: false }, { headers: { "Cache-Control": "no-store" } });
  try {
    return Response.json({ owned: await owned(playerId), storeOpen: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ owned: [], error: "store unavailable" }, { status: 503 });
  }
}
