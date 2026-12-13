import "server-only";

import { headers } from "next/headers";

export function canonicalAppBaseUrl() {
  const raw = process.env.APP_BASE_URL?.trim();
  if (!raw) throw new Error("Application base URL is not configured.");
  const url = new URL(raw);
  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !localHttp) throw new Error("Secure application URL required.");
  return url.toString().replace(/\/$/, "");
}

export async function assertSameOriginServerAction() {
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  const forwardedHost = requestHeaders.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || requestHeaders.get("host");
  if (!origin || !host) throw new Error("Request origin could not be verified.");
  let parsedOrigin: URL;
  try { parsedOrigin = new URL(origin); } catch { throw new Error("Request origin could not be verified."); }
  if (parsedOrigin.host.toLowerCase() !== host.toLowerCase()) {
    throw new Error("Cross-origin request rejected.");
  }
  if (process.env.NODE_ENV === "production" && parsedOrigin.protocol !== "https:") {
    throw new Error("Secure origin required.");
  }
}

export const secureHttpOnlyCookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};
