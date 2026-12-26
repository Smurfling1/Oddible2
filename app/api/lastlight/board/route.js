// Leaderboards for LAST LIGHT (see lib/lastlightBoard.js).
// read: anybody, and with a signed-in device's token it also says where you are. night, range, duel: a score, which needs the token and a username.
// Every answer to a good request carries every board, so the game is never a step behind.
import { allowed, databaseReady } from "../../../../lib/lastlightStore";
import { validToken, whose } from "../../../../lib/lastlightSave";
import { boards, duel, nameOf, night, range } from "../../../../lib/lastlightBoard";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const say = (o, status) => Response.json(o, { status: status || (o.error ? 400 : 200), headers: { "Cache-Control": "no-store" } });
const SEND = { night, range, duel }, SLOW = { error: "Too many tries - wait a bit" };

export async function POST(req) {
  const text = await req.text().catch(() => "");
  if (text.length > 2000) return say({ error: "bad request" }, 413);
  let b; try { b = JSON.parse(text); } catch { b = null; }
  if (!b || typeof b !== "object") return say({ error: "bad request" });
  const send = Object.hasOwn(SEND, b.action) ? SEND[b.action] : null;
  if (!send && b.action !== "read") return say({ error: "bad request" });
  if (!databaseReady()) return say({ error: "The leaderboard isn't available right now" }, 503);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  try {
    if (!(await allowed(ip, send ? "lbsend" : "lbread", send ? 200 : 600, 600))) return say(SLOW, 429);
    const id = validToken(b.token) ? await whose(b.token) : null;
    const name = id ? await nameOf(id) : "";
    let done = {};
    if (send) {
      if (!id) return say({ error: "You need an account to be on the leaderboard. Please sign in", out: true }, 401);
      if (!(await allowed(id, "lb", 40, 600))) return say(SLOW, 429);
      if (!name) return say({ error: "Pick a username first, then your scores go on the leaderboard", noname: true });
      done = await send(id, b);
      if (done.error) return say(done);
    }
    return say({ ok: true, in: !!id, name, say: done.say || "", boards: await boards(id) });
  } catch {
    return say({ error: "The leaderboard isn't available right now" }, 503);
  }
}
