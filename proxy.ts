import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { applyAuthCookiePersistence, shouldPersistAuthCookies } from "@/app/wrenque/lib/login-cookie-policy";
import { PLAYER_AUTH_COOKIE_NAME } from "@/app/player/player-auth-constants";

const REMEMBER_ME_COOKIE = "wq-remember-me";

/** Refresh cookie-backed Supabase sessions on Next.js 16 requests. Actual
 * authorization remains in each server page/action and PostgreSQL function. */
export async function proxy(request: NextRequest) {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key) return NextResponse.next({ request });

  const playerRoute = request.nextUrl.pathname === "/player" || request.nextUrl.pathname.startsWith("/player/");
  const rememberMe = playerRoute ? false : shouldPersistAuthCookies(request.cookies.get(REMEMBER_ME_COOKIE)?.value);
  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    ...(playerRoute ? { cookieOptions: { name: PLAYER_AUTH_COOKIE_NAME } } : {}),
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(cookiesToSet, cacheHeaders) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, {
            ...applyAuthCookiePersistence(options, rememberMe, value),
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/",
          });
        }
        for (const [name, value] of Object.entries(cacheHeaders ?? {})) response.headers.set(name, value);
      },
    },
  });
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
