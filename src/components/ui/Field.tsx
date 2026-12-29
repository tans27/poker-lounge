import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useLang } from "../../contexts/LanguageContext.tsx";

/** 16px text on phones, or iOS zooms into the page. */
export const CONTROL =
  "w-full min-w-0 h-12 rounded-xl bg-well border border-transparent px-3.5 text-base sm:text-sm font-medium text-ink placeholder:text-ink-3 placeholder:font-normal outline-none transition-colors hover:bg-well-2 focus:border-ink focus:bg-transparent disabled:opacity-50";

/** Label above, control, optional help below. */
export function Field({
  label,
  hint,
  id,
  children,
}: {
  label: string;
  hint?: ReactNode;
  /** The control's id. */
  id?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block mb-1.5 text-[13px] leading-4 text-ink-2 truncate">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-ink-2 text-pretty">{hint}</p>}
    </div>
  );
}

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  label: string;
  hint?: ReactNode;
  value: string;
  onChange: (value: string) => void;
};

/** Text, or a whole number with `type="number"`. Passwords can be shown. */
export function TextField({
  label,
  hint,
  type = "text",
  onChange,
  className = "",
  ...rest
}: TextFieldProps) {
  const { t } = useLang();
  const id = useId();
  const [shown, setShown] = useState(false);
  const password = type === "password";
  const input = (
    <input
      id={id}
      type={password && shown ? "text" : type}
      inputMode={type === "number" ? "numeric" : undefined}
      onChange={(e) => onChange(e.target.value)}
      className={`${CONTROL} ${type === "number" ? "tabular-nums" : ""} ${password ? "pr-12" : ""} ${className}`}
      {...rest}
    />
  );
  return (
    <Field id={id} label={label} hint={hint}>
      {password ? (
        <div className="relative">
          {input}
          <button
            type="button"
            onClick={() => setShown((v) => !v)}
            aria-label={shown ? t("Hide password") : t("Show password")}
            className="absolute right-1 top-1 w-10 h-10 rounded-full text-ink-2 hover:text-ink flex items-center justify-center cursor-pointer"
          >
            {shown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      ) : (
        input
      )}
    </Field>
  );
}

/** On/off setting. The whole row can be tapped. */
export function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full h-12 flex items-center justify-between gap-3 text-left text-sm font-medium text-ink cursor-pointer"
    >
      <span className="min-w-0 truncate">{label}</span>
      <span
        aria-hidden
        className={`shrink-0 w-12 h-7 p-[3px] rounded-full transition-colors ${
          checked ? "bg-[#0f6b45]" : "bg-ink-3"
        }`}
      >
        <span
          className={`block w-[22px] h-[22px] rounded-full bg-white transition-transform ${
            checked ? "translate-x-5" : ""
          }`}
        />
      </span>
    </button>
  );
}

export interface Option<T extends string> {
  value: T;
  label: string;
}

/** Pick one of two to five short options. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: Array<Option<T>>;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="min-w-0">
      <span className="block mb-1.5 text-[13px] leading-4 text-ink-2 truncate">{label}</span>
      <div className="flex gap-1 h-12 p-1 rounded-xl bg-well">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
            className={`flex-1 min-w-0! px-1 rounded-lg text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              o.value === value ? "bg-key text-on-key" : "text-ink-2 hover:text-ink"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
