const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";

export interface DriveChildFile {
  id: string;
  name: string;
  mimeType: string;
}

/**
 * Abstraction testable des 4 appels Drive réellement utilisés par cette
 * automatisation — driveApi.ts l'implémente contre la vraie API v3 ; les
 * tests unitaires utilisent un faux client en mémoire (voir
 * copyFolder.test.ts) plutôt que de dépendre d'un vrai Lecteur partagé.
 */
export interface DriveFileClient {
  listChildren(folderId: string): Promise<DriveChildFile[]>;
  createFolder(name: string, parentId: string): Promise<{ id: string; webViewLink: string }>;
  copyFile(fileId: string, name: string, parentId: string): Promise<{ id: string }>;
  deleteFile(fileId: string): Promise<void>;
}

/**
 * Copie récursive du CONTENU d'un dossier Drive (jamais le dossier modèle
 * lui-même — son contenu seulement, dans un dossier destination déjà créé
 * par l'appelant, voir service.ts). Séquentielle, jamais parallélisée entre
 * fratries : un dossier modèle reste petit, la simplicité des erreurs/
 * reprises prime sur la vitesse. Un fichier Google natif (Docs/Sheets/
 * Slides) passe par copyFile comme n'importe quel autre fichier — Drive
 * sait déjà le faire, aucun cas spécial nécessaire.
 */
export async function copyFolderContentsRecursive(
  client: DriveFileClient,
  sourceFolderId: string,
  destFolderId: string,
): Promise<void> {
  const children = await client.listChildren(sourceFolderId);
  for (const child of children) {
    if (child.mimeType === FOLDER_MIME_TYPE) {
      const sub = await client.createFolder(child.name, destFolderId);
      await copyFolderContentsRecursive(client, child.id, sub.id);
    } else {
      await client.copyFile(child.id, child.name, destFolderId);
    }
  }
}
