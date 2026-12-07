import { SlidersHorizontal } from "lucide-react";

// Phones only: a button beside the tabs that folds the toolbar controls (search, filters, columns...)
// away. Wrap those controls in <div className={controlsClass(open)}>; md+ always shows them.
export const controlsClass = (open) =>
  `${open ? "flex" : "hidden"} w-full flex-wrap items-center gap-2 md:contents`;

export default function ControlsToggle({ open, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={open ? "Hide filters" : "Show filters"}
      title={open ? "Hide filters" : "Show filters"}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-input text-foreground transition-colors hover:bg-accent md:hidden ${open ? "bg-accent" : "bg-card"}`}
    >
      <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}
