-- Decisão do Igor (03/12/2026): quando a Pessoa é arquivada, o usuário dela
-- não consegue mais entrar, e as sessões abertas deixam de valer.
CREATE OR REPLACE FUNCTION auth_find_user(p_username text)
RETURNS TABLE (id uuid, org_id uuid, password_hash text, active boolean, failed_attempts int, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.org_id, u.password_hash, u.active, u.failed_attempts, u.locked_until
  FROM app_user u
  JOIN person p ON p.id = u.person_id
  WHERE u.username = p_username AND u.archived_at IS NULL AND p.archived_at IS NULL
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION auth_find_session(p_token_hash text)
RETURNS TABLE (session_id uuid, user_id uuid, org_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.id, s.user_id, s.org_id
  FROM user_session s
  JOIN app_user u ON u.id = s.user_id
  JOIN person p ON p.id = u.person_id
  WHERE s.token_hash = p_token_hash
    AND s.revoked_at IS NULL
    AND s.expires_at > now()
    AND u.active
    AND u.archived_at IS NULL
    AND p.archived_at IS NULL
$$;
