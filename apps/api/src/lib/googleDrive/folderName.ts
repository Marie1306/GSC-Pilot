/**
 * Nommage du dossier Drive créé pour un Projet/Roulement — fonctions pures,
 * volontairement PAS dans packages/business-rules (la règle de reuse de ce
 * projet couvre les 9 modules métier PORTÉS depuis docs/handoff, pas tout
 * nouveau code ; ce nommage est neuf, sans équivalent legacy, son seul
 * consommateur est ce module). Formats confirmés avec Marie avec de vrais
 * exemples (8 décembre 2026) — voir CLAUDE.md.
 */

export interface ProjectDriveFolderNameInput {
  projectNumber: string;
  name: string;
  company: string | null;
  contactName: string;
}

/** Ex. "2434 - Hôpital 3R - Remplacement Panneau". */
export function projectDriveFolderName(p: ProjectDriveFolderNameInput): string {
  return `${p.projectNumber} - ${p.company ?? p.contactName} - ${p.name}`;
}

export interface RollingDriveFolderNameInput {
  rollingNumber: string;
  company: string | null;
  contactName: string;
}

/**
 * 2 parties seulement, jamais 3 — un Roulement n'a aucun champ "nom"/titre
 * dans l'appli (confirmé explicitement par Marie : « Rien — juste Numéro -
 * Client »).
 */
export function rollingDriveFolderName(r: RollingDriveFolderNameInput): string {
  return `${r.rollingNumber} - ${r.company ?? r.contactName}`;
}
