-- Phase 2: executions become queued jobs, so "accepted" and "started" are no
-- longer the same instant.

-- AlterTable
ALTER TABLE "executions" ADD COLUMN "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "executions" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;

-- Existing rows ran synchronously: they were queued and started at the same time.
UPDATE "executions" SET "queuedAt" = "startedAt";

ALTER TABLE "executions" ALTER COLUMN "startedAt" DROP NOT NULL;
ALTER TABLE "executions" ALTER COLUMN "startedAt" DROP DEFAULT;

-- DropIndex
DROP INDEX IF EXISTS "executions_workflowId_startedAt_idx";

-- CreateIndex
CREATE INDEX "executions_workflowId_queuedAt_idx" ON "executions"("workflowId", "queuedAt");
