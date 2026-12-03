-- Fatia 1: auditoria (NUC-04, NUC-05), colunas padrão, RLS (NUC-03),
-- exclusão lógica (NUC-08: o papel da aplicação não tem DELETE),
-- funções de autenticação e grants do papel sprezza_app.

-- ============ audit_log (append-only, particionado por mês) ============
CREATE SEQUENCE audit_log_id_seq AS bigint;--> statement-breakpoint
CREATE TABLE audit_log (
  id bigint NOT NULL DEFAULT nextval('audit_log_id_seq'),
  org_id uuid NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  action audit_action NOT NULL,
  before jsonb,
  after jsonb,
  reason text,
  actor_user_id uuid,
  actor_automation_id uuid,
  ip text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, occurred_at)
) PARTITION BY RANGE (occurred_at);--> statement-breakpoint
ALTER SEQUENCE audit_log_id_seq OWNED BY audit_log.id;--> statement-breakpoint
CREATE INDEX audit_log_entity_idx ON audit_log (entity_type, entity_id, occurred_at);--> statement-breakpoint
CREATE INDEX audit_log_org_idx ON audit_log (org_id, occurred_at);--> statement-breakpoint
CREATE TABLE audit_log_default PARTITION OF audit_log DEFAULT;--> statement-breakpoint

-- NUC-05: nenhum papel altera ou apaga auditoria (o trigger vale até para o dono).
CREATE OR REPLACE FUNCTION audit_log_block() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'NUC-05 O registro de auditoria não pode ser alterado nem apagado'
    USING ERRCODE = 'insufficient_privilege';
END $$;--> statement-breakpoint
CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_block();--> statement-breakpoint
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_block();--> statement-breakpoint

-- Partições mensais: mês corrente + p_months à frente. Chamada aqui e no início da API.
CREATE OR REPLACE FUNCTION audit_ensure_partitions(p_months int DEFAULT 3) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  m date;
  part text;
BEGIN
  FOR i IN 0..p_months LOOP
    m := (date_trunc('month', now()) + make_interval(months => i))::date;
    part := 'audit_log_' || to_char(m, 'YYYY_MM');
    IF to_regclass(part) IS NULL THEN
      EXECUTE format('CREATE TABLE %I PARTITION OF audit_log FOR VALUES FROM (%L) TO (%L)',
                     part, m, (m + interval '1 month')::date);
    END IF;
  END LOOP;
END $$;--> statement-breakpoint
SELECT audit_ensure_partitions(3);--> statement-breakpoint

-- NUC-04: trigger genérico de auditoria (antes/depois).
-- Segredos (password_hash, token_hash) nunca vão para a auditoria; a troca de
-- senha aparece como "password_changed": true (USR-04).
-- Decisão do Igor (03/12/2026): mudança só de último acesso, tentativas falhas
-- ou bloqueio vai para o log de acesso, não para audit_log (§11.3).
CREATE OR REPLACE FUNCTION audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_before jsonb;
  v_after jsonb;
  v_row jsonb;
  v_org uuid;
  v_entity uuid;
  v_secret text[] := ARRAY['password_hash', 'token_hash'];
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

  INSERT INTO audit_log (org_id, entity_type, entity_id, action, before, after, reason, actor_user_id, ip)
  VALUES (
    v_org,
    TG_TABLE_NAME,
    v_entity,
    coalesce(nullif(current_setting('app.audit_action', true), '')::audit_action, lower(TG_OP)::audit_action),
    v_before,
    v_after,
    nullif(current_setting('app.audit_reason', true), ''),
    app_user_id(),
    nullif(current_setting('app.ip', true), '')
  );
  RETURN NULL;
END $$;--> statement-breakpoint

-- Colunas padrão: created_* imutáveis; updated_* sempre do contexto.
CREATE OR REPLACE FUNCTION set_standard_columns() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.created_by := app_user_id();
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
  END IF;
  NEW.updated_at := now();
  NEW.updated_by := app_user_id();
  RETURN NEW;
END $$;--> statement-breakpoint

-- custom_field_def.key é imutável depois de criado (modelo de dados, Núcleo).
CREATE OR REPLACE FUNCTION custom_field_key_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.key IS DISTINCT FROM OLD.key OR NEW.entity_type IS DISTINCT FROM OLD.entity_type THEN
    RAISE EXCEPTION 'A chave de um campo personalizado não pode mudar depois de criada'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER custom_field_def_key_immutable BEFORE UPDATE ON custom_field_def
  FOR EACH ROW EXECUTE FUNCTION custom_field_key_immutable();--> statement-breakpoint

-- rate_card: vigências sem sobreposição para a mesma pessoa ou cargo.
ALTER TABLE rate_card ADD CONSTRAINT rate_card_no_overlap EXCLUDE USING gist (
  org_id WITH =,
  (coalesce(person_id::text, 'job:' || job_title)) WITH =,
  daterange(valid_from, valid_to, '[]') WITH &&
) WHERE (archived_at IS NULL);--> statement-breakpoint

-- ============ triggers, RLS e grants por tabela ============
DO $$
DECLARE
  t text;
  business text[] := ARRAY[
    'organization', 'org_policy', 'work_calendar', 'holiday', 'person', 'app_user',
    'viewer_scope', 'rate_card', 'absence', 'custom_field_def',
    'portfolio', 'program', 'project', 'project_member'
  ];
BEGIN
  FOREACH t IN ARRAY business LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_standard_columns()', t || '_std', t);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION audit_row()', t || '_audit', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    IF t = 'organization' THEN
      EXECUTE 'CREATE POLICY org_isolation ON organization USING (id = app_org_id()) WITH CHECK (id = app_org_id())';
      EXECUTE 'GRANT SELECT, UPDATE ON organization TO sprezza_app';
    ELSE
      EXECUTE format('CREATE POLICY org_isolation ON %I USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id())', t);
      -- Sem DELETE: exclusão é lógica (NUC-08).
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO sprezza_app', t);
    END IF;
  END LOOP;
END $$;--> statement-breakpoint

ALTER TABLE user_session ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY org_isolation ON user_session USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON user_session TO sprezza_app;--> statement-breakpoint

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY org_isolation ON audit_log FOR SELECT USING (org_id = app_org_id());--> statement-breakpoint
-- Só leitura: quem grava é o trigger audit_row (SECURITY DEFINER).
GRANT SELECT ON audit_log TO sprezza_app;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO sprezza_app;--> statement-breakpoint

-- ============ autenticação (antes de existir org no contexto) ============
CREATE OR REPLACE FUNCTION auth_find_user(p_username text)
RETURNS TABLE (id uuid, org_id uuid, password_hash text, active boolean, failed_attempts int, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.org_id, u.password_hash, u.active, u.failed_attempts, u.locked_until
  FROM app_user u
  WHERE u.username = p_username AND u.archived_at IS NULL
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION auth_find_session(p_token_hash text)
RETURNS TABLE (session_id uuid, user_id uuid, org_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.id, s.user_id, s.org_id
  FROM user_session s
  JOIN app_user u ON u.id = s.user_id
  WHERE s.token_hash = p_token_hash
    AND s.revoked_at IS NULL
    AND s.expires_at > now()
    AND u.active
    AND u.archived_at IS NULL
$$;--> statement-breakpoint

REVOKE ALL ON FUNCTION audit_ensure_partitions(int) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION audit_ensure_partitions(int) TO sprezza_app;--> statement-breakpoint
REVOKE ALL ON FUNCTION auth_find_user(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth_find_user(text) TO sprezza_app;--> statement-breakpoint
REVOKE ALL ON FUNCTION auth_find_session(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth_find_session(text) TO sprezza_app;
