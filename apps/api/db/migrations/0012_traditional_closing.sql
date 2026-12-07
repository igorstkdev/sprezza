CREATE TYPE "public"."issue_kind" AS ENUM('issue', 'impediment');--> statement-breakpoint
CREATE TYPE "public"."issue_priority" AS ENUM('low', 'medium', 'high', 'critical');--> statement-breakpoint
CREATE TYPE "public"."issue_status" AS ENUM('open', 'in_progress', 'resolved', 'closed', 'transferred');--> statement-breakpoint
ALTER TYPE "public"."risk_status" ADD VALUE 'transferred';--> statement-breakpoint
CREATE TABLE "closure_term" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"summary" text,
	"results_vs_objectives" text,
	"approved_by" uuid,
	"approved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "issue" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"code" text NOT NULL,
	"kind" "issue_kind" DEFAULT 'issue' NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"priority" "issue_priority" DEFAULT 'medium' NOT NULL,
	"status" "issue_status" DEFAULT 'open' NOT NULL,
	"owner_person_id" uuid,
	"due_date" date,
	"impact" text,
	"resolution" text,
	"risk_id" uuid,
	"task_id" uuid,
	"backlog_item_id" uuid,
	"sprint_id" uuid,
	"category" text,
	"transferred_to" text,
	"custom_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "issue_transferred_to" CHECK ("issue"."status"::text <> 'transferred' OR coalesce(btrim("issue"."transferred_to"), '') <> '')
);
--> statement-breakpoint
CREATE TABLE "lesson_learned" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"code" text NOT NULL,
	"situation" text NOT NULL,
	"impact" text NOT NULL,
	"recommendation" text NOT NULL,
	"category" text,
	"phase" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"source_type" text,
	"source_id" uuid
);
--> statement-breakpoint
ALTER TABLE "risk" ADD COLUMN "transferred_to" text;--> statement-breakpoint
ALTER TABLE "wbs_node" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wbs_node" ADD COLUMN "cancelled_by_cr_id" uuid;--> statement-breakpoint
ALTER TABLE "closure_term" ADD CONSTRAINT "closure_term_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closure_term" ADD CONSTRAINT "closure_term_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closure_term" ADD CONSTRAINT "closure_term_approved_by_app_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_owner_person_id_person_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_risk_id_risk_id_fk" FOREIGN KEY ("risk_id") REFERENCES "public"."risk"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_learned" ADD CONSTRAINT "lesson_learned_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_learned" ADD CONSTRAINT "lesson_learned_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "closure_term_project_uq" ON "closure_term" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "issue_project_code_uq" ON "issue" USING btree ("project_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "lesson_learned_project_code_uq" ON "lesson_learned" USING btree ("project_id","code");--> statement-breakpoint
ALTER TABLE "wbs_node" ADD CONSTRAINT "wbs_node_cancelled_by_cr_id_change_request_id_fk" FOREIGN KEY ("cancelled_by_cr_id") REFERENCES "public"."change_request"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk" ADD CONSTRAINT "risk_transferred_to" CHECK ("risk"."status"::text <> 'transferred' OR coalesce(btrim("risk"."transferred_to"), '') <> '');--> statement-breakpoint
ALTER TABLE "wbs_node" ADD CONSTRAINT "wbs_node_accept_cancel_deliverable" CHECK (("wbs_node"."accepted_at" IS NULL AND "wbs_node"."cancelled_at" IS NULL) OR ("wbs_node"."kind" = 'deliverable' AND num_nonnulls("wbs_node"."accepted_at", "wbs_node"."cancelled_at") = 1));--> statement-breakpoint
ALTER TABLE "wbs_node" ADD CONSTRAINT "wbs_node_cancel_pair" CHECK (("wbs_node"."cancelled_at" IS NULL) = ("wbs_node"."cancelled_by_cr_id" IS NULL));