-- CreateTable
CREATE TABLE "roman_pictures" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "title" TEXT NOT NULL,
    "credit" TEXT,
    "page_url" TEXT NOT NULL,
    "source_url" TEXT,
    "release" TEXT,
    "wcs" JSONB,
    "ra" DOUBLE PRECISION,
    "dec" DOUBLE PRECISION,
    "size" DOUBLE PRECISION,
    "width" INTEGER,
    "height" INTEGER,
    "tile" INTEGER NOT NULL DEFAULT 1024,
    "min_level" INTEGER,
    "max_level" INTEGER,
    "url" TEXT,
    "checked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roman_pictures_pkey" PRIMARY KEY ("id")
);
