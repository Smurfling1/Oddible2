// Brings a purchase over to a new device, or back after the browser's data was cleared, with the code from the thank-you page
import { restore, validPlayerId, storeOpen, allowed } from "../../../../lib/lastlightStore";
export const runtime = "nodejs";

export async function POST(req) {
  let body = {};
  try { body = await req.json(); } catch { return Response.json({ error: "bad request" }, { status: 400 }); }
  if (!validPlayerId(body?.playerId)) return Response.json({ error: "unknown player" }, { status: 400 });
  if (!storeOpen(req)) return Response.json({ error: "store not open yet" }, { status: 503 });
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  try {
    if (!(await allowed(ip, "restore", 8, 600))) return Response.json({ error: "Too many tries - wait 10 minutes" }, { status: 429 });
    const r = await restore(body.playerId, body.code);
    return Response.json(r, { status: r.error ? 404 : 200 });
  } catch {
    return Response.json({ error: "store unavailable" }, { status: 503 });
  }
}
