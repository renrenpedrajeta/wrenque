import { XIcon } from "@/app/wrenque/components/icons";

export default function RemoveIconButton({
  label,
  title = "Remove",
  onClick,
  disabled = false,
}: {
  label: string;
  title?: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="wq-btn wq-btn-ghost h-8 w-8 min-h-8 min-w-8 shrink-0 self-center p-0 text-wq-ink-mute"
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      <XIcon className="h-4 w-4" />
    </button>
  );
}
