import { useId } from "react";
import { Input } from "./primitives";
import { websiteColorPattern, type WebsiteColor, type WebsiteColors } from "@/components/website/websiteColors";

const commonFields = [
  ["background", "Background", "#fcfaf6"],
  ["text", "Body text", "#111d37"],
  ["heading", "Section headings", "#111d37"],
  ["buttonBackground", "Button fill", "#111d37"],
  ["buttonText", "Button text", "#fcfaf6"],
  ["border", "Dividers", "#eee9f5"],
] as const satisfies ReadonlyArray<readonly [WebsiteColor, string, string]>;

const titleFields = [
  ["titleBackground", "Title background", "#111d37"],
  ["titleText", "Title text", "#fcfaf6"],
] as const satisfies ReadonlyArray<readonly [WebsiteColor, string, string]>;

function ColorField({ label, value, fallback, onChange }: {
  label: string;
  value: string;
  fallback: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const valid = websiteColorPattern.test(value);
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[0.8rem] font-semibold text-ink">{label}</label>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={label + " color picker"} className="website-color-picker"
          value={valid ? value : fallback} onChange={(event) => onChange(event.target.value)} />
        <Input id={id} value={value} maxLength={7} placeholder="Default" autoComplete="off" spellCheck={false}
          aria-invalid={value && !valid ? true : undefined}
          aria-describedby={value && !valid ? id + "-error" : undefined}
          onChange={(event) => onChange(event.target.value.trim())} />
      </div>
      {value && !valid && <p id={id + "-error"} className="mt-1 text-xs text-red-300">Enter a HEX color like #29314a.</p>}
    </div>
  );
}

export function WebsiteColorFields({ colors, onChange, page = false }: {
  colors: WebsiteColors | undefined;
  onChange: (next: WebsiteColors | undefined) => void;
  page?: boolean;
}) {
  return (
    <details className="website-builder-colors">
      <summary>{page ? "Page colors" : "Section colors"}</summary>
      <p className="mb-3 text-sm text-ink-soft">Choose a color or enter its HEX value. Clear the value to use the default.</p>
      <div className="website-builder-color-grid">
        {(page ? [...titleFields, ...commonFields] : commonFields).map(([key, label, fallback]) => (
          <ColorField key={key} label={label} value={colors?.[key] ?? ""} fallback={fallback} onChange={(value) => {
            const next = { ...colors };
            if (value) next[key] = value;
            else delete next[key];
            onChange(Object.keys(next).length ? next : undefined);
          }} />
        ))}
      </div>
    </details>
  );
}
