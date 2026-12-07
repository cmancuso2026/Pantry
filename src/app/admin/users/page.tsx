import { notFound } from "next/navigation";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { requireStaff } from "@/server/owner";
import { editorsPublishDirectly } from "@/server/submissions";
import { listUsers } from "@/server/users";
import { UsersClient } from "./UsersClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Editors · Pantry" };

export default async function UsersPage() {
  if ((await requireStaff()).role !== "Owner") notFound();
  if (env.demo)
    return (
      <section className="panel">
        <div className="panel-head">
          <h2>Editors</h2>
        </div>
        <p className="notice">Managing editors is turned off in the demo. In the real app, the owner invites editors by email here and can turn their access off.</p>
      </section>
    );
  const [users, direct] = await Promise.all([listUsers(prisma), editorsPublishDirectly(prisma)]);
  return <UsersClient initialUsers={users} initialDirect={direct} />;
}
