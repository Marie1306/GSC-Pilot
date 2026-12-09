import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchGoogleDriveSettings, updateGoogleDriveSettings, type GoogleDriveSettingsDto } from "./api.js";

const EMPTY: GoogleDriveSettingsDto = {
  driveTemplateFolderId: "",
  driveParentFolderId: "",
};

/**
 * Google Drive (automatisation 8 décembre 2026) — copie du dossier modèle
 * à la création d'un Projet/Roulement, voir
 * apps/api/src/lib/googleDrive/service.ts. Vide par défaut, jamais une
 * valeur devinée — Marie saisit elle-même les deux identifiants une fois
 * le compte de service configuré côté Google Cloud/Render (voir CLAUDE.md
 * pour les étapes manuelles).
 */
export function GoogleDriveSettingsCard() {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({ queryKey: ["google-drive-settings"], queryFn: fetchGoogleDriveSettings });
  const [draft, setDraft] = useState<GoogleDriveSettingsDto | null>(null);

  const current = draft ?? settingsQuery.data?.googleDrive ?? EMPTY;

  function set<K extends keyof GoogleDriveSettingsDto>(key: K, value: string) {
    setDraft({ ...current, [key]: value });
  }

  const saveMutation = useMutation({
    mutationFn: () => updateGoogleDriveSettings(current),
    onSuccess: () => {
      setDraft(null);
      void queryClient.invalidateQueries({ queryKey: ["google-drive-settings"] });
    },
  });

  return (
    <div className="card" style={{ marginTop: 20 }}>
      <div className="card-band-header">
        <div>
          <h3>Google Drive</h3>
          <p className="modal-subtitle">
            À la création d'un Projet ou d'un Roulement, le contenu du dossier modèle est copié automatiquement dans le dossier parent, sous un
            nouveau dossier nommé pour ce dossier — voir la section Documents. Les deux identifiants ci-dessous se trouvent dans l'URL du
            navigateur, juste après « /folders/ », quand ce dossier est ouvert dans Google Drive.
          </p>
        </div>
      </div>

      <div className="form-grid">
        <div className="field field-full">
          <label>Identifiant du dossier modèle</label>
          <input type="text" value={current.driveTemplateFolderId ?? ""} onChange={(e) => set("driveTemplateFolderId", e.target.value)} />
        </div>
        <div className="field field-full">
          <label>Identifiant du dossier parent (destination)</label>
          <input type="text" value={current.driveParentFolderId ?? ""} onChange={(e) => set("driveParentFolderId", e.target.value)} />
        </div>
      </div>

      <button type="button" className="btn" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
        {saveMutation.isPending ? "…" : "Enregistrer les identifiants Google Drive"}
      </button>
    </div>
  );
}
