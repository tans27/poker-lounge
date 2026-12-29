import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { useLang } from "../../contexts/LanguageContext.tsx";
import { IconButton } from "./Button.tsx";

const WIDTHS = { sm: "max-w-sm", md: "max-w-md", lg: "max-w-2xl" } as const;

/**
 * Sheet over the page: title and close button stay, the middle scrolls, the main
 * button stays in reach at the bottom. With `onSubmit` the whole sheet is a form.
 */
export function Dialog({
  title,
  subtitle,
  width = "sm",
  footer,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  width?: keyof typeof WIDTHS;
  footer?: ReactNode;
  onClose: () => void;
  onSubmit?: (e: FormEvent) => void;
  children: ReactNode;
}) {
  const { t } = useLang();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    if (!rootRef.current?.contains(opener)) rootRef.current?.focus();
    return () => opener?.focus?.();
  }, []);

  const body = (
    <>
      <div className="shrink-0 flex items-center justify-between gap-3 pl-5 pr-3 pt-3 pb-2">
        <div className="min-w-0">
          <h2 className="text-2xl leading-tight text-ink truncate">{title}</h2>
          {subtitle && <p className="text-[13px] text-ink-2 truncate">{subtitle}</p>}
        </div>
        <IconButton label={t("Close")} onClick={onClose}>
          <X className="w-5 h-5" />
        </IconButton>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-2 pb-5 space-y-4">{children}</div>
      {footer && <div className="shrink-0 px-5 py-3 border-t border-line">{footer}</div>}
    </>
  );
  const sheet = `w-full ${WIDTHS[width]} max-h-full flex flex-col rounded-2xl paper overflow-hidden`;

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      className="fixed inset-0 z-[55] bg-[#061d15]/75 flex items-center justify-center outline-none px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      {onSubmit ? (
        <form onSubmit={onSubmit} className={sheet}>
          {body}
        </form>
      ) : (
        <div className={sheet}>{body}</div>
      )}
    </div>
  );
}

/** Short message inside a form. */
export function Notice({ tone, children }: { tone: "good" | "warn" | "bad"; children: ReactNode }) {
  const color = {
    good: "bg-good/12 text-good",
    warn: "bg-warn/12 text-warn",
    bad: "bg-bad/12 text-bad",
  }[tone];
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={`rounded-xl px-3.5 py-2.5 text-[13px] ${color}`}>
      {children}
    </div>
  );
}
