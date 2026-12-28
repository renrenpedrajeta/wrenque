type IconProps = {
  className?: string;
};

function base(props: IconProps, children: React.ReactNode) {
  return (
    <svg
      className={props.className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function WrenMarkIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3 5h3.2L12 14.4 17.8 5H21l-7 16h-4L3 5z" />
    </svg>
  );
}

export function CheckCircleIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12 2.4 2.4 4.6-4.8" />
    </>
  );
}

export function PlayCircleIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 8.5v7l6-3.5-6-3.5z" />
    </>
  );
}

export function PaddleIcon(props: IconProps) {
  return base(props, <path d="M8.6 15.4c-1.7-2.1-1.8-4.6-.2-6.7l4-4.6c2-2.3 5.2-2.2 7.5.1l.7.7c2.4 2.4 2.4 5.6.1 7.6l-4.5 4c-2 1.7-4.5 1.6-6.4.2l-5 5.8a1.3 1.3 0 0 1-2-1.7z" />);
}

export function HourglassIcon(props: IconProps) {
  return base(props, <path d="M4 2h16M4 22h16M6 2v2c0 4 2.2 6.1 6 8-3.8 1.9-6 4-6 8v2m12-20v2c0 4-2.2 6.1-6 8 3.8 1.9 6 4 6 8v2" />);
}

export function ClockIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  );
}

export function CalendarIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <rect x="3.5" y="5.5" width="17" height="14" rx="2" />
      <path d="M8 3.5v4M16 3.5v4M3.5 10h17" />
    </>
  );
}

export function CourtIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <path d="M12 5.5v13M8.25 9v6M15.75 9v6" />
    </>
  );
}

export function DownloadIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <path d="M12 3.5v11" />
      <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
      <path d="M4.5 16.5v2a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2" />
    </>
  );
}

export function UserPlusIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <circle cx="10" cy="8" r="3.5" />
      <path d="M3.5 20c.8-3.2 3.2-5 6.5-5s5.7 1.8 6.5 5" />
      <path d="M18 8v6M15 11h6" />
    </>
  );
}

export function PowerIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <path d="M12 3.5v8" />
      <path d="M6.8 6a8 8 0 1 0 10.4 0" />
    </>
  );
}

export function CrownIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <path d="M4 17.5 3 7l4.6 3.6L12 5l4.4 5.6L21 7l-1 10.5H4z" />
      <path d="M5 20.5h14" />
    </>
  );
}

export function PencilIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <path d="m14.5 5.5 4 4L8 20H4v-4L14.5 5.5z" />
      <path d="m12.5 7.5 4 4" />
    </>
  );
}

export function SearchIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.4-4.4" />
    </>
  );
}

export function ArrowRightIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <path d="M4 12h16" />
      <path d="m13 6 6 6-6 6" />
    </>
  );
}

export function ArrowLeftIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <path d="M20 12H4" />
      <path d="m11 18-6-6 6-6" />
    </>
  );
}

export function PlusIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <path d="M12 5v14M5 12h14" />
    </>
  );
}

export function StarIcon({
  className,
  filled,
}: IconProps & { filled?: boolean }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.9-5.2-2.7-5.2 2.7 1-5.9L3.5 9.7l5.9-.9L12 3.5z" />
    </svg>
  );
}

export function FlagIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <path d="M5 21V4" />
      <path d="M5 4.5h12l-2.2 3L17 10.5H5" />
    </>
  );
}

export function TrophyIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <path d="M7 4h10v6a5 5 0 0 1-10 0V4z" />
      <path d="M7 5.5H4.5V9A3 3 0 0 0 7 11M17 5.5h2.5V9A3 3 0 0 1 17 11" />
      <path d="M12 15v4M9 21h6" />
    </>
  );
}

export function UsersIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <circle cx="9" cy="8" r="3.25" />
      <path d="M3.75 19.5c.7-3.1 2.8-4.75 5.5-4.75s4.8 1.65 5.5 4.75" />
      <circle cx="17.5" cy="9.5" r="2.5" />
      <path d="M15.5 14.9c2 .5 3.5 1.9 4.25 4.1" />
    </>
  );
}

export function ListIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <path d="M4 6h.01M4 12h.01M4 18h.01" />
    </>
  );
}

export function SettingsIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.09a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.09a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z" />
    </>
  );
}

export function XIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <path d="M6 6l12 12M18 6 6 18" />
    </>
  );
}

export function LockIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <rect x="5.5" y="10" width="13" height="10" rx="2" />
      <path d="M8 10V7.5a4 4 0 0 1 8 0V10" />
      <circle cx="12" cy="13.8" r="1.3" fill="currentColor" stroke="none" />
      <path d="M12 15v2.2" />
    </>
  );
}

export function LinkIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <path d="M10 13.5 8.5 15a3.2 3.2 0 0 1-4.5-4.5l3-3A3.2 3.2 0 0 1 11.5 7" />
      <path d="m14 10.5 1.5-1.5a3.2 3.2 0 0 1 4.5 4.5l-3 3A3.2 3.2 0 0 1 12.5 17" />
      <path d="m8.5 15.5 7-7" />
    </>
  );
}

export function UnlockIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <rect x="5.5" y="10" width="13" height="10" rx="2" />
      <path d="M8 10V7.5a4 4 0 0 1 7.6-1.8M17 8h2" />
    </>
  );
}

export function ChevronUpIcon({ className }: IconProps) {
  return base(
    { className },
    <path d="m6 14.5 6-6 6 6" />
  );
}

export function ChevronDownIcon({ className }: IconProps) {
  return base(
    { className },
    <path d="m6 9.5 6 6 6-6" />
  );
}

export function ScreenShareIcon({ className }: IconProps) {
  return base(
    { className },
    <>
      <rect x="3" y="4.5" width="18" height="12" rx="2" />
      <path d="M8 20.5h8M12 16.5v4" />
      <path d="M12 12.5v-5M9.5 10 12 7.5 14.5 10" />
    </>
  );
}

export function FullscreenIcon({ className }: IconProps) {
  return base(
    { className },
    <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
  );
}
