import type { ReactNode } from "react";
import { useLang } from "../contexts/LanguageContext.tsx";
import { useConfirmTap } from "../lib/useConfirmTap.ts";

/** Button for actions that are hard to undo: asks "Sure?" and needs a second tap. */
export function ConfirmButton({
  onConfirm,
  className,
  title,
  children,
}: {
  onConfirm: () => void;
  className: string;
  title?: string;
  children: ReactNode;
}) {
  const { t } = useLang();
  const { asking, press } = useConfirmTap(onConfirm);
  return (
    <button
      type="button"
      onClick={press}
      title={title}
      className={`${className} ${asking ? "bg-rose-600! text-white! font-bold" : ""}`}
    >
      {asking ? <span className="text-xs whitespace-nowrap">{t("Sure?")}</span> : children}
    </button>
  );
}
