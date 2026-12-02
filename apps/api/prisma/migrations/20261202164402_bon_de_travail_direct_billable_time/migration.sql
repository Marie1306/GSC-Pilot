-- AlterTable
ALTER TABLE "BonDeTravail" ADD COLUMN     "billableAdjustmentMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "billableRateType" TEXT,
ADD COLUMN     "billableTechLevelId" TEXT,
ADD COLUMN     "onsiteEndTime" TEXT,
ADD COLUMN     "onsiteStartTime" TEXT,
ADD COLUMN     "transportEndTime" TEXT,
ADD COLUMN     "transportStartTime" TEXT;

-- AddForeignKey
ALTER TABLE "BonDeTravail" ADD CONSTRAINT "BonDeTravail_billableTechLevelId_fkey" FOREIGN KEY ("billableTechLevelId") REFERENCES "TechLevel"("id") ON DELETE SET NULL ON UPDATE CASCADE;
