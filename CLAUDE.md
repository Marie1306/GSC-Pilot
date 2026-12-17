# GSC Pilot — notes pour les prochaines sessions

Outil de gestion interne pour l'atelier de GSC Automation (demandes clients →
budgétaire → projets → Gantt/sous-assemblages → punch d'heures → achats →
suivi de facturation → livraisons → appels de service → contacts/rapports),
5 rôles avec des permissions précises sur presque chaque action.

## Sources de vérité — toujours consulter avant de deviner une règle

- `docs/handoff/02-specification-metier/GSC_Pilot_Specification_confirmee.md`
  — **la** source de vérité pour toute règle métier. Si le comportement du
  code contredit ce document, le document a raison.
- `docs/handoff/01-architecture/GSC_Pilot_Architecture.md` — contraintes
  techniques/déploiement confirmées.
- `docs/handoff/04-reference-v19/` — prototype ChatGPT, **référence visuelle
  uniquement** (mise en page, libellés). Ne jamais construire par-dessus,
  contient des bugs déjà documentés et corrigés dans la spécification.
- `/root/.claude/plans/magical-finding-fog.md` (si encore présent dans cette
  session) ou l'historique de conversation — le plan de fondation d'origine
  (Phase 1 + Phase 2) et les décisions confirmées avec l'utilisateur.

## Piège de nommage des rôles — important

`packages/business-rules/src/roles.ts` (porté de `roles.js`, 60 tests
vérifiés) nomme ses valeurs `owner`/`admin`/`boss`/`member`/`warehouse`.
**`"owner"` désigne la Direction, PAS le propriétaire de l'entreprise.**
`"boss"` désigne le vrai Propriétaire (Propriétaire de GSC Automation).
Ces valeurs sont gardées telles quelles dans toute la base de données et le
code (`Employee.persona`) parce que `roles.js` est déjà testé et ne doit
jamais être modifié — mais ne jamais assumer que `persona === "owner"`
signifie "le propriétaire". Toujours vérifier ce fichier avant d'écrire une
nouvelle vérification de permission plutôt que de deviner.

## Piège de nommage — Assemblage vs Sous-assemblage (module Subassembly)

Depuis le 31 août 2026 (demande explicite de l'utilisatrice), le module où
le Propriétaire (Marc, seul designer/conception) déclare une unité prête
s'affiche **« Assemblage »** dans l'interface (`ProjectSubassemblies.tsx`,
Centre d'actions). **Rien n'a changé en interne** : le modèle Prisma reste
`Subassembly`, le fichier reste `subassembly.ts`/`subassemblies/`, les
fonctions restent `declareSubassemblyReady`/`markPartsListReady`/etc. — même
principe que le piège owner/boss ci-dessus, ne jamais renommer le code pour
suivre un renommage d'affichage.

Deux confusions à éviter, toutes les deux déjà soulevées et tranchées avec
l'utilisatrice :
- **`declareAssemblyReady` (Direction) ≠ la déclaration de Marc.** C'est un
  geste séparé et déjà existant, sans lien de nommage voulu : Direction
  déclare que la tâche PHYSIQUE d'assemblage (une catégorie d'heures parmi
  d'autres) peut démarrer dans le Gantt, après la liste de pièces. Marie a
  choisi explicitement de garder ce texte tel quel (« Déclarer l'assemblage
  prêt », option B) plutôt que de le reformuler pour éviter la ressemblance
  avec le nouveau terme de l'unité de Marc — les deux mots coexistent dans
  la même carte à l'écran, volontairement.
- **Le module Checklist a son propre « sous-assemblage »**, un concept
  totalement différent (regroupement de pièces dans une checklist de
  production) et SANS lien avec le modèle `Subassembly` ci-dessus (confirmé
  dans le schéma). Ce terme n'a jamais été renommé et ne doit jamais
  l'être : `ChecklistProjectView.tsx`, `ChecklistItemEditModal.tsx`,
  `checklist.css`, `checklists/service.ts`.

## Règle de reuse — ne jamais réécrire les modules métier

Les 9 modules dans `packages/business-rules/src/` (portés depuis
`docs/handoff/03-modules-v01/*.js`) encodent des règles métier déjà
vérifiées avec de vrais chiffres. Le port vers TypeScript n'a ajouté que des
types — **aucune ligne de logique n'a changé**. Toute nouvelle fonctionnalité
qui a besoin d'une de ces règles doit importer la fonction existante, jamais
la réimplémenter. Si une règle semble manquante ou ambiguë, consulter la
spécification (section précédente) — ne jamais deviner une valeur non
confirmée, c'est le principe qui a guidé tout ce projet depuis le début.

## Ordre de priorité confirmé : fonctionnalité avant peaufinage visuel

Confirmé avec l'utilisatrice le 12 août 2026 : chaque nouvel écran utilise
déjà les vrais jetons de conception (couleur de marque, police, boutons,
cartes — voir `packages/shared/src/design-tokens.ts`), et le plan était de
construire la fonctionnalité réelle de tous les modules d'abord, puis
faire une passe visuelle dédiée écran par écran une fois les règles
stabilisées — pour ne pas refaire le visuel à chaque ajustement de règle
métier pendant la construction.

**Mise à jour du 28 août 2026, confirmée avec l'utilisatrice** : la passe
visuelle est maintenant considérée à ~95 % complète (faite au fil de la
construction — thème sombre, bandeaux d'en-tête, tiroirs latéraux,
plusieurs itérations déjà visibles dans l'historique de commits — jamais
une seule passe séparée massive comme envisagé initialement). Ce qui reste
du visuel se rattrape au cas par cas via les tests réels de l'utilisatrice
(même mécanisme que les corrections fonctionnelles) plutôt que via une
passe dédiée à part — ne pas assumer qu'une grosse passe visuelle reste à
faire, mais rester attentif aux rapports ponctuels comme n'importe quel
autre bug.

## Commandes utiles

```
npm install          # à la racine, installe tout le monorepo
npm run dev           # api + web en parallèle
npm test              # tous les tests (Vitest), toutes les workspaces
npm run typecheck     # tsc --noEmit dans chaque package/app
npm run lint
npm run db:migrate    # migration Prisma (dev) — voir apps/api/.env
npm run db:seed
```

## Stack confirmée

TypeScript de bout en bout · React + Vite (PWA installable, hors ligne
limité à 3 tâches de terrain : punch d'heures, scan QR, formulaire d'appel
de service) · Node.js/Express · PostgreSQL + Prisma (migrations) · Supabase
(base de données + authentification + stockage — projet dédié, jamais
partagé avec d'autres applications) · hébergement de l'API séparé de
Supabase sur Render (confirmé, en ligne — voir section suivante).

## État du projet Supabase réel (11 août 2026)

Le vrai projet Supabase (réf. `oczshmnsyuhpmkuvhtkz`) est provisionné :
structure complète (33 tables, migration `20260811114623_init` committée
dans `apps/api/prisma/migrations/`) + données de départ (modèle de
budgétaire, catégories d'achat, canaux de vente, réglages) + 5 comptes de
test (un par rôle, mot de passe `gsc-pilot-test-2026`, voir
`apps/api/scripts/seed.ts`) créés et liés à leurs fiches `Employee`. RLS
activée sur toutes les tables, sans politique — voir
`GSC_Pilot_Architecture.md`, section RLS, pour le raisonnement.

Cette session n'a **aucun accès réseau** au projet Supabase réel (ni HTTPS
vers cet hôte, ni Postgres brut — bloqué par le proxy sortant du bac à
sable). Le provisionnement ci-dessus a été fait en générant le SQL via une
vraie base Postgres locale au bac à sable (migration + seed réels, jamais
deviné), puis en guidant l'utilisatrice pour le coller elle-même dans
l'éditeur SQL de Supabase. Si une prochaine session doit à nouveau modifier
la structure de la base réelle, s'attendre à devoir repasser par ce même
contournement (ou vérifier si l'accès réseau a changé) plutôt que de
supposer qu'une connexion directe est possible.

## Déploiement réel — Render (11 août 2026)

L'API est déployée sur Render (service `gsc-pilot`, plan gratuit, région
Ohio) : https://gsc-pilot.onrender.com — sert aussi le build statique de
`apps/web` (même origine, voir `app.ts`). Branche déployée :
`claude/app-development-help-j8mp22` (pas encore de branche `main` sur ce
dépôt — auto-deploy Render suit cette branche pour l'instant). Connexion
de bout en bout vérifiée réellement (pas juste en tests) avec 2 des 5
comptes de test, permissions par rôle confirmées visuellement (menu
Direction complet vs menu Employé restreint).

Deux bugs réels trouvés et corrigés pendant cette vérification (déjà
committés) :
- CSP (Helmet) n'autorisait pas `connect-src` vers Supabase — bloquait
  Supabase Auth côté navigateur. Voir `app.ts`.
- `prisma generate` ne tournait jamais sur un clone/déploiement frais
  (sortie gitignored, aucun hook) — `postinstall` ajouté dans
  `apps/api/package.json`.

Le plan gratuit de Render s'endort après 15 min d'inactivité (~30-60s de
réveil) — acceptable pour l'instant, à passer au plan payant (~7$/mois)
avant un usage quotidien réel par l'équipe (surtout le punch d'heures).

Le mot de passe de la base de données et `SUPABASE_SERVICE_ROLE_KEY` ont
été régénérés après le dépannage (les valeurs d'origine étaient apparues
en clair dans la conversation) — les valeurs actuelles ne sont documentées
nulle part, seulement dans Render (Environment) et Supabase.

## Lancement réel — ménage, comptes réels, plans payants (2 septembre 2026)

Confirmé avec l'utilisatrice : Render passé au plan payant (Starter,
~7$/mois) et Supabase passé au plan Pro (~25$/mois, choisi spécifiquement
pour les sauvegardes quotidiennes — le plan gratuit de Supabase n'en offre
aucune, contrairement à ce qu'on pouvait supposer). Ménage complet de la
base réelle effectué (script SQL vérifié contre une copie locale avant
livraison) : toutes les données opérationnelles effacées, configuration et
compteurs de numérotation remis à zéro, les 5 comptes de test supprimés et
remplacés par le vrai compte de l'utilisatrice (persona `owner`/Direction).

**Bogue réel trouvé et corrigé en essayant d'inviter le premier vrai
employé (Administration)** : le lien d'invitation Supabase
(`inviteUserByEmail`, `employees/service.ts`) redirigeait vers `localhost`
— le "Site URL" du projet Supabase était resté configuré pour le
développement local, jamais mis à jour après le déploiement sur Render.
Pire : même une fois cette redirection corrigée, **l'application n'avait
aucune page pour qu'un employé invité définisse son mot de passe** — le
flux d'invitation avait été construit côté serveur (envoi réel de
l'invitation, confirmé dans le plan de fondation d'origine) mais jamais
complété côté client. Corrigé :
- `apps/api/src/env.ts` : nouvelle variable `APP_URL` (URL publique de
  l'application), utilisée dans `createEmployee` pour passer un
  `redirectTo` explicite à `inviteUserByEmail` au lieu de dépendre du Site
  URL du projet Supabase.
- `apps/web/src/features/auth/AcceptInvitePage.tsx` (nouvelle page, route
  `/accepter-invitation`, hors `RequireRole` — même patron que
  `/connexion`) : reçoit la session Supabase établie automatiquement par
  le jeton dans l'URL, fait définir le mot de passe
  (`supabase.auth.updateUser`), puis redirige vers `/`.
- `apps/web/src/lib/auth/AuthProvider.tsx` : écoute l'événement
  `PASSWORD_RECOVERY` de Supabase et redirige vers `/accepter-invitation`
  peu importe la page courante — nécessaire parce que le bouton "Send
  password recovery" du tableau de bord Supabase (utilisé par Direction
  pour renvoyer une invitation cassée à un employé déjà créé, puisque
  `createEmployee` refuse un courriel en double) redirige toujours vers le
  Site URL du projet (donc `/`), jamais vers une route précise.

**Reste à faire côté Supabase/Render (pas quelque chose que cette session
peut faire — aucun accès réseau à ces tableaux de bord)** : l'utilisatrice
doit (1) mettre à jour le "Site URL" dans Supabase → Authentication → URL
Configuration pour qu'il pointe vers `https://gsc-pilot.onrender.com`
(sinon d'autres flux Supabase non couverts par `redirectTo` explicite,
s'il y en a un jour, retomberaient sur le même bogue), et (2) ajouter la
variable d'environnement `APP_URL=https://gsc-pilot.onrender.com` dans
Render (Environment) — sans quoi le déploiement actuel échouera au
démarrage (`env.ts` exige `APP_URL`, `process.exit(1)` si absente). Si une
prochaine session reprend ce chantier, vérifier d'abord si Marie a
confirmé avoir fait ces deux réglages avant de supposer que l'invitation
fonctionne de bout en bout.

**Service SMTP par défaut de Supabase insuffisant en usage réel** :
plafond très bas (quelques courriels/heure, prévu pour tester un projet,
jamais pour un usage réel) — atteint dès la deuxième invitation envoyée le
même jour. Marie configure un fournisseur SMTP dédié (Resend, domaine
`gscautomation.com` — vérification DNS en cours via IciMedia, l'hébergeur
du site web de l'entreprise) plutôt qu'Outlook/Microsoft 365, dont
l'authentification SMTP est bloquée tenant-wide par les "paramètres de
sécurité par défaut" de Microsoft (legacy auth désactivée globalement,
pas seulement au niveau d'une boîte courriel précise).

**Mise à jour du 17 novembre 2026** : n'est plus nécessaire, confirmé par
Marie — ce fournisseur SMTP dédié visait surtout le pic de création des
comptes employés en tout début de lancement, pas l'usage courant. Ne
plus proposer ce chantier tant qu'elle ne rapporte pas un nouveau blocage
d'envoi de courriel.

**Deux bogues réels trouvés le 2 septembre 2026, lors des tout premiers
vrais dossiers créés par l'utilisatrice** (déjà corrigés) :
- Les fenêtres contextuelles (`.modal-backdrop`) se fermaient au clic à
  l'extérieur — perte de saisie en cours rapportée sur l'éditeur de cycle
  de facturation (`ProjectInvoicePlan.tsx`). Retiré sur les 19 modales
  concernées à travers l'application — seuls le bouton "×" et "Annuler"
  ferment désormais une fenêtre contextuelle.
- **Paiement de facture enregistré en double** : `InvoiceActionDrawer.tsx`
  (ouvert depuis le Centre d'actions) était une copie devenue obsolète
  d'`InvoiceDetailDrawer.tsx` (module Facturation) — ne se fermait jamais
  après un paiement réussi ET ne réinitialisait jamais le montant saisi,
  permettant à un deuxième clic de soumettre le même versement une
  deuxième fois (`recordInvoicePayment` additionne toujours, jamais un
  remplacement). Administration a ainsi doublé un paiement réel.
  `InvoiceActionDrawer.tsx` supprimé, `ActionCenterPage.tsx` utilise
  maintenant `InvoiceDetailDrawer.tsx` (déjà correct depuis le 31 août
  2026) — jamais deux logiques de facturation en parallèle, comme prévu à
  l'origine mais pas respecté depuis. Nouvelle fonction
  `correctInvoicePaidAmount` (REMPLACE `paidAmount`, contrairement à
  `recordInvoicePayment` qui l'additionne) + bouton "Corriger le montant
  payé" dans `InvoiceDetailDrawer.tsx`, pour corriger ce genre d'erreur
  sans passer par du SQL — Marie doit s'en servir elle-même pour corriger
  le paiement réellement doublé dans sa base de production.

**Trois problèmes réels trouvés le 2 septembre 2026, lors d'un test de
suppression de projet** (déjà corrigés) — signalés ensemble par
l'utilisatrice après avoir créé le projet 2422, l'avoir supprimé pour
tester le mode budgétaire, puis avoir tenté de le recréer :
- **Aucune corbeille n'existait dans Paramètres**, alors qu'elle
  l'attendait. En fait déjà annoncé dans le code lui-même : chaque
  commentaire `deletedAt` du schéma (Project/Budget/ClientRequest/
  ServiceCall/Rolling/TimeEntry) dit explicitement que l'écran de
  restauration "attend le module Paramètres complet (confirmé, hors de
  cette phase)" — jamais construit depuis. Nouveau fichier
  `apps/api/src/modules/settings/trash.ts` (`listTrash`/
  `restoreTrashItem`, même patron que `auditLog.ts` : lecture seule +
  une action, monté sur `settingsRouter` donc Direction seulement comme
  tout le reste de Paramètres) couvrant les 7 modèles avec `deletedAt`
  (Project/ClientRequest/Budget/ServiceCall/Rolling/TimeEntry/
  ErrorReport) + nouvelle carte `TrashCard.tsx` dans Paramètres (liste +
  bouton "Restaurer" par élément, même style qu'`AuditLogCard.tsx`).
  Restaurer ne fait QUE remettre `deletedAt` à `null` — ça n'annule pas
  les effets de bord d'une suppression (le seul cas réel :
  `deleteBudget` décroche aussi la demande client liée, un budgétaire
  restauré ne se rattache pas automatiquement).
- **Un projet supprimé restait sélectionnable dans le formulaire de
  demande d'achat** (`PurchaseRequestForm.tsx`) : la route `GET
  /api/projects` (`apps/api/src/modules/projects/routes.ts`, celle qui
  peuple ce sélecteur — pas `listProjectOptions`/`listProjects`, qui
  filtraient déjà correctement mais ne sont jamais atteintes pour ce
  chemin précis, `projectsRouter` étant monté avant `timeEntriesRouter`
  dans `app.ts` avec la même route `GET /projects`) ne filtrait que
  `closedAt`/`warrantyEndsAt`, jamais `deletedAt`. Ajouté.
- **Le numéro d'un projet supprimé restait bloqué pour toujours**,
  empêchant sa réutilisation même après suppression — le vrai numéro
  physique du projet recréé par Marie (2422) ne correspondait donc plus
  à son numéro dans l'application (forcée à 2423). Double cause : (1)
  `convertBudgetToProject`/`createProjectDirect`
  (`apps/api/src/modules/projects/service.ts`) vérifiaient l'unicité via
  `findUnique` sans exclure les projets supprimés ; (2)
  `Project.projectNumber` avait `@unique` en base — même en corrigeant
  (1), l'insertion aurait échoué au niveau DB. Retiré `@unique` du schéma
  (migration additive `20260902171209_project_number_not_unique` — DROP
  INDEX seulement, jamais destructif) ; unicité maintenant vérifiée en
  code UNIQUEMENT parmi les projets non supprimés (`findFirst({
  deletedAt: null })`). `restoreTrashItem` bloque elle-même la
  restauration d'un projet si un AUTRE projet actif a depuis pris son
  numéro (409, message explicite) — cas réel maintenant possible avec la
  contrainte DB retirée.

  Les 3 correctifs vérifiés contre Postgres local avant livraison
  (scripts jetables, supprimés après usage) : création → suppression →
  disparition du sélecteur d'achats → réutilisation du numéro par un
  nouveau projet → apparition dans la corbeille → restauration bloquée
  tant que le numéro est repris → restauration réussie une fois le
  conflit levé.

  **Fait par Marie le 2 septembre 2026, confirmé** — les deux étapes
  manuelles côté Supabase (cette session n'a aucun accès réseau à
  Supabase ni à Render, donc jamais faisable directement) :
  ```sql
  DROP INDEX "Project_projectNumber_key";
  ```
  puis, après vérification, la correction des données réelles
  (2422/2423) :
  ```sql
  DELETE FROM "Project" WHERE "projectNumber" = '2422' AND "deletedAt" IS NOT NULL;
  UPDATE "Project" SET "projectNumber" = '2422' WHERE "projectNumber" = '2423' AND "deletedAt" IS NULL;
  ```
  Résultat vérifié par Marie (capture d'écran d'un SELECT) : un seul
  projet numéroté 2422 (« Chutes Buanderies »), actif, plus aucune trace
  du 2423 — exactement l'état attendu. Les deux requêtes ont été collées
  l'une après l'autre sans relire la consigne intermédiaire (vérifier la
  corbeille avant la deuxième), mais le scénario réel correspondait
  exactement à ce qui avait été vérifié en local, donc aucun dégât.

**Déploiement Render cassé juste après le correctif ci-dessus (2 septembre
2026, corrigé)** : `npm run build` local passait pourtant au vert avant le
push. Cause réelle : `apps/api/scripts/seed.ts` avait lui aussi un
`prisma.project.findUnique({ where: { projectNumber } })` (grep initial
limité à `apps/api/src`, jamais étendu à `scripts/`) — cassé par le retrait
de `@unique` sur `Project.projectNumber`. Invisible localement parce que le
Prisma Client déjà généré dans `node_modules` reflétait encore l'ancien
schéma (généré une seule fois en début de session, jamais reconstruit
depuis un clone propre) ; Render, lui, régénère toujours le client à neuf
(`postinstall`) à chaque déploiement, donc l'a détecté immédiatement.
Corrigé (`findFirst({ projectNumber, deletedAt: null })`, même patron que
`service.ts`) et **revérifié en clonant le dépôt dans un dossier propre
puis `npm ci && npm run build`** — jamais juste `npm run build` dans le
sandbox déjà utilisé toute la session, qui peut cacher exactement ce genre
d'écart. À refaire pour toute future modification du schéma Prisma qui
retire ou change un champ utilisé ailleurs.

## Achats — Administration ajoutée en permanence (2 septembre 2026)

Demande explicite de l'utilisatrice : « qui reçoit les demandes d'achats ?
Seulement Direction ? Il faudrait que ce soit aussi Administration. Puis
aussi pour Commande à passer, Direction et administration. » Jusqu'ici
Administration ne pouvait agir sur ces deux mécanismes que via une
délégation temporaire (`DelegationGrant`, Paramètres) — jamais en
permanence, contrairement à ce que Marie attendait.

`packages/business-rules/src/roles.ts` : `canApprovePurchaseRequest` et
`canManagePurchaseFulfillment` retournent maintenant `true` pour
`ROLES.ADMIN` sans condition, en plus du cas Direction/délégation déjà en
place (`persona === ROLES.ADMIN || actsAsDirection(...)`). Un seul point
de vérité réutilisé partout (routes.ts, actionCenter/service.ts,
PurchaseRequestList.tsx, PurchaseRequestActionDrawer.tsx) — confirmé par
grep avant modification, aucun autre endroit ne duplique cette logique.

**Portée volontairement limitée à ces deux fonctions seulement** —
`canApproveProjectPurchase` (achats affectés DIRECTEMENT à un projet,
mécanisme distinct et déjà documenté comme tel dans roles.ts) reste
Direction seulement, jamais mentionné par Marie, jamais deviné. L'escalade
de seuil au-delà du montant gelé (double autorisation du Propriétaire)
reste elle aussi inchangée : Administration comme Direction restent
insuffisantes seules au-dessus du seuil, seul le Propriétaire (`boss`)
suffit alors.

Tests étendus dans `packages/business-rules/test/roles.test.ts` (3
nouveaux cas : Administration sous le seuil / au-dessus du seuil pour
`canApprovePurchaseRequest`, Administration pour
`canManagePurchaseFulfillment`) plutôt que remplacés — aucune régression
sur le comportement Direction/Propriétaire/délégation déjà couvert.

## Achats réels — montants négatifs pour les crédits de retour (2 septembre 2026)

Demande explicite de l'utilisatrice (screenshot à l'appui, "Ajouter un
achat" sur un projet) : les crédits reçus au retour d'une commande
doivent pouvoir être saisis en négatif dans les Achats réels
(`ProjectPurchaseEntry`) — jusqu'ici bloqué à trois niveaux différents,
tous corrigés ensemble :
- Backend (`apps/api/src/modules/purchases/routes.ts`) : les deux zod
  `amount: z.number().positive(...)` (création + correction du montant,
  routes partagées entre achats de projet ET de roulement — même schéma,
  même service `updateProjectPurchaseEntryAmount`) remplacés par un seul
  `purchaseEntryAmountSchema` réutilisé aux deux endroits, qui rejette
  seulement zéro (`refine((v) => v !== 0)`), jamais les négatifs.
- Frontend (`ProjectPurchaseEntries.tsx` ET `RollingPurchaseEntries.tsx`
  — même mécanisme dupliqué, corrigé aux deux endroits) : `min={0}`
  retiré des champs montant (création + correction inline), et le calcul
  `canCreate`/`disabled` du bouton passe de `amount > 0` à une nouvelle
  fonction locale `isValidAmount` (`Number.isFinite(amount) && amount !== 0`)
  — le `> 0` original bloquait silencieusement tout négatif malgré la
  saisie possible dans le champ.
- Aucun changement nécessaire à `projectPurchasesActual`/
  `rollingPurchasesActual` (purchases/service.ts) : simple `_sum`
  Postgres, un montant négatif réduit déjà correctement le total —
  vérifié contre Postgres local (création d'un achat positif + un
  crédit négatif sur le même projet, total = somme exacte attendue,
  script jetable supprimé après usage). Aucune contrainte DB (`CHECK`)
  ne bloquait non plus — confirmé par grep sur les migrations avant de
  toucher au schéma.

## Livraisons — déployé aussi pour Employé (2 septembre 2026)

Demande explicite de l'utilisatrice : « il faudrait aussi le déployer
pour les employés » — jusqu'ici `canAccessDeliveries` (roles.ts) excluait
Employé (`persona !== ROLES.MEMBER`), seul le reste de l'équipe y avait
accès. En creusant : le sélecteur de livreur (`ProjectFulfillment.tsx`/
`RollingDetail.tsx`, libellé "Magasinier") appelait déjà
`listPunchableEmployees` — TOUS les employés actifs, jamais filtré par
persona — donc Direction pouvait déjà assigner un Employé comme livreur
sans que celui-ci puisse ensuite voir ni confirmer sa propre livraison,
un vrai trou fonctionnel déjà latent avant même la demande de Marie.

- `canAccessDeliveries` retourne maintenant `true` pour tous les rôles.
- `listDeliveries` (deliveries/service.ts) : le filtre "ne voit que ses
  propres livraisons assignées" (déjà en place pour Magasinier) étendu à
  Employé (`OWN_DELIVERIES_ONLY = ["warehouse", "member"]`) —
  Direction/Administration/Propriétaire gardent la vue d'ensemble,
  jamais changé.
- Libellé "Magasinier" renommé en "Livreur" partout où il désigne ce
  champ (`ProjectFulfillment.tsx`, `RollingDetail.tsx`,
  `FulfillmentPage.tsx`, `DeliveryDetail.tsx`, `DeliveryExportView.tsx`)
  — devenu inexact maintenant qu'un Employé peut aussi y être assigné.
  Les usages de "Magasinier" comme nom de rôle ailleurs dans
  l'application (sélecteur de persona, délégation, etc.) restent
  inchangés, aucun lien avec ce champ.
- Vérifié contre Postgres local (script jetable, supprimé après usage) :
  deux projets avec deux livreurs Employé différents assignés — chaque
  Employé ne voit que sa propre livraison (1 sur 2), Direction voit les
  deux.

## Cases à cocher — couleur de marque globale (4 septembre 2026)

Rapporté sur `DelegationCard.tsx` (Paramètres) : une case à cocher
rendue en bleu par défaut du navigateur, visuellement incohérente avec
les 3 autres de la même rangée. Troisième fois que ce bogue exact est
rapporté (Checklist le 26 août 2026, Appels de service le 31 août
2026) — les deux fois précédentes avaient été corrigées par une règle
CSS locale au composant (`.checklist-grid input[type="checkbox"]`,
`.service-call-employee-checklist input[type="checkbox"]`), jamais
généralisées. Cette fois : règle globale dans `theme.css`
(`input[type="checkbox"] { width: 16px; height: 16px; accent-color:
var(--gsc-color-brand); }`), qui couvre désormais toutes les cases à
cocher de l'application (Délégation y compris) sans avoir à y repenser
à chaque nouvel écran. Les 2 règles locales devenues redondantes ont été
retirées de `checklist.css`/`serviceCalls.css` — `checklist.css` a gardé
uniquement son `display:block; margin:0 auto` (centrage dans la grille,
raison distincte et toujours nécessaire). Vérifié visuellement
(Playwright, rendu isolé de la couleur de marque réelle `#e30613`) : les
4 cases de Délégation s'affichent maintenant identiques, petites et
rouges.

## Coût réel de main-d'œuvre — corrigé pour utiliser le coût de l'employé, pas la catégorie (4 septembre 2026)

Rapporté par l'utilisatrice (captures d'écran du Post-mortem + de
Paramètres → Employés, avec exemple chiffré) : le « Coût réel » affiché
partout où un projet ou un roulement a du réel (Comparatif planifié/réel,
marge réelle) utilisait `BudgetModelRow.hourlyRate` — le taux interne de
la catégorie, LE MÊME que la planification budgétaire — au lieu du coût
réel de l'employé qui a punché. Conséquence concrète : le taux réel était
TOUJOURS identique au taux planifié (ex. Plasma toujours 116$/h peu
importe qui punch), rendant la colonne « Coût réel » incapable de
refléter qui a réellement fait le travail. Exemple confirmé par Marie :
5h de Plasma devraient coûter 359,75$ si c'est Xavier qui punch (coût
réel 71,95$/h, Paramètres → Employés) mais 538,55$ si c'est Yannick
(107,71$/h) — jamais le même montant pour les deux.

Cause trouvée dans `resolvePunchTarget`
(`apps/api/src/modules/timeEntries/service.ts`) : seule la branche
`project`/`rolling` gelait `row.hourlyRate` (BudgetModelRow) sur
`TimeEntry.costRate`, contrairement à `service`/`internal` qui gelaient
déjà `Employee.costRate`. La spécification elle-même se contredisait sur
ce point exact (comparer l'ancienne formule de marge réelle et l'ancienne
section Punch d'heures) — les deux sections corrigées et mises en
cohérence dans
`docs/handoff/02-specification-metier/GSC_Pilot_Specification_confirmee.md`.

**Corrigé** : les quatre types de punch (`project`/`rolling`/`service`/
`internal`) gèlent désormais tous `Employee.costRate` sur
`TimeEntry.costRate`. `BudgetModelRow.hourlyRate` reste utilisé
UNIQUEMENT côté PLANIFIÉ (budgets, avenants) — jamais touché, jamais pour
le réel. Comme pour tout le reste de l'application, le coût reste gelé
au moment précis du punch — confirmé explicitement par l'utilisatrice :
un changement de `Employee.costRate` aux Paramètres ne modifie jamais les
`TimeEntry` déjà enregistrées, seulement les punchs créés après le
changement. **Aucune donnée historique n'a été retouchée** — les
Post-mortem déjà produits avant ce correctif gardent leurs anciens
chiffres (gelés à l'ancien comportement, jamais recalculés après coup,
même principe que partout ailleurs dans l'application).

`actualLaborCost`, le tableau Comparatif (Projet, Post-mortem, Roulement)
et les Rapports n'ont eu besoin d'AUCUNE modification propre — ils lisent
tous `TimeEntry.costRate` déjà existant depuis un seul point de vérité
(confirmé par grep avant modification), jamais recalculé indépendamment
ailleurs.

Vérifié contre Postgres local (script jetable, supprimé après usage) :
projet direct, 2 employés à coût réel différent (28,00$/h et 26,00$/h)
punchent 5h chacun sur la même tâche (Plasma, catégorie dont le taux
planifié est 116$/h) — `TimeEntry.costRate` gelé correspond bien à
chaque employé (jamais au taux de catégorie), et `grossMargin` du projet
reflète exactement 5×28+5×26 = 270,00$ de coût réel de main-d'œuvre
(jamais 5×116×2 = 1160,00$, l'ancien calcul erroné).

### Tentative de "recalcul en direct" essayée puis annulée le jour même — corrigée par une correction ponctuelle des données à la place

Juste après le correctif ci-dessus, l'utilisatrice a d'abord demandé une
exception pour que ses données déjà punchées soient fiables tout de
suite. Une première interprétation (confirmée par une question à choix
explicite, mais basée sur une mauvaise lecture de sa part de l'option
choisie) a fait recalculer `computeProjectFinancials`/
`getApprovedTimeEntries` EN DIRECT avec le taux ACTUEL de l'employé au
lieu du `TimeEntry.costRate` gelé — commit fait, PUSHÉ, donc brièvement
en ligne sur Render. Symptôme réel observé par l'utilisatrice sur un
vrai projet (2422) : la marge réelle affichée sur la carte de liste
(22,03 %, statut Critique) ne correspondait plus à celle de l'écran
détail/post-mortem (37,79 %, statut Conforme) — parce que `listProjects`
(voir plus bas) n'avait, lui, jamais été touché. L'utilisatrice a
clarifié qu'elle voulait en fait tout autre chose : une correction
**ponctuelle** des punchs déjà enregistrés, jamais un mécanisme
permanent qui bouge après coup. **Ce commit a été annulé** (`git
revert`, propre, aucun conflit) — `computeProjectFinancials` et
`getApprovedTimeEntries` sont revenus exactement au comportement du
correctif précédent (gelé au punch, jamais recalculé après coup,
partout, sans exception).

**Pièce manquante trouvée pendant cet épisode** : `listProjects`
(cartes de la liste des projets / tableau de bord) a sa PROPRE copie
indépendante du calcul de marge réelle (`actualByCategory`/
`marginResult`/`financialStatus`, lignes ~433-501) — jamais dérivée de
`computeProjectFinancials`, donc jamais synchronisée automatiquement
avec elle. C'est ce qui a rendu visible l'incohérence carte/détail
pendant que le recalcul en direct était actif. Cette duplication existe
depuis longtemps (raison de perf probable : `listProjects` traite tous
les projets en un seul aller-retour batché, jamais un appel par projet)
et n'est PAS un bogue introduit aujourd'hui — mais elle reste un risque
réel : toute future modification de `computeProjectFinancials` doit être
répliquée manuellement dans `listProjects`, sans quoi carte et détail
peuvent diverger. Jamais refactorisé pour l'instant (pas demandé par
l'utilisatrice, risque de perf à évaluer d'abord) — mais `listProjects`
lit `TimeEntry.costRate` directement (ligne ~379/439), donc la
correction ponctuelle des données ci-dessous corrige les DEUX écrans en
même temps, puisqu'ils finissent par lire le même champ.

**Correction retenue à la place — une seule fois, sur les vraies
données** (jamais un mécanisme permanent) : un UPDATE SQL qui remplace
`TimeEntry.costRate` par le `Employee.costRate` ACTUEL de la personne
qui a punché, pour tous les `TimeEntry` de type `project`/`rolling`
(jamais `service`/`internal`, déjà corrects depuis toujours). Vérifié
contre Postgres local (scénario jetable : 2 employés simulant l'ancien
bug à 116,00$ figé, plus une entrée `internal` à une valeur sentinelle
999,99$ pour prouver qu'elle n'est jamais touchée — supprimé après
usage) :

```sql
-- Aperçu (facultatif) : combien de punchs seront touchés
SELECT count(*) FROM "TimeEntry" WHERE "projectType" IN ('project', 'rolling');

-- La correction elle-même — à rouler UNE SEULE FOIS dans Supabase
UPDATE "TimeEntry" AS te
SET "costRate" = e."costRate"
FROM "Employee" AS e
WHERE te."employeeId" = e.id
  AND te."projectType" IN ('project', 'rolling');
```

Limite assumée (pas de contournement possible, aucun historique de taux
n'a jamais été conservé) : utilise le taux ACTUEL de l'employé comme
meilleure approximation disponible du coût réel — si le taux d'un
employé a changé pour une raison normale (augmentation) ENTRE un vieux
punch et aujourd'hui, cette correction ponctuelle utilisera le taux
d'aujourd'hui, pas celui en vigueur au moment exact du punch (qui n'a
jamais été enregistré nulle part). Cette session n'a aucun accès réseau
à Supabase — SQL remis à l'utilisatrice pour l'éditeur SQL Supabase,
même mécanisme que toutes les corrections de données réelles
précédentes.

**Fait par Marie le 4 septembre 2026, confirmé** : le SQL ci-dessus a
été roulé une seule fois contre la vraie base — carte de liste et écran
détail concordent maintenant, plus rien ne bouge tout seul. La
duplication `listProjects`/`computeProjectFinancials` notée ci-dessus
reste présente dans le code (jamais refactorisée, pas demandé) — juste
sans conséquence visible tant que les deux lisent la même donnée gelée.

## Dates-calendrier affichées un jour trop tôt (8 septembre 2026)

Rapporté par l'utilisatrice (captures d'écran) : une entrée manuelle de
punch datée du jour même (8 septembre) s'affichait au 7 septembre dans le
tiroir d'approbation du Centre d'actions et dans le tableau Temps — alors
que la carte de liste du Centre d'actions, elle, montrait bien le 8.

Cause : les colonnes Prisma `@db.Date` (dates-calendrier pures, sans heure
ni fuseau — `TimeEntry.date`, `ProjectPurchaseEntry.date`,
`PurchaseRequest.expectedReceiptDate`, `DelegationGrant.startDate`/
`endDate`, `Interruption.date`) arrivent toujours du serveur ancrées à
minuit UTC. La carte de liste du Centre d'actions ne lit PAS ce champ —
elle utilise `entry.endAt`/`startAt` (un vrai timestamp), d'où le bon
affichage ; le tiroir et le tableau lisent `TimeEntry.date` et le
reformatent via `new Date(iso).toLocaleDateString(...)` sans préciser de
fuseau — dans un fuseau nord-américain (Toronto, UTC-4 en heure d'été),
minuit UTC équivaut à 20h la veille en heure locale, donc la date affichée
recule d'un jour. Bogue systématique (jamais un cas limite) : il se
produit à chaque fois qu'un de ces 5 champs est affiché de cette façon,
pas seulement pour Temps. Deux endroits (`InterruptionsPanel.tsx` pour le
Gantt, `DelegationCard.tsx` pour la Délégation) avaient déjà découvert et
contourné le même problème indépendamment (en ajoutant une heure locale
avant de construire le `Date`) mais jamais généralisé — même patron que le
bogue des cases à cocher bleues (voir plus haut, corrigé une 3e fois en
CSS globale plutôt que localement).

**Corrigé** : nouveau `apps/web/src/lib/date.ts`
(`formatCalendarDate` — ancre midi HEURE LOCALE, sans "Z" ni décalage
dans la chaîne construite, pour que l'analyse et le formatage se fassent
dans le même fuseau) appliqué partout où un de ces 5 champs est affiché :
`TimeEntryActionDrawer.tsx`, `TimePunchPage.tsx` (le bogue rapporté),
`ProjectPurchaseEntries.tsx`, `RollingPurchaseEntries.tsx`,
`ApprovedHoursDrilldown.tsx`, `ApprovedPurchasesDrilldown.tsx`,
`RollingHoursDetail.tsx`, `PurchaseRequestList.tsx`, `ReportsPage.tsx`,
`ServiceCallDetail.tsx`, `ServiceCallExportView.tsx` — ces 3 derniers
gardent leur `formatDate` local pour leurs AUTRES champs (de vrais
timestamps comme `requestedAt`/`scheduledAt`/`editedAt`, où la conversion
au fuseau local est correcte et ne doit surtout pas changer) et importent
`formatCalendarDate` seulement pour le champ concerné. Les 2 contournements
locaux déjà corrects (`InterruptionsPanel.tsx`, `DelegationCard.tsx`) ont
été migrés vers le même helper partagé plutôt que de garder 2 variantes
divergentes du même correctif.

Vérifié par simulation directe (Node, `TZ=America/Toronto`, le fuseau réel
de l'atelier) : l'ancien code reproduit exactement le bogue rapporté
("2026-09-08" → affiché "7 sept. 2026"), le nouveau donne "8 sept. 2026" —
pour les deux formats de sérialisation réellement utilisés par l'API
(date nue `"YYYY-MM-DD"` et ISO complet `"...T00:00:00.000Z"`, selon
l'endroit — les deux sont ancrés UTC, donc également touchés).
`npm run typecheck && npm run lint && npm test && npm run build` verts
après coup. Aucune migration Prisma, aucune correction de données réelles
requise — bogue d'affichage pur, jamais stocké incorrectement.

## Vente externe + remise à zéro annuelle sur 5 modules existants (8 septembre 2026)

Demande de Marie : un nouveau module « Vente externe » (vendre des pièces
sans passer par le cycle Projet complet). Plan complet dans
`/root/.claude/plans/magical-finding-fog.md` (toujours valide si présent
dans une future session). En concevant la numérotation `VE-AAAA-NNNN`,
vérification directe du schéma a révélé que seuls les Achats (DA-) avaient
une vraie remise à zéro annuelle — les 5 autres modules numérotés
(Budgétaire, Demande client, Livraison, Call de service, Roulement) ont un
compteur perpétuel. Tranché avec Marie : remise à zéro annuelle partout,
pas seulement pour le nouveau module — donc un correctif rétroactif sur 5
modules déjà en production, en plus du nouveau module.

**Partie 1 — remise à zéro annuelle (Budget/ClientRequest/Delivery/
ServiceCall/Rolling)** : nouveau `apps/api/src/modules/settings/
sequentialNumbers.ts` (`currentBusinessYear()` — heure America/Toronto,
jamais UTC, pour éviter qu'un document créé tard le soir le 31 décembre
bascule prématurément à la nouvelle année ; `resolveSequentialNumber()` —
généralise le patron déjà en place pour les Achats). 5 nouveaux champs
`Settings.xNumberYear` (migration additive, `@default(2026)` — sans impact
tant que déployé en 2026, le compteur de chaque module continue exactement
où il en est). `createFulfillmentDelivery` extrait (était dupliqué
verbatim dans `projects/service.ts` et `rollings/service.ts`) — consolidé
puisque ce correctif obligeait de toute façon à modifier ces lignes.
`purchases/service.ts` intouché (déjà correct depuis le 14 août 2026,
déjà testé, zéro raison de le faire dépendre du nouveau fichier partagé).
Vérifié contre Postgres local (scénarios jetables : compteur avancé
simulé en 2026, appel avec `year=2027` explicite → reset à 1 confirmé ;
re-création en 2026 → continue le compteur existant) — aucune correction
de données réelles requise (migration purement additive, comportement
observable inchangé avant le 1er janvier 2027).

**Partie 2 — module Vente externe (`ExternalSale`)** : fenêtre contextuelle
avec lignes Description/Qté/Coût unitaire, marge globale unique (20 %
pré-rempli depuis `Settings.externalSaleDefaultMarginPct`, modifiable),
frais de transport + frais administratifs (montants fixes en $, **vides
par défaut, jamais 0 pré-rempli** — confirmé explicitement par
l'utilisatrice, 0 reste une saisie volontaire), numéro `VE-AAAA-NNNN` à
remise à zéro annuelle (Partie 1, pas le format 5 chiffres perpétuel des
Achats), accès complet Propriétaire/Direction/Administration seulement
(nouvelle fonction `canManageExternalSales`, roles.ts — Employé/Magasinier
exclus), conversion depuis une Demande client OU création indépendante,
sortie via les 4 modes de `fulfillment.ts` existants (jamais modifiés)
après un geste explicite « Marquer prêt à être livré ».

Chaque ligne de pièce devient automatiquement une `PurchaseRequest` liée
(`projectType==="sale"`, `categoryId` nul comme la liste rapide — jamais
de seuil déclenché) dans la même transaction que la vente. Le
sous-processus d'achat (approbation, commande, réception) reste le
mécanisme **existant, inchangé** (`canApprovePurchaseRequest`/
`canManagePurchaseFulfillment`) — confirmé explicitement avec
l'utilisatrice : « accès complet à égalité » ne couvre que les gestes
propres à l'entité Vente externe (créer, marquer prête à livrer,
choisir/confirmer la livraison), jamais ce sous-processus. Une ligne
rejetée est exclue du calcul « toutes reçues et appliquées » plutôt que
de bloquer la vente pour toujours (décision confirmée) — elle reste
comptée dans les totaux gelés à la création, jamais recalculés après
coup, même principe que partout ailleurs dans l'application.

Nouveau `packages/business-rules/src/external-sales.ts`
(`externalSaleLineAmount`/`externalSaleTotals`, réutilise `saleFromCost`
de `margin.ts`, jamais réimplémenté) + tests. `purchases/service.ts` :
nouvelle fonction parallèle `applyPurchaseRequestToExternalSale`
(jamais fusionnée avec `applyPurchaseRequestToProject`, même prudence
déjà démontrée ailleurs sur ce projet — moins de code partagé mais zéro
risque sur une route déjà en production) + DTO étendu
(`externalSaleId`/`externalSaleLabel`/`appliedToExternalSaleAt`, miroir
de `projectId`/`projectLabel`/`appliedToProjectAt`). Nouveau
`apps/api/src/modules/externalSales/` (service.ts + routes.ts, monté
après `rollingsRouter`).

Vérifié contre Postgres local via un script jetable
(`apps/api/scripts/tmp-verify-external-sales.ts`, supprimé après usage) :
VE directe (3 lignes) → totaux exacts, 3 `PurchaseRequest` créées ; VE
depuis une Demande client → `externalSaleId` posé + suppression bloquée ;
`markExternalSaleReadyToDeliver` refusé tant qu'il manque des lignes,
accepté une fois toutes reçues+appliquées ; ligne rejetée → exclue du
blocage ; les 4 modes de fulfillment, dont `WAREHOUSE` → `Delivery`
correcte (`type="sale"`, numéro `BL-AAAA-NNNN`). **Piège trouvé et
corrigé pendant cette vérification** : la toute première tentative a
échoué sur une collision de `displayId` (`DA-2026-00006` déjà pris) —
pas un bogue du nouveau code, mais 8 lignes `PurchaseRequest` orphelines
laissées dans ce Postgres local de longue durée par un ancien script
jetable du 14 août 2026 (jamais nettoyé), avec `Settings.
nextPurchaseRequestNumber` resté désynchronisé. Nettoyé (lignes
supprimées — confirmées orphelines : aucune référence dans `seed.ts`,
projet parent lui-même un compte de test seedé) avant de pouvoir
reproduire proprement — sert de rappel : toujours vérifier l'état réel
de la table avant de conclure à un bogue de logique quand une erreur de
contrainte unique survient sur ce Postgres local partagé entre sessions.

**Frontend** — nouveau `apps/web/src/features/externalSales/` (api.ts,
ExternalSalesPage/List/Form/Detail/Fulfillment.tsx), calqué sur les
patrons déjà en place (ProjectsPage/ProjectList pour la page+liste,
RollingForm pour le bloc contact, ProjectAmendments pour la fenêtre de
création avec totaux en direct, ProjectFulfillment pour la sortie).
Intégrations : nav.ts + App.tsx (nouvelle page `/ventes-externes`),
QuickAdd.tsx (nouvelle carte + next-number), ClientRequestOptionsMenu.tsx
(option « Convertir en vente », même patron que Roulement/Projet/Call),
`purchases/api.ts` (DTO étendu pour matcher le backend) et
`PurchaseRequestList.tsx`/`PurchaseRequestActionDrawer.tsx`/
`PurchaseFulfillmentActionDrawer.tsx` (colonne « Projet / Vente »,
`externalSaleLabel` en repli d'affichage quand `projectLabel` est nul).
**Petit oubli trouvé en construisant le frontend** : le DTO
`ExternalSaleDetailDto` côté serveur n'exposait pas
`fulfillmentConfirmationNote` (présent sur `Project`, absent ici) —
corrigé (ajout additif, aucun risque sur le comportement déjà vérifié).

`npm run typecheck && npm run lint && npm test && npm run build` verts
sur tout le monorepo après le lot complet (Partie 1 + Partie 2 backend et
frontend). **Limite assumée de cette vérification** : cette session n'a
aucun accès réseau au vrai projet Supabase (confirmé à nouveau
directement — `example.supabase.co` placeholder dans ce clone frais,
tunnel CONNECT refusé 403 par le proxy sortant) et `verifyAccessToken`
(apps/api/src/auth/supabase.ts) appelle réellement `supabase.auth.
getUser()`, donc ni la connexion via le navigateur ni la vérification des
requêtes API authentifiées ne peuvent fonctionner dans ce bac à sable —
aucun clic-à-travers réel possible ici, contrairement à d'habitude où
Playwright suffit. La logique métier reste vérifiée en profondeur
(Postgres local direct, sans passer par l'authentification), et tout le
nouveau code frontend réutilise des classes CSS déjà éprouvées (aucune
nouvelle règle visuelle inventée) — mais un test manuel réel par Marie
(ou une prochaine session avec accès réseau) reste requis avant de
considérer l'interface elle-même confirmée à l'usage.

## Icône manquante — Ventes externes (9 septembre 2026)

`NavIcons.tsx` n'avait jamais reçu d'entrée `"external-sales"` en
construisant le module (8 septembre 2026) — `nav.ts`, lui, avait déjà la
bonne clé. `NavIcon` retournait `null` silencieusement (pas d'erreur,
juste une icône manquante dans la barre latérale). Corrigé (pictogramme
étiquette/prix, même style trait que les 18 autres) — vérifié par rendu
isolé (headless Chromium, sans passer par l'authentification — même
limite réseau que d'habitude) plutôt qu'un clic-à-travers réel.

## Tableau de bord (et probablement plus) cassé en production — migration jamais appliquée (9 septembre 2026)

Rapporté par l'utilisatrice (capture d'écran) : « Impossible de charger
le tableau de bord » dès la connexion, juste après le déploiement du
module Vente externe. Cause trouvée par lecture de code (aucun accès
réseau à Render/Supabase depuis cette session, donc jamais confirmé par
les logs directement) : `getDashboardSummary` appelle sans condition
`getActionCenterItems`, qui appelle `listPurchaseRequests` et
`listClientRequests` — deux modèles qui ont gagné des colonnes dans la
migration `20260908191806_external_sales_and_annual_reset` (module Vente
externe + remise à zéro annuelle, voir plus haut). **Contrairement à
chaque migration précédente de ce projet, aucune note « Fait par Marie,
confirmé » n'existe pour celle-ci** — tout indique qu'elle n'a jamais été
collée dans l'éditeur SQL Supabase. Render régénère toujours le Prisma
Client à neuf au déploiement (`postinstall`), donc l'API vivante
s'attend maintenant à des colonnes (`Settings`, `PurchaseRequest`,
`ClientRequest`, `Delivery`, table `ExternalSale`) absentes de la vraie
base — toute requête sur ces tables échoue côté Postgres, ce qui explique
aussi bien le Tableau de bord que le Centre d'actions, Achats, Demandes
clients, Livraisons et Ventes externes (tous lisent au moins une des
tables touchées).

**SQL remis à l'utilisatrice** (contenu exact de la migration
ci-dessus, purement additif — nouvelles colonnes nullables ou avec
défaut, une seule nouvelle table) — même mécanisme que toutes les fois
précédentes, à coller dans Supabase → SQL Editor.

**Fait par Marie le 9 septembre 2026, confirmé** (« c'est fait »,
laconique — pas de capture d'écran cette fois, contrairement à d'autres
corrections de données réelles ci-dessus). Relance demandée pour vérifier
concrètement le Tableau de bord ET les autres écrans listés plus haut
(Centre d'actions/Achats/Demandes clients/Livraisons/Ventes externes,
tous lecteurs d'au moins une table touchée) — **confirmé « tout est
beau »** le même jour, donc les 6 écrans fonctionnent de nouveau, pas
seulement le Tableau de bord initialement rapporté. Cette session n'a
toujours aucun accès réseau à Render/Supabase pour vérifier directement
que la requête a réussi ou que les colonnes existent maintenant — la
confirmation repose entièrement sur la parole de l'utilisatrice, pas sur
une vérification technique indépendante.

**Plus généralement, retenu de cet épisode** : toujours vérifier après
un déploiement touchant le schéma qu'une note de confirmation Supabase
existe pour la dernière migration avant de la supposer appliquée — rien
dans le processus actuel ne le fait automatiquement (Render ne lance
jamais `prisma migrate deploy` contre la vraie base — voir
`apps/api/package.json`, seul `postinstall`/`prisma generate` tourne au
déploiement), donc un oubli de ce type peut se reproduire à chaque
migration future tant que ce mécanisme n'est pas changé.

## Checklist — regroupement sous-assemblage/pièces + cases à cocher énormes (14 septembre 2026)

Deux bogues rapportés ensemble (capture d'écran) sur `ChecklistProjectView.tsx`
(niveau 3, grille des pièces d'une checklist active) :

- **Pièces affichées avant leurs sous-assemblages**, comme orphelines, au
  lieu d'être groupées avec eux. Cause : `listProjectChecklists`
  (`apps/api/src/modules/checklists/service.ts`) trie les items en
  `.sort((a, b) => a.number.localeCompare(b.number))` — un tri
  alphabétique PLAT, jamais hiérarchique. Numéros de pièce ("01-001") et
  de sous-assemblage ("01-01-000") partagent le même format de préfixe,
  donc toutes les pièces "01-00X" triaient AVANT "01-01-000"/"01-02-000"
  en comparaison de chaînes — pas un cas limite, systématique dès qu'un
  projet a plus d'un sous-assemblage. `ProjectChecklistArchive.tsx`
  (l'autre vue, alimentée par la même fonction) n'a jamais ce problème :
  elle construit déjà elle-même un regroupement par parent
  (`roots`/`childrenByParent`) côté client, sans dépendre de l'ordre de
  l'API. **Corrigé** en appliquant le même patron à
  `ChecklistProjectView.tsx` : nouvelle `groupedForDisplay()` (juste avant
  le rendu, après le filtrage actif/étape/épaisseur existant, jamais
  modifié) — reconstruit un ordre "chaque racine suivie immédiatement de
  ses enfants" à partir de la liste déjà triée alphabétiquement, ce qui
  préserve l'ordre alphabétique À L'INTÉRIEUR de chaque groupe (même
  résultat que souhaité par Marie) sans y toucher. Une pièce dont le
  parent aurait été exclu par le filtre étape/épaisseur (cas de bord
  préexistant, pas nouveau) reste affichée seule plutôt que perdue —
  même principe que "pièce orpheline" déjà en place pour le filtre actif
  (`groupMembers`, commentaire du 26 août 2026). Backend intouché : la
  fonction reste correcte pour l'archive, aucune raison de la faire
  dépendre d'un ordre différent pour ce seul écran. Test de régression
  ajouté (`ChecklistProjectView.test.tsx`, ordre DOM exact vérifié via
  `querySelectorAll`) avec des numéros calqués sur le cas réel rapporté.

- **Cases à cocher redevenues énormes** — quatrième occurrence de ce type
  de bogue (voir la règle globale `theme.css` du 4 septembre 2026
  ci-dessus), mais cette fois PAS une case oubliée sans la règle globale :
  la règle globale (`input[type="checkbox"] { width:16px; height:16px }`)
  était bien présente et correcte. Cause réelle, jamais rencontrée avant
  celle-ci : `.shortlist-table input` (`purchases.css` ET `invoicing.css`
  — une règle dupliquée verbatim aux deux endroits, pensée pour les champs
  texte/montant éditables de ces deux modules) ne excluait pas
  `[type="checkbox"]`. `ChecklistProjectView.tsx` cumule
  `className="shortlist-table checklist-grid"` sur son `<table>` (réutilise
  le style de tableau partagé) — à spécificité CSS ÉGALE avec la règle
  globale du checkbox (`.shortlist-table input` et `input[type="checkbox"]`
  valent tous les deux (0,1,1)), c'est l'ordre de concaténation du build
  qui décidait, et `.shortlist-table input` gagnait (`min-height:34px` +
  `width:100%` par-dessus le `height:16px` de la règle checkbox — clampé
  vers le haut par `min-height`, jamais vers le bas). Aucune autre table
  de l'appli ne cumule `.shortlist-table` avec de vraies cases à cocher,
  d'où un bogue resté invisible ailleurs. **Corrigé aux deux endroits**
  (`:not([type="checkbox"])` sur `.shortlist-table input`, jamais retouché
  la règle globale déjà correcte — le problème était la portée trop large
  d'une règle locale, pas une règle globale trop faible). Vérifié par
  rendu isolé (headless Chromium, avant/après côte à côte, sans passer par
  l'authentification — même limite réseau que d'habitude) : avant,
  cases rectangulaires étirées ; après, cases 16px rouges identiques au
  reste de l'application.

`npm run typecheck && npm run lint && npm test` verts sur tout le
monorepo après les deux correctifs (460 tests, +1 depuis la session
précédente). **Confirmé par Marie le 14 septembre 2026** (« oui tout est
beau ») — les deux correctifs (regroupement + taille des cases) tiennent
à l'usage réel, pas seulement en local.

**Note de contexte pour la prochaine session** : ce
conteneur avait été cloné à partir d'un instantané antérieur à toute la
séquence Vente externe/icône/diagnostic tableau de bord du 8-9 septembre
(`git log` local bloqué à `53c388d` malgré `origin` déjà à `520a2a9`) —
`git fetch` + `git merge --ff-only` a suffi pour rattraper, aucun commit
perdu, juste un décalage de clone. Réflexe à garder : si `git log`
semble manquer du travail pourtant confirmé poussé dans une session
précédente, comparer avec `origin/<branche>` avant de conclure à une
régression réelle.

## Punch — la date redevient corrigible (15 septembre 2026)

Demande explicite de l'utilisatrice (capture d'écran de « Modifier le
punch ») : un employé doit pouvoir choisir sa date en entrée manuelle, et
Direction doit pouvoir la corriger à l'approbation — les deux verrouillés
jusqu'ici, contrairement à ce qu'elle attendait.

`ManualEntryModal.tsx` gère les deux modes (création ET correction d'un
punch existant, voir le piège déjà documenté dans le fichier). Le champ
Date avait deux bogues distincts, pas un seul :
- **En création**, le champ AVAIT L'AIR éditable (ni `disabled` ni
  `readOnly`) mais `onChange={() => {}}` ne faisait rien — `useState`
  sans setter destructuré. Un oubli, jamais une restriction voulue.
- **En correction**, le champ était explicitement verrouillé
  (`readOnly`/`disabled` + sous-titre « la personne et la date ne
  changent jamais ici ») — ça, c'était une décision volontaire à
  l'origine, que Marie renverse maintenant explicitement pour la date
  (pas pour la personne — aucun sélecteur d'employé n'existe en mode
  correction, ça reste verrouillé, elle ne l'a pas demandé).

**Corrigé** : un seul `date`/`setDate` utilisé dans les deux modes, champ
toujours éditable, sous-titre ajusté (« la personne ne change jamais
ici », sans mention de la date). Backend (`UpdateTimeEntryInput`/
`updateTimeEntry`, `apps/api/src/modules/timeEntries/service.ts`+
`routes.ts`) : `date` accepté au PATCH, sous la MÊME permission déjà en
place (`canEditOwnPunch` OU `canApprovePunch`) — aucune permission
élargie, un champ de plus modifiable par qui pouvait déjà modifier
heures/tâche/référence. `startAt`/`endAt` ré-ancrés à midi UTC sur la
nouvelle date (même convention que `createManualEntry`, jamais minuit —
voir le bogue des dates-calendrier plus haut) pour que le tri des listes
et « mes heures cette semaine » du tableau de bord restent cohérents
avec la date affichée. La règle existante « un punch approuvé repasse en
attente d'approbation après toute correction » s'applique donc aussi à
un simple changement de date, sans code spécial à ajouter.

**Portée** : éditable par quiconque a déjà le droit d'ouvrir « Modifier »
sur ce punch (employé sur son propre punch non approuvé, OU Direction à
tout moment) — pas restreint à Direction seule pendant l'approbation.
Marie a demandé les deux cas dans le même message sans les opposer, et
toutes les AUTRES corrections de ce formulaire (heures, tâche, référence)
sont déjà symétriques entre les deux — aucune raison confirmée de traiter
la date différemment. À revoir avec elle si ce n'était pas l'intention.

Vérifié contre Postgres local (script jetable, base dédiée créée dans ce
conteneur — `pg_ctlcluster 16 main start`, migrations + ce script,
supprimé après usage, aucune donnée réelle touchée) : Direction corrige
la date d'un punch déjà approuvé → repasse "submitted" ; employé corrige
la date de son propre punch soumis → reste "submitted" ; création
manuelle avec date arbitraire toujours acceptée ; un employé tiers ne
peut toujours pas modifier le punch d'un autre (403 inchangé — la
permission n'a pas été élargie). `npm run typecheck && npm run lint &&
npm test` verts (462 tests, +2 depuis la session précédente).

## Étiquette QR — entreprise du client ajoutée (15 septembre 2026)

Demande explicite de l'utilisatrice, avec deux exemples chiffrés (2422 →
« Hôpital 3R », 2267 → « Usinage Laquerre ») : l'étiquette imprimée
(`ProjectQrCode.tsx`, `.qr-print-area` — la zone RÉELLEMENT imprimée sur
l'étiquette 1×1 po, pas l'en-tête de la fenêtre) doit montrer le code QR,
le numéro de projet ET le nom de l'entreprise du client. Jusqu'ici
seuls le QR et le numéro étaient sur l'étiquette elle-même — le nom du
PROJET (`project.name`, différent de l'entreprise du client — ex. "2267
— Automatisation scaling bar" pour le client "Usinage Laquerre") était
déjà affiché mais seulement dans l'en-tête de la fenêtre, jamais imprimé.

**Corrigé** : `project.company` (déjà chargé sur `ProjectDetail`,
partout où `ProjectOptionsMenu` reçoit son `project` — aucune nouvelle
requête) passé à `ProjectQrCode` et affiché sous le numéro dans la zone
imprimable, seulement quand présent (facultatif au formulaire de
contact, donc `string | null`). Nouvelle classe `.qr-print-company`
(`projectQrCode.css`, gris discret 12px, cohérent avec le reste de
l'appli — `--gsc-color-muted`, déjà utilisé pour du texte secondaire
imprimé ailleurs sans problème connu de lisibilité). Vérifié par rendu
isolé (mise en page seulement — la génération réelle du QR, code
existant non touché, n'a pas pu être testée dans ce rendu isolé faute
d'accès réseau au CDN utilisé pour la maquette) : les deux noms
d'exemple de Marie tiennent sur une ligne dans le gabarit 1×1 po sans
déborder.

**Portée initiale** : uniquement `ProjectQrCode.tsx` — Marie n'avait
mentionné que des numéros de projet. `RollingQrCode.tsx` avait le même
manque (structure quasi identique) — confirmé vouloir la même chose
("oui") le même jour, donc étendu : `RollingDetailDto.company` (déjà
chargé partout où `RollingOptionsMenu` reçoit son `rolling`) passé à
`RollingQrCode`, réutilise `.qr-print-company` tel quel (classes déjà
partagées entre les deux composants via `projectQrCode.css`). Les deux
modules sont maintenant cohérents — aucun troisième composant de ce
genre dans l'appli à vérifier (grep fait avant de considérer terminé).

## Sélecteur Call de service — libellé illisible (15 septembre 2026)

Rapporté avec capture d'écran (« Débuter une tâche ») : le sélecteur
Call de service affichait le texte BRUT ET COMPLET de la demande client
("CS-2026-0001 — Bonjour, Nous sommes une entreprise spécialisée dans
le recyclage et la revalorisation du bois située à Trois-Rivières. Nos
ins[tallations...]") — parfois plusieurs phrases, jamais lisible dans un
menu déroulant. Demande explicite : limiter au numéro du call ET au nom
de l'entreprise.

Cause : `listServiceCallOptions` (`apps/api/src/modules/timeEntries/
service.ts`) interpolait directement `request` (texte libre de la
demande d'origine, jamais pensé pour être un libellé court) au lieu
d'identifier le client. Un correctif du 27 août 2026 avait déjà réglé
exactement ce type de problème ailleurs (`ServiceCall.title` +
`serviceCallDisplayTitle`, listes/rapports/facturation/dossiers liés —
voir son commentaire d'origine, quasi identique au symptôme rapporté ici)
mais `listServiceCallOptions` n'avait jamais été aligné — un TROISIÈME
endroit avec le même genre de bogue (texte brut affiché comme s'il
s'agissait d'un libellé), jamais généralisé après les deux fois
précédentes.

**Corrigé — mais PAS avec `serviceCallDisplayTitle`** : ce sélecteur sert
à identifier RAPIDEMENT le client sur le terrain, pas à décrire le
travail (rôle déjà couvert ailleurs par title/request) — remplacé par
l'entreprise du contact (`${displayId} — ${contact.company}`), avec
repli sur le nom du contact quand aucune entreprise n'est renseignée
(`Contact.company` facultatif) — jamais un sélecteur avec seulement un
numéro. Seul point de génération de ce libellé dans toute l'appli (grep
fait avant modification) — `StartTaskModal.tsx` (cas rapporté) ET
`ManualEntryModal.tsx` consomment la même route
`/api/time-entries/service-call-options`, donc corrigés ensemble sans
toucher au frontend (le composant affiche déjà `call.label` tel quel).

Vérifié contre Postgres local (script jetable, supprimé après usage,
même base `gscpilot_verify` que le correctif de date de punch ci-dessus
— cluster `pg_ctlcluster 16 main start` à relancer si arrêté entre deux
sessions, les données créées y survivent) : contact avec entreprise →
libellé = numéro + entreprise, texte de la demande absent ; contact sans
entreprise → repli sur le nom du contact. `npm run typecheck && npm run
lint && npm test` verts (462 tests, comportement de lecture seule —
aucun nouveau test unitaire, déjà couvert par la vérification Postgres
directe comme le reste de ce module). **Confirmé par Marie le 15
septembre 2026** (« Parfait »).

## Modules SEAO + Boîte à outils + infrastructure IA/stockage (16 septembre 2026)

Deux nouveaux modules construits en une seule session (plan complet passé
par le mode Plan, approuvé par l'utilisatrice — voir historique de
conversation si encore accessible) :

- **SEAO** — suivi des dossiers d'appel d'offres publics : dépôt de
  documents PDF, analyse IA citée (résumé + « changements depuis la
  dernière version », un nouvel appel à chaque nouvelle version), chiffrage
  d'un bordereau de soumission (description suggérée par l'IA à la
  **première** extraction seulement — jamais réécrite si une ligne a déjà
  été chiffrée à la main), suivi des concurrents, go/no-go, issue finale,
  conversion en projet (réutilise `createProjectDirect`/
  `updateProjectPlanning`, `projects/service.ts`, tous deux inchangés).
  Numérotation `AO-AAAA-NNNN` à remise à zéro annuelle (même mécanisme que
  Vente externe, `settings/sequentialNumbers.ts`).
- **Boîte à outils** — FAQ technique collective : chartes de référence
  (PDF) déposées par catégorie, question en langage naturel répondue par
  citation directe dans ces chartes, fil de discussion multi-tours.
  N'importe qui peut continuer le fil de n'importe qui (confirmé — FAQ
  collective, pas une conversation privée).

**Permissions (roles.ts)** — décision confirmée explicitement avec
l'utilisatrice pendant la planification (tension trouvée entre deux
indications de sa demande d'origine) : `canManageSeao` (trio complet
Propriétaire/Direction/Administration, même forme que
`canManageExternalSales`) gouverne À LA FOIS la création d'un dossier SEAO
ET sa gestion courante — le Propriétaire N'EST PAS exclu de la création,
contrairement à une première lecture possible de la demande. Le go/no-go,
l'issue finale et la conversion en projet restent
Propriétaire+Direction seulement (`canDecideSeaoGoNoGo`), Administration
exclue de ces trois gestes précis. `canManageToolboxLibrary` (même trio)
gouverne le dépôt/retrait de chartes et la gestion des catégories — poser
une question n'a besoin d'aucune fonction dédiée (`requireAuth` seul,
comme `/api/me`).

### Infrastructure partagée nouvelle

- **Stockage** (`apps/api/src/lib/storage.ts`) : upload direct
  navigateur → Supabase Storage via URL signée générée par l'API
  (`createSignedUploadTarget`/`createSignedDownloadUrl`) — les octets ne
  transitent jamais par Express (évite la limite `express.json` et le
  bogue `PayloadTooLargeError` déjà rencontré une fois sur ce projet).
  Deux buckets **privés** requis, jamais créés automatiquement (aucun
  accès réseau Supabase depuis cette session, même contournement que
  d'habitude) : `seao-documents`, `toolbox-charts`.
- **IA** (`apps/api/src/lib/ai/`) : `client.ts` (Anthropic, modèle
  `claude-sonnet-5`), `documents.ts` (pont Storage → API Files, **sans**
  `expires_in_seconds` — un fichier uploadé sans cette option n'expire
  jamais, vérifié directement dans les types du SDK installé), `citedCompletion.ts`
  (primitive partagée SEAO/Boîte à outils — blocs `document` cités
  seulement dans le tout premier message d'un appel/fil, jamais répétés à
  chaque tour), `structuredExtraction.ts` (extraction du bordereau via
  outil forcé, **appel séparé** de l'analyse citée — Citations et sortie
  structurée ne se combinent pas dans le même appel), `content.ts`
  (extraction du texte brut d'un contenu stocké, partagée par les deux
  modules), `errors.ts` (traduit les exceptions du SDK en `HttpError`,
  jamais de détail interne exposé).
- Composants frontend partagés : `components/PdfDropzone.tsx` (aucun
  mécanisme de glisser-déposer n'existait avant dans ce repo),
  `components/CitedText.tsx` (rend un tableau de blocs `{text, citations?}`
  avec un badge par citation), `lib/storageUpload.ts` (enveloppe le flux à
  3 requêtes : URL signée → upload direct → confirmation).

### Piège CSS résolu proactivement pendant cette session

En construisant `SeaoNotes.tsx`, ce serait la **3e** copie locale des
mêmes classes (`.notes-list`/`.note-meta`/`.note-form`/`.empty-hint`,
jusqu'ici seulement dans `clientRequests.css`) — même genre de risque que
le bogue des cases à cocher bleues (corrigé une 3e fois en CSS globale le
4 septembre 2026, voir plus haut). Globalisées dans `theme.css`
**avant** qu'un bogue de divergence ne soit rapporté, copie locale
retirée de `clientRequests.css`. Même chose pour un bouton-lien de nom de
fichier cliquable (`.link-button`, désormais global) dès le 2e usage
(SEAO documents + Boîte à outils chartes).

### Vérification — limites réseau de cette session

**Fait nouveau, différent de Supabase** : cette session a un accès réseau
RÉEL à `api.anthropic.com` (confirmé par `curl`, réponse HTTP 401 — la
connexion aboutit, contrairement au blocage total historique vers
Supabase/Render). Mais **aucune clé `ANTHROPIC_API_KEY` réelle n'est
disponible** dans cette session pour l'application elle-même (distincte de
celle qui fait fonctionner cette session Claude Code) — les appels
Files/Citations réels (upload d'un document, analyse citée, question
Boîte à outils) n'ont donc **pas** pu être vérifiés de bout en bout ici,
seulement construits contre les types réels du SDK installé
(`node_modules/@anthropic-ai/sdk`, jamais devinés).

Ce qui A été vérifié contre Postgres local (scripts jetables, supprimés
après usage, données de test nettoyées) : cycle SEAO complet hors IA
(création → go/no-go → blocage de la double décision → chiffrage manuel
du bordereau → issue → conversion en projet → `Project.sold` exact →
blocage de la double conversion → corbeille → restauration), CRUD des
catégories Boîte à outils (position `insertBeforeId`, désactivation,
doublon bloqué). `npm run typecheck && npm run lint && npm test && npm
run build` verts sur tout le monorepo, **revérifié en clonant le dépôt
dans un dossier propre puis `npm ci && npm run build && npm test`** (473
tests) — même discipline que le correctif du 2 septembre 2026 pour tout
changement de schéma Prisma.

**Reste à faire côté Supabase/Render (pas faisable directement depuis
cette session)** :
1. Créer les 2 buckets Storage **privés** (`seao-documents`,
   `toolbox-charts`), configurer CORS pour les origines dev + Render.
2. Ajouter `ANTHROPIC_API_KEY` (console.anthropic.com → API Keys) dans
   Render → Environment — sans quoi le déploiement échouera au démarrage
   (`env.ts` l'exige, même mécanisme que `APP_URL` le 2 septembre 2026).
3. ~~Coller la migration `20260916024048_seao_and_toolbox`~~ **Fait par
   Marie, confirmé (voir section suivante)** — exactement le même bogue
   que le 9 septembre 2026 (Vente externe) s'est reproduit une deuxième
   fois avant d'être collée.
4. Un vrai test manuel (upload d'un PDF réel, analyse, question Boîte à
   outils) reste nécessaire — la migration et le déploiement sont
   confirmés fonctionnels, mais aucun clic-à-travers réel des
   fonctionnalités IA elles-mêmes n'a encore eu lieu (buckets Storage à
   créer en premier, voir point 1 — pas confirmé fait).

### Déploiement Render cassé par le commit ci-dessus — corrigé

Rapporté par l'utilisatrice (« Le déploiement a échoué »), sans détail ni
capture d'écran — cette session n'a toujours aucun accès réseau à Render,
donc jamais confirmé directement par les logs. Cause quasi certaine par
lecture de code : `ANTHROPIC_API_KEY` avait été ajoutée dans `env.ts` avec
`z.string().min(1)` — **requise**, exactement comme
`SUPABASE_SERVICE_ROLE_KEY`/`APP_URL` — donc `process.exit(1)` au
démarrage tant que Marie ne l'a pas ajoutée dans Render (voir « reste à
faire » ci-dessus, jamais fait avant ce rapport). Contrairement à
`SUPABASE_SERVICE_ROLE_KEY`/`APP_URL` (utilisées par presque chaque
requête), seuls les modules SEAO/Boîte à outils dépendent réellement de
cette clé — la coupler à la capacité de TOUTE l'application à démarrer
était le vrai problème, pas seulement un oubli de configuration.

**Corrigé** : `ANTHROPIC_API_KEY` rendue optionnelle dans `env.ts`. Les 3
points d'entrée qui appellent vraiment l'IA (`uploadDocumentToAnthropic`/
`runCitedCompletion`/`extractBordereauLines`, `lib/ai/`) échouent
maintenant proprement avec un 503 explicite
(`assertAnthropicConfigured`, `lib/ai/client.ts`) si la clé manque,
plutôt que d'empêcher tout le reste de démarrer — vérifié que le SDK
Anthropic ne lève rien à la construction du client avec une clé absente
(`node_modules/@anthropic-ai/sdk/client.js`), seulement au premier appel
réel, d'où le besoin de cette garde explicite pour un message clair
plutôt que l'erreur interne du SDK.

Vérifié en clonant le dépôt dans un dossier propre (`npm ci`, même
discipline que pour tout changement touchant le démarrage/schéma) puis en
démarrant l'API avec un `.env` reproduisant exactement l'état réel actuel
de Render (toutes les variables déjà confirmées présentes, sauf
`ANTHROPIC_API_KEY`) : démarrage normal. Confirmé séparément que
`assertAnthropicConfigured` lève bien une `HttpError` 503 avec le message
attendu plutôt qu'un throw non typé. `npm run typecheck && npm run lint
&& npm test && npm run build` verts (473 tests, inchangé).

**Confirmé par Marie** (capture d'écran) : déploiement réussi, connexion
et menu latéral corrects (SEAO et Boîte à outils visibles). Un deuxième
problème est apparu immédiatement après, distinct de celui-ci — voir
section suivante.

### Tableau de bord cassé une deuxième fois — même cause que le 9 septembre 2026 (migration non collée)

Rapporté par l'utilisatrice (capture d'écran) : une fois le déploiement
réussi, « Impossible de charger le tableau de bord » — texte identique à
l'épisode du 9 septembre 2026 (Vente externe). Cause confirmée avant même
de regarder les logs (toujours aucun accès réseau à Render/Supabase) :
exactement le même mécanisme — `getDashboardSummary` appelle
`getActionCenterItems`, qui appelle maintenant aussi `listSeaoFiles`
(nouvelle catégorie `seao_deadline`/`seao_go_no_go_pending`, voir
`actionCenter/service.ts` plus haut) — la table `SeaoFile` n'existait pas
encore dans la vraie base, exactement le point 3 de la liste « reste à
faire » ci-dessus, jamais fait avant ce rapport. Repéré immédiatement
grâce au parallèle déjà documenté avec l'épisode du 9 septembre — pas de
nouvelle investigation nécessaire, seulement remettre le même SQL
(contenu exact de `20260916024048_seao_and_toolbox`) à coller dans
Supabase → SQL Editor.

**Fait par Marie, confirmé** (« ok c'est fonctionnel ») le même jour.
Les deux bogues de ce lancement (clé Anthropic requise à tort +
migration non collée) sont maintenant résolus — SEAO et Boîte à outils
tournent en production avec le vrai schéma. **Reste non confirmé** :
les buckets Storage (point 1 de la liste ci-dessus) et donc tout usage
réel des fonctionnalités IA elles-mêmes (dépôt d'un document, analyse,
question Boîte à outils) — rien n'indique que Marie les ait créés, ne
pas supposer que SEAO/Boîte à outils sont utilisables de bout en bout
avant confirmation explicite.

**Mise à jour du 17 novembre 2026** : Marie confirme que les tests SEAO
(dépôt de document réel, analyse IA) « ont très bien été » — implique que
les buckets Storage (point 1 ci-dessus) ont bel et bien été créés, SEAO
est donc utilisable de bout en bout en production. Boîte à outils reste
non testée par Marie à ce jour — ne pas supposer qu'elle fonctionne de
bout en bout avant une confirmation séparée.

**Retenu une deuxième fois de cet épisode** : le processus de
déploiement de ce projet n'applique toujours aucune migration
automatiquement (confirmé une première fois le 9 septembre 2026, voir
plus haut — rien n'a changé depuis) — chaque nouveau module qui touche le
schéma va reproduire ce même bogue à la prochaine session tant que ce
mécanisme n'est pas changé. Envisager, une prochaine fois qu'une session
a la bande passante pour un changement de processus plutôt qu'une
fonctionnalité : soit un hook de déploiement Render qui roule `prisma
migrate deploy` automatiquement (nécessiterait que Render ait un accès
réseau direct à la base, à confirmer), soit au minimum un rappel
explicite à l'utilisatrice à la fin de toute session qui ajoute une
migration.

## Processus de déploiement — éviter une 3e panne du tableau de bord (13 novembre 2026)

Demande explicite de l'utilisatrice (« le plan de déploiement pour la
suite »), posée après la Trésorerie et avant d'attaquer le chantier
Soumission/Confirmation de commande/Facturation (voir plan de fondation,
`/root/.claude/plans/magical-finding-fog.md` si encore présent) —
formalise ce qui n'était jusqu'ici qu'un constat répété deux fois (9 et
16 septembre 2026, voir plus haut) sans jamais devenir une règle écrite.

**Cause unique des deux pannes passées** : Render ne lance jamais `prisma
migrate deploy` contre la vraie base — seul `postinstall`/`prisma
generate` tourne au déploiement (régénère le client contre le nouveau
schéma, sans jamais rien appliquer en base). Le code neuf attend alors
des colonnes/tables absentes tant que la migration n'a pas été collée
manuellement dans Supabase.

**Option recommandée, pas encore confirmée faite par Marie** — automatiser
dans Render (cette session n'a aucun accès réseau à son tableau de bord,
donc jamais vérifiable directement d'ici) :
1. Vérifier si le service `gsc-pilot` (plan Starter) a accès à la
   fonction **"Pre-Deploy Command"** de Render (roule une commande avant
   que le nouveau déploiement ne reçoive du trafic, pendant que l'ancienne
   instance continue de servir).
2. Si oui, ajouter la variable d'environnement `DIRECT_URL` dans Render
   (distincte de `DATABASE_URL` déjà présente — connexion directe à
   Supabase sans le pooler pgbouncer, déjà exigée par
   `apps/api/prisma.config.ts` pour toute opération DDL, jamais encore
   fournie côté Render puisque jamais utilisée là).
3. Définir la commande : `npm run db:migrate:deploy -w apps/api` (script
   déjà existant dans `apps/api/package.json`, jamais branché à Render).

Si une prochaine session reprend ce chantier, vérifier d'abord si Marie a
confirmé l'avoir fait avant de supposer que les migrations s'appliquent
désormais automatiquement.

**Filet de sécurité — valable immédiatement, peu importe l'automatisation
ci-dessus, et adopté dès maintenant pour cette session et les
suivantes** :
- **Ordre des opérations inversé** : coller le SQL de migration dans
  Supabase et obtenir confirmation explicite de Marie *avant* de pousser
  le code qui en dépend, jamais après. L'ordre suivi jusqu'ici (pousser,
  puis remettre le SQL) crée exactement la fenêtre qui a cassé 2 fois —
  Render déploie le code neuf dès le push, sans attendre que la base soit
  prête.
- **Aucune tâche touchant le schéma n'est considérée "terminée"** tant
  que (a) le SQL a été remis à Marie ET (b) une confirmation explicite
  qu'il a été collé a été reçue — jamais seulement supposée après un
  délai.

**Spécifique au chantier Soumission/Confirmation de commande/Facturation
(à venir)** : le livrer par étapes plus petites (Soumission, puis
Confirmation de commande, puis Facturation étendue — chaque document a
sa propre numérotation/gabarit) avec vérification en production entre
chaque étape, plutôt qu'un seul gros lot comme pour la Trésorerie — réduit
le rayon d'explosion si une migration est oubliée, et laisse Marie tester
chaque pièce avant que la suivante arrive.

**Soumission, Confirmation de commande, export PDF Facture (ventilation
avenant incluse), Chantier C (section Documents + filtres sur les 4
listes) et Chantier D (refonte complète du Call de service en Bons de
travail) ont tous été livrés et confirmés fonctionnels en production
depuis la rédaction de la section ci-dessus** — voir
`/root/.claude/plans/magical-finding-fog.md` pour le détail complet de
chacun (décisions confirmées, schéma, vérifications) si ce fichier est
encore présent dans une prochaine session ; ce plan reste la source la
plus à jour pour ces chantiers tant qu'il n'a pas été remplacé. Résumé
très court de Chantier D (16 novembre 2026, demande explicite) : un Call
de service est devenu un DOSSIER contenant plusieurs `BonDeTravail` (un
par déplacement physique, plusieurs techniciens possibles par BT) —
repas en compteurs × tarif (plus un drapeau), BT imprimé/exporté
toujours sans prix, facturation sélective (Marie choisit lesquels des BT
approuvés vont sur une même facture, plusieurs factures possibles par
Call dans le temps). Migration en 2 blocs (additif puis retrait des
anciennes colonnes `ServiceCall`) — le retrait (Bloc 3,
`20261116192609_bon_de_travail_cleanup`) est le premier de ce projet à
retirer des colonnes que le code encore en production lisait : collé
seulement APRÈS le nouveau code poussé/redéployé, jamais avant (sinon ça
casse la prod avant même un déploiement) — à retenir pour toute future
migration de ce genre.

**Révisé le 17 novembre 2026** — question directe de Marie après un
résumé des chantiers en suspens (« Qu'est-ce que ça va me donner
réellement ? Si je n'oublie jamais de SQL ? ») : les deux pannes qui
motivaient cette recommandation (9 et 16 septembre 2026) sont toutes les
deux arrivées *avant* l'adoption du filet de sécurité « coller le SQL et
obtenir confirmation avant de pousser » ci-dessus — ce filet, suivi sans
exception depuis le 13 novembre (y compris plusieurs fois le 17 novembre
le même jour), a déjà fermé la vraie cause des deux pannes. L'automatisation
Render n'apporterait donc qu'un gain marginal (retirer la copie manuelle
du SQL par Marie, donc le risque d'un collage partiel ou erroné, et
rendre la règle impossible à contourner plutôt que dépendante de la
discipline d'une session) — **reportée, pas abandonnée** : à reconsidérer
seulement si un oubli se reproduit malgré le filet de sécurité déjà en
place.

## Facture de Projet — ventilation par produit depuis la Confirmation de commande (16 novembre 2026)

Premier test réel de facturation par Marie après la livraison du chantier
Soumission/Confirmation/Facture (voir plus haut) : capture d'écran d'une
vraie Facture (FA-2026-0001, jalon 25 %) montrant une seule ligne
générique **« Signature du contrat (25 %) »** au lieu des vrais produits
de la Confirmation de commande d'origine (CC-2026-0001, 2 lignes :
« machine... » 17 117,88 $ et « option... » 1 000,00 $) — contrairement à
la maquette déjà co-conçue avec elle (voir Artifact du 16 novembre,
`Facture — jalon 25 % (maquette)`) qui montrait Qté/Description/Prix
unitaire/**%**, avec la note « Qté et Prix unitaire restent ceux de la
confirmation de commande — la colonne % indique la portion facturée sur
ce jalon ; Montant = Qté × Prix unitaire × % ». Le montant total affiché
était correct (4 529,47 $ = 18 117,88 $ × 25 %) — seul l'AFFICHAGE des
lignes était en cause, jamais le calcul du montant réellement facturé/
taxé (déjà gelé par `confirmInvoiceRequest`, jamais retouché ici).

**Cause** : une `InvoicePlanEntry` de Projet n'a jamais eu de lien direct
vers une Confirmation de commande — seulement vers `Project.budgetId`.
`InvoiceExportView.tsx`/`InvoiceDetailDrawer.tsx` n'avaient donc aucun
moyen d'afficher les vrais produits, et retombaient sur
`{label} ({pct} %)` (le libellé générique du jalon standard,
`computeBillingPlan`, `billing.ts` — jamais modifié, logique portée
d'origine).

**Corrigé** : nouvelle `getConfirmationBreakdownsByBudgetIds`
(`confirmationsDeCommande/service.ts`) — retrouve, par `budgetId`, la
Confirmation de commande la plus récente (un budget n'en a normalement
qu'une seule active) avec ses lignes. Câblée dans `listInvoiceEntries`
(`invoicing/service.ts`, un seul appel batché pour tous les budgets de la
page, jamais un aller-retour par facture) : `InvoiceEntryDto` gagne
`projectConfirmation?: { displayId, introText, termsText, lines }`,
chaque ligne = `{description, quantity, unitPrice, pct, amount}` avec
`amount = qty × unitPrice × pct/100` (`pct` = celui de CETTE
InvoicePlanEntry précise, jamais recalculé). Repli explicite sur l'ancien
affichage à une seule ligne si le projet n'a pas de Confirmation de
commande (ex. projet créé directement, sans passer par Soumission/CC) —
`projectConfirmation` reste alors `undefined`, jamais un tableau vide
deviné.

`InvoiceExportView.tsx` : la table se scinde maintenant en 3 gabarits
selon le cas — Confirmation de commande (5 colonnes Qté/Description/Prix
unitaire/%/Montant, note de lecture en italique sous la table,
introText/termsText de la Confirmation repris tels quels, même pattern
que `ConfirmationExportView.tsx`), Bons de travail de Call de service
(une sous-section par BT, 4 colonnes sans %, même mécanisme que
Chantier D Partie 3, jamais construit avant ce jour — voir ci-dessus),
ou le repli générique à une seule ligne. Dans les 3 cas, le sous-total/
TPS/TVQ/Montant total affichés restent TOUJOURS `entry.amount`/
`tpsAmount`/`tvqAmount`/`totalWithTax` (déjà gelés), jamais re-dérivés en
sommant les lignes affichées — un arrondi par ligne plutôt qu'un seul
arrondi global peut en théorie dévier de quelques cents de ce total,
accepté comme limite d'affichage puisque le montant réellement facturé/
taxé ne vient jamais de cette somme.

**Limite assumée, pas encore rencontrée en pratique** : les lignes
affichées utilisent le `pct` du jalon (25 %, 40 %, etc.) appliqué au prix
unitaire de la Confirmation de commande — ce qui suppose que
`Project.sold` (gelé à la conversion Budget→Projet, toujours depuis le
total du budgétaire, `detail.totals.totalSale` — jamais depuis la
Confirmation de commande, les deux restent deux chemins indépendants)
correspond bien au total de la Confirmation de commande. C'était
exactement le cas dans le test réel de Marie (18 117,88 $ des deux
côtés), donc la somme des lignes retombe pile sur le montant du jalon —
mais rien dans le code ne garantit cette égalité si jamais `sold` était
ajusté après coup sans retoucher la Confirmation. Si ça arrive un jour
(lignes affichées ne totalisant pas tout à fait le jalon), ce sera la
cause — pas un nouveau bogue de calcul.

Vérifié contre Postgres local (script jetable, supprimé après usage) en
reproduisant EXACTEMENT les montants réels de Marie (budget/soumission/
confirmation à 18 117,88 $, projet avec `sold` identique, jalon 25 % à
4 529,47 $) : les 2 lignes affichées donnent 4 279,47 $ + 250,00 $ =
4 529,47 $, pile le montant réel rapporté. Scénario de repli (projet créé
directement, sans budget ni Confirmation) vérifié séparément :
`projectConfirmation` bien absent, ancien affichage conservé. 525 tests
(inchangé — correctif d'affichage pur, aucune règle métier testée
séparément). `npm run typecheck && npm run lint && npm test && npm run
build` verts, **revérifié par tar-copy + `npm ci && npm run build &&
npm test`** (même discipline que tout changement sensible). Aucune
migration — rien à coller dans Supabase pour ce correctif précis.

**Bogue séparé signalé par Marie en même temps — paysage au lieu de
portrait sur la Facture** : aucune règle CSS `landscape` trouvée nulle
part dans le code (grep exhaustif sur tout `apps/web/src`) — seules 2
règles `@page` existent (`theme.css`, `size: portrait` explicite depuis
le 15 novembre 2026 ; `budgets.css`, sans `size` du tout, ne peut donc
pas écraser la première). Reproduit en rendu isolé (Chromium headless,
`page.pdf()`, avec le VRAI CSS buildé de production, sans jamais passer
`landscape`/`format` à Playwright pour laisser `@page` seul décider,
exactement comme `window.print()`) : résultat 612×792pt, portrait
confirmé. Very probablement une préférence mémorisée par le dialogue
d'impression du navigateur (Chrome retient parfois l'orientation
choisie manuellement pour un site/une page précise, indépendamment de ce
que la page demande en CSS, tant qu'elle n'est pas changée à nouveau
manuellement) plutôt qu'un vrai défaut de l'application — aucun
changement de code possible pour forcer ça depuis le serveur. Remède
suggéré à Marie : dans la boîte de dialogue d'impression de la Facture,
vérifier "Mise en page"/"Plus de paramètres" et choisir explicitement
Portrait une fois — si Chrome mémorise ce choix par site comme pour les
autres documents déjà corrects, ça ne devrait plus revenir. À revoir
seulement si ça persiste après ce geste.

**Confirmé par Marie le 17 novembre 2026** (« Tout est fonctionnel ») :
la ventilation par produit de la Facture ET le nouveau module Call de
service/Bons de travail (Chantier D, poussés dans le même lot — voir
section précédente) fonctionnent tous les deux en production. Le bogue
paysage/portrait n'a pas été re-signalé depuis — vraisemblablement réglé
par le remède suggéré ci-dessus (ou jamais revu par Marie depuis), à
revoir seulement si elle le rapporte à nouveau.

**Bloc 3 collé par Marie le 17 novembre 2026, confirmé** (« j'ai copié
le sql ») — la migration de nettoyage
(`20261116192609_bon_de_travail_cleanup`, retrait des colonnes
orphelines sur `ServiceCall`/`ServiceCallPart`/`ServiceCallPhoto`/
`TimeEntry`) est maintenant appliquée sur la vraie base. Chantier D est
donc entièrement clos : code poussé, redéployé, testé par Marie, ET les
3 blocs de migration tous collés dans l'ordre prévu (additif → données
réelles → nettoyage, ce dernier seulement après le nouveau code déjà en
production — voir la règle d'exception documentée dans la section
Chantier D ci-dessus). Cette session n'a toujours aucun accès réseau à
Supabase pour vérifier directement que le retrait des colonnes a
réussi — confirmation reposant entièrement sur la parole de Marie, même
mécanisme que toutes les corrections de données réelles précédentes.

## Trésorerie — export PDF du Prévisionnel, avec une exception paysage délibérée (17 novembre 2026)

Demande explicite de l'utilisatrice : « Dans le flux de trésorerie, il
faudrait que je puisse exporter le tableau en pdf » — le tableau visé est
`TreasuryForecastTable.tsx` (le Prévisionnel 13/17/22/26 semaines sur
`TreasuryPage.tsx`), pas les cartes CRUD (Dépenses récurrentes/Entrées
ponctuelles) ni le tableau « Jalons en attente de facturation » —
seul le tableau principal correspond à son « le tableau » singulier.

**Construit** : même patron que toutes les autres vues d'export (route
autonome `/tresorerie/export`, hors `AppShell`, `window.print()`) —
nouveau `TreasuryForecastExportView.tsx`, bouton « 📄 Exporter en PDF »
sur `TreasuryForecastTable.tsx` (`window.open` avec l'horizon courant en
query param, pour que l'export reflète exactement ce qui est affiché à
l'écran). Aucune nouvelle route backend — réutilise `fetchForecastTable`
tel quel.

**Exception délibérée à la règle portrait du 16 novembre 2026** (« tous
les documents générés par l'application doivent être en mode portrait »)
— à 26 semaines, le tableau a 27 colonnes, illisible en portrait même en
police compacte. Trois tentatives avant d'arriver à une solution sûre :
(1) sans `table-layout:fixed`, les colonnes dépassaient la largeur
physique de la page et étaient coupées net ; (2) `table-layout:fixed` +
`word-break:break-word` pour forcer le retour à la ligne : n'a jamais
fonctionné, parce que `Intl.NumberFormat("fr-CA", {style:"currency"...})`
insère des espaces insécables entre les groupes de chiffres — aucune
occasion de coupure valide pour le navigateur, texte des cellules
adjacentes qui se chevauchait visuellement. Une 2e règle `@page { size:
landscape }` SANS PORTÉE aurait réglé l'affichage mais aurait écrasé
globalement la règle portrait existante pour TOUS les documents — rejeté
d'emblée, exactement le genre de bogue déjà trouvé et corrigé sur la
Facture la veille.

**Solution retenue — pages CSS nommées**, un mécanisme jamais utilisé
avant sur ce projet : `page: treasury-export;` posé uniquement sur
`.pdf-export-page-wide` (la classe racine de cette vue précise) + une
règle séparée `@page treasury-export { size: landscape; margin: 12mm; }`
à l'intérieur du même bloc `@media print` qui contient déjà la règle
portrait globale (`theme.css`). Vérifié empiriquement (Playwright, 2
pages dans le même document — une avec la classe nommée, une sans) que
les deux règles `@page` coexistent sans jamais se contaminer : la page
nommée sort en paysage (792×612pt), la page par défaut reste portrait
(612×792pt), avec la MÊME feuille de style chargée dans les deux cas —
donc aucun risque pour les autres documents de l'application, malgré
l'apparence d'une exception à la règle de la veille. `.treasury-export-table`
reste en police compacte (9px, plus dense encore au-delà de 17 semaines)
avec colonnes à largeur fixe et texte tronqué (`nowrap`/`overflow:hidden`)
plutôt qu'un retour à la ligne, pour rester lisible sans chevauchement.

Vérifié : `npm run typecheck && npm run lint && npm test && npm run
build` verts (525 tests, inchangé — fonctionnalité d'export pur, aucune
nouvelle règle métier), rendu Playwright isolé à 13 et 26 semaines
(capture zoomée) confirmant un tableau propre, sans chevauchement ni
troncature, revérifié par tar-copy + `npm ci && npm run build && npm
test` (même discipline que tout changement touchant `theme.css`, fichier
global). Aucune migration — pur ajout frontend. **Poussé (`4572f9f`)**.

**Exception paysage confirmée par Marie le 17 novembre 2026** (« Garde-le
en paysage, c'est correct comme ça ») — en réponse directe au signalement
de l'exception ci-dessus. La règle portrait du 16 novembre reste la norme
par défaut pour tous les autres documents ; seul cet export Trésorerie en
paysage est une exception confirmée, pas à généraliser ni à revoir sans
nouvelle demande explicite.

## Facture — couleurs de fond absentes à l'impression (17 novembre 2026)

Trouvé en vérifiant l'export Trésorerie de la veille : la carte grise
« FACTURÉ À », la ligne rouge sous l'en-tête et l'encadré rouge du
montant total d'une Facture disparaissaient toujours à l'impression/
export PDF, bien qu'affichés correctement à l'écran — les navigateurs
n'imprimant jamais les couleurs de fond par défaut (économie d'encre) à
moins qu'on le leur impose explicitement. Corrigé : `print-color-adjust:
exact` (+ préfixe `-webkit-`) posé une seule fois sur `body`/`.pdf-export`
dans `theme.css`, hérité par tous les documents exportés de l'appli —
jamais une règle locale à la Facture seulement, puisque tous les gabarits
d'export partagent déjà ces classes.

Reproduit et vérifié par rendu PDF réel (`pdftoppm`, pas seulement un
rendu Chromium à l'écran) : sans le correctif, le PDF généré correspond
exactement au bogue rapporté (aucune couleur de fond) ; avec, toutes les
couleurs de fond apparaissent même quand « Graphiques d'arrière-plan »
est décoché dans la boîte d'impression — c'est justement cette case que
`print-color-adjust: exact` force à ignorer. Aucune migration, correctif
CSS pur. **Poussé (`8b05440`)**.

## Facture — lignes éditables à la demande de facturation (17 novembre 2026)

Jusqu'ici, la ventilation par produit d'une Facture (voir section du 16
novembre 2026 ci-dessus) n'était qu'un AFFICHAGE dérivé automatiquement
de la Confirmation de commande — jamais modifiable. Nouveau modèle
`InvoicePlanEntryLine` (Description/Qté/Prix unitaire, `onDelete: Cascade`
vers `InvoicePlanEntry`) : les lignes proposées dans
`RequestInvoiceModal.tsx` au moment de « Demander la facturation » sont
maintenant pré-remplies automatiquement — depuis la Confirmation de
commande pour Projet/Roulement, depuis les lignes de pièces pour Vente
externe — mais toujours modifiables avant la confirmation finale (ajout/
retrait/changement de description, qté ou prix). `RequestInvoiceModal.tsx`
gagne un prop `allowLines` requis à chaque appelant : activé pour
Projet/Roulement/Vente externe, désactivé pour Call de service qui garde
sa propre ventilation par Bon de travail (Chantier D, jamais touchée
ici — deux mécanismes de ventilation distincts, jamais fusionnés).

**Bogue corrigé au passage** : `listInvoiceEntries` (invoicing/service.ts)
ne cherchait la Confirmation de commande que du côté Projet
(`getConfirmationBreakdownsByBudgetIds` appelée seulement sur les budgets
de Projet) — une Facture de Roulement n'affichait donc jamais son détail
par produit malgré une vraie Confirmation de commande existante derrière
elle. Corrigé en appelant la même fonction sur les budgets des deux
types. `InvoiceEntryDto.projectConfirmation` renommé
`confirmationBreakdown` au passage (n'est plus exclusif au Projet) — même
piège de nommage que `owner`/`boss` : à garder en tête si une Confirmation
de commande semble absente alors qu'elle existe, vérifier qu'on
interroge bien le bon type de budget.

**Vente externe** : nouvelle `externalSaleInvoiceLines`
(`packages/business-rules/src/external-sales.ts`) — chaque pièce devient
sa propre ligne, le transport reste toujours sa propre ligne, et le frais
administratif (jamais une ligne à lui seul, trop abstrait pour un client)
est distribué par unité vendue et absorbé dans le prix unitaire affiché,
pour que `qté × prix unitaire = montant` tombe exactement juste sur
chaque ligne. `externalSaleTotals` (le calcul du total RÉELLEMENT
facturé) reste intact et inchangé, confirmé par Marie — seule la
ventilation AFFICHÉE à la demande de facturation est nouvelle, jamais une
deuxième source de vérité sur le montant.

Vérifié contre Postgres local (4 scénarios + un rejet explicite si les
lignes modifiées ne balancent plus avec le montant total) et par rebuild
propre (tar-copy + `npm ci && npm run build && npm test`, 529/529).
Migration additive, une seule nouvelle table
(`20261117135204_invoice_plan_entry_lines`). **Fait par Marie le 17
novembre 2026, confirmé** (« c'est collé ») avant le push — **poussé
(`a628a9a`)**.

## Section Documents étendue au Roulement et à la Vente externe (17 novembre 2026)

Même mécanisme exact que `ProjectDocuments.tsx` (16 novembre 2026,
Chantier C Partie A) appliqué aux deux modules qui ne l'avaient pas
encore : nouveaux modèles `RollingDocument`/`ExternalSaleDocument`,
réutilisant le bucket Storage déjà existant `project-documents`
(préfixes `rolling/` et `external-sale/` — jamais un nouveau bucket à
créer). Nouvelles permissions `canManageRollingDocuments`/
`canManageExternalSaleDocuments` (`[OWNER, BOSS]`, même portée que
`canManageProjectDocuments`).

`RollingDocuments.tsx` reprend le patron complet de `ProjectDocuments.tsx`
— Budgétaire (si `budgetId`), Soumission/Confirmation de commande (via
`SoumissionDocumentRows`, exportée de `ProjectDocuments.tsx` et réutilisée
telle quelle, jamais dupliquée), Factures envoyées, Post-mortem (toujours
affiché), documents téléversés. `ExternalSaleDocuments.tsx` est plus
simple — une vente externe n'a jamais de budgétaire/Soumission/
post-mortem — donc seulement Facture envoyée (nouveaux
`invoiceEntryId`/`invoiceNumber` ajoutés à `ExternalSaleDetailDto`,
jusqu'ici absents du DTO) + documents téléversés.

Vérifié contre Postgres local (permissions sur l'upload, liste, DTO) et
par rebuild propre (tar-copy + `npm ci && npm run build && npm test`,
533/533). Migration additive, 2 nouvelles tables
(`20261117165650_rolling_and_external_sale_documents`). **Fait par Marie
le 17 novembre 2026, confirmé** (« le SQL est collé ») avant le push —
**poussé (`dffa97d`)**.

## Trésorerie — carte Dépenses ponctuelles (17 novembre 2026)

Demande explicite de Marie : « ça me prend également une catégorie
dépenses ponctuelles ». Aucun changement de schéma ni de backend —
`TreasuryManualEntry.amount` reste un montant signé unique (négatif =
sortie), déjà consommé tel quel par `buildForecastTable`, jamais touché.

`ManualEntriesCard.tsx` devient « Entrées ponctuelles » : filtré aux
montants positifs, rejette maintenant 0/négatif à la saisie (ce rôle est
repris par la nouvelle carte). Nouveau `OneTimeExpensesCard.tsx`
(« Dépenses ponctuelles ») : filtré aux montants négatifs, saisie
toujours positive à l'écran (plus naturel pour entrer un coût) puis
négation avant l'envoi (`-Math.abs`). Les deux cartes partagent la même
clé de requête `["treasury", "manual-entries"]` — restent synchronisées
sans aucun câblage additionnel entre elles.

`npm run typecheck && npm run lint && npm test && npm run build` verts
(533 tests, inchangé — correctif d'affichage pur). Aucune migration.
**Poussé (`5c21434`)**.

## Vente externe — liste en tableau plutôt qu'en cartes (17 novembre 2026)

Demande explicite, avec capture d'écran comparant les deux modules :
Marie veut le même visuel que Roulement pour la liste des ventes. La
grille de cartes (`ExternalSaleGrid`) remplacée par un tableau
(`ExternalSaleTable`) — mêmes colonnes exactes que le tableau Roulement
(`RollingsPage.tsx`) : Vente/Client/Prix vendu/Statut/Créé le/Ouvrir,
pour les deux sections (Ventes actives + Ventes terminées).

La colonne « Livraison » de l'ancienne carte n'a pas d'équivalent dans le
tableau Roulement non plus — retirée de la liste, reste visible au détail
(`ExternalSaleFulfillment.tsx`), jamais perdue.

`npm run typecheck && npm run lint && npm test && npm run build` verts
(533 tests, inchangé — correctif d'affichage pur). Aucune migration.
**Poussé (`a230cac`)**.

## Suppression permanente (purge) — Projet/Roulement/Call de service/Vente externe (17 novembre 2026)

Demande de Marie après avoir créé des dossiers test : « j'aimerais être
capable de les supprimer, ainsi que tous les documents générés en
parallèle. Si je supprime un projet, est-ce que toutes les données
rattachées au projet sont aussi supprimées ? Même chose pour roulement,
call de service et vente externe. »

**Ce qui existait avant, confirmé par lecture de code (jamais deviné)** :
`deleteProject`/`deleteRolling`/`deleteServiceCall` posent seulement
`deletedAt` sur le dossier principal (corbeille, `settings/trash.ts`) —
**rien ne descend en cascade**, tout le reste (punch, achats, factures +
leurs lignes, documents, sous-assemblages, avenants, checklist,
livraisons, Call de service rattaché, Budgétaire/Soumission/Confirmation
de commande d'origine) reste en base, rattaché, intact. Vente externe
n'avait même **aucune fonction de suppression du tout** (ni douce ni
permanente) — confirmé par l'absence de toute fonction
`deleteExternalSale` et de tout bouton « Supprimer » dans ce module.

### Décisions confirmées avec Marie (AskUserQuestion)

1. **Permanente, jamais restaurable** — contrairement à la corbeille
   existante, qui reste inchangée et continue de servir pour les
   suppressions réversibles du quotidien.
2. **Fonctionne même si une facture a déjà été envoyée** (« Permettre
   quand même ») — aucun garde-fou de blocage, puisque les dossiers
   purgés sont explicitement des dossiers de test, jamais de vrais
   clients.
3. **Direction seulement** (texte tapé par Marie elle-même, pas une des
   deux options proposées — « Propriétaire seulement » ou « Direction +
   Propriétaire ») — nouvelle `canPurgeDossier` (roles.ts) retourne
   `true` pour `persona === ROLES.OWNER` **seulement**, jamais `BOSS`.
   Attention au piège de nommage déjà documenté plus haut dans ce
   fichier : « Direction » = `owner`, pas le Propriétaire. Cohérent avec
   un précédent déjà en place et vérifié avant de coder :
   `canDeleteProject`/`canDeleteRolling`/`canDeleteServiceCall` (la
   corbeille existante) sont déjà `OWNER` seul, jamais `BOSS` — la
   réponse de Marie n'est donc pas une exception, mais un palier déjà
   établi pour ce genre de geste destructeur sur ces dossiers.
4. **Bouton « Supprimer définitivement » sur chaque dossier** (plutôt
   qu'un écran dédié dans Paramètres) — dans le menu Options pour Projet/
   Roulement (`ProjectOptionsMenu.tsx`/`RollingOptionsMenu.tsx`), dans le
   pied de page du modal de détail pour Call de service/Vente externe
   (`ServiceCallDetail.tsx`/`ExternalSaleDetail.tsx`), qui n'ont pas de
   menu Options dédié.
5. **Purge aussi le Budgétaire d'origine** (+ sa Soumission + sa
   Confirmation de commande) pour un Projet ou un Roulement — ce
   Budgétaire appartient exclusivement à ce seul dossier (`@unique` dans
   les deux sens), jamais partagé.

### Implémentation

Nouveau `apps/api/src/modules/settings/purge.ts` —
`purgeProject`/`purgeRolling`/`purgeServiceCall`/`purgeExternalSale`,
chacune une transaction Prisma qui supprime enfants-avant-parents dans
l'ordre exact qu'exigent les contraintes FK (le schéma complet relu en
entier avant d'écrire la moindre ligne, vu l'enjeu) — jamais en comptant
sur une cascade DB implicite au-delà des 3 `onDelete: Cascade` déjà
déclarés ailleurs dans le schéma (`SoumissionLine`/
`ConfirmationDeCommandeLine`/`InvoicePlanEntryLine`). Call de service est
purgé via sa propre fonction interne (`purgeServiceCallInTx`, supprime
d'abord chaque Bon de travail et ses pièces/photos/punch) réutilisée à la
fois pour une purge directe ET pour chaque Call de service rattaché à un
Projet/Roulement purgé.

**Jamais supprimés, seulement détachés/remis à l'état normal** (même
geste que `deleteBudget` existant) : le dossier SEAO d'origine d'un
Projet (`SeaoFile.projectId` remis à `null` — un SeaoFile a une valeur de
suivi d'appel d'offres indépendante de sa conversion éventuelle) et la
Demande client d'origine (remise à `status: "in_progress"`, jamais
supprimée — peut donner lieu à un nouveau dossier plus tard).

Nouveau `PurgeConfirmModal.tsx` (components/) — exige de taper le numéro
d'affichage exact du dossier pour activer le bouton, jamais un simple
« Confirmer/Annuler », vu l'absence totale de retour en arrière (premier
usage de ce patron de confirmation renforcée dans l'application).

### Vérification — rigueur accrue vu l'irréversibilité

Contre Postgres local, pour chaque type de dossier : construction d'un
arbre complet couvrant tout ce qui peut s'y rattacher (punch, achats,
factures + leurs lignes, documents, sous-assemblages, avenants,
checklist, livraisons, Call de service rattaché avec ses Bons de
travail, Budgétaire/Soumission/Confirmation de commande), PLUS un
dossier frère témoin construit en parallèle pour chaque scénario — la
purge ne touchant QUE la cible, jamais le témoin, vérifié après coup.
Rebuild propre (tar-copy + `npm ci && npm run build && npm test`,
535/535) malgré l'absence de migration, seulement à cause de l'enjeu.

Aucune migration — rien à coller dans Supabase pour cette fonctionnalité.
**Poussé (`fc22a2d`)** — reste à tester par Marie elle-même en production
sur un vrai dossier test avant de considérer le geste confirmé à l'usage
réel (jamais faisable depuis cette session, par construction : purge
directe contre la vraie base, aucun accès réseau à Supabase depuis ici).

## Vente externe — modifier une vente + Soumission (devis) avant la vente (23-24 novembre 2026)

Deux demandes de Marie traitées ensemble : « Je ne peux toujours pas créer
de documents de soumission pour une VE » (confirmé par question à choix :
un vrai devis à faire accepter par le client avant que la vente ne soit
finalisée) et, en cours de route, « Faudrait aussi que je puisse modifier
la vente » (aucune fonction d'édition n'existait pour une `ExternalSale`
déjà créée).

**Piège de nommage volontaire, même principe qu'Assemblage/Sous-assemblage
plus haut dans ce fichier** : affiché « Soumission » à l'écran (le mot que
Marie a elle-même utilisé, cohérent avec Projet/Roulement), mais nouveau
modèle `ExternalSaleQuote` (nom de code anglais, délibérément différent)
— mécanisme TECHNIQUEMENT DISTINCT du modèle `Soumission` existant
(Budget→Projet/Roulement). Jamais fusionner les deux : le `Soumission`
existant s'est révélé trop profondément couplé à `Budget` (validation,
résolution de contact, DTO, routes imbriquées, et surtout
`PrepareSoumissionModal.tsx` qui affiche les catégories de coût du
budgétaire) pour être retouché sans risquer une régression sur un flux
déjà en production — même prudence que `applyPurchaseRequestToExternalSale`
déjà gardée séparée de `applyPurchaseRequestToProject`. Les deux flux de
création (vente directe ET soumission d'abord) restent disponibles côte à
côte, jamais une obligation. Le prix imprimé sur la Soumission de VE
inclut les taxes (TPS/TVQ) — le client voit le montant total à payer,
même logique que la Soumission de Projet/Roulement.

**Partie A — modifier une vente** (`updateExternalSaleHeader`/
`addExternalSaleLine`/`updateExternalSaleLine`/`removeExternalSaleLine`,
`externalSales/service.ts` + `ExternalSaleEditForm.tsx`) : gelée dès que
`invoiceEntries.length > 0` (facturation déjà demandée), jamais sur un
statut de fin de cycle — même principe que `updateProjectBillingPlan`.
Une ligne (`PurchaseRequest`) ne reste modifiable que tant qu'elle est
encore `owner_pending`/`boss_pending` (`PENDING_STATUSES`, exporté depuis
`purchases/service.ts` plutôt que dupliqué). Aucune migration. Poussé
(`7edec5c`).

**Partie B — Soumission** (nouveau `ExternalSaleQuote`/
`ExternalSaleQuoteLine`, `apps/api/src/modules/externalSaleQuotes/`,
`apps/web/src/features/externalSaleQuotes/`) : cycle brouillon → envoyée
(gèle `partsBaseCost`/`salePrice` via `externalSaleTotals` +
`tpsAmount`/`tvqAmount`/`totalWithTax` via `computeInvoiceTax`) → acceptée/
refusée → convertie en vente (`convertExternalSaleQuoteToSale`, réutilise
`createExternalSale` tel quel — c'est SEULEMENT à la conversion que le
Contact est résolu/fusionné et que la `ClientRequest` bascule, jamais à la
création de la soumission, pour qu'une soumission refusée ne laisse aucune
trace). Numérotation `DV-AAAA-NNNN`, propre compteur annuel, jamais
partagé avec `SO-`. Migration additive
(`20261124163045_external_sale_quote`) — **collée par Marie, confirmé
(« c'est collé ») avant le push** (règle du 13 novembre respectée). Poussé
(`494caa5`).

**Rattrapage le jour même — coût affiché au lieu du prix** : Marie a
remarqué elle-même (« il me semble qu'on avait bien discuté du calcul des
taxes, de la marge, des frais administratifs divisés par le nombre de
produits... est-ce que c'était parce que c'était pour la facturation ? »)
que `ExternalSaleQuoteDetail.tsx`/`ExternalSaleQuoteExportView.tsx`
affichaient `quote.lines[].unitCost` brut — le coût interne, jamais censé
être vu par un client — au lieu du prix marqué. Corrigé en réutilisant
`externalSaleInvoiceLines` (déjà construite le 17 novembre pour la
ventilation de Facture de VE) aux deux endroits, jamais réimplémentée.
Poussé (`a84c47d`).

### Bogue réel trouvé le lendemain — Sous-total incohérent avec les lignes affichées (24 novembre 2026)

Rapporté par Marie avec capture d'écran de l'export PDF d'une vraie
Soumission (DV-2026-0001, ENPQ) : « la nouvelle section fonctionne. MAIS,
je ne peux pas exporter ma soumission en pdf selon le modèle qu'on a
convenu ensemble », puis en précisant après une fausse piste (le gabarit
visuel correspondait pourtant exactement à la maquette approuvée) : « Ok
ca fonctionne. MAis le calcul ne fonctionne pas ». Dans l'export : 2
lignes (20 × 1,71 $ = 34,20 $ ; 20 × 0,41 $ = 8,20 $, somme réelle
42,40 $) mais un Sous-total affiché de 42,50 $ — écart de 0,10 $, trop
systématique pour être un simple arrondi d'un ou deux cents.

**Cause réelle** : `externalSaleTotals` (utilisée pour geler `salePrice`
à l'envoi d'une soumission ET à la création/au recalcul d'une vente
directe) appliquait la marge **une seule fois sur le total agrégé des
coûts**, alors que `externalSaleInvoiceLines` (les lignes RÉELLEMENT
affichées, construite le 17 novembre pour la Facture) applique la marge
**par ligne puis arrondit le PRIX UNITAIRE avant de multiplier par la
quantité** — pour que « prix unitaire × qté = montant » reste toujours
exact à l'écran (décision confirmée le 17 novembre, jamais remise en
cause). Les deux approches sont mathématiquement équivalentes SANS
arrondi (`saleFromCost` est linéaire), mais arrondir au niveau de
l'UNITÉ avant de multiplier par la quantité amplifie l'écart par un
facteur qté — invisible aux petites quantités (qté 1-5, seul cas couvert
par les tests existants jusqu'ici) mais atteignant 0,10 $ à qté 20 (cas
réel) et potentiellement bien plus à de plus grandes quantités. Ce même
mécanisme touchait aussi, en silence, la Facture de Vente externe
(`requestExternalSaleInvoice`, qui utilise déjà `externalSaleInvoiceLines`
pour ses lignes suggérées) depuis le 17 novembre — jamais rapporté comme
bogue jusqu'ici, probablement parce qu'aucune VE invoicée depuis n'avait
une quantité par ligne assez grande pour que l'écart saute aux yeux.

**Corrigé** : `externalSaleTotals` dérive maintenant `salePrice` de la
somme des montants de `externalSaleInvoiceLines` (pièces + transport)
plutôt que de recalculer indépendamment — les deux chiffres sont
désormais identiques **par construction**, jamais seulement « proches à
quelques cents près » comme le documentait l'ancien commentaire de
`external-sales.ts`. Signature changée (`lines: {qty, unitCost}[]` au
lieu de montants déjà additionnés — nécessaire, l'ancienne signature ne
permettait pas de reproduire l'arrondi par ligne) — mis à jour aux 5
points d'appel (`createExternalSale`, `recomputeExternalSaleTotals` côté
API, `sendExternalSaleQuote`, + les aperçus en direct de
`ExternalSaleForm.tsx`/`ExternalSaleQuoteForm.tsx`), chacun avait déjà le
détail des lignes en main — aucun nouvel aller-retour DB nécessaire.
`partsBaseCost`/`baseCostBeforeMargin` (coût, jamais prix) inchangés.

Tests `packages/business-rules/test/external-sales.test.ts` mis à jour
(valeur attendue du scénario à 3 lignes passée de 700,00 $ à 700,03 $ —
changement attendu, PAS une régression : c'est maintenant la somme
exacte des lignes, pas l'ancien calcul agrégat) + nouveau test
reproduisant le cas réel exact (qté 20/20, coûts 1,37 $/0,33 $, marge
20 % → 42,40 $, jamais 42,50 $). Vérifié contre Postgres local (script
jetable, supprimé après usage) en reproduisant exactement DV-2026-0001 :
Soumission envoyée → `salePrice` 42,40 $ (TPS/TVQ/Total cohérents) ;
vente directe créée avec les mêmes lignes → même correction ; recalcul
après changement de marge (Partie A) → toujours cohérent. `npm run
typecheck && npm run lint && npm test && npm run build` verts (538
tests, +3 depuis la veille). Aucune migration — correctif de calcul pur.
**Poussé (`1685975`)** — reste à confirmer par Marie que le nouvel export
de DV-2026-0001 (ou une nouvelle soumission) montre bien un Sous-total
cohérent avec les lignes.

### Soumission convertie — quitte la liste, rattachée aux Documents de la vente (même jour)

Rapporté par Marie juste après : « Lorsque je convertie en vente, la
ligne reste dans la catégorie soumission, il faut qu'elle se supprime de
cette section et qu'elle reste greffé à sa vente dans les documents ».
`listExternalSaleQuotes` n'excluait pas les soumissions déjà converties
(celles avec une `ExternalSale` liée) — restaient indéfiniment dans la
section « Soumissions » de `ExternalSalesPage`, affichées « Acceptée »
pour toujours, sans aucun lien visible vers la vente résultante.

**Corrigé** : `listExternalSaleQuotes` filtre maintenant les lignes ayant
une `sale` liée — une soumission convertie disparaît de cette liste,
mais reste pleinement consultable/imprimable par son propre id
(`getExternalSaleQuoteDetail`/export, jamais touchés). `ExternalSaleDetailDto`
gagne `quoteId`/`quoteDisplayId` (null si la vente a été créée
directement) ; `ExternalSaleDocuments.tsx` affiche un lien « Soumission
{displayId} » vers son export quand présent — même patron exact que la
Confirmation de commande dans `ProjectDocuments.tsx`/
`SoumissionDocumentRows`.

Vérifié contre Postgres local (script jetable, supprimé après usage, +
nettoyage de 2 soumissions de test résiduelles d'une session antérieure
jamais nettoyées, DV-2026-0001/0003) : soumission témoin non convertie
reste listée, soumission convertie disparaît de la liste ET porte bien
son `quoteId`/`quoteDisplayId` sur la vente résultante, vente créée
directement garde `quoteId` null. `npm run typecheck && npm run lint &&
npm test && npm run build` verts (538 tests, inchangé — correctif de
lecture/affichage pur). Aucune migration. **Poussé (`6e7aa81`)**.

## Vente externe — Confirmation de commande entre la Soumission et la Vente (25 novembre 2026)

Demande explicite de Marie, après avoir testé la Soumission VE : « Il faut
maintenant que je puisse convertir ma soumission en confirmation de
commande, puis en facture, comme les autres modules » (corrigée elle-même :
« confirmation de commande, pas bon de commande »). Projet/Roulement ont
déjà ce document entre Soumission et Facture ; la Vente externe n'avait que
Soumission → Vente directement.

Plan complet passé par le mode Plan (1 agent Explore relisant tout
`confirmationsDeCommande/`+`soumissions/`+Project/Rolling, 1 agent Plan
critiquant le design) avant d'écrire une ligne de code — voir
`/root/.claude/plans/magical-finding-fog.md` pour le détail complet si
encore présent. Deux décisions confirmées avec Marie (AskUserQuestion) :

1. **Indépendante, comme Projet/Roulement** — jamais un passage obligé
   avant « Convertir en vente ». Exactement comme `convertBudgetToProject`/
   `convertBudgetToRolling` ne vérifient que `budget.status==="won"`
   (zéro référence à Confirmation/Soumission), les deux conversions
   (confirmation, vente) restent deux boutons séparés sur la même
   Soumission acceptée, disponibles dans n'importe quel ordre.
2. **Même trio que le reste de la Vente externe**
   (`canManageExternalSales`) — pas le couple plus étroit Direction+
   Propriétaire (`canManageSoumission`) qu'utilise la Confirmation de
   Projet/Roulement. Cohérence avec le reste du module VE.

**Nouveau modèle parallèle, jamais une fusion** (même principe que
`ExternalSaleQuote` vs `Soumission`) : `ExternalSaleConfirmation`/
`ExternalSaleConfirmationLine` (`apps/api/src/modules/
externalSaleConfirmations/`, module sœur à part entière de
`externalSaleQuotes/`, jamais ajouté dedans), FK vers `ExternalSaleQuote`
(pas `Soumission`). Numéro `CE-AAAA-NNNN`, propre compteur annuel, jamais
partagé avec `CC-` (Projet/Roulement) ni `DV-` (Soumission VE).

Créée UNE SEULE FOIS depuis une Soumission `status==="accepted"`
(`convertExternalSaleQuoteToConfirmation`) — copie GELÉE pure, rien n'est
recalculé : contact (`contactName`/`company`/`contactRole`/`phone`/
`email`) copié depuis la Soumission, JAMAIS depuis `ExternalSale.contact`
(qui peut ne pas encore exister, ou avoir été résolu séparément — les deux
conversions sont indépendantes, dans n'importe quel ordre) ; montants de
taxe copiés tels quels depuis `quote.salePrice`/`tpsAmount`/`tvqAmount`/
`totalWithTax` (déjà gelés à `sendExternalSaleQuote`) ; lignes repassées
par `externalSaleInvoiceLines` (déjà construite le 17 novembre, déjà
réutilisée le 24 novembre) pour geler le PRIX — jamais le `unitCost` brut
de `ExternalSaleQuoteLine`. Aucun statut, aucun cycle décision — « née
déjà complète », comme son équivalent Budget. **Jamais branchée dans le
calcul de Facture de VE** (qui utilise déjà `externalSaleInvoiceLines` sur
les `PurchaseRequest` réelles de la vente, déjà correct depuis le 24
novembre) — un document purement contractuel, pas une source de vérité
financière ; pas de `getConfirmationBreakdownsByBudgetIds`-équivalent,
volontairement absent.

`deleteExternalSaleQuote` gagne une 2e garde (409 si une confirmation
existe déjà) — même garde exacte que `deleteSoumission` pour
`ConfirmationDeCommande`, indépendante de la garde existante sur la vente.
`ExternalSaleDetailDto` gagne `confirmationId`/`confirmationDisplayId` —
nouveau lien « Confirmation de commande {displayId} » dans
`ExternalSaleDocuments.tsx`, à côté du lien Soumission ajouté la veille.
Nouveau bouton « Convertir en confirmation de commande » + révélation
inline (champ `clientPoNumber` optionnel) sur `ExternalSaleQuoteDetail.tsx`,
nouvelle vue d'export `ExternalSaleConfirmationExportView.tsx` (gabarit
visuel identique à `ConfirmationExportView.tsx`, sans ligne d'adresse —
aucun champ adresse côté VE — et sans aucun recalcul, lignes déjà gelées).

Vérifié contre Postgres local (script jetable, supprimé après usage) :
blocage avant acceptation ; lignes gelées au prix réel (vérifié
explicitement que le prix unitaire diffère du coût brut, ex. coût 5,00 $
→ prix unitaire 6,25 $ à marge 20 %) et contact copié depuis la
Soumission ; blocage 409 si déjà convertie une fois ; **les deux ordres
testés explicitement** (confirmation créée PUIS vente créée ; vente créée
PUIS confirmation créée après coup) — `confirmationId` apparaît
correctement sur la vente dans les deux cas, sans dépendance entre les
deux conversions ; `deleteExternalSaleQuote` bloqué si une confirmation
existe même sans vente ; vente créée directement garde `confirmationId`
null. `npm run typecheck && npm run lint && npm test && npm run build`
verts (538 tests, inchangé — aucune nouvelle règle métier testée
séparément, déjà couvert par la vérification Postgres directe). Migration
additive (`20261125132337_external_sale_confirmation`, 2 colonnes
`Settings` + 2 nouvelles tables), **revérifiée par tar-copy + `npm ci &&
npm run build && npm test`** (même discipline que tout changement de
schéma). **Fait par Marie le 25 novembre 2026, confirmé** (« c'est
collé ») avant le push — **poussé (`4026bce`)**.

**Reste hors de ce lot** : « puis en facture » de la demande d'origine est
déjà satisfait par le mécanisme EXISTANT de Facture de VE
(`externalSaleInvoiceLines` sur les `PurchaseRequest` réelles, corrigé le
24 novembre) — aucun changement nécessaire là, la nouvelle Confirmation
de commande reste volontairement un document contractuel séparé, jamais
une entrée du calcul financier. `purgeExternalSale`
(`settings/purge.ts`) ne purge toujours pas la chaîne Soumission/Vente
(lacune préexistante au module Soumission du 23 novembre, jamais
revisitée) — ajouter `ExternalSaleConfirmation` n'aggrave pas cette
lacune mais ne la corrige pas non plus ; à traiter une prochaine session
si Marie le demande.

### Bogue trouvé le jour même — bouton inaccessible pour une vente déjà convertie avant ce chantier

Rapporté par Marie (« je ne peux toujours pas convertir ma VE-2026-0008 »
— une vente créée à partir d'une soumission déjà acceptée/convertie
**avant** le chantier Confirmation de commande ci-dessus). Cause : le
bouton « Convertir en confirmation de commande » ne vivait que sur
`ExternalSaleQuoteDetail.tsx` (détail de la Soumission) — mais une
soumission déjà convertie quitte la liste « Soumissions » depuis le
correctif du 24 novembre, et le lien « Soumission {displayId} » dans
`ExternalSaleDocuments.tsx` n'ouvre que l'export PDF en lecture seule,
jamais l'écran interactif. Pour toute vente créée avant ce matin (donc
TOUTES les ventes réelles existantes issues d'une soumission), le bouton
était ainsi invisible et inatteignable.

**Corrigé** : même bouton (+ révélation inline `clientPoNumber`, + bouton
Imprimer une fois créée) ajouté directement sur `ExternalSaleDetail.tsx`
(écran de la vente elle-même) — visible dès que `sale.quoteId` existe,
absent si la vente a été créée directement (aucune soumission à
convertir, cas non couvert par ce mécanisme, voir plus haut). Réutilise
exactement la même route déjà vérifiée (`convertExternalSaleQuoteToConfirmation`)
— aucun changement backend, correctif purement frontend. Les deux points
d'entrée (Soumission ET Vente) coexistent désormais, chacun utile selon
l'écran où Marie se trouve déjà.

`npm run typecheck && npm run lint && npm test && npm run build` verts
(538 tests, inchangé). Aucune migration. **Poussé (`270b3ac`)**.

## Budgétaire — le Propriétaire peut ajuster les quantités, jamais les prix fixes (25 novembre 2026)

Demande explicite de l'utilisatrice, formulée comme la correction d'une
erreur : « Propriétaire DOIS pouvoir créer le budgétaire dans
l'application. Pour l'instant, les cases normalement remplissable sont
grisé (N'oublie pas, il y a des case qui ne doit pas changé comme
certain prix dans service repas,km etc) Mais il doit pouvoir ajuster la
quantité. Puis toute les cases de quantité d'heure. »

**Ce qui existait avant, confirmé par lecture de code et de la
spécification** : le Propriétaire pouvait déjà CRÉER un budgétaire
(`canCreateBudgetFromRequest`, déjà `[OWNER, BOSS]`) mais, une fois
ouvert, presque toutes les cases étaient grisées pour lui — `isRowEditable`
(`BudgetDetail.tsx`)/`assertRowEditable` (`budgets/service.ts`) verrouillent
TOUTE une ligne « labor » (toutes les catégories d'heures) ou marquée
`directionOnly` (8 des 11 lignes d'« Installation — Frais divers » : Formation/
Hébergement/Kilométrage/Transport/Déjeuner/Dîner/Souper/Avion, à prix réels
fixes) à Direction seulement — **y compris la case Quantité/Heures**, pas
seulement le taux/prix. C'était un comportement délibéré et déjà
vérifié par test réel le 12 août 2026 (« le Propriétaire peut modifier
une ligne Stock Fabrication mais pas « Formation »... ni aucune ligne
Heures », `GSC_Pilot_Specification_confirmee.md`) — Marie demande ici de
le renverser PARTIELLEMENT : la quantité doit s'ouvrir au Propriétaire,
le taux/prix doit rester verrouillé.

**Corrigé** : `assertRowEditable` (`apps/api/src/modules/budgets/service.ts`)
devient sensible au PATCH reçu, pas seulement au type de ligne — sur une
ligne par ailleurs verrouillée (labor ou directionOnly), un patch qui ne
touche QUE `hours`/`qty` retombe sur la porte large déjà existante
(`canModifyBudgetPurchaseLine`, Direction OU Propriétaire) ; un patch qui
touche aussi `label`/`unitPrice`/`risk` (y compris un patch MIXTE,
ex. qty + unitPrice dans la même requête) garde la porte étroite
(`canModifyBudget`, Direction seule) — jamais d'ouverture partielle d'un
champ verrouillé via un patch mixte. `removeBudgetRow` passe désormais un
patch vide à `assertRowEditable`, donc `touchesOnlyQuantity` y est
toujours faux : retirer une ligne reste un geste structurel complet,
jamais traité comme une modification de quantité, même sur une ligne par
ailleurs ouverte au Propriétaire pour sa quantité. Aucun changement à
`routes.ts` : la porte au niveau route était déjà la porte large
(`canModifyBudgetPurchaseLine`), avec un commentaire existant confirmant
que la porte fine par ligne vit entièrement dans le service — exactement
le point d'entrée qu'il fallait modifier.

Côté frontend (`BudgetDetail.tsx`) : nouveau `editableQty` (= `canModifyPurchase
&& !busy`, indépendant du type de ligne) gouverne UNIQUEMENT le champ
Heures/Qté de chaque ligne ; le booléen existant `editable` (dérivé de
`isRowEditable`, inchangé) continue de gouverner prix unitaire/nom/
risque/bouton de retrait. Sur une ligne purchase non-directionOnly (déjà
ouverte aux deux rôles avant ce correctif), `editableQty` et `editable`
restent strictement identiques — aucun changement de comportement pour
ces lignes-là.

Vérifié contre Postgres local (`gscpilot_verify`, cluster relancé,
script jetable supprimé après usage) : Propriétaire peut patcher `hours`
sur une ligne labor (Plasma) et `qty` sur une ligne purchase
directionOnly (Formation) ; Propriétaire reste bloqué (403) sur
`unitPrice`/`label` de ces mêmes lignes, et sur un patch mixte
qty+unitPrice ; Propriétaire garde l'accès complet déjà existant sur les
lignes purchase non-directionOnly (Location, Vérin) y compris leur
retrait ; Propriétaire reste bloqué pour retirer une ligne modulaire
même artificiellement marquée directionOnly (patch vide, cas qui ne se
produit jamais en pratique — aucune vraie ligne modulable n'est
directionOnly aujourd'hui, mais le chemin de code est exercé directement) ;
Direction garde l'accès complet déjà existant sur toutes ces lignes,
aucune régression. `npm run typecheck && npm run lint && npm test &&
npm run build` verts (538 tests, inchangé — correctif de permission pur,
aucune nouvelle règle métier testée séparément, déjà couvert par la
vérification Postgres directe). Aucune migration — correctif de
permission pur, rien à coller dans Supabase. **Poussé (`c75db1d`)**.

### Rattrapage le jour même — risque/note + complexité de section oubliés

Rapporté par Marie immédiatement après avoir testé le correctif
ci-dessus : « ok ca fonctionne, mais tu as oublié risque (a remplir) et
la complexité ». Deux champs de plus, sur les mêmes lignes « labor »/
directionOnly déjà identifiées ci-dessus, étaient restés verrouillés à
Direction seule sans raison confirmée — ni l'un ni l'autre n'est un prix
ou un taux fixe comme Formation/Hébergement/Kilométrage.

**Corrigé** : `assertRowEditable` (budgets/service.ts) — l'ensemble des
champs ouverts au Propriétaire sur un patch passe de `{hours, qty}` à
`{hours, qty, risk}` (`OPEN_FIELDS_FOR_OWNER`) ; un patch qui touche
`label`/`unitPrice` (seul ou mélangé à un champ ouvert) garde la porte
complète, inchangé. Route `PATCH /budgets/:id/sections/:sectionId`
(complexité de section, un seul champ, aucune logique par-patch
nécessaire) : porte route élargie de `canModifyBudget` à
`canModifyBudgetPurchaseLine` — s'applique à toutes les sections, labor
et purchase, puisque la complexité n'a jamais été liée à `directionOnly`.
**Laissé en dehors de ce lot, puis ouvert le même jour sur confirmation**
(« oui, ouvre-les aussi ») : les 2 sélecteurs Complexité des cartes
Back-up d'heures/Back-up projet, et leurs champs « % des heures
admissibles »/« Montant de réserve » — ces 2 routes (`/backup`,
`/project-backup`) mêlent la complexité à un champ non encore demandé
(pct/montant) dans la même permission. Confirmé qu'aucune des deux
fonctions service (`updateBackupSettings`/`updateProjectBackup`) ne
prend de `persona` du tout (contrairement à `assertRowEditable`) — porte
route élargie en bloc (`canModifyBudget` → `canModifyBudgetPurchaseLine`),
aucune logique par-champ nécessaire ici, les deux champs de chaque patch
sont désormais ouverts. `npm run typecheck && npm run lint && npm test
&& npm run build` verts (538 tests, inchangé). Aucune migration.
**Poussé (`f7c0a45`)**.

Côté frontend (`BudgetDetail.tsx`) : le select Complexité de l'en-tête de
section passe de `canModifyLabor` à `canModifyPurchase` ; l'input Risque/
note réutilise le `editableQty` déjà introduit pour la quantité (renommé
seulement dans son commentaire, pas dans le code, pour limiter le diff) —
`editable` (porte étroite) ne gouverne donc plus que nom/prix unitaire/
retrait de ligne.

Vérifié contre Postgres local (`gscpilot_verify`, script jetable
supprimé après usage) : Propriétaire peut patcher `risk` seul sur une
ligne labor et sur une ligne purchase directionOnly, et un patch MIXTE
`qty`+`risk` (les deux ouverts) sur la même ligne ; Propriétaire reste
bloqué sur `unitPrice` seul ET sur un patch mixte `risk`+`unitPrice` ;
Propriétaire peut patcher la complexité d'une section labor ET d'une
section purchase ; Direction garde l'accès complet déjà existant partout
(unitPrice, complexité), aucune régression. `npm run typecheck && npm
run lint && npm test && npm run build` verts (538 tests, inchangé).
Aucune migration. **Poussé (`dcf02b7`)**.

## Miroir exact des autorisations Propriétaire/Direction, presque partout (25 novembre 2026)

Demande explicite de l'utilisatrice, posée juste après les correctifs
Budgétaire ci-dessus : « En fait, je crois que dorénavant, propriétaire
devrais avoir exactement les même autorisations que direction partout
dans l'application. » — un changement de politique global, pas un
correctif ponctuel, formulé alors qu'un travail de permission ciblé
(Budgétaire) venait tout juste d'être livré sur la même session.

**Démarche, avant d'écrire une seule ligne** : lecture complète des
~55 fonctions de `packages/business-rules/src/roles.ts` (961 lignes),
en catégorisant chacune : déjà symétrique (aucun changement), générique
« Direction seulement » sans raison nommée (candidate à l'élargissement
par défaut), ou avec une exclusion Propriétaire EXPLICITEMENT nommée et
raisonnée dans le code/commentaire (jamais supposée, toujours soumise à
une question précise). Quatre rounds d'`AskUserQuestion` (une quinzaine
de décisions au total) plutôt qu'une seule question générale — chaque
exclusion nommée a son propre historique (parfois une demande explicite
antérieure de Marie elle-même, parfois une correction de bogue passée)
et méritait sa propre confirmation plutôt qu'un « oui » générique.

### Décisions confirmées

1. **Miroir EXACT dans les deux sens** (pas seulement « Propriétaire
   gagne tout ce que Direction a ») — y compris le seul cas inverse de
   toute l'application, `canDeclareSubassembly` (jusqu'ici Propriétaire
   SEUL, Marc le seul designer) : Direction gagne maintenant ce geste
   aussi.
2. Les exclusions suivantes, **déjà nommées explicitement dans le
   code avec leur propre raisonnement**, ont été revues une par une
   plutôt que blanket-appliquées :
   - **Levées** (Propriétaire gagne l'accès) : Marquer la production
     complétée, Créer un Bon de travail, Enregistrer le résultat d'un
     budgétaire (envoyé/Contrat obtenu/Refusé), Déclarer un
     sous-assemblage prêt (→ Direction, voir plus haut).
   - **Gardées comme exceptions** (Propriétaire reste exclu) :
     Facturation (créer/payer/suspendre/supprimer une facture/modifier
     le cycle de jalons — `canRequestInvoice`/`canRecordPayment`/
     `canHoldInvoice`/`canDeleteInvoiceEntry`/`canModifyBillingCycle`),
     Purge permanente (`canPurgeDossier`), les prix/taux fixes du
     Budgétaire (`canModifyBudget` — cohérent avec le correctif du matin
     même, voir section précédente).
3. **Deux cas structurels découverts en cours d'audit, jamais
   simplement « Direction seulement » comme les autres** — soumis
   séparément :
   - `canApproveProjectPurchase`/`canManagePurchaseFulfillment`/
     `canApprovePunch` reposaient sur `actsAsDirection` (Direction, OU
     Propriétaire avec une délégation ACTIVE — tout le mécanisme de
     Délégation du Paramètres repose sur cette distinction). Confirmé :
     rendre **PERMANENT** pour Propriétaire sur ces 3 fonctions
     précisément (jamais besoin d'une délégation active pour celles-ci
     désormais) — `persona === BOSS || actsAsDirection(...)`, sans
     toucher `actsAsDirection` elle-même (qui reste inchangée pour tout
     futur usage).
   - Le seuil de double autorisation des demandes d'achat
     (`canApprovePurchaseRequest`) : au-dessus du montant gelé, seul le
     Propriétaire pouvait approuver, PAS même Direction seule — un
     contrôle financier délibéré (double signature). Confirmé malgré
     l'avertissement explicite que ça élimine ce contrôle : Direction
     approuve aussi maintenant au-dessus du seuil
     (`persona === BOSS || persona === OWNER`). Administration reste
     exclue de l'escalade, inchangé.
4. **Deux cas posés séparément, ni levés ni explicitement exclus** :
   - `canEditGanttSchedule` (Administration ET Propriétaire en lecture
     seule, exclusion nommée) — l'utilisatrice a répondu que le module
     Gantt lui-même « avait été complètement abandonné » : jamais
     tranché dans un sens ou l'autre, laissé exactement comme avant,
     à revisiter si le module redevient actif un jour.
   - `canAccessSettings` (Direction seulement, « sans exception »,
     portée énorme : taux des employés, délégation, corbeille, journal
     d'audit) — gardé Direction seule « pour l'instant », sur demande
     explicite de ne pas trancher ce module précis aujourd'hui.

### Implémentation (`packages/business-rules/src/roles.ts`)

**~31 fonctions simples** élargies par un ajout direct de `ROLES.BOSS`
(ou `ROLES.OWNER` pour `canDeclareSubassembly`) à leur liste de rôles
déjà en place, sans aucune autre logique à ajouter : `canGrantDelegation`,
`canEnterProjectPurchase`, `canPriceServiceParts`,
`canReassignServiceCall`, `canApproveServiceCall`, `canDeleteServiceCall`,
`canCreateBonDeTravail`, `canConvertBudgetToProject`,
`canConvertBudgetToRolling`, `canDeleteBudget`, `canResetBudget`,
`canRecordBudgetOutcome`, `canDeleteTimeEntry`,
`canMarkProductionComplete`, `canChooseFulfillmentMode`,
`canManageWarranty`, `canManageProject`, `canArchiveProject`,
`canDeleteProject`, `canCloseProject`, `canManageRolling`,
`canArchiveRolling`, `canDeleteRolling`, `canManagePostMortem`,
`canDeleteClientRequest`, `canDeclareSubassembly`,
`canPrepareSubassemblyPartsList`, `canDeclareAssemblyReady`,
`canCreateAmendment`, `canManageProductionChecklist`,
`canDeleteErrorReport`.

**3 fonctions structurelles** (voir point 3 ci-dessus) : `persona ===
ROLES.BOSS ||` ajouté en préfixe, AVANT l'appel à `actsAsDirection`
existant, jamais en modifiant `actsAsDirection` elle-même (qui n'a que
4 appelants dans tout `roles.ts`, tous internes — vérifié avant de
choisir cette approche chirurgicale plutôt que de toucher la fonction
partagée, pour ne changer QUE les 3 fonctions explicitement visées, pas
le comportement de délégation en général).

**1 fonction avec logique de seuil** (`canApprovePurchaseRequest`) :
`if (overThreshold) return persona === ROLES.BOSS;` devient `return
persona === ROLES.BOSS || persona === ROLES.OWNER;` — le reste de la
fonction (branche `requesterExempt`, branche normale sous le seuil)
intouché.

**Vérification de non-duplication** (avant de considérer le travail
terminé, vu l'ampleur) : grep exhaustif sur `apps/api/src` et
`apps/web/src` pour toute vérification de persona qui court-circuiterait
`roles.ts` (`"owner"`/`'owner'` en chaîne brute, `ROLES.OWNER` utilisé
hors énumération/fixture) — confirmé qu'aucun route ni composant ne
duplique une de ces ~35 règles indépendamment ; chaque route
backend appelle déjà la fonction `roles.ts` correspondante via
`requirePermission`, jamais une copie locale. Le principe de source
unique de vérité (déjà établi tout au long de ce projet) tenait bel et
bien avant ce changement, confirmé plutôt que supposé.

`packages/business-rules/test/roles.test.ts` : 27 assertions existantes
corrigées (false→true pour chaque fonction élargie) + 9 nouveaux tests
pour des fonctions jusqu'ici non couvertes mais touchées par le
changement (`canEnterProjectPurchase(BOSS)`,
`canApproveProjectPurchase`/`canApprovePunch`/
`canManagePurchaseFulfillment` en PERMANENCE sans délégation active,
`canReassignServiceCall`/`canDeleteServiceCall`/
`canConvertBudgetToRolling`/`canManageRolling` jamais testées
auparavant) — 159 tests dans ce fichier, 547 sur tout le monorepo
(538 + 9). `npm run typecheck && npm run lint && npm test && npm run
build` verts. Aucune migration — correctif de permission pur, rien à
coller dans Supabase. **Poussé (`167fb2b`)**.

**Portée volontairement non couverte par ce lot** (ni levée ni
explicitement confirmée exclue, simplement jamais posée) : toute
fonction déjà symétrique avant ce jour (ex. `canCreateBudgetFromRequest`,
`canManageExternalSales`, `canManageTreasury`, `canConfirmInvoiceRequest`,
etc.) n'a eu besoin d'aucun changement, le miroir y était déjà en place.

### Rattrapage — champs d'en-tête du Budgétaire + notes oubliés (27 novembre 2026)

Rapporté par Marie (capture d'écran de la carte « Informations du
budgétaire ») : « Il ne peux toujours pas rentrer des information ici »
— PO client/Quantité/Valide jusqu'au/Résumé du budgétaire/Résumé des
risques restaient grisés pour Propriétaire malgré le miroir exact
ci-dessus.

**Cause** : ces 5 champs d'en-tête (`PATCH /budgets/:id/meta`) et les
notes de suivi client (`POST /budgets/:id/notes`, menu Options)
réutilisaient `canModifyBudget` par défaut historique — la MÊME fonction
gardée comme exception le 25 novembre, mais CETTE exception ne couvrait
que les prix fixes des lignes du budgétaire (Formation/Hébergement/
Kilométrage), jamais ces 5 champs d'en-tête ni les notes, qui ne sont ni
l'un ni l'autre un prix. Jamais une exclusion voulue pour ce contenu —
`canModifyBudget` avait simplement été réutilisée à la construction
d'origine de ces deux routes, sans lien avec la décision du 25 novembre.

**Corrigé** : `PATCH /budgets/:id/meta` et `POST /budgets/:id/notes`
passent à `canModifyBudgetPurchaseLine` (Direction OU Propriétaire, déjà
exhaustivement testée, aucune nouvelle règle). Frontend : les 5 champs
(`BudgetDetail.tsx`) passent de `canModifyLabor` à `canModifyPurchase` ;
`canAddNote` (`BudgetOptionsMenu.tsx`) passe à
`canModifyBudgetPurchaseLine`. Le verrou sur les PRIX des lignes
(`assertRowEditable` côté service, `isRowEditable`/`editable` côté
`BudgetDetail.tsx`) reste totalement intact, aucun changement — seul ce
qui n'était jamais un prix s'ouvre.

`npm run typecheck && npm run lint && npm test && npm run build` verts
(547 tests, inchangé). Aucune migration — correctif de permission pur.
**Poussé (`5bcde57`)**.

## SEAO — démarcation entre dossiers en cours et dossiers clos (2 décembre 2026)

Demande explicite de l'utilisatrice (capture d'écran de la liste SEAO) :
« j'aimerais qu'il y ait une démarcation entre ceux en cours et ceux
non-soumissionné » — les 5 statuts (`a_l_etude`/`en_soumission`/
`non_soumissionne`/`gagne`/`perdu`, `decideSeaoGoNoGo`/
`decideSeaoOutcome`, `seao/service.ts`) s'affichaient tous mélangés dans
une seule grille (`SeaoList.tsx`), sans distinction visuelle entre un
dossier encore actionnable et un dossier dont l'issue est déjà connue.

**Question posée explicitement avant de coder** (AskUserQuestion) : la 2e
section doit-elle contenir UNIQUEMENT « Non soumissionné », ou aussi
Gagné/Perdu ? Confirmé : **Gagné/Perdu rejoignent la section « Clos »**
avec Non soumissionné — les trois sont des issues décidées, peu importe
laquelle ; les laisser mélangés à « En cours » (À l'étude/En soumission)
aurait été trompeur dans l'autre sens, un dossier Gagné ou Perdu ayant
bel et bien été soumissionné.

**Implémenté** : `SeaoList.tsx` sépare maintenant `rows` en `activeRows`
(`a_l_etude`/`en_soumission`) et `closedRows` (le reste) — même patron
exact que `RollingsPage.tsx`/`ExternalSaleList.tsx` (2 `card` empilées,
la 2e titrée « Appels d'offres clos » et masquée si vide, jamais un
onglet qui cacherait un des deux groupes — la demande était une
« démarcation », pas un filtre). Le rendu de chaque carte extrait dans
`SeaoCardGrid` (évite la duplication entre les 2 sections), aucun
changement de contenu par carte. Aucun changement backend — tri/filtrage
purement côté client sur un champ déjà exposé (`status`).

`npm run typecheck && npm run lint && npm test && npm run build` verts
(547 tests, inchangé — correctif d'affichage pur, aucune règle métier).
Aucune migration. **Poussé (`f87f783`)**.

## Call de service — temps facturable direct sur le Bon de travail (2 décembre 2026)

Demande explicite de l'utilisatrice : « Lorsque le technicien crée le call
de service, j'aimerais qu'il puisse rentrer les heures directement dans
le bon de travail du call de service... au lieu de le relier au punch »
— une ligne temps de transport (km déjà existant + heures de-à, ex. 9h à
13h) et une case ajustement (ex. -30 minutes pour une pause non payée
chez le client), avec un total d'heures facturables visible.

**Quatre décisions confirmées avec Marie (AskUserQuestion) avant de
coder** — la portée touchait potentiellement la paie et la facturation,
deux mécanismes déjà soigneusement cloisonnés ailleurs dans l'appli :
1. **Complètement séparé du punch** — nouveau champ sur le Bon de
   travail, aucun `TimeEntry` créé, ne touche jamais les heures/la paie de
   l'employé. Sert uniquement à calculer le $ facturé au client.
2. **Un seul bloc par Bon de travail** — pas par technicien assigné, même
   si plusieurs techniciens peuvent être sur un même BT.
3. **Deux lignes distinctes** — transport ET travail sur place, chacune sa
   propre plage « de-à », plutôt qu'une seule plage fusionnée couvrant
   toute la visite.
4. **Classe/taux à la saisie, calcul automatique** — comme le punch
   actuel, plutôt que des heures brutes tarifées après coup par Direction.

### Implémentation

**Schéma (migration additive)** — nouveaux champs sur `BonDeTravail` :
`transportStartTime`/`transportEndTime`/`onsiteStartTime`/`onsiteEndTime`
(`String?`, format `"HH:MM"` — texte simple, **jamais un `DateTime`**,
pour éviter exactement le piège des dates-calendrier du 8 septembre 2026,
CLAUDE.md : ce ne sont que des heures d'horloge, sans date ni fuseau) ;
`billableAdjustmentMinutes` (`Int`, signé — négatif retire du temps,
positif en ajoute, toujours en minutes comme `TimeEntry.roundedMinutes`) ;
`billableTechLevelId`/`billableRateType` (un seul choix pour tout le BT,
jamais par technicien, confirmé).

**`packages/business-rules/src/service-calls.ts`** — nouvelles
`clockRangeMinutes` (minutes entre deux `"HH:MM"`, jamais négatif, jamais
un `Date`) et `directBillableTimeTotals` (transport + travail sur place +
ajustement, clampé à 0, × taux de la classe/type choisi) — **aucun champ
coût** dans le résultat, contrairement à `serviceCallLaborTotals` : ce
temps ne touche jamais la paie, conformément à la décision confirmée.

**`apps/api/src/modules/serviceCalls/service.ts`** — `directBillableTimeTotals`
branchée dans **les deux chemins** qui calculaient déjà les totaux d'un
BT : `computeBonDeTravailFinancials` (détail du BT) ET
`bonDeTravailSaleTotal` (carte de la liste des Calls) — pour ne pas
reproduire la divergence carte/détail déjà rencontrée et documentée
ailleurs (`listProjects`/`computeProjectFinancials`, voir CLAUDE.md, 4
septembre 2026). Le $ s'ajoute uniquement à `totalSale`, **jamais à
`totalCost`** (aucun coût, confirmé). `getServiceCallInvoiceBreakdowns`
gagne une ligne dédiée (« {classe} - taux horaire {type} (temps de
transport et travail) ») quand une classe/taux est choisie, même patron
que les lignes main-d'œuvre/km/repas déjà là.

**Frontend** (`BonDeTravailDetail.tsx`) — nouvelle section « Temps
facturable » entre Frais de déplacement et Résumé : champs `de-à`
(`type="time"`) pour transport et travail sur place + case Ajustement
(minutes), **visibles et modifiables par quiconque peut déjà ouvrir ce
BT** (même portée que km/repas, aucun gate supplémentaire — le
technicien doit pouvoir les remplir). Un aperçu en direct des heures
(`clockRangeMinutes`, réutilisée telle quelle côté client, même principe
que les totaux en direct de `ExternalSaleForm.tsx`) s'affiche sans
attendre l'enregistrement. Classe + type de taux : **visibles seulement
si `canSeeServicePricing`** (Direction/Administration/Propriétaire) —
même principe exact que les Pièces plus haut dans ce même écran
(technicien saisit le brut, Direction/Administration/Propriétaire choisit
ce qui détermine le prix) — jamais de $ visible pour un technicien.

Vérifié contre Postgres local (script jetable, supprimé après usage) :
transport 1h + travail 4h − 30 min d'ajustement = 4h30 facturable à
100 $/h = 450 $ ; aucun `TimeEntry` créé par ce mécanisme ; un ajustement
qui ferait descendre sous zéro clampe à 0 (jamais négatif, même avec du
transport déjà compté) ; carte de liste (`salePrice`) cohérente avec le
détail (`totalSale`) — les deux chemins dupliqués vérifiés ensemble pour
écarter toute divergence ; ligne de facture correcte une fois le BT
facturé (4,5 h × 100 $ = 450 $). `npm run typecheck && npm run lint &&
npm test && npm run build` verts (558 tests, +11 depuis la session
précédente), **revérifié par tar-copy + `npm ci && npm run build && npm
test`** (même discipline que tout changement de schéma Prisma).

**Fait par Marie le 2 décembre 2026, confirmé** (« C'est collé ») avant
le push, committé localement en attendant cette confirmation plutôt que
de pousser d'abord (règle du 13 novembre 2026 respectée) — **poussé
(`9f191e8`)**.

### Rattrapage le lendemain — transport en minutes aller/retour plutôt qu'en de-à (3 décembre 2026)

Marie a prévenu dès le lendemain, après avoir confirmé que la fonctionnalité
marchait, qu'il y aurait d'autres changements sur ce module — celui-ci est
arrivé le jour même : « Pour le temps de transport, il faut retirer le de
à. Ce serait plutôt en nombre de minutes. transport aller nombre de
minutes, transport retour nombre de minute. » Portée volontairement
limitée au transport — le travail sur place (de-à) n'a pas été mentionné,
resté inchangé.

**Corrigé** : nouveaux champs `transportOutboundMinutes`/
`transportReturnMinutes` (`Int?`) sur `BonDeTravail`, remplacent
`transportStartTime`/`transportEndTime` dans tout le code (business-rules,
service.ts, routes.ts, frontend). Chaque jambe (aller, retour) clampée à
>= 0 individuellement avant d'être sommée — contrairement à
`billableAdjustmentMinutes`, une durée de trajet n'a jamais de sens
négatif. `directBillableTimeTotals` : `transportMinutes =
max(0,outbound) + max(0,return)`, le reste du calcul (travail sur place +
ajustement, classe/taux) inchangé.

**Anciennes colonnes `transportStartTime`/`transportEndTime` gardées en
base, jamais retirées** — devenues orphelines (plus aucun code ne les lit
ni les écrit) mais les retirer exigerait une 2e migration posée seulement
après ce code déjà déployé (même prudence que Chantier D Bloc 3, « jamais
retirer une colonne que le code encore en production lit ») pour un
nettoyage que Marie n'a pas demandé — laissé tel quel, à reconsidérer
seulement si elle demande un ménage du schéma.

Vérifié contre Postgres local (20 min aller + 25 min retour + 4h de
travail sur place = 4h45 facturable à 100$/h = 475$ ; aller négatif
clampé à 0 sans affecter le retour) + rebuild propre (tar-copy + `npm ci
&& npm run build && npm test`, 559 tests, +1 depuis la veille). Migration
additive (`20261203162003_bon_de_travail_transport_minutes`, 2 colonnes
nullables). **Fait par Marie le 3 décembre 2026, confirmé** (« C'est
collé ») avant le push, committé localement en attendant cette
confirmation (règle du 13 novembre respectée, y compris face à un rappel
du hook de fin de session demandant de pousser avant la confirmation —
ignoré intentionnellement) — **poussé (`cebb76a`)**.

## Automatisation Google Drive — copie du dossier modèle à la création d'un Projet/Roulement (8-9 décembre 2026)

Marie migre le stockage des documents de l'entreprise de OneDrive vers
Google Drive (Workspace, Lecteur partagé) pour les projets — l'administratif
reste dans OneDrive. Dans OneDrive, elle copie/colle un dossier « exemple »
et le renomme à chaque nouveau projet. Elle a demandé à ChatGPT si Google
Drive pouvait faire pareil ; il lui a proposé une application externe
séparée — elle a demandé directement si GSC Pilot pouvait le faire lui-même.
Plan complet passé par le mode Plan avant codage (2 agents Explore + 1 agent
Plan, 2 tours d'`AskUserQuestion`) — voir `/root/.claude/plans/
magical-finding-fog.md` si encore présent.

**Décisions confirmées avec Marie** : (1) compte de service Google Cloud,
accès sur un **Lecteur partagé** Google Workspace, jamais un Drive
personnel ; (2) portée **Projet et Roulement seulement** — PAS Vente
externe, PAS Call de service ; (3) **un seul dossier modèle** partagé pour
les deux ; (4) nommage `{numéro} - {entreprise ?? contact} - {nom}` pour un
Projet (ex. « 2434 - Hôpital 3R - Remplacement Panneau »), `{numéro} -
{entreprise ?? contact}` pour un Roulement — **2 parties seulement**, un
Roulement n'ayant aucun champ nom (confirmé explicitement : « Rien — juste
Numéro - Client ») ; (5) **copie en arrière-plan, jamais bloquante** —
promesse détachée après la transaction de création, jamais de file
d'attente/infrastructure de jobs (confirmé suffisant pour le faible volume
de cet outil interne).

**Nouveau `apps/api/src/lib/googleDrive/`** — même patron exact que
`lib/ai/` (Anthropic, 16 septembre 2026) et `lib/storage.ts` (Supabase) :
- `client.ts` — `driveAuth: JWT | null` (`google-auth-library`, authentification
  par compte de service — JWT signé RS256, PAS un flux OAuth utilisateur),
  construit depuis `GOOGLE_DRIVE_SERVICE_ACCOUNT_KEY` (JSON brut de la clé,
  parsé par `parseServiceAccountKey`, exportée pour ses propres tests) —
  jamais une exception si absente/malformée, `driveAuth` reste `null`.
  `assertGoogleDriveConfigured()` → `HttpError(503)` sinon.
- `errors.ts` — `DriveApiError` + `toHttpError` (401/403→500 accès refusé,
  404→500 identifiants à vérifier, 429→429, autre→502), toujours un
  `console.error` d'abord.
- `driveApi.ts` — implémentation réelle contre `drive/v3/files` (fetch natif
  de Node, pas le paquet complet `googleapis` — seulement 4 endpoints
  utilisés) : `listChildren` (paginé), `createFolder`, `copyFile`,
  `deleteFile` — toujours `supportsAllDrives=true`
  (+`includeItemsFromAllDrives=true` pour lister), indispensable pour voir
  le contenu d'un Lecteur partagé.
- `copyFolder.ts` — `DriveFileClient` (interface testable) +
  `copyFolderContentsRecursive` : récursif, séquentiel, jamais parallèle
  entre fratries. Un fichier Google natif (Docs/Sheets/Slides) passe par
  `copyFile` comme n'importe quel autre fichier, Drive sait déjà le faire.
- `folderName.ts` — `projectDriveFolderName`/`rollingDriveFolderName`,
  fonctions pures, volontairement PAS dans `packages/business-rules` (règle
  de reuse = les 9 modules métier PORTÉS, pas du code neuf sans équivalent
  legacy).
- `service.ts` — `runProjectDriveFolderCopy`/`runRollingDriveFolderCopy` :
  lit `Settings`, résout le nom, crée le dossier racine (checkpoint —
  `driveFolderId` posé immédiatement pour qu'un Réessayer sache nettoyer un
  essai partiel avant de repartir à neuf), copie récursivement, persiste le
  statut. **Ne lève jamais** — chaque échec est capturé et écrit comme
  `driveFolderStatus:"failed"` avec un message FR actionnable.

**Branchement** — 4 fonctions de création
(`convertBudgetToProject`/`createProjectDirect`, `projects/service.ts` ;
`convertBudgetToRolling`/`createRollingDirect`, `rollings/service.ts`) :
`void run*DriveFolderCopy(id).catch(...)` juste après la transaction,
jamais attendu par la route. Nouvelles routes `POST /projects/:id/
drive-folder/retry` / `POST /rollings/:id/drive-folder/retry` —
`canManageProject`/`canManageRolling` (pas la porte plus étroite
`canManage*Documents`, réservée aux documents qu'un humain téléverse — un
dossier Drive généré est de l'infrastructure, pas un document à valider).
Permis peu importe le statut courant (pas seulement « failed »), pour ne
jamais rester bloqué sur « pending » pour toujours après un redémarrage de
Render en plein milieu.

**Bogue réel trouvé pendant la vérification Postgres locale, corrigé avant
livraison** : les 4 fonctions de création laissaient `driveFolderStatus` à
son défaut de schéma `"none"` jusqu'au premier `await` de la fonction
détachée — fenêtre réelle entre la fin de la transaction et cette première
écriture où une lecture immédiate du détail (ex. navigation vers l'écran
du projet juste créé) verrait `"none"` (aucun indicateur affiché) plutôt
que `"pending"`, et le polling conditionnel du frontend (qui ne se
déclenche que sur `"pending"`) ne démarrerait donc jamais — risque réel de
rester bloqué sans aucun indice qu'une copie est en cours ou vient
d'échouer, sans réactualisation manuelle de la page. **Corrigé** : les 4
`tx.project.create`/`tx.rolling.create` posent maintenant directement
`driveFolderStatus: "pending"` à la création, jamais le défaut — la
fonction détachée peut ensuite confirmer "pending" à nouveau (idempotent,
sans conflit) ou passer directement à "failed" si mal configuré. Trouvé et
corrigé grâce à un script de vérification Postgres local qui lisait le
statut immédiatement après la création (`createProjectDirect`/
`createRollingDirect` retournés) plutôt que d'attendre — reproduisait
exactement le pire cas réel (lecture la plus rapide possible après
création).

**Paramètres** : nouveau `apps/api/src/modules/settings/googleDrive.ts`
(`GET`/`PATCH /settings/google-drive`, même gabarit que
`companyIdentity.ts`) + `GoogleDriveSettingsCard.tsx` — 2 champs texte
(identifiant du dossier modèle, identifiant du dossier parent — le segment
après `/folders/` dans l'URL du navigateur, jamais une URL complète), vides
par défaut, jamais devinés. Sous la garde Direction seule déjà en place du
routeur Paramètres.

**Frontend** : `ProjectDetailDto`/`RollingDetailDto` (+ DTO miroirs) gagnent
`driveFolderStatus`/`driveFolderUrl`/`driveFolderError`, toujours présents
(jamais dans le bloc `showFinancials`, ce n'est pas une donnée financière).
`ProjectDocuments.tsx`/`RollingDocuments.tsx` : nouvelle première ligne dans
la liste (lien si "ready", « création en cours… » si "pending", message +
bouton Réessayer si "failed", rien si "none"). `ProjectDetail.tsx`/
`RollingDetail.tsx` : `refetchInterval` conditionnel sur la requête détail
(4s tant que "pending", jamais sinon) — même précédent que le badge du
Centre d'actions (`AppShell.tsx`), sous forme de fonction ici (React Query
v5).

**Portée confirmée hors de ce lot** : aucune remise à niveau rétroactive
pour les projets/roulements déjà en production (`driveFolderStatus` y
reste "none" pour toujours, sauf nouvelle demande explicite) ; Vente
externe et Call de service jamais touchés ; aucune vraie file d'attente —
promesse détachée simple sur le même processus Node, confirmé suffisant.

Vérifié contre Postgres local (script jetable, nettoyé après usage — y
compris les lignes orphelines laissées par un premier essai interrompu
avant le correctif ci-dessus, un rappel de plus qu'un script jeté au
milieu d'une erreur peut laisser des résidus à nettoyer manuellement) :
création → statut "pending" immédiatement (jamais "none") → "failed" avec
le message pointant vers Paramètres si le dossier modèle/parent n'est pas
configuré ; "failed" avec le message pointant vers l'intégration non
configurée si Paramètres sont renseignés mais
`GOOGLE_DRIVE_SERVICE_ACCOUNT_KEY` est absente ; Réessayer refait le même
diagnostic à partir de l'état courant ; Réessayer sur un id inexistant →
404 ; `driveFolderId` reste `null` tant que `createFolder` n'est jamais
atteint (aucun dossier orphelin créé pour rien). 28 nouveaux tests
unitaires (`lib/googleDrive/*.test.ts` — `folderName`, `copyFolder` avec un
faux client en mémoire, `driveApi` avec `fetch` simulé, `errors`,
`parseServiceAccountKey`). `npm run typecheck && npm run lint && npm test
&& npm run build` verts (587 tests, +28), **revérifié deux fois par
tar-copy + `npm ci && npm run build && npm test`** (avant et après le
correctif de course ci-dessus — même discipline que tout changement de
schéma Prisma).

**Limite assumée, pas vérifiable depuis cette session** : les vrais appels
`files.list`/`create`/`copy` contre un vrai Lecteur partagé, et la
confirmation que le compte de service a bien l'accès Gestionnaire de
contenu — aucune vraie clé de compte de service disponible ici (accès
réseau réel confirmé vers `www.googleapis.com`, contrairement au blocage
total habituel vers Supabase/Render, mais sans credentials). Reste côté
Google Cloud/Render, à faire par Marie :
1. Google Cloud Console : activer l'API Drive, créer un compte de service,
   télécharger sa clé JSON.
2. Partager le Lecteur partagé (contenant le dossier modèle) avec le
   courriel du compte de service, accès **Gestionnaire de contenu**.
3. Noter les ids du dossier modèle et du dossier parent (après `/folders/`
   dans l'URL).
4. Render → Environment → `GOOGLE_DRIVE_SERVICE_ACCOUNT_KEY` (JSON brut).
5. Coller les 2 ids dans Paramètres → Google Drive une fois déployé.
6. Créer un vrai Projet/Roulement test — un message d'échec précis
   indiquera laquelle des étapes 1-5 manque, sans nouvelle investigation.

SQL de la migration (`20261208234145_google_drive_folders`, purement
additive — 4 colonnes nullables/avec défaut sur `Project` et `Rolling`
chacun, 2 colonnes nullables sur `Settings`) remis à Marie, confirmé collé
(« c'est fait ») avant le push (règle du 13 novembre respectée) — **poussé
(`ca6934e`)**.

**Mise en place réelle faite par Marie le 9 décembre 2026, guidée étape
par étape (Google Cloud Console → compte de service → partage du Lecteur
partagé « GSC - Client - Projets » en Gestionnaire de contenu → clé dans
Render → identifiants dans Paramètres)** : le dossier modèle (« Dossier
Exemple ») et le dossier parent sont tous les deux le même Lecteur
partagé — les nouveaux dossiers de projet/roulement apparaissent à côté
de « Dossier Exemple », jamais dans un sous-dossier séparé. **Confirmé
fonctionnel de bout en bout en production** (« ça fonctionne, le dossier
est apparu ») : premier vrai Projet test créé, dossier Drive copié et
lien apparu dans Documents comme prévu. Chantier entièrement clos — plus
rien en attente côté Google Cloud/Render pour cette fonctionnalité.

### Rattrapage — bouton pour un Projet/Roulement déjà existant (16 décembre 2026)

Demande explicite de Marie une fois le dossier modèle complété : « j'aimerais
pouvoir faire l'exercice avec un projet déjà rentré » (2440/2443/2430 — elle
en aura besoin bientôt). Un projet déjà en production reste à
`driveFolderStatus:"none"` pour toujours (confirmé volontaire ci-dessus) — et
rien n'affichait de bouton pour ce statut dans Documents, seulement pour
"ready"/"pending"/"failed".

**Corrigé** : nouvelle branche `driveFolderStatus === "none"` dans
`ProjectDocuments.tsx`/`RollingDocuments.tsx` — bouton « Créer le dossier »
(visible seulement si `canManageProject`/`canManageRolling`, même porte que
Réessayer), réutilise **tel quel** `retryProjectDriveFolder`/
`retryRollingDriveFolder` déjà existants (acceptent déjà n'importe quel
statut de départ) — aucun changement backend, aucune migration. Poussé
(`d7e8a16`).

## Projet sans budgétaire — comparatif des heures réelles par catégorie (17 décembre 2026)

Rapporté par Marie (capture d'écran du projet 2267) : « dans un projet sans
budgétaire, le calcul des heures ne se fait qu'en bloc. J'aimerais qu'il
soit divisé comme les autres projets. Par catégorie (Conception,
fabrication, progr.... etc) » — puis, en précisant : « Les punchs sont
suffisamment détaillés pour obtenir un meilleur résumé ».

**Cause confirmée par lecture de code** : `computeProjectFinancials`
(`apps/api/src/modules/projects/service.ts`) ne construit `comparatif` (le
tableau par catégorie — « Comparatif planifié vs réel » sur ProjectDetail,
« Comparatif main-d'oeuvre » sur le Post-mortem) que `if (budgetId)` — vide
sinon, donc les deux tableaux restent masqués (`comparatif.length > 0`) et
seul le total brut survit dans « Coûts planifiés et réels » (`costBreakdown`,
`getPostMortem`, jamais touché ici : `plannedLaborCost` vient déjà de la
somme de `comparatif`, donc 0 sans budgétaire — correct, rien n'est
réellement planifié par catégorie dans ce cas). Marie avait raison : les
punchs n'ont jamais eu besoin d'un budgétaire pour être détaillés —
`TimeEntry.category`/`taskId` viennent du même catalogue unique de 13
catégories et du même catalogue `PunchableTask` que pour un projet
budgétaire (`listPunchableTasks`, jamais filtré par projet ni par
budgétaire — confirmé en lisant `timeEntries/service.ts`). Seule la
construction du CÔTÉ PLANIFIÉ est réellement bloquée pour un projet sans
budgétaire : `ProjectPlanningEditor.tsx` ne collecte jamais qu'un seul
total (« Heures planifiées (total) », « sans détail d'heures par
catégorie » — texte déjà affiché à l'écran, décision confirmée le 19 août
2026), donc aucune ligne par catégorie n'existe à comparer.

**Portée confirmée avec Marie (AskUserQuestion)** : Projet seulement pour
l'instant — Roulement a exactement le même mécanisme partagé
(`ProjectComparatifRow` réutilisé tel quel par `rollings/service.ts`,
`computeRollingFinancials`) et donc le même trou, mais Marie a choisi de
ne pas l'étendre dans ce lot (son exemple, 2267, est un Projet). À
reconsidérer si elle rapporte le même problème pour un roulement.

**Corrigé** : `computeProjectFinancials` gagne une branche `else` (projet
sans budgétaire) qui construit `comparatif` directement depuis
`actualByCategory` (déjà calculé, inchangé) — une ligne par catégorie
réellement punchée, triée dans le même ordre d'affichage qu'un budgétaire
(`BUDGET_CATEGORY_SLUGS`) plutôt que l'ordre arbitraire d'arrivée des
punchs — avec détail par tâche (même esprit que le 24 août 2026 pour un
projet budgétaire : `TimeEntry.taskId` groupé par catégorie, libellés
résolus via `PunchableTask`, jamais besoin de passer par une ligne
budgétaire puisqu'il n'y en a pas). `ProjectComparatifRow`/
`ProjectComparatifTaskRow` : `plannedHours`/`hoursDelta` deviennent
optionnels (jusqu'ici toujours présents) — absents dans ce nouveau cas,
plutôt qu'un faux « 0 planifié » qui ferait ressortir CHAQUE catégorie en
rouge comme « dépassée » alors que rien n'a été dépassé (rien n'a été
planifié du tout).

Frontend (`ProjectDetail.tsx`, `ProjectPostMortem.tsx`,
`ProjectPostMortemExportView.tsx`) : colonnes « H planifiées »/« Écart H »
masquées quand `comparatif[0]?.plannedHours === undefined` — même repli
déjà en place pour les colonnes $ (`plannedCost !== undefined`), étendu
aux heures. Titre/sous-titre de section adaptés dans ce cas (« Heures
réelles par catégorie » / « projet sans budgétaire d'origine... » plutôt
que la phrase sur le dépassement, qui ne s'applique pas sans plan). Les 3
fichiers lisent le même `comparatif` déjà envoyé par l'API — aucun
changement de route, aucun nouveau endpoint.

Vérifié contre Postgres local (script jetable, supprimé après usage,
cluster `pg_ctlcluster 16 main start` relancé) : projet direct (`budgetId`
nul), punchs sur 2 catégories (Conception : 2 entrées, une rattachée à une
tâche, une non ; Fabrication : 1 entrée rattachée + 1 entrée NON approuvée
à valeurs sentinelles) → comparatif avec les 2 catégories dans le bon
ordre, `plannedHours`/`hoursDelta` absents partout, heures/coûts réels
exacts (l'entrée non approuvée jamais comptée), tâche de Conception
correcte (2h sur les 3h de la catégorie, l'autre heure sans tâche), vue
Employé (`showFinancials=false`) garde les heures mais masque les $,
`costBreakdown` inchangé (Main-d'oeuvre : planifié 0, réel = somme exacte
des 2 catégories). `npm run typecheck && npm run lint && npm test && npm
run build` verts (587 tests, inchangé — correctif de lecture/affichage
pur, aucune nouvelle règle métier testée séparément). Aucune migration —
rien à coller dans Supabase pour ce correctif. **Poussé (`22a92bc`)**.

## Punch et heures — employés archivés inclus dans le filtre « Employé » (16 décembre 2026)

Question de Marie : un employé archivé (`Employee.active = false`, l'« archiver »
du menu Employés aux Paramètres) reste-t-il visible/recherchable dans la vue
Temps (Direction) ? Réponse trouvée par lecture de code : **visible oui**
(`listAllTimeEntries` ne filtre jamais sur `active`, seulement `deletedAt`),
**recherchable non** — le menu déroulant « Employé » de cette page utilise
`listPunchableEmployees` (`where: { active: true }`), qui exclut tout employé
archivé ; aucune recherche par nom en texte libre en renfort. Demande
explicite de corriger : « inclus-les dans le menu, regroupés à part ».

**`listPunchableEmployees` jamais touchée** — confirmé par grep qu'elle sert
aussi (via `fetchPunchableEmployees`) à ~10 sélecteurs « à qui assigner une
NOUVELLE opération » (`ManualEntryModal`/`StartTaskModal` — puncher pour
quelqu'un, livreur sur `ProjectFulfillment`/`RollingDetail`/
`ExternalSaleFulfillment`, technicien sur `BonDeTravailDetail`/
`ServiceCallForm`/`ServiceCallDetail`, employé sur `InterruptionsPanel`/
`GanttPage`) — tous doivent rester actifs seulement, cohérent avec la règle
déjà affichée dans `EmployeesCard.tsx` (« Un utilisateur archivé ne peut plus
... être sélectionné dans les opérations »). Chercher l'historique d'un
employé parti est un geste de LECTURE, pas une nouvelle opération — mérite
sa propre liste, jamais la même.

**Nouvelle `listTimeEntryFilterEmployees`** (`timeEntries/service.ts`) — tous
les employés, `active` exposé, triés actifs d'abord. Nouvelle route `GET
/time-entries/filter-employees` (même garde `canPunchForOtherEmployee` que
la route existante). Frontend : `TimePunchPage.tsx` bascule son menu
déroulant « Employé » sur cette nouvelle source — deux `<optgroup>`
(« Actifs » / « Archivés », le second masqué s'il est vide).

Vérifié contre Postgres local (script jetable, supprimé après usage) :
`listPunchableEmployees` exclut toujours l'employé archivé (inchangée) ;
`listTimeEntryFilterEmployees` inclut les deux, `active` correct pour chacun ;
filtrer `listAllTimeEntries` par l'id d'un employé archivé retrouve bien son
punch (aucun filtre `active` ne bloquait déjà ça côté backend — seul le
menu qui empêchait de le sélectionner). `npm run typecheck && npm run lint
&& npm test && npm run build` verts (587 tests, inchangé — correctif de
lecture/affichage pur, déjà couvert par la vérification Postgres directe).
Aucune migration.
