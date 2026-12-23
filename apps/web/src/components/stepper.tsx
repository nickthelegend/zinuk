/** A number you can type, step, or hold to run. */
import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./ui";

export function Stepper({ label, value, onType, onStep, unit, decimal = false, disabled }: { label: string; value: string; onType: (v: string) => void; onStep: (by: 1 | -1) => void; unit?: ReactNode; decimal?: boolean; disabled?: boolean }) {
  const step = useRef(onStep);
  step.current = onStep;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  const run = (by: 1 | -1, wait: number) => {
    step.current(by);
    timer.current = setTimeout(() => run(by, Math.max(38, wait * 0.8)), wait);
  };
  const key = (by: 1 | -1) => ({
    onPointerDown: (e: React.PointerEvent) => e.button === 0 && !disabled && (stop(), run(by, 320)),
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    // Keyboards and screen readers click without a press.
    onClick: (e: React.MouseEvent) => e.detail === 0 && step.current(by),
  });
  return (
    <div className="stepper">
      <button type="button" disabled={disabled} aria-label={`${label}, less`} {...key(-1)}><Icon d="M5 12h14" size={20} stroke={2.8} /></button>
      <label>
        <span>{label}</span>
        <input className="mono" inputMode={decimal ? "decimal" : "numeric"} value={value} disabled={disabled} onChange={(e) => onType(e.target.value.replace(decimal ? /[^0-9.]/g : /\D/g, ""))} aria-label={`${label}${unit ? `, ${unit}` : ""}`} />
      </label>
      <button type="button" disabled={disabled} aria-label={`${label}, more`} {...key(1)}><Icon d="M12 5v14M5 12h14" size={20} stroke={2.8} /></button>
    </div>
  );
}
