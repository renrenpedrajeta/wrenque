"use client";

import Modal from "@/app/wrenque/components/modal";

/* Decorative, intentionally non-scannable artwork for the initial UI stage. */
const QR_ART = [
  "1110101011011",
  "1010110100101",
  "1110001111101",
  "0001101000010",
  "1011010111011",
  "0110101100100",
  "1101110011010",
  "0010011101101",
  "1011101010011",
  "0100110101110",
  "1110011010101",
  "1001100111010",
  "1010111010011",
];

export default function PikolQrModal({
  courtName,
  sessionName,
  onClose,
}: {
  courtName: string;
  sessionName: string;
  onClose: () => void;
}) {
  return (
    <Modal title="Connect Umpire" onClose={onClose}>
      <div className="flex flex-col items-center text-center">
        <p className="text-sm text-wq-ink-mute">{sessionName}</p>
        <h3 className="mt-1 text-xl font-bold text-wq-ink">{courtName}</h3>

        <div
          role="img"
          aria-label="Decorative QR code placeholder. It is not scannable."
          className="relative mt-5 grid aspect-square w-56 grid-cols-[repeat(13,minmax(0,1fr))] gap-1 rounded-2xl border border-wq-border bg-white p-4 shadow-[0_12px_30px_rgb(21_27_54/0.1)]"
        >
          {QR_ART.join("").split("").map((cell, index) => (
            <span
              key={index}
              className={`rounded-[2px] ${cell === "1" ? "bg-[#24283a]" : "bg-[#f1f2f7]"}`}
            />
          ))}
          <span className="absolute inset-x-3 top-1/2 -translate-y-1/2 rounded-lg border border-wq-border bg-white/95 px-2 py-2 font-wq-mono text-[0.65rem] font-bold tracking-[0.12em] text-wq-ink shadow-sm">
            PREVIEW ONLY
          </span>
        </div>

        <p className="mt-5 text-sm font-semibold text-wq-ink">
          Scan this QR Code using Pikol Score.
        </p>
        <p className="mt-1 max-w-sm text-sm leading-relaxed text-wq-ink-soft">
          This visual is a placeholder. Scanning and umpire connection are not available yet.
        </p>

        <div className="mt-5 flex w-full justify-end border-t border-wq-border pt-4">
          <button type="button" className="wq-btn wq-btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
