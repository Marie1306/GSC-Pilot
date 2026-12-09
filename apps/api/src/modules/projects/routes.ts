import { Router } from "express";
import { z } from "zod";
import {
  canAccessProject,
  canConvertBudgetToProject,
  canCreateProjectDirectly,
  canMarkProductionComplete,
  canChooseFulfillmentMode,
  canRequestInvoice,
  canConfirmInvoiceRequest,
  canRecordPayment,
  canHoldInvoice,
  canDeleteInvoiceEntry,
  canManageWarranty,
  canManageProject,
  canArchiveProject,
  canDeleteProject,
  canPurgeDossier,
  canCloseProject,
  canManagePostMortem,
  canSeeFinancialValues,
  canEditGanttSchedule,
  canAccessOverviewViews,
  canManageProjectDocuments,
  FULFILLMENT_MODES,
  type FulfillmentMode,
} from "@gsc-pilot/business-rules";
import { requireAuth, requirePermission } from "../../auth/middleware.js";
import { prisma } from "../../db.js";
import { createProjectDocumentUploadUrl, confirmProjectDocumentUpload, listProjectDocuments, getProjectDocumentDownloadUrl } from "./documents.js";
import { purgeProject } from "../settings/purge.js";
import {
  listProjects,
  getProjectDetail,
  getNextProjectNumber,
  createProjectDirect,
  updateProjectPlanning,
  markProductionComplete,
  chooseProjectFulfillmentMode,
  confirmProjectFulfillment,
  getInvoicePlan,
  updateProjectBillingPlan,
  previewInvoiceRequest,
  confirmInvoiceRequest,
  cancelInvoiceRequest,
  setInvoicePlanEntryForecastDate,
  recordInvoicePayment,
  correctInvoicePaidAmount,
  holdInvoiceEntry,
  releaseInvoiceHold,
  deleteInvoicePlanEntry,
  setWarrantyExpected,
  activateOrUpdateWarranty,
  getWarrantyHistory,
  updateProjectInfo,
  updateProjectGanttPriority,
  setProjectArchived,
  setProjectClosed,
  deleteProject,
  getProjectHistory,
  getPostMortem,
  updatePostMortemAnalysis,
  getApprovedTimeEntries,
  getApprovedPurchaseEntries,
  retryProjectDriveFolder,
} from "./service.js";
import { enterProjectGanttBatch } from "../gantt/service.js";

export const projectsRouter = Router();

/**
 * Liste minimale (id/numéro/nom) — pour l'instant seulement pour peupler
 * le sélecteur de projet de la liste rapide d'achats. L'écran Projets
 * complet (avec le résumé financier) vient dans une prochaine phase.
 *
 * Inclut les projets fermés en garantie active depuis la Phase 2D (17 août
 * 2026) : un projet fermé ET en garantie reste ouvert aux achats — ça ne
 * dépend pas du statut du projet (confirmé), un projet fermé sans garantie
 * active reste exclu.
 */
projectsRouter.get("/projects", requireAuth, async (_req, res) => {
  const projects = await prisma.project.findMany({
    where: { deletedAt: null, OR: [{ closedAt: null }, { warrantyEndsAt: { gt: new Date() } }] },
    select: { id: true, projectNumber: true, name: true },
    orderBy: { projectNumber: "asc" },
  });
  res.json({ projects });
});

/** Numéro suggéré pour préremplir le formulaire de conversion/création — Direction ou Propriétaire (mêmes rôles qui créent un projet). */
projectsRouter.get(
  "/projects/next-number",
  requireAuth,
  requirePermission((persona) => canConvertBudgetToProject(persona) || canCreateProjectDirectly(persona)),
  async (_req, res) => {
    const nextProjectNumber = await getNextProjectNumber();
    res.json({ nextProjectNumber });
  },
);

const newProjectContactSchema = z.object({
  contactName: z.string().min(1),
  company: z.string().optional(),
  contactRole: z.string().optional(),
  phone: z.string().optional(),
  email: z.email().optional(),
});
const createProjectSchema = z.object({
  name: z.string().min(1),
  projectNumber: z.string().optional(),
  newContact: newProjectContactSchema,
  clientRequestId: z.uuid().optional(),
});
/** Création directe, hors conversion d'un budgétaire — Direction et Propriétaire seulement (confirmé le 9 août 2026). */
projectsRouter.post("/projects", requireAuth, requirePermission((persona) => canCreateProjectDirectly(persona)), async (req, res) => {
  const body = createProjectSchema.parse(req.body);
  const project = await createProjectDirect(req.employee!.id, body);
  res.status(201).json({ id: project.id, projectNumber: project.projectNumber });
});

const updatePlanningSchema = z.object({
  sold: z.number().nonnegative().optional(),
  plannedHours: z.number().nonnegative().optional(),
  plannedPurchases: z.number().nonnegative().optional(),
  installationPlannedHours: z.number().nonnegative().optional(),
  installationPlannedCost: z.number().nonnegative().optional(),
});
/**
 * Remplir après coup les champs qu'un budgétaire aurait fournis — projets
 * sans budgétaire d'origine seulement (confirmé le 19 août 2026), mêmes
 * rôles que la création directe (canCreateProjectDirectly) : c'est la
 * suite de la même donnée, pas une permission distincte.
 */
projectsRouter.patch(
  "/projects/:id/planning",
  requireAuth,
  requirePermission((persona) => canCreateProjectDirectly(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = updatePlanningSchema.parse(req.body);
    await updateProjectPlanning(id, body);
    res.status(204).end();
  },
);

/** Liste complète (financière) — Phase 1 du module Projet, 12 août 2026. */
projectsRouter.get("/projects/full", requireAuth, requirePermission((persona) => canAccessProject(persona)), async (req, res) => {
  const projects = await listProjects(req.employee!.persona);
  res.json({ projects });
});

projectsRouter.get("/projects/:id", requireAuth, requirePermission((persona) => canAccessProject(persona)), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const project = await getProjectDetail(id, req.employee!.persona);
  res.json({ project });
});

// ---------------------------------------------------------------------------
// Production et sortie (Projet 2C, 17 août 2026)
// ---------------------------------------------------------------------------

projectsRouter.post(
  "/projects/:id/mark-production-complete",
  requireAuth,
  requirePermission((persona) => canMarkProductionComplete(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await markProductionComplete(id);
    res.status(204).end();
  },
);

const fulfillmentModeSchema = z.object({
  mode: z.enum(Object.values(FULFILLMENT_MODES) as [string, ...string[]]),
  driverId: z.uuid().optional(),
  address: z.string().optional(),
  // Champ <input type="date"> côté interface (AAAA-MM-JJ) — jamais un
  // datetime complet, corrigé en même temps que le module Livraisons
  // (20 août 2026) puisque personne n'avait encore testé une date planifiée.
  scheduled: z.iso.date().optional(),
});
projectsRouter.post(
  "/projects/:id/fulfillment",
  requireAuth,
  requirePermission((persona) => canChooseFulfillmentMode(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = fulfillmentModeSchema.parse(req.body);
    await chooseProjectFulfillmentMode(id, { ...body, mode: body.mode as FulfillmentMode });
    res.status(204).end();
  },
);

projectsRouter.post(
  "/projects/:id/fulfillment/confirm",
  requireAuth,
  requirePermission((persona) => canChooseFulfillmentMode(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { note } = z.object({ note: z.string().optional() }).parse(req.body ?? {});
    await confirmProjectFulfillment(id, note);
    res.status(204).end();
  },
);

// ---------------------------------------------------------------------------
// Cycle de facturation (Projet 2C, 17 août 2026)
// ---------------------------------------------------------------------------

projectsRouter.get(
  "/projects/:id/invoice-plan",
  requireAuth,
  requirePermission((persona) => canAccessProject(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const entries = await getInvoicePlan(id);
    res.json({ entries });
  },
);

const updateBillingPlanSchema = z.object({
  steps: z.array(z.object({ label: z.string().min(1), pct: z.number().positive() })).min(1),
});
projectsRouter.put(
  "/projects/:id/invoice-plan",
  requireAuth,
  requirePermission((persona) => canRequestInvoice(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { steps } = updateBillingPlanSchema.parse(req.body);
    const entries = await updateProjectBillingPlan(id, steps);
    res.json({ entries });
  },
);

/** Geste unifié "Demander la facturation" (13 novembre 2026) — Direction+Propriétaire (canConfirmInvoiceRequest). Preview jamais gelé, confirm attribue réellement le numéro. */
projectsRouter.post(
  "/invoice-plan/:entryId/preview",
  requireAuth,
  requirePermission((persona) => canConfirmInvoiceRequest(persona)),
  async (req, res) => {
    const entryId = z.uuid().parse(req.params.entryId);
    const preview = await previewInvoiceRequest(entryId);
    res.json({ preview });
  },
);

const invoiceRequestLineSchema = z.object({ description: z.string().min(1), qty: z.number().positive(), unitPrice: z.number() });
const confirmInvoiceRequestSchema = z.object({ note: z.string().optional(), lines: z.array(invoiceRequestLineSchema).optional() });
projectsRouter.post(
  "/invoice-plan/:entryId/confirm",
  requireAuth,
  requirePermission((persona) => canConfirmInvoiceRequest(persona)),
  async (req, res) => {
    const entryId = z.uuid().parse(req.params.entryId);
    const body = confirmInvoiceRequestSchema.parse(req.body);
    const entry = await confirmInvoiceRequest(entryId, req.employee!.id, body);
    res.json({ entry });
  },
);

/** "Annuler la demande" (13 novembre 2026) — même porte que confirmer, bloqué si déjà payée (voir cancelInvoiceRequest). */
projectsRouter.post(
  "/invoice-plan/:entryId/cancel",
  requireAuth,
  requirePermission((persona) => canConfirmInvoiceRequest(persona)),
  async (req, res) => {
    const entryId = z.uuid().parse(req.params.entryId);
    const entry = await cancelInvoiceRequest(entryId, req.employee!.id, req.employee!.persona);
    res.json({ entry });
  },
);

const forecastDateSchema = z.object({ forecastDate: z.iso.date().nullable() });
projectsRouter.patch(
  "/invoice-plan/:entryId/forecast-date",
  requireAuth,
  requirePermission((persona) => canConfirmInvoiceRequest(persona)),
  async (req, res) => {
    const entryId = z.uuid().parse(req.params.entryId);
    const { forecastDate } = forecastDateSchema.parse(req.body);
    const entry = await setInvoicePlanEntryForecastDate(entryId, forecastDate);
    res.json({ entry });
  },
);

projectsRouter.patch(
  "/invoice-plan/:entryId/payment",
  requireAuth,
  requirePermission((persona) => canRecordPayment(persona)),
  async (req, res) => {
    const entryId = z.uuid().parse(req.params.entryId);
    const { amount } = z.object({ amount: z.number().positive() }).parse(req.body);
    const entry = await recordInvoicePayment(entryId, amount);
    res.json({ entry });
  },
);

projectsRouter.patch(
  "/invoice-plan/:entryId/correct-payment",
  requireAuth,
  requirePermission((persona) => canRecordPayment(persona)),
  async (req, res) => {
    const entryId = z.uuid().parse(req.params.entryId);
    const { paidAmount } = z.object({ paidAmount: z.number().nonnegative() }).parse(req.body);
    const entry = await correctInvoicePaidAmount(entryId, paidAmount);
    res.json({ entry });
  },
);

projectsRouter.patch(
  "/invoice-plan/:entryId/hold",
  requireAuth,
  requirePermission((persona) => canHoldInvoice(persona)),
  async (req, res) => {
    const entryId = z.uuid().parse(req.params.entryId);
    const entry = await holdInvoiceEntry(entryId);
    res.json({ entry });
  },
);

projectsRouter.patch(
  "/invoice-plan/:entryId/release-hold",
  requireAuth,
  requirePermission((persona) => canHoldInvoice(persona)),
  async (req, res) => {
    const entryId = z.uuid().parse(req.params.entryId);
    const entry = await releaseInvoiceHold(entryId);
    res.json({ entry });
  },
);

/** Supprimer une facture d'un dossier déjà supprimé (10 novembre 2026) — canDeleteInvoiceEntry, jamais canCreateInvoiceRecord/canRecordPayment. Voir deleteInvoicePlanEntry pour la vérification "dossier bien supprimé". */
projectsRouter.delete(
  "/invoice-plan/:entryId",
  requireAuth,
  requirePermission((persona) => canDeleteInvoiceEntry(persona)),
  async (req, res) => {
    const entryId = z.uuid().parse(req.params.entryId);
    await deleteInvoicePlanEntry(entryId);
    res.status(204).end();
  },
);

// ---------------------------------------------------------------------------
// Garantie (Projet 2D, 17 août 2026)
// ---------------------------------------------------------------------------

projectsRouter.patch(
  "/projects/:id/warranty-expected",
  requireAuth,
  requirePermission((persona) => canManageWarranty(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { expected } = z.object({ expected: z.boolean() }).parse(req.body);
    await setWarrantyExpected(id, expected);
    res.status(204).end();
  },
);

projectsRouter.get(
  "/projects/:id/warranty-history",
  requireAuth,
  requirePermission((persona) => canAccessProject(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const entries = await getWarrantyHistory(id);
    res.json({ entries });
  },
);

const activateWarrantySchema = z.object({
  endsAt: z.iso.date(),
  reason: z.string().optional(),
  invoiceReference: z.string().optional(),
});
projectsRouter.post(
  "/projects/:id/warranty",
  requireAuth,
  requirePermission((persona) => canManageWarranty(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = activateWarrantySchema.parse(req.body);
    const entry = await activateOrUpdateWarranty(id, body, req.employee!.id);
    res.json({ entry });
  },
);

// ---------------------------------------------------------------------------
// Menu Options du projet (Projet 2F, 17 août 2026)
// ---------------------------------------------------------------------------

const updateProjectInfoSchema = z.object({ name: z.string().min(1).optional(), deadline: z.iso.date().nullable().optional() });
projectsRouter.patch(
  "/projects/:id",
  requireAuth,
  requirePermission((persona) => canManageProject(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = updateProjectInfoSchema.parse(req.body);
    await updateProjectInfo(id, body);
    res.status(204).end();
  },
);

// ---------------------------------------------------------------------------
// Gantt de production (31 août 2026) — voir gantt/service.ts pour la logique
// de planification elle-même, jamais dupliquée ici.
// ---------------------------------------------------------------------------

const ganttPrioritySchema = z.object({ priority: z.number().int() });
projectsRouter.patch(
  "/projects/:id/gantt-priority",
  requireAuth,
  requirePermission((persona) => canEditGanttSchedule(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { priority } = ganttPrioritySchema.parse(req.body);
    await updateProjectGanttPriority(id, priority);
    res.status(204).end();
  },
);

const enterProjectGanttSchema = z.object({ scope: z.enum(["batch", "whole_project"]), batchId: z.string().optional() });
projectsRouter.post(
  "/projects/:id/enter-gantt",
  requireAuth,
  requirePermission((persona) => canEditGanttSchedule(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = enterProjectGanttSchema.parse(req.body);
    await enterProjectGanttBatch(id, req.employee!.id, body);
    res.status(204).end();
  },
);

projectsRouter.patch(
  "/projects/:id/archived",
  requireAuth,
  requirePermission((persona) => canArchiveProject(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { archived } = z.object({ archived: z.boolean() }).parse(req.body);
    await setProjectArchived(id, archived);
    res.status(204).end();
  },
);

/** Fermer/rouvrir un projet (19 octobre 2026) — réversible, voir setProjectClosed. */
projectsRouter.patch(
  "/projects/:id/closed",
  requireAuth,
  requirePermission((persona) => canCloseProject(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { closed } = z.object({ closed: z.boolean() }).parse(req.body);
    await setProjectClosed(id, closed);
    res.status(204).end();
  },
);

projectsRouter.delete(
  "/projects/:id",
  requireAuth,
  requirePermission((persona) => canDeleteProject(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await deleteProject(id);
    res.status(204).end();
  },
);

/** Suppression PERMANENTE (purge, 17 novembre 2026) — Direction seulement (canPurgeDossier), jamais restaurable. Voir settings/purge.ts. */
projectsRouter.post("/projects/:id/purge", requireAuth, requirePermission((persona) => canPurgeDossier(persona)), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  await purgeProject(id);
  res.status(204).end();
});

projectsRouter.get(
  "/projects/:id/history",
  requireAuth,
  requirePermission((persona) => canAccessProject(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const events = await getProjectHistory(id);
    res.json({ events });
  },
);

// ---------------------------------------------------------------------------
// Post-mortem (Projet 2E, 17 août 2026)
// ---------------------------------------------------------------------------

projectsRouter.get(
  "/projects/:id/post-mortem",
  requireAuth,
  requirePermission((persona) => canAccessProject(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const postMortem = await getPostMortem(id, req.employee!.persona);
    res.json({ postMortem });
  },
);

const updatePostMortemSchema = z.object({
  depassements: z.string().optional(),
  ameliorations: z.string().optional(),
  recommandation: z.string().optional(),
});
projectsRouter.patch(
  "/projects/:id/post-mortem",
  requireAuth,
  requirePermission((persona) => canManagePostMortem(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = updatePostMortemSchema.parse(req.body);
    await updatePostMortemAnalysis(id, body);
    res.status(204).end();
  },
);

projectsRouter.get(
  "/projects/:id/approved-hours",
  requireAuth,
  requirePermission((persona) => canAccessProject(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const entries = await getApprovedTimeEntries(id, canSeeFinancialValues(req.employee!.persona));
    res.json({ entries });
  },
);

projectsRouter.get(
  "/projects/:id/approved-purchases",
  requireAuth,
  requirePermission((persona) => canAccessProject(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const entries = await getApprovedPurchaseEntries(id, canSeeFinancialValues(req.employee!.persona));
    res.json({ entries });
  },
);

projectsRouter.get("/projects/:id/documents", requireAuth, requirePermission(canAccessOverviewViews), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  res.json({ documents: await listProjectDocuments(id) });
});

projectsRouter.post("/projects/:id/documents/upload-url", requireAuth, requirePermission(canManageProjectDocuments), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const { fileName } = z.object({ fileName: z.string().min(1) }).parse(req.body);
  res.json(await createProjectDocumentUploadUrl(id, fileName));
});

projectsRouter.post("/projects/:id/documents", requireAuth, requirePermission(canManageProjectDocuments), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const body = z.object({ storagePath: z.string().min(1), fileName: z.string().min(1), fileSize: z.number().int().positive() }).parse(req.body);
  const document = await confirmProjectDocumentUpload(id, req.employee!.id, body);
  res.status(201).json({ id: document.id });
});

projectsRouter.get("/projects/documents/:documentId/download-url", requireAuth, requirePermission(canAccessOverviewViews), async (req, res) => {
  const documentId = z.uuid().parse(req.params.documentId);
  res.json({ url: await getProjectDocumentDownloadUrl(documentId) });
});

/**
 * Réessayer la copie du dossier Google Drive (8 décembre 2026) — dossier
 * généré automatiquement, pas un document téléversé par un humain : porte
 * canManageProject (Direction/Administration/Propriétaire), pas la porte
 * plus étroite canManageProjectDocuments. Détaché — répond dès que le
 * projet existe, le statut se met à jour en arrière-plan (voir
 * lib/googleDrive/service.ts, ProjectDocuments.tsx pour le polling).
 */
projectsRouter.post("/projects/:id/drive-folder/retry", requireAuth, requirePermission((persona) => canManageProject(persona)), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  await retryProjectDriveFolder(id);
  res.status(202).json({ driveFolderStatus: "pending" });
});
