import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveApiError } from "./errors.js";

// vi.hoisted : la factory de vi.mock ci-dessous est elle-même hissée au
// sommet du fichier par Vitest — toute variable qu'elle référence doit donc
// être définie de cette façon pour éviter une référence avant initialisation.
const { getAccessToken } = vi.hoisted(() => ({ getAccessToken: vi.fn().mockResolvedValue({ token: "fake-access-token" }) }));

vi.mock("./client.js", () => ({
  driveAuth: { getAccessToken },
}));

// Importé APRÈS le mock ci-dessus — driveApi.ts lit driveAuth au moment de l'appel, pas à l'import, mais on reste cohérent avec le reste du fichier.
const { driveApi } = await import("./driveApi.js");

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("driveApi", () => {
  beforeEach(() => {
    getAccessToken.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("listChildren : inclut toujours supportsAllDrives et includeItemsFromAllDrives (indispensable pour un Lecteur partagé)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ files: [{ id: "f1", name: "a.txt", mimeType: "text/plain" }] }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await driveApi.listChildren("folder123");

    expect(result).toEqual([{ id: "f1", name: "a.txt", mimeType: "text/plain" }]);
    const calledUrl = new URL(fetchMock.mock.calls[0]![0] as string);
    expect(calledUrl.searchParams.get("supportsAllDrives")).toBe("true");
    expect(calledUrl.searchParams.get("includeItemsFromAllDrives")).toBe("true");
    expect(calledUrl.searchParams.get("q")).toBe("'folder123' in parents and trashed = false");
    const headers = (fetchMock.mock.calls[0]![1] as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer fake-access-token");
  });

  it("listChildren : suit nextPageToken jusqu'à épuisement (pagination cachée de l'appelant)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ files: [{ id: "f1", name: "a", mimeType: "text/plain" }], nextPageToken: "page2" }))
      .mockResolvedValueOnce(jsonResponse({ files: [{ id: "f2", name: "b", mimeType: "text/plain" }] }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await driveApi.listChildren("folder123");

    expect(result).toEqual([
      { id: "f1", name: "a", mimeType: "text/plain" },
      { id: "f2", name: "b", mimeType: "text/plain" },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondUrl = new URL(fetchMock.mock.calls[1]![0] as string);
    expect(secondUrl.searchParams.get("pageToken")).toBe("page2");
  });

  it("createFolder : POST avec mimeType dossier et le bon parent", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ id: "new1", webViewLink: "https://drive.example/folders/new1" }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await driveApi.createFolder("01 - Dessins", "parent123");

    expect(result).toEqual({ id: "new1", webViewLink: "https://drive.example/folders/new1" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      name: "01 - Dessins",
      mimeType: "application/vnd.google-apps.folder",
      parents: ["parent123"],
    });
    expect(new URL(url).searchParams.get("supportsAllDrives")).toBe("true");
  });

  it("copyFile : POST vers /files/:id/copy avec le nouveau nom et parent", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ id: "copy1" }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await driveApi.copyFile("src1", "Gabarit.docx", "dest1");

    expect(result).toEqual({ id: "copy1" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/files/src1/copy");
    expect(JSON.parse(init.body as string)).toEqual({ name: "Gabarit.docx", parents: ["dest1"] });
  });

  it("deleteFile : DELETE, ignore un corps de réponse vide", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(driveApi.deleteFile("f1")).resolves.toBeUndefined();
    expect((fetchMock.mock.calls[0]![1] as RequestInit).method).toBe("DELETE");
  });

  it("réponse non-ok : lève DriveApiError avec le statut HTTP réel de Google, jamais un succès silencieux", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("Accès refusé par Google", { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(driveApi.listChildren("folder123")).rejects.toMatchObject({ status: 403 });
    await expect(driveApi.listChildren("folder123")).rejects.toBeInstanceOf(DriveApiError);
  });

  it("aucun jeton d'accès obtenu : lève DriveApiError(401) avant même d'appeler fetch", async () => {
    getAccessToken.mockResolvedValueOnce({ token: null });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(driveApi.listChildren("folder123")).rejects.toBeInstanceOf(DriveApiError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
