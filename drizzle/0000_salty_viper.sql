CREATE TABLE "chat_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"role" text NOT NULL,
	"text" text NOT NULL,
	"proposal" jsonb,
	"proposal_status" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goal_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"goal_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"op" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"reason" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goals" (
	"id" text PRIMARY KEY NOT NULL,
	"quarter" text NOT NULL,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"lift" text,
	"race_distance_mi" double precision,
	"baseline" double precision NOT NULL,
	"target" double precision NOT NULL,
	"unit" text NOT NULL,
	"direction" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "personal_records" (
	"id" text PRIMARY KEY NOT NULL,
	"metric" text NOT NULL,
	"value" double precision NOT NULL,
	"date" text NOT NULL,
	"source" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"date" text NOT NULL,
	"planned_session_id" text,
	"title" text NOT NULL,
	"items" jsonb NOT NULL,
	"notes" text,
	"raw_text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "time_off" (
	"id" text PRIMARY KEY NOT NULL,
	"start" text NOT NULL,
	"end" text NOT NULL,
	"kind" text NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "week_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"week_start" text NOT NULL,
	"quarter" text NOT NULL,
	"week_number" integer NOT NULL,
	"version" integer NOT NULL,
	"source" text NOT NULL,
	"is_deload" boolean NOT NULL,
	"summary" text NOT NULL,
	"sessions" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weight_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"date" text NOT NULL,
	"weight_lb" double precision NOT NULL
);
--> statement-breakpoint
CREATE INDEX "chat_messages_created_idx" ON "chat_messages" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "goals_quarter_idx" ON "goals" USING btree ("quarter");--> statement-breakpoint
CREATE INDEX "session_logs_date_idx" ON "session_logs" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "week_plans_week_version_idx" ON "week_plans" USING btree ("week_start","version");--> statement-breakpoint
CREATE UNIQUE INDEX "weight_entries_date_idx" ON "weight_entries" USING btree ("date");