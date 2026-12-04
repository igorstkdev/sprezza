-- Fatia 3: tarefas do Simples, status configuráveis, dependências e saúde.
-- O check "exatamente um alvo" de time_entry fica na 0007, depois de ligar
-- os apontamentos antigos a uma tarefa.
CREATE TYPE "public"."dependency_type" AS ENUM('fs', 'ss', 'ff', 'sf');--> statement-breakpoint
CREATE TYPE "public"."health_level" AS ENUM('green', 'amber', 'red', 'n_a');--> statement-breakpoint
CREATE TYPE "public"."task_kind" AS ENUM('task', 'milestone');--> statement-breakpoint
CREATE TYPE "public"."task_status" AS ENUM('not_started', 'in_progress', 'completed', 'cancelled');--> statement-breakpoint
CREATE TABLE "project_health" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"overall" "health_level" DEFAULT 'n_a' NOT NULL,
	"schedule" "health_level" DEFAULT 'n_a' NOT NULL,
	"cost" "health_level" DEFAULT 'n_a' NOT NULL,
	"sprint" "health_level" DEFAULT 'n_a' NOT NULL,
	"risks" "health_level" DEFAULT 'n_a' NOT NULL,
	"issues" "health_level" DEFAULT 'n_a' NOT NULL,
	"declared" "health_level",
	"declared_reason" text,
	"declared_by" uuid,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "simple_task_status" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"name" text NOT NULL,
	"category" "task_status" NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "task" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"project_id" uuid NOT NULL,
	"wbs_node_id" uuid,
	"group_name" text,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"kind" "task_kind" DEFAULT 'task' NOT NULL,
	"status" "task_status" DEFAULT 'not_started' NOT NULL,
	"simple_status_id" uuid,
	"responsible_person_id" uuid,
	"duration_days" numeric(8, 2),
	"planned_start" date,
	"planned_finish" date,
	"actual_start" date,
	"actual_finish" date,
	"percent_complete" numeric(5, 2),
	"planned_hours" numeric(10, 2),
	"planned_cost" numeric(14, 2),
	"rework_of_task_id" uuid,
	"notes" text,
	"rank" text NOT NULL,
	"custom_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "task_planned_range" CHECK ("task"."planned_finish" IS NULL OR "task"."planned_start" IS NULL OR "task"."planned_finish" >= "task"."planned_start"),
	CONSTRAINT "task_percent_range" CHECK ("task"."percent_complete" IS NULL OR ("task"."percent_complete" >= 0 AND "task"."percent_complete" <= 100))
);
--> statement-breakpoint
CREATE TABLE "task_dependency" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"predecessor_id" uuid NOT NULL,
	"successor_id" uuid NOT NULL,
	"type" "dependency_type" DEFAULT 'fs' NOT NULL,
	"lag_days" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "task_dependency_not_self" CHECK ("task_dependency"."predecessor_id" <> "task_dependency"."successor_id")
);
--> statement-breakpoint
ALTER TABLE "time_entry" DROP CONSTRAINT "time_entry_at_most_one_target";--> statement-breakpoint
ALTER TABLE "project_health" ADD CONSTRAINT "project_health_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_health" ADD CONSTRAINT "project_health_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_health" ADD CONSTRAINT "project_health_declared_by_app_user_id_fk" FOREIGN KEY ("declared_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "simple_task_status" ADD CONSTRAINT "simple_task_status_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_simple_status_id_simple_task_status_id_fk" FOREIGN KEY ("simple_status_id") REFERENCES "public"."simple_task_status"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_responsible_person_id_person_id_fk" FOREIGN KEY ("responsible_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_dependency" ADD CONSTRAINT "task_dependency_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_dependency" ADD CONSTRAINT "task_dependency_predecessor_id_task_id_fk" FOREIGN KEY ("predecessor_id") REFERENCES "public"."task"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_dependency" ADD CONSTRAINT "task_dependency_successor_id_task_id_fk" FOREIGN KEY ("successor_id") REFERENCES "public"."task"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "simple_task_status_name_uq" ON "simple_task_status" USING btree ("org_id",lower("name")) WHERE "simple_task_status"."archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "simple_task_status_default_uq" ON "simple_task_status" USING btree ("org_id") WHERE "simple_task_status"."is_default" AND "simple_task_status"."archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "task_project_code_uq" ON "task" USING btree ("project_id","code") WHERE "task"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "task_project_rank_idx" ON "task" USING btree ("project_id","rank");--> statement-breakpoint
CREATE INDEX "task_responsible_idx" ON "task" USING btree ("responsible_person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "task_dependency_uq" ON "task_dependency" USING btree ("predecessor_id","successor_id") WHERE "task_dependency"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "task_dependency_successor_idx" ON "task_dependency" USING btree ("successor_id");--> statement-breakpoint
ALTER TABLE "time_entry" ADD CONSTRAINT "time_entry_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE no action ON UPDATE no action;