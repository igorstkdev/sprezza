CREATE TYPE "public"."cr_status" AS ENUM('draft', 'submitted', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."expense_category" AS ENUM('capex', 'opex');--> statement-breakpoint
CREATE TYPE "public"."raci_letter" AS ENUM('r', 'a', 'c', 'i');--> statement-breakpoint
CREATE TYPE "public"."risk_status" AS ENUM('identified', 'analyzing', 'planned', 'monitoring', 'occurred', 'closed');--> statement-breakpoint
CREATE TYPE "public"."risk_strategy" AS ENUM('avoid', 'mitigate', 'transfer', 'accept', 'exploit');--> statement-breakpoint
CREATE TABLE "baseline" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"approved_by" uuid NOT NULL,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"change_request_id" uuid
);
--> statement-breakpoint
CREATE TABLE "baseline_item" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"baseline_id" uuid NOT NULL,
	"task_id" uuid,
	"wbs_node_id" uuid,
	"planned_start" date,
	"planned_finish" date,
	"planned_hours" numeric(10, 2),
	"planned_cost" numeric(14, 2),
	"snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "baseline_item_one_target" CHECK (num_nonnulls("baseline_item"."task_id", "baseline_item"."wbs_node_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "baseline_pv" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"baseline_id" uuid NOT NULL,
	"period_start" date NOT NULL,
	"pv_cumulative" numeric(14, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "change_request" (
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
	"description" text NOT NULL,
	"justification" text NOT NULL,
	"requested_by" uuid NOT NULL,
	"impact_days" integer DEFAULT 0 NOT NULL,
	"impact_cost" numeric(14, 2) DEFAULT '0' NOT NULL,
	"alternatives" text,
	"status" "cr_status" DEFAULT 'draft' NOT NULL,
	"submitted_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"proposed_changes" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evm_snapshot" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"project_id" uuid NOT NULL,
	"week_start" date NOT NULL,
	"baseline_version" integer NOT NULL,
	"bac" numeric(14, 2) NOT NULL,
	"pv" numeric(14, 2) NOT NULL,
	"ev" numeric(14, 2) NOT NULL,
	"ac" numeric(14, 2) NOT NULL,
	"sv" numeric(14, 2) NOT NULL,
	"cv" numeric(14, 2) NOT NULL,
	"spi" numeric(12, 6),
	"cpi" numeric(12, 6),
	"eac_cpi" numeric(14, 2),
	"eac_additive" numeric(14, 2) NOT NULL,
	"eac_composite" numeric(14, 2),
	"etc" numeric(14, 2),
	"vac" numeric(14, 2),
	"tcpi" numeric(12, 6),
	"forecast_finish" date,
	"late" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expense" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"wbs_node_id" uuid,
	"spent_on" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"category" "expense_category" NOT NULL,
	"description" text NOT NULL,
	"document_id" uuid,
	CONSTRAINT "expense_amount_positive" CHECK ("expense"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "raci_assignment" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"wbs_node_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"letter" "raci_letter" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk" (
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
	"description" text,
	"category" text,
	"probability" smallint NOT NULL,
	"impact" smallint NOT NULL,
	"score" smallint GENERATED ALWAYS AS (probability * impact) STORED,
	"strategy" "risk_strategy",
	"response_plan" text,
	"trigger" text,
	"owner_person_id" uuid,
	"due_date" date,
	"cost_impact" numeric(14, 2),
	"schedule_impact_days" integer,
	"residual_probability" smallint,
	"residual_impact" smallint,
	"status" "risk_status" DEFAULT 'identified' NOT NULL,
	"custom_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "risk_probability_range" CHECK ("risk"."probability" between 1 and 5),
	CONSTRAINT "risk_impact_range" CHECK ("risk"."impact" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "risk_review" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"reviewed_by" uuid NOT NULL,
	"reviewed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cpm_result" ADD COLUMN "forecast_start" date;--> statement-breakpoint
ALTER TABLE "cpm_result" ADD COLUMN "forecast_finish" date;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "execution_started_on" date;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "last_progress_on" date;--> statement-breakpoint
ALTER TABLE "baseline" ADD CONSTRAINT "baseline_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baseline" ADD CONSTRAINT "baseline_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baseline" ADD CONSTRAINT "baseline_approved_by_app_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baseline" ADD CONSTRAINT "baseline_change_request_id_change_request_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "public"."change_request"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baseline_item" ADD CONSTRAINT "baseline_item_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baseline_item" ADD CONSTRAINT "baseline_item_baseline_id_baseline_id_fk" FOREIGN KEY ("baseline_id") REFERENCES "public"."baseline"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baseline_item" ADD CONSTRAINT "baseline_item_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baseline_item" ADD CONSTRAINT "baseline_item_wbs_node_id_wbs_node_id_fk" FOREIGN KEY ("wbs_node_id") REFERENCES "public"."wbs_node"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baseline_pv" ADD CONSTRAINT "baseline_pv_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baseline_pv" ADD CONSTRAINT "baseline_pv_baseline_id_baseline_id_fk" FOREIGN KEY ("baseline_id") REFERENCES "public"."baseline"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_request" ADD CONSTRAINT "change_request_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_request" ADD CONSTRAINT "change_request_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_request" ADD CONSTRAINT "change_request_requested_by_app_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_request" ADD CONSTRAINT "change_request_decided_by_app_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evm_snapshot" ADD CONSTRAINT "evm_snapshot_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evm_snapshot" ADD CONSTRAINT "evm_snapshot_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_wbs_node_id_wbs_node_id_fk" FOREIGN KEY ("wbs_node_id") REFERENCES "public"."wbs_node"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raci_assignment" ADD CONSTRAINT "raci_assignment_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raci_assignment" ADD CONSTRAINT "raci_assignment_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raci_assignment" ADD CONSTRAINT "raci_assignment_wbs_node_id_wbs_node_id_fk" FOREIGN KEY ("wbs_node_id") REFERENCES "public"."wbs_node"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raci_assignment" ADD CONSTRAINT "raci_assignment_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk" ADD CONSTRAINT "risk_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk" ADD CONSTRAINT "risk_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk" ADD CONSTRAINT "risk_owner_person_id_person_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_review" ADD CONSTRAINT "risk_review_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_review" ADD CONSTRAINT "risk_review_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_review" ADD CONSTRAINT "risk_review_reviewed_by_app_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "baseline_project_version_uq" ON "baseline" USING btree ("project_id","version");--> statement-breakpoint
CREATE INDEX "baseline_item_baseline_idx" ON "baseline_item" USING btree ("baseline_id");--> statement-breakpoint
CREATE UNIQUE INDEX "baseline_pv_uq" ON "baseline_pv" USING btree ("baseline_id","period_start");--> statement-breakpoint
CREATE UNIQUE INDEX "change_request_code_uq" ON "change_request" USING btree ("project_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "evm_snapshot_week_uq" ON "evm_snapshot" USING btree ("project_id","week_start");--> statement-breakpoint
CREATE INDEX "expense_project_idx" ON "expense" USING btree ("project_id","spent_on");--> statement-breakpoint
CREATE UNIQUE INDEX "raci_cell_uq" ON "raci_assignment" USING btree ("wbs_node_id","person_id") WHERE "raci_assignment"."archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "raci_one_a_uq" ON "raci_assignment" USING btree ("wbs_node_id") WHERE "raci_assignment"."letter" = 'a' AND "raci_assignment"."archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "risk_project_code_uq" ON "risk" USING btree ("project_id","code");