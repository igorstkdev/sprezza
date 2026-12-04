-- Fatia 2: time_entry e alert recebem o mesmo tratamento das tabelas de
-- negócio da fatia 1 (0002): colunas padrão, auditoria (NUC-04), RLS por
-- org_id (NUC-03) e grants sem DELETE (NUC-08).
--
-- apply_business_table(t) concentra esses cinco passos para as próximas fatias.
CREATE OR REPLACE FUNCTION apply_business_table(t text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_standard_columns()', t || '_std', t);
  EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION audit_row()', t || '_audit', t);
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY org_isolation ON %I USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id())', t);
  -- Sem DELETE: exclusão é lógica (NUC-08).
  EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO sprezza_app', t);
END $$;--> statement-breakpoint

SELECT apply_business_table('time_entry');--> statement-breakpoint
SELECT apply_business_table('alert');
