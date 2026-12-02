-- When each product first reached the database (set by inserts only; upserts leave it alone).
-- Two statements on purpose: adding the column WITH its default would stamp all existing rows with
-- the migration time and make the whole archive look new. Existing rows stay NULL instead (readers
-- fall back to the release date), and both statements are metadata-only, so this is instant.
ALTER TABLE "products" ADD COLUMN "first_seen" TIMESTAMPTZ(6);
ALTER TABLE "products" ALTER COLUMN "first_seen" SET DEFAULT CURRENT_TIMESTAMP;
