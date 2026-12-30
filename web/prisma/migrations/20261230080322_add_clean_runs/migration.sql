-- CreateEnum
CREATE TYPE "CleanRunStatus" AS ENUM ('running', 'done', 'failed');

-- CreateTable
CREATE TABLE "clean_run" (
    "id" TEXT NOT NULL,
    "datasetId" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "status" "CleanRunStatus" NOT NULL DEFAULT 'running',
    "changes" JSONB,
    "errorCode" TEXT,
    "errorDetails" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clean_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "clean_run_datasetId_createdAt_idx" ON "clean_run"("datasetId", "createdAt");

-- AddForeignKey
ALTER TABLE "clean_run" ADD CONSTRAINT "clean_run_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
