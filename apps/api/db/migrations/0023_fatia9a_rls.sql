-- Fatia 9a (saúde, alertas, Índice de Aderência): RLS e grants das tabelas novas,
-- imutabilidade do índice de dia fechado e auditoria da saúde declarada.

-- adherence_score: resultado de cálculo (§13, regra 8). Sem trigger de colunas padrão.
ALTER TABLE adherence_score ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY org_isolation ON adherence_score USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON adherence_score TO sprezza_app;--> statement-breakpoint

-- O valor do dia corrente é recalculado a cada varredura; um dia já sucedido por
-- outro (dia passado) não muda nem some, nem para o dono do banco.
CREATE OR REPLACE FUNCTION adherence_score_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Índice de Aderência gravado não pode ser apagado' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.project_id IS DISTINCT FROM OLD.project_id OR NEW.score_date IS DISTINCT FROM OLD.score_date THEN
    RAISE EXCEPTION 'Projeto e data do Índice de Aderência não mudam' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM adherence_score a WHERE a.project_id = OLD.project_id AND a.score_date > OLD.score_date) THEN
    RAISE EXCEPTION 'Índice de Aderência de dia passado é imutável' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER adherence_score_immutable BEFORE UPDATE OR DELETE ON adherence_score
  FOR EACH ROW EXECUTE FUNCTION adherence_score_immutable();--> statement-breakpoint

-- blocked_attempt: registro só de inclusão.
ALTER TABLE blocked_attempt ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY org_isolation ON blocked_attempt USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id());--> statement-breakpoint
GRANT SELECT, INSERT ON blocked_attempt TO sprezza_app;--> statement-breakpoint
CREATE OR REPLACE FUNCTION blocked_attempt_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tentativa bloqueada registrada não muda nem some' USING ERRCODE = 'insufficient_privilege';
END $$;--> statement-breakpoint
CREATE TRIGGER blocked_attempt_append_only BEFORE UPDATE OR DELETE ON blocked_attempt
  FOR EACH ROW EXECUTE FUNCTION blocked_attempt_append_only();--> statement-breakpoint

-- Saúde declarada (§8): só a mudança da declaração vai para a auditoria; o
-- recálculo da saúde calculada não (resultado de cálculo, muda a cada escrita).
CREATE OR REPLACE FUNCTION project_health_declared_audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_before jsonb := CASE WHEN TG_OP = 'UPDATE' THEN jsonb_build_object(
    'declared', OLD.declared, 'declared_reason', OLD.declared_reason, 'declared_by', OLD.declared_by,
    'declared_at', OLD.declared_at, 'project_id', OLD.project_id) END;
  v_after jsonb := jsonb_build_object(
    'declared', NEW.declared, 'declared_reason', NEW.declared_reason, 'declared_by', NEW.declared_by,
    'declared_at', NEW.declared_at, 'project_id', NEW.project_id,
    'overall_computed', NEW.overall);
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.declared IS NOT DISTINCT FROM NEW.declared
     AND OLD.declared_reason IS NOT DISTINCT FROM NEW.declared_reason
     AND OLD.declared_at IS NOT DISTINCT FROM NEW.declared_at THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.declared IS NULL THEN
    RETURN NULL;
  END IF;
  INSERT INTO audit_log (org_id, entity_type, entity_id, action, before, after, reason, actor_user_id, ip)
  VALUES (NEW.org_id, 'project_health', NEW.project_id, lower(TG_OP)::audit_action, v_before, v_after,
          NEW.declared_reason, app_user_id(), nullif(current_setting('app.ip', true), ''));
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER project_health_declared_audit AFTER INSERT OR UPDATE ON project_health
  FOR EACH ROW EXECUTE FUNCTION project_health_declared_audit();
