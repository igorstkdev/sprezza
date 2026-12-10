CREATE TABLE "adherence_score" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"project_id" uuid NOT NULL,
	"score_date" date NOT NULL,
	"score" numeric(5, 2) NOT NULL,
	"breakdown" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "adherence_score_range" CHECK ("adherence_score"."score" between 0 and 100)
);
--> statement-breakpoint
CREATE TABLE "blocked_attempt" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"org_id" uuid DEFAULT app_org_id() NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"rule_code" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_health" ADD COLUMN "declared_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "adherence_score" ADD CONSTRAINT "adherence_score_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adherence_score" ADD CONSTRAINT "adherence_score_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocked_attempt" ADD CONSTRAINT "blocked_attempt_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocked_attempt" ADD CONSTRAINT "blocked_attempt_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocked_attempt" ADD CONSTRAINT "blocked_attempt_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "adherence_score_uq" ON "adherence_score" USING btree ("project_id","score_date");--> statement-breakpoint
CREATE INDEX "blocked_attempt_project_idx" ON "blocked_attempt" USING btree ("project_id","occurred_at");