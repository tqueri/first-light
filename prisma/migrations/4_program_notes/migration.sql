-- CreateTable
CREATE TABLE "program_notes" (
    "proposal_id" INTEGER NOT NULL,
    "caption" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "program_notes_pkey" PRIMARY KEY ("proposal_id")
);

