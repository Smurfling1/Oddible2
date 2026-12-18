// LAST LIGHT: the game calls this every time someone opens it (once per launch / page load), and it pings you:
// "new" the first time on a device, "back" with that device's visit number after that.
// Set these in Vercel -> Project -> Settings -> Environment Variables, then redeploy:
//   (ntfy works with no setup: install the ntfy app and subscribe to the topic below)
//   DISCORD_WEBHOOK_URL  a Discord channel webhook (phone notifications through the Discord app)
//   RESEND_API_KEY + NOTIFY_EMAIL  (optional) also send an email through resend.com
export const runtime = "nodejs";

const recent = new Map(); // ip -> last time, simple spam guard

function clean(v, max) {
  return String(v ?? "").replace(/[@`<>]/g, "").replace(/[\r\n]+/g, " ").trim().slice(0, max);
}

export async function POST(req) {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  let body = {};
  try { body = await req.json(); } catch { return Response.json({ ok: false }, { status: 400 }); }
  const name = clean(body.name, 20) || "Survivor";
  const platform = clean(body.platform, 20) || "unknown";

  // Spam guard: the same player on the same device at most once every 20 seconds,
  // and no more than 10 alerts a minute from one internet connection
  const now = Date.now();
  const rkey = ip + "|" + name + "|" + platform;
  if (now - (recent.get(rkey) || 0) < 20_000) return Response.json({ ok: true, skipped: "repeat" });
  const burst = (recent.get(ip) || []).filter(t => now - t < 60_000);
  if (burst.length >= 10) return Response.json({ ok: true, skipped: "rate" });
  recent.set(rkey, now); recent.set(ip, [...burst, now]);
  if (recent.size > 5000) recent.clear();
  const kind = body.kind === "back" ? "back" : "new";
  const visits = Math.max(0, Math.min(100000, Math.floor(Number(body.visits) || 0)));
  const text = kind === "new"
    ? `🧟 New LAST LIGHT player: **${name}** (${platform})`
    : `🔦 **${name}** is back on LAST LIGHT (${platform}${visits > 1 ? `, visit #${visits}` : ""})`;

  const jobs = [];
  // Phone push through the free ntfy app (subscribe to this topic in the app)
  const topic = process.env.NTFY_TOPIC || "lastlight-68db8a7bffbb";
  jobs.push(fetch(`https://ntfy.sh/${topic}`, {
    method: "POST",
    headers: { Title: kind === "new" ? "New LAST LIGHT player" : "LAST LIGHT", Tags: "zombie", Priority: "high" },
    body: text.replace(/\*\*/g, ""),
  }));
  const hook = process.env.DISCORD_WEBHOOK_URL;
  if (hook) {
    jobs.push(fetch(hook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: text, allowed_mentions: { parse: [] } }),
    }));
  }
  const key = process.env.RESEND_API_KEY, to = process.env.NOTIFY_EMAIL;
  if (key && to) {
    jobs.push(fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "LAST LIGHT <onboarding@resend.dev>",
        to: [to],
        subject: kind === "new" ? `New player: ${name}` : `${name} is back${visits > 1 ? ` (visit #${visits})` : ""}`,
        text: text.replace(/\*\*/g, ""),
      }),
    }));
  }
  await Promise.allSettled(jobs);
  return Response.json({ ok: true, sent: jobs.length });
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type" } });
}
