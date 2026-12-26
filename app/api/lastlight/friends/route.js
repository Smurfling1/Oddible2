// Friends for LAST LIGHT (see lib/lastlightFriends.js). Everything needs the token of a signed-in device.
import { allowed, databaseReady } from "../../../../lib/lastlightStore";
import { validToken, whose } from "../../../../lib/lastlightSave";
import { LINKS, claim, invite, link, sync } from "../../../../lib/lastlightFriends";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const say = (o, status) => Response.json(o, { status: status || (o.error ? 400 : 200), headers: { "Cache-Control": "no-store" } });

export async function POST(req) {
  const text = await req.text().catch(() => "");
  if (text.length > 2000) return say({ error: "bad request" }, 413);
  let b; try { b = JSON.parse(text); } catch { b = null; }
  if (!b || typeof b !== "object") return say({ error: "bad request" });
  if (!databaseReady()) return say({ error: "Friends aren't available right now" }, 503);
  try {
    if (!validToken(b.token)) return say({ error: "Please sign in again", out: true }, 401);
    const id = await whose(b.token);
    if (!id) return say({ error: "Please sign in again", out: true }, 401);
    let done = {};
    if (b.action !== "sync") {
      const known = b.action === "name" || b.action === "invite" || LINKS.includes(b.action);
      if (!known) return say({ error: "bad request" });
      if (!(await allowed(id, "fr", 40, 600)) || (b.action === "name" && !(await allowed(id, "frname", 8, 86400)))) return say({ error: "Too many tries - wait a bit" }, 429);
      done = b.action === "name" ? await claim(id, b.name) : b.action === "invite" ? await invite(id, b.name, b.code, b.map) : await link(id, b.action, b.name);
    } else if (!(await allowed(id, "frsync", 120, 600))) return say({ error: "Too many tries - wait a bit" }, 429);
    // every answer carries the whole list, so the game is never a step behind
    return say({ ...(await sync(id, b)), say: done.say || "", problem: done.error || "" });
  } catch {
    return say({ error: "Friends aren't available right now" }, 503);
  }
}
