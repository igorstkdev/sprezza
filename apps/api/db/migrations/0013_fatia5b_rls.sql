-- Fatia 5b: RLS, auditoria e grants de issue, lição aprendida e termo de encerramento.

SELECT apply_business_table('issue');--> statement-breakpoint
SELECT apply_business_table('lesson_learned');--> statement-breakpoint
SELECT apply_business_table('closure_term');--> statement-breakpoint

-- Aceite é final (decisão do Igor, 07/12/2026): uma entrega aceita ou cancelada
-- não volta a ficar pendente, nem muda de aceite para cancelada.
CREATE OR REPLACE FUNCTION wbs_node_closure_final() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.accepted_at IS NOT NULL AND (NEW.accepted_at IS DISTINCT FROM OLD.accepted_at
                                       OR NEW.accepted_by IS DISTINCT FROM OLD.accepted_by
                                       OR NEW.archived_at IS DISTINCT FROM OLD.archived_at))
     OR (OLD.cancelled_at IS NOT NULL AND (NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at
                                          OR NEW.cancelled_by_cr_id IS DISTINCT FROM OLD.cancelled_by_cr_id)) THEN
    RAISE EXCEPTION 'wbs_node: aceite ou cancelamento da entrega é final' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER wbs_node_closure_final BEFORE UPDATE OF accepted_at, accepted_by, archived_at, cancelled_at, cancelled_by_cr_id ON wbs_node
  FOR EACH ROW EXECUTE FUNCTION wbs_node_closure_final();--> statement-breakpoint

-- Termo aprovado pelo patrocinador fica somente leitura (TRD-15).
CREATE OR REPLACE FUNCTION closure_term_approved_final() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.approved_at IS NOT NULL THEN
    RAISE EXCEPTION 'closure_term: termo aprovado não muda' USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;--> statement-breakpoint
CREATE TRIGGER closure_term_approved_final BEFORE UPDATE OR DELETE ON closure_term
  FOR EACH ROW EXECUTE FUNCTION closure_term_approved_final();
