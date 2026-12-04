import { useMemo } from "react";
import { useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { api, ApiError } from "../lib/api";
import { useOverloadAlerts } from "../lib/alerts";
import { PageHeader } from "../layout/AppLayout";
import { DataGrid } from "../components/DataGrid";
import { BlockedPanel } from "../components/BlockedPanel";
import { StatusPill } from "../components/StatusPill";
import { Button } from "../components/Button";
import { t } from "../i18n/pt-BR";

export interface Person {
  id: string;
  name: string;
  email: string;
  jobTitle: string | null;
  department: string | null;
  hoursPerWeek: string;
}

export function PersonsPage() {
  const q = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons") });
  const overload = useOverloadAlerts();
  const navigate = useNavigate();

  const columns = useMemo<ColumnDef<Person, unknown>[]>(
    () => [
      {
        header: t.persons.name,
        accessorKey: "name",
        cell: (c) => (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" className="-mx-3" onClick={() => navigate(`/pessoas/${c.row.original.id}`)}>
              {String(c.getValue())}
            </Button>
            {overload.has(c.row.original.id) && <StatusPill tone="warn">{t.overload.pill}</StatusPill>}
          </div>
        ),
      },
      { header: t.persons.email, accessorKey: "email", cell: (c) => <span className="text-text-muted">{String(c.getValue())}</span> },
      { header: t.persons.jobTitle, accessorKey: "jobTitle" },
      { header: t.persons.department, accessorKey: "department" },
      {
        header: () => <span className="block text-right">{t.persons.hours}</span>,
        accessorKey: "hoursPerWeek",
        cell: (c) => <span className="num block text-right">{Number(c.getValue()).toLocaleString("pt-BR")}</span>,
      },
    ],
    [overload, navigate],
  );

  return (
    <>
      <PageHeader title={t.persons.title} />
      {q.error instanceof ApiError && <BlockedPanel error={q.error.body} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.persons.empty} />}
    </>
  );
}
