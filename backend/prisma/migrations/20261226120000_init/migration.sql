-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "execution_status" AS ENUM ('queued', 'running', 'succeeded', 'failed');

-- CreateEnum
CREATE TYPE "task_run_status" AS ENUM ('pending', 'ready', 'running', 'succeeded', 'failed', 'skipped');

-- CreateTable
CREATE TABLE "pipelines" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pipelines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pipeline_tasks" (
    "id" UUID NOT NULL,
    "pipeline_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "config" JSONB NOT NULL,

    CONSTRAINT "pipeline_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pipeline_task_dependencies" (
    "task_id" UUID NOT NULL,
    "depends_on_task_id" UUID NOT NULL,

    CONSTRAINT "pipeline_task_dependencies_pkey" PRIMARY KEY ("task_id","depends_on_task_id")
);

-- CreateTable
CREATE TABLE "executions" (
    "id" UUID NOT NULL,
    "pipeline_id" UUID NOT NULL,
    "status" "execution_status" NOT NULL DEFAULT 'queued',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_runs" (
    "id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "status" "task_run_status" NOT NULL DEFAULT 'pending',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "worker_id" TEXT,
    "lease_expires_at" TIMESTAMPTZ(3),
    "ready_at" TIMESTAMPTZ(3),
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),
    "error_message" TEXT,
    "blocked_by_key" TEXT,

    CONSTRAINT "task_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_run_dependencies" (
    "task_run_id" UUID NOT NULL,
    "depends_on_task_run_id" UUID NOT NULL,

    CONSTRAINT "task_run_dependencies_pkey" PRIMARY KEY ("task_run_id","depends_on_task_run_id")
);

-- CreateTable
CREATE TABLE "events" (
    "id" BIGSERIAL NOT NULL,
    "execution_id" UUID NOT NULL,
    "task_run_id" UUID,
    "attempt" INTEGER,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pipelines_name_key" ON "pipelines"("name");

-- CreateIndex
CREATE UNIQUE INDEX "pipeline_tasks_pipeline_id_key_key" ON "pipeline_tasks"("pipeline_id", "key");

-- CreateIndex
CREATE INDEX "executions_pipeline_id_created_at_idx" ON "executions"("pipeline_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "task_runs_execution_id_key_key" ON "task_runs"("execution_id", "key");

-- CreateIndex
CREATE INDEX "task_run_dependencies_depends_on_task_run_id_idx" ON "task_run_dependencies"("depends_on_task_run_id");

-- CreateIndex
CREATE INDEX "events_execution_id_id_idx" ON "events"("execution_id", "id");

-- AddForeignKey
ALTER TABLE "pipeline_tasks" ADD CONSTRAINT "pipeline_tasks_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "pipelines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_task_dependencies" ADD CONSTRAINT "pipeline_task_dependencies_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "pipeline_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_task_dependencies" ADD CONSTRAINT "pipeline_task_dependencies_depends_on_task_id_fkey" FOREIGN KEY ("depends_on_task_id") REFERENCES "pipeline_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "executions" ADD CONSTRAINT "executions_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "pipelines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_runs" ADD CONSTRAINT "task_runs_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "executions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_run_dependencies" ADD CONSTRAINT "task_run_dependencies_task_run_id_fkey" FOREIGN KEY ("task_run_id") REFERENCES "task_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_run_dependencies" ADD CONSTRAINT "task_run_dependencies_depends_on_task_run_id_fkey" FOREIGN KEY ("depends_on_task_run_id") REFERENCES "task_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "executions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_task_run_id_fkey" FOREIGN KEY ("task_run_id") REFERENCES "task_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Written by hand: Prisma's schema language cannot express these.

-- The queue: small, because it only holds tasks that are waiting to be claimed.
CREATE INDEX "task_runs_ready_idx" ON "task_runs" ("ready_at", "id") WHERE "status" = 'ready';

-- Finds tasks whose worker stopped renewing its lease.
CREATE INDEX "task_runs_lease_idx" ON "task_runs" ("lease_expires_at") WHERE "status" = 'running';

-- A task has an owner and a lease exactly while it is running.
ALTER TABLE "task_runs" ADD CONSTRAINT "task_runs_lease_check" CHECK (
  ("status" = 'running') = ("worker_id" IS NOT NULL)
  AND ("status" = 'running') = ("lease_expires_at" IS NOT NULL)
);

ALTER TABLE "pipeline_task_dependencies" ADD CONSTRAINT "pipeline_task_dependencies_self_check"
  CHECK ("task_id" <> "depends_on_task_id");
