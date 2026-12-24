// The game asks: what has this player paid for? (answered from the server's records, never from the game)
import { purchases, validPlayerId, storeOpen, CATALOG } from "../../../../lib/lastlightStore";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const H = { headers: { "Cache-Control": "no-store" } };

export async function GET(req) {
  const playerId = new URL(req.url).searchParams.get("playerId");
  if (!validPlayerId(playerId)) return Response.json({ owned: [], purchases: [] }, { status: 400 });
  if (!storeOpen(req)) return Response.json({ owned: [], purchases: [], packs: [], storeOpen: false }, H);
  try {
    const packs = Object.entries(CATALOG).map(([sku, p]) => ({ sku, gold: p.gold, price: `£${(p.pence / 100).toFixed(2)}` }));
    return Response.json({ owned: [], purchases: await purchases(playerId), packs, storeOpen: true }, H);
  } catch {
    return Response.json({ error: "store unavailable" }, { status: 503 });
  }
}
