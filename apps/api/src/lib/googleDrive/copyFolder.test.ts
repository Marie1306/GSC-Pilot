import { describe, expect, it } from "vitest";
import { copyFolderContentsRecursive, type DriveChildFile, type DriveFileClient } from "./copyFolder.js";

const FOLDER_MIME = "application/vnd.google-apps.folder";

/** Faux client Drive en mémoire — arborescence fixture, jamais de vrai réseau. */
function createFakeClient(tree: Record<string, DriveChildFile[]>) {
  const createdFolders: { name: string; parentId: string }[] = [];
  const copiedFiles: { fileId: string; name: string; parentId: string }[] = [];
  let nextId = 0;

  const client: DriveFileClient = {
    async listChildren(folderId) {
      return tree[folderId] ?? [];
    },
    async createFolder(name, parentId) {
      createdFolders.push({ name, parentId });
      nextId += 1;
      const id = `new-folder-${nextId}`;
      return { id, webViewLink: `https://drive.example/folders/${id}` };
    },
    async copyFile(fileId, name, parentId) {
      copiedFiles.push({ fileId, name, parentId });
      nextId += 1;
      return { id: `new-file-${nextId}` };
    },
    async deleteFile() {
      // non utilisé par copyFolderContentsRecursive elle-même
    },
  };

  return { client, createdFolders, copiedFiles };
}

describe("copyFolderContentsRecursive", () => {
  it("copie les fichiers simples directement dans le dossier destination", async () => {
    const { client, copiedFiles, createdFolders } = createFakeClient({
      source: [{ id: "f1", name: "Gabarit.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }],
    });

    await copyFolderContentsRecursive(client, "source", "dest");

    expect(copiedFiles).toEqual([{ fileId: "f1", name: "Gabarit.docx", parentId: "dest" }]);
    expect(createdFolders).toEqual([]);
  });

  it("un fichier Google natif (Sheet) passe par copyFile comme n'importe quel autre fichier", async () => {
    const { client, copiedFiles } = createFakeClient({
      source: [{ id: "f2", name: "Suivi.gsheet", mimeType: "application/vnd.google-apps.spreadsheet" }],
    });

    await copyFolderContentsRecursive(client, "source", "dest");

    expect(copiedFiles).toEqual([{ fileId: "f2", name: "Suivi.gsheet", parentId: "dest" }]);
  });

  it("recrée les sous-dossiers et copie leur contenu récursivement", async () => {
    const { client, copiedFiles, createdFolders } = createFakeClient({
      source: [
        { id: "sub1", name: "01 - Dessins", mimeType: FOLDER_MIME },
        { id: "f1", name: "Notes.txt", mimeType: "text/plain" },
      ],
      sub1: [{ id: "f2", name: "Plan.pdf", mimeType: "application/pdf" }],
    });

    await copyFolderContentsRecursive(client, "source", "dest");

    expect(createdFolders).toEqual([{ name: "01 - Dessins", parentId: "dest" }]);
    expect(copiedFiles).toContainEqual({ fileId: "f1", name: "Notes.txt", parentId: "dest" });
    // Le fichier du sous-dossier doit être copié dans le NOUVEAU sous-dossier créé, pas dans "dest" directement.
    const newSubFolderId = "new-folder-1";
    expect(copiedFiles).toContainEqual({ fileId: "f2", name: "Plan.pdf", parentId: newSubFolderId });
  });

  it("dossier modèle vide : ne crée et ne copie rien", async () => {
    const { client, copiedFiles, createdFolders } = createFakeClient({ source: [] });
    await copyFolderContentsRecursive(client, "source", "dest");
    expect(copiedFiles).toEqual([]);
    expect(createdFolders).toEqual([]);
  });
});
