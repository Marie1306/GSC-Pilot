/**
 * Projets — Phase 1 : conversion d'un budgétaire « Contrat obtenu » en
 * projet réel, et écran de détail « coup d'œil » seulement (les totaux
 * globaux). La table de comparaison planifié/réel par catégorie, le Gantt,
 * les sous-assemblages, le suivi des achats/heures réels et la facturation
 * restent hors de cette phase — voir la spécification confirmée, section
 * « Conversion Budgétaire → Projet — préparation » (12 août 2026) : leur
 * détail exact reste à vérifier avec l'utilisatrice avant de les construire.
 *
 * Répartition confirmée le 12 août 2026 : `plannedHours`/`plannedPurchases`
 * viennent des catégories du budgétaire selon leur `kind` (labor vs
 * purchase) — jamais des back-up, qui ont leurs propres champs séparés
 * (`backupHours`/`backupHoursCost`, `projectBackupAmount`). `laborHours`/
 * `laborCost` démarrent égaux à `plannedHours`/coût de main-d'œuvre à la
 * conversion, puis grossissent seuls avec chaque avenant (`amendments.ts`,
 * jamais modifié) — `plannedHours`/`actualHours` restent la référence figée
 * pour la comparaison, jamais touchés par un avenant.
 */
import {
  projectMargin,
  financialStatus,
  actualHoursByCategory,
  canSeeFinancialValues,
  BUDGET_CATEGORY_GROUP,
  BUDGET_CATEGORY_LABELS,
  BUDGET_CATEGORY_SLUGS,
  BACKUP_ELIGIBLE_ALIAS,
  sectionSummary,
  computeBillingPlan,
  invoiceStatus,
  computeInvoiceTax,
  type BillingSplitStep,
  FULFILLMENT_MODES,
  chooseFulfillment as chooseFulfillmentPure,
  confirmFulfillment as confirmFulfillmentPure,
  projectLifecycleTab,
  type BudgetCategorySlug,
  type FinancialStatus,
  type FulfillmentMode,
  type Persona,
  type ProjectLifecycleTab,
} from "@gsc-pilot/business-rules";
import { prisma } from "../../db.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { getBudgetDetail } from "../budgets/service.js";
import { ensureContactRow } from "../clientRequests/service.js";
import { projectPurchasesActual, listProjectPurchaseEntries } from "../purchases/service.js";
import { parseBillingSplit } from "../settings/billingSplit.js";
import { createFulfillmentDelivery } from "../deliveries/service.js";
import { resolveSequentialNumber } from "../settings/sequentialNumbers.js";
import { getConfirmationBreakdownsByBudgetIds } from "../confirmationsDeCommande/service.js";
import { runProjectDriveFolderCopy } from "../../lib/googleDrive/service.js";
import type { Project, Prisma } from "../../generated/prisma/client.js";

export interface ConvertBudgetToProjectInput {
  name: string;
  /**
   * Optionnel — reprendre un numéro hérité de l'ancien système (ex. 2267).
   * Nombre brut, jamais de préfixe ni de zéros devant (confirmé le 17 août
   * 2026, contrairement à BG-AAAA-NNNN etc.). Absent = numéro automatique
   * (settings.nextProjectNumber). Dans les deux cas, le compteur est mis à
   * jour au MAXIMUM utilisé — jamais simplement incrémenté à l'aveugle —
   * pour que l'automatique reprenne correctement après un numéro manuel.
   */
  projectNumber?: string;
}

/** Numéro suggéré pour préremplir le champ du formulaire — jamais deviné côté interface. */
export async function getNextProjectNumber(): Promise<number> {
  const settings = await prisma.settings.findFirst();
  if (!settings) throw new HttpError(500, "Paramètres non initialisés — lancer le seed.");
  return settings.nextProjectNumber;
}

export async function convertBudgetToProject(createdById: string, budgetId: string, input: ConvertBudgetToProjectInput): Promise<Project> {
  const name = input.name?.trim();
  if (!name) throw new HttpError(400, "Le nom du projet est requis.");

  const requestedNumber = input.projectNumber?.trim();
  if (requestedNumber !== undefined && requestedNumber !== "" && !/^\d+$/.test(requestedNumber)) {
    throw new HttpError(400, "Le numéro de projet doit être composé uniquement de chiffres.");
  }
  if (requestedNumber) {
    // findFirst (pas findUnique) : projectNumber n'est plus @unique en DB depuis le
    // 2 septembre 2026 — un projet supprimé (deletedAt) ne doit plus bloquer son
    // ancien numéro pour un nouveau projet (voir commentaire schema.prisma).
    const taken = await prisma.project.findFirst({ where: { projectNumber: requestedNumber, deletedAt: null } });
    if (taken) throw new HttpError(409, `Le numéro ${requestedNumber} est déjà utilisé par un autre projet.`);
  }

  const budget = await prisma.budget.findUnique({ where: { id: budgetId } });
  if (!budget) throw new HttpError(404, "Budgétaire introuvable.");
  if (budget.status !== "won") throw new HttpError(400, "Seul un budgétaire au statut « Contrat obtenu » peut être converti en projet.");

  const existing = await prisma.project.findUnique({ where: { budgetId } });
  if (existing) throw new HttpError(400, "Ce budgétaire a déjà été converti en projet.");

  if (!budget.clientRequestId) {
    throw new HttpError(500, "Ce budgétaire n'a pas de demande client associée — impossible de déterminer le contact du projet.");
  }
  const clientRequest = await prisma.clientRequest.findUnique({ where: { id: budget.clientRequestId }, select: { contactId: true } });
  if (!clientRequest) throw new HttpError(500, "Demande client introuvable pour ce budgétaire.");

  const detail = await getBudgetDetail(budgetId);

  const laborSections = detail.sections.filter((section) => section.kind === "labor");
  const purchaseSections = detail.sections.filter((section) => section.kind === "purchase");
  const plannedHours = laborSections.reduce((sum, section) => sum + section.hours, 0);
  const laborCost = laborSections.reduce((sum, section) => sum + section.baseCost, 0);
  const plannedPurchases = purchaseSections.reduce((sum, section) => sum + section.baseCost, 0);

  // "Installation planifiée" (grille de la vue projet) : heures + achats +
  // frais divers des 3 catégories du groupe "installation", avant marge —
  // gelé ici même esprit que plannedHours/plannedPurchases ci-dessus.
  const installationSections = detail.sections.filter(
    (section) => BUDGET_CATEGORY_GROUP[section.category as BudgetCategorySlug] === "installation",
  );
  const installationPlannedHours = installationSections.reduce((sum, section) => sum + section.hours, 0);
  const installationPlannedCost = installationSections.reduce((sum, section) => sum + section.baseCost, 0);

  const totalSale = detail.totals.totalSale;
  const totalBaseCost = detail.totals.totalBaseCost;
  const targetMarginPct = totalSale > 0 ? Math.round(((totalSale - totalBaseCost) / totalSale) * 100 * 100) / 100 : 0;

  const project = await prisma.$transaction(async (tx) => {
    const settings = await tx.settings.findFirst();
    if (!settings) throw new HttpError(500, "Paramètres non initialisés — lancer le seed.");
    const projectNumber = requestedNumber || String(settings.nextProjectNumber);
    const nextAfter = Math.max(settings.nextProjectNumber, Number(projectNumber) + 1);

    const project = await tx.project.create({
      data: {
        projectNumber,
        name,
        contactId: clientRequest.contactId,
        clientRequestId: budget.clientRequestId,
        budgetId: budget.id,
        status: "active",
        sold: totalSale,
        plannedPurchases,
        plannedHours,
        laborHours: plannedHours,
        laborCost,
        backupHours: detail.backup.hours,
        backupHoursCost: detail.backup.baseCost,
        backupHourlyRate: detail.backupHourlyRate,
        projectBackupAmount: detail.projectBackup.baseCost,
        installationPlannedHours,
        installationPlannedCost,
        targetMarginPct,
        createdById,
        // "pending" dès la création, jamais le défaut "none" — ferme la
        // fenêtre entre la fin de la transaction et le premier `await` de
        // runProjectDriveFolderCopy (détachée juste après, voir plus bas) où
        // une lecture immédiate du détail verrait sinon "none" (aucun
        // indicateur affiché, le polling conditionnel ne démarre jamais).
        driveFolderStatus: "pending",
      },
    });

    await tx.settings.update({ where: { id: settings.id }, data: { nextProjectNumber: nextAfter } });

    // Cycle de facturation — confirmé le 8-9 août 2026 (billing.ts, jamais
    // modifié) : plan créé une seule fois ici, au prix vendu final gelé.
    // Répartition = Settings.defaultBillingSplit (Paramètres, 20 août 2026),
    // jamais un DEFAULT_BILLING_SPLIT codé en dur — billingSplitOverride
    // (modifier la répartition après coup, par projet) reste hors de cette
    // phase.
    const plan = computeBillingPlan(totalSale, parseBillingSplit(settings.defaultBillingSplit));
    await tx.invoicePlanEntry.createMany({
      data: plan.map((step, index) => ({ projectId: project.id, label: step.label, pct: step.pct, amount: step.amount, status: step.status, sortOrder: index })),
    });

    return project;
  });

  // Copie du dossier Google Drive — détachée, jamais bloquante (décision
  // confirmée le 8 décembre 2026). runProjectDriveFolderCopy ne lève jamais
  // (voir lib/googleDrive/service.ts) ; le .catch() ici n'est qu'un filet au
  // cas où la promesse elle-même rejetterait avant d'y entrer.
  void runProjectDriveFolderCopy(project.id).catch((err) =>
    console.error(`[googleDrive] Échec inattendu pour le projet ${project.id}:`, err),
  );

  return project;
}

export interface NewProjectContactInput {
  contactName: string;
  company?: string;
  contactRole?: string;
  phone?: string;
  email?: string;
}

export interface CreateProjectDirectInput {
  name: string;
  /** Même règle que ConvertBudgetToProjectInput.projectNumber ci-dessus. */
  projectNumber?: string;
  newContact: NewProjectContactInput;
  /** Conversion directe depuis une demande client (31 août 2026) — voir la validation dans createProjectDirect. */
  clientRequestId?: string;
}

/**
 * Conversion directe d'une demande client en projet (31 août 2026, demande
 * explicite de l'utilisatrice) — même mécanique que Budget/ServiceCall/
 * Rolling↔ClientRequest : validée AVANT la transaction, puis
 * ClientRequest.status posé à "converted" DANS la même transaction que la
 * création du projet. Contrairement à budgetId/serviceCallId (colonnes
 * directes sur ClientRequest), la relation gérée vit sur
 * Project.clientRequestId (@unique) — voir schema.prisma.
 */
async function assertClientRequestConvertibleToProject(clientRequestId: string): Promise<void> {
  const request = await prisma.clientRequest.findUnique({ where: { id: clientRequestId }, select: { id: true } });
  if (!request) throw new HttpError(404, "Demande client introuvable.");
  const existing = await prisma.project.findUnique({ where: { clientRequestId }, select: { id: true } });
  if (existing) throw new HttpError(400, "Cette demande a déjà un projet.");
}

/**
 * Création directe, hors conversion d'un budgétaire (spécification confirmée,
 * section « Projets — création directe », 9 août 2026) : Direction et
 * Propriétaire seulement (canCreateProjectDirectly, déjà en place côté
 * routes). Contact résolu via ensureContactRow — même mécanisme de
 * déduplication/catégorisation ("Projet") que les demandes clients/
 * budgétaires/appels de service, confirmé branché ici aussi par la
 * spécification.
 *
 * Aucun budgétaire à l'origine : tous les champs $ (sold, plannedHours,
 * targetMarginPct, etc.) restent à leur valeur par défaut du schéma —
 * voir le commentaire sur Project.targetMarginPct ("absente pour un projet
 * créé directement"). Pas de plan de facturation généré ici non plus,
 * contrairement à convertBudgetToProject : rien de réel à répartir tant
 * qu'aucun prix vendu n'est connu — l'édition de ces champs sur un projet
 * direct reste hors de cette passe (pas d'écran « méta » pour le Projet,
 * contrairement au Budgétaire).
 */
export async function createProjectDirect(createdById: string, input: CreateProjectDirectInput): Promise<Project> {
  const name = input.name?.trim();
  if (!name) throw new HttpError(400, "Le nom du projet est requis.");
  if (!input.newContact?.contactName?.trim()) throw new HttpError(400, "Le nom du contact est requis.");
  if (input.clientRequestId) await assertClientRequestConvertibleToProject(input.clientRequestId);

  const requestedNumber = input.projectNumber?.trim();
  if (requestedNumber !== undefined && requestedNumber !== "" && !/^\d+$/.test(requestedNumber)) {
    throw new HttpError(400, "Le numéro de projet doit être composé uniquement de chiffres.");
  }
  if (requestedNumber) {
    // findFirst (pas findUnique) : projectNumber n'est plus @unique en DB depuis le
    // 2 septembre 2026 — un projet supprimé (deletedAt) ne doit plus bloquer son
    // ancien numéro pour un nouveau projet (voir commentaire schema.prisma).
    const taken = await prisma.project.findFirst({ where: { projectNumber: requestedNumber, deletedAt: null } });
    if (taken) throw new HttpError(409, `Le numéro ${requestedNumber} est déjà utilisé par un autre projet.`);
  }

  // Résolu AVANT la transaction, même principe que createBudget/createServiceCall.
  const contact = await ensureContactRow({ ...input.newContact, requestType: "project" });

  const project = await prisma.$transaction(async (tx) => {
    const settings = await tx.settings.findFirst();
    if (!settings) throw new HttpError(500, "Paramètres non initialisés — lancer le seed.");
    const projectNumber = requestedNumber || String(settings.nextProjectNumber);
    const nextAfter = Math.max(settings.nextProjectNumber, Number(projectNumber) + 1);

    const project = await tx.project.create({
      data: {
        projectNumber,
        name,
        contactId: contact.id,
        clientRequestId: input.clientRequestId ?? null,
        status: "active",
        createdById,
        driveFolderStatus: "pending", // voir le commentaire équivalent dans convertBudgetToProject ci-dessus
      },
    });

    await tx.settings.update({ where: { id: settings.id }, data: { nextProjectNumber: nextAfter } });

    if (input.clientRequestId) {
      await tx.clientRequest.update({ where: { id: input.clientRequestId }, data: { status: "converted" } });
    }

    return project;
  });

  void runProjectDriveFolderCopy(project.id).catch((err) =>
    console.error(`[googleDrive] Échec inattendu pour le projet ${project.id}:`, err),
  );

  return project;
}

export interface UpdateProjectPlanningInput {
  sold?: number;
  plannedHours?: number;
  plannedPurchases?: number;
  installationPlannedHours?: number;
  installationPlannedCost?: number;
}

/**
 * Remplir après coup les champs qu'un budgétaire aurait normalement fournis
 * — demandé le 19 août 2026 : certaines soumissions se vendent seulement
 * avec un montant global, sans détail d'heures par catégorie (compétition
 * féroce, plusieurs soumissions envoyées en même temps). Chaque champ est
 * indépendant, jamais dérivé d'un autre — remplir plannedHours ne
 * recalcule jamais sold, et vice-versa (confirmé explicitement).
 *
 * Réservé aux projets SANS budgétaire d'origine (budgetId null) : sur un
 * projet converti, ces mêmes champs sont gelés depuis la conversion — même
 * principe que backupHourlyRate/targetMarginPct ailleurs dans ce fichier,
 * jamais réécrits après coup.
 *
 * targetMarginPct reste volontairement absent d'ici : le schéma documente
 * déjà qu'il doit rester nul pour un projet créé directement.
 *
 * Plan de facturation : généré une seule fois, la première fois que sold
 * devient > 0 sur un projet qui n'a encore aucune entrée de plan — même
 * mécanisme (computeBillingPlan) que convertBudgetToProject, jamais
 * réimplémenté. Un sold déjà facturé n'est plus jamais retouché ici, mais
 * reste modifiable (compteurs internes) — seul le plan déjà généré reste
 * gelé, cohérent avec le principe déjà établi ailleurs dans ce module.
 */
export async function updateProjectPlanning(projectId: string, input: UpdateProjectPlanningInput): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");
  if (project.budgetId) {
    throw new HttpError(400, "Ce projet a un budgétaire d'origine — ces champs sont gelés depuis la conversion.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.project.update({
      where: { id: projectId },
      data: {
        ...(input.sold !== undefined && { sold: input.sold }),
        ...(input.plannedHours !== undefined && { plannedHours: input.plannedHours }),
        ...(input.plannedPurchases !== undefined && { plannedPurchases: input.plannedPurchases }),
        ...(input.installationPlannedHours !== undefined && { installationPlannedHours: input.installationPlannedHours }),
        ...(input.installationPlannedCost !== undefined && { installationPlannedCost: input.installationPlannedCost }),
      },
    });

    if (input.sold !== undefined && input.sold > 0) {
      const existingPlan = await tx.invoicePlanEntry.count({ where: { projectId } });
      if (existingPlan === 0) {
        const settings = await tx.settings.findFirst();
        if (!settings) throw new HttpError(500, "Paramètres non initialisés — lancer le seed.");
        const plan = computeBillingPlan(input.sold, parseBillingSplit(settings.defaultBillingSplit));
        await tx.invoicePlanEntry.createMany({
          data: plan.map((step, index) => ({ projectId, label: step.label, pct: step.pct, amount: step.amount, status: step.status, sortOrder: index })),
        });
      }
    }
  });
}

export interface ProjectListItemDto {
  id: string;
  projectNumber: string;
  name: string;
  status: string;
  contactName: string;
  company: string | null;
  deadline: string | null;
  sold?: number;
  hoursUsedPct: number;
  actualHours: number;
  cost?: number;
  grossMargin?: number;
  progressionPct?: number;
  grossMarginPct?: number;
  financialStatus?: FinancialStatus;
  warrantyExpected: boolean;
  warrantyEndsAt: string | null;
  lifecycleTab: ProjectLifecycleTab;
}

/**
 * Carte de la liste Projets (17 août 2026) : mêmes calculs que
 * getProjectDetail (progression, marge réelle, statut financier), mais en
 * lot pour toute la liste plutôt qu'un aller-retour DB par projet — un seul
 * fetch TimeEntry/PurchaseRequest/ProjectPurchaseEntry, regroupé en JS par
 * projectId (même raison qu'ailleurs : le coût réel est un produit
 * heures × costRate par ligne, pas une colonne agrégeable directement en
 * SQL — voir project-actuals.ts).
 *
 * Plus de filtre `closedAt: null` depuis la Phase 2D (Garantie, 17 août
 * 2026) : les 3 onglets (Actifs/Garantie/Fermés) sont dérivés de la liste
 * complète côté interface via `lifecycleTab` (warranty.ts) — jamais un
 * filtre serveur séparé par onglet, pour rester cohérent avec la dérivation
 * "jamais un nouveau statut stocké" confirmée pour la garantie.
 */
export async function listProjects(viewerPersona: Persona): Promise<ProjectListItemDto[]> {
  const showFinancials = canSeeFinancialValues(viewerPersona);
  const projects = await prisma.project.findMany({
    where: { archivedAt: null, deletedAt: null },
    include: { contact: { select: { name: true, company: true } } },
    orderBy: { projectNumber: "asc" },
  });
  const ids = projects.map((project) => project.id);

  const budgetIds = projects.map((project) => project.budgetId).filter((id): id is string => id !== null);

  const [timeEntries, appliedRequests, approvedEntries, settings, laborSections, budgetsById] = await Promise.all([
    prisma.timeEntry.findMany({
      where: { projectId: { in: ids }, status: "approved", deletedAt: null },
      select: { projectId: true, category: true, status: true, roundedMinutes: true, costRate: true },
    }),
    prisma.purchaseRequest.findMany({
      where: { projectId: { in: ids }, appliedToProjectAt: { not: null } },
      select: { projectId: true, amount: true },
    }),
    prisma.projectPurchaseEntry.findMany({
      where: { projectId: { in: ids }, status: "approved" },
      select: { projectId: true, amount: true },
    }),
    prisma.settings.findFirst(),
    // "Valeur des heures" (voir computeHoursValueBase) : un seul fetch batché
    // des sections labor de tous les budgétaires de la liste, jamais un
    // aller-retour getBudgetDetail par projet (même raison que
    // timeEntries/achats ci-dessus — voir le commentaire de fonction).
    budgetIds.length > 0
      ? prisma.budgetSection.findMany({ where: { budgetId: { in: budgetIds }, kind: "labor" }, include: { rows: true } })
      : Promise.resolve([]),
    budgetIds.length > 0
      ? prisma.budget.findMany({ where: { id: { in: budgetIds } }, select: { id: true, backupHoursPct: true } })
      : Promise.resolve([]),
  ]);
  if (!settings) throw new HttpError(500, "Paramètres non initialisés — lancer le seed.");

  const laborSectionsByBudget = new Map<string, typeof laborSections>();
  for (const section of laborSections) {
    const list = laborSectionsByBudget.get(section.budgetId) ?? [];
    list.push(section);
    laborSectionsByBudget.set(section.budgetId, list);
  }
  const backupPctByBudget = new Map(budgetsById.map((budget) => [budget.id, Number(budget.backupHoursPct)]));

  const timeEntriesByProject = new Map<string, typeof timeEntries>();
  for (const entry of timeEntries) {
    if (!entry.projectId) continue;
    const list = timeEntriesByProject.get(entry.projectId) ?? [];
    list.push(entry);
    timeEntriesByProject.set(entry.projectId, list);
  }
  const purchasesByProject = new Map<string, number>();
  for (const request of appliedRequests) {
    if (!request.projectId) continue;
    purchasesByProject.set(request.projectId, round2((purchasesByProject.get(request.projectId) ?? 0) + Number(request.amount ?? 0)));
  }
  for (const entry of approvedEntries) {
    if (!entry.projectId) continue;
    purchasesByProject.set(entry.projectId, round2((purchasesByProject.get(entry.projectId) ?? 0) + Number(entry.amount)));
  }

  const thresholds = {
    conformeThreshold: Number(settings.marginConformeThreshold),
    atRiskThreshold: Number(settings.marginAtRiskThreshold),
  };

  return projects.map((project) => {
    const actualByCategory = actualHoursByCategory(
      (timeEntriesByProject.get(project.id) ?? []).map((entry) => ({
        category: entry.category,
        status: entry.status,
        roundedMinutes: entry.roundedMinutes,
        costRate: Number(entry.costRate),
      })),
    );
    const actualHours = round2(actualByCategory.reduce((sum, row) => sum + row.hours, 0));
    const actualLaborCost = round2(actualByCategory.reduce((sum, row) => sum + row.cost, 0));
    const purchasesActual = purchasesByProject.get(project.id) ?? 0;
    const sold = Number(project.sold);
    const plannedHours = Number(project.plannedHours);
    const marginResult = projectMargin(sold, actualLaborCost, purchasesActual);
    const grossMarginPct = round2(marginResult.grossMarginPct);

    // Progression — même correction que getProjectDetail (computeHoursValueBase) :
    // chaque catégorie à son propre taux de ligne, jamais le taux de back-up
    // appliqué à toutes les heures. Repli sur l'ancien calcul global
    // seulement si le projet n'a pas de budgétaire (aucune ligne pour
    // connaître un taux propre).
    const backupRate = project.backupHourlyRate !== null ? Number(project.backupHourlyRate) : 0;
    let plannedBase: number;
    let actualBase: number;
    if (project.budgetId) {
      const actualByCategoryMap = new Map(actualByCategory.map((row) => [row.category, row]));
      const sections = (laborSectionsByBudget.get(project.budgetId) ?? []).map((section) =>
        sectionSummary({
          category: section.category,
          kind: "labor",
          rows: section.rows.map((row) => ({
            id: row.id,
            hours: Number(row.hours),
            hourlyRate: Number(row.hourlyRate),
            autoFromRowId: row.autoFromRowId,
            autoPct: row.autoPct !== null ? Number(row.autoPct) : null,
          })),
        }),
      );
      const backupPct = backupPctByBudget.get(project.budgetId) ?? 0;
      const { plannedHoursValue, actualHoursValue, actualBackupCost } = computeHoursValueBase(sections, actualByCategoryMap, backupPct, backupRate);
      plannedBase = round2(plannedHoursValue + Number(project.backupHoursCost) + Number(project.plannedPurchases));
      actualBase = round2(actualHoursValue + actualBackupCost + purchasesActual);
    } else {
      plannedBase = plannedHours * backupRate + Number(project.plannedPurchases);
      actualBase = actualHours * backupRate + purchasesActual;
    }

    return {
      id: project.id,
      projectNumber: project.projectNumber,
      name: project.name,
      status: project.status,
      contactName: project.contact.name,
      company: project.contact.company,
      deadline: project.deadline?.toISOString() ?? null,
      hoursUsedPct: plannedHours > 0 ? round2((actualHours / plannedHours) * 100) : 0,
      actualHours,
      warrantyExpected: project.warrantyExpected,
      warrantyEndsAt: project.warrantyEndsAt?.toISOString() ?? null,
      lifecycleTab: projectLifecycleTab(project),
      ...(showFinancials && {
        sold,
        cost: round2(actualLaborCost + purchasesActual),
        grossMargin: marginResult.grossMargin,
        progressionPct: plannedBase > 0 ? round2((actualBase / plannedBase) * 100) : 0,
        grossMarginPct,
        financialStatus: financialStatus(grossMarginPct, thresholds),
      }),
    };
  });
}

/** Détail par tâche à l'intérieur d'une catégorie — voir computeProjectFinancials pour la jointure (PunchableTask.budgetModelRowId === BudgetRow.modelRowId). */
export interface ProjectComparatifTaskRow {
  taskId: string;
  taskLabel: string;
  /** Absent pour un projet sans budgétaire d'origine — rien à planifier par tâche dans ce cas, voir ProjectComparatifRow. */
  plannedHours?: number;
  actualHours: number;
  hoursDelta?: number;
  plannedCost?: number;
  actualCost?: number;
  costDelta?: number;
}

export interface ProjectComparatifRow {
  category: string;
  categoryLabel: string;
  /**
   * Absent pour un projet sans budgétaire d'origine (16 décembre 2026,
   * demande explicite de Marie — exemple 2267) : contrairement à un projet
   * converti depuis un budgétaire, un projet créé directement n'a jamais de
   * plan PAR CATÉGORIE — seulement un total unique
   * (ProjectPlanningEditor.tsx, "Heures planifiées (total)"), qu'aucune
   * ligne budgétaire ne permet de répartir. Plutôt que d'afficher un faux
   * "0 planifié" qui ferait ressortir chaque catégorie comme "dépassée" en
   * rouge, ces champs restent absents — le frontend masque alors les
   * colonnes Planifié/Écart (même repli que plannedCost déjà en place) et
   * n'affiche que le réel, regroupé par catégorie à partir de
   * TimeEntry.category/taskId (déjà aussi détaillés que pour un projet
   * budgétaire, voir computeProjectFinancials).
   */
  plannedHours?: number;
  actualHours: number;
  hoursDelta?: number;
  plannedCost?: number;
  actualCost?: number;
  costDelta?: number;
  /** Absent pour un projet sans budgétaire d'origine ET sans aucun punch encore rattaché à une tâche précise. */
  tasks?: ProjectComparatifTaskRow[];
}

export interface ProjectDetailDto {
  id: string;
  projectNumber: string;
  name: string;
  status: string;
  contactId: string;
  contactName: string;
  company: string | null;
  contactRole: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  budgetId: string | null;
  budgetDisplayId: string | null;
  clientRequestId: string | null;
  createdAt: string;
  sold?: number;
  plannedHours: number;
  actualHours: number;
  hoursUsedPct: number;
  plannedPurchases?: number;
  actualPurchases?: number;
  installationPlannedHours: number;
  installationPlannedCost?: number;
  backupHours: number;
  backupHoursCost?: number;
  projectBackupAmount?: number;
  grossMargin?: number;
  grossMarginPct?: number;
  targetMarginPct?: number | null;
  /** Taux gelé du budgétaire d'origine — exposé pour le calcul en direct de l'avenant côté client (calculateAmendment, jamais réimplémenté). */
  backupHourlyRate?: number | null;
  financialStatus?: FinancialStatus;
  progressionPct?: number;
  comparatif: ProjectComparatifRow[];
  productionCompleted: boolean;
  fulfillmentMode: string | null;
  fulfillmentStatus: string | null;
  fulfillmentAddress: string | null;
  fulfillmentConfirmationNote: string | null;
  billingReady: boolean;
  warrantyExpected: boolean;
  warrantyEndsAt: string | null;
  lifecycleTab: ProjectLifecycleTab;
  deadline: string | null;
  /** Priorité manuelle du Gantt de production (31 août 2026) — voir gantt-schedule.ts, runGanttSchedule. */
  priority: number;
  /** "Tout le projet, maintenant et pour l'avenir" — voir gantt/service.ts, gatherEligibleTasks. */
  ganttAutoEnter: boolean;
  archivedAt: string | null;
  closedAt: string | null;
  deletedAt: string | null;
  /**
   * Dossier Google Drive (8 décembre 2026) — toujours présents, jamais
   * financiers (donc jamais dans le bloc showFinancials ci-dessous). Voir
   * lib/googleDrive/service.ts pour le déclenchement et ProjectDocuments.tsx
   * pour l'affichage (lien/statut/bouton Réessayer).
   */
  driveFolderStatus: string;
  driveFolderUrl: string | null;
  driveFolderError: string | null;
}

/**
 * Vue enrichie de la Phase 2A (17 août 2026) : bandeau de statut financier,
 * grille complète, Progression du projet, Comparatif planifié vs réel.
 * actualHours/actualPurchases ne sont jamais lus depuis les colonnes
 * Project.actualHours/actualPurchases (restées à 0 depuis la Phase 1,
 * TimeEntry/ProjectPurchaseEntry n'y étaient pas branchés) — toujours
 * recalculés ici à la lecture, même esprit que projectPurchasesActual
 * (purchases/service.ts) : jamais un total dupliqué/périmé.
 *
 * showFinancials (canSeeFinancialValues, roles.ts) : Employé et Magasinier
 * ne voient jamais de $ ni de marge — principe transversal confirmé le 7
 * août 2026, vérifié ici comme dans chaque autre vue. Progression % est
 * gelée sous ce même interrupteur : son calcul convertit des heures en $
 * (voir plus bas), donc la valeur elle-même reste financière même affichée
 * en pourcentage.
 */
interface ProjectFinancials {
  actualHours: number;
  actualLaborCost: number;
  purchasesActual: number;
  grossMargin: number;
  grossMarginPct: number;
  status: FinancialStatus;
  comparatif: ProjectComparatifRow[];
  /** Voir computeHoursValueBase — 0/0/0 si le projet n'a pas de budgétaire d'origine (aucun taux par catégorie disponible, voir getProjectDetail pour le repli). */
  plannedHoursValue: number;
  actualHoursValue: number;
  actualBackupCost: number;
}

/**
 * « Valeur des heures » (planifiées et réelles) pour la Progression du
 * projet — CHAQUE catégorie valorisée à SON PROPRE taux de ligne
 * budgétaire, jamais un taux unique appliqué à tout (bug confirmé le 28
 * août 2026 par l'utilisatrice, avec exemple chiffré : conception à 117$,
 * plasma à 116$, peinture à 107$, assemblage à 112$ — jamais le taux de
 * back-up appliqué uniformément, qui ne revient qu'aux heures de back-up
 * elles-mêmes). Distinct du coût réel de main-d'oeuvre (actualLaborCost,
 * ci-dessus, au taux de COÛT de l'employé qui a punché — sert la marge
 * réelle, un calcul volontairement différent que l'utilisatrice a confirmé
 * correct et à ne pas toucher).
 *
 * Taux "réel" par catégorie = le même taux moyen que le planifié de cette
 * catégorie (section.baseCost / section.hours) — jamais le coût employé.
 * Back-up réel = heures réelles des catégories éligibles (voir
 * BACKUP_ELIGIBLE_ALIAS, categories.ts — section.category est le slug Prisma
 * réel, ex. "panelProgramming"/"assemblyTest", PAS les noms alias utilisés
 * par ELIGIBLE_BACKUP_CATEGORIES dans backup.ts, ex. "programmation"/
 * "assemblage" — comparer contre ce dernier ne matcherait jamais ces deux
 * catégories) × le VRAI pourcentage de CE budgétaire (budget.backupHoursPct,
 * jamais un 10% deviné) × le taux de back-up gelé du projet.
 */
export function computeHoursValueBase(
  laborSectionSummaries: { category: string; hours: number; baseCost: number }[],
  actualByCategoryMap: Map<string, { hours: number }>,
  backupPct: number,
  backupHourlyRate: number,
): { plannedHoursValue: number; actualHoursValue: number; actualBackupCost: number } {
  let plannedHoursValue = 0;
  let actualHoursValue = 0;
  let actualEligibleHours = 0;
  for (const section of laborSectionSummaries) {
    plannedHoursValue += section.baseCost;
    const actualHoursInCategory = actualByCategoryMap.get(section.category)?.hours ?? 0;
    const rate = section.hours > 0 ? section.baseCost / section.hours : 0;
    actualHoursValue += round2(actualHoursInCategory * rate);
    if (section.category in BACKUP_ELIGIBLE_ALIAS) {
      actualEligibleHours += actualHoursInCategory;
    }
  }
  const actualBackupHours = round2((actualEligibleHours * backupPct) / 100);
  const actualBackupCost = round2(actualBackupHours * backupHourlyRate);
  return { plannedHoursValue: round2(plannedHoursValue), actualHoursValue: round2(actualHoursValue), actualBackupCost };
}

/**
 * Calcul financier partagé entre getProjectDetail et getPostMortem (Projet
 * 2E, 17 août 2026) — les deux affichent exactement les mêmes chiffres
 * (comparatif, marge réelle), jamais recalculés différemment d'un écran à
 * l'autre. Comparatif regroupé par CATÉGORIE, avec un détail par TÂCHE en
 * plus depuis le 24 août 2026 (demandé par l'utilisatrice pour le
 * post-mortem — ProjectDetail.tsx continue d'afficher seulement le niveau
 * catégorie, confirmé "parfait" tel quel). Jointure : TimeEntry.taskId est
 * bel et bien peuplé à chaque punch depuis la Phase Punch (sélecteur
 * cascade catégorie→tâche, routes.ts l'exige) — PunchableTask.budgetModelRowId
 * et BudgetRow.modelRowId pointent vers la même BudgetModelRow, ce qui
 * relie une tâche punchée à sa ligne planifiée dans CE budgétaire précis.
 * Vide si le projet n'a pas de budgétaire d'origine (création directe).
 */
async function computeProjectFinancials(
  projectId: string,
  sold: number,
  budgetId: string | null,
  showFinancials: boolean,
  backupHourlyRate: number = 0,
): Promise<ProjectFinancials> {
  const [timeEntries, purchasesActual, settings] = await Promise.all([
    prisma.timeEntry.findMany({
      where: { projectId, status: "approved", deletedAt: null },
      select: { category: true, status: true, roundedMinutes: true, costRate: true, taskId: true },
    }),
    projectPurchasesActual(projectId),
    prisma.settings.findFirst(),
  ]);
  if (!settings) throw new HttpError(500, "Paramètres non initialisés — lancer le seed.");

  const actualByCategory = actualHoursByCategory(
    timeEntries.map((entry) => ({
      category: entry.category,
      status: entry.status,
      roundedMinutes: entry.roundedMinutes,
      costRate: Number(entry.costRate),
    })),
  );
  const actualHours = round2(actualByCategory.reduce((sum, row) => sum + row.hours, 0));
  const actualLaborCost = round2(actualByCategory.reduce((sum, row) => sum + row.cost, 0));

  // Même fonction pure, regroupée par taskId plutôt que par category — elle
  // ne valide rien contre un ensemble de clés connues, donc ce détournement
  // est sûr (voir project-actuals.ts).
  const actualByTask = actualHoursByCategory(
    timeEntries
      .filter((entry): entry is typeof entry & { taskId: string } => entry.taskId !== null)
      .map((entry) => ({
        category: entry.taskId,
        status: entry.status,
        roundedMinutes: entry.roundedMinutes,
        costRate: Number(entry.costRate),
      })),
  );
  const actualByTaskMap = new Map(actualByTask.map((row) => [row.category, row]));

  const marginResult = projectMargin(sold, actualLaborCost, purchasesActual);
  const grossMargin = marginResult.grossMargin;
  const grossMarginPct = round2(marginResult.grossMarginPct);
  const status = financialStatus(grossMarginPct, {
    conformeThreshold: Number(settings.marginConformeThreshold),
    atRiskThreshold: Number(settings.marginAtRiskThreshold),
  });

  let comparatif: ProjectComparatifRow[];
  let plannedHoursValue = 0;
  let actualHoursValue = 0;
  let actualBackupCost = 0;
  if (budgetId) {
    const budgetDetail = await getBudgetDetail(budgetId);
    const actualByCategoryMap = new Map(actualByCategory.map((row) => [row.category, row]));
    const punchableTasks = await prisma.punchableTask.findMany({
      where: { budgetModelRowId: { not: null } },
      select: { id: true, label: true, budgetModelRowId: true },
    });
    const taskByModelRowId = new Map(punchableTasks.map((task) => [task.budgetModelRowId as string, task]));
    const laborSections = budgetDetail.sections.filter((section) => section.kind === "labor");
    ({ plannedHoursValue, actualHoursValue, actualBackupCost } = computeHoursValueBase(
      laborSections,
      actualByCategoryMap,
      budgetDetail.backupHoursPct,
      backupHourlyRate,
    ));

    comparatif = laborSections.map((section) => {
      const actual = actualByCategoryMap.get(section.category);
      const rowActualHours = actual?.hours ?? 0;
      const rowActualCost = round2(actual?.cost ?? 0);
      const tasks: ProjectComparatifTaskRow[] = section.rows.map((row) => {
        const task = row.modelRowId ? taskByModelRowId.get(row.modelRowId) : undefined;
        const taskActual = task ? actualByTaskMap.get(task.id) : undefined;
        const taskActualHours = taskActual?.hours ?? 0;
        const taskActualCost = round2(taskActual?.cost ?? 0);
        const taskPlannedCost = round2(row.hours * row.hourlyRate);
        return {
          taskId: task?.id ?? row.id,
          taskLabel: task?.label ?? row.label,
          plannedHours: row.hours,
          actualHours: taskActualHours,
          hoursDelta: round2(taskActualHours - row.hours),
          ...(showFinancials && {
            plannedCost: taskPlannedCost,
            actualCost: taskActualCost,
            costDelta: round2(taskActualCost - taskPlannedCost),
          }),
        };
      });
      return {
        category: section.category,
        categoryLabel: BUDGET_CATEGORY_LABELS[section.category as BudgetCategorySlug] ?? section.category,
        plannedHours: section.hours,
        actualHours: rowActualHours,
        hoursDelta: round2(rowActualHours - section.hours),
        ...(showFinancials && {
          plannedCost: section.baseCost,
          actualCost: rowActualCost,
          costDelta: round2(rowActualCost - section.baseCost),
        }),
        tasks,
      };
    });
  } else {
    // Projet sans budgétaire d'origine (16 décembre 2026, demande explicite
    // de Marie — exemple 2267) : aucune ligne budgétaire à parcourir, mais
    // TimeEntry.category/taskId portent déjà exactement le même détail que
    // pour un projet budgétaire (même catalogue de 13 catégories, même
    // PunchableTask — voir categories.ts/listPunchableTasks, jamais
    // spécifiques à UN budgétaire précis). Comparatif construit directement
    // à partir du réel, jamais de colonne Planifié/Écart (voir
    // ProjectComparatifRow) — rien n'a été planifié par catégorie dans ce
    // cas, contrairement à project.plannedHours (un seul total, voir
    // ProjectPlanningEditor.tsx).
    const taskIds = [...new Set(timeEntries.map((entry) => entry.taskId).filter((id): id is string => id !== null))];
    const tasksCatalog = taskIds.length
      ? await prisma.punchableTask.findMany({ where: { id: { in: taskIds } }, select: { id: true, label: true } })
      : [];
    const taskLabelById = new Map(tasksCatalog.map((task) => [task.id, task.label]));
    const taskIdsByCategory = new Map<string, Set<string>>();
    for (const entry of timeEntries) {
      if (!entry.taskId) continue;
      const set = taskIdsByCategory.get(entry.category) ?? new Set<string>();
      set.add(entry.taskId);
      taskIdsByCategory.set(entry.category, set);
    }
    // Même ordre d'affichage qu'un budgétaire (BUDGET_CATEGORY_SLUGS, suivi
    // par les sections du modèle de budgétaire) plutôt que l'ordre
    // arbitraire d'arrivée des punchs.
    const categoryOrder = new Map<string, number>(BUDGET_CATEGORY_SLUGS.map((slug, index) => [slug, index]));
    comparatif = actualByCategory
      .map((row) => {
        const taskIdsForCategory = taskIdsByCategory.get(row.category);
        const tasks: ProjectComparatifTaskRow[] | undefined = taskIdsForCategory?.size
          ? [...taskIdsForCategory]
              .map((taskId) => {
                const taskActual = actualByTaskMap.get(taskId);
                return {
                  taskId,
                  taskLabel: taskLabelById.get(taskId) ?? taskId,
                  actualHours: taskActual?.hours ?? 0,
                  ...(showFinancials && { actualCost: round2(taskActual?.cost ?? 0) }),
                };
              })
              .sort((a, b) => a.taskLabel.localeCompare(b.taskLabel))
          : undefined;
        return {
          category: row.category,
          categoryLabel: BUDGET_CATEGORY_LABELS[row.category as BudgetCategorySlug] ?? row.category,
          actualHours: row.hours,
          ...(showFinancials && { actualCost: row.cost }),
          tasks,
        };
      })
      .sort((a, b) => (categoryOrder.get(a.category) ?? 999) - (categoryOrder.get(b.category) ?? 999));
  }

  return {
    actualHours,
    actualLaborCost,
    purchasesActual,
    grossMargin,
    grossMarginPct,
    status,
    comparatif,
    plannedHoursValue,
    actualHoursValue,
    actualBackupCost,
  };
}

export async function getProjectDetail(id: string, viewerPersona: Persona): Promise<ProjectDetailDto> {
  const project = await prisma.project.findUnique({
    where: { id },
    include: { contact: { select: { name: true, company: true, role: true, phone: true, email: true } }, budget: { select: { displayId: true } } },
  });
  if (!project) throw new HttpError(404, "Projet introuvable.");

  const showFinancials = canSeeFinancialValues(viewerPersona);
  const sold = Number(project.sold);
  const plannedHours = Number(project.plannedHours);
  const backupRate = project.backupHourlyRate !== null ? Number(project.backupHourlyRate) : 0;
  const {
    actualHours,
    purchasesActual,
    grossMargin,
    grossMarginPct,
    status,
    comparatif,
    plannedHoursValue,
    actualHoursValue,
    actualBackupCost,
  } = await computeProjectFinancials(project.id, sold, project.budgetId, showFinancials, backupRate);

  // Progression du projet — CORRIGÉ le 28 août 2026 (bug rapporté par
  // l'utilisatrice, avec exemple chiffré à l'appui) : chaque catégorie de
  // main-d'oeuvre valorisée à SON PROPRE taux de ligne budgétaire (voir
  // computeHoursValueBase) + le back-up séparément à son propre taux —
  // JAMAIS project.backupHourlyRate appliqué à la totalité des heures
  // planifiées/réelles comme avant (ça revenait à valoriser conception et
  // installation au taux de back-up, qui ne leur revient jamais — voir
  // ELIGIBLE_BACKUP_CATEGORIES, backup.ts). Le coût réel de main-d'oeuvre
  // (actualLaborCost, ci-dessus, au taux de COÛT de l'employé) sert
  // uniquement la marge réelle — un calcul volontairement distinct,
  // confirmé correct et inchangé par l'utilisatrice.
  //
  // Repli sur l'ancien calcul UNIQUEMENT si le projet n'a pas de budgétaire
  // d'origine (création directe) : dans ce cas, aucune ligne/catégorie n'existe
  // pour connaître un taux propre — impossible de faire mieux qu'une
  // valorisation globale au taux de back-up, seul taux disponible.
  const plannedPurchases = Number(project.plannedPurchases);
  const plannedBase = project.budgetId
    ? round2(plannedHoursValue + Number(project.backupHoursCost) + plannedPurchases)
    : plannedHours * backupRate + plannedPurchases;
  const actualBase = project.budgetId
    ? round2(actualHoursValue + actualBackupCost + purchasesActual)
    : actualHours * backupRate + purchasesActual;
  const progressionPct = plannedBase > 0 ? round2((actualBase / plannedBase) * 100) : 0;

  return {
    id: project.id,
    projectNumber: project.projectNumber,
    name: project.name,
    status: project.status,
    contactId: project.contactId,
    contactName: project.contact.name,
    company: project.contact.company,
    contactRole: project.contact.role,
    contactPhone: project.contact.phone,
    contactEmail: project.contact.email,
    budgetId: project.budgetId,
    budgetDisplayId: project.budget?.displayId ?? null,
    clientRequestId: project.clientRequestId,
    createdAt: project.createdAt.toISOString(),
    plannedHours,
    actualHours,
    hoursUsedPct: plannedHours > 0 ? round2((actualHours / plannedHours) * 100) : 0,
    installationPlannedHours: Number(project.installationPlannedHours),
    backupHours: Number(project.backupHours),
    comparatif,
    productionCompleted: project.productionCompleted,
    fulfillmentMode: project.fulfillmentMode,
    fulfillmentStatus: project.fulfillmentStatus,
    fulfillmentAddress: project.fulfillmentAddress,
    fulfillmentConfirmationNote: project.fulfillmentConfirmationNote,
    billingReady: project.billingReady,
    warrantyExpected: project.warrantyExpected,
    warrantyEndsAt: project.warrantyEndsAt?.toISOString() ?? null,
    lifecycleTab: projectLifecycleTab(project),
    deadline: project.deadline?.toISOString() ?? null,
    priority: project.priority,
    ganttAutoEnter: project.ganttAutoEnter,
    archivedAt: project.archivedAt?.toISOString() ?? null,
    closedAt: project.closedAt?.toISOString() ?? null,
    deletedAt: project.deletedAt?.toISOString() ?? null,
    driveFolderStatus: project.driveFolderStatus,
    driveFolderUrl: project.driveFolderUrl,
    driveFolderError: project.driveFolderError,
    ...(showFinancials && {
      sold,
      plannedPurchases,
      actualPurchases: purchasesActual,
      installationPlannedCost: Number(project.installationPlannedCost),
      backupHoursCost: Number(project.backupHoursCost),
      projectBackupAmount: Number(project.projectBackupAmount),
      grossMargin,
      grossMarginPct,
      targetMarginPct: project.targetMarginPct !== null ? Number(project.targetMarginPct) : null,
      backupHourlyRate: project.backupHourlyRate !== null ? Number(project.backupHourlyRate) : null,
      financialStatus: status,
      progressionPct,
    }),
  };
}

function round2(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

// ---------------------------------------------------------------------------
// Production et sortie — fulfillment.ts (Projet 2C, 17 août 2026). Réutilise
// les fonctions pures telles quelles (jamais réimplémentées, voir CLAUDE.md)
// — cette couche ne fait que lire/écrire Prisma autour d'elles.
// ---------------------------------------------------------------------------

/** fulfillment.ts lance des Error ordinaires (aucune notion HTTP dans business-rules) — reconverties ici en HttpError pour ne pas retomber sur "internal_error" générique côté client. */
function runFulfillmentStep<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    throw new HttpError(400, err instanceof Error ? err.message : "Erreur de validation.");
  }
}

export async function markProductionComplete(projectId: string): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");
  if (project.productionCompleted) throw new HttpError(400, "La production est déjà marquée complétée.");
  await prisma.project.update({ where: { id: projectId }, data: { productionCompleted: true } });
}

export interface ChooseFulfillmentInput {
  mode: FulfillmentMode;
  driverId?: string | null;
  address?: string;
  scheduled?: string | null;
}

export async function chooseProjectFulfillmentMode(projectId: string, input: ChooseFulfillmentInput): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");
  if (project.fulfillmentMode) throw new HttpError(400, "Le mode de sortie est déjà choisi pour ce projet.");

  const updated = runFulfillmentStep(() =>
    chooseFulfillmentPure(
      {
        productionCompleted: project.productionCompleted,
        fulfillmentMode: (project.fulfillmentMode ?? undefined) as FulfillmentMode | undefined,
        status: project.status,
      },
      input.mode,
      { driverId: input.driverId ?? null, address: input.address ?? "", scheduled: input.scheduled ?? null },
    ),
  );

  await prisma.$transaction(async (tx) => {
    await tx.project.update({
      where: { id: projectId },
      data: {
        fulfillmentMode: updated.fulfillmentMode,
        fulfillmentScheduled: updated.fulfillmentScheduled ? new Date(updated.fulfillmentScheduled) : null,
        fulfillmentDriverId: updated.fulfillmentDriver,
        fulfillmentAddress: updated.fulfillmentAddress,
        fulfillmentStatus: updated.fulfillmentStatus,
      },
    });

    // Mode "Bon de livraison" — crée la livraison assignée au magasinier
    // (fulfillment.ts : "jamais pour warehouse, qui se confirme via le Bon
    // de livraison lui-même" — pas de confirmProjectFulfillment pour ce mode).
    if (input.mode === FULFILLMENT_MODES.WAREHOUSE) {
      const settings = await tx.settings.findFirst();
      if (!settings) throw new HttpError(500, "Paramètres non initialisés — lancer le seed.");
      await createFulfillmentDelivery(tx, settings, {
        type: "project",
        projectId,
        contactId: project.contactId,
        address: input.address,
        scheduled: input.scheduled,
        driverId: input.driverId,
      });
    }
  });
}

/** Confirmer un mode tiers/ramassage — jamais pour warehouse (voir chooseProjectFulfillmentMode). */
export async function confirmProjectFulfillment(projectId: string, note?: string): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");

  const updated = runFulfillmentStep(() =>
    confirmFulfillmentPure(
      {
        fulfillmentMode: (project.fulfillmentMode ?? undefined) as FulfillmentMode | undefined,
        billingReady: project.billingReady,
        fulfillmentStatus: project.fulfillmentStatus ?? undefined,
        status: project.status,
      },
      note ?? "",
    ),
  );

  await prisma.project.update({
    where: { id: projectId },
    data: {
      billingReady: updated.billingReady,
      fulfillmentStatus: updated.fulfillmentStatus,
      fulfillmentConfirmationNote: updated.fulfillmentConfirmationNote,
      status: updated.status,
    },
  });
}

// ---------------------------------------------------------------------------
// Cycle de facturation — billing.ts (Projet 2C, 17 août 2026). Le plan est
// créé une seule fois à la conversion (voir convertBudgetToProject ci-dessus)
// avec DEFAULT_BILLING_SPLIT — modifier la répartition après coup
// (billingSplitOverride, canModifyBillingCycle) reste hors de cette phase.
//
// Depuis le 13 novembre 2026 : le numéro de facture est généré par l'appli
// (confirmInvoiceRequest ci-dessous), Sage n'est plus la source réelle —
// voir CLAUDE.md pour le contexte complet de cette refonte.
// ---------------------------------------------------------------------------

export interface InvoiceAmendmentLineDto {
  id: string;
  displayId: string;
  description: string | null;
  amount: number;
}

export interface InvoicePlanEntryDto {
  id: string;
  label: string;
  pct: number;
  amount: number;
  status: "pending" | "sent" | "paid" | "on_hold" | "overdue";
  invoiceNumber: string | null;
  dueDate: string | null;
  tpsAmount: number | null;
  tvqAmount: number | null;
  totalWithTax: number | null;
  note: string | null;
  forecastDate: string | null;
  paidAmount: number;
  paidAt: string | null;
  isExtra: boolean;
  requestedById: string | null;
  requestedAt: string | null;
  processedById: string | null;
  processedAt: string | null;
  // Avenants dont la pleine valeur a été ajoutée à CETTE entrée (16 novembre
  // 2026, selectAmendmentTargetInvoiceEntry) — vide la plupart du temps.
  // baseAmount = amount moins la somme de ces lignes, pour l'affichage
  // (jamais recalculé indépendamment : amount reste la seule source de
  // vérité facturée/taxée).
  amendmentLines: InvoiceAmendmentLineDto[];
  baseAmount: number;
  // Lignes saisies ou dérivées automatiquement puis confirmées au moment de
  // "Demander la facturation" (17 novembre 2026) — voir InvoicePlanEntryLine,
  // schema.prisma. Vide (undefined) pour un jalon pas encore confirmé ou
  // confirmé avant ce chantier.
  lines?: InvoicePlanEntryLineDto[];
}

export interface InvoicePlanEntryLineDto {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

// Exporté — réutilisé tel quel par rollings/service.ts (même format, même
// calcul de statut) pour éviter un deuxième mapping divergent.
export function toInvoicePlanEntryDto(row: {
  id: string;
  label: string;
  pct: unknown;
  amount: unknown;
  status: string;
  invoiceNumber: string | null;
  dueDate: Date | null;
  tpsAmount: unknown;
  tvqAmount: unknown;
  totalWithTax: unknown;
  note: string | null;
  forecastDate: Date | null;
  paidAmount: unknown;
  paidAt: Date | null;
  isExtra: boolean;
  requestedById: string | null;
  requestedAt: Date | null;
  processedById: string | null;
  processedAt: Date | null;
  // Facultatif — seul getInvoicePlan (vue Cycle de facturation du projet)
  // l'inclut aujourd'hui ; les autres appelants (confirm/cancel/paiement/
  // suspens/etc.) ne rendent jamais leur propre valeur de retour (la
  // réponse de leur mutation est ignorée côté client, qui invalide puis
  // relit toujours via getInvoicePlan/listInvoiceEntries) — jamais besoin
  // d'alourdir leur requête d'un include qui ne serait jamais affiché.
  targetedByAmendments?: { id: string; displayId: string; description: string | null; sale: unknown }[];
  // Facultatif pour la même raison que targetedByAmendments ci-dessus — seul
  // confirmInvoiceRequestInTx l'inclut (juste après avoir sauvegardé les
  // lignes), aucun autre appelant n'en a besoin.
  lines?: { description: string; qty: unknown; unitPrice: unknown; amount: unknown; sortOrder: number }[];
}): InvoicePlanEntryDto {
  const amendmentLines = (row.targetedByAmendments ?? []).map((a) => ({ id: a.id, displayId: a.displayId, description: a.description, amount: Number(a.sale) }));
  const amount = Number(row.amount);
  const lines = row.lines
    ?.slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((line) => ({ description: line.description, quantity: Number(line.qty), unitPrice: Number(line.unitPrice), amount: Number(line.amount) }));
  return {
    id: row.id,
    label: row.label,
    pct: Number(row.pct),
    amount,
    amendmentLines,
    baseAmount: round2(amount - amendmentLines.reduce((sum, line) => sum + line.amount, 0)),
    ...(lines && lines.length > 0 && { lines }),
    // invoiceStatus (billing.ts, PORTÉE, jamais modifiée) ne retourne jamais
    // "pending" — conçue pour une facture déjà envoyée. Un jalon jamais
    // demandé, ou qu'on vient d'Annuler (cancelInvoiceRequest, 13 novembre
    // 2026), retomberait sinon silencieusement sur "sent" (aucun statut
    // "on_hold"/due ne matche, le dernier `return "sent"` l'attrape toujours)
    // — court-circuité ici, jamais dans billing.ts. totalWithTax ?? amount :
    // une fois confirmée, le solde dû doit refléter le montant RÉEL après
    // taxes, jamais le montant avant taxes.
    status: row.requestedAt
      ? invoiceStatus({
          amount: Number(row.totalWithTax ?? row.amount),
          paid: Number(row.paidAmount),
          status: row.status,
          due: row.dueDate?.toISOString(),
        })
      : "pending",
    invoiceNumber: row.invoiceNumber,
    dueDate: row.dueDate?.toISOString() ?? null,
    tpsAmount: row.tpsAmount !== null ? Number(row.tpsAmount) : null,
    tvqAmount: row.tvqAmount !== null ? Number(row.tvqAmount) : null,
    totalWithTax: row.totalWithTax !== null ? Number(row.totalWithTax) : null,
    note: row.note,
    forecastDate: row.forecastDate?.toISOString() ?? null,
    paidAmount: Number(row.paidAmount),
    paidAt: row.paidAt?.toISOString() ?? null,
    isExtra: row.isExtra,
    requestedById: row.requestedById,
    requestedAt: row.requestedAt?.toISOString() ?? null,
    processedById: row.processedById,
    processedAt: row.processedAt?.toISOString() ?? null,
  };
}

/** Remise à zéro annuelle (13 novembre 2026) — voir settings/sequentialNumbers.ts. */
function resolveNextInvoiceNumber(settings: { nextInvoiceNumber: number; invoiceNumberYear: number }, year?: number) {
  return resolveSequentialNumber({ next: settings.nextInvoiceNumber, year: settings.invoiceNumberYear }, year);
}
function formatInvoiceDisplayId(year: number, number: number): string {
  return `FA-${year}-${String(number).padStart(4, "0")}`;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

export interface InvoiceRequestPreviewDto {
  nextInvoiceNumber: string;
  amountBeforeTax: number;
  tpsAmount: number;
  tvqAmount: number;
  totalWithTax: number;
  today: string;
  dueDate: string;
  // Lignes suggérées pour pré-remplir l'éditeur de RequestInvoiceModal (17
  // novembre 2026) — dérivées de la Confirmation de commande du budget
  // d'origine quand une existe (Projet ou Roulement), undefined sinon (ex.
  // dossier sans budgétaire, ou budgétaire jamais passé par Soumission —
  // Marie saisit alors ses propres lignes à partir d'un départ vide).
  // Toujours éditable par-dessus, jamais un choix figé entre automatique et
  // manuel ("les deux options partout", confirmé explicitement).
  suggestedLines?: InvoicePlanEntryLineDto[];
}

/**
 * Cœur du calcul d'aperçu (numéro/taxes/échéance), SANS rien attribuer ni
 * écrire (même patron que getNextExternalSaleDisplayId,
 * externalSales/service.ts:70) — partagé par previewInvoiceRequest
 * ci-dessous (Project/Rolling, jalon déjà existant) ET par
 * previewServiceCallInvoice/previewExternalSaleInvoice (serviceCalls/
 * externalSales, aucune InvoicePlanEntry encore créée à ce stade) : un seul
 * calcul, jamais 3 copies divergentes.
 */
export async function buildInvoiceRequestPreview(amountBeforeTax: number): Promise<InvoiceRequestPreviewDto> {
  const settings = await prisma.settings.findFirst();
  if (!settings) throw new HttpError(500, "Paramètres non initialisés — lancer le seed.");
  const { year, number } = resolveNextInvoiceNumber(settings);
  const tax = computeInvoiceTax(amountBeforeTax, Number(settings.tpsRatePct), Number(settings.tvqRatePct));
  const today = new Date();
  return {
    nextInvoiceNumber: formatInvoiceDisplayId(year, number),
    amountBeforeTax: tax.amountBeforeTax,
    tpsAmount: tax.tpsAmount,
    tvqAmount: tax.tvqAmount,
    totalWithTax: tax.totalWithTax,
    today: today.toISOString(),
    dueDate: addDays(today, 30).toISOString(),
  };
}

/**
 * Aperçu avant confirmation (RequestInvoiceModal, 13 novembre 2026) pour un
 * jalon déjà existant (Project/Rolling). Jamais pour un jalon déjà demandé —
 * à ce stade, Annuler puis re-demander est le seul chemin.
 *
 * Étendu le 17 novembre 2026 pour suggérer des lignes (suggestedLines) — le
 * budget d'origine (Projet OU Roulement, voir le bogue corrigé dans
 * invoicing/service.ts : un Roulement peut aussi avoir une Confirmation de
 * commande, jamais vérifié avant) est recherché pour sa Confirmation de
 * commande éventuelle ; si une existe, ses lignes × le % de CE jalon
 * précis deviennent la suggestion, exactement le même calcul que
 * l'ancienne ventilation dérivée en direct (invoicing/service.ts) —
 * jamais une 2e formule divergente.
 */
export async function previewInvoiceRequest(entryId: string): Promise<InvoiceRequestPreviewDto> {
  const entry = await prisma.invoicePlanEntry.findUnique({
    where: { id: entryId },
    include: { project: { select: { budgetId: true } }, rolling: { select: { budgetId: true } } },
  });
  if (!entry) throw new HttpError(404, "Jalon de facturation introuvable.");
  if (entry.requestedAt) throw new HttpError(400, "La facturation de ce jalon a déjà été demandée.");
  const preview = await buildInvoiceRequestPreview(Number(entry.amount));

  const budgetId = entry.project?.budgetId ?? entry.rolling?.budgetId ?? null;
  if (budgetId) {
    const confirmations = await getConfirmationBreakdownsByBudgetIds([budgetId]);
    const confirmation = confirmations[budgetId];
    if (confirmation) {
      const pct = Number(entry.pct);
      preview.suggestedLines = confirmation.lines.map((line) => ({
        description: line.label,
        quantity: Number(line.qty),
        unitPrice: Number(line.unitPrice),
        amount: round2(Number(line.qty) * Number(line.unitPrice) * (pct / 100)),
      }));
    }
  }
  return preview;
}

export interface ConfirmInvoiceRequestInput {
  note?: string;
  // Lignes saisies dans RequestInvoiceModal (17 novembre 2026) — qty/unitPrice
  // seulement, amount toujours RECALCULÉ ici (jamais une valeur envoyée par
  // le client prise telle quelle). Optionnel : une facture peut toujours
  // être confirmée sans lignes (comportement d'avant ce chantier, repli
  // générique à l'affichage). Si fourni, la somme DOIT égaler entry.amount
  // (tolérance d'un cent) — validé avant toute écriture.
  lines?: { description: string; qty: number; unitPrice: number }[];
}

/**
 * Geste unifié "Demander la facturation" (13 novembre 2026, refonte —
 * REMPLACE l'ancien requestInvoice+recordInvoice en deux temps) : attribue
 * réellement le numéro, calcule les taxes, pose requestedAt/processedAt
 * ensemble — Direction/Propriétaire traitent eux-mêmes, plus d'étape
 * "à traiter" séparée pour Administration. Accepte un `tx` pour être composée
 * dans une transaction plus large (sendServiceCallToAdmin/
 * requestExternalSaleInvoice, qui créent l'entrée ET la confirment d'un coup).
 */
export async function confirmInvoiceRequestInTx(
  tx: Prisma.TransactionClient,
  entryId: string,
  actorId: string,
  input: ConfirmInvoiceRequestInput = {},
): Promise<InvoicePlanEntryDto> {
  const entry = await tx.invoicePlanEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new HttpError(404, "Jalon de facturation introuvable.");
  if (entry.requestedAt) throw new HttpError(400, "La facturation de ce jalon a déjà été demandée.");
  const settings = await tx.settings.findFirst();
  if (!settings) throw new HttpError(500, "Paramètres non initialisés — lancer le seed.");
  const { year, number } = resolveNextInvoiceNumber(settings);
  const invoiceNumber = formatInvoiceDisplayId(year, number);
  const tax = computeInvoiceTax(Number(entry.amount), Number(settings.tpsRatePct), Number(settings.tvqRatePct));
  const now = new Date();

  // Lignes (17 novembre 2026) — validées AVANT toute écriture : la somme
  // doit égaler le montant déjà figé du jalon (entry.amount), jamais
  // l'inverse (les lignes ne déterminent jamais le montant réellement
  // facturé/taxé). Tolérance d'un cent pour l'arrondi par ligne — même
  // limite acceptée que la ventilation Confirmation de commande.
  const computedLines = (input.lines ?? [])
    .filter((line) => line.description?.trim())
    .map((line, index) => ({
      description: line.description.trim(),
      qty: Number(line.qty),
      unitPrice: Number(line.unitPrice),
      amount: round2(Number(line.qty) * Number(line.unitPrice)),
      sortOrder: index,
    }));
  if (computedLines.length > 0) {
    const sum = round2(computedLines.reduce((total, line) => total + line.amount, 0));
    if (Math.abs(sum - Number(entry.amount)) > 0.01) {
      throw new HttpError(400, `Les lignes (${sum.toFixed(2)} $) ne correspondent pas au montant du jalon (${Number(entry.amount).toFixed(2)} $).`);
    }
  }

  await tx.settings.update({ where: { id: settings.id }, data: { nextInvoiceNumber: number + 1, invoiceNumberYear: year } });
  if (computedLines.length > 0) {
    await tx.invoicePlanEntryLine.createMany({ data: computedLines.map((line) => ({ ...line, invoicePlanEntryId: entryId })) });
  }
  const row = await tx.invoicePlanEntry.update({
    where: { id: entryId },
    data: {
      invoiceNumber,
      dueDate: addDays(now, 30),
      tpsAmount: tax.tpsAmount,
      tvqAmount: tax.tvqAmount,
      totalWithTax: tax.totalWithTax,
      note: input.note?.trim() || null,
      status: "sent",
      requestedById: actorId,
      requestedAt: now,
      processedById: actorId,
      processedAt: now,
    },
    include: { lines: { orderBy: { sortOrder: "asc" } } },
  });
  return toInvoicePlanEntryDto(row);
}

export function confirmInvoiceRequest(entryId: string, actorId: string, input: ConfirmInvoiceRequestInput = {}): Promise<InvoicePlanEntryDto> {
  return prisma.$transaction((tx) => confirmInvoiceRequestInTx(tx, entryId, actorId, input));
}

/**
 * "Annuler la demande" (13 novembre 2026, correction minimale confirmée par
 * l'utilisatrice) — remet le jalon à pending. Bloqué si un paiement a déjà
 * été reçu (même porte que correctInvoicePaidAmount ci-dessous : corriger le
 * montant payé à 0$ d'abord serait la seule façon de contourner, comportement
 * voulu). Le numéro n'est JAMAIS réutilisé (nextInvoiceNumber n'est jamais
 * décrémenté, comportement déjà naturel de resolveSequentialNumber) —
 * journalisé dans AuditLogEntry pour que l'écart dans la séquence soit
 * explicable plus tard.
 */
export async function cancelInvoiceRequest(entryId: string, actorId: string, actorPersona: Persona): Promise<InvoicePlanEntryDto> {
  const entry = await prisma.invoicePlanEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new HttpError(404, "Jalon de facturation introuvable.");
  if (!entry.invoiceNumber) throw new HttpError(400, "Cette facture n'a pas encore été confirmée.");
  if (Number(entry.paidAmount) > 0) throw new HttpError(409, "Impossible d'annuler : un paiement a déjà été enregistré pour cette facture.");
  return prisma.$transaction(async (tx) => {
    const row = await tx.invoicePlanEntry.update({
      where: { id: entryId },
      data: {
        invoiceNumber: null,
        dueDate: null,
        tpsAmount: null,
        tvqAmount: null,
        totalWithTax: null,
        note: null,
        status: "pending",
        requestedById: null,
        requestedAt: null,
        processedById: null,
        processedAt: null,
      },
    });
    await tx.auditLogEntry.create({
      data: {
        actorId,
        actorPersona,
        action: "invoice_request_cancelled",
        entityType: "InvoicePlanEntry",
        entityId: entryId,
        meta: { cancelledInvoiceNumber: entry.invoiceNumber },
      },
    });
    return toInvoicePlanEntryDto(row);
  });
}

/**
 * Date prévisionnelle fixée manuellement depuis le module Trésorerie (13
 * novembre 2026, demande explicite : "je choisis moi-même une date... pas me
 * promener de projet en projet") — même porte que confirmer/annuler
 * (canConfirmInvoiceRequest). Sans effet une fois la facture confirmée (le
 * vrai dueDate prend le relais, jamais de double-date confuse).
 */
export async function setInvoicePlanEntryForecastDate(entryId: string, forecastDate: string | null): Promise<InvoicePlanEntryDto> {
  const entry = await prisma.invoicePlanEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new HttpError(404, "Jalon de facturation introuvable.");
  if (entry.requestedAt) throw new HttpError(400, "Cette facture est déjà confirmée — la date réelle s'applique désormais.");
  const row = await prisma.invoicePlanEntry.update({
    where: { id: entryId },
    data: { forecastDate: forecastDate ? new Date(forecastDate) : null },
  });
  return toInvoicePlanEntryDto(row);
}

export async function getInvoicePlan(projectId: string): Promise<InvoicePlanEntryDto[]> {
  const rows = await prisma.invoicePlanEntry.findMany({
    where: { projectId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: { targetedByAmendments: { select: { id: true, displayId: true, description: true, sale: true } } },
  });
  return rows.map(toInvoicePlanEntryDto);
}

/**
 * Remplace entièrement le cycle de facturation d'un projet par une
 * répartition personnalisée (26 août 2026, confirmé avec l'utilisatrice :
 * jalons entièrement personnalisables — pas seulement les % des 4 jalons
 * par défaut, un vrai projet a besoin d'un cycle à seulement 2 jalons : 30 %
 * après conception / 70 % après installation). Réutilise computeBillingPlan
 * (billing.ts, jamais modifié) tel quel — jamais un deuxième calcul de
 * montants divergent. Bloqué dès qu'un seul jalon a déjà été
 * demandé/facturé/payé : à ce stade le suivi réel a commencé (Sage reste la
 * source réelle des factures), le remplacer casserait cet historique — même
 * porte que "Demander la facturation" (canRequestInvoice, Direction
 * seulement).
 */
export async function updateProjectBillingPlan(projectId: string, steps: BillingSplitStep[]): Promise<InvoicePlanEntryDto[]> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");

  const existing = await prisma.invoicePlanEntry.findMany({ where: { projectId } });
  const started = existing.some((entry) => entry.requestedAt || entry.invoiceNumber || Number(entry.paidAmount) > 0);
  if (started) {
    throw new HttpError(409, "Impossible de remplacer le cycle : au moins un jalon a déjà été demandé, facturé ou payé.");
  }

  const totalPct = steps.reduce((sum, step) => sum + Number(step.pct || 0), 0);
  if (Math.round(totalPct) !== 100) throw new HttpError(400, `Le cycle doit totaliser exactement 100 % (obtenu ${totalPct}%).`);

  const plan = computeBillingPlan(Number(project.sold), steps);

  await prisma.$transaction([
    prisma.invoicePlanEntry.deleteMany({ where: { projectId } }),
    prisma.invoicePlanEntry.createMany({
      data: plan.map((step, index) => ({ projectId, label: step.label, pct: step.pct, amount: step.amount, status: step.status, sortOrder: index })),
    }),
    prisma.project.update({
      where: { id: projectId },
      data: { billingSplitOverride: JSON.parse(JSON.stringify(steps)) },
    }),
  ]);

  return getInvoicePlan(projectId);
}

/**
 * Montant du NOUVEAU versement reçu — s'ajoute au paidAmount déjà accumulé
 * (pas un historique de paiements séparé, toujours un seul champ cumulatif —
 * seule la façon de le faire progresser change). Avant le 31 août 2026,
 * l'usager devait ressaisir le total cumulatif à chaque versement (recalculé
 * de tête à chaque fois) — corrigé sur rapport de l'utilisatrice : la case
 * n'accepte maintenant QUE le montant de ce versement, additionné ici.
 */
export async function recordInvoicePayment(entryId: string, amount: number): Promise<InvoicePlanEntryDto> {
  if (!(amount > 0)) throw new HttpError(400, "Le montant du paiement doit être positif.");
  const entry = await prisma.invoicePlanEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new HttpError(404, "Jalon de facturation introuvable.");
  if (!entry.invoiceNumber) throw new HttpError(400, "Cette facture n'est pas encore enregistrée.");
  const row = await prisma.invoicePlanEntry.update({
    where: { id: entryId },
    data: { paidAmount: Number(entry.paidAmount) + amount, paidAt: new Date() },
  });
  return toInvoicePlanEntryDto(row);
}

/**
 * Corrige directement le montant payé cumulatif — REMPLACE paidAmount au
 * lieu de l'additionner (contrairement à recordInvoicePayment ci-dessus).
 * Ajouté le 2 septembre 2026 suite à un rapport réel de l'utilisatrice :
 * un double clic sur "Enregistrer le paiement" (l'ancien tiroir du Centre
 * d'actions ne se fermait pas après succès, voir InvoiceActionDrawer,
 * retiré) a additionné le même versement deux fois — aucun moyen de
 * corriger une erreur de ce genre n'existait avant. Même porte que
 * recordInvoicePayment (canRecordPayment, roles.ts) — ne touche jamais
 * paidAt, une correction n'est pas un nouveau versement.
 */
export async function correctInvoicePaidAmount(entryId: string, paidAmount: number): Promise<InvoicePlanEntryDto> {
  if (paidAmount < 0) throw new HttpError(400, "Le montant payé ne peut pas être négatif.");
  const entry = await prisma.invoicePlanEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new HttpError(404, "Jalon de facturation introuvable.");
  if (!entry.invoiceNumber) throw new HttpError(400, "Cette facture n'est pas encore enregistrée.");
  const row = await prisma.invoicePlanEntry.update({ where: { id: entryId }, data: { paidAmount } });
  return toInvoicePlanEntryDto(row);
}

/** Suspendre le suivi d'une facture (litige, attente d'un changement — voir canHoldInvoice, roles.ts). */
export async function holdInvoiceEntry(entryId: string): Promise<InvoicePlanEntryDto> {
  const entry = await prisma.invoicePlanEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new HttpError(404, "Jalon de facturation introuvable.");
  if (!entry.invoiceNumber) throw new HttpError(400, "Cette facture n'est pas encore enregistrée.");
  const row = await prisma.invoicePlanEntry.update({ where: { id: entryId }, data: { status: "on_hold" } });
  return toInvoicePlanEntryDto(row);
}

/** Retire la suspension — restaure "sent", d'où invoiceStatus() (billing.ts) recalcule normalement payé/en retard/envoyée depuis les autres champs, rien à mémoriser en plus. */
export async function releaseInvoiceHold(entryId: string): Promise<InvoicePlanEntryDto> {
  const entry = await prisma.invoicePlanEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new HttpError(404, "Jalon de facturation introuvable.");
  if (entry.status !== "on_hold") throw new HttpError(400, "Cette facture n'est pas en suspens.");
  const row = await prisma.invoicePlanEntry.update({ where: { id: entryId }, data: { status: "sent" } });
  return toInvoicePlanEntryDto(row);
}

/**
 * Supprimer une facture dont le dossier d'origine a été supprimé (10
 * novembre 2026, demande explicite — rapporté : "si le projet ou le
 * roulement a été supprimé, la facturation reste existante, c'est ceci que
 * je veux supprimer"). Jamais pour un dossier actif — contrairement aux
 * autres actions ci-dessus (suspendre/corriger), c'est une vraie
 * suppression de ligne, sécuritaire seulement parce que le dossier parent
 * n'existe plus (rien à casser dans un cycle de facturation qui n'est plus
 * suivi). Étendu aux 4 types de dossier (projet/roulement/call/vente
 * externe) — même bogue potentiel pour les 4, pas seulement projet/roulement
 * mentionnés initialement. Bloqué si un paiement est déjà enregistré (même
 * principe que canRecordPayment/correctInvoicePaidAmount) : corriger le
 * montant payé à 0$ d'abord. Pour un jalon "extra" (avenant), nettoie aussi
 * Amendment.invoiceRequestId (référence simple, pas de contrainte FK —
 * jamais laissée pendante par souci de propreté).
 */
export async function deleteInvoicePlanEntry(entryId: string): Promise<void> {
  const entry = await prisma.invoicePlanEntry.findUnique({
    where: { id: entryId },
    include: {
      project: { select: { deletedAt: true } },
      rolling: { select: { deletedAt: true } },
      serviceCall: { select: { deletedAt: true } },
      externalSale: { select: { deletedAt: true } },
    },
  });
  if (!entry) throw new HttpError(404, "Jalon de facturation introuvable.");
  const sourceDeleted = Boolean(entry.project?.deletedAt || entry.rolling?.deletedAt || entry.serviceCall?.deletedAt || entry.externalSale?.deletedAt);
  if (!sourceDeleted) throw new HttpError(400, "Impossible de supprimer une facture d'un dossier actif.");
  if (Number(entry.paidAmount) > 0) {
    throw new HttpError(400, "Un paiement est déjà enregistré sur cette facture — corriger le montant payé à 0 $ avant de supprimer.");
  }
  await prisma.$transaction([
    ...(entry.isExtra ? [prisma.amendment.updateMany({ where: { invoiceRequestId: entryId }, data: { invoiceRequestId: null } })] : []),
    prisma.invoicePlanEntry.delete({ where: { id: entryId } }),
  ]);
}

// ---------------------------------------------------------------------------
// Garantie — warranty.ts (Projet 2D, 17 août 2026). warrantyExpected est une
// simple case informative (pas d'historique — n'active rien seule).
// warrantyEndsAt est le vrai interrupteur, modifiable n'importe quand
// (Direction seulement, canManageWarranty) — chaque changement crée une
// ligne d'historique. Régler une nouvelle fin dans le passé désactive la
// garantie immédiatement (isUnderWarranty compare à "maintenant") — pas de
// bouton "annuler" séparé, le même mécanisme suffit.
// ---------------------------------------------------------------------------

export async function setWarrantyExpected(projectId: string, expected: boolean): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");
  await prisma.project.update({ where: { id: projectId }, data: { warrantyExpected: expected } });
}

export interface WarrantyHistoryEntryDto {
  id: string;
  previousEndsAt: string | null;
  newEndsAt: string;
  reason: string | null;
  invoiceReference: string | null;
  changedById: string;
  changedByName: string;
  changedAt: string;
}

// changedById reste un scalaire simple (pas de relation Prisma), même
// patron que ProjectPurchaseEntry.enteredById/approvedById — nom résolu via
// une recherche groupée séparée plutôt qu'un `include`.
async function warrantyHistoryNamesById(entries: { changedById: string }[]): Promise<Map<string, string>> {
  const ids = [...new Set(entries.map((entry) => entry.changedById))];
  const employees = await prisma.employee.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  return new Map(employees.map((employee) => [employee.id, employee.name]));
}

function toWarrantyHistoryEntryDto(
  row: {
    id: string;
    previousEndsAt: Date | null;
    newEndsAt: Date;
    reason: string | null;
    invoiceReference: string | null;
    changedById: string;
    changedAt: Date;
  },
  nameById: Map<string, string>,
): WarrantyHistoryEntryDto {
  return {
    id: row.id,
    previousEndsAt: row.previousEndsAt?.toISOString() ?? null,
    newEndsAt: row.newEndsAt.toISOString(),
    reason: row.reason,
    invoiceReference: row.invoiceReference,
    changedById: row.changedById,
    changedByName: nameById.get(row.changedById) ?? "—",
    changedAt: row.changedAt.toISOString(),
  };
}

export async function getWarrantyHistory(projectId: string): Promise<WarrantyHistoryEntryDto[]> {
  const rows = await prisma.warrantyHistoryEntry.findMany({ where: { projectId }, orderBy: { changedAt: "desc" } });
  const nameById = await warrantyHistoryNamesById(rows);
  return rows.map((row) => toWarrantyHistoryEntryDto(row, nameById));
}

export interface ActivateWarrantyInput {
  endsAt: string;
  reason?: string;
  invoiceReference?: string;
}

export async function activateOrUpdateWarranty(
  projectId: string,
  input: ActivateWarrantyInput,
  changedById: string,
): Promise<WarrantyHistoryEntryDto> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");

  const [, row] = await prisma.$transaction([
    prisma.project.update({ where: { id: projectId }, data: { warrantyEndsAt: new Date(input.endsAt) } }),
    prisma.warrantyHistoryEntry.create({
      data: {
        projectId,
        previousEndsAt: project.warrantyEndsAt,
        newEndsAt: new Date(input.endsAt),
        reason: input.reason || null,
        invoiceReference: input.invoiceReference || null,
        changedById,
      },
    }),
  ]);
  const nameById = await warrantyHistoryNamesById([row]);
  return toWarrantyHistoryEntryDto(row, nameById);
}

// ---------------------------------------------------------------------------
// Menu Options du projet (Projet 2F, 17 août 2026) — confirmé par capture
// d'écran du menu (« Modifier les informations » / « Renommer » / « Modifier
// la date d'échéance » regroupés ici en une seule action ; « Actions
// sensibles » = archiver/supprimer, Direction seulement). Gantt, avenants,
// punch d'heures et le module Appels de service restent hors de cette phase
// (modules pas encore construits, ou explicitement une phase séparée).
// ---------------------------------------------------------------------------

export interface UpdateProjectInfoInput {
  name?: string;
  deadline?: string | null;
}

export async function updateProjectInfo(projectId: string, input: UpdateProjectInfoInput): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");
  await prisma.project.update({
    where: { id: projectId },
    data: {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.deadline !== undefined && { deadline: input.deadline ? new Date(input.deadline) : null }),
    },
  });
}

/**
 * Priorité manuelle du Gantt de production (31 août 2026) — levier de
 * planification, gardé par canEditGanttSchedule et non canManageProject
 * (délibérément distinct de updateProjectInfo ci-dessus, une info
 * administrative) : voir gantt-schedule.ts, runGanttSchedule (tri priorité
 * DESC puis Project.deadline en départage).
 */
export async function updateProjectGanttPriority(projectId: string, priority: number): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");
  await prisma.project.update({ where: { id: projectId }, data: { priority } });
}

/** Archiver/désarchiver — distinct de Fermer (closedAt) : reste pleinement accessible par lien direct, seulement sorti des listes actives (listProjects). */
export async function setProjectArchived(projectId: string, archived: boolean): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");
  await prisma.project.update({ where: { id: projectId }, data: { archivedAt: archived ? new Date() : null } });
}

/**
 * Fermer/rouvrir un projet (19 octobre 2026, demande explicite) — le champ
 * closedAt existait déjà (Projet 2F, 17 août 2026 — lu par plusieurs
 * filtres : sélecteur d'achats, Gantt, punch d'heures) mais n'avait jamais
 * de geste pour l'écrire. Réversible, aucune précondition (confirmé avec
 * l'utilisatrice — même esprit que setExternalSaleCompleted/
 * setRollingCompleted) : jamais bloqué par des achats en attente ou
 * autre. Distinct d'archivedAt (masque entièrement des listes actives,
 * inchangé) — closedAt pilote plutôt l'onglet "Fermés" de ProjectList.tsx
 * via projectLifecycleTab (warranty.ts), qui garde la priorité à l'onglet
 * "Garantie" si warrantyEndsAt est encore actif, peu importe closedAt.
 */
export async function setProjectClosed(projectId: string, closed: boolean): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");
  await prisma.project.update({ where: { id: projectId }, data: { closedAt: closed ? new Date() : null } });
}

/** Corbeille — mécanisme seulement (deletedAt, masqué des listes actives). L'écran de restauration 90 jours attend le module Paramètres complet (confirmé, hors de cette phase). */
export async function deleteProject(projectId: string): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");
  if (project.deletedAt) throw new HttpError(400, "Ce projet est déjà dans la corbeille.");
  await prisma.project.update({ where: { id: projectId }, data: { deletedAt: new Date() } });
}

export interface HistoryEventDto {
  at: string;
  label: string;
  actorName?: string;
}

/**
 * Historique complet — première version, agrégée à la lecture à partir des
 * tables déjà horodatées (garantie, cycle de facturation, achats réels)
 * plutôt qu'un nouveau journal d'audit générique à écrire dans chaque action
 * existante déjà testée (risque de régression pour un simple menu). Les
 * demandes/enregistrements de facturation n'ont pas encore de nom résolu
 * (seulement l'id) — acceptable pour une première version, jamais deviné.
 */
export async function getProjectHistory(projectId: string): Promise<HistoryEventDto[]> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { createdAt: true, createdById: true } });
  if (!project) throw new HttpError(404, "Projet introuvable.");

  const [warrantyHistory, invoiceEntries, purchaseEntries, creator] = await Promise.all([
    getWarrantyHistory(projectId),
    getInvoicePlan(projectId),
    listProjectPurchaseEntries(projectId),
    prisma.employee.findUnique({ where: { id: project.createdById }, select: { name: true } }),
  ]);

  const events: HistoryEventDto[] = [{ at: project.createdAt.toISOString(), label: "Projet créé", actorName: creator?.name }];

  for (const entry of warrantyHistory) {
    events.push({
      at: entry.changedAt,
      label: entry.previousEndsAt
        ? `Garantie modifiée — nouvelle fin : ${entry.newEndsAt.slice(0, 10)}`
        : `Garantie activée — fin : ${entry.newEndsAt.slice(0, 10)}`,
      actorName: entry.changedByName,
    });
  }

  for (const entry of invoiceEntries) {
    if (entry.requestedAt) events.push({ at: entry.requestedAt, label: `Facturation demandée — ${entry.label}` });
    if (entry.processedAt) events.push({ at: entry.processedAt, label: `Facture enregistrée — ${entry.label}${entry.invoiceNumber ? ` (${entry.invoiceNumber})` : ""}` });
    if (entry.paidAt) events.push({ at: entry.paidAt, label: `Paiement enregistré — ${entry.label}` });
  }

  for (const entry of purchaseEntries) {
    events.push({ at: entry.createdAt, label: `Achat ajouté — ${entry.description}`, actorName: entry.enteredByName });
    if (entry.approvedAt) events.push({ at: entry.approvedAt, label: `Achat approuvé — ${entry.description}`, actorName: entry.approvedByName ?? undefined });
  }

  return events.sort((a, b) => (a.at < b.at ? 1 : -1));
}

// ---------------------------------------------------------------------------
// Post-mortem (Projet 2E, 17 août 2026) — mêmes chiffres que le reste du
// module (computeProjectFinancials, réutilisé tel quel), plus l'« Analyse
// finale » (3 champs texte, seule vraie nouvelle donnée). Confirmé le 17
// août 2026 : la vue sera réutilisée telle quelle par le futur module
// Rapports (sélection d'un projet dans les rapports post-mortem) — aucune
// dépendance bloquante pour la construire maintenant, mais aucune logique
// propre à l'écran ProjectDetail ne doit s'y infiltrer. Le détail du
// Comparatif main-d'oeuvre par sous-tâche reste hors de cette étape
// (confirmé complexe par l'utilisatrice, spécification à venir) — le
// comparatif ci-dessous reste au niveau catégorie, comme partout ailleurs.
// ---------------------------------------------------------------------------

export interface PostMortemCostRow {
  label: string;
  planned: number;
  actual: number;
}

export interface PostMortemDto {
  id: string;
  projectNumber: string;
  name: string;
  plannedHours: number;
  actualHours: number;
  backupHours: number;
  comparatif: ProjectComparatifRow[];
  sold?: number;
  plannedPurchases?: number;
  actualPurchases?: number;
  backupHoursCost?: number;
  projectBackupAmount?: number;
  grossMargin?: number;
  grossMarginPct?: number;
  financialStatus?: FinancialStatus;
  costBreakdown?: PostMortemCostRow[];
  postMortemDepassements: string | null;
  postMortemAmeliorations: string | null;
  postMortemRecommandation: string | null;
}

export async function getPostMortem(id: string, viewerPersona: Persona): Promise<PostMortemDto> {
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project) throw new HttpError(404, "Projet introuvable.");

  const showFinancials = canSeeFinancialValues(viewerPersona);
  const sold = Number(project.sold);
  const plannedHours = Number(project.plannedHours);
  const { actualHours, actualLaborCost, purchasesActual, grossMargin, grossMarginPct, status, comparatif } =
    await computeProjectFinancials(project.id, sold, project.budgetId, showFinancials);

  const plannedPurchases = Number(project.plannedPurchases);
  const backupHoursCost = Number(project.backupHoursCost);
  const projectBackupAmount = Number(project.projectBackupAmount);
  // Coût planifié de main-d'oeuvre = somme du comparatif (déjà calculé par
  // section budgétaire) — jamais un deuxième calcul séparé qui pourrait
  // diverger. Back-up "réel" reste toujours à 0 : c'est une réserve, jamais
  // consommée par un mécanisme suivi (aucun geste de "dépenser le back-up"
  // n'existe dans l'application) — confirmé par la même logique que la
  // marge réelle (projectMargin), qui ne compte jamais le back-up comme un
  // coût réel.
  const plannedLaborCost = round2(comparatif.reduce((sum, row) => sum + (row.plannedCost ?? 0), 0));

  return {
    id: project.id,
    projectNumber: project.projectNumber,
    name: project.name,
    plannedHours,
    actualHours,
    backupHours: Number(project.backupHours),
    comparatif,
    postMortemDepassements: project.postMortemDepassements,
    postMortemAmeliorations: project.postMortemAmeliorations,
    postMortemRecommandation: project.postMortemRecommandation,
    ...(showFinancials && {
      sold,
      plannedPurchases,
      actualPurchases: purchasesActual,
      backupHoursCost,
      projectBackupAmount,
      grossMargin,
      grossMarginPct,
      financialStatus: status,
      costBreakdown: [
        { label: "Main-d'oeuvre", planned: plannedLaborCost, actual: actualLaborCost },
        { label: "Achats et frais", planned: plannedPurchases, actual: purchasesActual },
        { label: "Back-up d'heures", planned: backupHoursCost, actual: 0 },
        { label: "Back-up projet", planned: projectBackupAmount, actual: 0 },
      ],
    }),
  };
}

export interface UpdatePostMortemInput {
  depassements?: string;
  ameliorations?: string;
  recommandation?: string;
}

export async function updatePostMortemAnalysis(projectId: string, input: UpdatePostMortemInput): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Projet introuvable.");
  await prisma.project.update({
    where: { id: projectId },
    data: {
      ...(input.depassements !== undefined && { postMortemDepassements: input.depassements || null }),
      ...(input.ameliorations !== undefined && { postMortemAmeliorations: input.ameliorations || null }),
      ...(input.recommandation !== undefined && { postMortemRecommandation: input.recommandation || null }),
    },
  });
}

export interface ApprovedTimeEntryDto {
  id: string;
  date: string;
  employeeName: string;
  category: string;
  taskLabel: string;
  hours: number;
  cost?: number;
}

/**
 * « Détail des heures approuvées » — drill-down des punchs individuels
 * (confirmé le 17 août 2026). Tâche affichée depuis le 24 août 2026 (même
 * remarque que le comparatif détaillé par tâche du post-mortem — signalée
 * manquante ici aussi par l'utilisatrice) — TimeEntry.taskId directement,
 * jamais besoin du détour par BudgetRow.modelRowId comme dans
 * computeProjectFinancials, puisqu'il n'y a pas de planifié à joindre ici.
 */
export async function getApprovedTimeEntries(projectId: string, showFinancials: boolean): Promise<ApprovedTimeEntryDto[]> {
  const entries = await prisma.timeEntry.findMany({
    where: { projectId, status: "approved", deletedAt: null },
    select: { id: true, date: true, employeeId: true, category: true, taskId: true, roundedMinutes: true, costRate: true },
    orderBy: { date: "desc" },
  });
  const employeeIds = [...new Set(entries.map((entry) => entry.employeeId))];
  const taskIds = [...new Set(entries.map((entry) => entry.taskId).filter((id): id is string => id !== null))];
  const [employees, tasks] = await Promise.all([
    prisma.employee.findMany({ where: { id: { in: employeeIds } }, select: { id: true, name: true } }),
    prisma.punchableTask.findMany({ where: { id: { in: taskIds } }, select: { id: true, label: true } }),
  ]);
  const nameById = new Map(employees.map((employee) => [employee.id, employee.name]));
  const taskLabelById = new Map(tasks.map((task) => [task.id, task.label]));

  return entries.map((entry) => {
    const hours = round2((entry.roundedMinutes ?? 0) / 60);
    return {
      id: entry.id,
      date: entry.date.toISOString(),
      employeeName: nameById.get(entry.employeeId) ?? "—",
      category: BUDGET_CATEGORY_LABELS[entry.category as BudgetCategorySlug] ?? entry.category,
      taskLabel: (entry.taskId ? taskLabelById.get(entry.taskId) : undefined) ?? "—",
      hours,
      ...(showFinancials && { cost: round2(hours * Number(entry.costRate)) }),
    };
  });
}

export interface ApprovedPurchaseEntryDto {
  id: string;
  date: string;
  source: string;
  category: string;
  description: string;
  supplier: string | null;
  amount?: number;
}

/**
 * « Détail des achats approuvés » — drill-down des deux sources combinées
 * dans purchasesActual (projectPurchasesActual, purchases/service.ts),
 * mêmes deux requêtes, jamais un total recalculé différemment. Ajouté à la
 * demande de l'utilisatrice le 17 août 2026, même esprit que
 * getApprovedTimeEntries ci-dessus.
 */
export async function getApprovedPurchaseEntries(projectId: string, showFinancials: boolean): Promise<ApprovedPurchaseEntryDto[]> {
  const [requests, entries] = await Promise.all([
    prisma.purchaseRequest.findMany({
      where: { projectId, appliedToProjectAt: { not: null } },
      select: {
        id: true,
        appliedToProjectAt: true,
        description: true,
        supplier: true,
        amount: true,
        category: { select: { name: true } },
      },
    }),
    prisma.projectPurchaseEntry.findMany({
      where: { projectId, status: "approved" },
      select: { id: true, date: true, category: true, description: true, supplier: true, amount: true },
    }),
  ]);

  const rows: ApprovedPurchaseEntryDto[] = [
    ...requests.map((request) => ({
      id: request.id,
      date: (request.appliedToProjectAt as Date).toISOString(),
      source: "Demande d'achat",
      category: request.category?.name ?? "Sans catégorie",
      description: request.description,
      supplier: request.supplier,
      ...(showFinancials && { amount: round2(Number(request.amount ?? 0)) }),
    })),
    ...entries.map((entry) => ({
      id: entry.id,
      date: entry.date.toISOString(),
      source: "Achat direct",
      category: entry.category,
      description: entry.description,
      supplier: entry.supplier,
      ...(showFinancials && { amount: round2(Number(entry.amount)) }),
    })),
  ];

  return rows.sort((a, b) => (a.date < b.date ? 1 : -1));
}

/**
 * Réessayer la copie du dossier Google Drive (8 décembre 2026) — permis peu
 * importe le statut actuel (pas seulement "failed") : un redémarrage de
 * Render en plein milieu laisserait sinon une ligne bloquée à "pending"
 * pour toujours, sans filet puisqu'il n'y a pas de file d'attente. Détaché,
 * même mécanisme que la copie initiale — retourne dès que le projet existe,
 * laisse runProjectDriveFolderCopy mettre à jour le statut en arrière-plan.
 */
export async function retryProjectDriveFolder(projectId: string): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
  if (!project) throw new HttpError(404, "Projet introuvable.");
  void runProjectDriveFolderCopy(projectId).catch((err) =>
    console.error(`[googleDrive] Échec inattendu pour le projet ${projectId}:`, err),
  );
}
