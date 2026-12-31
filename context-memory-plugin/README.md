# opencode-context-memory

Plugin OpenCode V2 qui affiche en temps réel **l'état du contexte**, **la mémoire / les instructions persistantes** et un **compteur par modèle** dans la TUI.

- **Panneau `/contexte`** : jauge du contexte (utilisé / limite, seuil de compaction, réserve, cache, médias), empreinte mémoire du prompt (prompt système, outils, skills, MCP, AGENTS.md), entrées d'instructions persistantes, répartition détaillée du contexte par catégorie (fichiers lus, Code Mode, shell, raisonnement, conversation…) et compteurs par modèle.
- **Barre latérale** : carte compacte avec la jauge, la mémoire, le cache, l'état de compaction et le modèle le plus utilisé.
- **Pied de page du prompt** : `CTX 13 % · MÉM 38,4k`, coloré selon le remplissage du contexte.
- **Compteurs par modèle** : étapes, tokens (entrée, sortie, raisonnement, cache), coût et part relative, triables par étapes, tokens ou coût.
- **Temps réel** : mise à jour sur les événements de session (`session.usage.updated`, `session.step.ended`, compaction, changement de modèle, instructions…) avec un rafraîchissement de secours toutes les 20 s.

## Aperçu du panneau

![Panneau Contexte & mémoire — contexte, mémoire, répartition et compteurs par modèle](../screenshots/context-memory-dashboard.png)

```text
  ◆ Contexte & mémoire · Refonte du portail client                         actualisé à l'instant

  ┌──────────────────────────────────────────────────────────────────────────────────────────┐
  │ Contexte                                               source mesurée · 18 étape(s)     │
  │ ████░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ 13 %                                                 │
  │ 136k / 1M tokens                                                                        │
  │ Compaction auto à 891k (15 % du seuil) · réserve 157k                                   │
  │ Modèle : openrouter/deepseek/deepseek-v4.1-flash-1214                                   │
  └──────────────────────────────────────────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────────────────────────────────────────┐
  │ Mémoire & instructions                                          38,4k (28 % du contexte) │
  │ Code Mode              █████████░░░░░░░    22,4k          58 %                          │
  │ Skills                 ████░░░░░░░░░░░░     9,2k          24 %                          │
  │ Catalogue d'outils     ███░░░░░░░░░░░░░     6,1k          16 %                          │
  │ Prompt de base         ░░░░░░░░░░░░░░░░      596           2 %                          │
  │ MCP                    ░░░░░░░░░░░░░░░░      139          <1 %                          │
  │ Instructions persistantes : 2 entrée(s)                                                 │
  │ projet/conventions Toujours lancer bun test avant de livrer.                            │
  └──────────────────────────────────────────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────────────────────────────────────────┐
  │ Compteurs par modèle                                             tri : étapes · 3 modèle(s) │
  │ 71 session(s) · 2830 étapes · 247 prompts · 410M tokens · 17,61 $                        │
  │ openai/gpt-6.3-astra                                      914 étapes     119M       0 $  │
  │ █████████░░░░░░░░░ entrée 2,1M · sortie 495k · raisonnement 32,1k · cache 116M          │
  │ openrouter/deepseek/deepseek-v4.1-flash-1214              730 étapes     167M    0,81 $  │
  │ ███████░░░░░░░░░░░ entrée 3,7M · sortie 337k · raisonnement 366k · cache 163M           │
  └──────────────────────────────────────────────────────────────────────────────────────────┘

  [r] actualiser · [f] plein écran · [s] tri modèles : étapes · [c] afficher les détails · Échap fermer
```

## Installation

Plugin local OpenCode V2 (`2.7+`). Ajoutez son dossier dans `plugins` de `opencode.json(c)` :

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "C:/chemin/vers/openrouter-plugin",
    "C:/chemin/vers/plan-board-plugin",
    "C:/chemin/vers/context-memory-plugin"
  ]
}
```

La configuration est rechargée à chaud, sans redémarrage. Le plugin est en lecture seule : le serveur ne sert qu'à déclarer l'identifiant du plugin, la partie TUI interroge directement l'API OpenCode via `context.client`.

## Utilisation

### Commandes TUI

- **`/contexte`** (alias `/context`, `/ctx`, `/memoire`, `/memory`) : ouvre le panneau « Contexte & mémoire » dans la session courante. Sur l'écran d'accueil, affiche le résumé du contexte (si une session est active) et les compteurs par modèle dans une boîte de dialogue.
- **Palette** : « Contexte & mémoire : ouvrir » et « Contexte & mémoire : actualiser ».

### Touches du panneau

- `r` actualiser (contexte + instructions + compteurs modèles),
- `f` plein écran,
- `s` changer le tri des compteurs par modèle (`étapes` → `tokens` → `coût`),
- `c` afficher / masquer les détails (top éléments par catégorie, détail du prompt système et des outils, toutes les entrées d'instructions, tous les modèles actifs),
- `Échap` fermer le panneau.

### Ce que mesure chaque partie

- **Contexte** : `estimatedTotal` (ou `measured`) par rapport à `window.limit`, seuil de compaction automatique (`compactionTrigger`), réserve, dernier appel (sortie / raisonnement), état de compaction de la session.
- **Cache & session** : tokens d'entrée et de cache (lu / écrit) du dernier appel et de toute la session, échecs de cache, médias, coût et tokens cumulés de la session.
- **Mémoire & instructions** : empreinte des catégories persistantes du prompt (`baseline`, `codemode`, `cm_catalog`, `mcp`, `skills`, `agents`, `agents_global`, `agents_local`, `notices`) + entrées d'instructions de session fournies via l'API (`experimental.session.instructions.entry.list`). Les fichiers `AGENTS.md` et instructions configurées apparaissent dans ces catégories.
- **Répartition du contexte** : toutes les catégories de `contextUsage.buckets` (fichiers lus, Code Mode, shell, raisonnement, conversation, etc.) avec leur part du contexte ; `[c]` affiche les plus gros éléments de chaque catégorie.
- **Compteurs par modèle** : `experimental.session.stats` agrégé sur toutes les sessions : nombre d'étapes, tokens (entrée, sortie, raisonnement, cache lu/écrit), coût et part relative de chaque modèle actif.

## Développement

```bash
bun install
bun test
bun run typecheck
bun --preload @opentui/solid/preload test/ui-preview.tsx panel 112 58
```
