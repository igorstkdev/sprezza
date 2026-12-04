CREATE TYPE "public"."wbs_execution_mode" AS ENUM('predictive', 'agile');--> statement-breakpoint
CREATE TYPE "public"."wbs_kind" AS ENUM('phase', 'deliverable', 'work_package');--> statement-breakpoint
CREATE TABLE "charter" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"objective" text,
	"justification" text,
	"macro_scope" text,
	"out_of_scope" text,
	"assumptions" text,
	"constraints" text,
	"key_milestones" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"estimated_budget" numeric(14, 2),
	"key_stakeholders" text,
	"success_criteria" text,
	"approved_by" uuid,
	"approved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "cpm_result" (
	"task_id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"early_start" integer NOT NULL,
	"early_finish" integer NOT NULL,
	"late_start" integer NOT NULL,
	"late_finish" integer NOT NULL,
	"total_float" integer NOT NULL,
	"is_critical" boolean NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wbs_node" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"parent_id" uuid,
	"kind" "wbs_kind" NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"rank" text NOT NULL,
	"responsible_person_id" uuid,
	"acceptance_criteria" text,
	"dictionary" text,
	"planned_hours" numeric(10, 2),
	"planned_cost" numeric(14, 2),
	"execution_mode" "wbs_execution_mode" DEFAULT 'predictive' NOT NULL,
	"accepted_by" uuid,
	"accepted_at" timestamp with time zone,
	CONSTRAINT "wbs_node_parent_by_kind" CHECK (("wbs_node"."kind" = 'phase' AND "wbs_node"."parent_id" IS NULL) OR ("wbs_node"."kind" <> 'phase' AND "wbs_node"."parent_id" IS NOT NULL)),
	CONSTRAINT "wbs_node_agile_only_package" CHECK ("wbs_node"."execution_mode" = 'predictive' OR "wbs_node"."kind" = 'work_package')
);
--> statement-breakpoint
ALTER TABLE "charter" ADD CONSTRAINT "charter_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "charter" ADD CONSTRAINT "charter_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "charter" ADD CONSTRAINT "charter_approved_by_app_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cpm_result" ADD CONSTRAINT "cpm_result_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cpm_result" ADD CONSTRAINT "cpm_result_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wbs_node" ADD CONSTRAINT "wbs_node_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wbs_node" ADD CONSTRAINT "wbs_node_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wbs_node" ADD CONSTRAINT "wbs_node_responsible_person_id_person_id_fk" FOREIGN KEY ("responsible_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wbs_node" ADD CONSTRAINT "wbs_node_accepted_by_app_user_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "charter_project_uq" ON "charter" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "wbs_node_project_idx" ON "wbs_node" USING btree ("project_id","parent_id","rank");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_wbs_node_id_wbs_node_id_fk" FOREIGN KEY ("wbs_node_id") REFERENCES "public"."wbs_node"("id") ON DELETE no action ON UPDATE no action;