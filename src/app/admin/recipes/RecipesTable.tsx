import { StatusSelect } from "./StatusSelect";
import { TagPicker } from "./TagPicker";

export interface RecipeTableRow {
  id: string;
  title: string;
  category: string;
  status: "Published" | "Draft" | "Archived";
  versions: number;
  originals: number;
  tagIds: string[];
}

/**
 * The admin recipe list as one table, grouped by category: title (and its tags),
 * status, versions, then Edit / History. Hidden and archived recipes are dimmed.
 */
export function RecipesTable({ rows, tags, owner }: { rows: RecipeTableRow[]; tags: { id: string; label: string }[]; owner: boolean }) {
  const label = (id: string) => tags.find((t) => t.id === id)?.label ?? id;
  const cats = [...new Set(rows.map((r) => r.category))];
  return (
    <div className="ledger-wrap">
      <table className="rtable">
        <thead>
          <tr>
            <th scope="col">Recipe</th>
            <th scope="col">Status</th>
            <th scope="col" className="num hide-sm">
              Versions
            </th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        {cats.map((cat) => {
          const list = rows.filter((r) => r.category === cat);
          return (
            <tbody key={cat}>
              <tr className="rcatrow">
                <th scope="rowgroup" colSpan={4}>
                  {cat} <span>{list.length}</span>
                </th>
              </tr>
              {list.map((r) => (
                <tr key={r.id} data-recipe={r.id} className={r.status === "Published" ? undefined : "dim"}>
                  <th scope="row">
                    <a className="rtitle" href={r.status === "Published" ? `/r/${r.id}` : `/admin/recipes/${r.id}/edit`}>
                      {r.title}
                    </a>
                    {r.tagIds.length || r.originals ? (
                      <span className="rsub">
                        {r.tagIds.map((t) => (
                          <span key={t} className="tag muted">
                            {label(t)}
                          </span>
                        ))}
                        {r.originals ? (
                          <span className="orig">
                            {r.originals} original{r.originals === 1 ? "" : "s"}
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </th>
                  <td>{owner ? <StatusSelect id={r.id} status={r.status} /> : <span className={`tag${r.status === "Published" ? " ok" : " muted"}`}>{r.status}</span>}</td>
                  <td className="num hide-sm">{r.versions}</td>
                  <td className="ractions">
                    {owner ? <TagPicker id={r.id} title={r.title} tags={tags} initial={r.tagIds} /> : null}
                    <a href={`/admin/recipes/${r.id}/edit`}>Edit</a>
                    <a href={`/admin/recipes/${r.id}/history`}>History</a>
                  </td>
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
