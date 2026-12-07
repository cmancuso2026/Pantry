import { notFound } from "next/navigation";
import { prisma } from "@/server/db";
import { requireStaff } from "@/server/owner";
import { editorsPublishDirectly } from "@/server/submissions";
import { listUsers } from "@/server/users";
import { UsersClient } from "./UsersClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Editors · Pantry" };

export default async function UsersPage() {
  if ((await requireStaff()).role !== "Owner") notFound();
  const [users, direct] = await Promise.all([listUsers(prisma), editorsPublishDirectly(prisma)]);
  return <UsersClient initialUsers={users} initialDirect={direct} />;
}
