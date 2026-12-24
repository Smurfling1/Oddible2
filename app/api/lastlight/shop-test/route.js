// Opens the practice shop in this browser only, while Stripe's practice keys are in use. Does nothing once the live keys are in.
import { testCookieFor, TEST_COOKIE } from "../../../../lib/lastlightStore";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req) {
  const pass = testCookieFor(new URL(req.url).searchParams.get("code"));
  if (!pass) return new Response("Not available", { status: 404 });
  return new Response("Practice shop is open in this browser. Go to /lastlight and open ARMOURY > GOLD.", {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store",
      "Set-Cookie": `${TEST_COOKIE}=${pass}; Path=/api/lastlight; Max-Age=86400; HttpOnly; Secure; SameSite=Lax` },
  });
}
