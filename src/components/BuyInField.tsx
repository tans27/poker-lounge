import type { TableConfig } from "../../shared/types.ts";
import { useLang } from "../contexts/LanguageContext.tsx";
import { Button } from "./ui/Button.tsx";
import { TextField } from "./ui/Field.tsx";

/** Amount of chips to sit down or rebuy with, plus three common amounts. */
export function BuyInField({
  config,
  value,
  onChange,
}: {
  config: Pick<TableConfig, "minBuyIn" | "maxBuyIn" | "bigBlind">;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useLang();
  const { minBuyIn: min, maxBuyIn: max, bigBlind } = config;
  const presets = [
    { label: t("Min"), amount: min },
    { label: "50 BB", amount: Math.min(max, Math.max(min, bigBlind * 50)) },
    { label: t("Max"), amount: max },
  ];
  return (
    <div className="space-y-2">
      <TextField
        label={`Buy-In (${min.toLocaleString()} – ${max.toLocaleString()})`}
        type="number"
        required
        min={min}
        max={max}
        value={value}
        onChange={onChange}
      />
      <div className="grid grid-cols-3 gap-2">
        {presets.map((p) => (
          <Button
            key={p.label}
            size="sm"
            variant={value === String(p.amount) ? "primary" : "quiet"}
            onClick={() => onChange(String(p.amount))}
          >
            {p.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
