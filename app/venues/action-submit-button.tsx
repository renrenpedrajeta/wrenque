"use client";

import { useFormStatus } from "react-dom";

export function ActionSubmitButton({ children, pendingLabel, secondary = false }: {
  children: React.ReactNode;
  pendingLabel: string;
  secondary?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={secondary ? "wq-venue-secondary" : undefined}>
      {pending ? pendingLabel : children}
    </button>
  );
}
