CREATE TABLE "license" (
	"org_id" uuid PRIMARY KEY DEFAULT app_org_id() NOT NULL,
	"org_name" text NOT NULL,
	"max_active_users" integer NOT NULL,
	"valid_until" date NOT NULL,
	"issued_at" date NOT NULL,
	"payload" text NOT NULL,
	"signature" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "license" ADD CONSTRAINT "license_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;