import styles from "./setting-switch.module.css";

type SettingSwitchProps = {
  label: string;
  checked: boolean;
  disabled?: boolean;
  showLabel?: boolean;
  onChange: (checked: boolean) => void;
};

export default function SettingSwitch({ label, checked, disabled, showLabel, onChange }: SettingSwitchProps) {
  return (
    <label className={styles.control}>
      {showLabel && <span>{label}</span>}
      <span className={styles.state} aria-hidden="true">{checked ? "On" : "Off"}</span>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <span className={styles.track} aria-hidden="true" />
    </label>
  );
}
