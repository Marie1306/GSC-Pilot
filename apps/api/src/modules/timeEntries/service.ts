/**
 * GSC Pilot — Punch d'heures (18 août 2026)
 *
 * Un punch actif = TimeEntry avec endAt nul (pas de table "minuteur actif"
 * séparée — le schéma s'y prête déjà tel quel). Quatre références possibles
 * (projectType) : project | rolling | service | internal — jamais un
 * mélange, voir CATEGORY_ROWS/PunchableTask pour project/rolling, TechLevel
 * pour service.
 *
 * Coût gelé au punch (TimeEntry.costRate) = TOUJOURS Employee.costRate (coût
 * réel de la personne qui punch), quelle que soit la référence — corrigé le
 * 4 septembre 2026 (rapporté par l'utilisatrice avec exemple chiffré :
 * 5h de Plasma coûtent 359,75$ si c'est Xavier qui punch (71,95$/h) mais
 * 538,55$ si c'est Yannick (107,71$/h), jamais un seul taux de catégorie
 * identique au planifié qui rendait le "Coût réel" incapable de refléter qui
 * a réellement fait le travail). `BudgetModelRow.hourlyRate` (taux interne
 * de la catégorie) reste la source du côté PLANIFIÉ uniquement (budgets,
 * avenants — jamais touché ici) — plus jamais utilisé comme costRate réel.
 * - service → en plus du coût ci-dessus, le prix FACTURÉ AU CLIENT se fige
 *   séparément via la classe facturable choisie AU PUNCH parmi celles de
 *   l'employé (Employee.techLevels, plusieurs possibles — confirmé le
 *   18 août 2026) — deux totaux volontairement distincts, jamais mélangés.
 *
 * Comme tout le reste de l'application : gelé au moment du punch, jamais
 * recalculé après coup — un changement de Employee.costRate aux Paramètres
 * ne modifie jamais les TimeEntry déjà enregistrées, seulement les punchs
 * créés après le changement (confirmé le 4 septembre 2026).
 *
 * Approbation = Direction seulement (canApprovePunch). Une correction
 * Direction sur un punch déjà approuvé le repasse en "submitted" plutôt que
 * de modifier silencieusement un enregistrement verrouillé — l'employé, lui,
 * ne peut de toute façon plus corriger après approbation (canEditOwnPunch).
 * Aucune règle de pause dîner ni d'heures hors plage (non confirmées, voir
 * packages/business-rules/src/punch.ts).
 */
import {
  canApprovePunch,
  canEditOwnPunch,
  canPunchServiceCall,
  canPunchForOtherEmployee,
  canSeeFinancialValues,
  roundPunchMinutes,
  logPunchReassignment,
  BUDGET_CATEGORY_LABELS,
  type Persona,
} from "@gsc-pilot/business-rules";
import { prisma } from "../../db.js";
import { loadDelegationSettings } from "../../auth/delegation.js";
import { HttpError } from "../../middleware/errorHandler.js";
import type { Prisma, PunchableTask } from "../../generated/prisma/client.js";

const EXTRA_CATEGORY_LABELS: Record<string, string> = {
  internal: "Interne — Amélioration GSC",
  service: "Appel de service",
};

function categoryLabel(category: string): string {
  return BUDGET_CATEGORY_LABELS[category as keyof typeof BUDGET_CATEGORY_LABELS] ?? EXTRA_CATEGORY_LABELS[category] ?? category;
}

async function resolveActingEmployeeId(actorEmployeeId: string, actorPersona: Persona, requestedEmployeeId: string): Promise<string> {
  if (requestedEmployeeId === actorEmployeeId) return requestedEmployeeId;
  if (!canPunchForOtherEmployee(actorPersona)) throw new HttpError(403, "Vous ne pouvez puncher que pour vous-même.");
  return requestedEmployeeId;
}

interface PunchReferenceInput {
  projectType: string;
  projectId?: string | null;
  rollingId?: string | null;
  bonDeTravailId?: string | null;
  techLevelId?: string | null;
  rateType?: string | null;
}

interface ResolvedPunchTarget {
  category: string;
  costRate: number;
  techLevelId: string | null;
  rateType: string | null;
  /** ServiceCall.projectId quand ce call est "lié" à un projet (27 août
   * 2026) — null pour project/internal (déjà géré directement par
   * input.projectId) et pour un call de service non lié. Permet à
   * TimeEntry.projectId de suivre automatiquement, sans dupliquer la
   * logique de résolution du call dans les deux appelants. */
  linkedProjectId: string | null;
  /** Même mécanisme que linkedProjectId ci-dessus, pour ServiceCall.rollingId (28 août 2026). */
  linkedRollingId: string | null;
}

/** Dérive catégorie/coût gelé/classe selon la référence — même logique pour un punch minuté et une entrée manuelle. */
async function resolvePunchTarget(
  actorPersona: Persona,
  employeeId: string,
  task: PunchableTask,
  input: PunchReferenceInput,
): Promise<ResolvedPunchTarget> {
  if (input.projectType === "service") {
    if (!input.bonDeTravailId) throw new HttpError(400, "Un bon de travail est requis.");
    const bonDeTravail = await prisma.bonDeTravail.findUnique({
      where: { id: input.bonDeTravailId },
      include: { assignedEmployees: { select: { id: true } }, serviceCall: { select: { projectId: true, rollingId: true } } },
    });
    if (!bonDeTravail || bonDeTravail.deletedAt) throw new HttpError(404, "Bon de travail introuvable.");
    if (bonDeTravail.invoicePlanEntryId) throw new HttpError(409, "Ce bon de travail est déjà facturé — impossible d'y ajouter du temps.");
    // canPunchServiceCall (business-rules) reste réutilisée telle quelle —
    // sa forme ({assignedEmployees}) s'applique aussi bien à un BonDeTravail
    // qu'à un ServiceCall, jamais réimplémentée pour ce renommage (Chantier D,
    // 16 novembre 2026) : un Employé ne punch que sur un BT qui lui est
    // RÉELLEMENT assigné (qui est allé sur ce déplacement précis), pas
    // seulement sur le dossier parent.
    if (!canPunchServiceCall(actorPersona, bonDeTravail, employeeId)) {
      throw new HttpError(403, "Vous ne pouvez puncher que sur un bon de travail qui vous est assigné.");
    }
    const employee = await prisma.employee.findUnique({ where: { id: employeeId }, include: { techLevels: true } });
    if (!employee) throw new HttpError(404, "Employé introuvable.");
    const eligible = employee.techLevels.find((level) => level.id === input.techLevelId);
    if (!eligible) throw new HttpError(400, "Classe facturable non applicable à cet employé.");
    const rateType = input.rateType === "overtime" || input.rateType === "extra" ? input.rateType : "regular";
    // costRate = coût réel (Employee.costRate), cohérent avec project/internal —
    // le taux de la classe (rateForType) est le tarif FACTURÉ AU CLIENT, jamais
    // un coût; il reste dérivable via techLevelId+rateType (gelés ci-dessous)
    // pour calculer le prix de vente d'un appel de service, séparément.
    return {
      category: task.category,
      costRate: Number(employee.costRate),
      techLevelId: eligible.id,
      rateType,
      linkedProjectId: bonDeTravail.serviceCall.projectId,
      linkedRollingId: bonDeTravail.serviceCall.rollingId,
    };
  }
  if (input.projectType === "project" || input.projectType === "rolling") {
    // Roulement (28 août 2026) : même mécanisme que projet — catalogue de
    // tâches/taux générique par catégorie (BudgetModelRow), jamais dépendant
    // du budgétaire propre au dossier (voir PunchableTaskDto.scope, une
    // seule valeur "project" partagée par tous les projets ET roulements).
    if (input.projectType === "project") {
      if (!input.projectId) throw new HttpError(400, "Un projet est requis.");
      const project = await prisma.project.findUnique({ where: { id: input.projectId } });
      if (!project) throw new HttpError(404, "Projet introuvable.");
    } else {
      if (!input.rollingId) throw new HttpError(400, "Un roulement est requis.");
      const rolling = await prisma.rolling.findUnique({ where: { id: input.rollingId } });
      if (!rolling) throw new HttpError(404, "Roulement introuvable.");
    }
    if (!task.budgetModelRowId) throw new HttpError(400, "Cette tâche n'est pas liée à une catégorie de projet.");
    const row = await prisma.budgetModelRow.findUnique({ where: { id: task.budgetModelRowId } });
    if (!row) throw new HttpError(404, "Ligne de modèle introuvable.");
    // costRate = coût réel de l'employé qui punch (Employee.costRate),
    // corrigé le 4 septembre 2026 — row.hourlyRate (taux interne de la
    // catégorie) reste uniquement le taux PLANIFIÉ du budgétaire, jamais le
    // coût réel (voir l'en-tête du fichier). row lui-même reste nécessaire :
    // valide que la tâche est bien encore liée à une catégorie existante.
    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) throw new HttpError(404, "Employé introuvable.");
    return { category: task.category, costRate: Number(employee.costRate), techLevelId: null, rateType: null, linkedProjectId: null, linkedRollingId: null };
  }
  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee) throw new HttpError(404, "Employé introuvable.");
  return { category: task.category, costRate: Number(employee.costRate), techLevelId: null, rateType: null, linkedProjectId: null, linkedRollingId: null };
}

async function requireActiveTask(taskId: string): Promise<PunchableTask> {
  const task = await prisma.punchableTask.findUnique({ where: { id: taskId } });
  if (!task || !task.active) throw new HttpError(404, "Tâche punchable introuvable ou désactivée.");
  return task;
}

async function requirePunchRoundingMinutes(): Promise<number> {
  const settings = await prisma.settings.findFirst();
  if (!settings) throw new HttpError(500, "Paramètres non initialisés — lancer le seed.");
  return settings.punchRoundingMinutes;
}

type TimeEntryWithRelations = Prisma.TimeEntryGetPayload<{
  include: { employee: true; project: true; rolling: { include: { contact: true } }; task: true; techLevel: true };
}>;
const ENTRY_INCLUDE = { employee: true, project: true, rolling: { include: { contact: true } }, task: true, techLevel: true } as const;

export interface TimeEntryDto {
  id: string;
  date: string;
  employeeId: string;
  employeeName: string;
  projectType: string;
  projectId: string | null;
  projectLabel: string | null;
  rollingId: string | null;
  rollingLabel: string | null;
  bonDeTravailId: string | null;
  category: string;
  categoryLabel: string;
  taskId: string | null;
  taskLabel: string | null;
  startAt: string;
  endAt: string | null;
  exactMinutes: number | null;
  roundedMinutes: number | null;
  note: string | null;
  status: string;
  locked: boolean;
  techLevelId: string | null;
  techLevelLabel: string | null;
  rateType: string | null;
  blockageNote: string | null;
  costRate?: number;
}

function toDto(entry: TimeEntryWithRelations, viewerPersona: Persona): TimeEntryDto {
  const dto: TimeEntryDto = {
    id: entry.id,
    date: entry.date.toISOString().slice(0, 10),
    employeeId: entry.employeeId,
    employeeName: entry.employee.name,
    projectType: entry.projectType,
    projectId: entry.projectId,
    projectLabel: entry.project ? `${entry.project.projectNumber} — ${entry.project.name}` : null,
    rollingId: entry.rollingId,
    rollingLabel: entry.rolling ? `${entry.rolling.rollingNumber} — ${entry.rolling.contact.company ?? entry.rolling.contact.name}` : null,
    bonDeTravailId: entry.bonDeTravailId,
    category: entry.category,
    categoryLabel: categoryLabel(entry.category),
    taskId: entry.taskId,
    taskLabel: entry.task?.label ?? null,
    startAt: entry.startAt.toISOString(),
    endAt: entry.endAt?.toISOString() ?? null,
    exactMinutes: entry.exactMinutes,
    roundedMinutes: entry.roundedMinutes,
    note: entry.note,
    status: entry.status,
    locked: entry.status === "approved",
    techLevelId: entry.techLevelId,
    techLevelLabel: entry.techLevel?.label ?? null,
    rateType: entry.rateType,
    blockageNote: entry.blockageNote,
  };
  if (canSeeFinancialValues(viewerPersona)) dto.costRate = Number(entry.costRate);
  return dto;
}

export interface StartTimerInput {
  employeeId: string;
  projectType: "project" | "service" | "internal" | "rolling";
  projectId?: string;
  rollingId?: string;
  bonDeTravailId?: string;
  taskId: string;
  note?: string;
  techLevelId?: string;
  rateType?: "regular" | "overtime" | "extra";
}

export async function startTimer(actorEmployeeId: string, actorPersona: Persona, input: StartTimerInput): Promise<TimeEntryDto> {
  const employeeId = await resolveActingEmployeeId(actorEmployeeId, actorPersona, input.employeeId);
  const running = await prisma.timeEntry.findFirst({ where: { employeeId, endAt: null, deletedAt: null } });
  if (running) throw new HttpError(409, "Un punch est déjà actif pour cet employé — arrêtez-le avant d'en débuter un autre.");

  const task = await requireActiveTask(input.taskId);
  const resolved = await resolvePunchTarget(actorPersona, employeeId, task, input);
  const today = new Date().toISOString().slice(0, 10);

  const entry = await prisma.timeEntry.create({
    data: {
      date: new Date(today),
      employeeId,
      projectType: input.projectType,
      // Call de service "lié" à un projet (27 août 2026) : resolved.linkedProjectId
      // (ServiceCall.projectId) suit automatiquement — jamais forcé à null pour
      // ce cas, contrairement à un call non lié ou une entrée interne.
      projectId: input.projectType === "project" ? (input.projectId ?? null) : resolved.linkedProjectId,
      rollingId: input.projectType === "rolling" ? (input.rollingId ?? null) : resolved.linkedRollingId,
      bonDeTravailId: input.projectType === "service" ? input.bonDeTravailId : null,
      category: resolved.category,
      taskId: task.id,
      startAt: new Date(),
      endAt: null,
      note: input.note ?? null,
      costRate: resolved.costRate,
      techLevelId: resolved.techLevelId,
      rateType: resolved.rateType,
    },
    include: ENTRY_INCLUDE,
  });
  return toDto(entry, actorPersona);
}

export async function stopTimer(actorEmployeeId: string, actorPersona: Persona, entryId: string): Promise<TimeEntryDto> {
  const entry = await prisma.timeEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new HttpError(404, "Punch introuvable.");
  if (entry.endAt) throw new HttpError(409, "Ce punch est déjà arrêté.");
  if (entry.employeeId !== actorEmployeeId && !canPunchForOtherEmployee(actorPersona)) {
    throw new HttpError(403, "Vous ne pouvez arrêter que votre propre punch.");
  }
  const roundingMinutes = await requirePunchRoundingMinutes();
  const endAt = new Date();
  // Toujours vers le haut, jamais vers le bas (confirmé) — un punch de
  // quelques secondes doit compter comme 1 minute exacte, pas 0 (Math.round
  // aurait arrondi 0,08 minute à 0, faisant disparaître le punch de
  // roundPunchMinutes aussi, puisque Math.ceil(0 / x) = 0).
  const exactMinutes = Math.max(0, Math.ceil((endAt.getTime() - entry.startAt.getTime()) / 60000));
  const roundedMinutes = roundPunchMinutes(exactMinutes, roundingMinutes);

  const updated = await prisma.timeEntry.update({
    where: { id: entryId },
    data: { endAt, exactMinutes, roundedMinutes },
    include: ENTRY_INCLUDE,
  });
  return toDto(updated, actorPersona);
}

export interface ManualEntryInput {
  employeeId: string;
  date: string;
  projectType: "project" | "service" | "internal" | "rolling";
  projectId?: string;
  rollingId?: string;
  bonDeTravailId?: string;
  taskId: string;
  hours: number;
  note?: string;
  techLevelId?: string;
  rateType?: "regular" | "overtime" | "extra";
  blockageNote?: string;
}

export async function createManualEntry(actorEmployeeId: string, actorPersona: Persona, input: ManualEntryInput): Promise<TimeEntryDto> {
  const employeeId = await resolveActingEmployeeId(actorEmployeeId, actorPersona, input.employeeId);
  if (!(input.hours > 0)) throw new HttpError(400, "Le nombre d'heures doit être positif.");

  const task = await requireActiveTask(input.taskId);
  const resolved = await resolvePunchTarget(actorPersona, employeeId, task, input);
  const roundingMinutes = await requirePunchRoundingMinutes();
  const exactMinutes = Math.ceil(input.hours * 60);
  const roundedMinutes = roundPunchMinutes(exactMinutes, roundingMinutes);
  // Entrée manuelle = travail déjà terminé, saisi après coup — startAt/endAt
  // n'ont aucun sens en heure d'horloge réelle ici (contrairement au
  // minuteur), seule la date + la durée comptent.
  const at = new Date(`${input.date}T12:00:00.000Z`);

  const entry = await prisma.timeEntry.create({
    data: {
      date: new Date(input.date),
      employeeId,
      projectType: input.projectType,
      // Même raison que startTimer ci-dessus (call de service lié à un projet).
      projectId: input.projectType === "project" ? (input.projectId ?? null) : resolved.linkedProjectId,
      rollingId: input.projectType === "rolling" ? (input.rollingId ?? null) : resolved.linkedRollingId,
      bonDeTravailId: input.projectType === "service" ? input.bonDeTravailId : null,
      category: resolved.category,
      taskId: task.id,
      startAt: at,
      endAt: at,
      exactMinutes,
      roundedMinutes,
      note: input.note ?? null,
      blockageNote: input.blockageNote ?? null,
      costRate: resolved.costRate,
      techLevelId: resolved.techLevelId,
      rateType: resolved.rateType,
    },
    include: ENTRY_INCLUDE,
  });
  return toDto(entry, actorPersona);
}

/**
 * Filtres communs à listMyTimeEntries/listAllTimeEntries (12 novembre 2026,
 * demande explicite — la liste grossissait sans fin). `reference` encode à
 * la fois le type ET l'id, même esprit que l'option "Inventaire" des
 * Achats : "project:<id>" | "rolling:<id>" | "service:<id>" | "internal".
 * "internal" filtre directement sur projectType (jamais sur l'absence des 3
 * FK — un appel de service NON lié a aussi ses 3 FK nulles, projectType
 * reste le seul discriminant fiable). Les 3 autres filtrent sur la vraie FK
 * (projectId/rollingId/bonDeTravailId) plutôt que sur projectType, pour
 * qu'un appel de service lié à un projet compte aussi dans les heures de
 * CE projet quand on filtre par lui — comportement voulu, pas une
 * approximation. "service:<id>" filtre par Bon de travail précis (Chantier D,
 * 16 novembre 2026) — un déplacement, pas tout le Call de service parent.
 */
export interface TimeEntryListFilter {
  dateFrom?: string;
  dateTo?: string;
  employeeId?: string;
  reference?: string;
}

const TIME_ENTRIES_PAGE_SIZE = 25;

function timeEntryDateRangeWhere(filter: TimeEntryListFilter): Prisma.TimeEntryWhereInput {
  if (!filter.dateFrom && !filter.dateTo) return {};
  const gte = filter.dateFrom ? new Date(`${filter.dateFrom}T00:00:00.000Z`) : undefined;
  let lt: Date | undefined;
  if (filter.dateTo) {
    lt = new Date(`${filter.dateTo}T00:00:00.000Z`);
    lt.setUTCDate(lt.getUTCDate() + 1);
  }
  return { date: { ...(gte ? { gte } : {}), ...(lt ? { lt } : {}) } };
}

function timeEntryReferenceWhere(filter: TimeEntryListFilter): Prisma.TimeEntryWhereInput {
  if (!filter.reference) return {};
  if (filter.reference === "internal") return { projectType: "internal" };
  const [kind, refId] = filter.reference.split(":");
  if (kind === "project" && refId) return { projectId: refId };
  if (kind === "rolling" && refId) return { rollingId: refId };
  if (kind === "service" && refId) return { bonDeTravailId: refId };
  return {};
}

function hasActiveTimeEntryFilter(filter: TimeEntryListFilter): boolean {
  return Boolean(filter.dateFrom || filter.dateTo || filter.employeeId || filter.reference);
}

export async function listMyTimeEntries(employeeId: string, viewerPersona: Persona, filter: TimeEntryListFilter = {}): Promise<TimeEntryDto[]> {
  const entries = await prisma.timeEntry.findMany({
    where: { employeeId, deletedAt: null, ...timeEntryDateRangeWhere(filter), ...timeEntryReferenceWhere(filter) },
    include: ENTRY_INCLUDE,
    orderBy: { startAt: "desc" },
    ...(hasActiveTimeEntryFilter(filter) ? {} : { take: TIME_ENTRIES_PAGE_SIZE }),
  });
  return entries.map((entry) => toDto(entry, viewerPersona));
}

/** File d'approbation — jamais un punch encore actif (endAt nul), voir approveTimeEntry. */
export async function listTimeEntriesForApproval(viewerPersona: Persona): Promise<TimeEntryDto[]> {
  const entries = await prisma.timeEntry.findMany({
    where: { status: "submitted", endAt: { not: null }, deletedAt: null },
    include: ENTRY_INCLUDE,
    orderBy: { startAt: "asc" },
  });
  return entries.map((entry) => toDto(entry, viewerPersona));
}

/** Vue Direction — toutes les entrées, la plus récente d'abord. */
export async function listAllTimeEntries(viewerPersona: Persona, filter: TimeEntryListFilter = {}): Promise<TimeEntryDto[]> {
  const entries = await prisma.timeEntry.findMany({
    where: {
      deletedAt: null,
      ...(filter.employeeId ? { employeeId: filter.employeeId } : {}),
      ...timeEntryDateRangeWhere(filter),
      ...timeEntryReferenceWhere(filter),
    },
    include: ENTRY_INCLUDE,
    orderBy: { startAt: "desc" },
    ...(hasActiveTimeEntryFilter(filter) ? {} : { take: TIME_ENTRIES_PAGE_SIZE }),
  });
  return entries.map((entry) => toDto(entry, viewerPersona));
}

/** Corbeille — Direction seulement (canDeleteTimeEntry), pour corriger une erreur de punch. */
export async function deleteTimeEntry(entryId: string): Promise<void> {
  const entry = await prisma.timeEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new HttpError(404, "Punch introuvable.");
  if (entry.deletedAt) throw new HttpError(400, "Ce punch est déjà dans la corbeille.");
  await prisma.timeEntry.update({ where: { id: entryId }, data: { deletedAt: new Date() } });
}

export async function approveTimeEntry(entryId: string, actorPersona: Persona): Promise<TimeEntryDto> {
  const entry = await prisma.timeEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new HttpError(404, "Punch introuvable.");
  if (!entry.endAt) throw new HttpError(409, "Ce punch est encore actif — impossible de l'approuver avant qu'il soit arrêté.");
  if (entry.status === "approved") throw new HttpError(409, "Ce punch est déjà approuvé.");

  const updated = await prisma.timeEntry.update({ where: { id: entryId }, data: { status: "approved" }, include: ENTRY_INCLUDE });
  return toDto(updated, actorPersona);
}

function referenceLabel(entry: { projectType: string; projectId: string | null; rollingId: string | null; bonDeTravailId: string | null }): string {
  if (entry.projectType === "project") return `project:${entry.projectId}`;
  if (entry.projectType === "rolling") return `rolling:${entry.rollingId}`;
  if (entry.projectType === "service") return `service:${entry.bonDeTravailId}`;
  return "internal";
}

export interface UpdateTimeEntryInput {
  note?: string;
  blockageNote?: string | null;
  projectType?: "project" | "service" | "internal" | "rolling";
  projectId?: string;
  rollingId?: string;
  bonDeTravailId?: string;
  taskId?: string;
  hours?: number;
  date?: string;
  justification?: string;
}

/**
 * Correction avant approbation (l'employé, canEditOwnPunch) OU par Direction
 * à tout moment (canApprovePunch) — dans ce dernier cas, un punch déjà
 * approuvé repasse en "submitted" plutôt que d'être modifié en silence.
 * Un changement de référence (projet/call/interne) est journalisé
 * (logPunchReassignment, jamais réimplémenté ici).
 */
export async function updateTimeEntry(
  entryId: string,
  actorEmployeeId: string,
  actorPersona: Persona,
  patch: UpdateTimeEntryInput,
): Promise<TimeEntryDto> {
  const entry = await prisma.timeEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new HttpError(404, "Punch introuvable.");

  const settings = await loadDelegationSettings();
  const isOwnerEdit = canEditOwnPunch(actorPersona, { employee: entry.employeeId, status: entry.status }, actorEmployeeId);
  const isDirectionEdit = canApprovePunch(settings, actorPersona);
  if (!isOwnerEdit && !isDirectionEdit) throw new HttpError(403, "Vous ne pouvez pas modifier ce punch.");
  if (!entry.endAt) throw new HttpError(409, "Ce punch est encore actif — arrêtez-le avant de le corriger.");

  const referenceChanged =
    (patch.projectType !== undefined && patch.projectType !== entry.projectType) ||
    (patch.projectId !== undefined && patch.projectId !== entry.projectId) ||
    (patch.rollingId !== undefined && patch.rollingId !== entry.rollingId) ||
    (patch.bonDeTravailId !== undefined && patch.bonDeTravailId !== entry.bonDeTravailId);

  const data: Prisma.TimeEntryUncheckedUpdateInput = {};
  if (patch.note !== undefined) data.note = patch.note;
  if (patch.blockageNote !== undefined) data.blockageNote = patch.blockageNote;

  if (referenceChanged || patch.taskId) {
    const task = patch.taskId ? await requireActiveTask(patch.taskId) : await requireActiveTask(entry.taskId!);
    const nextProjectType = patch.projectType ?? entry.projectType;
    const resolved = await resolvePunchTarget(actorPersona, entry.employeeId, task, {
      projectType: nextProjectType,
      projectId: patch.projectId ?? entry.projectId,
      rollingId: patch.rollingId ?? entry.rollingId,
      bonDeTravailId: patch.bonDeTravailId ?? entry.bonDeTravailId,
      techLevelId: entry.techLevelId,
      rateType: entry.rateType,
    });
    data.projectType = nextProjectType;
    // Même raison que startTimer/createManualEntry (call de service lié à un projet).
    data.projectId = nextProjectType === "project" ? (patch.projectId ?? entry.projectId) : resolved.linkedProjectId;
    data.rollingId = nextProjectType === "rolling" ? (patch.rollingId ?? entry.rollingId) : resolved.linkedRollingId;
    data.bonDeTravailId = nextProjectType === "service" ? patch.bonDeTravailId ?? entry.bonDeTravailId : null;
    data.category = resolved.category;
    data.taskId = task.id;
    data.costRate = resolved.costRate;
    data.techLevelId = resolved.techLevelId;
    data.rateType = resolved.rateType;
  }

  if (patch.hours !== undefined) {
    if (!(patch.hours > 0)) throw new HttpError(400, "Le nombre d'heures doit être positif.");
    const roundingMinutes = await requirePunchRoundingMinutes();
    const exactMinutes = Math.ceil(patch.hours * 60);
    data.exactMinutes = exactMinutes;
    data.roundedMinutes = roundPunchMinutes(exactMinutes, roundingMinutes);
  }

  if (patch.date !== undefined) {
    // Même ancrage midi UTC que createManualEntry ci-dessus — garde
    // `date` (@db.Date) et `startAt`/`endAt` cohérents entre eux (tri des
    // listes, calcul "mes heures cette semaine" du tableau de bord), peu
    // importe si le punch vient d'un minuteur ou d'une entrée manuelle à
    // l'origine : une fois corrigé ici, la seule chose qui compte est la
    // date + le nombre d'heures, jamais une heure d'horloge réelle (même
    // logique déjà en place pour `hours` juste au-dessus).
    data.date = new Date(patch.date);
    const at = new Date(`${patch.date}T12:00:00.000Z`);
    data.startAt = at;
    data.endAt = at;
  }

  if (entry.status === "approved") data.status = "submitted";

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.timeEntry.update({ where: { id: entryId }, data, include: ENTRY_INCLUDE });
    if (referenceChanged) {
      const logEntry = logPunchReassignment([], {
        entryId,
        fromReference: referenceLabel(entry),
        toReference: referenceLabel(saved),
        reassignedBy: actorEmployeeId,
        justification: patch.justification,
      });
      await tx.auditLogEntry.create({
        data: {
          actorId: actorEmployeeId,
          actorPersona,
          action: logEntry.type,
          entityType: "TimeEntry",
          entityId: logEntry.entryId,
          meta: { fromReference: logEntry.fromReference, toReference: logEntry.toReference },
          justification: logEntry.justification || null,
        },
      });
    }
    return saved;
  });

  return toDto(updated, actorPersona);
}

export interface PunchableTaskDto {
  id: string;
  category: string;
  categoryLabel: string;
  label: string;
  scope: "project" | "internal" | "service";
}

export async function listPunchableTasks(): Promise<PunchableTaskDto[]> {
  const rows = await prisma.punchableTask.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { sortOrder: "asc" }] });
  return rows.map((row) => ({
    id: row.id,
    category: row.category,
    categoryLabel: categoryLabel(row.category),
    label: row.label,
    scope: row.budgetModelRowId ? "project" : row.category === "service" ? "service" : "internal",
  }));
}

export interface ProjectOptionDto {
  id: string;
  label: string;
  projectNumber: string;
  name: string;
}

export async function listProjectOptions(): Promise<ProjectOptionDto[]> {
  const rows = await prisma.project.findMany({
    where: { archivedAt: null, deletedAt: null },
    select: { id: true, projectNumber: true, name: true },
    orderBy: { projectNumber: "asc" },
  });
  return rows.map((row) => ({ id: row.id, label: `${row.projectNumber} — ${row.name}`, projectNumber: row.projectNumber, name: row.name }));
}

export interface RollingOptionDto {
  id: string;
  label: string;
  rollingNumber: string;
}

/** Étiquette = rollingNumber — company ?? contactName (31 août 2026, demande de l'utilisatrice — le sélecteur de punch n'affichait que le nom du client, jamais le numéro, contrairement aux autres écrans du roulement). */
export async function listRollingOptions(): Promise<RollingOptionDto[]> {
  const rows = await prisma.rolling.findMany({
    // archivedAt/deletedAt ajoutés le 28 août 2026 (après ce filtre) — un
    // roulement archivé/supprimé ne doit pas être une cible de punch ni de
    // Scan QR, même règle que listRollings (rollings/service.ts).
    where: { closedAt: null, archivedAt: null, deletedAt: null },
    select: { id: true, rollingNumber: true, contact: { select: { name: true, company: true } } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((row) => ({ id: row.id, label: `${row.rollingNumber} — ${row.contact.company ?? row.contact.name}`, rollingNumber: row.rollingNumber }));
}

export interface PunchableEmployeeDto {
  id: string;
  name: string;
  techLevelIds: string[];
}

/**
 * Liste allégée (jamais costRate ni autre champ sensible) — pour le
 * sélecteur d'employé quand Direction/Administration/Propriétaire punchent
 * pour quelqu'un d'autre (canPunchForOtherEmployee). Volontairement séparée
 * de GET /api/employees (canAccessSettings, Direction seulement) : ce
 * dernier reste réservé aux Paramètres, jamais élargi pour ce besoin.
 */
export async function listPunchableEmployees(): Promise<PunchableEmployeeDto[]> {
  const employees = await prisma.employee.findMany({
    where: { active: true },
    include: { techLevels: true },
    orderBy: { name: "asc" },
  });
  return employees.map((employee) => ({
    id: employee.id,
    name: employee.name,
    techLevelIds: employee.techLevels.map((techLevel) => techLevel.id),
  }));
}

export interface TimeEntryFilterEmployeeDto {
  id: string;
  name: string;
  active: boolean;
}

/**
 * Employés pour le filtre "Employé" de la vue Temps/Direction (16 décembre
 * 2026, demande explicite de Marie) — contrairement à listPunchableEmployees
 * ci-dessus (utilisée partout ailleurs pour choisir à QUI assigner une
 * NOUVELLE opération : punch manuel, livreur, technicien assigné — toujours
 * actifs seulement), cette liste inclut aussi les employés archivés :
 * retrouver l'historique d'un employé parti reste un geste de LECTURE,
 * jamais une nouvelle opération. `active` exposé pour que le frontend
 * regroupe les deux dans le sélecteur, jamais mélangés sans distinction.
 */
export async function listTimeEntryFilterEmployees(): Promise<TimeEntryFilterEmployeeDto[]> {
  const employees = await prisma.employee.findMany({
    select: { id: true, name: true, active: true },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
  return employees;
}

export interface BonDeTravailOptionDto {
  id: string;
  label: string;
}

/**
 * Bons de travail à choisir pour puncher (Chantier D, 16 novembre 2026 —
 * remplace listServiceCallOptions, qui listait les ServiceCall à plat avant
 * l'introduction des Bons de travail). Jamais un BT déjà facturé
 * (invoicePlanEntryId posé — figé, plus une cible de punch). Un Employé ne
 * voit que les BT où il est RÉELLEMENT assigné (pas seulement le Call
 * parent) — même filtre exact que canPunchServiceCall dans resolvePunchTarget,
 * pour ne jamais lister une option qui mènerait à un 403 au punch réel.
 * Libellé = numéro du BT + numéro du Call parent + entreprise du client
 * (JAMAIS `request`, le texte libre de la demande d'origine — pouvait faire
 * plusieurs phrases dans ce sélecteur, rapporté le 15 septembre 2026). Repli
 * sur le nom du contact si aucune entreprise n'est renseignée.
 */
export async function listBonDeTravailOptions(employeeId: string, persona: Persona): Promise<BonDeTravailOptionDto[]> {
  const rows = await prisma.bonDeTravail.findMany({
    where: {
      deletedAt: null,
      invoicePlanEntryId: null,
      ...(persona === "member" ? { assignedEmployees: { some: { id: employeeId } } } : {}),
    },
    select: { id: true, displayId: true, serviceCall: { select: { displayId: true, contact: { select: { company: true, name: true } } } } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    label: `${row.displayId} — ${row.serviceCall.displayId} — ${row.serviceCall.contact.company ?? row.serviceCall.contact.name}`,
  }));
}
