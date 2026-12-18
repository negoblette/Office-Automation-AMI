import { GOOGLE_EVENT_COLORS, isGoogleColorId } from "@/lib/workload";
import { CategoryDialog, type CategoryView, DeleteCategoryButton } from "./workload-category-controls";

const TH = "px-3 py-2 text-left font-semibold";
const TD = "px-3 py-2.5 align-top";

/** Setting → Engineer → Kategori Workload (Tahap 2, 2026-12-17): kata di judul / warna agenda → kategori. */
export function WorkloadCategorySection({ categories }: { categories: CategoryView[] }) {
  const nextOrder = Math.min(99, Math.max(0, ...categories.map((category) => category.sortOrder)) + 1);
  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-card p-5 shadow-card sm:p-6" aria-labelledby="kategori-workload">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h2 id="kategori-workload" className="font-semibold">
          Kategori Workload
        </h2>
        <CategoryDialog nextOrder={nextOrder} />
      </div>
      {categories.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada kategori. Semua agenda dihitung sebagai Tanpa kategori.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-xs text-muted-foreground uppercase">
              <tr className="border-b border-border">
                <th className={TH} title="Dicocokkan mulai dari urutan terkecil">
                  Urutan
                </th>
                <th className={TH}>Kategori</th>
                <th className={TH}>Kata di judul</th>
                <th className={TH}>Warna agenda</th>
                <th className={TH}>
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {categories.map((category) => (
                <tr key={category.id}>
                  <td className={`${TD} tabular-nums`}>{category.sortOrder}</td>
                  <td className={`${TD} font-semibold break-words`}>{category.name}</td>
                  <td className={`${TD} break-words`}>{category.keywords.length ? category.keywords.join(", ") : <span className="text-muted-foreground">—</span>}</td>
                  <td className={TD}>
                    {category.colorIds.filter(isGoogleColorId).length === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <ul className="flex flex-wrap gap-x-3 gap-y-1">
                        {category.colorIds.filter(isGoogleColorId).map((id) => (
                          <li key={id} className="flex items-center gap-1.5">
                            <span className="size-3 rounded-full" style={{ backgroundColor: GOOGLE_EVENT_COLORS[id].hex }} aria-hidden />
                            {GOOGLE_EVENT_COLORS[id].label}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className={`${TD} text-right whitespace-nowrap`}>
                    <CategoryDialog category={category} nextOrder={nextOrder} />
                    <DeleteCategoryButton category={category} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
