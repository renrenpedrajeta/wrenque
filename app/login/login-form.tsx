"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { loginAction } from "@/app/auth/actions";

function LoginSubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending}>
      {pending ? "Opening Wrenque…" : "Sign in"}
    </button>
  );
}

export function LoginForm({ next }: { next: string }) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <form action={loginAction} className="wq-auth-form">
      <input type="hidden" name="next" value={next} />
      <label htmlFor="login-email">
        Email address
        <input
          id="login-email"
          type="email"
          name="email"
          placeholder="Enter your email"
          autoComplete="username"
          required
        />
      </label>
      <label htmlFor="login-password">
        Password
        <span className="wq-password-field">
          <input
            id="login-password"
            type={showPassword ? "text" : "password"}
            name="password"
            placeholder="Enter your password"
            autoComplete="current-password"
            required
          />
          <button
            className="wq-password-toggle"
            type="button"
            onClick={() => setShowPassword((visible) => !visible)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            title={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? (
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8" />
                <path d="M9.9 5.2A10.9 10.9 0 0112 5c5 0 8.5 4.1 9.5 6.3a1.6 1.6 0 010 1.4 12.5 12.5 0 01-3.1 3.9M6.2 6.2a12.4 12.4 0 00-3.7 5.1 1.6 1.6 0 000 1.4A10.7 10.7 0 0012 19a10 10 0 004-.8" />
              </svg>
            ) : (
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M2.5 12s3.4-7 9.5-7 9.5 7 9.5 7-3.4 7-9.5 7-9.5-7-9.5-7Z" />
                <circle cx="12" cy="12" r="2.5" />
              </svg>
            )}
          </button>
        </span>
      </label>
      <div className="wq-login-options">
        <label className="wq-login-remember" htmlFor="remember-me">
          <input id="remember-me" type="checkbox" name="rememberMe" defaultChecked />
          <span>Remember me</span>
        </label>
        <a href="/forgot-password">Forgot password?</a>
      </div>
      <LoginSubmitButton />
    </form>
  );
}
