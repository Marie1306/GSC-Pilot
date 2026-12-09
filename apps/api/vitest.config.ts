import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    env: {
      // Valeurs fictices — suffisantes pour construire l'app et tester le
      // routage/l'autorisation sans dépendre d'une vraie base ou d'un vrai
      // projet Supabase (aucune route testée ici ne les contacte pour vrai).
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/gscpilot_test",
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      CORS_ORIGIN: "http://localhost:5173",
      APP_URL: "http://localhost:5173",
      // Modules SEAO / Boîte à outils (16 septembre 2026) — même raison que
      // les autres valeurs ci-dessus : aucune route testée ici n'appelle
      // vraiment l'API Anthropic.
      ANTHROPIC_API_KEY: "test-anthropic-key",
      // Automatisation Google Drive (8 décembre 2026) — même raison que les
      // autres valeurs ci-dessus : aucune route testée ici n'appelle
      // vraiment l'API Drive. Forme JSON minimale valide d'une clé de
      // compte de service, pour que parseServiceAccountKey()/JWT() ne
      // lèvent jamais au chargement du module.
      GOOGLE_DRIVE_SERVICE_ACCOUNT_KEY:
        '{"client_email":"test@test.iam.gserviceaccount.com","private_key":"-----BEGIN PRIVATE KEY-----\\nFAKE\\n-----END PRIVATE KEY-----\\n"}',
    },
  },
});
