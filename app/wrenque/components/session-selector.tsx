"use client";

import { useRouter } from "next/navigation";

import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";

export default function SessionSelector({
  basePath,
  currentId,
  ariaLabel,
}: {
  basePath: string;
  currentId: string | null;
  ariaLabel: string;
}) {
  const router = useRouter();
  const { state } = useWrenQue();
  if (state.sessions.length < 1) return null;

  return (
    <label className="flex items-center gap-2 text-xs text-wq-ink-mute">
      <span className="font-wq-mono uppercase tracking-[0.12em]">Session</span>
      <select
        className="wq-select w-auto py-1.5 text-sm"
        aria-label={ariaLabel}
        value={currentId ?? ""}
        onChange={(event) => {
          const id = event.target.value;
          router.replace(id ? `${basePath}?session=${id}` : basePath);
        }}
      >
        {state.sessions.map((session) => (
          <option key={session.id} value={session.id}>
            {session.status === "active"
              ? `${session.name} — ACTIVE`
              : `${session.name} — ENDED`}
          </option>
        ))}
      </select>
    </label>
  );
}