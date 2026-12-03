import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { api, ApiError } from "../lib/api";
import { PageHeader } from "../layout/AppLayout";
import { DataGrid } from "../components/DataGrid";
import { BlockedPanel } from "../components/BlockedPanel";
import { t } from "../i18n/pt-BR";

export interface Person {
  id: string;
  name: string;
  email: string;
  jobTitle: string | null;
  department: string | null;
  hoursPerWeek: string;
}

const columns: ColumnDef<Person, unknown>[] = [
  { header: t.persons.name, accessorKey: "name" },
  { header: t.persons.email, accessorKey: "email", cell: (c) => <span className="text-text-muted">{String(c.getValue())}</span> },
  { header: t.persons.jobTitle, accessorKey: "jobTitle" },
  { header: t.persons.department, accessorKey: "department" },
  {
    header: () => <span className="block text-right">{t.persons.hours}</span>,
    accessorKey: "hoursPerWeek",
    cell: (c) => <span className="num block text-right">{Number(c.getValue()).toLocaleString("pt-BR")}</span>,
  },
];

export function PersonsPage() {
  const q = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons") });
  return (
    <>
      <PageHeader title={t.persons.title} />
      {q.error instanceof ApiError && <BlockedPanel error={q.error.body} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.persons.empty} />}
    </>
  );
}
