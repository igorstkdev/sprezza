import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";

/** Grade com densidade Compacta por padrão nas telas de trabalho. */
export function DataGrid<T>({
  data,
  columns,
  density = "compact",
  empty,
}: {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  density?: "compact" | "comfortable";
  empty: string;
}) {
  const table = useReactTable({ data, columns, getCoreRowModel: getCoreRowModel() });
  const cell = density === "compact" ? "px-3 py-1.5 text-label font-normal" : "px-3 py-2.5";
  return (
    <div className="bg-surface border border-border rounded-lg overflow-hidden">
      <table className="w-full border-separate border-spacing-0">
        <thead>
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((h) => (
                <th
                  key={h.id}
                  className="text-left text-caption font-medium text-text-muted bg-surface-muted px-3 py-2 border-b border-border"
                >
                  {flexRender(h.column.columnDef.header, h.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-3 py-6 text-center text-text-muted">
                {empty}
              </td>
            </tr>
          ) : (
            table.getRowModel().rows.map((r) => (
              <tr key={r.id} className="group">
                {r.getVisibleCells().map((c) => (
                  <td
                    key={c.id}
                    className={`${cell} border-b border-border group-last:border-b-0 group-hover:bg-surface-muted transition-colors duration-150`}
                  >
                    {flexRender(c.column.columnDef.cell, c.getContext())}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
