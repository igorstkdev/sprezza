-- Fatia 10: notificações (§9.2) e automações (AUT-01 a 05): RLS, grants,
-- AUT-05 no banco e a origem "automação" na auditoria (AUT-03).

-- AUT-03: o trigger genérico passa a gravar a automação que fez a escrita
-- (app.automation_id, definido pelo motor). A senha do SMTP nunca vai para a auditoria.
CREATE OR REPLACE FUNCTION audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_before jsonb;
  v_after jsonb;
  v_row jsonb;
  v_org uuid;
  v_entity uuid;
  v_secret text[] := ARRAY['password_hash', 'token_hash', 'password_enc'];
  v_access text[] := ARRAY['failed_attempts', 'locked_until', 'last_login_at', 'updated_at', 'updated_by'];
BEGIN
  IF TG_OP <> 'INSERT' THEN v_before := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN v_after := to_jsonb(NEW); END IF;

  IF TG_OP = 'UPDATE' AND (v_before - 'updated_at' - 'updated_by') = (v_after - 'updated_at' - 'updated_by') THEN
    RETURN NULL; -- nada mudou de fato
  END IF;

  IF TG_TABLE_NAME = 'app_user' AND TG_OP = 'UPDATE' THEN
    IF (v_before - v_access) = (v_after - v_access) THEN
      RETURN NULL;
    END IF;
    IF v_before->>'password_hash' IS DISTINCT FROM v_after->>'password_hash' THEN
      v_after := v_after || '{"password_changed": true}'::jsonb;
    END IF;
  END IF;

  v_before := v_before - v_secret;
  v_after := v_after - v_secret;
  v_row := coalesce(v_after, v_before);

  IF TG_TABLE_NAME = 'organization' THEN
    v_org := (v_row->>'id')::uuid;
  ELSE
    v_org := (v_row->>'org_id')::uuid;
  END IF;
  v_entity := coalesce((v_row->>'id')::uuid, v_org);

  INSERT INTO audit_log (org_id, entity_type, entity_id, action, before, after, reason, actor_user_id, actor_automation_id, ip)
  VALUES (
    v_org,
    TG_TABLE_NAME,
    v_entity,
    coalesce(nullif(current_setting('app.audit_action', true), '')::audit_action, lower(TG_OP)::audit_action),
    v_before,
    v_after,
    nullif(current_setting('app.audit_reason', true), ''),
    app_user_id(),
    nullif(current_setting('app.automation_id', true), '')::uuid,
    nullif(current_setting('app.ip', true), '')
  );
  RETURN NULL;
END $$;--> statement-breakpoint

-- automation: tabela de negócio (colunas padrão, auditoria, RLS, sem DELETE).
SELECT apply_business_table('automation');--> statement-breakpoint

-- automation_run: registro só de inclusão.
ALTER TABLE automation_run ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY org_isolation ON automation_run USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id());--> statement-breakpoint
GRANT SELECT, INSERT ON automation_run TO sprezza_app;--> statement-breakpoint
CREATE OR REPLACE FUNCTION automation_run_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Execução de automação registrada não muda nem some' USING ERRCODE = 'insufficient_privilege';
END $$;--> statement-breakpoint
CREATE TRIGGER automation_run_append_only BEFORE UPDATE OR DELETE ON automation_run
  FOR EACH ROW EXECUTE FUNCTION automation_run_append_only();--> statement-breakpoint

-- automation_event: fila interna do motor; só marca como processado.
ALTER TABLE automation_event ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY org_isolation ON automation_event USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (processed_at) ON automation_event TO sprezza_app;--> statement-breakpoint

-- notification: qualquer escrita da organização pode avisar alguém (INSERT);
-- cada usuário lê e marca só as suas; a varredura e a fila de e-mail rodam sem
-- usuário no contexto e veem todas da organização.
ALTER TABLE notification ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY notification_insert ON notification FOR INSERT WITH CHECK (org_id = app_org_id());--> statement-breakpoint
CREATE POLICY notification_own ON notification FOR SELECT
  USING (org_id = app_org_id() AND (user_id = app_user_id() OR app_user_id() IS NULL));--> statement-breakpoint
CREATE POLICY notification_own_update ON notification FOR UPDATE
  USING (org_id = app_org_id() AND (user_id = app_user_id() OR app_user_id() IS NULL))
  WITH CHECK (org_id = app_org_id());--> statement-breakpoint
GRANT SELECT, INSERT ON notification TO sprezza_app;--> statement-breakpoint
GRANT UPDATE (read_at, sent_at, attempts, next_attempt_at, last_error) ON notification TO sprezza_app;--> statement-breakpoint

-- notification_pref: preferências são lidas por quem avisa; só o dono grava.
ALTER TABLE notification_pref ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY notification_pref_read ON notification_pref FOR SELECT USING (org_id = app_org_id());--> statement-breakpoint
CREATE POLICY notification_pref_insert ON notification_pref FOR INSERT
  WITH CHECK (org_id = app_org_id() AND user_id = app_user_id());--> statement-breakpoint
CREATE POLICY notification_pref_update ON notification_pref FOR UPDATE
  USING (org_id = app_org_id() AND user_id = app_user_id())
  WITH CHECK (org_id = app_org_id() AND user_id = app_user_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON notification_pref TO sprezza_app;--> statement-breakpoint

-- AUT-05: aviso de aprovação pendente não pode ser desligado, nem pelo banco.
CREATE OR REPLACE FUNCTION notification_pref_approval_locked() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind IN ('cr_approval', 'gate_approval') AND NOT NEW.enabled THEN
    RAISE EXCEPTION 'AUT-05: notificação de aprovação pendente não pode ser silenciada' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER notification_pref_approval_locked BEFORE INSERT OR UPDATE ON notification_pref
  FOR EACH ROW EXECUTE FUNCTION notification_pref_approval_locked();--> statement-breakpoint

-- org_smtp: configuração da organização, auditada (sem a senha), sem DELETE.
CREATE TRIGGER org_smtp_std BEFORE INSERT OR UPDATE ON org_smtp FOR EACH ROW EXECUTE FUNCTION set_standard_columns();--> statement-breakpoint
CREATE TRIGGER org_smtp_audit AFTER INSERT OR UPDATE OR DELETE ON org_smtp FOR EACH ROW EXECUTE FUNCTION audit_row();--> statement-breakpoint
ALTER TABLE org_smtp ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY org_isolation ON org_smtp USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON org_smtp TO sprezza_app;
