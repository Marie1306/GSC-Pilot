import { describe, expect, it, vi } from "vitest";
import { HttpError } from "../../middleware/errorHandler.js";
import { DriveApiError, toHttpError } from "./errors.js";

describe("toHttpError", () => {
  it("401 → accès refusé (500, jamais le détail interne de Google)", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = toHttpError(new DriveApiError(401, "jeton invalide côté Google"));
    expect(result).toBeInstanceOf(HttpError);
    expect(result.status).toBe(500);
    expect(result.message).not.toContain("jeton invalide");
  });

  it("403 → même message que 401 (accès refusé)", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(toHttpError(new DriveApiError(403, "forbidden")).status).toBe(500);
  });

  it("404 → dossier introuvable (500, identifiants à vérifier)", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = toHttpError(new DriveApiError(404, "not found"));
    expect(result.status).toBe(500);
    expect(result.message).toContain("introuvable");
  });

  it("429 → trop de demandes, propagé tel quel", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(toHttpError(new DriveApiError(429, "rate limited")).status).toBe(429);
  });

  it("autre code (ex. 500 de Google) → 502, jamais un crash", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(toHttpError(new DriveApiError(500, "erreur interne Google")).status).toBe(502);
  });

  it("exception non typée (ex. erreur réseau) → 502, jamais un crash", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = toHttpError(new TypeError("fetch failed"));
    expect(result).toBeInstanceOf(HttpError);
    expect(result.status).toBe(502);
  });

  it("journalise toujours côté serveur avant de traduire", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    toHttpError(new DriveApiError(403, "forbidden"));
    expect(spy).toHaveBeenCalled();
  });
});
