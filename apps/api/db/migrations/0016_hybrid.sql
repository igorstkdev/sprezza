CREATE TABLE "agile_scope_member" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"agile_scope_id" uuid NOT NULL,
	"person_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agile_scope" ALTER COLUMN "product_owner_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agile_scope" ALTER COLUMN "scrum_master_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "agile_scope_id" uuid;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "is_agile_block" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agile_scope_member" ADD CONSTRAINT "agile_scope_member_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agile_scope_member" ADD CONSTRAINT "agile_scope_member_agile_scope_id_agile_scope_id_fk" FOREIGN KEY ("agile_scope_id") REFERENCES "public"."agile_scope"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agile_scope_member" ADD CONSTRAINT "agile_scope_member_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agile_scope_member_uq" ON "agile_scope_member" USING btree ("agile_scope_id","person_id") WHERE "agile_scope_member"."archived_at" IS NULL;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_agile_scope_id_agile_scope_id_fk" FOREIGN KEY ("agile_scope_id") REFERENCES "public"."agile_scope"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "task_agile_block_uq" ON "task" USING btree ("wbs_node_id") WHERE "task"."is_agile_block" AND "task"."archived_at" IS NULL AND "task"."status" <> 'cancelled';--> statement-breakpoint
ALTER TABLE "agile_scope" ADD CONSTRAINT "agile_scope_scrum_roles" CHECK ("agile_scope"."wbs_node_id" IS NOT NULL OR ("agile_scope"."product_owner_id" IS NOT NULL AND "agile_scope"."scrum_master_id" IS NOT NULL));