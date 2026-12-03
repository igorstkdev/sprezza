import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { api, ApiError } from "../lib/api";
import { PageHeader } from "../layout/AppLayout";
import { DataGrid } from "../components/DataGrid";
import { StatusPill } from "../components/StatusPill";
import { BlockedPanel } from "../components/BlockedPanel";
import { t } from "../i18n/pt-BR";

interface Project {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
}

const columns: ColumnDef<Project, unknown>[] = [
  { header: t.projects.code, accessorKey: "code", cell: (c) => <span className="num">{String(c.getValue())}</span> },
  { header: t.projects.name, accessorKey: "name" },
  { header: t.projects.type, accessorKey: "type", cell: (c) => t.projects.types[String(c.getValue())] },
  {
    header: t.projects.status,
    accessorKey: "status",
    cell: (c) => <StatusPill tone={c.getValue() === "active" ? "accent" : "neutral"}>{t.projects.statuses[String(c.getValue())]}</StatusPill>,
  },
];

export function ProjectsPage() {
  const q = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("GET", "/api/projects") });
  return (
    <>
      <PageHeader title={t.projects.title} />
      {q.error instanceof ApiError && <BlockedPanel error={q.error.body} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.projects.empty} />}
    </>
  );
}
