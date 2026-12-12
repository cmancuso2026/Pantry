import { redirect } from "next/navigation";

/** The admin home is the recipe list (unfinished drafts show at its top). */
export default function AdminHome() {
  redirect("/admin/recipes");
}
