-- Fatia 8a (Ferramentas de gestão): RLS, auditoria e grants de decisão, parte
-- interessada, Ishikawa e GUT; defesa no banco da FER-03.

SELECT apply_business_table('decision');--> statement-breakpoint
SELECT apply_business_table('stakeholder');--> statement-breakpoint
SELECT apply_business_table('ishikawa');--> statement-breakpoint
SELECT apply_business_table('gut_score');--> statement-breakpoint

-- FER-03: análise fechada (com causa confirmada, ação, responsável e prazo — check
-- ishikawa_closed_complete) é final: não reabre nem muda.
CREATE OR REPLACE FUNCTION ishikawa_closed_final() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status::text = 'closed' THEN
    RAISE EXCEPTION 'ishikawa: análise fechada não muda' USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;--> statement-breakpoint
CREATE TRIGGER ishikawa_closed_final BEFORE UPDATE OR DELETE ON ishikawa
  FOR EACH ROW EXECUTE FUNCTION ishikawa_closed_final();
