# opencode-openrouter-credits

Plugin OpenCode V2 pour suivre **le crédit OpenRouter restant**, **le crédit en cours / consommé** et **l'usage par modèle** directement dans le terminal et via des outils pour l'agent — avec un **orchestrateur de modèles** qui bascule automatiquement vers le modèle le moins cher par tâche, en priorité parmi les promotions en cours.

- **Serveur** : interroge l'API OpenRouter (`/key`, `/credits`, `/analytics/query`), écoute les événements d'OpenCode et conserve un registre local d'usage par message.
- **Orchestrateur** : classe chaque requête (rapide, code, raisonnement, rédaction, traduction, résumé, vision) et remplace le modèle OpenRouter au moment de la requête par le moins cher éligible. Mode `promo` (défaut) : la promo la moins chère, avec repli sur le moins cher hors promo. Mode `eco` : le moins cher tous modèles confondus, prix promo appliqués.
- **TUI** : carte dans la barre latérale, indicateur dans le pied de page d'accueil, panneau `/openrouter` complet et commandes de palette (dont activation/désactivation de l'orchestrateur et bascule promo/éco).
- **Outils agent** : `openrouter_balance`, `openrouter_usage`, `openrouter_promos` et `openrouter_orchestrator`.
- **Promotions** : liste des 5 meilleurs modèles en promo (remise, prix remisés par million de tokens, popularité), dans le panneau et via l'outil agent.
- **RPC** : contrat `openrouter-credits` (`snapshot`, `configureOrchestrator`, événement `updated`) pour les autres clients ou plugins.

## Aperçu du panneau

![Panneau OpenRouter — crédit, orchestrateur, promotions et usage par modèle](../screenshots/openrouter-dashboard.png)

```text
  ◆ OpenRouter crédit & usage                              actualisé à l'instant

  CRÉDIT EN COURS

  ┌───────────────────────────┐ ┌───────────────────────────┐ ┌───────────────────────────┐
  │ CRÉDIT RESTANT            │ │ CRÉDIT CONSOMMÉ           │ │ CE MOIS (CLÉ)             │
  │ 15,48 $                   │ │ 4,52 $                    │ │ 3,41 $                    │
  │ Compte OpenRouter         │ │ sur 20,00 $ achetés       │ │ auj. 0,15 $ · sem. 0,19 $ │
  └───────────────────────────┘ └───────────────────────────┘ └───────────────────────────┘

   Compte : 20,00 $ achetés · 4,52 $ consommés
   Clé sk-or-v1-a29...fee : plafond 26,32 $ / 30,00 $ (reset monthly) · auj. 0,15 $ · ...

  Orchestrateur de modèles                                    activé · mode promo
  Bascule automatique par requête vers le modèle en promotion le moins cher éligible.
  Fournisseur : openrouter

  │ MODÈLE CHOISI PAR L'ORCHESTRATEUR · CODE
  │ ~deepseek/deepseek-flash-latest — DeepSeek: Flash Latest
  │ promo -70 % · coût estimé 0,0006 $ / requête

  Tâche          Modèle                            Remise Entrée / M Sortie / M Coût / req.
  Rapide         upstage/solar-mini-4-5            -70 %    0,030 $     0,12 $  0,000083 $
  Code           ~deepseek/deepseek-flash-latest   -70 %    0,045 $     0,18 $    0,0006 $
  Raisonnement   upstage/solar-pro-4-contributor   -70 %    0,090 $     0,36 $    0,0012 $
  Rédaction      tencent/hy4.1-flash               -50 %    0,035 $     0,14 $    0,0002 $
  Traduction     tencent/hy4.1-flash               -50 %    0,035 $     0,14 $    0,0002 $
  Résumé         ~deepseek/deepseek-v4-flash-latest -70 %   0,13 $      0,40 $    0,0013 $
  Vision         mistralai/mistral-5-flash         -50 %    0,084 $     0,24 $    0,0004 $

  Dernière décision : Code · openai/gpt-6.3-astra → deepseek-flash-latest · 17:44:30

  Modèles en promotion
  37 modèle(s) en promotion · top 5 par remise · prix en USD par million de tokens

  Modèle                                    Remise   Entrée / M   Sortie / M   Requêtes
  upstage/solar-mini-4-5                     -70 %      0,030 $      0,12 $    258,4 M
  ~deepseek/deepseek-flash-latest            -70 %      0,045 $      0,18 $     37,3 M
  tencent/hy4.1-flash                        -50 %      0,035 $      0,14 $    206,6 M

  Modèles · OpenCode (local)
  1,50 $ · 3 requête(s) · 2,4 k tokens · aujourd'hui 0,50 $ · ce mois 1,50 $ · depuis le 01 déc. 2026

  Modèle                                  Requêtes   Tokens      Coût    Part
  openai/gpt-6.3-astra                          2      2 k    1,20 $    80 %
  deepseek/deepseek-v4.1-flash-1214             1      400    0,30 $    20 %

  Modèles · Compte OpenRouter (mois en cours, UTC)
  ...

  [r] actualiser · [f] plein écran · Échap fermer
```

Barre latérale :

```text
──────────────────────────────────────────
 ◆ OpenRouter                 à l'instant
 Crédit restant                   15,48 $
 Crédit consommé                   4,52 $
 Ce mois                           3,41 $

 MODÈLE CHOISI · CODE
 deepseek-flash-latest              -70 %

 MODÈLES · OPENCODE
 openai/gpt-6.3-astra              1,20 $
 deepseek-v4.1-flash-1…            0,30 $

 /openrouter · r actualiser
```

## Installation

Le plugin est un plugin local OpenCode V2 (OpenCode `2.7+`). Ajoutez son dossier dans `plugins` de `opencode.json(c)` (global ou projet) :

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "C:/chemin/vers/openrouter-plugin"
  ]
}
```

Ou sous forme d'objet avec options :

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "C:/chemin/vers/openrouter-plugin",
      "options": {
        "refreshInterval": 60,
        "backfillSessions": 50,
        "lowBalanceThreshold": 5
      }
    }
  ]
}
```

> Les tableaux `plugins` des différents fichiers de configuration sont fusionnés : si vous avez déjà des plugins, ajoutez simplement cette entrée sans supprimer les autres. La configuration est rechargée à chaud, aucun redémarrage n'est nécessaire.

Alternative : copiez ce dossier dans `.opencode/plugins/openrouter-credits/` (ou `~/.config/opencode/plugins/openrouter-credits/`) pour qu'OpenCode le découvre automatiquement.

### Clé API : zéro configuration

Par défaut, le plugin récupère automatiquement la clé du provider OpenCode dont l'identifiant est `openrouter` (ou dont l'URL de base pointe vers `openrouter.ai`), comme celui-ci :

```jsonc
{
  "provider": {
    "openrouter": {
      "npm": "@ai-sdk/openai-compatible",
      "options": {
        "baseURL": "https://openrouter.ai/api/v1",
        "apiKey": "sk-or-v1-..."
      }
    }
  }
}
```

Ordre de recherche de la clé d'inférence : `options.apiKey` → variable `OPENROUTER_API_KEY` → provider OpenCode.

Pour le **solde du compte** et l'**usage par modèle côté compte**, une clé de gestion est nécessaire côté OpenRouter :

```sh
export OPENROUTER_MANAGEMENT_KEY="sk-or-v1-..."
```

ou dans les options : `"managementKey": "sk-or-v1-..."`.

Sans clé de gestion, le plugin essaie quand même `/credits` avec la clé d'inférence (cela fonctionne sur les comptes personnels et certaines clés admin) et affiche le plafond de la clé en repli. L'analytique par modèle du compte, elle, exige une clé de gestion.

## Options

| Option | Type | Défaut | Rôle |
| --- | --- | --- | --- |
| `apiKey` | `string` | auto | Clé d'inférence OpenRouter. Prioritaire sur l'environnement et le provider. |
| `managementKey` | `string` | `OPENROUTER_MANAGEMENT_KEY` | Clé de gestion pour `/credits` et `/analytics/query`. |
| `baseUrl` | `string` | URL du provider ou `https://openrouter.ai/api/v1` | Racine de l'API OpenRouter. |
| `refreshInterval` | `number` (secondes) | `60` | Intervalle de rafraîchissement distant. Minimum `15`. |
| `providers` | `string[]` ou `"a,b"` | `["openrouter"]` | Fournisseurs OpenCode dont l'usage local est suivi. Le provider OpenRouter détecté est ajouté automatiquement. |
| `backfill` | `boolean` | `true` | Importe une seule fois l'historique des sessions OpenCode récentes. |
| `backfillSessions` | `number` | `50` | Nombre maximal de sessions récentes scannées lors de l'import (0 à 500). |
| `analytics` | `boolean` | `true` | Interroge `/analytics/query` quand une clé de gestion est disponible. |
| `promos` | `boolean` | `true` | Charge la liste des modèles en promotion depuis le catalogue public OpenRouter (sans clé). |
| `orchestrator` | `boolean` \| `"promo"` \| `"eco"` \| objet | `{ enabled: true, mode: "promo", applyTo: ["primary", "compaction", "title", "generate"], routes: {} }` | Orchestrateur de modèles : bascule automatique par requête vers le modèle le moins cher (voir la section dédiée). `false` désactive tout routage. |
| `lowBalanceThreshold` | `number` (USD) | `5` | Seuil de l'alerte TUI « crédit faible ». `0` désactive l'alerte. |

## Utilisation

### Dans le TUI

- **`/openrouter`** (alias `/credits`, `/solde`) : ouvre le panneau « OpenRouter : crédit & usage » dans la session courante. Sur l'écran d'accueil (sans session), affiche le même résumé dans une boîte de dialogue.
- **Palette de commandes** : « OpenRouter : crédit & usage », « OpenRouter : actualiser le crédit », « OpenRouter : orchestrateur activer / désactiver » et « OpenRouter : orchestrateur mode promo / éco ».
- **Touches du panneau** : `r` actualiser, `f` plein écran, `Échap` fermer (géré par le plugin via `ui.panel.close()`).
- **Orchestrateur de modèles** : le panneau et la barre latérale affichent le **modèle choisi par l'orchestrateur** (identifiant et nom lisible, tâche, remise, coût estimé), avec la mention `(route par défaut)` avant la première requête. Le panneau ajoute l'état (activé/désactivé, mode `promo` ou `eco`, fournisseur), la table des routes par tâche (modèle, remise, prix d'entrée/sortie effectifs, coût estimé par requête, `★` pour une route forcée) et la dernière décision de basculement.
- **Modèles en promotion** : le panneau affiche le top 5 des modèles en promo (remise, prix d'entrée et de sortie par million de tokens, requêtes récentes). Tri par remise décroissante, départagé par la popularité ; les modèles en promo étant peu nombreux, tout est rafraîchi au plus toutes les 5 minutes.
- **Barre latérale** : crédit restant, crédit consommé, dépense du mois et top 3 des modèles.
- **Pied de page d'accueil** : `OR 15,48 $`.
- **Alerte** : toast unique quand le crédit restant passe sous `lowBalanceThreshold` (se réarme après une recharge).

### Outils pour l'agent

L'agent peut appeler :

- **`openrouter_balance`** (`{ "refresh"?: boolean }`) : crédit restant, crédit consommé, plafond de la clé, dépenses journalière/hebdomadaire/mensuelle, suivi local.
- **`openrouter_usage`** (`{ "refresh"?: boolean, "source"?: "local" | "account" | "both", "limit"?: 1..100 }`) : usage par modèle.
- **`openrouter_promos`** (`{ "refresh"?: boolean, "sort"?: "discount" | "popularity", "limit"?: 1..50 }`) : modèles en promotion, 5 par défaut. `sort: "discount"` (défaut) classe par remise la plus forte puis par popularité ; `sort: "popularity"` classe les modèles en promo les plus utilisés en premier.
- **`openrouter_orchestrator`** (`{ "refresh"?: boolean, "prompt"?: string, "task"?: "quick" | "code" | "reasoning" | "writing" | "translation" | "summarization" | "vision", "mode"?: "promo" | "eco", "apply"?: boolean }`) : sans `prompt` ni `task`, affiche la table de routage complète. Avec `prompt` ou `task`, classe la tâche et recommande le modèle le moins cher avec prix effectif, coût estimé et alternatives ; `mode` permet de prévisualiser l'autre mode sans le changer. `apply: true` bascule en plus le modèle sélectionné de la session courante sur cette route (sans `prompt`/`task`, applique la route `quick`).

Exemples de demandes :

```text
Combien me reste-t-il de crédit OpenRouter ?
Quel modèle OpenRouter m'a coûté le plus cher ce mois-ci ?
Actualise mon solde OpenRouter et détaille l'usage par modèle.
Quelles sont les 5 meilleures promos de modèles OpenRouter en ce moment ?
Quel modèle le moins cher devrais-je utiliser pour résumer ce document ?
Affiche la table de routage de l'orchestrateur et explique pourquoi le code part sur ce modèle.
Passe l'orchestrateur en mode éco et désactive-le.
```

### RPC / HTTP

Le plugin expose le RPC `openrouter-credits` :

- méthode `snapshot` : entrée `{ "refresh": false }`, sortie `{ "snapshot": { ... } }` (le snapshot contient l'état `orchestrator` : mode, routes, dernière décision) ;
- méthode `configureOrchestrator` : entrée `{ "enabled"?: boolean, "mode"?: "promo" | "eco" }`, sortie `{ "snapshot": { ... } }` ; modifie l'orchestrateur à chaud pour la durée de vie du plugin ;
- événement `updated` : `{ "snapshot": { ... } }`.

```ts
import { OpenRouterCreditsRpc } from "./src/rpc.ts"

const rpc = client.rpc(OpenRouterCreditsRpc)
const { snapshot } = await rpc.snapshot({ refresh: true })
await rpc.configureOrchestrator({ enabled: true, mode: "promo" })
const stop = rpc.events.on("updated", (event) => console.log(event.data.snapshot.orchestrator))
```

En HTTP : `POST /api/rpc/openrouter-credits/snapshot` avec `{ "input": { "refresh": true } }`, ou `POST /api/rpc/openrouter-credits/configureOrchestrator` avec `{ "input": { "mode": "eco" } }`.

## Orchestrateur de modèles (bascule automatique par tâche)

L'orchestrateur est **activé par défaut** pour les requêtes servies par le provider OpenRouter (`openrouter`, ou l'identifiant du provider détecté pointant vers OpenRouter). Il ne modifie pas le modèle sélectionné de la session : à chaque requête, il classe la tâche et remplace le modèle utilisé **pour cette requête uniquement** via le hook `experimental.model.resolve` d'OpenCode. Si la session utilise un autre provider (Anthropic, OpenAI, etc.), il ne touche à rien, même si celui-ci est ajouté à l'option `providers` pour le suivi d'usage. `"orchestrator": false` dans les options désactive tout routage.

### Comment il choisit

1. **Tâche** : le texte du prompt est classé par mots-clés français/anglais (et par la présence d'une image jointe). Les demandes auxiliaires sont traitées directement : `title` → tâche `quick` avec une sortie minuscule (24 tokens), `compaction` → tâche `summarization` avec ~24 k tokens d'entrée, `generate` → tâche de la session ou `quick`.
2. **Éligibilité** : seuls les modèles chat actifs du **même provider** que la requête sont candidats. Une requête primaire exige un modèle qui supporte les **outils** (sinon l'agent ne peut pas travailler) ; une image jointe exige l'entrée **image** ; le contexte et la sortie maximale doivent couvrir le budget de la tâche.
3. **Prix effectif** : le tarif OpenRouter du modèle est remplacé par le **prix promotionnel** du catalogue quand le modèle est en promo (correspondance par slug, alias `~…`, suffixe de date de version), ou par `experimental.promotion` (facteur + date de fin) sinon. Un prix promo n'est jamais supérieur au prix liste.
4. **Choix** :
   - **mode `promo` (défaut)** : parmi les modèles éligibles **en promotion**, prend celui dont le **coût estimé est le plus bas** (pas forcément la remise la plus forte : un modèle à -40 % peut être moins cher qu'un modèle à -70 %). S'il n'y a aucune promo éligible, prend le modèle le moins cher hors promo.
   - **mode `eco`** : prend le modèle le moins cher parmi tous les éligibles, promo appliquée. Un modèle gratuit gagne alors, et une promo n'est jamais ignorée.
   - Une **route forcée** (`routes[task]`) est prioritaire sur les deux modes ; si le modèle forcé est introuvable ou inéligible (outils, image, contexte), l'orchestrateur revient au choix automatique et l'indique dans la raison.

Le coût estimé est calculé comme `prix entrée × tokens d'entrée typiques + prix sortie × tokens de sortie typiques` (USD par million de tokens). Les tokens du prompt réel (≈ 4 caractères = 1 token) s'ajoutent au budget de base et font évoluer la sortie selon la tâche.

| Tâche | Déclencheurs (exemples) | Entrée / sortie typiques | Contraintes (requête primaire) |
| --- | --- | --- | --- |
| `quick` (`Rapide`) | question courte sans mot-clé fort, salutation | 1 800 / 250 | outils, contexte ≥ 8 k |
| `code` | corriger/écrire du code, bug, TypeScript, fonction, bloc de code (triple backtick) | 6 000 / 1 500 | outils, contexte ≥ 32 k |
| `reasoning` | analyser, comparer, architecture, pourquoi, plan, audit | 5 000 / 2 000 | outils, contexte ≥ 32 k |
| `writing` | rédiger, email, article, documentation, README | 1 500 / 1 200 | outils, contexte ≥ 8 k |
| `translation` | traduire, en anglais, `translate`, localisation | 1 000 / 1 000 | outils, contexte ≥ 8 k |
| `summarization` | résumer, synthèse, `TL;DR`, condenser | 7 000 / 800 | outils, contexte ≥ 32 k |
| `vision` | image jointe au prompt | 3 000 / 800 | entrée image + outils |

En pratique, deux modèles promo au profil tarifaire opposé (entrée bon marché / sortie chère contre l'inverse) sont choisis différemment selon la tâche : les tâches à forte sortie (`code`, `reasoning`, `translation`) basculent vers le modèle à sortie bon marché, les tâches à forte entrée (`quick`, `summarization`) vers le modèle à entrée bon marché.

### Configuration

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "C:/chemin/vers/openrouter-plugin",
      "options": {
        "refreshInterval": 60,
        "orchestrator": {
          "enabled": true,
          "mode": "promo",
          "applyTo": ["primary", "compaction", "title", "generate"],
          "routes": {
            "reasoning": "openai/gpt-6.3-astra",
            "code": "openrouter/anthropic/claude-sonnet"
          }
        }
      }
    }
  ]
}
```

- `enabled` : `false` conserve le modèle choisi par l'utilisateur (la table de routage reste affichée à titre d'aperçu dans le panneau).
- `mode` : `"promo"` (défaut) ou `"eco"`.
- `applyTo` : types de requêtes reroutés parmi `"primary"` (boucle agent), `"compaction"`, `"title"`, `"generate"`.
- `routes` : force un modèle par tâche (`provider/modelID`, `providerID/modelID` ou `modelID`). Les tâches non listées restent automatiques.
- Raccourcis acceptés : `"orchestrator": false`, `"orchestrator": true`, `"orchestrator": "eco"` ou `"orchestrator": "promo"`.

Les commandes de palette « OpenRouter : orchestrateur activer / désactiver » et « OpenRouter : orchestrateur mode promo / éco » modifient l'état à chaud (jusqu'au prochain rechargement du plugin) ; pour un réglage permanent, utilisez les options ci-dessus. L'outil `openrouter_orchestrator` avec `apply: true` change le modèle sélectionné de la session (visible dans le sélecteur) ; la bascule automatique par requête continue de s'appliquer aux types de requêtes listés dans `applyTo`.

### Limites de l'orchestrateur

- **Coût, pas qualité** : le choix privilégie le prix. Un petit modèle promo peut donc être choisi pour du code ou du raisonnement ; utilisez `routes` pour imposer un modèle sur les tâches sensibles.
- **Classification heuristique** : par mots-clés, pas par compréhension sémantique. Un prompt ambigu peut être classé `quick` ; l'outil `openrouter_orchestrator` permet de vérifier la route d'un prompt ou d'une tâche.
- **Estimation** : les coûts affichés sont des projections par requête typique (tokens d'entrée/sortie supposés), utiles pour comparer les modèles, pas pour prédire la facture exacte.
- **Modèles gratuits** : ils n'ont pas de remise catalogue et ne sont donc pas dans le pool promo ; en mode `promo` ils ne sont retenus qu'en repli s'il n'existe aucune promo éligible, en mode `eco` ils gagnent.
- **Périmètre** : seuls les modèles exposés par OpenCode pour le provider OpenRouter sont candidats (y compris les modèles masqués du sélecteur s'ils sont listés). Le hook `experimental.model.resolve` est expérimental (OpenCode 2.7+) : si l'hôte ne le fournit plus, l'erreur s'affiche dans le panneau et le reste du plugin (crédit, usage, promotions) continue de fonctionner.

## D'où viennent les données ?

| Donnée | Source | Détail |
| --- | --- | --- |
| Crédit restant / consommé / total du compte | `GET /api/v1/credits` | `restant = total_credits - total_usage`. La clé d'inférence est utilisée si aucune clé de gestion n'est fournie. |
| Plafond et dépenses de la clé | `GET /api/v1/key` | `limit`, `limit_remaining`, `usage`, `usage_daily`, `usage_weekly`, `usage_monthly`, budget effectif. |
| Usage par modèle côté compte | `POST /api/v1/analytics/query` | Mois calendaire UTC en cours, groupé par `model` (`total_usage`, `credits_usage`, `byok_usage`, `tokens_total`, `request_count`). Nécessite une clé de gestion. |
| Usage par modèle dans OpenCode | Événements `session.step.started` / `session.step.ended` / `session.step.failed` | Chaque message assistant est enregistré une fois (clé = identifiant de message) avec son modèle, son coût et ses tokens. |
| Modèles en promotion | `GET /api/frontend/v1/public/catalog/models/find?discount=true` | Catalogue public du site OpenRouter (page `/models?discount=true`), appelé sans clé sur l'origine de `baseUrl`. Donne la remise (`discount`), les prix remisés, la taille de contexte et les requêtes récentes (`analytics`). Un modèle présent sur plusieurs endpoints en promo est fusionné (meilleure remise, puis prix d'entrée le plus bas). Sert aussi de prix effectif à l'orchestrateur. |
| Modèles disponibles et tarifs liste | `ctx.model.list()` | Modèles OpenCode du provider OpenRouter : identifiant, nom, contexte, sortie max, support des outils, modalités d'entrée et grille tarifaire (`cost`, éventuellement par palier de contexte). |
| Tâche de la requête | Hooks de session `prompt` et `experimental.model.resolve` | Le hook `prompt` mémorise le dernier texte et les images jointes par session ; `experimental.model.resolve` classe la tâche, choisit le modèle et remplace `model` pour la requête. Après un rechargement à chaud, le dernier message utilisateur est relu via `ctx.session.context`. |
| Historique local | `ctx.session.list` + `ctx.session.context` | Import unique des sessions récentes au premier démarrage, dédupliqué avec le suivi temps réel. |

Le registre local est stocké dans le stockage du plugin OpenCode sous `step/<id>` et `backfill`. Il survit aux redémarrages et n'enregistre que les providers suivis (`openrouter` par défaut).

## Limites et précisions

- **Devise** : les montants sont en USD, comme l'API OpenRouter.
- **Clé de gestion** : sans elle, l'usage par modèle du compte n'est pas disponible (OpenRouter renvoie `403`). Le suivi local OpenCode, lui, fonctionne toujours et couvre les modèles OpenRouter utilisés depuis OpenCode.
- **Périodes** : « aujourd'hui » et « ce mois » utilisent les bornes UTC, comme `usage_monthly` d'OpenRouter.
- **Import initial** : limité aux `backfillSessions` sessions les plus récentes (50 par défaut). Les appels suivants sont suivis en direct et persistés.
- **BYOK** : `total_usage` du compte inclut les dépenses BYOK ; `credits_usage` isole la part payée en crédits OpenRouter (affichée dans le rapport `openrouter_usage`).
- **Clés** : elles ne sont jamais incluses dans les snapshots, les événements RPC, les sorties d'outils ou les logs. Seul le libellé masqué renvoyé par OpenRouter (`sk-or-v1-a29...fee`) peut apparaître.
- **Tokens locaux** : `totalTokens = input + output + cacheRead + cacheWrite` (les tokens de raisonnement sont déjà compris dans `output`).
- **Promotions** : le catalogue public des promos est un endpoint non documenté du site OpenRouter (celui de la page `/models?discount=true`) ; il peut changer sans préavis, auquel cas la section affiche l'erreur et le reste du plugin continue de fonctionner. `promos: false` désactive l'appel et l'orchestrateur retombe alors sur les tarifs liste / `experimental.promotion`. Les remises ponctuelles par plage horaire de `/api/v1/models` (`pricing.overrides`) ne sont pas incluses. Pour la liste des promos, « meilleur » = remise la plus forte, départagée par le nombre de requêtes ; pour l'orchestrateur, « meilleur » = coût estimé le plus bas. Les prix affichés sont ceux du catalogue, en USD par million de tokens (entrée / sortie).
- **Orchestrateur** : le hook `experimental.model.resolve` et le hook `prompt` sont expérimentaux (OpenCode 2.7+) ; l'orchestrateur ne s'applique qu'au provider OpenRouter et qu'aux modèles présents dans `ctx.model.list()`. Il ne remplace jamais le modèle sélectionné de la session (sauf `apply: true` dans l'outil `openrouter_orchestrator`). Voir la section « Limites de l'orchestrateur ».

## Développement

```sh
npm install
npm run typecheck
bun test
bun --preload @opentui/solid/preload test/ui-preview.tsx panel 100 44
bun --preload @opentui/solid/preload test/ui-preview.tsx sidebar 42 22
```

Structure :

```text
src/
  index.ts         Plugin serveur : RPC, outils, hooks d'orchestration, événements, rafraîchissement, import
  tui.tsx          Plugin TUI : commandes, keymaps, slots, état réactif
  views.tsx        Composants OpenTUI (panneau, barre latérale, pied de page)
  orchestrator.ts  Classification des tâches, prix promo effectifs et routage par coût
  openrouter.ts    Client HTTP OpenRouter et normalisation des réponses
  ledger.ts        Agrégation locale, extraction des messages, tokens
  format.ts        Formatage français (USD, tokens, textes des outils)
  rpc.ts           Contrat RPC partagé
  types.ts         Types du snapshot et options
test/
  index.test.ts, ledger.test.ts, openrouter.test.ts, orchestrator.test.ts, format.test.ts, tui.test.tsx
  ui-preview.tsx   Harnais de rendu OpenTUI
```

## Licence

MIT
