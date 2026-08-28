-- Phase 4: authentication + multi-tenancy.
--
-- Existing rows predate organizations, so a default organization is created and every
-- workflow, credential and execution is adopted into it. The first user to register
-- claims any organization that has no members (see AuthService.register), which is how an
-- existing single-user instance keeps its data after upgrading.

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateTable
CREATE TABLE "organizations" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "organizations_slug_key" ON "organizations"("slug");

-- CreateTable
CREATE TABLE "memberships" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "memberships_userId_organizationId_key" ON "memberships"("userId", "organizationId");
CREATE INDEX "memberships_organizationId_idx" ON "memberships"("organizationId");

ALTER TABLE "memberships" ADD CONSTRAINT "memberships_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The organization that adopts pre-Phase-4 data — created ONLY if there is data to
-- adopt. On a fresh install this inserts nothing, so the first person to register gets
-- the workspace name they actually typed instead of inheriting an empty placeholder.
INSERT INTO "organizations" ("id", "name", "slug", "createdAt", "updatedAt")
SELECT 'org_default', 'Default organization', 'default', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "workflows")
   OR EXISTS (SELECT 1 FROM "credentials")
   OR EXISTS (SELECT 1 FROM "executions");

-- AlterTable: add the scope column nullable, backfill, then enforce it.
ALTER TABLE "workflows" ADD COLUMN "organizationId" TEXT;
UPDATE "workflows" SET "organizationId" = 'org_default' WHERE "organizationId" IS NULL;
ALTER TABLE "workflows" ALTER COLUMN "organizationId" SET NOT NULL;

ALTER TABLE "credentials" ADD COLUMN "organizationId" TEXT;
UPDATE "credentials" SET "organizationId" = 'org_default' WHERE "organizationId" IS NULL;
ALTER TABLE "credentials" ALTER COLUMN "organizationId" SET NOT NULL;

ALTER TABLE "executions" ADD COLUMN "organizationId" TEXT;
UPDATE "executions" SET "organizationId" = 'org_default' WHERE "organizationId" IS NULL;
ALTER TABLE "executions" ALTER COLUMN "organizationId" SET NOT NULL;

ALTER TABLE "workflows" ADD CONSTRAINT "workflows_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "credentials" ADD CONSTRAINT "credentials_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "executions" ADD CONSTRAINT "executions_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- DropIndex / CreateIndex: scope-first indexes for the new query shape.
DROP INDEX IF EXISTS "workflows_updatedAt_idx";
CREATE INDEX "workflows_organizationId_updatedAt_idx" ON "workflows"("organizationId", "updatedAt");

DROP INDEX IF EXISTS "credentials_type_idx";
CREATE INDEX "credentials_organizationId_type_idx" ON "credentials"("organizationId", "type");

CREATE INDEX "executions_organizationId_queuedAt_idx" ON "executions"("organizationId", "queuedAt");
