-- Fatia 11: Quadro Operacional (§6.2). RLS por organização (NUC-03), auditoria
-- (NUC-04), sem DELETE (NUC-08), movimentos só de inclusão (OPS-03) e cartão
-- convertido somente leitura também no banco (OPS-05).

SELECT apply_business_table('ops_board');--> statement-breakpoint
SELECT apply_business_table('ops_board_member');--> statement-breakpoint
SELECT apply_business_table('ops_column');--> statement-breakpoint
SELECT apply_business_table('ops_card');--> statement-breakpoint

-- ops_card_move: base das métricas; só inclusão, nem o dono altera.
ALTER TABLE ops_card_move ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY org_isolation ON ops_card_move USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id());--> statement-breakpoint
GRANT SELECT, INSERT ON ops_card_move TO sprezza_app;--> statement-breakpoint
CREATE OR REPLACE FUNCTION ops_card_move_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'OPS-03: movimento de cartão registrado não muda nem some' USING ERRCODE = 'insufficient_privilege';
END $$;--> statement-breakpoint
CREATE TRIGGER ops_card_move_append_only BEFORE UPDATE OR DELETE ON ops_card_move
  FOR EACH ROW EXECUTE FUNCTION ops_card_move_append_only();--> statement-breakpoint

-- O movimento é gravado pelo banco sempre que o cartão nasce ou muda de coluna:
-- o serviço não consegue esquecer de registrar.
CREATE OR REPLACE FUNCTION ops_card_track_move() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO ops_card_move (org_id, card_id, from_column_id, to_column_id, moved_at, moved_by)
    VALUES (NEW.org_id, NEW.id, NULL, NEW.column_id, NEW.created_at, app_user_id());
  ELSIF NEW.column_id IS DISTINCT FROM OLD.column_id THEN
    INSERT INTO ops_card_move (org_id, card_id, from_column_id, to_column_id, moved_at, moved_by)
    VALUES (NEW.org_id, NEW.id, OLD.column_id, NEW.column_id, now(), app_user_id());
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER ops_card_track_move AFTER INSERT OR UPDATE OF column_id ON ops_card
  FOR EACH ROW EXECUTE FUNCTION ops_card_track_move();--> statement-breakpoint

-- OPS-05: cartão convertido não muda mais (nem a conversão é desfeita).
CREATE OR REPLACE FUNCTION ops_card_converted_locked() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.converted_project_id IS NOT NULL
     AND (to_jsonb(NEW) - 'updated_at' - 'updated_by') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at' - 'updated_by') THEN
    RAISE EXCEPTION 'OPS-05: cartão convertido em projeto é somente leitura' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER ops_card_converted_locked BEFORE UPDATE ON ops_card
  FOR EACH ROW EXECUTE FUNCTION ops_card_converted_locked();
