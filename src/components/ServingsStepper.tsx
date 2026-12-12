"use client";

import { servingsLabel, stepFactor } from "@/lib/shopping";

/** The one servings control (recipe card and shopping list): − serves N +. */
export function ServingsStepper({ serves, factor, onChange, name }: { serves: string | null; factor: number; onChange: (f: number) => void; name?: string }) {
  const of = name ? ` of ${name}` : "";
  const down = stepFactor(serves, factor, -1);
  const up = stepFactor(serves, factor, 1);
  return (
    <span className="stepper">
      <button type="button" aria-label={`Fewer servings${of}`} disabled={down === null} onClick={() => down !== null && onChange(down)}>
        −
      </button>
      <span className="sval" aria-live="polite">
        {servingsLabel(serves, factor)}
      </span>
      <button type="button" aria-label={`More servings${of}`} disabled={up === null} onClick={() => up !== null && onChange(up)}>
        +
      </button>
    </span>
  );
}
