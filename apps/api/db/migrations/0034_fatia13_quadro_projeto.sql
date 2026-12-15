ALTER TABLE "ops_board" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "ops_board" ADD CONSTRAINT "ops_board_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ops_board_project_idx" ON "ops_board" USING btree ("project_id");--> statement-breakpoint
-- OPS-08: o projeto vinculado é da mesma organização do quadro (defesa no banco além do serviço).
CREATE OR REPLACE FUNCTION ops_board_project_same_org() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.project_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM project p WHERE p.id = NEW.project_id AND p.org_id = NEW.org_id
  ) THEN
    RAISE EXCEPTION 'O projeto vinculado precisa ser da organização do quadro' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER ops_board_project_same_org BEFORE INSERT OR UPDATE OF project_id ON ops_board
  FOR EACH ROW EXECUTE FUNCTION ops_board_project_same_org();
