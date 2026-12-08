import { useId } from "react";
import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { fieldStyles } from "./primitives";

interface Choice {
  value: string;
  label: string;
}

interface Group {
  label?: string;
  choices: Choice[];
}

export function BuilderSelect({ label, value, onChange, choices, groups, disabled, className }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  choices?: Choice[];
  groups?: Group[];
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  const labelId = id + "-label";
  return (
    <div className={className}>
      <label id={labelId} htmlFor={id} className="mb-1.5 block text-[0.8rem] font-semibold text-ink">{label}</label>
      <Select.Root value={value} onValueChange={onChange} disabled={disabled}>
        <Select.Trigger id={id} aria-labelledby={labelId} className={fieldStyles + " h-11 cursor-pointer website-builder-select"}>
          <Select.Value />
          <Select.Icon asChild><ChevronDown size={16} /></Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content position="popper" sideOffset={6} collisionPadding={12} className="website-builder-select-menu">
            <Select.Viewport>
              {(groups ?? [{ choices: choices ?? [] }]).map((group) => (
                <Select.Group key={group.label ?? label}>
                  {group.label && <Select.Label className="website-builder-select-label">{group.label}</Select.Label>}
                  {group.choices.map((choice) => (
                    <Select.Item key={choice.value} value={choice.value} className="website-builder-select-item">
                      <Select.ItemText>{choice.label}</Select.ItemText>
                      <Select.ItemIndicator><Check size={15} /></Select.ItemIndicator>
                    </Select.Item>
                  ))}
                </Select.Group>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
