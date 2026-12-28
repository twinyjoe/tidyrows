-- CreateEnum
CREATE TYPE "DatasetStatus" AS ENUM ('awaiting_upload', 'uploaded', 'analyzing', 'ready', 'failed');

-- CreateTable
CREATE TABLE "dataset" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "status" "DatasetStatus" NOT NULL DEFAULT 'awaiting_upload',
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dataset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dataset_userId_createdAt_idx" ON "dataset"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "dataset" ADD CONSTRAINT "dataset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
