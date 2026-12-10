CREATE TYPE "public"."ops_board_role" AS ENUM('owner', 'member');--> statement-breakpoint
CREATE TYPE "public"."ops_card_priority" AS ENUM('low', 'medium', 'high', 'critical');--> statement-breakpoint
ALTER TYPE "public"."gut_entity" ADD VALUE 'ops_card';--> statement-breakpoint
CREATE TABLE "ops_board" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"name" text NOT NULL,
	"department" text,
	"wip_enforced" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ops_board_member" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"board_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"role" "ops_board_role" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ops_card" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"board_id" uuid NOT NULL,
	"column_id" uuid NOT NULL,
	"title" text NOT NULL,
	"requester" text,
	"owner_person_id" uuid,
	"priority" "ops_card_priority" DEFAULT 'medium' NOT NULL,
	"due_date" date,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"custom_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"converted_project_id" uuid
);
--> statement-breakpoint
CREATE TABLE "ops_card_move" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"card_id" uuid NOT NULL,
	"from_column_id" uuid,
	"to_column_id" uuid NOT NULL,
	"moved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"moved_by" uuid
);
--> statement-breakpoint
CREATE TABLE "ops_column" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"board_id" uuid NOT NULL,
	"name" text NOT NULL,
	"rank" integer NOT NULL,
	"wip_limit" integer,
	"is_done" boolean DEFAULT false NOT NULL,
	CONSTRAINT "ops_column_wip_positive" CHECK ("ops_column"."wip_limit" IS NULL OR "ops_column"."wip_limit" > 0)
);
--> statement-breakpoint
ALTER TABLE "gut_score" ALTER COLUMN "project_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "gut_score" ADD COLUMN "ops_board_id" uuid;--> statement-breakpoint
ALTER TABLE "ops_board" ADD CONSTRAINT "ops_board_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_board_member" ADD CONSTRAINT "ops_board_member_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_board_member" ADD CONSTRAINT "ops_board_member_board_id_ops_board_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."ops_board"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_board_member" ADD CONSTRAINT "ops_board_member_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_card" ADD CONSTRAINT "ops_card_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_card" ADD CONSTRAINT "ops_card_board_id_ops_board_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."ops_board"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_card" ADD CONSTRAINT "ops_card_column_id_ops_column_id_fk" FOREIGN KEY ("column_id") REFERENCES "public"."ops_column"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_card" ADD CONSTRAINT "ops_card_owner_person_id_person_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_card" ADD CONSTRAINT "ops_card_converted_project_id_project_id_fk" FOREIGN KEY ("converted_project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_card_move" ADD CONSTRAINT "ops_card_move_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_card_move" ADD CONSTRAINT "ops_card_move_card_id_ops_card_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."ops_card"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_card_move" ADD CONSTRAINT "ops_card_move_from_column_id_ops_column_id_fk" FOREIGN KEY ("from_column_id") REFERENCES "public"."ops_column"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_card_move" ADD CONSTRAINT "ops_card_move_to_column_id_ops_column_id_fk" FOREIGN KEY ("to_column_id") REFERENCES "public"."ops_column"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_card_move" ADD CONSTRAINT "ops_card_move_moved_by_app_user_id_fk" FOREIGN KEY ("moved_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_column" ADD CONSTRAINT "ops_column_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_column" ADD CONSTRAINT "ops_column_board_id_ops_board_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."ops_board"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ops_board_member_uq" ON "ops_board_member" USING btree ("board_id","person_id") WHERE "ops_board_member"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "ops_board_member_person_idx" ON "ops_board_member" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "ops_card_board_idx" ON "ops_card" USING btree ("board_id","column_id");--> statement-breakpoint
CREATE INDEX "ops_card_move_card_idx" ON "ops_card_move" USING btree ("card_id","moved_at");--> statement-breakpoint
CREATE INDEX "ops_column_board_idx" ON "ops_column" USING btree ("board_id","rank");--> statement-breakpoint
ALTER TABLE "gut_score" ADD CONSTRAINT "gut_score_ops_board_id_ops_board_id_fk" FOREIGN KEY ("ops_board_id") REFERENCES "public"."ops_board"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entry" ADD CONSTRAINT "time_entry_ops_card_id_ops_card_id_fk" FOREIGN KEY ("ops_card_id") REFERENCES "public"."ops_card"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gut_score" ADD CONSTRAINT "gut_one_owner" CHECK (num_nonnulls("gut_score"."project_id", "gut_score"."ops_board_id") = 1);