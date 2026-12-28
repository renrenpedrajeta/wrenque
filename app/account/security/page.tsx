import { redirect } from "next/navigation";
import { requireActiveAccount } from "@/app/wrenque/server/venue-access";
import { logoutAction, revokeTrustedDeviceAction } from "@/app/auth/actions";
import { hashTrustedDeviceCredential } from "@/app/wrenque/server/login-challenge";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

export default async function AccountSecurityPage() {
  let account;
  try { account = await requireActiveAccount(); }
  catch { redirect("/login"); }
  const { data: devices, error } = await account.supabase.from("trusted_devices")
    .select("id,display_label,trusted_at,expires_at,revoked_at")
    .eq("user_id", account.userId).order("trusted_at", { ascending: false });
  if (error) throw new Error("Trusted devices could not be loaded.");
  const cookieStore = await cookies();
  const currentHash = hashTrustedDeviceCredential(cookieStore.get("wq-device-credential")?.value ?? "");
  const { data: currentDevice } = currentHash
    ? await account.supabase.from("trusted_devices").select("id").eq("user_id", account.userId).eq("device_key_sha256", currentHash).maybeSingle()
    : { data: null };
  return <main className="wq-auth"><section className="wq-auth-card">
    <p className="wq-admin-eyebrow">ACCOUNT SECURITY</p><h1>Remembered devices</h1>
    <p>Device recognition only skips the email code. It does not grant access to a venue.</p>
    {!devices?.length && <p>No remembered devices are registered.</p>}
    <div className="wq-auth-form">{(devices ?? []).map((device) => {
      const active = !device.revoked_at;
      return <article key={device.id}>
        <strong>{device.display_label || "Remembered browser"}</strong>
        <p>{device.id === currentDevice?.id ? "This device" : "Other device"} · {device.revoked_at ? "Revoked" : `Trust expires ${new Date(device.expires_at).toLocaleDateString()}`}</p>
        {active && <form action={revokeTrustedDeviceAction}><input type="hidden" name="deviceId" value={device.id}/><button type="submit">Revoke device</button></form>}
      </article>;
    })}</div>
    <a href="/wrenque/settings">Back to Settings</a><form action={logoutAction}><button type="submit">Sign out</button></form>
  </section></main>;
}
