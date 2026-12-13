import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { applyAuthCookiePersistence, shouldPersistAuthCookies } from "@/app/wrenque/lib/login-cookie-policy";
import { PLAYER_AUTH_COOKIE_NAME } from "@/app/player/player-auth-constants";

const REMEMBER_ME_COOKIE = "wq-remember-me";

export class BackendAuthorizationError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403 | 503,
  ) {
    super(message);
    this.name = "BackendAuthorizationError";
  }
}

function getSupabaseConfiguration() {
  const url = process.env.SUPABASE_URL?.trim();
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) {
    throw new BackendAuthorizationError("The server backend is not configured.", 503);
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new BackendAuthorizationError("The server backend configuration is invalid.", 503);
  }
  const isLocalHttp = parsed.protocol === "http:" &&
    ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !isLocalHttp) {
    throw new BackendAuthorizationError("The server backend URL must use HTTPS.", 503);
  }
  return { url: parsed.toString().replace(/\/$/, ""), publishableKey };
}

/** Create a request-scoped, cookie-backed client. No service-role key is read
 * here; database RLS remains active for all authenticated requests. */
export async function createSupabaseServerClient(options?: { rememberMe?: boolean }) {
  const { url, publishableKey } = getSupabaseConfiguration();
  const cookieStore = await cookies();
  const rememberMe = options?.rememberMe ?? shouldPersistAuthCookies(cookieStore.get(REMEMBER_ME_COOKIE)?.value);

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, {
              ...applyAuthCookiePersistence(options, rememberMe, value),
              httpOnly: true,
              secure: process.env.NODE_ENV === "production",
              sameSite: "lax",
              path: "/",
            });
          }
        } catch {
          // Server Components cannot write cookies. Auth flows must run in a
          // Route Handler/Server Action with the session-refresh proxy in place.
        }
      },
    },
  });
}

/** Player Auth uses a separate cookie namespace, so a player's OTP session
 * cannot replace or refresh the Court Owner's established admin session. */
export async function createPlayerSupabaseServerClient() {
  const { url, publishableKey } = getSupabaseConfiguration();
  const cookieStore = await cookies();
  return createServerClient(url, publishableKey, {
    cookieOptions: { name: PLAYER_AUTH_COOKIE_NAME },
    cookies: {
      getAll() { return cookieStore.getAll(); },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, {
              ...options,
              httpOnly: true,
              secure: process.env.NODE_ENV === "production",
              sameSite: "lax",
              path: "/",
            });
          }
        } catch {
          // Server Components cannot write cookies; Server Actions can.
        }
      },
    },
  });
}
