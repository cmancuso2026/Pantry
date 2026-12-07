"use client";

import { usePathname } from "next/navigation";

export function AdminNav({ owner, drafts, queue }: { owner: boolean; drafts: number; queue: number }) {
  const path = usePathname();
  const links: [string, string, boolean, number][] = [
    ["/admin", "Drafts", path === "/admin", drafts],
    ["/admin/add", "+ Add recipe", path === "/admin/add", 0],
    ["/admin/recipes", owner ? "Recipes" : "My recipes", path.startsWith("/admin/recipes"), 0],
  ];
  if (owner) {
    links.splice(1, 0, ["/admin/review", "Review", path.startsWith("/admin/review"), queue]);
    links.push(["/admin/views", "Views", path.startsWith("/admin/views"), 0]);
    links.push(["/admin/users", "Editors", path === "/admin/users", 0]);
  }
  return (
    <nav className="admin-nav tabs" aria-label="Admin">
      {links.map(([href, label, on, n]) => (
        <a key={href} href={href} aria-current={on ? "page" : undefined}>
          {label}
          {n ? (
            <span className="count" aria-label={`${n} waiting`}>
              {n}
            </span>
          ) : null}
        </a>
      ))}
    </nav>
  );
}
