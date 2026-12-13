"use client";

import { useEffect, type ReactNode } from "react";

import { XIcon } from "@/app/wrenque/components/icons";

export default function Modal({
  title,
  icon,
  onClose,
  widthClassName = "max-w-md",
  children,
}: {
  title: string;
  icon?: ReactNode;
  onClose: () => void;
  widthClassName?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#14182e]/60 p-4 backdrop-blur-[2px] sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`wq-card my-8 w-full ${widthClassName} p-5 sm:p-6`}
      >
        <div className="flex items-center justify-between gap-3">
          {icon ?? <h2 className="wq-title">{title}</h2>}
          <button
            type="button"
            className="wq-btn wq-btn-ghost h-8 w-8 shrink-0 p-0"
            aria-label="Close"
            onClick={onClose}
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>
        {icon && <h2 className="wq-title mt-3">{title}</h2>}
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}