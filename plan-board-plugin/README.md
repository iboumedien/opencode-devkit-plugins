# opencode-plan-board

Plugin OpenCode V2 qui affiche un **plan de développement vivant** : tâches, statuts d'avancement et **agent(s) responsable(s)**, dans la TUI (panneau `/plan`, barre latérale, pied de page) et via des outils pour les agents (`plan_update`, `plan_get`).

- **Serveur** : stocke le plan par projet, expose l'outil `plan_update` (créer / remplacer) et `plan_get` (relire), ainsi qu'un RPC `dev-plan`.
- **TUI** : panneau « Plan de développement » avec barre de progression, phases, statuts, notes, agents ; carte compacte dans la barre latérale ; `PLAN x/y` dans le pied de page d'accueil ; commande `/plan`.
- **Temps réel** : dès qu'un agent appelle `plan_update`, le panneau et la barre latérale se mettent à jour via l'événement RPC `updated`, sans actualisation manuelle.

## Aperçu du panneau

![Panneau Plan de développement — phases, tâches, statuts et agents](../screenshots/plan-board-dashboard.png)

```text
  ◆ Plan de développement · portail-client                                   actualisé à l'instant

  Refonte du portail client
  Moderniser le portail en trois étapes : socle, panneau d'administration, déploiement.

  ┌────────────────────────────────────────────────────────────────────────────────────────────┐
  │ █████████░░░░░░░░░░░░░░░░░░░ 33 %                                             2/6 terminés │
  │ En cours 2  À faire 1  Bloqué 1  Terminé 2  Annulé 1                                       │
  └────────────────────────────────────────────────────────────────────────────────────────────┘

  Phase 1 — Socle · 2/2 terminés
  ✓ Initialiser le socle Next.js, TypeScript strict et Vitest                             @build
    Typecheck et tests verts
  ✓ Modéliser les tâches et leurs statuts                                                 @build

  Phase 2 — Interface · 0/3 terminés
  ◐ Créer le panneau OpenTUI (progression, phases, agents)                          @build @Itri
    priorité haute
  ◐ Ajouter la carte barre latérale et le pied de page                                     @Itri
  ○ Documenter l'outil plan_update pour les agents                                        @Benna
    priorité moyenne

  Phase 3 — Mise en production · 0/1 terminés
  ✖ Déployer le tableau de bord sur le VPS                                       @Benna @Amessas
    En attente de l'accès au VPS
  – Ancienne maquette Figma                                                               @build

  Agents
  @Benna 2 tâche(s) · 2 active(s) · 0 terminée(s)
  @Itri 2 tâche(s) · 2 active(s) · 0 terminée(s)
  @build 4 tâche(s) · 1 active(s) · 2 terminée(s)
  @Amessas 1 tâche(s) · 1 active(s) · 0 terminée(s)

  [r] actualiser · [f] plein écran · [c] masquer les tâches terminées · Échap fermer
```

Barre latérale :

```text
──────────────────────────────────────────
 ◆ Plan de développement             33 %
 Refonte du portail client
 █████░░░░░░░░░░░ 33 %
 2/6 terminés · 2 en cours · 1 bloqué(s)

 ◐ Créer le p...es, agents)  @build @Itri
 ◐ Ajouter la...ied de page         @Itri
 ✖ Déployer l... sur le VPS       @Benna…

 /plan · r actualiser
```

## Installation

Le plugin est un plugin local OpenCode V2 (`2.7+`). Ajoutez son dossier dans `plugins` de `opencode.json(c)` :

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "C:/chemin/vers/openrouter-plugin",
    "C:/chemin/vers/plan-board-plugin"
  ]
}
```

La configuration est rechargée à chaud, sans redémarrage. Alternative : copiez ce dossier dans `.opencode/plugins/plan-board/` (ou `~/.config/opencode/plugins/plan-board/`) pour une découverte automatique.

Aucune option n'est obligatoire. Le plan est stocké dans le stockage durable du plugin OpenCode, **par projet** (`plan/project/<projectID>`, ou `plan/dir/<dossier>` si le projet n'a pas d'identifiant). Deux worktrees d'un même projet partagent donc le même plan.

## Utilisation

### Commandes TUI

- **`/plan`** (alias `/devplan`, `/planboard`) : ouvre le panneau « Plan de développement » dans la session courante. Sur l'écran d'accueil, affiche le résumé dans une boîte de dialogue.
- **Palette** : « Plan de développement : ouvrir » et « Plan de développement : actualiser ».
- **Touches du panneau** :
  - `r` actualiser,
  - `f` plein écran,
  - `c` masquer / afficher les tâches terminées et annulées,
  - `Échap` fermer le panneau.
- **Barre latérale** : titre du plan, barre de progression, compteurs et 3 tâches actives prioritaires (en cours, puis bloquées, puis à faire) avec leurs agents.
- **Pied de page d'accueil** : `PLAN 2/6` (masqué s'il n'y a pas de plan).

### Outils pour les agents

Les outils sont exposés sous le namespace `plan` (noms effectifs `plan_update` et `plan_get`, appelables aussi via Code Mode : `tools.plan.update` / `tools.plan.get`).

#### `plan_update`

Crée ou **remplace** le plan complet du projet. L'agent doit envoyer la liste complète des tâches à chaque appel (comme `todowrite`) ; une liste vide efface le plan.

```jsonc
{
  "title": "Refonte du portail client",
  "summary": "Moderniser le portail en trois étapes.",
  "tasks": [
    {
      "id": "t1",
      "title": "Initialiser le socle Next.js",
      "status": "done",
      "agents": ["build"],
      "phase": "Phase 1 — Socle",
      "notes": "Typecheck et tests verts"
    },
    {
      "title": "Créer le panneau OpenTUI",
      "status": "in_progress",
      "agents": ["build", "Itri"],
      "phase": "Phase 2 — Interface",
      "priority": "high"
    },
    {
      "title": "Déployer sur le VPS",
      "status": "blocked",
      "agent": "Benna",
      "phase": "Phase 3 — Production",
      "notes": "En attente de l'accès au VPS"
    }
  ]
}
```

Champs d'une tâche :

| Champ | Obligatoire | Description |
| --- | --- | --- |
| `title` | oui | Description courte de la tâche (`content` accepté comme alias). |
| `status` | non | `todo` (défaut), `in_progress`, `blocked`, `done`, `cancelled`. Les alias français (`à faire`, `en cours`, `bloqué`, `terminé`, `annulé`) et anglais (`pending`, `completed`, …) sont normalisés. |
| `agents` | non | Tableau d'agents responsables, par exemple `["build"]`, `["Benna", "Itri"]`. |
| `agent` | non | Raccourci pour un seul agent. |
| `phase` | non | Regroupement affiché comme section (ordre d'apparition conservé). |
| `notes` | non | Détail, blocage ou prochaine étape (`description` accepté comme alias). |
| `priority` | non | `low`, `medium`, `high` (affiché pour `medium` et `high`). |
| `id` | non | Identifiant stable ; généré (`task-1`, …) si absent et rendu unique en cas de doublon (même face à un id déjà suffixé comme `x-2`). |

Règles utiles :

- Si aucune tâche ne précise d'agent, **l'agent appelant est utilisé automatiquement** (`context.agent`, par exemple `build` ou `general`). Un plan a donc toujours au moins un agent lisible.
- `title` et `summary` sont conservés du plan précédent s'ils ne sont pas fournis ; `summary: ""` efface le résumé.
- Le plan est enregistré immédiatement et poussé à la TUI ; `plan_update` renvoie un résumé (progression, statuts, agents) suivi du plan en Markdown.
- En cas d'erreur de validation (titre manquant, `tasks` non tableau…), le plan existant n'est pas modifié.

#### `plan_get`

Relit le plan courant du projet (Markdown + métadonnées : plan, statistiques, agents, projet). À utiliser avant `plan_update` pour ne pas perdre de tâches existantes.

### Comportement attendu de l'agent

Le plugin invite les agents à utiliser `plan_update` proactivement pour toute tâche de développement en plusieurs étapes, et à mettre à jour les statuts au fur et à mesure (`in_progress` au démarrage, `done` uniquement après vérification réelle, `blocked` avec une note si un blocage apparaît). Exemple de demande :

```text
Crée le plan de développement de la refonte du panier avec les étapes, leur statut et les agents responsables.
Passe la tâche « API panier » en cours, avec build et Benna.
Marque la tâche « Tests panier » comme terminée.
```

## Statuts et calculs

| Statut | Libellé | Marqueur | Couleur |
| --- | --- | --- | --- |
| `todo` | À faire | `○` | texte atténué |
| `in_progress` | En cours | `◐` | info (bleu) |
| `blocked` | Bloqué | `✖` | erreur (rouge) |
| `done` | Terminé | `✓` | succès (vert) |
| `cancelled` | Annulé | `–` | très atténué |

- **Progression** = `done / (total - cancelled)` : les tâches annulées ne comptent ni au numérateur ni au dénominateur.
- **Actives** = `todo + in_progress + blocked`.
- **Agents** : chaque tâche compte pour chaque agent qui y figure (dédupliqué par tâche, insensible à la casse). Le panneau affiche pour chaque agent le nombre de tâches, d'actives, de terminées et d'annulées (`total = actives + terminées + annulées`) ; le tri met les agents les plus actifs en premier.
- **Phases** : groupement par champ `phase`, dans l'ordre où les phases et les tâches apparaissent.

## RPC

Le plugin expose le RPC `dev-plan` :

- `snapshot` : entrée `{}`, sortie `{ "snapshot": { ... } }` (plan, stats, agents, projet, `hasPlan`) ;
- événement `updated` : `{ "snapshot": { ... } }` émis à chaque mise à jour du plan.

```ts
import { DevPlanRpc } from "./src/rpc.ts"

const rpc = client.rpc(DevPlanRpc)
const { snapshot } = await rpc.snapshot({}, { location: { directory: "/chemin/projet" } })
const stop = rpc.events.on("updated", (event) => console.log(event.data.snapshot))
```

En HTTP : `POST /api/rpc/dev-plan/snapshot` avec `{ "input": {} }` et l'en-tête de localisation habituel (`x-opencode-directory`). L'événement est diffusé sous `rpc.dev-plan.updated`.

La TUI filtre les événements par localisation (workspace ou dossier) pour n'appliquer que les mises à jour du projet courant.

## Limites et précisions

- **Un plan par projet** : `plan_update` remplace le plan du projet courant ; il n'y a pas d'historique des versions précédentes.
- **Pas de synchronisation avec `todowrite`** : le plan board est indépendant de la liste `todowrite` native d'OpenCode. Un agent qui n'appelle que `todowrite` ne remplit pas ce panneau ; le plan board reste vide jusqu'au premier `plan_update`.
- **Agents** : les noms d'agents sont libres (agents OpenCode comme `build`, `plan`, `general`, ou noms métier comme `Benna`, `Itri`, `Tafat`, `Amessas`). Aucune validation d'existence n'est faite.
- **Taille** : jusqu'à 300 tâches et 12 agents par tâche ; titres 500 caractères, notes 2000.
- **Stockage** : stockage durable du plugin OpenCode (survit aux redémarrages et aux rechargements de plugin). En cas d'échec d'écriture, le plan reste actif en mémoire et l'outil le signale.
- **Multi-projets** : chaque projet a son propre plan ; ouvrez `/plan` dans une session du projet concerné.

## Développement

```sh
npm install
npm run typecheck
bun test
bun --preload @opentui/solid/preload test/ui-preview.tsx panel 100 36
bun --preload @opentui/solid/preload test/ui-preview.tsx panel 58 32
bun --preload @opentui/solid/preload test/ui-preview.tsx sidebar 42 22
bun --preload @opentui/solid/preload test/ui-preview.tsx empty 72 18
```

Structure :

```text
src/
  index.ts       Plugin serveur : stockage par projet, outils plan.update / plan.get, RPC
  tui.tsx        Plugin TUI : commandes, keymaps, slots, état réactif, filtrage par localisation
  views.tsx      Composants OpenTUI (panneau, barre latérale, pied de page)
  plan.ts        Normalisation, statistiques, agents, phases, parsing du stockage
  format.ts      Formatage français, barre de progression, rapports Markdown
  rpc.ts         Contrat RPC partagé (dev-plan)
  types.ts       Types du plan et du snapshot
test/
  plan.test.ts, format.test.ts, tui.test.tsx
  ui-preview.tsx  Harnais de rendu OpenTUI
```

## Licence

MIT
