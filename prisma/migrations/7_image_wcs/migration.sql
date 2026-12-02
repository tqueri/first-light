-- CreateTable
CREATE TABLE "image_wcs" (
    "obs_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "naxis1" INTEGER,
    "naxis2" INTEGER,
    "corners" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
    "ra" DOUBLE PRECISION,
    "dec" DOUBLE PRECISION,
    "area" DOUBLE PRECISION,
    "checked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "image_wcs_pkey" PRIMARY KEY ("obs_id")
);

-- CreateIndex
CREATE INDEX "image_wcs_dec_idx" ON "image_wcs"("dec");

