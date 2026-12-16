export const metadata = { title: "LAST LIGHT - Purchase" };

export default async function Purchase({ searchParams }) {
  const sp = await searchParams;
  const ok = sp?.ok === "1";
  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#0b1022", color: "#fff", fontFamily: "system-ui, sans-serif", padding: 24 }}>
      <div style={{ maxWidth: 520, textAlign: "center" }}>
        <h1 style={{ fontSize: 40, margin: "0 0 12px" }}>{ok ? "Thank you!" : "Purchase cancelled"}</h1>
        <p style={{ fontSize: 18, opacity: 0.85, lineHeight: 1.5 }}>
          {ok
            ? "Your unlock is being added to your account. Go back to LAST LIGHT - it appears in the map list within a few seconds."
            : "No payment was taken. You can go back to the game any time."}
        </p>
        <a href="/lastlight" style={{ display: "inline-block", marginTop: 24, padding: "14px 28px", background: "#ffc94d", color: "#111", borderRadius: 10, fontWeight: 700, textDecoration: "none" }}>Back to LAST LIGHT</a>
      </div>
    </main>
  );
}
