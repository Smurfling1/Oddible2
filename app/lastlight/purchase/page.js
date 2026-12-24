import { purchase, configured } from "../../../lib/lastlightStore";
export const metadata = { title: "LAST LIGHT - Purchase", robots: { index: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default async function Purchase({ searchParams }) {
  const sp = await searchParams;
  const ok = sp?.ok === "1";
  const id = typeof sp?.s === "string" && /^cs_[A-Za-z0-9_]{10,200}$/.test(sp.s) ? sp.s : null;
  let p = null;
  if (ok && id && configured()) { try { p = await purchase(id); } catch {} }
  const waiting = ok && id && !p;
  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#0b1022", color: "#fff", fontFamily: "system-ui, sans-serif", padding: 24 }}>
      {waiting && <meta httpEquiv="refresh" content="4" />}
      <div style={{ maxWidth: 520, textAlign: "center" }}>
        <h1 style={{ fontSize: 40, margin: "0 0 12px" }}>{ok ? "Thank you!" : "Purchase cancelled"}</h1>
        <p style={{ fontSize: 18, opacity: 0.85, lineHeight: 1.5 }}>
          {!ok ? "No payment was taken. You can go back to the game any time."
            : p ? `${p.gold.toLocaleString("en-GB")} Gold is being added. Go back to the LAST LIGHT tab you left open - it shows up within a few seconds.`
            : "Confirming your payment..."}
        </p>
        {p && !p.refunded && (
          <div style={{ marginTop: 24, padding: 20, border: "1px solid #ffffff33", borderRadius: 12 }}>
            <div style={{ fontSize: 15, opacity: 0.8 }}>Your restore code - take a screenshot or write it down</div>
            <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: 3, margin: "10px 0", color: "#ffc94d", userSelect: "all" }}>{p.code}</div>
            <div style={{ fontSize: 15, opacity: 0.8, lineHeight: 1.5 }}>New phone or cleared your browser? Type it in under ARMOURY &gt; GOLD to get your Gold back. Keep it private: whoever has it can use it.</div>
          </div>
        )}
        <p style={{ marginTop: 24, fontSize: 14, opacity: 0.7 }}><a href="/lastlight/terms" style={{ color: "#fff" }}>Terms and refunds</a></p>
      </div>
    </main>
  );
}
