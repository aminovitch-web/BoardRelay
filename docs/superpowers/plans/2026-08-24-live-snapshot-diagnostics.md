# Live Snapshot Diagnostics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rendre le prochain smoke test Firefox capable de prouver, pour chaque mutation et snapshot stable, le contenu logique du board, le diff classé et la cohérence secondaire avec `wc-captured-pieces`, sans modifier l’algorithme de jeu.

**Architecture:** `MoveObserver` conserve son debounce et `diffBoardSnapshots` inchangés, mais journalise les frontières mutation/lecture/diff avec des formateurs purs. `ChessComOnlineLifecycle` publie le contenu détaillé de chaque snapshot adopté et compare son inventaire manquant aux pièces capturées lues par l’adapter. Les tests de scénario prouvent séparément les comportements métier existants de 32 à 29 pièces et les nouveaux diagnostics.

**Tech Stack:** TypeScript strict, Node test runner, MutationObserver, Firefox WebExtensions Manifest V3, compilation `tsc` existante.

## Global Constraints

- Ne pas modifier `src/game/diffBoardSnapshots.ts` sauf si un test rouge démontre un défaut ; l’audit actuel n’en démontre aucun.
- Conserver le rejet de `dragging`, `duplicate-square`, `missing-square` et autres snapshots non stables.
- Le board logique reste primaire ; `wc-captured-pieces` est uniquement un signal diagnostique secondaire.
- Ne pas ajouter chess.js, Stockfish, LLM, overlay, réseau ou dépendance runtime.
- Chaque changement de production suit un cycle RED → GREEN explicite.
- `npm test`, `npm run typecheck` et `npm run build` doivent terminer avec un code zéro.

---

### Task 1: Prouver le comportement métier actuel sur 32 → 29

**Files:**
- Modify: `tests/diffBoardSnapshots.test.ts`
- Modify: `tests/moveObserver.test.ts`
- Modify: `tests/boardReader.test.ts`
- Modify: `tests/ChessComOnlineLifecycle.test.ts`

**Interfaces:**
- Consumes: `readBoardSnapshot(root, timestamp)`, `diffBoardSnapshots(previous, current)`, `MoveObserver`, `ChessComOnlineLifecycle`.
- Produces: tests de non-régression sans nouvelle API de production.

- [x] **Step 1: Ajouter une position standard de 32 pièces et trois captures normales successives**

Construire des `BoardSnapshot` data-only où chaque transition retire exactement une victime adverse et déplace l’attaquant, puis vérifier `capture` et les tailles `32, 31, 30, 29`.

- [x] **Step 2: Vérifier le pipeline observer sur trois captures successives**

Injecter les quatre snapshots dans le `MoveObserver`, déclencher puis flusher trois mutations, et vérifier trois événements capture, quatre snapshots adoptés et une baseline finale de 29 pièces.

- [x] **Step 3: Entourer une capture de résultats transitoires**

Injecter successivement une baseline stable, `dragging`, `duplicate-square`, puis la capture stable ; vérifier qu’un seul événement capture est produit et que la baseline finale contient 31 pièces.

- [x] **Step 4: Vérifier le recyclage exact vers `element-pool`**

Utiliser un faux board dont `querySelectorAll('.piece')` reflète les classes courantes : après `piece wn square-45 -> element-pool`, la victime ne doit plus être retournée ni comptée.

- [x] **Step 5: Vérifier la continuité observer et lifecycle**

Déclencher plusieurs mutations/coups successifs et plusieurs réconciliations avec le même node board ; vérifier que l’observer continue à lire et que le lifecycle reste à un connect, zéro disconnect.

- [x] **Step 6: Exécuter la suite de référence**

Run: `npm test`

Expected: tous les nouveaux scénarios métier passent sans changement de production, ce qui écarte un défaut reproductible du reader, du diff, de la baseline ou du lifecycle pour le contrat DOM confirmé.

---

### Task 2: Ajouter les formateurs diagnostiques purs en TDD

**Files:**
- Create: `src/chesscom/onlineDiagnostics.ts`
- Create: `tests/onlineDiagnostics.test.ts`
- Modify: `tests/all.test.ts`

**Interfaces:**
- Consumes: `BoardSnapshot`, `BoardDiffResult`, `LogicalMoveEvent`, `CapturedPiecesSnapshot`.
- Produces: `countBoardPieces(snapshot): BoardPieceCounts`.
- Produces: `formatSnapshotDiagnostics(snapshot): string`.
- Produces: `formatDiffDiagnostics(previous, current, diff): string`.
- Produces: `formatMoveDiagnostics(event, current): string`.
- Produces: `compareCapturedPieces(snapshot, captured): CapturedPiecesCrossCheck` et `formatStateMismatch(result): string`.

- [x] **Step 1: Écrire les tests rouges de résumé et snapshot**

Vérifier `white=14`, `black=15`, `total=29`, puis les groupes `K/Q/R/B/N/P` triés par cases pour les deux couleurs.

- [x] **Step 2: Exécuter le test ciblé et constater l’absence du module**

Run: `npm test`

Expected: RED, import `onlineDiagnostics` introuvable.

- [x] **Step 3: Implémenter le comptage et le format snapshot minimal**

Retourner un unique message multilignes commençant par `Snapshot synchronized`, avec totaux et inventaire complet data-only.

- [x] **Step 4: Écrire puis faire échouer les tests de diff**

Pour une capture, exiger les blocs `Previous`, `Current`, `Removed`, `Moved`, `Classification`. Pour un resync, exiger les listes `Removed` et `Added` sans inventer de mouvement.

- [x] **Step 5: Implémenter les formateurs de diff et événement normalisé**

Utiliser seulement le `BoardDiffResult` déjà calculé et les snapshots ; ne jamais recalculer ou modifier la classification métier.

- [x] **Step 6: Écrire puis faire échouer les tests de cross-check**

Comparer l’inventaire standard manquant, hors roi, à l’agrégation couleur/type de tous les groupes capturés. Exiger `unavailable` sans composant, `match` si égal, `mismatch` avec contenu board/DOM si différent, et `non-standard-inventory` si une promotion/excès empêche la comparaison.

- [x] **Step 7: Implémenter le cross-check secondaire**

Ignorer les scores pour la décision, ne pas interpréter `player-color`, et conserver les scores uniquement dans le texte diagnostique.

- [x] **Step 8: Exécuter les tests ciblés puis complets**

Run: `npm test`

Expected: GREEN.

---

### Task 3: Instrumenter mutation, lecture, diff et snapshot en TDD

**Files:**
- Modify: `src/chesscom/moveObserver.ts`
- Modify: `src/extension/ChessComOnlineLifecycle.ts`
- Modify: `tests/moveObserver.test.ts`
- Modify: `tests/ChessComOnlineLifecycle.test.ts`

**Interfaces:**
- Consumes: formateurs de `onlineDiagnostics.ts`.
- Produces: diagnostics console structurés ; aucune nouvelle donnée métier.

- [x] **Step 1: Écrire les assertions rouges de séquence observer**

Exiger `Board mutation observed: batch=N` à chaque callback et `Board snapshot read: attempt=M, batch=N, result=stable|not-ready:<reason>` après chaque lecture.

- [x] **Step 2: Implémenter les compteurs diagnostiques**

Ajouter uniquement des compteurs monotones locaux à l’instance ; conserver le trailing debounce de 50 ms inchangé. Une exception de lecture doit être centralisée comme `Board snapshot read failed` et une mutation ultérieure doit permettre une nouvelle tentative.

- [x] **Step 3: Écrire les assertions rouges de diff et capture**

Exiger le bloc diff avant l’événement, puis `Capture detected: e6xd5; captured: white knight; pieces: white=… black=… total=…`.

- [x] **Step 4: Journaliser les formateurs sans perturber la baseline**

La baseline reste adoptée au même endroit. Publier aussi `onSnapshot` pour un résultat stable classé `none`, car la nouvelle exigence demande le contenu de chaque snapshot stable accepté. Isoler toute erreur de diagnostic via `reportError` afin qu’un formatter ne puisse interrompre l’observation.

- [x] **Step 5: Écrire les assertions rouges du snapshot lifecycle et mismatch**

Exiger le snapshot détaillé, les chronos existants, puis un bloc `State mismatch` seulement lorsque le composant captured-pieces disponible contredit l’inventaire board.

- [x] **Step 6: Implémenter le diagnostic lifecycle**

Appeler `adapter.readState(snapshot.timestamp)` une seule fois, utiliser le snapshot callback comme source board primaire, et le `capturedPieces` retourné uniquement pour le cross-check.

- [x] **Step 7: Exécuter les tests ciblés puis complets**

Run: `npm test`

Expected: GREEN, sans changement de comportement des événements.

---

### Task 4: Mettre à jour le paquet Firefox et le protocole live

**Files:**
- Modify: `extension/firefox/manifest.json`
- Modify: `docs/firefox-live-smoke-test.md`
- Test: `tests/firefoxPackage.test.ts`

**Interfaces:**
- Consumes: nouveau module runtime `chesscom/onlineDiagnostics.js`.
- Produces: paquet Firefox dont le graphe ESM web-accessible reste exact.

- [x] **Step 1: Lancer le test de paquet avant le manifest**

Run: `npm test`

Expected: RED, le test automatique de graphe trouve `chesscom/onlineDiagnostics.js` absent de `web_accessible_resources`.

- [x] **Step 2: Ajouter uniquement le nouveau module au WAR**

Ajouter `chesscom/onlineDiagnostics.js` à la liste existante, toujours limitée à `https://www.chess.com/*`.

- [x] **Step 3: Documenter les logs exacts du prochain smoke**

Ajouter au guide : séquence mutation/read, snapshot 29 détaillé, diff capture, capture normalisée, mismatch secondaire et interprétation d’un `not-ready` sans lecture stable ultérieure.

- [x] **Step 4: Vérifier le périmètre interdit**

Run: `rg -n -i "stockfish|chess\\.js|openai|anthropic|gemini|ollama|fetch\\(|xmlhttprequest|websocket|overlay" src extension scripts package.json`

Expected: aucune sortie.

- [x] **Step 5: Exécuter la vérification finale fraîche**

Run: `npm test`

Run: `npm run typecheck`

Run: `npm run build`

Expected: trois codes zéro et `Firefox extension ready in dist/`.

- [x] **Step 6: Demander une revue indépendante**

Faire contrôler que les diagnostics ne modifient ni le diff, ni les règles DOM, ni le scheduler et que les logs suffisent à distinguer observer muet, transients persistants, resync et capture acceptée.
