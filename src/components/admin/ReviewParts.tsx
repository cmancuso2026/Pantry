"use client";

import { openFlag, type Draft } from "@/lib/recipe/draft";
import { diffRecipes, type LineDiff } from "@/lib/recipe/diff";
import type { DraftRecipe } from "@/lib/recipe/draft";
import type { SubmissionView } from "@/server/submission-view";

export const isReading = (v: SubmissionView) => v.extraction?.status === "pending" || v.extraction?.status === "running";

/** Left column: original photos, pasted text, link (+ saved copy for staff). */
export function SourcesPanel({ view, staff, title = "Original" }: { view: SubmissionView; staff: boolean; title?: string }) {
  const empty = !view.media.length && !view.inputs.text && !view.inputs.url;
  return (
    <section className="panel sources" aria-label="Originals">
      <div className="panel-head">
        <h2>{title}</h2>
        <p>
          {view.isSuggestion ? "Suggested" : "Added"} by {view.submitterName} · {new Date(view.createdAt).toLocaleString()}
        </p>
      </div>
      {view.submitterNote ? (
        <div className="notice" style={{ marginBottom: 10 }}>
          <h3>Note from {view.submitterName}</h3>
          <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>{view.submitterNote}</p>
        </div>
      ) : null}
      {view.media.map((m, i) => (
        <a key={m.id} href={`/media/${m.id}`} target="_blank" rel="noopener">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/media/${m.id}`} width={m.width} height={m.height} alt={`Original photo ${i + 1}`} />
        </a>
      ))}
      {view.inputs.text ? (
        <>
          <h3 className="label">Pasted text</h3>
          <pre data-testid="source-text">{view.inputs.text}</pre>
        </>
      ) : null}
      {view.inputs.url ? (
        <>
          <h3 className="label">Link</h3>
          <p className="summary" style={{ marginTop: 0 }}>
            <a href={view.inputs.fetchedUrl ?? view.inputs.url} target="_blank" rel="noopener noreferrer">
              {view.inputs.fetchedTitle || view.inputs.url}
            </a>
            {staff && view.inputs.pageSnapshot ? (
              <>
                {" · "}
                <a href={`/api/submissions/${view.id}/page`} target="_blank" rel="noopener">
                  saved copy
                </a>
              </>
            ) : null}
          </p>
          {view.inputs.fetchError ? <p className="status err">{view.inputs.fetchError}</p> : null}
        </>
      ) : null}
      {empty && view.type === "EditRecipe" ? <p className="empty">This is an edit to an existing recipe; the changes are shown next to it.</p> : null}
    </section>
  );
}

/** Reading spinner, AI failure, unreadable spans, missing sections, highlight legend. */
export function ExtractionNotices({ view, draft, open, onMarkShopping }: { view: SubmissionView; draft: Draft | null; open: boolean; onMarkShopping?: () => void }) {
  const ex = view.extraction;
  if (isReading(view))
    return (
      <div className="panel" role="status">
        <span className="spinner" />
        Reading the recipe… this usually takes under a minute. You can leave this page and come back.
      </div>
    );
  const openCount = draft ? Object.values(draft.flags).filter(openFlag).length : 0;
  const shoppingOpen = draft ? Object.entries(draft.flags).filter(([k, f]) => k.endsWith(".shopping") && openFlag(f)).length : 0;
  return (
    <>
      {ex?.status === "failed" ? (
        <div className="notice err" role="alert">
          {ex.error ?? "The AI couldn't read this."} {open ? "Fill in the recipe below, or try reading it again." : null}
        </div>
      ) : null}
      {ex?.status === "done" && ex.error ? <div className="notice warn">{ex.error} Check the originals before sending.</div> : null}
      {draft?.unreadable.length ? (
        <div className="notice warn" data-testid="unreadable">
          <h3>Couldn&apos;t read</h3>
          <ul>
            {draft.unreadable.map((u, i) => (
              <li key={i}>
                {u.where}: “{u.text}”
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {draft?.missingOther.length ? (
        <div className="notice warn">
          <h3>Not in source — fill in or leave blank</h3>
          <ul>
            {draft.missingOther.map((m, i) => (
              <li key={i}>{m.label}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {draft && ex?.status === "done" && ex.engine !== "none" ? (
        <div className="legend" aria-label="Highlight legend">
          <span className="l-guess">AI&apos;s guess</span>
          <span className="l-unsure">Hard to read</span>
          <span className="l-missing">Not in source</span>
          <strong data-testid="open-flags">{openCount ? `${openCount} to check` : "All checked"}</strong>
          {shoppingOpen && onMarkShopping ? (
            <button type="button" className="linkbtn" onClick={onMarkShopping}>
              Mark all shopping lines checked
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function Lines({ lines }: { lines: LineDiff[] }) {
  return (
    <ul className="dlines">
      {lines.map((l, i) =>
        l.status === "same" ? (
          <li key={i} className="d-same">
            {l.after}
          </li>
        ) : l.status === "changed" ? (
          <li key={i} className="d-changed">
            <del>{l.before}</del>
            <ins>{l.after}</ins>
          </li>
        ) : l.status === "added" ? (
          <li key={i} className="d-added">
            <ins>{l.after}</ins>
          </li>
        ) : (
          <li key={i} className="d-removed">
            <del>{l.before}</del>
          </li>
        ),
      )}
    </ul>
  );
}

/** Field-level diff of a proposed edit against the recipe as it is now. */
export function DiffView({ before, after }: { before: DraftRecipe; after: DraftRecipe }) {
  const d = diffRecipes(before, after);
  if (!d.changed) return <p className="notice">No changes from the current recipe yet.</p>;
  return (
    <div className="diffview" data-testid="diff">
      {d.fields.length ? (
        <section>
          <h3 className="label">Details</h3>
          <ul className="dlines">
            {d.fields.map((f) => (
              <li key={f.key} className="d-changed">
                <b>{f.label}:</b> <del>{f.before || "(blank)"}</del>
                <ins>{f.after || "(blank)"}</ins>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {d.groups.some((g) => g.status !== "same") ? (
        <section>
          <h3 className="label">Ingredients</h3>
          {d.groups.map((g, i) =>
            g.status === "same" ? null : (
              <div key={i} className={`dgroup d-${g.status}`}>
                <h4>
                  {g.nameBefore && g.nameAfter && g.nameBefore !== g.nameAfter ? (
                    <>
                      <del>{g.nameBefore}</del> <ins>{g.nameAfter}</ins>
                    </>
                  ) : (
                    (g.nameAfter ?? g.nameBefore)
                  )}
                  {g.status === "added" ? " (new group)" : g.status === "removed" ? " (removed)" : ""}
                </h4>
                <Lines lines={g.lines} />
              </div>
            ),
          )}
        </section>
      ) : null}
      {d.shoppingChanged ? <p className="status">Shopping-list lines changed.</p> : null}
      {d.steps.some((s) => s.status !== "same") ? (
        <section>
          <h3 className="label">Steps</h3>
          <Lines lines={d.steps} />
        </section>
      ) : null}
      {d.notes.some((s) => s.status !== "same") ? (
        <section>
          <h3 className="label">Notes</h3>
          <Lines lines={d.notes} />
        </section>
      ) : null}
    </div>
  );
}
