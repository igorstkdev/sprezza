ALTER TYPE "public"."global_role" ADD VALUE 'owner' BEFORE 'admin';--> statement-breakpoint
CREATE TABLE "company" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"name" text NOT NULL,
	"short_name" text NOT NULL,
	"logo" text,
	CONSTRAINT "company_org_short_uq" UNIQUE("org_id","short_name")
);
--> statement-breakpoint
CREATE TABLE "project_company" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"company_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_user" ADD COLUMN "company_scope_id" uuid;--> statement-breakpoint
ALTER TABLE "app_user" ADD COLUMN "avatar" text;--> statement-breakpoint
ALTER TABLE "app_user" ADD COLUMN "bio" text;--> statement-breakpoint
ALTER TABLE "app_user" ADD COLUMN "home_page" text;--> statement-breakpoint
ALTER TABLE "ops_board" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "company" ADD CONSTRAINT "company_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_company" ADD CONSTRAINT "project_company_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_company" ADD CONSTRAINT "project_company_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_company" ADD CONSTRAINT "project_company_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_company_uq" ON "project_company" USING btree ("project_id","company_id") WHERE archived_at is null;--> statement-breakpoint
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_company_scope_id_company_id_fk" FOREIGN KEY ("company_scope_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_board" ADD CONSTRAINT "ops_board_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person" ADD CONSTRAINT "person_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
SELECT apply_business_table('company');--> statement-breakpoint
SELECT apply_business_table('project_company');--> statement-breakpoint
-- GRP: a empresa referenciada é da mesma organização (defesa no banco além do serviço).
CREATE OR REPLACE FUNCTION company_same_org() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  cid uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
BEGIN
  IF cid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM company c WHERE c.id = cid AND c.org_id = NEW.org_id) THEN
    RAISE EXCEPTION 'A empresa precisa ser da mesma organização' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER person_company_same_org BEFORE INSERT OR UPDATE OF company_id ON person
  FOR EACH ROW EXECUTE FUNCTION company_same_org('company_id');--> statement-breakpoint
CREATE TRIGGER app_user_company_same_org BEFORE INSERT OR UPDATE OF company_scope_id ON app_user
  FOR EACH ROW EXECUTE FUNCTION company_same_org('company_scope_id');--> statement-breakpoint
CREATE TRIGGER project_company_lead_same_org BEFORE INSERT OR UPDATE OF company_id ON project
  FOR EACH ROW EXECUTE FUNCTION company_same_org('company_id');--> statement-breakpoint
CREATE TRIGGER ops_board_company_same_org BEFORE INSERT OR UPDATE OF company_id ON ops_board
  FOR EACH ROW EXECUTE FUNCTION company_same_org('company_id');--> statement-breakpoint
CREATE TRIGGER project_company_same_org BEFORE INSERT OR UPDATE OF company_id ON project_company
  FOR EACH ROW EXECUTE FUNCTION company_same_org('company_id');--> statement-breakpoint
CREATE INDEX project_company_idx ON project (company_id);--> statement-breakpoint
CREATE INDEX project_company_company_idx ON project_company (company_id) WHERE archived_at IS NULL;
