import { requireStaff } from "@/server/owner";
import { AdminNav } from "./AdminNav";
import { SignOutButton } from "./SignOutButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Pantry" };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireStaff();
  const owner = viewer.role === "Owner";
  return (
    <div className="wrap no-nav admin">
      <header className="apphead adminhead">
        <h1 className="brand-name">
          <a href="/">Pantry</a>
        </h1>
        <nav className="adminlinks" aria-label="App">
          <a href="/">Recipes</a>
          <a href="/shopping">Shopping list</a>
        </nav>
        <SignOutButton demo={viewer.user.id === "demo-owner"} />
      </header>
      <p className="whoami">
        Signed in as {viewer.user.name || viewer.user.email} · {viewer.role}
      </p>
      <AdminNav owner={owner} />
      {children}
    </div>
  );
}
