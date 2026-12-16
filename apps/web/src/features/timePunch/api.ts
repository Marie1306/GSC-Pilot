import { apiFetch } from "../../lib/apiClient.js";

export type PunchProjectType = "project" | "service" | "internal" | "rolling";
export type RateType = "regular" | "overtime" | "extra";

export const RATE_TYPE_LABELS: Record<RateType, string> = {
  regular: "Régulier",
  overtime: "Temps supplémentaire",
  extra: "Extra",
};

export interface PunchableTaskDto {
  id: string;
  category: string;
  categoryLabel: string;
  label: string;
  scope: "project" | "internal" | "service";
}

export interface ProjectOptionDto {
  id: string;
  label: string;
  projectNumber: string;
  name: string;
}

export interface RollingOptionDto {
  id: string;
  label: string;
  rollingNumber: string;
}

export interface BonDeTravailOptionDto {
  id: string;
  label: string;
}

export interface PunchableEmployeeDto {
  id: string;
  name: string;
  techLevelIds: string[];
}

export interface TimeEntryDto {
  id: string;
  date: string;
  employeeId: string;
  employeeName: string;
  projectType: PunchProjectType;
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
  rateType: RateType | null;
  blockageNote: string | null;
  costRate?: number;
}

export function fetchPunchableTasks(): Promise<{ tasks: PunchableTaskDto[] }> {
  return apiFetch("/api/punchable-tasks");
}

export function fetchProjectOptions(): Promise<{ projects: ProjectOptionDto[] }> {
  return apiFetch("/api/time-entries/project-options");
}

export function fetchRollingOptions(): Promise<{ rollings: RollingOptionDto[] }> {
  return apiFetch("/api/time-entries/rolling-options");
}

export function fetchBonDeTravailOptions(): Promise<{ bonsDeTravail: BonDeTravailOptionDto[] }> {
  return apiFetch("/api/time-entries/bon-de-travail-options");
}

export function fetchPunchableEmployees(): Promise<{ employees: PunchableEmployeeDto[] }> {
  return apiFetch("/api/time-entries/employees");
}

/** Pour le filtre "Employé" de la vue Temps seulement — inclut les employés archivés, voir TimePunchPage.tsx. */
export interface TimeEntryFilterEmployeeDto {
  id: string;
  name: string;
  active: boolean;
}

export function fetchTimeEntryFilterEmployees(): Promise<{ employees: TimeEntryFilterEmployeeDto[] }> {
  return apiFetch("/api/time-entries/filter-employees");
}

/** reference : "project:<id>" | "rolling:<id>" | "service:<id>" | "internal" — voir ReferenceFilterInput, TimePunchPage.tsx. */
export interface TimeEntryListFilter {
  dateFrom?: string;
  dateTo?: string;
  reference?: string;
}

export interface AllTimeEntryListFilter extends TimeEntryListFilter {
  employeeId?: string;
}

function toQueryString(filter: TimeEntryListFilter | AllTimeEntryListFilter): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Bornée à 25 entrées sans filtre actif — voir TIME_ENTRIES_PAGE_SIZE, apps/api. */
export function fetchMyTimeEntries(filter: TimeEntryListFilter = {}): Promise<{ timeEntries: TimeEntryDto[] }> {
  return apiFetch(`/api/time-entries/mine${toQueryString(filter)}`);
}

export function fetchTimeEntriesForApproval(): Promise<{ timeEntries: TimeEntryDto[] }> {
  return apiFetch("/api/time-entries/for-approval");
}

/** Bornée à 25 entrées sans filtre actif — voir TIME_ENTRIES_PAGE_SIZE, apps/api. */
export function fetchAllTimeEntries(filter: AllTimeEntryListFilter = {}): Promise<{ timeEntries: TimeEntryDto[] }> {
  return apiFetch(`/api/time-entries/all${toQueryString(filter)}`);
}

export interface PunchReferenceInput {
  employeeId?: string;
  projectType: PunchProjectType;
  projectId?: string;
  rollingId?: string;
  bonDeTravailId?: string;
  taskId: string;
  techLevelId?: string;
  rateType?: RateType;
}

export function startTimer(input: PunchReferenceInput & { note?: string }): Promise<{ timeEntry: TimeEntryDto }> {
  return apiFetch("/api/time-entries/start", { method: "POST", body: JSON.stringify(input) });
}

export function stopTimer(id: string): Promise<{ timeEntry: TimeEntryDto }> {
  return apiFetch(`/api/time-entries/${id}/stop`, { method: "POST" });
}

export interface ManualEntryInput extends PunchReferenceInput {
  date: string;
  hours: number;
  note?: string;
  blockageNote?: string;
}

export function createManualEntry(input: ManualEntryInput): Promise<{ timeEntry: TimeEntryDto }> {
  return apiFetch("/api/time-entries", { method: "POST", body: JSON.stringify(input) });
}

export function approveTimeEntry(id: string): Promise<{ timeEntry: TimeEntryDto }> {
  return apiFetch(`/api/time-entries/${id}/approve`, { method: "POST" });
}

export interface UpdateTimeEntryInput {
  note?: string;
  blockageNote?: string | null;
  projectType?: PunchProjectType;
  projectId?: string;
  rollingId?: string;
  bonDeTravailId?: string;
  taskId?: string;
  hours?: number;
  date?: string;
  justification?: string;
}

export function updateTimeEntry(id: string, patch: UpdateTimeEntryInput): Promise<{ timeEntry: TimeEntryDto }> {
  return apiFetch(`/api/time-entries/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
}

export function deleteTimeEntry(id: string): Promise<void> {
  return apiFetch(`/api/time-entries/${id}`, { method: "DELETE" });
}
