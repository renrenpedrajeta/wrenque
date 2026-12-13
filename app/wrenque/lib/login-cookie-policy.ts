/** The server-side user_sessions row already expires 30 days after login.
 * Persistent auth cookies use that existing cap; they never extend app access. */
export const AUTH_SESSION_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export function shouldPersistAuthCookies(preference: string | undefined) {
  // Preserve the existing persistent behavior for sessions created before
  // the Remember me preference cookie existed.
  return preference !== "0";
}

export function applyAuthCookiePersistence<Options extends { maxAge?: number; expires?: Date }>(
  options: Options,
  rememberMe: boolean,
  value: string,
): Options {
  // Supabase removes chunk cookies with maxAge=0. Do not turn those into
  // session cookies or prevent the removal from taking effect.
  if (value === "" || options.maxAge === 0) return options;

  const next = { ...options };
  if (rememberMe) {
    next.maxAge = AUTH_SESSION_COOKIE_MAX_AGE_SECONDS;
    next.expires = undefined;
    return next;
  }

  next.maxAge = undefined;
  next.expires = undefined;
  return next;
}
