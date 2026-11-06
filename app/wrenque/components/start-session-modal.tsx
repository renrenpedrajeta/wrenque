"use client";

import { useState } from "react";

import Modal from "@/app/wrenque/components/modal";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";

const COURT_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8];

export default function StartSessionModal({
  onClose,
}: {
  onClose: () => void;
}) {
  const { startSession } = useWrenQue();
  const [name, setName] = useState("");
  const [courts, setCourts] = useState(3);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const session = startSession({ name: name || "Evening Open Play", courtCount: courts });
    if (session) onClose();
  }

  return (
    <Modal title="Start a session" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label htmlFor="session-name" className="mb-1.5 block text-sm font-semibold text-wq-ink">
            Session name
          </label>
          <input
            id="session-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Evening Open Play"
            autoFocus
            className="w-full rounded-lg border border-wq-border-strong bg-[#fafbfe] px-3 py-2 text-sm text-wq-ink outline-none transition-colors placeholder:text-wq-ink-mute focus:border-wq-purple"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <span className="mb-1.5 block text-sm font-semibold text-wq-ink">Format</span>
            <div className="flex h-[2.375rem] items-center rounded-lg border border-wq-border-strong bg-[#fafbfe] px-3 text-sm font-medium text-wq-ink-soft">
              Doubles
            </div>
          </div>
          <div>
            <label htmlFor="session-courts" className="mb-1.5 block text-sm font-semibold text-wq-ink">
              Courts
            </label>
            <select
              id="session-courts"
              value={courts}
              onChange={(event) => setCourts(Number(event.target.value))}
              className="w-full rounded-lg border border-wq-border-strong bg-[#fafbfe] px-3 py-2 text-sm font-medium text-wq-ink outline-none transition-colors focus:border-wq-purple"
            >
              {COURT_OPTIONS.map((count) => (
                <option key={count} value={count}>
                  {count} {count === 1 ? "court" : "courts"}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-wq-border pt-4">
          <button type="button" className="wq-btn wq-btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="wq-btn wq-btn-primary">
            Start session
          </button>
        </div>
      </form>
    </Modal>
  );
}