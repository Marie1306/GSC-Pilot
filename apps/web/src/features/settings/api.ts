import { apiFetch } from "../../lib/apiClient.js";

export interface PurchaseCategoryDto {
  id: string;
  name: string;
  thresholdAmount: number;
  active: boolean;
  sortOrder: number;
}

export function fetchPurchaseCategories(): Promise<{ categories: PurchaseCategoryDto[] }> {
  return apiFetch("/api/settings/purchase-categories");
}

export function createPurchaseCategory(name: string, thresholdAmount: number): Promise<{ category: PurchaseCategoryDto }> {
  return apiFetch("/api/settings/purchase-categories", { method: "POST", body: JSON.stringify({ name, thresholdAmount }) });
}

export function updatePurchaseCategory(
  id: string,
  update: { name?: string; thresholdAmount?: number; active?: boolean },
): Promise<{ category: PurchaseCategoryDto }> {
  return apiFetch(`/api/settings/purchase-categories/${id}`, { method: "PATCH", body: JSON.stringify(update) });
}

export interface MarginThresholdsDto {
  conformeThreshold: number;
  atRiskThreshold: number;
}

export function fetchMarginThresholds(): Promise<{ thresholds: MarginThresholdsDto }> {
  return apiFetch("/api/settings/margin-thresholds");
}

export function updateMarginThresholds(update: MarginThresholdsDto): Promise<{ thresholds: MarginThresholdsDto }> {
  return apiFetch("/api/settings/margin-thresholds", { method: "PATCH", body: JSON.stringify(update) });
}

export interface CompanyIdentityDto {
  companyLegalName: string | null;
  companyAddress: string | null;
  companyPhone: string | null;
  companyEmail: string | null;
  companyWebsite: string | null;
  companyBusinessNumber: string | null;
  companyTpsNumber: string | null;
  companyTvqNumber: string | null;
  soumissionDefaultNote: string | null;
}

export function fetchCompanyIdentity(): Promise<{ identity: CompanyIdentityDto }> {
  return apiFetch("/api/settings/company-identity");
}

export function updateCompanyIdentity(update: CompanyIdentityDto): Promise<{ identity: CompanyIdentityDto }> {
  return apiFetch("/api/settings/company-identity", { method: "PATCH", body: JSON.stringify(update) });
}

/**
 * Google Drive (automatisation 8 décembre 2026) — identifiants bruts du
 * dossier modèle et du dossier parent (segment après /folders/ dans l'URL
 * du navigateur), voir ProjectDocuments.tsx/RollingDocuments.tsx pour où
 * ils sont ensuite utilisés.
 */
export interface GoogleDriveSettingsDto {
  driveTemplateFolderId: string | null;
  driveParentFolderId: string | null;
}

export function fetchGoogleDriveSettings(): Promise<{ googleDrive: GoogleDriveSettingsDto }> {
  return apiFetch("/api/settings/google-drive");
}

export function updateGoogleDriveSettings(update: GoogleDriveSettingsDto): Promise<{ googleDrive: GoogleDriveSettingsDto }> {
  return apiFetch("/api/settings/google-drive", { method: "PATCH", body: JSON.stringify(update) });
}

/**
 * Classes facturables en service (TechLevel), confirmé le 18 août 2026 —
 * trois taux distincts (régulier/temps supplémentaire/extra), la classe
 * réellement facturée se choisit au punch, pas fixée sur l'employé.
 *
 * Les 3 champs de taux sont absents (pas juste à 0) pour Employé/Magasinier
 * — GET /tech-levels reste accessible à tout usager authentifié (chacun
 * doit voir le LIBELLÉ de ses propres classes pour choisir au punch), mais
 * les $/h restent retirés côté serveur pour qui ne voit jamais de valeurs
 * financières (canSeeFinancialValues, même principe que partout ailleurs).
 */
export interface TechLevelDto {
  id: string;
  label: string;
  regularRate?: number;
  overtimeRate?: number;
  extraRate?: number;
  active: boolean;
  sortOrder: number;
}

export function fetchTechLevels(): Promise<{ techLevels: TechLevelDto[] }> {
  return apiFetch("/api/settings/tech-levels");
}

export function createTechLevel(input: {
  label: string;
  regularRate: number;
  overtimeRate: number;
  extraRate: number;
}): Promise<{ techLevel: TechLevelDto }> {
  return apiFetch("/api/settings/tech-levels", { method: "POST", body: JSON.stringify(input) });
}

export interface UpdateTechLevelInput {
  label?: string;
  regularRate?: number;
  overtimeRate?: number;
  extraRate?: number;
  active?: boolean;
}

export function updateTechLevel(id: string, update: UpdateTechLevelInput): Promise<{ techLevel: TechLevelDto }> {
  return apiFetch(`/api/settings/tech-levels/${id}`, { method: "PATCH", body: JSON.stringify(update) });
}

export type Persona = "owner" | "admin" | "boss" | "member" | "warehouse";

export const PERSONA_LABELS: Record<Persona, string> = {
  owner: "Direction",
  admin: "Administration",
  boss: "Propriétaire",
  member: "Employé",
  warehouse: "Magasinier",
};

export interface EmployeeDto {
  id: string;
  name: string;
  initials: string;
  email: string;
  phone: string | null;
  persona: Persona;
  jobTitle: string | null;
  skills: string[];
  skillEfficiencies: Record<string, number>;
  active: boolean;
  costRate?: number;
  techLevelIds: string[];
}

export function fetchEmployees(): Promise<{ employees: EmployeeDto[] }> {
  return apiFetch("/api/employees");
}

export function updateEmployeeTechLevels(employeeId: string, techLevelIds: string[]): Promise<{ employee: EmployeeDto }> {
  return apiFetch(`/api/employees/${employeeId}/tech-levels`, { method: "PATCH", body: JSON.stringify({ techLevelIds }) });
}

export interface CreateEmployeeInput {
  name: string;
  initials: string;
  email: string;
  persona: Persona;
  phone?: string;
  jobTitle?: string;
  costRate?: number;
}

/** Envoie aussi l'invitation Supabase (auth.admin.inviteUserByEmail) côté serveur — voir employees/service.ts. */
export function createEmployee(input: CreateEmployeeInput): Promise<{ employee: EmployeeDto }> {
  return apiFetch("/api/employees", { method: "POST", body: JSON.stringify(input) });
}

export interface UpdateEmployeeInput {
  name?: string;
  jobTitle?: string | null;
  phone?: string | null;
  skills?: string[];
  skillEfficiencies?: Record<string, number>;
  costRate?: number;
  persona?: Persona;
  active?: boolean;
}

export function updateEmployee(id: string, update: UpdateEmployeeInput): Promise<{ employee: EmployeeDto }> {
  return apiFetch(`/api/employees/${id}`, { method: "PATCH", body: JSON.stringify(update) });
}

export interface SalesChannelDto {
  id: string;
  name: string;
  active: boolean;
  sortOrder: number;
}

export function fetchSalesChannels(): Promise<{ salesChannels: SalesChannelDto[] }> {
  return apiFetch("/api/settings/sales-channels");
}

export function deleteSalesChannel(id: string): Promise<void> {
  return apiFetch(`/api/settings/sales-channels/${id}`, { method: "DELETE" });
}
export function createSalesChannel(name: string): Promise<{ salesChannel: SalesChannelDto }> {
  return apiFetch("/api/settings/sales-channels", { method: "POST", body: JSON.stringify({ name }) });
}
export function updateSalesChannel(id: string, update: { name?: string; active?: boolean }): Promise<{ salesChannel: SalesChannelDto }> {
  return apiFetch(`/api/settings/sales-channels/${id}`, { method: "PATCH", body: JSON.stringify(update) });
}
export function moveSalesChannel(id: string, direction: "up" | "down"): Promise<{ salesChannels: SalesChannelDto[] }> {
  return apiFetch(`/api/settings/sales-channels/${id}/move`, { method: "POST", body: JSON.stringify({ direction }) });
}

export interface PunchableTaskDto {
  id: string;
  category: string;
  label: string;
  active: boolean;
  sortOrder: number;
  specificServiceRate: number | null;
  budgetModelRowId: string | null;
  hourlyRate: number | null;
}

export function fetchPunchableTasks(): Promise<{ tasks: PunchableTaskDto[] }> {
  return apiFetch("/api/settings/punchable-tasks");
}
export function createPunchableTask(category: string, label: string, hourlyRate?: number): Promise<{ task: PunchableTaskDto }> {
  return apiFetch("/api/settings/punchable-tasks", { method: "POST", body: JSON.stringify({ category, label, hourlyRate }) });
}
export interface UpdatePunchableTaskInput {
  label?: string;
  active?: boolean;
  specificServiceRate?: number | null;
  hourlyRate?: number;
}
export function updatePunchableTask(id: string, update: UpdatePunchableTaskInput): Promise<{ task: PunchableTaskDto }> {
  return apiFetch(`/api/settings/punchable-tasks/${id}`, { method: "PATCH", body: JSON.stringify(update) });
}
export function movePunchableTask(id: string, direction: "up" | "down"): Promise<{ tasks: PunchableTaskDto[] }> {
  return apiFetch(`/api/settings/punchable-tasks/${id}/move`, { method: "POST", body: JSON.stringify({ direction }) });
}

export interface ServiceRatesDto {
  mileageRate: number;
  breakfastRate: number;
  lunchRate: number;
  dinnerRate: number;
  servicePartsDefaultMarginPct: number;
  urgencyFee: number;
}
export function fetchServiceRates(): Promise<{ rates: ServiceRatesDto }> {
  return apiFetch("/api/settings/service-rates");
}
export function updateServiceRates(update: Partial<ServiceRatesDto>): Promise<{ rates: ServiceRatesDto }> {
  return apiFetch("/api/settings/service-rates", { method: "PATCH", body: JSON.stringify(update) });
}

export interface BillingSplitStep {
  label: string;
  pct: number;
}
export function fetchBillingSplit(): Promise<{ steps: BillingSplitStep[] }> {
  return apiFetch("/api/settings/billing-split");
}
export function updateBillingSplit(steps: BillingSplitStep[]): Promise<{ steps: BillingSplitStep[] }> {
  return apiFetch("/api/settings/billing-split", { method: "PATCH", body: JSON.stringify({ steps }) });
}

export function fetchBudgetModelRate(): Promise<{ backupHourlyRate: number }> {
  return apiFetch("/api/settings/budget-model-rate");
}
export function updateBudgetModelRate(backupHourlyRate: number): Promise<{ backupHourlyRate: number }> {
  return apiFetch("/api/settings/budget-model-rate", { method: "PATCH", body: JSON.stringify({ backupHourlyRate }) });
}

export interface AuditLogEntryDto {
  id: string;
  at: string;
  actorName: string;
  actorPersona: string;
  action: string;
  entityType: string;
  entityId: string;
  meta: unknown;
  justification: string | null;
}
export function fetchAuditLog(): Promise<{ entries: AuditLogEntryDto[] }> {
  return apiFetch("/api/settings/audit-log");
}

// --- Checklist de production : catalogues (épaisseurs/matériaux/étapes), 21 août 2026 ---
export interface ChecklistCatalogDto {
  id: string;
  label: string;
  active: boolean;
  sortOrder: number;
}

export async function fetchChecklistThicknesses(): Promise<ChecklistCatalogDto[]> {
  return (await apiFetch<{ thicknesses: ChecklistCatalogDto[] }>("/api/settings/checklist-thicknesses")).thicknesses;
}
export async function createChecklistThickness(label: string, insertBeforeId?: string): Promise<ChecklistCatalogDto> {
  return (
    await apiFetch<{ thickness: ChecklistCatalogDto }>("/api/settings/checklist-thicknesses", { method: "POST", body: JSON.stringify({ label, insertBeforeId }) })
  ).thickness;
}
export async function updateChecklistThickness(id: string, update: { label?: string; active?: boolean }): Promise<ChecklistCatalogDto> {
  return (await apiFetch<{ thickness: ChecklistCatalogDto }>(`/api/settings/checklist-thicknesses/${id}`, { method: "PATCH", body: JSON.stringify(update) }))
    .thickness;
}

export async function fetchChecklistMaterials(): Promise<ChecklistCatalogDto[]> {
  return (await apiFetch<{ materials: ChecklistCatalogDto[] }>("/api/settings/checklist-materials")).materials;
}
export async function createChecklistMaterial(label: string, insertBeforeId?: string): Promise<ChecklistCatalogDto> {
  return (
    await apiFetch<{ material: ChecklistCatalogDto }>("/api/settings/checklist-materials", { method: "POST", body: JSON.stringify({ label, insertBeforeId }) })
  ).material;
}
export async function updateChecklistMaterial(id: string, update: { label?: string; active?: boolean }): Promise<ChecklistCatalogDto> {
  return (await apiFetch<{ material: ChecklistCatalogDto }>(`/api/settings/checklist-materials/${id}`, { method: "PATCH", body: JSON.stringify(update) }))
    .material;
}

export async function fetchChecklistSteps(): Promise<ChecklistCatalogDto[]> {
  return (await apiFetch<{ steps: ChecklistCatalogDto[] }>("/api/settings/checklist-steps")).steps;
}
export async function createChecklistStep(label: string, insertBeforeId?: string): Promise<ChecklistCatalogDto> {
  return (await apiFetch<{ step: ChecklistCatalogDto }>("/api/settings/checklist-steps", { method: "POST", body: JSON.stringify({ label, insertBeforeId }) }))
    .step;
}
export async function updateChecklistStep(id: string, update: { label?: string; active?: boolean }): Promise<ChecklistCatalogDto> {
  return (await apiFetch<{ step: ChecklistCatalogDto }>(`/api/settings/checklist-steps/${id}`, { method: "PATCH", body: JSON.stringify(update) })).step;
}

// --- Délégation d'approbation (23 août 2026) ---
export type DelegationCategory = "hours" | "purchases" | "service" | "changes";
export const DELEGATION_CATEGORY_LABELS: Record<DelegationCategory, string> = {
  hours: "Heures",
  purchases: "Achats",
  service: "Appels de service",
  changes: "Modifications structurelles",
};

export interface DelegationDto {
  id: string;
  delegateId: string;
  delegateName: string;
  grantedById: string;
  grantedByName: string;
  categories: DelegationCategory[];
  monetaryLimit: number | null;
  startDate: string;
  endDate: string;
  justification: string;
  revokedAt: string | null;
  createdAt: string;
}

export function fetchDelegations(): Promise<{ delegations: DelegationDto[] }> {
  return apiFetch("/api/settings/delegations");
}

export interface CreateDelegationInput {
  delegateId: string;
  categories: DelegationCategory[];
  monetaryLimit?: number;
  startDate: string;
  endDate: string;
  justification: string;
}
export function createDelegation(input: CreateDelegationInput): Promise<{ delegation: DelegationDto }> {
  return apiFetch("/api/settings/delegations", { method: "POST", body: JSON.stringify(input) });
}

export function revokeDelegation(id: string): Promise<void> {
  return apiFetch(`/api/settings/delegations/${id}/revoke`, { method: "PATCH" });
}

// --- Corbeille (2 septembre 2026) ---
export type TrashEntityType = "project" | "clientRequest" | "budget" | "serviceCall" | "rolling" | "timeEntry" | "errorReport" | "seaoFile";

export interface TrashItemDto {
  id: string;
  entityType: TrashEntityType;
  label: string;
  deletedAt: string;
}

export function fetchTrash(): Promise<{ items: TrashItemDto[] }> {
  return apiFetch("/api/settings/trash");
}

export function restoreTrashItem(entityType: TrashEntityType, id: string): Promise<void> {
  return apiFetch(`/api/settings/trash/${entityType}/${id}/restore`, { method: "POST" });
}
