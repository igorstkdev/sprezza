-- Decisão do Igor (09/12/2026): retirar a saúde declarada exige justificativa.
-- Na retirada declared_reason fica nulo; o motivo vem do contexto da transação
-- (app.audit_reason, gravado pelo serviço) e vai para audit_log.reason.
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
          coalesce(NEW.declared_reason, nullif(current_setting('app.audit_reason', true), '')),
          app_user_id(), nullif(current_setting('app.ip', true), ''));
  RETURN NULL;
END $$;
