import { describe, expect, it } from "vitest";
import { projectDriveFolderName, rollingDriveFolderName } from "./folderName.js";

describe("projectDriveFolderName", () => {
  it("avec entreprise : numéro - entreprise - nom (exemple réel de Marie)", () => {
    expect(
      projectDriveFolderName({ projectNumber: "2434", name: "Remplacement Panneau", company: "Hôpital 3R", contactName: "Jean Tremblay" }),
    ).toBe("2434 - Hôpital 3R - Remplacement Panneau");
  });

  it("deuxième exemple réel de Marie", () => {
    expect(
      projectDriveFolderName({
        projectNumber: "2291",
        name: "Étiqueteuse balises à neige",
        company: "Glissières Desbiens",
        contactName: "Contact inconnu",
      }),
    ).toBe("2291 - Glissières Desbiens - Étiqueteuse balises à neige");
  });

  it("sans entreprise : repli sur le nom du contact", () => {
    expect(projectDriveFolderName({ projectNumber: "2500", name: "Convoyeur", company: null, contactName: "Marie Champagne" })).toBe(
      "2500 - Marie Champagne - Convoyeur",
    );
  });
});

describe("rollingDriveFolderName", () => {
  it("2 parties seulement, jamais 3 — pas de champ nom pour un Roulement", () => {
    expect(rollingDriveFolderName({ rollingNumber: "RL-2026-0012", company: "Usinage Laquerre", contactName: "Contact inconnu" })).toBe(
      "RL-2026-0012 - Usinage Laquerre",
    );
  });

  it("sans entreprise : repli sur le nom du contact", () => {
    expect(rollingDriveFolderName({ rollingNumber: "RL-2026-0013", company: null, contactName: "Marie Champagne" })).toBe(
      "RL-2026-0013 - Marie Champagne",
    );
  });
});
