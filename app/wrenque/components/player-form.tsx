"use client";

import { useRef, useState } from "react";

import { SkillSelect } from "@/app/wrenque/components/skill-select";
import type { SkillLevel } from "@/app/wrenque/lib/store";

export default function PlayerForm({
  initialName = "",
  initialSkill = 3,
  submitLabel,
  onCancel,
  onSubmit,
  validateName,
}: {
  initialName?: string;
  initialSkill?: SkillLevel;
  submitLabel: string;
  onCancel: () => void;
  onSubmit: (name: string, skillLevel: SkillLevel) => void;
  /* Optional extra name check run on submit (after the blank-name check).
     Returns an error message to block submission, or null to accept. */
  validateName?: (name: string) => string | null;
}) {
  const [name, setName] = useState(initialName);
  const [skillLevel, setSkillLevel] = useState<SkillLevel>(initialSkill);
  const [error, setError] = useState<string | null>(null);
  /* Blocks a rapid second submit while the first is being applied; any further
     edit re-enables the button so the form can never get stuck. */
  const submittedRef = useRef(false);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submittedRef.current) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Player name is required.");
      return;
    }
    /* Revalidate on submit, not only while typing, so a duplicate that appears
       between edits is still blocked. */
    const duplicate = validateName?.(trimmed) ?? null;
    if (duplicate) {
      setError(duplicate);
      return;
    }
    submittedRef.current = true;
    onSubmit(trimmed, skillLevel);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="player-name" className="mb-1.5 block text-sm font-semibold text-wq-ink">
          Player name
        </label>
        <input
          id="player-name"
          type="text"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            submittedRef.current = false;
            if (error) setError(null);
          }}
          placeholder="e.g. Ren"
          autoFocus
          className="w-full rounded-lg border border-wq-border-strong bg-[#fafbfe] px-3 py-2 text-sm text-wq-ink outline-none transition-colors placeholder:text-wq-ink-mute focus:border-wq-purple"
        />
      </div>

      <div>
        <span id="player-skill-label" className="mb-1.5 block text-sm font-semibold text-wq-ink">
          Skill level
        </span>
        <SkillSelect value={skillLevel} onChange={setSkillLevel} />
        <p className="mt-1.5 text-xs text-wq-ink-mute">
          Assessed by you, the organizer — pick the level that best fits the
          player.
        </p>
      </div>

      {error ? (
        <p role="alert" className="rounded-lg bg-[#fdeeee] px-3 py-2 text-sm font-medium text-[#a33a2c]">
          {error}
        </p>
      ) : null}

      <div className="flex justify-end gap-2 border-t border-wq-border pt-4">
        <button type="button" className="wq-btn wq-btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="wq-btn wq-btn-primary">
          {submitLabel}
        </button>
      </div>
    </form>
  );
}