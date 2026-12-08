-- Fatia 7 (Híbrido): RLS, auditoria e grants do time do pacote ágil e defesas
-- no banco da HIB-01 (ágil só em pacote de projeto Híbrido).

SELECT apply_business_table('agile_scope_member');--> statement-breakpoint

-- HIB-01: execução ágil só em pacote de trabalho (check já existe) de projeto Híbrido.
CREATE OR REPLACE FUNCTION wbs_node_check_agile() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_type project_type;
BEGIN
  IF NEW.execution_mode::text = 'agile' THEN
    SELECT type INTO v_type FROM project WHERE id = NEW.project_id;
    IF v_type IS DISTINCT FROM 'hybrid' THEN
      RAISE EXCEPTION 'wbs_node: execução ágil só em projeto Híbrido' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER wbs_node_agile BEFORE INSERT OR UPDATE OF execution_mode, project_id ON wbs_node
  FOR EACH ROW EXECUTE FUNCTION wbs_node_check_agile();--> statement-breakpoint

-- Escopo ágil de pacote: pacote ágil do mesmo projeto.
CREATE OR REPLACE FUNCTION agile_scope_check_wbs() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_mode wbs_execution_mode;
  v_project uuid;
BEGIN
  IF NEW.wbs_node_id IS NOT NULL AND NEW.archived_at IS NULL THEN
    SELECT execution_mode, project_id INTO v_mode, v_project FROM wbs_node WHERE id = NEW.wbs_node_id;
    IF v_mode IS DISTINCT FROM 'agile' OR v_project IS DISTINCT FROM NEW.project_id THEN
      RAISE EXCEPTION 'agile_scope: o escopo é de um pacote ágil do projeto' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER agile_scope_wbs BEFORE INSERT OR UPDATE OF wbs_node_id, project_id, archived_at ON agile_scope
  FOR EACH ROW EXECUTE FUNCTION agile_scope_check_wbs();
--> statement-breakpoint

-- Impedimentos já registrados no Scrum ficam no escopo do projeto.
UPDATE issue i SET agile_scope_id = a.id
  FROM agile_scope a
  WHERE i.kind = 'impediment' AND i.agile_scope_id IS NULL
    AND a.project_id = i.project_id AND a.wbs_node_id IS NULL AND a.archived_at IS NULL;
