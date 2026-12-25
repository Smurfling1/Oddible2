// Accounts and cloud saves for LAST LIGHT (see lib/lastlightSave.js).
// With an email: signup, login, reset, remove. With the token a signed-in device holds: check, save, logout.
import { allowed, databaseReady } from "../../../../lib/lastlightStore";
import { after } from "next/server";
import { welcome } from "../../../../lib/lastlightMail";
import { cleanEmail, emailId, weak, goodSave, validToken, signup, login, reset, removeAccount, whose, logout, load, save } from "../../../../lib/lastlightSave";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const say = (o, status) => Response.json(o, { status: status || (o.error ? 400 : 200), headers: { "Cache-Control": "no-store" } });
const SLOW = { error: "Too many tries - wait 10 minutes" };

export async function POST(req) {
  const text = await req.text().catch(() => "");
  if (text.length > 16000) return say({ error: "That save is too big" }, 413);
  let b; try { b = JSON.parse(text); } catch { b = null; }
  if (!b || typeof b !== "object") return say({ error: "bad request" });
  if (!databaseReady()) return say({ error: "Accounts aren't available right now" }, 503);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  try {
    if (["signup", "login", "reset", "remove"].includes(b.action)) {
      const email = cleanEmail(b.email);
      if (!email) return say({ error: "That email doesn't look right" });
      // by connection (somebody trying many accounts) and by account (many connections trying one)
      if (!(await allowed(ip, "acct", 30, 600)) || !(await allowed(emailId(email).slice(0, 32), "acct1", 10, 600))) return say(SLOW, 429);
      if (b.action === "login") return say(await login(email, b.password));
      if (b.action === "remove") return say(await removeAccount(email, b.password));
      const bad = weak(b.password, email);
      if (bad) return say({ error: bad });
      if (b.action === "reset") return say(await reset(email, b.code, b.password));
      if (!goodSave(b.data)) return say({ error: "This device's save is damaged" });
      if (!(await allowed(ip, "acctnew", 10, 3600))) return say(SLOW, 429);
      const made = await signup(email, b.password, b.data);
      if (made.ok) after(() => welcome(email));      // sent once the answer has gone back, so a slow mail service never holds up the game
      return say(made);
    }
    if (!validToken(b.token)) return say({ error: "Please sign in again", out: true }, 401);
    if (b.action === "logout") return say(await logout(b.token));
    const id = await whose(b.token);
    if (!id) return say({ error: "Please sign in again", out: true }, 401);
    if (!(await allowed(id, "cloud", 60, 600))) return say(SLOW, 429);
    let r = null;
    if (b.action === "check") { r = await load(id); if (r) r = r.rev === b.rev ? { ok: true, rev: r.rev } : { ...r, behind: true }; }
    else if (b.action === "save") {
      if (!goodSave(b.data) || !Number.isSafeInteger(b.rev) || b.rev < 1 || typeof b.n !== "string" || !/^[a-z0-9]{8,32}$/.test(b.n)) return say({ error: "That save is damaged" });
      r = await save(id, b.rev, b.data, b.n);
    } else return say({ error: "bad request" });
    return say(r || { error: "This account's save is missing" });
  } catch {
    return say({ error: "Accounts aren't available right now" }, 503);
  }
}
