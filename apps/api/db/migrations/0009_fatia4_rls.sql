-- Fatia 4: RLS, auditoria e grants das tabelas do Tradicional; integridade da EAP.

SELECT apply_business_table('charter');--> statement-breakpoint
SELECT apply_business_table('wbs_node');--> statement-breakpoint

-- cpm_result é resultado de cálculo (§13, regra 8): RLS e grants, sem trigger
-- de auditoria e sem DELETE (linhas de tarefa arquivada ficam e são ignoradas).
ALTER TABLE cpm_result ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY org_isolation ON cpm_result USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON cpm_result TO sprezza_app;--> statement-breakpoint

ALTER TABLE wbs_node ADD CONSTRAINT wbs_node_parent_id_fk FOREIGN KEY (parent_id) REFERENCES wbs_node(id);--> statement-breakpoint

-- Hierarquia estrita (§4.3): Entrega sob Fase; Pacote sob Entrega; mesmo projeto.
CREATE OR REPLACE FUNCTION wbs_node_check_parent() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_kind wbs_kind;
  v_project uuid;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT kind, project_id INTO v_kind, v_project FROM wbs_node WHERE id = NEW.parent_id;
  IF v_project IS DISTINCT FROM NEW.project_id THEN
    RAISE EXCEPTION 'wbs_node: pai de outro projeto' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT ((NEW.kind = 'deliverable' AND v_kind = 'phase') OR (NEW.kind = 'work_package' AND v_kind = 'deliverable')) THEN
    RAISE EXCEPTION 'wbs_node: % não pode ficar sob %', NEW.kind, v_kind USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER wbs_node_parent BEFORE INSERT OR UPDATE OF parent_id, kind, project_id ON wbs_node
  FOR EACH ROW EXECUTE FUNCTION wbs_node_check_parent();--> statement-breakpoint

-- §13: no Tradicional, tarefa só dentro de pacote de trabalho do mesmo projeto;
-- no Simples, wbs_node_id é nulo.
CREATE OR REPLACE FUNCTION task_check_wbs() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_type project_type;
  v_kind wbs_kind;
  v_project uuid;
BEGIN
  SELECT type INTO v_type FROM project WHERE id = NEW.project_id;
  IF v_type = 'simple' THEN
    IF NEW.wbs_node_id IS NOT NULL THEN
      RAISE EXCEPTION 'task: tarefa do Simples não tem EAP' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF v_type IN ('traditional', 'hybrid') THEN
    SELECT kind, project_id INTO v_kind, v_project FROM wbs_node WHERE id = NEW.wbs_node_id;
    IF v_kind IS DISTINCT FROM 'work_package' OR v_project IS DISTINCT FROM NEW.project_id THEN
      RAISE EXCEPTION 'task: no Tradicional a tarefa fica num pacote de trabalho do projeto' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER task_wbs BEFORE INSERT OR UPDATE OF wbs_node_id, project_id ON task
  FOR EACH ROW EXECUTE FUNCTION task_check_wbs();
