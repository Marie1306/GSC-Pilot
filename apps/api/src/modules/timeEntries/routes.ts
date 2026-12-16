import { Router } from "express";
import { z } from "zod";
import { canApprovePunch, canPunchForOtherEmployee, canDeleteTimeEntry } from "@gsc-pilot/business-rules";
import { requireAuth, requirePermission, requirePermissionWithDelegation } from "../../auth/middleware.js";
import {
  startTimer,
  stopTimer,
  createManualEntry,
  listMyTimeEntries,
  listTimeEntriesForApproval,
  listAllTimeEntries,
  approveTimeEntry,
  updateTimeEntry,
  deleteTimeEntry,
  listPunchableTasks,
  listProjectOptions,
  listRollingOptions,
  listBonDeTravailOptions,
  listPunchableEmployees,
  listTimeEntryFilterEmployees,
} from "./service.js";

export const timeEntriesRouter = Router();

const referenceFields = {
  employeeId: z.uuid().optional(),
  projectType: z.enum(["project", "service", "internal", "rolling"]),
  projectId: z.uuid().optional(),
  rollingId: z.uuid().optional(),
  bonDeTravailId: z.uuid().optional(),
  taskId: z.uuid(),
  techLevelId: z.uuid().optional(),
  rateType: z.enum(["regular", "overtime", "extra"]).optional(),
};

timeEntriesRouter.get("/punchable-tasks", requireAuth, async (_req, res) => {
  res.json({ tasks: await listPunchableTasks() });
});

timeEntriesRouter.get("/time-entries/project-options", requireAuth, async (_req, res) => {
  res.json({ projects: await listProjectOptions() });
});

timeEntriesRouter.get("/time-entries/rolling-options", requireAuth, async (_req, res) => {
  res.json({ rollings: await listRollingOptions() });
});

timeEntriesRouter.get("/time-entries/bon-de-travail-options", requireAuth, async (req, res) => {
  const employee = req.employee!;
  res.json({ bonsDeTravail: await listBonDeTravailOptions(employee.id, employee.persona) });
});

timeEntriesRouter.get(
  "/time-entries/employees",
  requireAuth,
  requirePermission((persona) => canPunchForOtherEmployee(persona)),
  async (_req, res) => {
    res.json({ employees: await listPunchableEmployees() });
  },
);

/** Filtre "Employé" de la vue Temps — inclut les employés archivés (lecture seule), voir listTimeEntryFilterEmployees. */
timeEntriesRouter.get(
  "/time-entries/filter-employees",
  requireAuth,
  requirePermission((persona) => canPunchForOtherEmployee(persona)),
  async (_req, res) => {
    res.json({ employees: await listTimeEntryFilterEmployees() });
  },
);

/** reference : "project:<id>" | "rolling:<id>" | "service:<id>" | "internal" — voir timeEntryReferenceWhere, service.ts. */
const timeEntryFilterFields = {
  dateFrom: z.iso.date().optional(),
  dateTo: z.iso.date().optional(),
  reference: z
    .string()
    .regex(/^(project|rolling|service):[0-9a-f-]{36}$|^internal$/)
    .optional(),
};
const myEntriesFilterSchema = z.object(timeEntryFilterFields);
const allEntriesFilterSchema = z.object({ ...timeEntryFilterFields, employeeId: z.uuid().optional() });

timeEntriesRouter.get("/time-entries/mine", requireAuth, async (req, res) => {
  const employee = req.employee!;
  const filter = myEntriesFilterSchema.parse(req.query);
  res.json({ timeEntries: await listMyTimeEntries(employee.id, employee.persona, filter) });
});

timeEntriesRouter.get(
  "/time-entries/for-approval",
  requireAuth,
  requirePermissionWithDelegation((settings, persona) => canApprovePunch(settings, persona)),
  async (req, res) => {
    res.json({ timeEntries: await listTimeEntriesForApproval(req.employee!.persona) });
  },
);

timeEntriesRouter.get(
  "/time-entries/all",
  requireAuth,
  requirePermissionWithDelegation((settings, persona) => canApprovePunch(settings, persona)),
  async (req, res) => {
    const filter = allEntriesFilterSchema.parse(req.query);
    res.json({ timeEntries: await listAllTimeEntries(req.employee!.persona, filter) });
  },
);

const startSchema = z.object(referenceFields).extend({ note: z.string().optional() });
timeEntriesRouter.post("/time-entries/start", requireAuth, async (req, res) => {
  const employee = req.employee!;
  const body = startSchema.parse(req.body);
  const timeEntry = await startTimer(employee.id, employee.persona, { ...body, employeeId: body.employeeId ?? employee.id });
  res.status(201).json({ timeEntry });
});

timeEntriesRouter.post("/time-entries/:id/stop", requireAuth, async (req, res) => {
  const employee = req.employee!;
  const id = z.uuid().parse(req.params.id);
  const timeEntry = await stopTimer(employee.id, employee.persona, id);
  res.json({ timeEntry });
});

const manualSchema = z.object(referenceFields).extend({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date requise (AAAA-MM-JJ)."),
  hours: z.number().positive(),
  note: z.string().optional(),
  blockageNote: z.string().optional(),
});
timeEntriesRouter.post("/time-entries", requireAuth, async (req, res) => {
  const employee = req.employee!;
  const body = manualSchema.parse(req.body);
  const timeEntry = await createManualEntry(employee.id, employee.persona, { ...body, employeeId: body.employeeId ?? employee.id });
  res.status(201).json({ timeEntry });
});

const updateSchema = z.object({
  note: z.string().optional(),
  blockageNote: z.string().nullable().optional(),
  projectType: z.enum(["project", "service", "internal", "rolling"]).optional(),
  projectId: z.uuid().optional(),
  rollingId: z.uuid().optional(),
  bonDeTravailId: z.uuid().optional(),
  taskId: z.uuid().optional(),
  hours: z.number().positive().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date requise (AAAA-MM-JJ).").optional(),
  justification: z.string().optional(),
});
timeEntriesRouter.patch("/time-entries/:id", requireAuth, async (req, res) => {
  const employee = req.employee!;
  const id = z.uuid().parse(req.params.id);
  const body = updateSchema.parse(req.body);
  const timeEntry = await updateTimeEntry(id, employee.id, employee.persona, body);
  res.json({ timeEntry });
});

timeEntriesRouter.post(
  "/time-entries/:id/approve",
  requireAuth,
  requirePermissionWithDelegation((settings, persona) => canApprovePunch(settings, persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const timeEntry = await approveTimeEntry(id, req.employee!.persona);
    res.json({ timeEntry });
  },
);

/** Corbeille — Direction seulement (canDeleteTimeEntry), pour corriger une erreur de punch. */
timeEntriesRouter.delete(
  "/time-entries/:id",
  requireAuth,
  requirePermission((persona) => canDeleteTimeEntry(persona)),
  async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await deleteTimeEntry(id);
    res.status(204).end();
  },
);
