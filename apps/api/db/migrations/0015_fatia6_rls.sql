-- Fatia 6: RLS, auditoria e grants das tabelas do Scrum, e defesas no banco
-- das regras de bloqueio que não dependem de papel (SCR-05, 06, 19, DoD publicada).

SELECT apply_business_table('agile_scope');--> statement-breakpoint
SELECT apply_business_table('definition_of_done');--> statement-breakpoint
SELECT apply_business_table('product_goal');--> statement-breakpoint
SELECT apply_business_table('sprint');--> statement-breakpoint
SELECT apply_business_table('backlog_item');--> statement-breakpoint
SELECT apply_business_table('sprint_item');--> statement-breakpoint
SELECT apply_business_table('sprint_event');--> statement-breakpoint
SELECT apply_business_table('retro_action');--> statement-breakpoint

-- DoD publicada não muda: versão nova é outra linha.
REVOKE UPDATE ON definition_of_done FROM sprezza_app;--> statement-breakpoint
CREATE TRIGGER definition_of_done_immutable BEFORE UPDATE OR DELETE ON definition_of_done
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();--> statement-breakpoint

-- SCR-05 e SCR-06: Sprint Goal e datas só mudam em planejamento.
CREATE OR REPLACE FUNCTION sprint_locked_fields() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.state::text <> 'planning' AND (NEW.goal IS DISTINCT FROM OLD.goal
                                        OR NEW.start_date IS DISTINCT FROM OLD.start_date
                                        OR NEW.end_date IS DISTINCT FROM OLD.end_date) THEN
    RAISE EXCEPTION 'sprint: Sprint Goal e datas não mudam depois do início' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.state::text IN ('closed', 'cancelled') AND NEW.state IS DISTINCT FROM OLD.state THEN
    RAISE EXCEPTION 'sprint: estado final' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER sprint_locked_fields BEFORE UPDATE ON sprint
  FOR EACH ROW EXECUTE FUNCTION sprint_locked_fields();--> statement-breakpoint

-- SCR-19: Feito é estado final (o item não volta a outro estado nem sai da sprint).
CREATE OR REPLACE FUNCTION backlog_item_done_final() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status::text = 'done' AND (NEW.status IS DISTINCT FROM OLD.status
                                    OR NEW.sprint_id IS DISTINCT FROM OLD.sprint_id
                                    OR NEW.done_at IS DISTINCT FROM OLD.done_at
                                    OR NEW.dod_checks IS DISTINCT FROM OLD.dod_checks
                                    OR NEW.archived_at IS DISTINCT FROM OLD.archived_at) THEN
    RAISE EXCEPTION 'backlog_item: item Feito é final' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER backlog_item_done_final BEFORE UPDATE ON backlog_item
  FOR EACH ROW EXECUTE FUNCTION backlog_item_done_final();
