"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServiceClient } from "@/app/wrenque/server/admin-clients";
import { createPlayerSupabaseServerClient } from "@/app/wrenque/server/supabase";
import { assertSameOriginServerAction, secureHttpOnlyCookie } from "@/app/wrenque/server/request-security";
import { normalizePlayerEmail, playerEmailDigest, signPlayerChallenge, verifyPlayerChallenge } from "@/app/player/auth-core";
import { PLAYER_CHALLENGE_COOKIE_NAME } from "@/app/player/player-auth-constants";
import { getPlayerProfile } from "@/app/player/profile-data";
import { isPlayerProfileComplete } from "@/app/player/profile-validation";

const PLAYER_COOKIE_MAX_AGE = 10 * 60;

export type PlayerAuthState = {
  stage: "email" | "verify";
  email?: string;
  notice?: string;
  error?: string;
  attemptsLeft?: number;
};

function readChallenge(raw: string | undefined) {
  try { return verifyPlayerChallenge(raw); } catch { return null; }
}

async function setChallengeCookie(value: string) {
  const jar = await cookies();
  jar.set(PLAYER_CHALLENGE_COOKIE_NAME, value, { ...secureHttpOnlyCookie, maxAge: PLAYER_COOKIE_MAX_AGE });
}

async function clearChallengeCookie() {
  const jar = await cookies();
  jar.delete(PLAYER_CHALLENGE_COOKIE_NAME);
}

async function sendPlayerOtp(email: string, intent: string): Promise<PlayerAuthState> {
  const normalized = normalizePlayerEmail(email);
  if (!normalized) return { stage: "email", error: "Enter a valid email address." };

  try {
    const digest = playerEmailDigest(normalized);
    const service = createSupabaseServiceClient();
    const { data, error } = await service.rpc("begin_player_email_challenge", { p_email_digest: digest });
    const row = Array.isArray(data) ? data[0] : data;
    if (error || !row?.allowed || !row.challenge_id) {
      return {
        stage: intent === "resend" ? "verify" : "email",
        email: normalized,
        notice: intent === "resend"
          ? "If a code can be sent, it will arrive shortly. Wait a minute before trying again."
          : "If this address can receive a sign-in code, one will arrive shortly.",
      };
    }

    const signedChallenge = signPlayerChallenge(String(row.challenge_id), digest, normalized);
    await setChallengeCookie(signedChallenge);
    const playerAuth = await createPlayerSupabaseServerClient();
    const { error: sendError } = await playerAuth.auth.signInWithOtp({
      email: normalized,
      options: { shouldCreateUser: true },
    });
    if (sendError) {
      await clearChallengeCookie();
      return {
        stage: "email",
        error: "We could not send a code right now. Check the address or try again later.",
      };
    }
    return {
      stage: "verify",
      email: normalized,
      notice: "If this address can receive a sign-in code, one will arrive shortly.",
    };
  } catch {
    await clearChallengeCookie();
    return {
      stage: "email",
      email: normalized,
      error: "Player sign-in is temporarily unavailable. Please try again later.",
    };
  }
}

export async function playerAuthAction(_previous: PlayerAuthState, formData: FormData): Promise<PlayerAuthState> {
  await assertSameOriginServerAction();
  const intent = String(formData.get("intent") ?? "send");
  if (intent === "send" || intent === "resend") {
    return sendPlayerOtp(String(formData.get("email") ?? ""), intent);
  }
  if (intent !== "verify") return { stage: "email", error: "Please start again to request a new code." };

  const email = normalizePlayerEmail(String(formData.get("email") ?? ""));
  const code = String(formData.get("code") ?? "").trim();
  const jar = await cookies();
  const challenge = readChallenge(jar.get(PLAYER_CHALLENGE_COOKIE_NAME)?.value);
  if (!email || !challenge || email !== challenge.email) {
    return { stage: "email", error: "That code is invalid or expired. Request a new code." };
  }

  try {
    if (playerEmailDigest(email) !== challenge.digest) {
      return { stage: "email", error: "That code is invalid or expired. Request a new code." };
    }
    const service = createSupabaseServiceClient();
    const { data: attemptData, error: attemptError } = await service.rpc("begin_player_email_attempt", {
      p_challenge_id: challenge.challengeId,
      p_email_digest: challenge.digest,
    });
    const attempt = Array.isArray(attemptData) ? attemptData[0] : attemptData;
    if (attemptError || !attempt?.allowed) {
      await clearChallengeCookie();
      return { stage: "email", error: "That code is invalid or expired. Request a new code." };
    }
    if (!/^\d{6}$/.test(code)) {
      return {
        stage: "verify", email,
        error: attempt.attempts_remaining === 0
          ? "That code is incorrect. Request a new code to continue."
          : `That code is incorrect. ${attempt.attempts_remaining} attempt${attempt.attempts_remaining === 1 ? "" : "s"} remaining.`,
        attemptsLeft: Number(attempt.attempts_remaining),
      };
    }

    const playerAuth = await createPlayerSupabaseServerClient();
    const { data: verification, error: verifyError } = await playerAuth.auth.verifyOtp({
      email,
      token: code,
      type: "email",
    });
    if (verifyError || !verification.user || !verification.session ||
      verification.user.email?.toLowerCase() !== email || !verification.user.email_confirmed_at) {
      const remaining = Number(attempt.attempts_remaining ?? 0);
      return {
        stage: "verify", email,
        error: remaining === 0
          ? "That code is incorrect. Request a new code to continue."
          : `That code is incorrect or expired. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`,
        attemptsLeft: remaining,
      };
    }

    const { data: consumed, error: consumeError } = await service.rpc("consume_player_email_challenge", {
      p_challenge_id: challenge.challengeId,
      p_email_digest: challenge.digest,
    });
    if (consumeError || consumed !== true) {
      await playerAuth.auth.signOut({ scope: "local" });
      await clearChallengeCookie();
      return { stage: "email", error: "That code is invalid or expired. Request a new code." };
    }

    const { error: accountError } = await service.from("player_accounts").upsert(
      { user_id: verification.user.id }, { onConflict: "user_id", ignoreDuplicates: true },
    );
    if (accountError) {
      await playerAuth.auth.signOut({ scope: "local" });
      await clearChallengeCookie();
      return { stage: "email", error: "Player sign-in is temporarily unavailable. Please try again later." };
    }
    const { data: account, error: readError } = await service.from("player_accounts")
      .select("account_status").eq("user_id", verification.user.id).maybeSingle();
    if (readError || account?.account_status !== "active") {
      await playerAuth.auth.signOut({ scope: "local" });
      await clearChallengeCookie();
      return { stage: "email", error: "This player account cannot sign in. Contact the venue organizer." };
    }

    let destination = "/player/profile/setup";
    try {
      const profile = await getPlayerProfile(verification.user.id);
      destination = isPlayerProfileComplete(profile) ? "/player/profile" : "/player/profile/setup";
    } catch {
      destination = "/player/profile/unavailable";
    }
    await clearChallengeCookie();
    redirect(destination);
  } catch (error) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") throw error;
    return { stage: "verify", email, error: "Player sign-in is temporarily unavailable. Please try again later." };
  }
}

export async function resetPlayerChallengeAction() {
  await assertSameOriginServerAction();
  await clearChallengeCookie();
  redirect("/player/login?change=1");
}

export async function playerSignOutAction() {
  await assertSameOriginServerAction();
  const playerAuth = await createPlayerSupabaseServerClient();
  await playerAuth.auth.signOut({ scope: "local" });
  await clearChallengeCookie();
  redirect("/");
}
