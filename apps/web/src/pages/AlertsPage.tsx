import { useState } from "react";
import { Link } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import type { RuleErrorBody } from "@sprezza/shared";
import { PageHeader } from "../layout/AppLayout";
import { alertResolvePath, useAcknowledgeAlert, useAlerts, type AlertRow } from "../lib/alerts";
import { asRuleError, fmtDate } from "../lib/format";
import { Button } from "../components/Button";
import { BlockedPanel } from "../components/BlockedPanel";
import { DataGrid } from "../components/DataGrid";
import { StatusPill } from "../components/StatusPill";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";

type Tab = "open" | "acknowledged" | "resolved";
const TABS: Tab[] = ["open", "acknowledged", "resolved"];

export function AlertsPage() {
  const [tab, setTab] = useState<Tab>("open");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const alerts = useAlerts();
  const ack = useAcknowledgeAlert();
  const toast = useToast();

  async function acknowledge(id: string) {
    setError(null);
    try {
      await ack.mutateAsync(id);
      toast(t.alertsPage.acknowledged);
    } catch (e) {
      setError(asRuleError(e));
    }
  }

  const all = alerts.data ?? [];
  const rows = all.filter((a) => (tab === "resolved" ? !!a.resolvedAt : tab === "acknowledged" ? !a.resolvedAt && !!a.acknowledgedAt : !a.resolvedAt));

  const columns: ColumnDef<AlertRow, unknown>[] = [
    {
      header: t.alertsPage.colSeverity,
      cell: ({ row }) => (
        <StatusPill tone={row.original.severity === "critical" ? "critical" : "warn"}>
          {t.alertsPage.severity[row.original.severity] ?? row.original.severity}
        </StatusPill>
      ),
    },
    { header: t.alertsPage.colTitle, accessorKey: "title" },
    { header: t.alertsPage.colRule, cell: ({ row }) => <span className="num">{row.original.ruleCode}</span> },
    {
      header: t.alertsPage.colProject,
      cell: ({ row }) =>
        row.original.projectId ? (
          <Link to={`/projetos/${row.original.projectId}`} className="text-accent hover:underline">
            {row.original.projectCode} · {row.original.projectName}
          </Link>
        ) : (
          t.alertsPage.noProject
        ),
    },
    { header: t.alertsPage.colOwner, cell: ({ row }) => row.original.ownerName ?? t.alertsPage.noProject },
    { header: t.alertsPage.colOpened, cell: ({ row }) => <span className="num">{fmtDate(row.original.openedAt)}</span> },
    {
      header: t.alertsPage.colStatus,
      cell: ({ row }) => {
        const a = row.original;
        if (a.resolvedAt) return t.alertsPage.statusResolved(fmtDate(a.resolvedAt));
        if (a.acknowledgedAt) return t.alertsPage.statusAck(a.acknowledgedByName ?? "", fmtDate(a.acknowledgedAt));
        return t.alertsPage.statusOpen;
      },
    },
    {
      header: t.alertsPage.colActions,
      cell: ({ row }) => {
        const a = row.original;
        if (a.resolvedAt) return null;
        const path = alertResolvePath(a);
        return (
          <div className="flex gap-2">
            {!a.acknowledgedAt && (
              <Button size="sm" onClick={() => acknowledge(a.id)} disabled={ack.isPending}>
                {t.alertsPage.acknowledge}
              </Button>
            )}
            {path && (
              <Link
                to={path}
                className="inline-flex items-center h-8 px-3 rounded-md border border-border-strong bg-surface text-label text-text hover:bg-surface-muted transition-colors duration-150"
              >
                {t.alertsPage.resolve}
              </Link>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader title={t.alertsPage.title} subtitle={t.alertsPage.subtitle} />
      <div role="tablist" aria-label={t.alertsPage.tabsLabel} className="flex gap-1 border-b border-border">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className="h-10 px-4 -mb-px bg-transparent border-0 border-b-2 border-transparent text-body text-text-muted cursor-pointer transition-colors duration-150 ease-out hover:text-text aria-selected:text-accent aria-selected:border-accent aria-selected:font-medium"
          >
            {t.alertsPage.tabs[k]}
          </button>
        ))}
      </div>
      {alerts.error && <BlockedPanel error={asRuleError(alerts.error)} />}
      {error && <BlockedPanel error={error} />}
      <DataGrid data={rows} columns={columns} empty={t.alertsPage.empty} />
    </>
  );
}
