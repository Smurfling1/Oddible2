// Is this signed-in device the owner's? The game asks before it shows its test menu. Everybody else just gets false.
import { allowed, databaseReady, redis } from "../../../../lib/lastlightStore";
import { validToken, whose } from "../../../../lib/lastlightSave";
import { nameOf } from "../../../../lib/lastlightBoard";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const OWNER = "smurfling", PIN = "ll:owner";
const say = (dev) => Response.json({ dev }, { headers: { "Cache-Control": "no-store" } });

export async function POST(req) {
  const text = await req.text().catch(() => "");
  let b; try { b = text.length < 500 ? JSON.parse(text) : null; } catch { b = null; }
  if (!b || !validToken(b.token) || !databaseReady()) return say(false);
  try {
    const id = await whose(b.token);
    if (!id || !(await allowed(id, "dev", 30, 600))) return say(false);
    const pinned = await redis("GET", PIN);
    if (pinned) return say(pinned === id);
    // Asked for the first time: the account holding the owner's username. From then on it's that account for good, so letting the
    // name go and somebody else taking it gives them nothing
    if ((await nameOf(id)).toLowerCase() !== OWNER || (await redis("GET", `ll:user:${OWNER}`)) !== id) return say(false);
    await redis("SET", PIN, id, "NX");
    return say((await redis("GET", PIN)) === id);
  } catch { return say(false); }
}
