# Observer Liveness and Game Context Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Borner la latence de lecture du board malgré le bruit DOM, récupérer après un snapshot transitoire sans boucle infinie, et rendre chaque diagnostic live corrélable à une durée monotone et à une partie Chess.com.

**Architecture:** `MoveObserver` conserve son debounce de 50 ms mais calcule l’échéance d’un unique timer comme le minimum entre la fin du calme et un maxWait de 250 ms. Un résultat `not-ready` programme au maximum trois retries à 50 ms. Le logger Firefox ajoute un préfixe monotone à tous les niveaux, tandis que le lifecycle publie URL, gameId, instance de board et âge de l’observer avant chaque snapshot.

**Tech Stack:** TypeScript strict, Node test runner, fake timers déterministes, MutationObserver, Firefox WebExtensions Manifest V3.

## Global Constraints

- Ne pas modifier `src/game/diffBoardSnapshots.ts`, `src/chesscom/boardReader.ts` ou les règles DOM confirmées.
- Ne pas qualifier automatiquement une transition massive d’hydratation tardive.
- Conserver `DEFAULT_BOARD_STABILIZATION_MS = 50`.
- Centraliser `DEFAULT_BOARD_MAX_WAIT_MS = 250`, `DEFAULT_BOARD_RETRY_MS = 50` et `DEFAULT_BOARD_MAX_RETRIES = 3`.
- Le cross-check `wc-captured-pieces` reste secondaire et non bloquant ; son sélecteur ne change pas sans preuve live.
- Ne pas ajouter chess.js, Stockfish, LLM, overlay, réseau ou dépendance runtime.
- Chaque changement de production suit un cycle RED → GREEN.

---

### Task 1: Borner le scheduler du MoveObserver

**Files:**
- Modify: `tests/moveObserver.test.ts`
- Modify: `src/chesscom/moveObserver.ts`

**Interfaces:**
- Produces: `DEFAULT_BOARD_MAX_WAIT_MS = 250`.
- Produces: `DEFAULT_BOARD_RETRY_MS = 50`.
- Produces: `DEFAULT_BOARD_MAX_RETRIES = 3`.
- Extends: `MoveObserverOptions` avec `maxWaitMs?`, `retryMs?`, `maxRetries?` injectables en tests.

- [x] **Step 1: Écrire le fake timer chronologique et les tests rouges de maxWait**

Ajouter un runtime dont `advanceBy(ms)` exécute les jobs à leur échéance. Simuler une mutation toutes les 25 ms pendant au moins 500 ms et exiger une lecture à 250 ms puis une seconde au plus tard 250 ms après. Exiger aussi qu’un burst court à 0/25 ms lise à 75 ms sans double lecture à 250 ms.

- [x] **Step 2: Vérifier le RED**

Run: `npm test`

Expected: échec car le trailing debounce actuel ne lit jamais pendant la rafale.

- [x] **Step 3: Implémenter un unique timer debounce/maxWait**

Au premier dirty, mémoriser `dirtySince = runtime.now()`. À chaque dirty, programmer l’échéance :

```ts
const debounceDue = now + stabilizationMs;
const maxWaitDue = dirtySince + maxWaitMs;
const due = Math.min(debounceDue, maxWaitDue);
```

Annuler l’ancien timer, garder `dirtySince` pendant la rafale, puis le remettre à `null` au flush. Journaliser `Board snapshot flush: trigger=debounce|max-wait`.

- [x] **Step 4: Vérifier le GREEN maxWait**

Run: `npm test`

Expected: tests de rafale et les 120 tests existants verts.

- [x] **Step 5: Écrire les tests rouges de retry borné**

Exiger : `dragging → stable` sans nouveau dirty adopté après 50 ms ; même cas pour `duplicate-square` ; un reader toujours transitoire effectue exactement une lecture initiale plus trois retries, puis n’a plus aucun job après dix minutes simulées.

- [x] **Step 6: Vérifier le RED retry**

Run: `npm test`

Expected: échec car le code actuel abandonne immédiatement après `not-ready`.

- [x] **Step 7: Implémenter la retry minimale**

Après `not-ready`, programmer un seul retry à `retryMs`. Incrémenter jusqu’à `maxRetries`; au-delà, journaliser `Board snapshot retry exhausted`. Une mutation annule la retry et ouvre une nouvelle fenêtre debounce/maxWait. Un succès ou `stop()` annule et réinitialise tout.

- [x] **Step 8: Vérifier le GREEN scheduler**

Run: `npm test`

Expected: tous les tests verts, aucun timer résiduel.

---

### Task 2: Ajouter une horloge console monotone

**Files:**
- Create: `src/diagnostics/monotonicTime.ts`
- Modify: `src/diagnostics/logger.ts`
- Create: `tests/logger.test.ts`
- Modify: `tests/all.test.ts`

**Interfaces:**
- Produces: `monotonicNow(): number`, fondé sur `performance.now()` avec fallback `Date.now()`.
- Produces: `createConsoleLogger(now?, output?): Logger`.
- Keeps: `consoleLogger: Logger` comme instance par défaut.

- [x] **Step 1: Écrire le test rouge du préfixe**

Injecter une clock et une console fake. Exiger successivement :

```text
[BoardRelay +0ms] Adapter started
[BoardRelay +25ms] Board detected
[BoardRelay +25ms] Snapshot synchronized
```

La troisième valeur injectée recule pour vérifier que le préfixe publié ne décroît jamais.

- [x] **Step 2: Vérifier le RED**

Run: `npm test`

Expected: `createConsoleLogger` absent.

- [x] **Step 3: Implémenter le logger monotone**

Capturer l’origine à la création, arrondir les deltas en millisecondes et borner chaque delta au dernier publié. Utiliser le même préfixe aux niveaux debug/info/warn/error.

- [x] **Step 4: Utiliser l’horloge monotone dans le runtime navigateur du board**

Dans `ChessComOnlineAdapter.ts`, remplacer `Date.now()` par `monotonicNow()` pour le runtime injecté au `MoveObserver`; ne modifier aucune lecture DOM.

- [x] **Step 5: Vérifier le GREEN logger**

Run: `npm test`

Expected: préfixes exacts et suite complète verte.

---

### Task 3: Corréler les snapshots au contexte de partie

**Files:**
- Create: `src/extension/gameContext.ts`
- Create: `tests/gameContext.test.ts`
- Modify: `src/extension/ChessComOnlineLifecycle.ts`
- Modify: `tests/ChessComOnlineLifecycle.test.ts`
- Modify: `tests/all.test.ts`

**Interfaces:**
- Produces: `extractChessComGameId(url: string): string | null` pour `/game/<id>`, `/game/live/<id>` et `/game/daily/<id>`.
- Produces: `formatGameContext({ url, gameId, boardInstance, observerAgeMs }): string`.
- Extends: `ChessComOnlineLifecycleOptions` avec `urlProvider?: () => string` et `now?: () => number`.

- [x] **Step 1: Écrire les tests rouges du parser et du format**

Exiger un pathname courant, le gameId numérique ou `unavailable`, `boardInstance: 1` et un `observerAgeMs` entier non négatif.

- [x] **Step 2: Vérifier le RED**

Run: `npm test`

Expected: module `gameContext` absent.

- [x] **Step 3: Implémenter les fonctions pures**

Parser l’URL via `new URL(value, "https://www.chess.com")`, conserver `pathname + search + hash`, et ne jamais deviner un identifiant absent.

- [x] **Step 4: Écrire les tests lifecycle rouges**

Pour deux snapshots du même board et du même gameId, exiger le même `boardInstance` et un âge croissant. Changer seulement l’URL vers un nouveau gameId et exiger le nouvel ID sans reconnect. Remplacer le node board et exiger `boardInstance: 2`.

- [x] **Step 5: Instrumenter le lifecycle**

Incrémenter l’instance à chaque `connectBoard`, mémoriser son instant de connexion, et publier un bloc `Game context` avant chaque snapshot. Isoler les erreurs de provider via `reportLifecycleError`.

- [x] **Step 6: Vérifier le GREEN contexte**

Run: `npm test`

Expected: changements de gameId et d’instance visibles sans modifier le lifecycle métier.

---

### Task 4: Scénarios métier, paquet Firefox et protocole live

**Files:**
- Modify: `tests/moveObserver.test.ts`
- Modify: `extension/firefox/manifest.json`
- Modify: `tests/firefoxPackage.test.ts`
- Modify: `docs/firefox-live-smoke-test.md`

**Interfaces:**
- Consumes: scheduler borné, logger monotone et contexte de jeu.
- Produces: paquet MV3 dont le graphe runtime reste exact.

- [x] **Step 1: Ajouter les scénarios métier demandés**

Exiger `32 → 32 → 32 → 31 → 31 → 30` avec les événements calmes/captures attendus, puis `32 → 30` avec `resync` et baseline 30. Simuler dix minutes d’inactivité puis un nouveau dirty pour prouver que le même observer lit encore.

- [x] **Step 2: Exécuter le test de graphe avant manifest**

Run: `npm test`

Expected: RED si `monotonicTime.js` ou `gameContext.js` manque des ressources web accessibles.

- [x] **Step 3: Mettre le WAR en conformité**

Ajouter uniquement les nouveaux modules atteignables signalés par le test automatique.

- [x] **Step 4: Documenter les signatures live exactes**

Documenter préfixe `+Nms`, bloc `Game context`, trigger `max-wait`, retry/exhaustion, et critère de décision : delta court compatible hydratation, delta long avec nombreux batches compatible starvation, sans étiquetage automatique.

- [x] **Step 5: Vérifier le périmètre interdit**

Run: `rg -n -i "stockfish|chess\\.js|openai|anthropic|gemini|ollama|fetch\\(|xmlhttprequest|websocket|overlay" src extension scripts package.json`

Expected: aucune sortie.

- [x] **Step 6: Exécuter la vérification finale**

Run: `npm test`

Run: `npm run typecheck`

Run: `npm run build`

Expected: trois codes zéro et `Firefox extension ready in dist/`.
