CREATE TABLE "finish_progress" (
	"scenario_id" uuid PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"step" integer DEFAULT 0 NOT NULL,
	"data" jsonb
);
--> statement-breakpoint
ALTER TABLE "finish_progress" ADD CONSTRAINT "finish_progress_scenario_id_scenarios_id_fk" FOREIGN KEY ("scenario_id") REFERENCES "public"."scenarios"("id") ON DELETE cascade ON UPDATE no action;