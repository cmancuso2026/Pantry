import { requireStaff } from "@/server/owner";
import { AddForm } from "./AddForm";

export const dynamic = "force-dynamic";

export const metadata = { title: "Add a recipe · Pantry" };

export default async function AddPage() {
  await requireStaff();
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Add a recipe</h2>
        <p>Photos of a card or cookbook page, pasted text, a link, or any mix. You&apos;ll check everything before it&apos;s published.</p>
      </div>
      <AddForm />
    </section>
  );
}
