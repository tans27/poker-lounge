import type { ButtonHTMLAttributes } from "react";

const VARIANTS = {
  /** The one main thing to do. */
  primary: "bg-key enabled:hover:bg-key-2 text-on-key",
  quiet: "bg-well enabled:hover:bg-well-2 text-ink",
  /** Chips and money. */
  chip: "bg-chip enabled:hover:bg-chip-2 text-chip-ink",
  danger: "bg-bad/15 enabled:hover:bg-bad/25 text-bad",
} as const;

const SIZES = {
  lg: "h-12 px-5 text-base",
  md: "h-11 px-4 text-sm",
  sm: "h-10 sm:h-9 px-3 text-xs",
} as const;

/** Class names on their own, for buttons that need their own element (ConfirmButton). */
export function buttonClass(
  variant: keyof typeof VARIANTS = "primary",
  size: keyof typeof SIZES = "md"
): string {
  return `inline-flex items-center justify-center gap-1.5 rounded-full font-semibold whitespace-nowrap cursor-pointer enabled:active:scale-[0.98] transition disabled:opacity-50 disabled:cursor-default ${VARIANTS[variant]} ${SIZES[size]}`;
}

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
}) {
  return <button type={type} className={`${buttonClass(variant, size)} ${className}`} {...rest} />;
}

/** Round button with only an icon: always needs a label. */
export function IconButton({
  label,
  className = "",
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`shrink-0 w-11 h-11 rounded-full bg-well hover:bg-well-2 text-ink flex items-center justify-center cursor-pointer active:scale-95 transition ${className}`}
      {...rest}
    />
  );
}
