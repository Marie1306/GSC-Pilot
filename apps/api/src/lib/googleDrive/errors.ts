import { HttpError } from "../../middleware/errorHandler.js";

/** Erreur typée levée par driveApi.ts — porte le code de statut HTTP retourné par l'API Drive. */
export class DriveApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Traduit les exceptions de driveApi.ts en HttpError — même principe que
 * lib/ai/errors.ts : jamais de message interne (jeton d'accès, corps de
 * réponse brut de Google) exposé au client. À utiliser dans un catch autour
 * de tout appel à driveApi.ts (voir service.ts, runProjectDriveFolderCopy/
 * runRollingDriveFolderCopy).
 */
export function toHttpError(err: unknown): HttpError {
  if (err instanceof DriveApiError) {
    console.error(`[googleDrive] Erreur API Drive (statut ${err.status}):`, err.message);
  } else {
    console.error("[googleDrive] Erreur inattendue lors d'un appel Google Drive:", err);
  }
  if (!(err instanceof DriveApiError)) {
    return new HttpError(502, "Impossible de joindre Google Drive — réessayer.");
  }
  if (err.status === 401 || err.status === 403) {
    return new HttpError(
      500,
      "Accès refusé par Google Drive — vérifier que le compte de service a accès au Lecteur partagé et au dossier modèle.",
    );
  }
  if (err.status === 404) {
    return new HttpError(500, "Dossier Google Drive introuvable — vérifier les identifiants dans Paramètres.");
  }
  if (err.status === 429) {
    return new HttpError(429, "Trop de demandes à Google Drive en ce moment — réessayer dans quelques instants.");
  }
  return new HttpError(502, "Impossible de joindre Google Drive — réessayer.");
}
