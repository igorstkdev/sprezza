import { useMemo } from "react";
import { useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { api, ApiError } from "../lib/api";
import { PageHeader } from "../layout/AppLayout";
import { DataGrid } from "../components/DataGrid";
import { StatusPill } from "../components/StatusPill";
import { Button } from "../components/Button";
import { BlockedPanel } from "../components/BlockedPanel";
import { t } from "../i18n/pt-BR";

export interface Project {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
}

const columns = (open: (id: string) => void): ColumnDef<Project, unknown>[] => [
  { header: t.projects.code, accessorKey: "code", cell: (c) => <span className="num">{String(c.getValue())}</span> },
  {
    header: t.projects.name,
    accessorKey: "name",
    cell: (c) => (
      <Button size="sm" variant="ghost" className="-mx-3" onClick={() => open(c.row.original.id)}>
        {String(c.getValue())}
      </Button>
    ),
  },
  { header: t.projects.type, accessorKey: "type", cell: (c) => t.projects.types[String(c.getValue())] },
  {
    header: t.projects.status,
    accessorKey: "status",
    cell: (c) => <StatusPill tone={c.getValue() === "active" ? "accent" : "neutral"}>{t.projects.statuses[String(c.getValue())]}</StatusPill>,
  },
];

export function ProjectsPage() {
  const navigate = useNavigate();
  const cols = useMemo(() => columns((id) => navigate(`/projetos/${id}`)), [navigate]);
  const q = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("GET", "/api/projects") });
  return (
    <>
      <PageHeader title={t.projects.title} />
      {q.error instanceof ApiError && <BlockedPanel error={q.error.body} />}
      {q.data && <DataGrid data={q.data} columns={cols} empty={t.projects.empty} />}
    </>
  );
}
