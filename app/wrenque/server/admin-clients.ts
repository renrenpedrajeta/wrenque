import "server-only";

import { connect } from "node:net";
import { createClient } from "@supabase/supabase-js";

export function isLocalEmailTestingEnabled() {
  return process.env.NODE_ENV === "development" && process.env.WRENQUE_LOCAL_EMAIL_TESTING === "true";
}

async function sendThroughLocalSmtp(to: string, subject: string, body: string) {
  const host = process.env.WRENQUE_LOCAL_SMTP_HOST?.trim() || "127.0.0.1";
  const port = Number(process.env.WRENQUE_LOCAL_SMTP_PORT || "54325");
  const from = process.env.WRENQUE_LOCAL_EMAIL_FROM?.trim() || "wrenque-qa@localhost";
  if (!Number.isInteger(port) || port < 1 || port > 65535 || /[\r\n<>]/.test(to) || /[\r\n<>]/.test(from) || /[\r\n]/.test(subject)) {
    throw new Error("Local email test configuration is invalid.");
  }

  const socket = connect({ host, port });
  const queuedReplies: string[][] = [];
  const replyWaiters: Array<{ resolve: (lines: string[]) => void; reject: (error: Error) => void }> = [];
  let receivedLines: string[] = [];
  let fragment = "";
  const deliverReply = (lines: string[]) => {
    const waiter = replyWaiters.shift();
    if (waiter) waiter.resolve(lines);
    else queuedReplies.push(lines);
  };
  socket.on("data", (chunk) => {
    fragment += chunk.toString("utf8");
    const lines = fragment.split("\r\n");
    fragment = lines.pop() ?? "";
    for (const line of lines) {
      receivedLines.push(line);
      if (/^\d{3} /.test(line)) {
        deliverReply(receivedLines);
        receivedLines = [];
      }
    }
  });
  const rejectWaiters = (error: Error) => {
    for (const waiter of replyWaiters.splice(0)) waiter.reject(error);
  };
  socket.on("error", rejectWaiters);
  socket.on("close", () => rejectWaiters(new Error("Local email test server disconnected.")));
  socket.setTimeout(10000, () => socket.destroy(new Error("Local email test server timed out.")));

  const nextReply = () => queuedReplies.length
    ? Promise.resolve(queuedReplies.shift()!)
    : new Promise<string[]>((resolve, reject) => replyWaiters.push({ resolve, reject }));
  const expectReply = async (allowed: number[]) => {
    const lines = await nextReply();
    const code = Number(lines[0]?.slice(0, 3));
    if (!allowed.includes(code)) throw new Error(`Local email test server rejected a message (${code || "no response"}).`);
  };
  const command = async (value: string, allowed: number[]) => {
    socket.write(`${value}\r\n`);
    await expectReply(allowed);
  };

  try {
    await expectReply([220]);
    await command("EHLO wrenque.local", [250]);
    await command(`MAIL FROM:<${from}>`, [250]);
    await command(`RCPT TO:<${to}>`, [250, 251]);
    await command("DATA", [354]);
    const safeBody = body.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
    socket.write([
      `From: ${from}`, `To: ${to}`, `Subject: ${subject}`,
      "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: 8bit", "",
      safeBody, ".", "",
    ].join("\r\n"));
    await expectReply([250]);
    await command("QUIT", [221]);
  } finally {
    socket.destroy();
  }
}

export function createSupabaseServiceClient() {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) throw new Error("Server account provisioning is not configured.");
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

export async function sendInvitationEmail(to: string, link: string, venueName: string) {
  if (isLocalEmailTestingEnabled()) {
    await sendThroughLocalSmtp(to, `Invitation to manage ${venueName} on Wrenque`, `You have been invited to manage ${venueName} on Wrenque. This link expires in 48 hours and can be used once: ${link}`);
    return;
  }
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.INVITATION_FROM_EMAIL?.trim();
  if (!apiKey || !from) throw new Error("Invitation email delivery is not configured.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `Invitation to manage ${venueName} on Wrenque`,
      text: `You have been invited to manage ${venueName} on Wrenque. This link expires in 48 hours and can be used once: ${link}`,
    }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Invitation email could not be delivered.");
}

export async function sendDeviceVerificationEmail(to: string, code: string) {
  if (isLocalEmailTestingEnabled()) {
    await sendThroughLocalSmtp(to, "Your Wrenque sign-in verification code", `Your Wrenque sign-in code is ${code}. It expires in 10 minutes. If you did not try to sign in, you can ignore this email.`);
    return;
  }
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.INVITATION_FROM_EMAIL?.trim();
  if (!apiKey || !from) throw new Error("Email delivery is not configured.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [to],
      subject: "Your Wrenque sign-in verification code",
      text: `Your Wrenque sign-in code is ${code}. It expires in 10 minutes. If you did not try to sign in, you can ignore this email.`,
    }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Verification code could not be delivered.");
}
