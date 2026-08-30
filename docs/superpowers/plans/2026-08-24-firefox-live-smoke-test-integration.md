# BoardRelay v0.1.1 Firefox Live Smoke-Test Integration Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rendre le `ChessComOnlineAdapter` v0.1 exécutable automatiquement dans une extension Firefox Manifest V3 minimale, avec un lifecycle robuste aux remplacements SPA du board et uniquement des diagnostics console.

**Architecture:** Un coordinateur `ChessComOnlineLifecycle` observe le document sans interpréter les coups. Il compare le node `wc-chess-board#board-single` par identité, crée ou déconnecte l’adapter existant, et regroupe les bursts DOM avec un schedule-once de 0 ms. Un loader classique déclaré dans le manifest charge le graphe ESM TypeScript compilé via une URL `moz-extension:`; aucun bundler ou background script n’est requis.

**Tech Stack:** TypeScript strict, Node test runner, MutationObserver, Firefox WebExtensions Manifest V3, compilation `tsc` existante.

## Global Constraints

- Réutiliser `ChessComOnlineAdapter`, `MoveObserver` et `diffBoardSnapshots`; ne pas réécrire le diff.
- Ne modifier aucune règle DOM confirmée sauf bug démontré.
- Ne pas ajouter Stockfish, chess.js, LLM, overlay, backend, API ou base de données.
- L’extension ne produit que des diagnostics console préfixés `[BoardRelay]`.
- Tous les sélecteurs et noms d’attributs Chess.com restent centralisés dans `src/chesscom/selectors.ts`.
- Préserver les 70 tests existants et conserver `npm test`, `npm run typecheck` et `npm run build` verts.
- Le dépôt n’est pas initialisé Git : aucun commit ou worktree ne fait partie de ce plan.

---

### Task 1: Exposer les snapshots synchronisés sans changer le diff

**Files:**
- Modify: `tests/moveObserver.test.ts`
- Modify: `tests/ChessComOnlineAdapter.test.ts`
- Modify: `src/chesscom/moveObserver.ts`
- Modify: `src/chesscom/ChessComOnlineAdapter.ts`

**Interfaces:**
- Consumes: `BoardSnapshot`, `MoveObserverOptions`, `AdapterEventHandlers`.
- Produces: callback optionnel `onSnapshot(snapshot: BoardSnapshot): void`, appelé lors de chaque adoption logique initiale, mouvement, capture ou resync.

- [ ] **Step 1: Write the failing MoveObserver test**

Ajouter un test où la lecture initiale vaut `{ kind: "not-ready", reason: "dragging" }`, puis une mutation stable fournit `success([wp("d2")])`. Passer `onSnapshot: snapshot => snapshots.push(snapshot)` et vérifier qu’un unique snapshot d’une pièce est publié après le flush.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`

Expected: FAIL de compilation car `onSnapshot` n’existe pas encore dans `MoveObserverOptions`.

- [ ] **Step 3: Implement the minimal snapshot hook**

Ajouter à `MoveObserverOptions` et à la classe :

```ts
readonly onSnapshot?: (snapshot: BoardSnapshot) => void;
```

Appeler ce hook uniquement après adoption d’un snapshot stable : synchronisation initiale, première lecture stable tardive, mouvement, capture ou resync. Ne pas l’appeler pour `none` ni pour un état `not-ready`.

- [ ] **Step 4: Forward the hook through the adapter using a failing test first**

Dans `tests/ChessComOnlineAdapter.test.ts`, connecter un board stable avec `onSnapshot` et vérifier la réception immédiate de la baseline. Vérifier RED, puis ajouter le champ optionnel à `AdapterEventHandlers` et le transmettre au `MoveObserver`.

- [ ] **Step 5: Run the complete suite**

Run: `npm test`

Expected: PASS, tests historiques et nouveaux inclus.

---

### Task 2: Coordinateur SPA et diagnostics centralisés

**Files:**
- Create: `tests/lifecycleDiagnostics.test.ts`
- Create: `tests/ChessComOnlineLifecycle.test.ts`
- Create: `src/diagnostics/lifecycleDiagnostics.ts`
- Create: `src/extension/ChessComOnlineLifecycle.ts`
- Modify: `src/chesscom/selectors.ts`
- Modify: `tests/all.test.ts`

**Interfaces:**
- Consumes: `ChessComOnlineAdapter`, `AdapterEventHandlers`, `Logger`, `SELECTORS.BOARD`.
- Produces: `reportLifecycleError(logger, context, cause)`, `ChessComOnlineLifecycle`, `LifecycleRuntime`, `OnlineAdapterFactory`.

- [ ] **Step 1: Write failing diagnostics tests**

Tester la normalisation d’un `Error("boom")`, d’une chaîne et d’une valeur inconnue vers un unique appel `logger.error`, par exemple `Lifecycle reconcile failed: boom`.

- [ ] **Step 2: Verify RED and implement the reporter**

Run: `npm test`

Expected: FAIL car `src/diagnostics/lifecycleDiagnostics.ts` est absent. Implémenter ensuite un formateur data-only sans relancer l’erreur.

- [ ] **Step 3: Write failing lifecycle tests**

Couvrir avec factories injectées :

```text
start -> observer branché -> board existant connecté
board absent -> aucun adapter
insertion SPA tardive -> un adapter
plusieurs callbacks avant flush -> un seul job
même node -> aucun reconnect
disparition -> disconnect
remplacement A -> B -> disconnect A avant connect B
stop -> job annulé, observers et adapter arrêtés
connect/disconnect/readState en erreur -> diagnostic centralisé
snapshot -> logs count, turn et deux clocks
resync -> log Full resync
```

- [ ] **Step 4: Run tests to verify the missing lifecycle fails**

Run: `npm test`

Expected: FAIL car `src/extension/ChessComOnlineLifecycle.ts` est absent.

- [ ] **Step 5: Implement the lifecycle minimally**

Observer le root avec :

```ts
{
  attributes: true,
  attributeFilter: [ATTRIBUTE_NAMES.ID],
  childList: true,
  subtree: true,
}
```

Le callback programme au plus un job de réconciliation avec `DEFAULT_LIFECYCLE_RECONCILE_MS = 0`. La réconciliation compare le candidate board au node actif. Le remplacement déconnecte l’ancien adapter avant de connecter le nouveau. Les handlers devenus obsolètes vérifient l’identité de leur adapter avant de loguer.

- [ ] **Step 6: Implement exact console diagnostics**

Produire via le `Logger` existant :

```text
Adapter started
Board detected
Snapshot synchronized: N pieces
Turn: white|black
Clock white: VALUE
Clock black: VALUE
Full resync: N pieces
Adapter stopped: board removed|board replaced|lifecycle stopped
```

Les logs `Move detected` et `Capture detected` restent produits par le `MoveObserver` existant.

- [ ] **Step 7: Run tests and typecheck**

Run: `npm test && npm run typecheck`

Expected: PASS.

---

### Task 3: Auto-start et paquet Firefox MV3

**Files:**
- Create: `tests/contentBootstrap.test.ts`
- Create: `tests/firefoxPackage.test.ts`
- Create: `src/extension/contentBootstrap.ts`
- Create: `src/extension/contentMain.ts`
- Create: `extension/firefox/manifest.json`
- Create: `extension/firefox/content-loader.js`
- Create: `scripts/copy-firefox-assets.mjs`
- Modify: `tests/all.test.ts`
- Modify: `package.json`
- Modify: `package-lock.json`

**Interfaces:**
- Consumes: `ChessComOnlineLifecycle`, `consoleLogger`, compiled ESM graph.
- Produces: `startBoardRelayContentScript(root)`, `stopBoardRelayContentScript(root)`, `dist/manifest.json`, `dist/content-loader.js`, `dist/extension/contentMain.js`.

- [ ] **Step 1: Write the failing bootstrap singleton test**

Appeler deux fois `startBoardRelayContentScript` pour le même fake document avec une factory injectée. Vérifier une seule construction et un seul `start`; appeler `stopBoardRelayContentScript` et vérifier un seul `stop`.

- [ ] **Step 2: Verify RED and implement bootstrap**

Run: `npm test`

Expected: FAIL car le module bootstrap est absent. Implémenter avec un `WeakMap` indexé par document/root.

- [ ] **Step 3: Write failing package tests**

Lire `extension/firefox/manifest.json` et `content-loader.js`. Vérifier : manifest version 3, version `0.1.1`, match limité à `https://www.chess.com/*`, `document_idle`, top frame uniquement, script `content-loader.js`, aucune permission/background/CSP, loader sans import statique et import dynamique de `extension/contentMain.js` via `browser.runtime.getURL`.

- [ ] **Step 4: Verify RED and create Firefox sources**

Run: `npm test`

Expected: FAIL car le manifest et le loader sont absents.

Créer le manifest minimal et le loader classique. `contentMain.ts` appelle seulement `startBoardRelayContentScript(document)`.

- [ ] **Step 5: Add build asset copy and bump v0.1.1**

Mettre `package.json` à `0.1.1` et définir :

```json
"build:types": "tsc -p tsconfig.build.json",
"build:firefox": "node scripts/copy-firefox-assets.mjs",
"build": "npm run build:types && npm run build:firefox"
```

Le script crée `dist`, copie les deux assets, parse le manifest et vérifie que tous ses scripts existent après compilation. Régénérer le lockfile avec `npm install --package-lock-only`.

- [ ] **Step 6: Build and inspect the package**

Run: `npm run build`

Expected: PASS avec `dist/manifest.json`, `dist/content-loader.js` et `dist/extension/contentMain.js` présents.

---

### Task 4: Guide de smoke test Firefox

**Files:**
- Create: `docs/firefox-live-smoke-test.md`

**Interfaces:**
- Consumes: paquet généré dans `dist`, diagnostics attendus.
- Produces: procédure exacte de chargement temporaire et matrice de vérification SPA.

- [ ] **Step 1: Document the exact build and about:debugging flow**

Documenter : `npm install`, `npm run build`, ouvrir `about:debugging`, choisir `This Firefox`/`Ce Firefox`, `Load Temporary Add-on`/`Charger un module complémentaire temporaire`, sélectionner `C:\Users\novan\Desktop\project\BoardRelay\dist\manifest.json`, puis ouvrir les DevTools de l’onglet Chess.com.

- [ ] **Step 2: Document the live checks**

Vérifier l’ordre des diagnostics de démarrage, jouer un coup calme, observer un coup adverse ou une capture, naviguer hors de la partie sans rechargement, puis ouvrir une nouvelle partie et vérifier stop/restart. Préciser que les logs de content script sont dans la console de l’onglet Chess.com et que l’extension temporaire disparaît au redémarrage de Firefox.

---

### Task 5: Verification and independent review

**Files:**
- Review: all modified and created files.

**Interfaces:**
- Consumes: all previous tasks.
- Produces: evidence that v0.1.1 meets the request without regressing v0.1.

- [ ] **Step 1: Run fresh verification**

Run:

```powershell
npm test
npm run typecheck
npm run build
```

Expected: zero failures and exit code 0 for each command.

- [ ] **Step 2: Validate scope and artifact paths**

Vérifier que le manifest est un JSON valide, que chaque script référencé existe, que le bundle n’ajoute ni permission superflue ni API réseau, et qu’aucun paquet ou source Stockfish/chess.js/LLM n’est présent.

- [ ] **Step 3: Request independent code review**

Faire auditer le lifecycle, les races SPA, le nettoyage, les diagnostics, le packaging Firefox et la couverture de tests. Corriger tout finding Critical ou Important avec un nouveau cycle RED/GREEN.

- [ ] **Step 4: Re-run all verification after review fixes**

Run: `npm test; npm run typecheck; npm run build`

Expected: all green with fresh output.
