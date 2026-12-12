import {
  PASSPHRASE_MIN_CHARS,
  PIN_MIN_DIGITS,
  type NewPassword,
  type PasswordKind,
} from "../password";

const inputClass =
  "w-full rounded-[9px] border border-rim-line-strong bg-rim-void px-3 py-2.5 text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent disabled:opacity-50";

const labelClass = "block text-[13px] font-medium text-rim-text";

/** What the person reads before choosing a password. */
export const PASSWORD_EXPLANATION =
  "You'll enter this every time you sign in. If you forget it, your recovery kit resets it.";

/**
 * One password field: the account's current password, typed once. It takes a PIN or a passphrase
 * alike, so its label names both.
 */
export function PasswordInput({
  label,
  value,
  onChange,
  disabled,
  autoFocus,
  autoComplete = "current-password",
  invalid,
  describedBy,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
  /** Marks the field as refused, with `describedBy` naming the text that says why. */
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <label className={labelClass}>
      {label}
      <input
        type="password"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        className={`mt-1.5 ${inputClass}`}
      />
    </label>
  );
}

/**
 * Choosing a new password: a PIN of at least 6 digits or a passphrase of at least 12
 * characters, typed twice, with what it is for. `problem` is shown under the fields.
 */
export function NewPasswordFields({
  value,
  onChange,
  problem,
  disabled,
  label = "Password",
}: {
  value: NewPassword;
  onChange: (value: NewPassword) => void;
  problem?: string | null;
  disabled?: boolean;
  label?: string;
}) {
  const pin = value.kind === "pin";

  function choose(kind: PasswordKind) {
    onChange({ kind, password: "", repeat: "" });
  }

  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className={labelClass}>{label}</legend>
      <p className="text-xs text-rim-text-muted">{PASSWORD_EXPLANATION}</p>
      <p className="text-xs text-rim-text-muted">
        {pin
          ? `At least ${PIN_MIN_DIGITS} digits.`
          : `At least ${PASSPHRASE_MIN_CHARS} characters.`}
      </p>
      <input
        type="password"
        aria-label={pin ? "PIN" : "Passphrase"}
        placeholder={pin ? "PIN" : "Passphrase"}
        inputMode={pin ? "numeric" : undefined}
        autoComplete="new-password"
        value={value.password}
        onChange={(e) => onChange({ ...value, password: e.currentTarget.value })}
        className={inputClass}
      />
      <input
        type="password"
        aria-label={pin ? "PIN again" : "Passphrase again"}
        placeholder={pin ? "PIN again" : "Passphrase again"}
        inputMode={pin ? "numeric" : undefined}
        autoComplete="new-password"
        value={value.repeat}
        onChange={(e) => onChange({ ...value, repeat: e.currentTarget.value })}
        className={inputClass}
      />
      <button
        type="button"
        onClick={() => choose(pin ? "passphrase" : "pin")}
        className="rounded text-xs text-rim-accent underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
      >
        {pin ? "Use a passphrase instead" : "Use a PIN instead"}
      </button>
      {problem && <p className="text-xs text-rim-danger">{problem}</p>}
    </fieldset>
  );
}

/** "Keep me signed in on this device". */
export function KeepSignedInCheckbox({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-[13px] text-rim-text-muted">
      <input
        type="checkbox"
        className="h-4 w-4 accent-rim-accent-strong"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      Keep me signed in on this device
    </label>
  );
}
