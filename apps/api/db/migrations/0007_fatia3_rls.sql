-- Fatia 3: RLS, auditoria e grants das tabelas novas; status padrão do Simples;
-- "exatamente um alvo" em time_entry; função da varredura diária.

SELECT apply_business_table('simple_task_status');--> statement-breakpoint
SELECT apply_business_table('task');--> statement-breakpoint
SELECT apply_business_table('task_dependency');--> statement-breakpoint

-- project_health é resultado de cálculo (§13, regra 8): RLS e grants, sem trigger
-- de auditoria (cada recálculo geraria ruído) e sem DELETE.
ALTER TABLE project_health ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY org_isolation ON project_health USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON project_health TO sprezza_app;--> statement-breakpoint

-- Status padrão do Simples (§6.1) para as organizações que já existem.
-- As novas recebem os mesmos em createOrg (seed.ts).
INSERT INTO simple_task_status (org_id, name, category, position, is_default)
SELECT o.id, s.name, s.category::task_status, s.position, s.position = 0
FROM organization o
CROSS JOIN (VALUES ('Não iniciada', 'not_started', 0), ('Em andamento', 'in_progress', 1),
                   ('Concluída', 'completed', 2), ('Cancelada', 'cancelled', 3)) AS s(name, category, position);--> statement-breakpoint

-- Apontamentos da fatia 2 gravados sem alvo: cada projeto com algum ganha uma
-- tarefa que os recebe, para o check abaixo valer sem perder horas.
INSERT INTO task (org_id, project_id, code, name, status, simple_status_id, rank)
SELECT DISTINCT p.org_id, p.id, '0', 'Horas apontadas antes das tarefas', 'not_started'::task_status,
       CASE WHEN p.type = 'simple' THEN (SELECT st.id FROM simple_task_status st WHERE st.org_id = p.org_id AND st.is_default) END,
       '0'
FROM project p
JOIN time_entry te ON te.project_id = p.id
WHERE num_nonnulls(te.task_id, te.backlog_item_id, te.ops_card_id) = 0;--> statement-breakpoint

UPDATE time_entry te SET task_id = t.id
FROM task t
WHERE t.project_id = te.project_id AND t.code = '0' AND t.name = 'Horas apontadas antes das tarefas'
  AND num_nonnulls(te.task_id, te.backlog_item_id, te.ops_card_id) = 0;--> statement-breakpoint

ALTER TABLE "time_entry" ADD CONSTRAINT "time_entry_exactly_one_target"
  CHECK (num_nonnulls("time_entry"."task_id", "time_entry"."backlog_item_id", "time_entry"."ops_card_id") = 1);--> statement-breakpoint

-- Varredura diária (SIM-03, SIM-04): a aplicação percorre as organizações sem
-- ter org no contexto; esta função só devolve os ids.
CREATE OR REPLACE FUNCTION sweep_org_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT id FROM organization WHERE archived_at IS NULL ORDER BY id
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION sweep_org_ids() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION sweep_org_ids() TO sprezza_app;
