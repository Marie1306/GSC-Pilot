import { driveAuth } from "./client.js";
import type { DriveChildFile, DriveFileClient } from "./copyFolder.js";
import { DriveApiError } from "./errors.js";

const DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files";

async function accessToken(): Promise<string> {
  if (!driveAuth) throw new DriveApiError(401, "Compte de service Google Drive non configuré.");
  const { token } = await driveAuth.getAccessToken();
  if (!token) throw new DriveApiError(401, "Impossible d'obtenir un jeton d'accès Google Drive.");
  return token;
}

async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await accessToken();
  const res = await fetch(url, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new DriveApiError(res.status, `Google Drive a répondu ${res.status} — ${body.slice(0, 500)}`);
  }
  return res;
}

/**
 * Implémentation réelle de DriveFileClient (copyFolder.ts) contre l'API
 * Drive v3 — fetch natif de Node (≥22, confirmé par engines.node à la racine
 * du monorepo) + google-auth-library seulement pour signer/rafraîchir le
 * jeton du compte de service, plutôt que le paquet complet googleapis
 * (4 endpoints utilisés, pas besoin d'un client généré pour chaque API
 * Google). supportsAllDrives=true partout, includeItemsFromAllDrives=true
 * en plus pour lister — sans ces deux paramètres, le contenu d'un Lecteur
 * partagé est invisible à l'API, même avec un accès valide.
 */
export const driveApi: DriveFileClient = {
  async listChildren(folderId: string): Promise<DriveChildFile[]> {
    const children: DriveChildFile[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        q: `'${folderId}' in parents and trashed = false`,
        fields: "nextPageToken, files(id, name, mimeType)",
        pageSize: "1000",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
      });
      if (pageToken) params.set("pageToken", pageToken);
      const res = await driveFetch(`${DRIVE_FILES_URL}?${params.toString()}`);
      const data = (await res.json()) as { files?: DriveChildFile[]; nextPageToken?: string };
      children.push(...(data.files ?? []));
      pageToken = data.nextPageToken;
    } while (pageToken);
    return children;
  },

  async createFolder(name: string, parentId: string): Promise<{ id: string; webViewLink: string }> {
    const params = new URLSearchParams({ supportsAllDrives: "true", fields: "id, webViewLink" });
    const res = await driveFetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
      method: "POST",
      body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", parents: [parentId] }),
    });
    return (await res.json()) as { id: string; webViewLink: string };
  },

  async copyFile(fileId: string, name: string, parentId: string): Promise<{ id: string }> {
    const params = new URLSearchParams({ supportsAllDrives: "true", fields: "id" });
    const res = await driveFetch(`${DRIVE_FILES_URL}/${fileId}/copy?${params.toString()}`, {
      method: "POST",
      body: JSON.stringify({ name, parents: [parentId] }),
    });
    return (await res.json()) as { id: string };
  },

  async deleteFile(fileId: string): Promise<void> {
    const params = new URLSearchParams({ supportsAllDrives: "true" });
    await driveFetch(`${DRIVE_FILES_URL}/${fileId}?${params.toString()}`, { method: "DELETE" });
  },
};
