// Início (pedido do Igor, 14/12/2026): os painéis dos projetos de quem entrou, a saúde
// do conjunto, os quadros e os alertas abertos. Tudo vem pronto do servidor.
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { BellRing, ChevronRight, Kanban } from "lucide-react";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { useAlerts } from "../lib/alerts";
import { useOpsBoards } from "../lib/ops";
import { PageHeader } from "../layout/AppLayout";
import { ProjectPanel, HealthStrip } from "../components/ProjectPanel";
import { t } from "../i18n/pt-BR";
import type { Project } from "./ProjectsPage";

const h = t.ui.home;

function SectionTitle({ title, to, link }: { title: string; to: string; link: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <h2 className="m-0 text-section-title tracking-[-0.02em]">{title}</h2>
      <Link to={to} className="inline-flex items-center gap-0.5 text-label text-accent no-underline hover:underline">
        {link}
        <ChevronRight size={14} aria-hidden />
      </Link>
    </div>
  );
}

export function HomePage() {
  const { session } = useSession();
  const first = session!.user.personName.split(" ")[0] ?? "";
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("GET", "/api/projects") });
  const boards = useOpsBoards();
  const alerts = useAlerts();
  const list = projects.data ?? [];
  const active = list.filter((p) => p.status === "active");
  const openAlerts = (alerts.data ?? []).filter((a) => !a.resolvedAt).length;

  return (
    <>
      <PageHeader title={t.home.greeting(first)} subtitle={h.subtitle} />

      <section className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" aria-label={h.healthTitle}>
        <div className="bg-surface border border-border rounded-lg p-6 flex flex-col gap-5">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="m-0 text-subtitle">{h.healthTitle}</h2>
            <span className="text-label text-text-muted">{h.active(active.length)}</span>
          </div>
          {projects.isSuccess && <HealthStrip projects={list} />}
        </div>
        <Link
          to="/alertas"
          className={`group rounded-lg p-6 flex flex-col justify-between gap-6 no-underline transition-colors duration-150 ${openAlerts > 0 ? "bg-selected text-on-selected" : "bg-surface border border-border text-text"}`}
        >
          <span className={`grid place-items-center size-11 rounded-full ${openAlerts > 0 ? "bg-brand text-brand-ink" : "bg-surface-muted text-text-muted"}`}>
            <BellRing size={20} aria-hidden />
          </span>
          <span className="flex flex-col gap-1">
            <span className="text-subtitle">{openAlerts > 0 ? h.openAlerts(openAlerts) : h.noAlerts}</span>
            <span className={`inline-flex items-center gap-0.5 text-label ${openAlerts > 0 ? "text-on-selected/75" : "text-text-muted"}`}>
              {h.seeAlerts}
              <ChevronRight size={14} aria-hidden className="transition-transform duration-150 group-hover:translate-x-0.5" />
            </span>
          </span>
        </Link>
      </section>

      <section className="flex flex-col gap-4" aria-label={h.yourProjects}>
        <SectionTitle title={h.yourProjects} to="/projetos" link={h.seeAll} />
        {projects.isSuccess && active.length === 0 && (
          <div className="bg-surface border border-dashed border-border-strong rounded-lg px-6 py-10 text-center text-text-muted">{t.home.empty}</div>
        )}
        <ul className="m-0 p-0 list-none grid gap-4 grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
          {active.slice(0, 8).map((p) => (
            <li key={p.id}>
              <ProjectPanel project={p} />
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-4" aria-label={h.yourBoards}>
        <SectionTitle title={h.yourBoards} to="/quadros" link={h.seeBoards} />
        {boards.isSuccess && (boards.data ?? []).length === 0 && <p className="m-0 text-text-muted">{h.boardsEmpty}</p>}
        <ul className="m-0 p-0 list-none grid gap-3 grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
          {(boards.data ?? []).slice(0, 6).map((b) => (
            <li key={b.id}>
              <Link
                to={`/quadros/${b.id}`}
                className="flex items-center gap-3 bg-surface border border-border rounded-lg px-4 py-3 text-text no-underline transition-colors duration-150 hover:border-type-ops"
              >
                <span className="grid place-items-center size-9 shrink-0 rounded-[10px] bg-type-ops-soft text-type-ops">
                  <Kanban size={17} aria-hidden />
                </span>
                <span className="flex flex-col min-w-0">
                  <span className="text-label truncate">{b.name}</span>
                  <span className="text-caption text-text-muted truncate">
                    {t.ops.cards(b.cardCount)}
                    {b.project ? ` · ${b.project.code}` : ""}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
