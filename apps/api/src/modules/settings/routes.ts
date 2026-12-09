import { Router } from "express";
import { z } from "zod";
import { canAccessSettings, canSeeFinancialValues } from "@gsc-pilot/business-rules";
import { requireAuth, requirePermission } from "../../auth/middleware.js";
import { listPurchaseCategories, createPurchaseCategory, updatePurchaseCategory } from "./purchaseCategories.js";
import { getMarginThresholds, updateMarginThresholds } from "./marginThresholds.js";
import { listTechLevels, createTechLevel, updateTechLevel, scrubTechLevelRates } from "./techLevels.js";
import { listSalesChannels, createSalesChannel, updateSalesChannel, deleteSalesChannel, moveSalesChannel } from "./salesChannels.js";
import { listPunchableTasks, createPunchableTask, updatePunchableTask, movePunchableTask } from "./punchableTasks.js";
import { getServiceRates, updateServiceRates } from "./serviceRates.js";
import { getBillingSplit, updateBillingSplit } from "./billingSplit.js";
import { getBackupHourlyRate, updateBackupHourlyRate } from "./budgetModel.js";
import { listAuditLog } from "./auditLog.js";
import { listTrash, restoreTrashItem, TRASH_ENTITY_TYPES } from "./trash.js";
import {
  listChecklistThicknesses,
  createChecklistThickness,
  updateChecklistThickness,
  listChecklistMaterials,
  createChecklistMaterial,
  updateChecklistMaterial,
  listChecklistSteps,
  createChecklistStep,
  updateChecklistStep,
} from "./checklistCatalogs.js";
import { listDelegations, createDelegation, revokeDelegation } from "./delegation.js";
import { getCompanyIdentity, updateCompanyIdentity } from "./companyIdentity.js";
import { getGoogleDriveSettings, updateGoogleDriveSettings } from "./googleDrive.js";

// Monté sur /api/settings (voir app.ts) — jamais sur /api directement, pour
// que le .use() ci-dessous ne gate QUE les routes de ce module, pas tout
// /api/* (un .use() sans chemin sur un routeur monté à la racine "/api"
// intercepterait aussi les requêtes vers des routes complètement différentes).
export const settingsRouter = Router();

/**
 * Exception délibérée à la porte Direction seulement ci-dessous : chaque
 * employé doit pouvoir lire le LIBELLÉ de ses propres classes facturables
 * pour les choisir au punch (confirmé le 18-19 août 2026 — un employé peut
 * avoir plusieurs classes, celle qui s'applique se choisit à chaque punch,
 * pas seulement par Direction). Route déclarée AVANT le .use() ci-dessous
 * pour échapper au blocage canAccessSettings — bogue réel trouvé en testant
 * avec le compte Employé (19 août 2026) : la liste des classes n'apparaissait
 * jamais, peu importe l'assignation faite côté Direction. Les taux $/h
 * restent retirés pour Employé/Magasinier (canSeeFinancialValues, même
 * principe transversal que partout ailleurs) — seul le libellé leur est
 * nécessaire pour choisir la bonne classe.
 */
settingsRouter.get("/tech-levels", requireAuth, async (req, res) => {
  const techLevels = await listTechLevels();
  const showRates = canSeeFinancialValues(req.employee!.persona);
  res.json({ techLevels: showRates ? techLevels : scrubTechLevelRates(techLevels) });
});

/**
 * Exception délibérée, même raison que GET /tech-levels ci-dessus : toute
 * personne pouvant atteindre une vue d'impression (Soumission/Confirmation
 * de commande/Facture — 13 novembre 2026) a besoin de l'en-tête d'entreprise
 * pour l'imprimer, pas seulement Direction (ex. Propriétaire, qui gère les
 * Soumissions sans avoir accès au reste de Paramètres — canAccessSettings
 * est Direction seulement). Donnée non sensible (nom/adresse/téléphone/
 * TPS#/TVQ# — déjà destinée à être imprimée pour un client), jamais un
 * risque à l'exposer à tout employé authentifié. L'édition reste Direction
 * seulement (PATCH /settings/company-identity ci-dessous, derrière le
 * .use() plus bas).
 */
settingsRouter.get("/company-letterhead", requireAuth, async (_req, res) => {
  const identity = await getCompanyIdentity();
  res.json({ identity });
});

// Toute la section Paramètres est Direction seulement, sans exception (canAccessSettings, roles.ts) —
// même porte appliquée uniformément à chaque route de ce module, pas seulement à l'affichage.
// Exception unique : GET /tech-levels ci-dessus, déclarée avant cette porte.
settingsRouter.use(requireAuth, requirePermission((persona) => canAccessSettings(persona)));

settingsRouter.get("/purchase-categories", async (_req, res) => {
  const categories = await listPurchaseCategories();
  res.json({ categories });
});

const createSchema = z.object({
  name: z.string().min(1, "Le nom est requis."),
  thresholdAmount: z.number().nonnegative("Le seuil est requis."),
});
settingsRouter.post("/purchase-categories", async (req, res) => {
  const body = createSchema.parse(req.body);
  const category = await createPurchaseCategory(body.name, body.thresholdAmount);
  res.status(201).json({ category });
});

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  thresholdAmount: z.number().nonnegative().optional(),
  active: z.boolean().optional(),
});
settingsRouter.patch("/purchase-categories/:id", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const body = updateSchema.parse(req.body);
  const category = await updatePurchaseCategory(id, body);
  res.json({ category });
});

// --- Checklist de production : catalogues (épaisseurs/matériaux/étapes), 21 août 2026 ---
// insertBeforeId optionnel (21 août 2026) : position choisie à l'ajout, plutôt que toujours à la fin.
const checklistCatalogCreateSchema = z.object({ label: z.string().min(1, "Le libellé est requis."), insertBeforeId: z.uuid().optional() });
const checklistCatalogUpdateSchema = z.object({ label: z.string().min(1).optional(), active: z.boolean().optional() });

settingsRouter.get("/checklist-thicknesses", async (_req, res) => {
  res.json({ thicknesses: await listChecklistThicknesses() });
});
settingsRouter.post("/checklist-thicknesses", async (req, res) => {
  const { label, insertBeforeId } = checklistCatalogCreateSchema.parse(req.body);
  res.status(201).json({ thickness: await createChecklistThickness(label, insertBeforeId) });
});
settingsRouter.patch("/checklist-thicknesses/:id", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const body = checklistCatalogUpdateSchema.parse(req.body);
  res.json({ thickness: await updateChecklistThickness(id, body) });
});

settingsRouter.get("/checklist-materials", async (_req, res) => {
  res.json({ materials: await listChecklistMaterials() });
});
settingsRouter.post("/checklist-materials", async (req, res) => {
  const { label, insertBeforeId } = checklistCatalogCreateSchema.parse(req.body);
  res.status(201).json({ material: await createChecklistMaterial(label, insertBeforeId) });
});
settingsRouter.patch("/checklist-materials/:id", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const body = checklistCatalogUpdateSchema.parse(req.body);
  res.json({ material: await updateChecklistMaterial(id, body) });
});

settingsRouter.get("/checklist-steps", async (_req, res) => {
  res.json({ steps: await listChecklistSteps() });
});
settingsRouter.post("/checklist-steps", async (req, res) => {
  const { label, insertBeforeId } = checklistCatalogCreateSchema.parse(req.body);
  res.status(201).json({ step: await createChecklistStep(label, insertBeforeId) });
});
settingsRouter.patch("/checklist-steps/:id", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const body = checklistCatalogUpdateSchema.parse(req.body);
  res.json({ step: await updateChecklistStep(id, body) });
});

settingsRouter.get("/margin-thresholds", async (_req, res) => {
  const thresholds = await getMarginThresholds();
  res.json({ thresholds });
});

settingsRouter.get("/company-identity", async (_req, res) => {
  const identity = await getCompanyIdentity();
  res.json({ identity });
});

const companyIdentitySchema = z.object({
  companyLegalName: z.string().trim().optional().nullable(),
  companyAddress: z.string().trim().optional().nullable(),
  companyPhone: z.string().trim().optional().nullable(),
  companyEmail: z.string().trim().optional().nullable(),
  companyWebsite: z.string().trim().optional().nullable(),
  companyBusinessNumber: z.string().trim().optional().nullable(),
  companyTpsNumber: z.string().trim().optional().nullable(),
  companyTvqNumber: z.string().trim().optional().nullable(),
  soumissionDefaultNote: z.string().trim().optional().nullable(),
});
settingsRouter.patch("/company-identity", async (req, res) => {
  const body = companyIdentitySchema.parse(req.body);
  const identity = await updateCompanyIdentity({
    companyLegalName: body.companyLegalName ?? null,
    companyAddress: body.companyAddress ?? null,
    companyPhone: body.companyPhone ?? null,
    companyEmail: body.companyEmail ?? null,
    companyWebsite: body.companyWebsite ?? null,
    companyBusinessNumber: body.companyBusinessNumber ?? null,
    companyTpsNumber: body.companyTpsNumber ?? null,
    companyTvqNumber: body.companyTvqNumber ?? null,
    soumissionDefaultNote: body.soumissionDefaultNote ?? null,
  });
  res.json({ identity });
});

settingsRouter.get("/google-drive", async (_req, res) => {
  const googleDrive = await getGoogleDriveSettings();
  res.json({ googleDrive });
});

const googleDriveSettingsSchema = z.object({
  driveTemplateFolderId: z.string().trim().optional().nullable(),
  driveParentFolderId: z.string().trim().optional().nullable(),
});
settingsRouter.patch("/google-drive", async (req, res) => {
  const body = googleDriveSettingsSchema.parse(req.body);
  const googleDrive = await updateGoogleDriveSettings({
    driveTemplateFolderId: body.driveTemplateFolderId ?? null,
    driveParentFolderId: body.driveParentFolderId ?? null,
  });
  res.json({ googleDrive });
});

const marginThresholdsSchema = z.object({
  conformeThreshold: z.number().min(0).max(100),
  atRiskThreshold: z.number().min(0).max(100),
});
settingsRouter.patch("/margin-thresholds", async (req, res) => {
  const body = marginThresholdsSchema.parse(req.body);
  const thresholds = await updateMarginThresholds(body);
  res.json({ thresholds });
});

const createTechLevelSchema = z.object({
  label: z.string().min(1, "Le nom est requis."),
  regularRate: z.number().nonnegative(),
  overtimeRate: z.number().nonnegative(),
  extraRate: z.number().nonnegative(),
});
settingsRouter.post("/tech-levels", async (req, res) => {
  const body = createTechLevelSchema.parse(req.body);
  const techLevel = await createTechLevel(body);
  res.status(201).json({ techLevel });
});

const updateTechLevelSchema = z.object({
  label: z.string().min(1).optional(),
  regularRate: z.number().nonnegative().optional(),
  overtimeRate: z.number().nonnegative().optional(),
  extraRate: z.number().nonnegative().optional(),
  active: z.boolean().optional(),
});
settingsRouter.patch("/tech-levels/:id", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const body = updateTechLevelSchema.parse(req.body);
  const techLevel = await updateTechLevel(id, body);
  res.json({ techLevel });
});

// ---------------------------------------------------------------------------
// Canaux d'entrée des demandes clients (SalesChannel)
// ---------------------------------------------------------------------------

settingsRouter.get("/sales-channels", async (_req, res) => {
  const salesChannels = await listSalesChannels();
  res.json({ salesChannels });
});

const createSalesChannelSchema = z.object({ name: z.string().min(1, "Le nom est requis.") });
settingsRouter.post("/sales-channels", async (req, res) => {
  const { name } = createSalesChannelSchema.parse(req.body);
  const salesChannel = await createSalesChannel(name);
  res.status(201).json({ salesChannel });
});

const updateSalesChannelSchema = z.object({ name: z.string().min(1).optional(), active: z.boolean().optional() });
settingsRouter.patch("/sales-channels/:id", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const body = updateSalesChannelSchema.parse(req.body);
  const salesChannel = await updateSalesChannel(id, body);
  res.json({ salesChannel });
});

const moveSchema = z.object({ direction: z.enum(["up", "down"]) });
settingsRouter.delete("/sales-channels/:id", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  await deleteSalesChannel(id);
  res.status(204).end();
});

settingsRouter.post("/sales-channels/:id/move", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const { direction } = moveSchema.parse(req.body);
  const salesChannels = await moveSalesChannel(id, direction);
  res.json({ salesChannels });
});

// ---------------------------------------------------------------------------
// Tâches punchables par catégorie (PunchableTask)
// ---------------------------------------------------------------------------

settingsRouter.get("/punchable-tasks", async (_req, res) => {
  const tasks = await listPunchableTasks();
  res.json({ tasks });
});

const createTaskSchema = z.object({
  category: z.string().min(1),
  label: z.string().min(1, "Le nom est requis."),
  hourlyRate: z.number().positive().optional(),
});
settingsRouter.post("/punchable-tasks", async (req, res) => {
  const body = createTaskSchema.parse(req.body);
  const task = await createPunchableTask(body.category, body.label, body.hourlyRate);
  res.status(201).json({ task });
});

const updateTaskSchema = z.object({
  label: z.string().min(1).optional(),
  active: z.boolean().optional(),
  specificServiceRate: z.number().nonnegative().nullable().optional(),
  hourlyRate: z.number().nonnegative().optional(),
});
settingsRouter.patch("/punchable-tasks/:id", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const body = updateTaskSchema.parse(req.body);
  const task = await updatePunchableTask(id, body);
  res.json({ task });
});

settingsRouter.post("/punchable-tasks/:id/move", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const { direction } = moveSchema.parse(req.body);
  const tasks = await movePunchableTask(id, direction);
  res.json({ tasks });
});

// ---------------------------------------------------------------------------
// Tarifs de calls de service et pièces (complète tech-levels ci-dessus)
// ---------------------------------------------------------------------------

settingsRouter.get("/service-rates", async (_req, res) => {
  const rates = await getServiceRates();
  res.json({ rates });
});

const serviceRatesSchema = z.object({
  mileageRate: z.number().nonnegative().optional(),
  breakfastRate: z.number().nonnegative().optional(),
  lunchRate: z.number().nonnegative().optional(),
  dinnerRate: z.number().nonnegative().optional(),
  servicePartsDefaultMarginPct: z.number().min(0).max(100).optional(),
  urgencyFee: z.number().nonnegative().optional(),
});
settingsRouter.patch("/service-rates", async (req, res) => {
  const body = serviceRatesSchema.parse(req.body);
  const rates = await updateServiceRates(body);
  res.json({ rates });
});

// ---------------------------------------------------------------------------
// Cycle de facturation par défaut des projets (Settings.defaultBillingSplit)
// ---------------------------------------------------------------------------

settingsRouter.get("/billing-split", async (_req, res) => {
  const steps = await getBillingSplit();
  res.json({ steps });
});

const billingSplitSchema = z.object({
  steps: z.array(z.object({ label: z.string().min(1), pct: z.number().min(0).max(100) })).min(1),
});
settingsRouter.patch("/billing-split", async (req, res) => {
  const { steps } = billingSplitSchema.parse(req.body);
  const updated = await updateBillingSplit(steps);
  res.json({ steps: updated });
});

// ---------------------------------------------------------------------------
// Taux par défaut du back-up d'heures (BudgetModel.backupHourlyRate)
// ---------------------------------------------------------------------------

settingsRouter.get("/budget-model-rate", async (_req, res) => {
  const backupHourlyRate = await getBackupHourlyRate();
  res.json({ backupHourlyRate });
});

const budgetModelRateSchema = z.object({ backupHourlyRate: z.number().nonnegative() });
settingsRouter.patch("/budget-model-rate", async (req, res) => {
  const { backupHourlyRate: rate } = budgetModelRateSchema.parse(req.body);
  const backupHourlyRate = await updateBackupHourlyRate(rate, req.employee!.id);
  res.json({ backupHourlyRate });
});

// ---------------------------------------------------------------------------
// Journal d'audit (lecture seule)
// ---------------------------------------------------------------------------

settingsRouter.get("/audit-log", async (_req, res) => {
  const entries = await listAuditLog();
  res.json({ entries });
});

// ---------------------------------------------------------------------------
// Délégation d'approbation (23 août 2026) — logique de vérification déjà
// dans roles.ts (delegationActive/actsAsDirection, branchée partout depuis
// le port initial) ; ici seulement la gestion des DelegationGrant réels.
// ---------------------------------------------------------------------------

settingsRouter.get("/delegations", async (_req, res) => {
  const delegations = await listDelegations();
  res.json({ delegations });
});

const createDelegationSchema = z.object({
  delegateId: z.uuid(),
  categories: z.array(z.enum(["hours", "purchases", "service", "changes"])),
  monetaryLimit: z.number().nonnegative().optional(),
  startDate: z.string(),
  endDate: z.string(),
  justification: z.string().min(1),
});
settingsRouter.post("/delegations", async (req, res) => {
  const body = createDelegationSchema.parse(req.body);
  const delegation = await createDelegation(req.employee!.id, body);
  res.status(201).json({ delegation });
});

settingsRouter.patch("/delegations/:id/revoke", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  await revokeDelegation(id);
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Corbeille (2 septembre 2026) — voir trash.ts pour le détail des 7 types et
// la portée exacte de la restauration.
// ---------------------------------------------------------------------------

settingsRouter.get("/trash", async (_req, res) => {
  const items = await listTrash();
  res.json({ items });
});

const trashEntityTypeSchema = z.enum(TRASH_ENTITY_TYPES);
settingsRouter.post("/trash/:entityType/:id/restore", async (req, res) => {
  const entityType = trashEntityTypeSchema.parse(req.params.entityType);
  const id = z.uuid().parse(req.params.id);
  await restoreTrashItem(entityType, id);
  res.status(204).end();
});
