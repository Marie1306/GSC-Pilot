import { useQuery } from "@tanstack/react-query";
import { canManageSeao } from "@gsc-pilot/business-rules";
import { useAuth } from "../../lib/auth/useAuth.js";
import { formatCalendarDate } from "../../lib/date.js";
import { fetchSeaoFiles, SEAO_STATUS_LABELS, type SeaoFileListItemDto } from "./api.js";

interface SeaoListProps {
  onOpen: (id: string) => void;
  onCreate: () => void;
}

// Statuts actifs (go/no-go pas encore décidé, ou soumission en cours) —
// tout le reste (non_soumissionne/gagne/perdu) est une issue décidée, donc
// "clos", peu importe laquelle (voir decideSeaoGoNoGo/decideSeaoOutcome,
// seao/service.ts). Démarcation demandée par l'utilisatrice le 2 décembre
// 2026 (capture d'écran, cartes mélangées) — même patron actifs/clos que
// RollingsPage.tsx/ExternalSaleList.tsx, confirmé par question explicite
// que "Clos" regroupe les 3 statuts décidés plutôt que de n'isoler que
// "Non soumissionné" (Gagné/Perdu auraient été trompeurs mélangés à "En
// cours" — un dossier gagné ou perdu a bel et bien été soumissionné).
const ACTIVE_STATUSES = new Set(["a_l_etude", "en_soumission"]);

function badgeClassFor(status: string): string {
  if (status === "gagne") return "badge-conforme";
  if (status === "perdu") return "badge-critical";
  return "badge-neutral";
}

function SeaoCardGrid({ rows, onOpen }: { rows: SeaoFileListItemDto[]; onOpen: (id: string) => void }) {
  return (
    <div className="project-card-grid">
      {rows.map((row) => (
        <div key={row.id} className="project-card" onClick={() => onOpen(row.id)}>
          <div className="project-card-header">
            <span className="project-card-number">{row.displayId}</span>
            <span className={`badge-pill ${badgeClassFor(row.status)}`}>{SEAO_STATUS_LABELS[row.status] ?? row.status}</span>
          </div>
          <div className="project-card-name">{row.company ?? row.contactName}</div>
          <div className="project-card-sub">{row.title ?? "—"}</div>

          <div className="project-card-stats">
            <div className="stat-tile">
              <span className="stat-tile-label">Échéance</span>
              <span className="stat-tile-value">{row.submissionDeadline ? formatCalendarDate(row.submissionDeadline) : "—"}</span>
            </div>
            <div className="stat-tile">
              <span className="stat-tile-label">Documents</span>
              <span className="stat-tile-value">{row.hasDocuments ? "Déposés" : "Aucun"}</span>
            </div>
          </div>

          <div className="project-card-footer">
            <span />
            <span className="project-card-open">Ouvrir ›</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Liste des dossiers SEAO (16 septembre 2026) — même patron que
 * ExternalSaleList.tsx. Séparée en 2 sections le 2 décembre 2026 — voir
 * ACTIVE_STATUSES ci-dessus.
 */
export function SeaoList({ onOpen, onCreate }: SeaoListProps) {
  const { employee } = useAuth();
  const listQuery = useQuery({ queryKey: ["seao-files"], queryFn: fetchSeaoFiles });
  const rows = listQuery.data?.seaoFiles ?? [];
  const activeRows = rows.filter((row) => ACTIVE_STATUSES.has(row.status));
  const closedRows = rows.filter((row) => !ACTIVE_STATUSES.has(row.status));

  return (
    <div>
      <div className="card" style={{ marginTop: 20 }}>
        <div className="card-band-header">
          <h3>SEAO — Appels d'offres</h3>
          {employee && canManageSeao(employee.persona) && (
            <button type="button" className="btn" onClick={onCreate}>
              + Nouveau dossier
            </button>
          )}
        </div>
        {activeRows.length === 0 && <p style={{ color: "var(--gsc-color-muted)", fontSize: 13 }}>Aucun dossier SEAO en cours.</p>}
        {activeRows.length > 0 && <SeaoCardGrid rows={activeRows} onOpen={onOpen} />}
      </div>

      {closedRows.length > 0 && (
        <div className="card" style={{ marginTop: 20 }}>
          <div className="card-band-header">
            <h3>Appels d'offres clos</h3>
          </div>
          <SeaoCardGrid rows={closedRows} onOpen={onOpen} />
        </div>
      )}
    </div>
  );
}
