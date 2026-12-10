-- Fatia 11 (revisão): o cartão só fica em coluna ativa do próprio quadro, e não
-- troca de quadro. Defesa no banco além do serviço.
CREATE OR REPLACE FUNCTION ops_card_column_same_board() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.board_id IS DISTINCT FROM OLD.board_id THEN
    RAISE EXCEPTION 'Cartão não muda de quadro' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' OR NEW.column_id IS DISTINCT FROM OLD.column_id THEN
    IF NOT EXISTS (
      SELECT 1 FROM ops_column c WHERE c.id = NEW.column_id AND c.board_id = NEW.board_id AND c.archived_at IS NULL
    ) THEN
      RAISE EXCEPTION 'A coluna precisa ser uma coluna ativa do quadro do cartão' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER ops_card_column_same_board BEFORE INSERT OR UPDATE OF column_id, board_id ON ops_card
  FOR EACH ROW EXECUTE FUNCTION ops_card_column_same_board();
