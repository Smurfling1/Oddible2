export const metadata = { title: "LAST LIGHT - Terms and refunds" };
export const dynamic = "force-dynamic";
const H = ({ children }) => <h2 style={{ fontSize: 22, margin: "28px 0 8px" }}>{children}</h2>;

export default function Terms() {
  const mail = process.env.SUPPORT_EMAIL, seller = process.env.SELLER_NAME;
  return (
    <main style={{ minHeight: "100vh", background: "#0b1022", color: "#fff", fontFamily: "system-ui, sans-serif", padding: "48px 24px" }}>
      <div style={{ maxWidth: 680, margin: "0 auto", fontSize: 17, lineHeight: 1.6, opacity: 0.92 }}>
        <h1 style={{ fontSize: 36, margin: 0 }}>LAST LIGHT: terms and refunds</h1>
        <H>What you are buying</H>
        <p>Gold is in-game currency for skins, camos and emotes in LAST LIGHT. It changes how things look and never makes you stronger. Everything else in the game, including every map, is free. Gold can also be earned by playing.</p>
        <p>Prices are in pounds sterling and are the full price: there is no subscription and nothing renews. Gold has no cash value and can't be swapped, sold or sent to other players.</p>
        <H>Getting it</H>
        <p>Gold is added to your game as soon as the payment goes through, usually within a few seconds. The thank-you page shows a restore code. Keep it: it brings your purchase back on a new device or after clearing your browser. It works up to 3 times.</p>
        <H>Refunds</H>
        <p>Gold is digital content supplied straight away. When you pay, you agree to that, and that you lose the 14-day right to cancel once it has been added. If your Gold never arrived, doesn't work as described, or was bought by mistake or by a child without permission, get in touch and we will put it right or refund you. Nothing here takes away your rights under UK consumer law.</p>
        <H>Under 18</H>
        <p>Ask a parent or guardian before buying anything.</p>
        <H>Payments and your details</H>
        <p>Payments are handled by Stripe. We never see or store your card details. We keep the pack you bought, your player ID, the email you gave Stripe and the restore code, so that we can deliver it, restore it and refund it. Those records are kept in a database in the United States.</p>
        <H>Contact</H>
        <p>{seller ? `Sold by ${seller}. ` : ""}{mail ? <>Email <a href={`mailto:${mail}`} style={{ color: "#ffc94d" }}>{mail}</a>.</> : null}</p>
      </div>
    </main>
  );
}
