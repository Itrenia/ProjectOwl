ALTER TABLE "participants" ADD COLUMN "original_share_amount" double precision;--> statement-breakpoint
ALTER TABLE "transaction_payers" ADD COLUMN "original_amount_paid" double precision;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "original_amount" double precision;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "exchange_rate" double precision;