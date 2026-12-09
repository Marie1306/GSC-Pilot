/**
 * Paramètres — Google Drive (automatisation 8 décembre 2026, copie du
 * dossier modèle à la création d'un Projet/Roulement, voir
 * lib/googleDrive/). Direction seulement, comme le reste de ce module —
 * personne d'autre n'a besoin de lire des identifiants Drive bruts.
 *
 * Les deux champs sont de vrais identifiants Drive (le segment après
 * /folders/ dans l'URL du navigateur), jamais une URL complète — vides par
 * défaut, jamais devinés, Marie les saisit elle-même (même philosophie que
 * companyIdentity.ts).
 */
import { prisma } from "../../db.js";
import { HttpError } from "../../middleware/errorHandler.js";

export interface GoogleDriveSettingsDto {
  driveTemplateFolderId: string | null;
  driveParentFolderId: string | null;
}

export async function getGoogleDriveSettings(): Promise<GoogleDriveSettingsDto> {
  const settings = await prisma.settings.findFirst();
  if (!settings) throw new HttpError(500, "Paramètres non initialisés — lancer le seed.");
  return {
    driveTemplateFolderId: settings.driveTemplateFolderId,
    driveParentFolderId: settings.driveParentFolderId,
  };
}

export async function updateGoogleDriveSettings(update: GoogleDriveSettingsDto): Promise<GoogleDriveSettingsDto> {
  const settings = await prisma.settings.findFirst();
  if (!settings) throw new HttpError(500, "Paramètres non initialisés — lancer le seed.");
  const updated = await prisma.settings.update({
    where: { id: settings.id },
    data: {
      driveTemplateFolderId: update.driveTemplateFolderId?.trim() || null,
      driveParentFolderId: update.driveParentFolderId?.trim() || null,
    },
  });
  return {
    driveTemplateFolderId: updated.driveTemplateFolderId,
    driveParentFolderId: updated.driveParentFolderId,
  };
}
