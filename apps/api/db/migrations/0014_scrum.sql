CREATE TYPE "public"."backlog_item_kind" AS ENUM('epic', 'feature', 'story', 'bug', 'spike', 'tech_debt');--> statement-breakpoint
CREATE TYPE "public"."backlog_item_status" AS ENUM('new', 'refined', 'todo', 'in_progress', 'done', 'discarded');--> statement-breakpoint
CREATE TYPE "public"."product_goal_status" AS ENUM('active', 'achieved', 'abandoned');--> statement-breakpoint
CREATE TYPE "public"."retro_action_status" AS ENUM('open', 'done');--> statement-breakpoint
CREATE TYPE "public"."sprint_event_kind" AS ENUM('planning', 'daily', 'review', 'retro');--> statement-breakpoint
CREATE TYPE "public"."sprint_item_outcome" AS ENUM('done', 'returned');--> statement-breakpoint
CREATE TYPE "public"."sprint_state" AS ENUM('planning', 'active', 'review', 'retro', 'closed', 'cancelled');--> statement-breakpoint
CREATE TABLE "agile_scope" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"wbs_node_id" uuid,
	"product_owner_id" uuid NOT NULL,
	"scrum_master_id" uuid NOT NULL,
	"sprint_length_days" integer DEFAULT 14 NOT NULL,
	"practices" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "agile_scope_po_sm_distinct" CHECK ("agile_scope"."product_owner_id" <> "agile_scope"."scrum_master_id"),
	CONSTRAINT "agile_scope_sprint_length" CHECK ("agile_scope"."sprint_length_days" between 1 and 30)
);
--> statement-breakpoint
CREATE TABLE "backlog_item" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"agile_scope_id" uuid NOT NULL,
	"code" text NOT NULL,
	"parent_id" uuid,
	"kind" "backlog_item_kind" DEFAULT 'story' NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"acceptance_criteria" text,
	"rank" text NOT NULL,
	"estimate" numeric(8, 2),
	"status" "backlog_item_status" DEFAULT 'new' NOT NULL,
	"sprint_id" uuid,
	"dod_checks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"dor_checks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"done_at" timestamp with time zone,
	"done_dod_version" integer,
	"defect_of_item_id" uuid,
	"returned_count" integer DEFAULT 0 NOT NULL,
	"custom_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "backlog_item_sprint_status" CHECK (("backlog_item"."sprint_id" IS NULL) = ("backlog_item"."status"::text NOT IN ('todo', 'in_progress', 'done'))),
	CONSTRAINT "backlog_item_done_at" CHECK (("backlog_item"."status"::text = 'done') = ("backlog_item"."done_at" IS NOT NULL)),
	CONSTRAINT "backlog_item_estimate_positive" CHECK ("backlog_item"."estimate" IS NULL OR "backlog_item"."estimate" > 0)
);
--> statement-breakpoint
CREATE TABLE "definition_of_done" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"agile_scope_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"criteria" jsonb NOT NULL,
	"active_from" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_goal" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"agile_scope_id" uuid NOT NULL,
	"text" text NOT NULL,
	"status" "product_goal_status" DEFAULT 'active' NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "retro_action" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"sprint_id" uuid NOT NULL,
	"description" text NOT NULL,
	"owner_person_id" uuid,
	"backlog_item_id" uuid,
	"status" "retro_action_status" DEFAULT 'open' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sprint" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"agile_scope_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"goal" text,
	"plan" text,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"state" "sprint_state" DEFAULT 'planning' NOT NULL,
	"started_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	CONSTRAINT "sprint_dates" CHECK ("sprint"."end_date" >= "sprint"."start_date"),
	CONSTRAINT "sprint_max_month" CHECK ("sprint"."end_date" < "sprint"."start_date" + interval '1 month')
);
--> statement-breakpoint
CREATE TABLE "sprint_event" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"sprint_id" uuid NOT NULL,
	"kind" "sprint_event_kind" NOT NULL,
	"held_on" date NOT NULL,
	"duration_minutes" integer NOT NULL,
	"notes" text,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "sprint_event_duration" CHECK ("sprint_event"."duration_minutes" > 0)
);
--> statement-breakpoint
CREATE TABLE "sprint_item" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"sprint_id" uuid NOT NULL,
	"backlog_item_id" uuid NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"added_mid_sprint" boolean DEFAULT false NOT NULL,
	"renegotiated_by_po_id" uuid,
	"renegotiation_note" text,
	"outcome" "sprint_item_outcome",
	CONSTRAINT "sprint_item_mid_sprint_po" CHECK (NOT "sprint_item"."added_mid_sprint" OR "sprint_item"."renegotiated_by_po_id" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "agile_scope" ADD CONSTRAINT "agile_scope_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agile_scope" ADD CONSTRAINT "agile_scope_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agile_scope" ADD CONSTRAINT "agile_scope_wbs_node_id_wbs_node_id_fk" FOREIGN KEY ("wbs_node_id") REFERENCES "public"."wbs_node"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agile_scope" ADD CONSTRAINT "agile_scope_product_owner_id_person_id_fk" FOREIGN KEY ("product_owner_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agile_scope" ADD CONSTRAINT "agile_scope_scrum_master_id_person_id_fk" FOREIGN KEY ("scrum_master_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backlog_item" ADD CONSTRAINT "backlog_item_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backlog_item" ADD CONSTRAINT "backlog_item_agile_scope_id_agile_scope_id_fk" FOREIGN KEY ("agile_scope_id") REFERENCES "public"."agile_scope"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backlog_item" ADD CONSTRAINT "backlog_item_parent_id_backlog_item_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."backlog_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backlog_item" ADD CONSTRAINT "backlog_item_sprint_id_sprint_id_fk" FOREIGN KEY ("sprint_id") REFERENCES "public"."sprint"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backlog_item" ADD CONSTRAINT "backlog_item_defect_of_item_id_backlog_item_id_fk" FOREIGN KEY ("defect_of_item_id") REFERENCES "public"."backlog_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "definition_of_done" ADD CONSTRAINT "definition_of_done_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "definition_of_done" ADD CONSTRAINT "definition_of_done_agile_scope_id_agile_scope_id_fk" FOREIGN KEY ("agile_scope_id") REFERENCES "public"."agile_scope"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_goal" ADD CONSTRAINT "product_goal_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_goal" ADD CONSTRAINT "product_goal_agile_scope_id_agile_scope_id_fk" FOREIGN KEY ("agile_scope_id") REFERENCES "public"."agile_scope"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retro_action" ADD CONSTRAINT "retro_action_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retro_action" ADD CONSTRAINT "retro_action_sprint_id_sprint_id_fk" FOREIGN KEY ("sprint_id") REFERENCES "public"."sprint"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retro_action" ADD CONSTRAINT "retro_action_owner_person_id_person_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retro_action" ADD CONSTRAINT "retro_action_backlog_item_id_backlog_item_id_fk" FOREIGN KEY ("backlog_item_id") REFERENCES "public"."backlog_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sprint" ADD CONSTRAINT "sprint_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sprint" ADD CONSTRAINT "sprint_agile_scope_id_agile_scope_id_fk" FOREIGN KEY ("agile_scope_id") REFERENCES "public"."agile_scope"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sprint" ADD CONSTRAINT "sprint_cancelled_by_app_user_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sprint_event" ADD CONSTRAINT "sprint_event_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sprint_event" ADD CONSTRAINT "sprint_event_sprint_id_sprint_id_fk" FOREIGN KEY ("sprint_id") REFERENCES "public"."sprint"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sprint_item" ADD CONSTRAINT "sprint_item_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sprint_item" ADD CONSTRAINT "sprint_item_sprint_id_sprint_id_fk" FOREIGN KEY ("sprint_id") REFERENCES "public"."sprint"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sprint_item" ADD CONSTRAINT "sprint_item_backlog_item_id_backlog_item_id_fk" FOREIGN KEY ("backlog_item_id") REFERENCES "public"."backlog_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sprint_item" ADD CONSTRAINT "sprint_item_renegotiated_by_po_id_person_id_fk" FOREIGN KEY ("renegotiated_by_po_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agile_scope_project_uq" ON "agile_scope" USING btree ("project_id") WHERE "agile_scope"."wbs_node_id" IS NULL AND "agile_scope"."archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "agile_scope_wbs_uq" ON "agile_scope" USING btree ("wbs_node_id") WHERE "agile_scope"."wbs_node_id" IS NOT NULL AND "agile_scope"."archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "backlog_item_code_uq" ON "backlog_item" USING btree ("agile_scope_id","code");--> statement-breakpoint
CREATE INDEX "backlog_item_rank_idx" ON "backlog_item" USING btree ("agile_scope_id","rank");--> statement-breakpoint
CREATE INDEX "backlog_item_sprint_idx" ON "backlog_item" USING btree ("sprint_id");--> statement-breakpoint
CREATE UNIQUE INDEX "definition_of_done_version_uq" ON "definition_of_done" USING btree ("agile_scope_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "product_goal_one_active_uq" ON "product_goal" USING btree ("agile_scope_id") WHERE "product_goal"."status" = 'active' AND "product_goal"."archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "sprint_number_uq" ON "sprint" USING btree ("agile_scope_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "sprint_one_open_uq" ON "sprint" USING btree ("agile_scope_id") WHERE "sprint"."state" IN ('planning', 'active', 'review', 'retro') AND "sprint"."archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "sprint_event_once_uq" ON "sprint_event" USING btree ("sprint_id","kind") WHERE "sprint_event"."kind" <> 'daily' AND "sprint_event"."archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "sprint_item_uq" ON "sprint_item" USING btree ("sprint_id","backlog_item_id") WHERE "sprint_item"."archived_at" IS NULL;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_backlog_item_id_backlog_item_id_fk" FOREIGN KEY ("backlog_item_id") REFERENCES "public"."backlog_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_sprint_id_sprint_id_fk" FOREIGN KEY ("sprint_id") REFERENCES "public"."sprint"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entry" ADD CONSTRAINT "time_entry_backlog_item_id_backlog_item_id_fk" FOREIGN KEY ("backlog_item_id") REFERENCES "public"."backlog_item"("id") ON DELETE no action ON UPDATE no action;