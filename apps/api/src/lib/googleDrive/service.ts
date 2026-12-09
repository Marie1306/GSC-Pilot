import { prisma } from "../../db.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { assertGoogleDriveConfigured } from "./client.js";
import { copyFolderContentsRecursive } from "./copyFolder.js";
import { driveApi } from "./driveApi.js";
import { toHttpError } from "./errors.js";
import { projectDriveFolderName, rollingDriveFolderName } from "./folderName.js";

/**
 * Orchestration de la copie du dossier modèle Google Drive — appelée en
 * détaché (fire-and-forget, voir projects/service.ts et rollings/
 * service.ts) après la création d'un Projet/Roulement, et depuis la route
 * "Réessayer". Ne lève JAMAIS — chaque échec est capturé et persisté comme
 * driveFolderStatus:"failed" avec un message actionnable, pour que l'appel
 * détaché n'ait jamais besoin d'un .catch() au-delà du journal.
 */

async function deleteDriveFolderBestEffort(folderId: string): Promise<void> {
  try {
    await driveApi.deleteFile(folderId);
  } catch (err) {
    // Best-effort seulement — un essai précédent peut avoir déjà été
    // supprimé manuellement, ou l'API peut refuser; dans tous les cas, ça ne
    // doit jamais empêcher de repartir à neuf.
    console.error(`[googleDrive] Échec du nettoyage du dossier orphelin ${folderId} (ignoré) :`, err);
  }
}

export async function runProjectDriveFolderCopy(projectId: string): Promise<void> {
  try {
    const settings = await prisma.settings.findFirst();
    if (!settings?.driveTemplateFolderId || !settings?.driveParentFolderId) {
      await prisma.project.update({
        where: { id: projectId },
        data: {
          driveFolderStatus: "failed",
          driveFolderError: "Dossier modèle ou dossier parent Google Drive non configuré — voir Paramètres.",
        },
      });
      return;
    }
    assertGoogleDriveConfigured();

    const project = await prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      include: { contact: { select: { name: true, company: true } } },
    });

    // Nettoyage idempotent avant de repartir à neuf — un essai précédent
    // (Réessayer, ou la toute première tentative) peut avoir laissé un
    // dossier partiel si la copie est morte en cours de route.
    if (project.driveFolderId) await deleteDriveFolderBestEffort(project.driveFolderId);

    await prisma.project.update({
      where: { id: projectId },
      data: { driveFolderStatus: "pending", driveFolderError: null, driveFolderId: null, driveFolderUrl: null },
    });

    const name = projectDriveFolderName({
      projectNumber: project.projectNumber,
      name: project.name,
      company: project.contact.company,
      contactName: project.contact.name,
    });
    const root = await driveApi.createFolder(name, settings.driveParentFolderId);

    // Checkpoint immédiat — point de contrôle pour qu'un futur Réessayer
    // puisse nettoyer ce dossier précis si la copie du contenu échoue
    // ensuite, sans avoir besoin d'une vraie reprise où-ça-a-arrêté.
    await prisma.project.update({ where: { id: projectId }, data: { driveFolderId: root.id } });

    await copyFolderContentsRecursive(driveApi, settings.driveTemplateFolderId, root.id);

    await prisma.project.update({
      where: { id: projectId },
      data: { driveFolderStatus: "ready", driveFolderUrl: root.webViewLink, driveFolderError: null },
    });
  } catch (err) {
    const httpError = err instanceof HttpError ? err : toHttpError(err);
    console.error(`[googleDrive] Échec de la copie du dossier pour le projet ${projectId}:`, err);
    await prisma.project
      .update({ where: { id: projectId }, data: { driveFolderStatus: "failed", driveFolderError: httpError.message } })
      .catch((updateErr) =>
        console.error(`[googleDrive] Échec en plus de la mise à jour du statut pour le projet ${projectId}:`, updateErr),
      );
  }
}

export async function runRollingDriveFolderCopy(rollingId: string): Promise<void> {
  try {
    const settings = await prisma.settings.findFirst();
    if (!settings?.driveTemplateFolderId || !settings?.driveParentFolderId) {
      await prisma.rolling.update({
        where: { id: rollingId },
        data: {
          driveFolderStatus: "failed",
          driveFolderError: "Dossier modèle ou dossier parent Google Drive non configuré — voir Paramètres.",
        },
      });
      return;
    }
    assertGoogleDriveConfigured();

    const rolling = await prisma.rolling.findUniqueOrThrow({
      where: { id: rollingId },
      include: { contact: { select: { name: true, company: true } } },
    });

    if (rolling.driveFolderId) await deleteDriveFolderBestEffort(rolling.driveFolderId);

    await prisma.rolling.update({
      where: { id: rollingId },
      data: { driveFolderStatus: "pending", driveFolderError: null, driveFolderId: null, driveFolderUrl: null },
    });

    const name = rollingDriveFolderName({
      rollingNumber: rolling.rollingNumber,
      company: rolling.contact.company,
      contactName: rolling.contact.name,
    });
    const root = await driveApi.createFolder(name, settings.driveParentFolderId);

    await prisma.rolling.update({ where: { id: rollingId }, data: { driveFolderId: root.id } });

    await copyFolderContentsRecursive(driveApi, settings.driveTemplateFolderId, root.id);

    await prisma.rolling.update({
      where: { id: rollingId },
      data: { driveFolderStatus: "ready", driveFolderUrl: root.webViewLink, driveFolderError: null },
    });
  } catch (err) {
    const httpError = err instanceof HttpError ? err : toHttpError(err);
    console.error(`[googleDrive] Échec de la copie du dossier pour le roulement ${rollingId}:`, err);
    await prisma.rolling
      .update({ where: { id: rollingId }, data: { driveFolderStatus: "failed", driveFolderError: httpError.message } })
      .catch((updateErr) =>
        console.error(`[googleDrive] Échec en plus de la mise à jour du statut pour le roulement ${rollingId}:`, updateErr),
      );
  }
}
