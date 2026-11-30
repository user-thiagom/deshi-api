-- CreateTable
CREATE TABLE "WorkoutTemplate" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "modalityId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "iconUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "WorkoutTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkoutTemplateActivity" (
    "templateId" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "prescribed" JSONB,

    CONSTRAINT "WorkoutTemplateActivity_pkey" PRIMARY KEY ("templateId","activityId")
);

-- CreateIndex
CREATE INDEX "WorkoutTemplate_professionalId_archivedAt_updatedAt_idx" ON "WorkoutTemplate"("professionalId", "archivedAt", "updatedAt");

-- CreateIndex
CREATE INDEX "WorkoutTemplate_modalityId_idx" ON "WorkoutTemplate"("modalityId");

-- CreateIndex
CREATE INDEX "WorkoutTemplateActivity_activityId_idx" ON "WorkoutTemplateActivity"("activityId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkoutTemplateActivity_templateId_order_key" ON "WorkoutTemplateActivity"("templateId", "order");

-- AddForeignKey
ALTER TABLE "WorkoutTemplate" ADD CONSTRAINT "WorkoutTemplate_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutTemplate" ADD CONSTRAINT "WorkoutTemplate_modalityId_fkey" FOREIGN KEY ("modalityId") REFERENCES "Modality"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutTemplateActivity" ADD CONSTRAINT "WorkoutTemplateActivity_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "WorkoutTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutTemplateActivity" ADD CONSTRAINT "WorkoutTemplateActivity_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
