"use client";

import { usePathname } from "next/navigation";

/**
 * Admin tabs. Drafts, Review, Views and Editors were taken out of the menu at Cole's
 * request (Pantry isn't shared for now); their pages still exist. Unfinished drafts
 * show at the top of Recipes. Spending (Phase 5: receipts and insights) is Owner only.
 */
export function AdminNav({ owner }: { owner: boolean }) {
  const path = usePathname();
  const links: [string, string, boolean][] = [
    ["/admin/add", "+ Add recipe", path === "/admin/add"],
    ["/admin/recipes", owner ? "Recipes" : "My recipes", path === "/admin" || path.startsWith("/admin/recipes")],
  ];
  if (owner) links.push(["/admin/groups", "Shopping groups", path.startsWith("/admin/groups")]);
  if (owner) links.push(["/admin/spending", "Spending", path.startsWith("/admin/spending")]);
  return (
    <nav className="admin-nav tabs" aria-label="Admin">
      {links.map(([href, label, on]) => (
        <a key={href} href={href} aria-current={on ? "page" : undefined}>
          {label}
        </a>
      ))}
    </nav>
  );
}
