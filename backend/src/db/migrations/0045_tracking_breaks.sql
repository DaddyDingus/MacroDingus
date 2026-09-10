ALTER TABLE profiles ADD COLUMN tracking_mode text NOT NULL DEFAULT 'calories';
--> statement-breakpoint
ALTER TABLE profiles ADD COLUMN tracking_started_date text;
--> statement-breakpoint
ALTER TABLE profiles ADD COLUMN tracking_start_trend_kg real;
--> statement-breakpoint
CREATE TABLE tracking_breaks (
  id text PRIMARY KEY NOT NULL,
  user_id text NOT NULL REFERENCES users(id),
  started_date text NOT NULL,
  resumed_date text,
  goal_id text,
  program_id text,
  created_at text NOT NULL
);
--> statement-breakpoint
CREATE INDEX tracking_breaks_user_started_idx ON tracking_breaks(user_id, started_date);
--> statement-breakpoint
CREATE UNIQUE INDEX tracking_breaks_one_open ON tracking_breaks(user_id) WHERE resumed_date IS NULL;
