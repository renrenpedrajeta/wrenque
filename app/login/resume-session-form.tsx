"use client";

import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { resumeAuthenticatedSessionAction } from "@/app/auth/actions";

function ResumeButton() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} aria-busy={pending}>{pending ? "Opening Wrenque…" : "Continue to Wrenque"}</button>;
}

export function ResumeSessionForm({ next }: { next: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const submitted = useRef(false);
  useEffect(() => {
    if (submitted.current) return;
    submitted.current = true;
    formRef.current?.requestSubmit();
  }, []);

  return (
    <form ref={formRef} action={resumeAuthenticatedSessionAction} className="wq-auth-form">
      <input type="hidden" name="next" value={next} />
      <p role="status" aria-live="polite">Opening Wrenque…</p>
      <ResumeButton />
    </form>
  );
}
