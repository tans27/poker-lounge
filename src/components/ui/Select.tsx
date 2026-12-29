import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { usePopover } from "../../lib/usePopover.ts";
import { CONTROL, type Option } from "./Field.tsx";

const LIST_HEIGHT = 264;

/** Dropdown for longer lists, drawn by us so it looks the same on every device. */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  icon,
  className = "",
}: {
  /** Read out by screen readers. */
  label: string;
  value: T;
  options: Array<Option<T>>;
  onChange: (value: T) => void;
  icon?: ReactNode;
  className?: string;
}) {
  const id = useId();
  const { open, setOpen, rootRef } = usePopover<HTMLDivElement>();
  const listRef = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(0);
  const [upwards, setUpwards] = useState(false);
  const selected = options.findIndex((o) => o.value === value);

  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const show = () => {
    const box = rootRef.current?.getBoundingClientRect();
    setUpwards(
      Boolean(box) && box!.bottom + LIST_HEIGHT > window.innerHeight && box!.top > LIST_HEIGHT
    );
    setActive(Math.max(0, selected));
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (option) onChange(option.value);
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const last = options.length - 1;
    if (!open) {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      show();
    } else if (e.key === "ArrowDown") setActive((i) => Math.min(last, i + 1));
    else if (e.key === "ArrowUp") setActive((i) => Math.max(0, i - 1));
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(last);
    else if (e.key === "Enter" || e.key === " ") choose(active);
    else if (e.key === "Escape") {
      setOpen(false);
      // Close the list only, not the dialog around it
      e.stopPropagation();
    } else {
      if (e.key === "Tab") setOpen(false);
      return;
    }
    e.preventDefault();
  };

  return (
    <div ref={rootRef} className={`relative min-w-0 ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        className={`${CONTROL} flex items-center gap-2 text-left cursor-pointer`}
      >
        {icon}
        <span className="flex-1 min-w-0 truncate">{options[selected]?.label ?? ""}</span>
        <ChevronDown
          className={`shrink-0 w-4 h-4 text-ink-2 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <ul
          ref={listRef}
          id={id}
          role="listbox"
          aria-label={label}
          style={{ maxHeight: LIST_HEIGHT - 12 }}
          className={`absolute z-50 inset-x-0 overflow-y-auto rounded-2xl paper border border-line p-1.5 ${
            upwards ? "bottom-full mb-1.5" : "top-full mt-1.5"
          }`}
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === selected}
              onClick={() => choose(i)}
              onPointerMove={() => setActive(i)}
              className={`h-11 px-3 rounded-xl flex items-center justify-between gap-2 text-sm text-ink cursor-pointer ${
                i === active ? "bg-well" : ""
              } ${i === selected ? "font-semibold" : ""}`}
            >
              <span className="truncate">{o.label}</span>
              {i === selected && <Check className="shrink-0 w-4 h-4" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
