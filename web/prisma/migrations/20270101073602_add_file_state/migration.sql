-- CreateEnum
CREATE TYPE "FileState" AS ENUM ('stored', 'deleting', 'deleted');

-- AlterTable
ALTER TABLE "dataset" ADD COLUMN     "fileState" "FileState" NOT NULL DEFAULT 'stored';
