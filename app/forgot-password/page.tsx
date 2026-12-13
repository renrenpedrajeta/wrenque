import { forgotPasswordAction } from "@/app/auth/actions";

export default async function ForgotPasswordPage({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
  const params=await searchParams;
  return <main className="wq-auth"><section className="wq-auth-card"><p className="wq-admin-eyebrow">ACCOUNT RECOVERY</p><h1>Forgot password?</h1>{params.sent?<p role="status">If an account matches that address, we sent a password reset link. Check your email for next steps.</p>:<><p>Enter your account email. We’ll send a reset link if it matches a Wrenque account.</p>{params.error&&<p role="alert" className="wq-admin-error">{params.error}</p>}<form action={forgotPasswordAction} className="wq-auth-form"><label>Email<input type="email" name="email" required autoComplete="email"/></label><button>Send reset link</button></form></>}<a href="/login">Back to sign in</a></section></main>;
}
