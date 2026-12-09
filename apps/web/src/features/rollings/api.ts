import { apiFetch } from "../../lib/apiClient.js";

export {
  formatCurrency,
  previewInvoiceRequest,
  confirmInvoiceRequest,
  recordInvoicePayment,
  FINANCIAL_STATUS_LABELS,
  type InvoicePlanEntryDto,
  type InvoiceRequestPreviewDto,
  type FinancialStatus,
  type ProjectComparatifRow,
  type ApprovedTimeEntryDto,
  type PostMortemCostRow,
} from "../projects/api.js";
import type { InvoicePlanEntryDto, FinancialStatus, ProjectComparatifRow, ApprovedTimeEntryDto, PostMortemCostRow } from "../projects/api.js";

export interface RollingListItemDto {
  id: string;
  rollingNumber: string;
  contactName: string;
  company: string | null;
  status: string;
  sold?: number;
  fulfillmentMode: string | null;
  fulfillmentStatus: string | null;
  createdAt: string;
}

export function fetchRollings(): Promise<{ rollings: RollingListItemDto[] }> {
  return apiFetch("/api/rollings");
}

export interface RollingDetailDto {
  id: string;
  rollingNumber: string;
  contactId: string;
  contactName: string;
  company: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  status: string;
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
  grossMargin?: number;
  grossMarginPct?: number;
  targetMarginPct?: number | null;
  financialStatus?: FinancialStatus;
  progressionPct?: number;
  comparatif: ProjectComparatifRow[];
  productionCompleted: boolean;
  fulfillmentMode: string | null;
  fulfillmentStatus: string | null;
  fulfillmentAddress: string | null;
  fulfillmentDriverId: string | null;
  fulfillmentDriverName: string | null;
  fulfillmentScheduled: string | null;
  fulfillmentConfirmationNote: string | null;
  billingReady: boolean;
  archivedAt: string | null;
  deletedAt: string | null;
  /** Planification Gantt (31 août 2026) — voir gantt-schedule.ts, ROLLING_PRIORITY_BONUS. */
  priority: number;
  dueDate: string | null;
  enteredGanttAt: string | null;
  /** Dossier Google Drive (8 décembre 2026) — voir RollingDocuments.tsx. */
  driveFolderStatus: string;
  driveFolderUrl: string | null;
  driveFolderError: string | null;
}

export function fetchRollingDetail(id: string): Promise<{ rolling: RollingDetailDto }> {
  return apiFetch(`/api/rollings/${id}`);
}

export interface NewRollingContactInput {
  contactName: string;
  company?: string;
  contactRole?: string;
  phone?: string;
  email?: string;
}

/** clientRequestId (31 août 2026) — conversion directe depuis une demande client, voir ClientRequestOptionsMenu.tsx. */
export function createRollingDirect(newContact: NewRollingContactInput, clientRequestId?: string): Promise<{ rolling: { id: string } }> {
  return apiFetch("/api/rollings", { method: "POST", body: JSON.stringify({ newContact, clientRequestId }) });
}

export function updateRollingSold(id: string, sold: number): Promise<void> {
  return apiFetch(`/api/rollings/${id}/sold`, { method: "PATCH", body: JSON.stringify({ sold }) });
}

export function fetchRollingInvoicePlan(id: string): Promise<{ plan: InvoicePlanEntryDto[] }> {
  return apiFetch(`/api/rollings/${id}/invoice-plan`);
}

export function markRollingProductionComplete(id: string): Promise<void> {
  return apiFetch(`/api/rollings/${id}/production-complete`, { method: "POST" });
}

export interface ChooseRollingFulfillmentInput {
  mode: "warehouse" | "manual" | "pickup";
  driverId?: string | null;
  address?: string;
  scheduled?: string | null;
}

export function chooseRollingFulfillmentMode(id: string, input: ChooseRollingFulfillmentInput): Promise<void> {
  return apiFetch(`/api/rollings/${id}/fulfillment-mode`, { method: "POST", body: JSON.stringify(input) });
}

export function confirmRollingFulfillment(id: string, note?: string): Promise<void> {
  return apiFetch(`/api/rollings/${id}/fulfillment-confirm`, { method: "POST", body: JSON.stringify({ note }) });
}

export interface RollingPostMortemDto {
  id: string;
  rollingNumber: string;
  contactName: string;
  company: string | null;
  plannedHours: number;
  actualHours: number;
  comparatif: ProjectComparatifRow[];
  sold?: number;
  plannedPurchases?: number;
  actualPurchases?: number;
  grossMargin?: number;
  grossMarginPct?: number;
  financialStatus?: FinancialStatus;
  costBreakdown?: PostMortemCostRow[];
  postMortemDepassements: string | null;
  postMortemAmeliorations: string | null;
  postMortemRecommandation: string | null;
}

export function fetchRollingPostMortem(id: string): Promise<{ postMortem: RollingPostMortemDto }> {
  return apiFetch(`/api/rollings/${id}/post-mortem`);
}

export interface UpdateRollingPostMortemInput {
  depassements?: string;
  ameliorations?: string;
  recommandation?: string;
}

export function updateRollingPostMortem(id: string, input: UpdateRollingPostMortemInput): Promise<void> {
  return apiFetch(`/api/rollings/${id}/post-mortem`, { method: "PATCH", body: JSON.stringify(input) });
}

export function fetchApprovedRollingTimeEntries(id: string): Promise<{ entries: ApprovedTimeEntryDto[] }> {
  return apiFetch(`/api/rollings/${id}/approved-hours`);
}

export function setRollingArchived(id: string, archived: boolean): Promise<void> {
  return apiFetch(`/api/rollings/${id}/archived`, { method: "PATCH", body: JSON.stringify({ archived }) });
}

/** Marquer/démarquer manuellement un roulement comme terminé — réversible (19 octobre 2026). */
export function setRollingCompleted(id: string, completed: boolean): Promise<void> {
  return apiFetch(`/api/rollings/${id}/completed`, { method: "PATCH", body: JSON.stringify({ completed }) });
}

export function deleteRolling(id: string): Promise<void> {
  return apiFetch(`/api/rollings/${id}`, { method: "DELETE" });
}

/** Suppression PERMANENTE (purge, 17 novembre 2026) — jamais restaurable, voir PurgeConfirmModal.tsx. */
export function purgeRolling(id: string): Promise<void> {
  return apiFetch(`/api/rollings/${id}/purge`, { method: "POST" });
}

/** Démarré depuis le Budgétaire (voir BudgetDetail.tsx) — route sur /api/budgets, pas /api/rollings (même patron que convertBudgetToProject). */
export function convertBudgetToRolling(budgetId: string): Promise<{ id: string }> {
  return apiFetch(`/api/budgets/${budgetId}/convert-to-rolling`, { method: "POST" });
}

/** Section Documents (17 novembre 2026) — même forme que ProjectDocumentDto, mirror projects/documents.ts. */
export interface RollingDocumentDto {
  id: string;
  fileName: string;
  fileSize: number;
  uploadedByName: string;
  uploadedAt: string;
}

export function fetchRollingDocuments(rollingId: string): Promise<{ documents: RollingDocumentDto[] }> {
  return apiFetch(`/api/rollings/${rollingId}/documents`);
}

export function fetchRollingDocumentDownloadUrl(documentId: string): Promise<{ url: string }> {
  return apiFetch(`/api/rollings/documents/${documentId}/download-url`);
}

export function retryRollingDriveFolder(rollingId: string): Promise<{ driveFolderStatus: string }> {
  return apiFetch(`/api/rollings/${rollingId}/drive-folder/retry`, { method: "POST" });
}
