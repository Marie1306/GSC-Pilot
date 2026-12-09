-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "driveFolderError" TEXT,
ADD COLUMN     "driveFolderId" TEXT,
ADD COLUMN     "driveFolderStatus" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN     "driveFolderUrl" TEXT;

-- AlterTable
ALTER TABLE "Rolling" ADD COLUMN     "driveFolderError" TEXT,
ADD COLUMN     "driveFolderId" TEXT,
ADD COLUMN     "driveFolderStatus" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN     "driveFolderUrl" TEXT;

-- AlterTable
ALTER TABLE "Settings" ADD COLUMN     "driveParentFolderId" TEXT,
ADD COLUMN     "driveTemplateFolderId" TEXT;
