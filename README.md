# opencode-devkit-plugins

Collection de plugins **OpenCode V2** pour le terminal (TUI) et les agents : crédit/gestion OpenRouter, plan de développement vivant et suivi du contexte/mémoire avec compteurs par modèle.

Chaque plugin est un package local autonome (partie serveur `@opencode/plugin` + partie TUI `@opencode/plugin/tui`) à déclarer dans `plugins` de `opencode.json(c)`.

| Plugin | Dossier | Commande | Ce qu'il apporte |
| --- | --- | --- | --- |
| **OpenRouter — crédit & usage** | [`openrouter-plugin/`](openrouter-plugin/) | `/openrouter` | Crédit restant/consommé, usage local et compte par modèle, promotions, orchestrateur de modèles promo/éco |
| **Plan de développement** | [`plan-board-plugin/`](plan-board-plugin/) | `/plan` | Plan vivant par projet : phases, tâches, statuts, priorités, notes et agents responsables (`plan_update`, `plan_get`) |
| **Contexte & mémoire** | [`context-memory-plugin/`](context-memory-plugin/) | `/contexte` | Jauge du contexte, seuil de compaction, cache, empreinte mémoire/instructions, répartition par catégorie et compteurs par modèle |

## Screenshots

### OpenRouter — crédit & usage (`/openrouter`)

![Panneau OpenRouter](screenshots/openrouter-dashboard.png)

### Plan de développement (`/plan`)

![Panneau Plan de développement](screenshots/plan-board-dashboard.png)

### Contexte & mémoire (`/contexte`)

![Panneau Contexte & mémoire](screenshots/context-memory-dashboard.png)

## Installation

Ajoutez les dossiers des plugins dans `plugins` de votre `opencode.json(c)` :

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "C:/chemin/vers/opencode-devkit-plugins/openrouter-plugin",
    "C:/chemin/vers/opencode-devkit-plugins/plan-board-plugin",
    "C:/chemin/vers/opencode-devkit-plugins/context-memory-plugin"
  ]
}
```

La configuration est rechargée à chaud, sans redémarrage.

## Développement

Chaque plugin possède ses propres dépendances et scripts :

```bash
cd openrouter-plugin && bun install && bun test && bun run typecheck
cd plan-board-plugin && bun install && bun test && bun run typecheck
cd context-memory-plugin && bun install && bun test && bun run typecheck
```

Les aperçus TUI se rendent avec `test/ui-preview.tsx` dans chaque plugin, par exemple :

```bash
bun --preload @opentui/solid/preload test/ui-preview.tsx panel 112 58
```

## Licence

MIT — voir `LICENSE` dans chaque plugin.
