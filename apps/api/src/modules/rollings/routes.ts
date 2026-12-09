import { Router } from "express";
import { z } from "zod";
import {
  canAccessOverviewViews,
  canCreateRollingDirectly,
  canMarkProductionComplete,
  canChooseFulfillmentMode,
  canManagePostMortem,
  canArchiveRolling,
  canDeleteRolling,
  canSeeFinancialValues,
  canEditGanttSchedule,
  canManageRollingDocuments,
  canManageRolling,
  canPurgeDossier,
} from "@gsc-pilot/business-rules";
import { requireAuth, requirePermission } from "../../auth/middleware.js";
import {
  listRollings,
  getRollingDetail,
  createRollingDirect,
  updateRollingSold,
  getRollingInvoicePlan,
  markRollingProductionComplete,
  chooseRollingFulfillmentMode,
  confirmRollingFulfillment,
  getRollingPostMortem,
  updateRollingPostMortemAnalysis,
  updateRollingGanttPlanning,
  setRollingArchived,
  setRollingCompleted,
  deleteRolling,
  getApprovedRollingTimeEntries,
  retryRollingDriveFolder,
} from "./service.js";
import { activateRollingGantt } from "../gantt/service.js";
import { createRollingDocumentUploadUrl, confirmRollingDocumentUpload, listRollingDocuments, getRollingDocumentDownloadUrl } from "./documents.js";
import { purgeRolling } from "../settings/purge.js";

// Monté sur /api directement (voir app.ts) — chaque route applique donc
// requireAuth/requirePermission elle-même, même patron que deliveries/reports.
export const rollingsRouter = Router();

rollingsRouter.get("/rollings", requireAuth, requirePermission((persona) => canAccessOverviewViews(persona)), async (req, res) => {
  const rollings = await listRollings(req.employee!.persona);
  res.json({ rollings });
});

rollingsRouter.get("/rollings/:id", requireAuth, requirePermission((persona) => canAccessOverviewViews(persona)), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const rolling = await getRollingDetail(id, req.employee!.persona);
  res.json({ rolling });
});

const newContactSchema = z.object({
  contactName: z.string().min(1, "Le nom du contact est requis."),
  company: z.string().optional(),
  contactRole: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
});
const createRollingSchema = z.object({ newContact: newContactSchema, clientRequestId: z.uuid().optional() });
rollingsRouter.post("/rollings", requireAuth, requirePermission((persona) => canCreateRollingDirectly(persona)), async (req, res) => {
  const { newContact, clientRequestId } = createRollingSchema.parse(req.body);
  const rolling = await createRollingDirect(req.employee!.id, newContact, clientRequestId);
  res.status(201).json({ rolling });
});

const soldSchema = z.object({ sold: z.number().nonnegative() });
rollingsRouter.patch(
  "/rollings/:id/sold",
  requireAuth,
  requirePermission((persona) => canCreateRollingDirectly(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { sold } = soldSchema.parse(req.body);
    await updateRollingSold(id, sold);
    res.status(204).end();
  },
);

rollingsRouter.get(
  "/rollings/:id/invoice-plan",
  requireAuth,
  requirePermission((persona) => canAccessOverviewViews(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const plan = await getRollingInvoicePlan(id);
    res.json({ plan });
  },
);

rollingsRouter.post(
  "/rollings/:id/production-complete",
  requireAuth,
  requirePermission((persona) => canMarkProductionComplete(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await markRollingProductionComplete(id);
    res.status(204).end();
  },
);

// "installation" jamais accepté ici — seuls les 3 modes classiques ont un
// sens pour un roulement (voir rollings/service.ts).
const fulfillmentModeSchema = z.object({
  mode: z.enum(["warehouse", "manual", "pickup"]),
  driverId: z.uuid().nullable().optional(),
  address: z.string().optional(),
  scheduled: z.iso.date().nullable().optional(),
});
rollingsRouter.post(
  "/rollings/:id/fulfillment-mode",
  requireAuth,
  requirePermission((persona) => canChooseFulfillmentMode(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = fulfillmentModeSchema.parse(req.body);
    await chooseRollingFulfillmentMode(id, body);
    res.status(204).end();
  },
);

const confirmFulfillmentSchema = z.object({ note: z.string().optional() });
rollingsRouter.post(
  "/rollings/:id/fulfillment-confirm",
  requireAuth,
  requirePermission((persona) => canChooseFulfillmentMode(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { note } = confirmFulfillmentSchema.parse(req.body);
    await confirmRollingFulfillment(id, note);
    res.status(204).end();
  },
);

rollingsRouter.get(
  "/rollings/:id/post-mortem",
  requireAuth,
  requirePermission((persona) => canAccessOverviewViews(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const postMortem = await getRollingPostMortem(id, req.employee!.persona);
    res.json({ postMortem });
  },
);

const postMortemSchema = z.object({
  depassements: z.string().optional(),
  ameliorations: z.string().optional(),
  recommandation: z.string().optional(),
});
rollingsRouter.get(
  "/rollings/:id/approved-hours",
  requireAuth,
  requirePermission((persona) => canAccessOverviewViews(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const entries = await getApprovedRollingTimeEntries(id, canSeeFinancialValues(req.employee!.persona));
    res.json({ entries });
  },
);

rollingsRouter.patch(
  "/rollings/:id/archived",
  requireAuth,
  requirePermission((persona) => canArchiveRolling(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { archived } = z.object({ archived: z.boolean() }).parse(req.body);
    await setRollingArchived(id, archived);
    res.status(204).end();
  },
);

/** Marquer/démarquer manuellement un roulement comme terminé (19 octobre 2026) — même palier que les gestes de fulfillment existants. */
rollingsRouter.patch(
  "/rollings/:id/completed",
  requireAuth,
  requirePermission((persona) => canChooseFulfillmentMode(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { completed } = z.object({ completed: z.boolean() }).parse(req.body);
    await setRollingCompleted(id, completed);
    res.status(204).end();
  },
);

rollingsRouter.delete(
  "/rollings/:id",
  requireAuth,
  requirePermission((persona) => canDeleteRolling(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await deleteRolling(id);
    res.status(204).end();
  },
);

/** Suppression PERMANENTE (purge, 17 novembre 2026) — Direction seulement (canPurgeDossier), jamais restaurable. Voir settings/purge.ts. */
rollingsRouter.post("/rollings/:id/purge", requireAuth, requirePermission((persona) => canPurgeDossier(persona)), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  await purgeRolling(id);
  res.status(204).end();
});

rollingsRouter.patch(
  "/rollings/:id/post-mortem",
  requireAuth,
  requirePermission((persona) => canManagePostMortem(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = postMortemSchema.parse(req.body);
    await updateRollingPostMortemAnalysis(id, body);
    res.status(204).end();
  },
);

// ---------------------------------------------------------------------------
// Gantt de production (31 août 2026) — voir gantt/service.ts pour la logique
// de planification elle-même, jamais dupliquée ici.
// ---------------------------------------------------------------------------

const ganttPrioritySchema = z.object({ priority: z.number().int().optional(), dueDate: z.iso.date().nullable().optional() });
rollingsRouter.patch(
  "/rollings/:id/gantt-priority",
  requireAuth,
  requirePermission((persona) => canEditGanttSchedule(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = ganttPrioritySchema.parse(req.body);
    await updateRollingGanttPlanning(id, body);
    res.status(204).end();
  },
);

const enterRollingGanttSchema = z.object({ hoursByCategory: z.record(z.string(), z.number().nonnegative()) });
rollingsRouter.post(
  "/rollings/:id/enter-gantt",
  requireAuth,
  requirePermission((persona) => canEditGanttSchedule(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { hoursByCategory } = enterRollingGanttSchema.parse(req.body);
    await activateRollingGantt(id, req.employee!.id, hoursByCategory);
    res.status(204).end();
  },
);

// ---------------------------------------------------------------------------
// Documents (17 novembre 2026) — même patron exact que projects/routes.ts.
// ---------------------------------------------------------------------------

rollingsRouter.get("/rollings/:id/documents", requireAuth, requirePermission(canAccessOverviewViews), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  res.json({ documents: await listRollingDocuments(id) });
});

rollingsRouter.post("/rollings/:id/documents/upload-url", requireAuth, requirePermission(canManageRollingDocuments), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const { fileName } = z.object({ fileName: z.string().min(1) }).parse(req.body);
  res.json(await createRollingDocumentUploadUrl(id, fileName));
});

rollingsRouter.post("/rollings/:id/documents", requireAuth, requirePermission(canManageRollingDocuments), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const body = z.object({ storagePath: z.string().min(1), fileName: z.string().min(1), fileSize: z.number().int().positive() }).parse(req.body);
  const document = await confirmRollingDocumentUpload(id, req.employee!.id, body);
  res.status(201).json({ id: document.id });
});

rollingsRouter.get("/rollings/documents/:documentId/download-url", requireAuth, requirePermission(canAccessOverviewViews), async (req, res) => {
  const documentId = z.uuid().parse(req.params.documentId);
  res.json({ url: await getRollingDocumentDownloadUrl(documentId) });
});

/** Réessayer la copie du dossier Google Drive — voir projects/routes.ts, même mécanisme exact (canManageRolling, pas canManageRollingDocuments). */
rollingsRouter.post("/rollings/:id/drive-folder/retry", requireAuth, requirePermission((persona) => canManageRolling(persona)), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  await retryRollingDriveFolder(id);
  res.status(202).json({ driveFolderStatus: "pending" });
});
