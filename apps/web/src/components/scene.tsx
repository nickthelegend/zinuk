import type { ReactNode } from "react";
import "./scene.css";

/** A panel with a painted piece of the pond behind it, by night or at dawn like the rest of the page. */
export function Scene({ name, className = "", label, children }: { name: "send-scene" | "pads-rising" | "pond"; className?: string; label?: string; children: ReactNode }) {
  return <section className={`room room-${name} ${className}`} aria-label={label}>{children}</section>;
}
