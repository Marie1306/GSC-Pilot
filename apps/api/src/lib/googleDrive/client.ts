import { JWT } from "google-auth-library";
import { env } from "../../env.js";
import { HttpError } from "../../middleware/errorHandler.js";

/**
 * Automatisation Google Drive (8 décembre 2026) — copie du dossier modèle à
 * la création d'un Projet/Roulement, voir copyFolder.ts/service.ts.
 * Authentification par compte de service (JWT signé en RS256), jamais un
 * flux OAuth par utilisateur — le compte de service est membre du Lecteur
 * partagé (accès Gestionnaire de contenu), voir CLAUDE.md pour les étapes
 * manuelles côté Google Cloud que cette session ne peut pas faire.
 *
 * Construit même si GOOGLE_DRIVE_SERVICE_ACCOUNT_KEY est absente ou
 * malformée (env.ts, optionnelle) — driveAuth reste alors `null`, jamais une
 * exception au chargement du module (même patron que lib/ai/client.ts).
 * Voir assertGoogleDriveConfigured ci-dessous pour échouer plus tôt, avec un
 * message clair, plutôt que de laisser échouer plus loin sans piste.
 */
export function parseServiceAccountKey(raw: string | undefined): JWT | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { client_email?: unknown; private_key?: unknown };
    if (typeof parsed.client_email !== "string" || typeof parsed.private_key !== "string") return null;
    return new JWT({
      email: parsed.client_email,
      key: parsed.private_key,
      scopes: ["https://www.googleapis.com/auth/drive"],
    });
  } catch {
    return null;
  }
}

export const driveAuth: JWT | null = parseServiceAccountKey(env.GOOGLE_DRIVE_SERVICE_ACCOUNT_KEY);

/**
 * Garde d'entrée pour chaque fonction qui appelle réellement l'API Drive
 * (voir driveApi.ts) — échoue proprement (503, message actionnable) plutôt
 * que de laisser une opération intermédiaire déjà faite (ex. le dossier
 * racine déjà créé) dans un état confus.
 */
export function assertGoogleDriveConfigured(): void {
  if (!driveAuth) {
    throw new HttpError(503, "L'intégration Google Drive n'est pas encore configurée — contacter Direction.");
  }
}
