-- CreateTable
CREATE TABLE "built_images" (
    "g" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "url" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "filters" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "score" JSONB,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "caption" TEXT,
    "caption_model" TEXT,
    "built_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "built_images_pkey" PRIMARY KEY ("g")
);
