import { accentStyle, type ViewConfig } from "@/lib/views";
import { ViewTabs } from "./ViewTabs";

/** Header + tabs for the non-flip layouts. */
export function ViewShell({ views, view, count, children }: { views: ViewConfig[]; view: ViewConfig; count: number; children: React.ReactNode }) {
  return (
    <div className="wrap no-nav" style={accentStyle(view.accent)} data-layout={view.layout}>
      <div className="top noprint">
        <div className="brand">
          <h1>
            <a href="/" style={{ color: "inherit", textDecoration: "none" }}>
              Pantry
            </a>
          </h1>
          <p>
            {view.name} · {count} recipe{count === 1 ? "" : "s"}
          </p>
        </div>
        <div className="topactions">
          <a className="pillbtn" href="/suggest" style={{ textDecoration: "none" }}>
            Suggest a recipe
          </a>
        </div>
      </div>
      <div className="noprint">
        <ViewTabs views={views} current={view.slug} />
      </div>
      {children}
    </div>
  );
}
