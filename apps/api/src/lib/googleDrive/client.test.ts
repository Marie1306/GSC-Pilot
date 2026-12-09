import { describe, expect, it } from "vitest";
import { JWT } from "google-auth-library";
import { parseServiceAccountKey } from "./client.js";

const VALID_KEY = JSON.stringify({
  client_email: "compte-service@test.iam.gserviceaccount.com",
  private_key: "-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----\n",
});

/**
 * Couvre exactement la logique qui détermine si driveAuth/assertGoogleDriveConfigured
 * (même fichier) acceptent ou refusent la configuration — jamais une
 * exception au chargement du module, même sur une valeur absente ou
 * malformée (voir client.ts, même principe que lib/ai/client.ts).
 */
describe("parseServiceAccountKey", () => {
  it("absente : retourne null, jamais une exception", () => {
    expect(parseServiceAccountKey(undefined)).toBeNull();
  });

  it("JSON malformé : retourne null, jamais une exception (pas de crash au démarrage)", () => {
    expect(parseServiceAccountKey("{ceci n'est pas du JSON")).toBeNull();
  });

  it("JSON valide mais client_email manquant : retourne null", () => {
    expect(parseServiceAccountKey(JSON.stringify({ private_key: "x" }))).toBeNull();
  });

  it("JSON valide mais private_key manquant : retourne null", () => {
    expect(parseServiceAccountKey(JSON.stringify({ client_email: "x@test.com" }))).toBeNull();
  });

  it("JSON valide et complet : construit un client JWT prêt à authentifier", () => {
    const result = parseServiceAccountKey(VALID_KEY);
    expect(result).toBeInstanceOf(JWT);
    expect(result?.email).toBe("compte-service@test.iam.gserviceaccount.com");
  });
});
