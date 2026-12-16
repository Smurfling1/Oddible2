// The game asks: what does this player own? (answered from the server's records, never from the game)
import { owned, validPlayerId } from "../../../../lib/lastlightStore";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req) {
  const playerId = new URL(req.url).searchParams.get("playerId");
  if (!validPlayerId(playerId)) return Response.json({ owned: [] }, { status: 400 });
  try {
    return Response.json({ owned: await owned(playerId) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ owned: [], error: "store unavailable" }, { status: 503 });
  }
}
