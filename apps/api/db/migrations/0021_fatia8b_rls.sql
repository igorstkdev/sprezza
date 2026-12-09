-- Fatia 8b (Ferramentas de gestão II): gates dos projetos existentes, RLS,
-- auditoria e grants de documento, versão, gate e Canvas; defesas no banco
-- da FER-05 (versão nunca sobrescrita) e de "gates só avançam" (§4.1).

-- Backfill antes dos triggers: os quatro gates de cada Tradicional/Híbrido, aprovados
-- conforme a fase atual. Sem a data exata da passagem, approved_at = updated_at do
-- projeto e approved_by fica nulo (escolha registrada em docs/progresso.md).
INSERT INTO gate (org_id, project_id, gate, status, approved_at)
SELECT p.org_id, p.id, g.code::gate_code,
       CASE WHEN g.ord < CASE p.phase::text
                           WHEN 'initiation' THEN 1 WHEN 'planning' THEN 2 WHEN 'execution' THEN 3
                           WHEN 'closing' THEN 4 WHEN 'closed' THEN 5 ELSE 1 END
            THEN 'approved'::gate_status ELSE 'pending'::gate_status END,
       CASE WHEN g.ord < CASE p.phase::text
                           WHEN 'initiation' THEN 1 WHEN 'planning' THEN 2 WHEN 'execution' THEN 3
                           WHEN 'closing' THEN 4 WHEN 'closed' THEN 5 ELSE 1 END
            THEN p.updated_at END
FROM project p
CROSS JOIN (VALUES ('g1', 1), ('g2', 2), ('g3', 3), ('g4', 4)) AS g(code, ord)
WHERE p.type::text IN ('traditional', 'hybrid');--> statement-breakpoint

SELECT apply_business_table('document');--> statement-breakpoint
SELECT apply_business_table('document_version');--> statement-breakpoint
SELECT apply_business_table('gate');--> statement-breakpoint
SELECT apply_business_table('project_canvas');--> statement-breakpoint

-- FER-05: versão gravada não muda nem some, nem para o dono do banco.
CREATE OR REPLACE FUNCTION document_version_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'document_version: versão de documento nunca é sobrescrita nem apagada (FER-05)'
    USING ERRCODE = 'check_violation';
END $$;--> statement-breakpoint
CREATE TRIGGER document_version_immutable BEFORE UPDATE OR DELETE ON document_version
  FOR EACH ROW EXECUTE FUNCTION document_version_immutable();--> statement-breakpoint

-- Gates só avançam (§4.1): aprovado não volta, a aprovação não muda, a evidência só cresce.
CREATE OR REPLACE FUNCTION gate_forward_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'gate: não é apagado' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.project_id IS DISTINCT FROM OLD.project_id OR NEW.gate IS DISTINCT FROM OLD.gate
     OR NEW.archived_at IS DISTINCT FROM OLD.archived_at THEN
    RAISE EXCEPTION 'gate: projeto, código e arquivamento não mudam' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status::text = 'approved' AND (NEW.status::text <> 'approved'
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at OR NEW.approved_by IS DISTINCT FROM OLD.approved_by) THEN
    RAISE EXCEPTION 'gate: gate aprovado não volta nem muda a aprovação' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT (OLD.evidence_document_ids <@ NEW.evidence_document_ids) THEN
    RAISE EXCEPTION 'gate: evidência só é acrescentada' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER gate_forward_only BEFORE UPDATE OR DELETE ON gate
  FOR EACH ROW EXECUTE FUNCTION gate_forward_only();
