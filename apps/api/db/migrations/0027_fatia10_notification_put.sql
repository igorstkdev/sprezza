-- Fatia 10: gravar aviso para outro usuário. INSERT ... ON CONFLICT exige que a
-- linha nova passe na política de leitura, e cada usuário só lê os seus avisos.
-- Esta função grava (sem duplicar pela dedupe_key) só para usuário da
-- organização do contexto; a leitura continua restrita ao dono do aviso.
CREATE OR REPLACE FUNCTION notification_put(
  p_user uuid, p_kind text, p_channel notification_channel, p_project uuid, p_entity_type text, p_entity uuid,
  p_key text, p_title text, p_payload jsonb
) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO notification (org_id, user_id, kind, channel, project_id, entity_type, entity_id, dedupe_key, title, payload)
  SELECT app_org_id(), p_user, p_kind, p_channel, p_project, p_entity_type, p_entity, p_key, p_title, p_payload
  WHERE app_org_id() IS NOT NULL
    AND EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_user AND u.org_id = app_org_id())
    AND (p_project IS NULL OR EXISTS (SELECT 1 FROM project p WHERE p.id = p_project AND p.org_id = app_org_id()))
  ON CONFLICT (user_id, channel, dedupe_key) DO NOTHING
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION notification_put(uuid, text, notification_channel, uuid, text, uuid, text, text, jsonb) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION notification_put(uuid, text, notification_channel, uuid, text, uuid, text, text, jsonb) TO sprezza_app;
