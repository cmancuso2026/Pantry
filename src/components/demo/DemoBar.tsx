"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

interface Step {
  path: string;
  /** Matches when the pathname starts with this. */
  match: string;
  target?: string;
  title: string;
  body: string;
}

const STEPS: Step[] = [
  {
    path: "/",
    match: "/",
    target: "#browse",
    title: "Browse the recipes",
    body: "Pick a recipe by category. On the card, tap ingredients and steps to check them off, or add the recipe to the shopping list.",
  },
  {
    path: "/admin/review",
    match: "/admin/review",
    target: ".admin-list",
    title: "The review queue",
    body: "Suggestions from people without an account wait here. Seven samples are queued, all made from the real recipes: typed, a photo of a handwritten card, a web page, two edits, a duplicate and an incomplete one.",
  },
  {
    path: "/admin/review",
    match: "/admin/review",
    target: ".stickybar",
    title: "Approve or decline",
    body: "Open one. Approve it as is or after your own edits, ask the submitter for changes, or decline it. Edits show exactly what changed. Try declining the duplicate Salmon Teriyaki.",
  },
  {
    path: "/shopping",
    match: "/shopping",
    title: "The shopping list",
    body: "Recipes you add make one list grouped by store section. In the demo, sending it to Slack shows a preview of the message instead of sending it.",
  },
];
const KEY = "pantry_demo_tour";

export function DemoBar() {
  const pathname = usePathname() ?? "/";
  const [step, setStep] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const v = localStorage.getItem(KEY);
    if (v === null) setStep(0); // first visit: start the tour
    else if (v !== "done") setStep(Number(v) || 0);
  }, []);

  const go = (i: number | null) => {
    localStorage.setItem(KEY, i === null ? "done" : String(i));
    setStep(i);
    if (i !== null && !pathname.startsWith(STEPS[i]!.match === "/" ? "/" : STEPS[i]!.match)) location.href = STEPS[i]!.path;
    else if (i !== null && STEPS[i]!.match === "/" && pathname !== "/") location.href = "/";
  };

  const s = step !== null ? STEPS[step] : null;
  const here = !!s && (s.match === "/" ? pathname === "/" : pathname.startsWith(s.match));

  useEffect(() => {
    if (!s?.target || !here) return;
    const el = document.querySelector(s.target);
    if (!el) return;
    el.classList.add("tour-target");
    return () => el.classList.remove("tour-target");
  }, [s, here, pathname]);

  const reset = async () => {
    if (!confirm("Reset your demo? Everything you changed goes back to how it started.")) return;
    setBusy(true);
    const res = await fetch("/api/demo/reset", { method: "POST" });
    setBusy(false);
    if (res.ok) location.href = "/";
    else alert("Couldn't reset the demo. Try again.");
  };

  return (
    <>
      <div className="demobar noprint" role="region" aria-label="Demo">
        <p>
          <strong>Demo.</strong> You&apos;re the owner here. Your changes stay in your own copy and reset after 24 hours. No messages or emails are sent.
        </p>
        <div className="demobar-actions">
          <button type="button" onClick={() => go(0)}>
            Take the tour
          </button>
          <button type="button" onClick={reset} disabled={busy}>
            {busy ? "Resetting…" : "Reset my demo"}
          </button>
        </div>
      </div>
      {s ? (
        <div className="tour noprint" role="dialog" aria-label="Demo tour" aria-live="polite">
          <p className="tour-count">
            {step! + 1} of {STEPS.length}
          </p>
          <h2>{s.title}</h2>
          <p>{s.body}</p>
          <div className="actions">
            {!here ? (
              <button className="primary" type="button" onClick={() => go(step)}>
                Show me
              </button>
            ) : step! < STEPS.length - 1 ? (
              <button className="primary" type="button" onClick={() => go(step! + 1)}>
                Next
              </button>
            ) : (
              <button className="primary" type="button" onClick={() => go(null)}>
                Done
              </button>
            )}
            {step! > 0 ? (
              <button className="secondary" type="button" onClick={() => go(step! - 1)}>
                Back
              </button>
            ) : null}
            <button className="linkbtn" type="button" onClick={() => go(null)}>
              Skip tour
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
