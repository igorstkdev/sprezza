-- Fatia 5a: RLS, auditoria e grants das tabelas do Tradicional II; imutabilidade
-- da baseline aprovada e do snapshot de EVM (TRD-16); RACI só em entrega (TRD-03).

SELECT apply_business_table('change_request');--> statement-breakpoint
SELECT apply_business_table('expense');--> statement-breakpoint
SELECT apply_business_table('risk');--> statement-breakpoint
SELECT apply_business_table('risk_review');--> statement-breakpoint
SELECT apply_business_table('raci_assignment');--> statement-breakpoint

-- Baseline aprovada é imutável (CLAUDE.md "Nunca": UPDATE/DELETE em baseline_item
-- aprovada). Só INSERT e SELECT para a aplicação, e trigger que recusa UPDATE e
-- DELETE até para o dono do banco.
SELECT apply_business_table('baseline');--> statement-breakpoint
SELECT apply_business_table('baseline_item');--> statement-breakpoint
SELECT apply_business_table('baseline_pv');--> statement-breakpoint
REVOKE UPDATE ON baseline, baseline_item, baseline_pv FROM sprezza_app;--> statement-breakpoint

CREATE OR REPLACE FUNCTION reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%: registro imutável', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;--> statement-breakpoint
CREATE TRIGGER baseline_immutable BEFORE UPDATE OR DELETE ON baseline
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();--> statement-breakpoint
CREATE TRIGGER baseline_item_immutable BEFORE UPDATE OR DELETE ON baseline_item
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();--> statement-breakpoint
CREATE TRIGGER baseline_pv_immutable BEFORE UPDATE OR DELETE ON baseline_pv
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();--> statement-breakpoint

-- evm_snapshot: resultado de cálculo (§13, regra 8), sem trigger de auditoria;
-- só INSERT e SELECT, e imutável (TRD-16).
ALTER TABLE evm_snapshot ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY org_isolation ON evm_snapshot USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id());--> statement-breakpoint
GRANT SELECT, INSERT ON evm_snapshot TO sprezza_app;--> statement-breakpoint
CREATE TRIGGER evm_snapshot_immutable BEFORE UPDATE OR DELETE ON evm_snapshot
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();--> statement-breakpoint

-- RACI: linha = entrega da EAP do mesmo projeto (§7.2).
CREATE OR REPLACE FUNCTION raci_check_deliverable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_kind wbs_kind;
  v_project uuid;
BEGIN
  SELECT kind, project_id INTO v_kind, v_project FROM wbs_node WHERE id = NEW.wbs_node_id;
  IF v_kind IS DISTINCT FROM 'deliverable' OR v_project IS DISTINCT FROM NEW.project_id THEN
    RAISE EXCEPTION 'raci_assignment: a linha do RACI é uma entrega do projeto' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER raci_deliverable BEFORE INSERT OR UPDATE OF wbs_node_id, project_id ON raci_assignment
  FOR EACH ROW EXECUTE FUNCTION raci_check_deliverable();--> statement-breakpoint

ALTER TABLE task ADD CONSTRAINT task_rework_of_fk FOREIGN KEY (rework_of_task_id) REFERENCES task(id);
