-- CreateTable
CREATE TABLE "PrescriptionProfile" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "modalityId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "values" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrescriptionProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PrescriptionProfile_professionalId_modalityId_idx" ON "PrescriptionProfile"("professionalId", "modalityId");

-- CreateIndex
CREATE INDEX "PrescriptionProfile_modalityId_idx" ON "PrescriptionProfile"("modalityId");

-- AddForeignKey
ALTER TABLE "PrescriptionProfile" ADD CONSTRAINT "PrescriptionProfile_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrescriptionProfile" ADD CONSTRAINT "PrescriptionProfile_modalityId_fkey" FOREIGN KEY ("modalityId") REFERENCES "Modality"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
