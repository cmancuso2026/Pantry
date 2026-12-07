"use client";

import { usePathname } from "next/navigation";

export function AdminNav({ owner, waiting }: { owner: boolean; waiting: number }) {
  const path = usePathname();
  const links: [string, string, boolean][] = [
    ["/admin", "Drafts", path === "/admin" || path.startsWith("/admin/review")],
    ["/admin/add", "+ Add recipe", path === "/admin/add"],
    ["/admin/recipes", owner ? "Recipes" : "My recipes", path.startsWith("/admin/recipes")],
  ];
  if (owner) links.push(["/admin/users", "Editors", path === "/admin/users"]);
  return (
    <nav className="admin-nav tabs" aria-label="Admin">
      {links.map(([href, label, on]) => (
        <a key={href} href={href} aria-current={on ? "page" : undefined}>
          {label}
          {href === "/admin" && waiting ? <span className="count">{waiting}</span> : null}
        </a>
      ))}
    </nav>
  );
}
