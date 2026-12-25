// The "your account is active" email for LAST LIGHT, sent through resend.com.
// It stays off until both of these are set in Vercel -> Project -> Settings -> Environment Variables (then redeploy):
//   RESEND_API_KEY      from resend.com
//   LASTLIGHT_MAIL_FROM  who it comes from, on a domain verified in Resend, e.g.  LAST LIGHT <hello@oddible.co.uk>
// It never holds a password or a recovery code: email isn't a safe place for either.
export const mailReady = () => !!(process.env.RESEND_API_KEY && process.env.LASTLIGHT_MAIL_FROM);

const TEXT = `Your LAST LIGHT account is active.

Your level, skins, Gold and records are now saved online. Sign in with this email on any phone or computer and they come with you.

Play: https://oddible.co.uk/lastlight/index.html

Keep the recovery code the game showed you somewhere safe. It's the only way back in if you forget your password, and we can't send it to you.

Didn't make this account? Somebody typed your email by mistake. You can ignore this: we won't write again.`;

const HTML = `<!doctype html><html><body style="margin:0;background:#0b0c10;padding:24px 12px;font-family:system-ui,-apple-system,Segoe UI,Arial,sans-serif;color:#f7efdf">
<div style="max-width:480px;margin:0 auto;background:#1a1c24;border-left:4px solid #e0a040;border-radius:8px;padding:28px 26px">
<div style="font-size:14px;letter-spacing:3px;color:#e0a040;font-weight:700">LAST LIGHT</div>
<h1 style="font-size:26px;margin:8px 0 14px;color:#fff">Your account is active</h1>
<p style="font-size:16px;line-height:1.5;margin:0 0 20px">Your level, skins, Gold and records are now saved online. Sign in with this email on any phone or computer and they come with you.</p>
<a href="https://oddible.co.uk/lastlight/index.html" style="display:inline-block;background:#c57a22;color:#fff;text-decoration:none;font-weight:700;padding:12px 26px;border-radius:6px">Play LAST LIGHT</a>
<p style="font-size:14px;line-height:1.5;margin:22px 0 0;color:#c9bfa9">Keep the recovery code the game showed you somewhere safe. It's the only way back in if you forget your password, and we can't send it to you.</p>
<p style="font-size:13px;line-height:1.5;margin:16px 0 0;color:#8f8878">Didn't make this account? Somebody typed your email by mistake. You can ignore this: we won't write again.</p>
</div></body></html>`;

export async function welcome(to) {
  if (!mailReady()) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.LASTLIGHT_MAIL_FROM, to: [to], subject: "Your LAST LIGHT account is active", text: TEXT, html: HTML }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) console.error("welcome email not sent:", r.status);      // never the address
    return r.ok;
  } catch { console.error("welcome email not sent"); return false; }
}
