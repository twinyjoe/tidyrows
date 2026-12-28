-- CreateTable
CREATE TABLE "report" (
    "id" TEXT NOT NULL,
    "datasetId" TEXT NOT NULL,
    "score" INTEGER,
    "scoreVersion" INTEGER NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "columnCount" INTEGER NOT NULL,
    "summary" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "report_datasetId_key" ON "report"("datasetId");

-- AddForeignKey
ALTER TABLE "report" ADD CONSTRAINT "report_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
