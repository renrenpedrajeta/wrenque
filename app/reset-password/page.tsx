import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { resetPasswordAction } from "@/app/auth/actions";

export const dynamic="force-dynamic";

export default async function ResetPasswordPage({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
  const params=await searchParams;const store=await cookies();
  if(store.get("wq-password-reset")?.value!=="verified")redirect("/forgot-password?sent=1");
  return <main className="wq-auth"><section className="wq-auth-card"><p className="wq-admin-eyebrow">ACCOUNT RECOVERY</p><h1>Set a new password</h1><p>Use at least 15 characters. Passphrases up to 72 bytes are supported.</p>{params.error&&<p role="alert" className="wq-admin-error">{params.error}</p>}<form action={resetPasswordAction} className="wq-auth-form"><label>New password<input type="password" name="password" minLength={15} maxLength={72} autoComplete="new-password" required/></label><button>Update password</button></form></section></main>;
}
