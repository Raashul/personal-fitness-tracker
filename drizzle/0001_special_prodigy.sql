ALTER TABLE "goals" ALTER COLUMN "baseline" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "result" double precision;