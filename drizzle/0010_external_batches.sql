CREATE TABLE "external_batches" (
	"id" text PRIMARY KEY NOT NULL,
	"app_id" text NOT NULL,
	"batch_id" text NOT NULL,
	"group_id" text NOT NULL,
	"bot_user_id" text NOT NULL,
	"request_hash" text NOT NULL,
	"entry_count" integer NOT NULL,
	"created_at" text NOT NULL,
	"reversed_at" text
);
--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "external_batch_id" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "external_app_id" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "external_reference" text;--> statement-breakpoint
ALTER TABLE "external_batches" ADD CONSTRAINT "external_batches_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_batches" ADD CONSTRAINT "external_batches_bot_user_id_users_id_fk" FOREIGN KEY ("bot_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "external_batch_per_app" ON "external_batches" USING btree ("app_id","batch_id");--> statement-breakpoint
CREATE INDEX "external_batches_group" ON "external_batches" USING btree ("group_id");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_external_batch_id_external_batches_id_fk" FOREIGN KEY ("external_batch_id") REFERENCES "public"."external_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "external_reference_per_app" ON "transactions" USING btree ("external_app_id","external_reference");--> statement-breakpoint
CREATE INDEX "transactions_external_batch" ON "transactions" USING btree ("external_batch_id");
--> statement-breakpoint
ALTER TABLE external_batches ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Only the server may create, change or retire an external payment.
CREATE POLICY external_insert_guard ON transactions AS RESTRICTIVE FOR INSERT WITH CHECK (external_batch_id IS NULL);
--> statement-breakpoint
CREATE POLICY external_update_guard ON transactions AS RESTRICTIVE FOR UPDATE
  USING (external_batch_id IS NULL) WITH CHECK (external_batch_id IS NULL);
--> statement-breakpoint
CREATE POLICY external_delete_guard ON transactions AS RESTRICTIVE FOR DELETE USING (external_batch_id IS NULL);
--> statement-breakpoint
-- Only the server writes payer rows. The table predates this integration.
ALTER TABLE transaction_payers ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY external_participant_guard ON participants AS RESTRICTIVE FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM transactions t WHERE t.id = transaction_id AND t.external_batch_id IS NULL));
