-- Fatia 10, revisão: toda execução de automação (inclusive "notificar", que não
-- escreve em tabela auditada) vai para audit_log com a automação e quem a
-- configurou (AUT-03).
CREATE TRIGGER automation_run_audit AFTER INSERT ON automation_run FOR EACH ROW EXECUTE FUNCTION audit_row();
