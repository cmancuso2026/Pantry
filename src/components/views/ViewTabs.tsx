import type { ViewConfig } from "@/lib/views";

/** Saved views as tabs (SPEC §8). Nothing renders when there are no views. */
export function ViewTabs({ views, current }: { views: ViewConfig[]; current: string | null }) {
  if (!views.length) return null;
  const hasDefault = views.some((v) => v.isDefault);
  const tabs = [
    ...(hasDefault ? [] : [{ key: "__all", label: "All recipes", href: "/" }]),
    ...views.map((v) => ({ key: v.slug, label: v.name, href: v.isDefault ? "/" : `/v/${v.slug}` })),
  ];
  const active = current ?? (hasDefault ? views.find((v) => v.isDefault)!.slug : "__all");
  return (
    <nav className="viewtabs" aria-label="Views">
      {tabs.map((t) => (
        <a key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined}>
          {t.label}
        </a>
      ))}
    </nav>
  );
}
