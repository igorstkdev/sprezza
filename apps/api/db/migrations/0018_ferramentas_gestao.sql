CREATE TYPE "public"."gut_entity" AS ENUM('risk', 'issue');--> statement-breakpoint
CREATE TYPE "public"."ishikawa_status" AS ENUM('open', 'closed');--> statement-breakpoint
CREATE TABLE "decision" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"context" text,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decision" text NOT NULL,
	"rationale" text,
	"decided_by" uuid,
	"decided_on" date NOT NULL,
	"impact" text,
	"change_request_id" uuid,
	"gate_id" uuid
);
--> statement-breakpoint
CREATE TABLE "gut_score" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"entity_type" "gut_entity" NOT NULL,
	"entity_id" uuid NOT NULL,
	"gravity" smallint NOT NULL,
	"urgency" smallint NOT NULL,
	"trend" smallint NOT NULL,
	"score" smallint GENERATED ALWAYS AS (gravity * urgency * trend) STORED,
	CONSTRAINT "gut_gravity_range" CHECK ("gut_score"."gravity" between 1 and 5),
	CONSTRAINT "gut_urgency_range" CHECK ("gut_score"."urgency" between 1 and 5),
	CONSTRAINT "gut_trend_range" CHECK ("gut_score"."trend" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "ishikawa" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"issue_id" uuid NOT NULL,
	"problem" text NOT NULL,
	"causes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"confirmed_cause" text,
	"action_description" text,
	"action_task_id" uuid,
	"action_owner_id" uuid,
	"action_due_date" date,
	"status" "ishikawa_status" DEFAULT 'open' NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "ishikawa_closed_complete" CHECK ("ishikawa"."status"::text <> 'closed' OR (coalesce(btrim("ishikawa"."confirmed_cause"), '') <> ''
            AND coalesce(btrim("ishikawa"."action_description"), '') <> ''
            AND "ishikawa"."action_owner_id" IS NOT NULL AND "ishikawa"."action_due_date" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "stakeholder" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"person_id" uuid,
	"external_name" text,
	"organization" text,
	"interest" smallint NOT NULL,
	"influence" smallint NOT NULL,
	"engagement_strategy" text,
	CONSTRAINT "stakeholder_person_xor_external" CHECK (("stakeholder"."person_id" IS NOT NULL) <> (coalesce(btrim("stakeholder"."external_name"), '') <> '')),
	CONSTRAINT "stakeholder_interest_range" CHECK ("stakeholder"."interest" between 1 and 5),
	CONSTRAINT "stakeholder_influence_range" CHECK ("stakeholder"."influence" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "decision" ADD CONSTRAINT "decision_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision" ADD CONSTRAINT "decision_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision" ADD CONSTRAINT "decision_decided_by_person_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision" ADD CONSTRAINT "decision_change_request_id_change_request_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "public"."change_request"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gut_score" ADD CONSTRAINT "gut_score_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gut_score" ADD CONSTRAINT "gut_score_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ishikawa" ADD CONSTRAINT "ishikawa_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ishikawa" ADD CONSTRAINT "ishikawa_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ishikawa" ADD CONSTRAINT "ishikawa_issue_id_issue_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ishikawa" ADD CONSTRAINT "ishikawa_action_task_id_task_id_fk" FOREIGN KEY ("action_task_id") REFERENCES "public"."task"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ishikawa" ADD CONSTRAINT "ishikawa_action_owner_id_person_id_fk" FOREIGN KEY ("action_owner_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stakeholder" ADD CONSTRAINT "stakeholder_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stakeholder" ADD CONSTRAINT "stakeholder_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stakeholder" ADD CONSTRAINT "stakeholder_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "decision_project_code_uq" ON "decision" USING btree ("project_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "decision_cr_uq" ON "decision" USING btree ("change_request_id") WHERE "decision"."change_request_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "gut_entity_uq" ON "gut_score" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ishikawa_issue_uq" ON "ishikawa" USING btree ("issue_id") WHERE "ishikawa"."archived_at" IS NULL;