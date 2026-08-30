# ChessGameState déterministe — étape 2A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** intégrer chess.js 1.4.0 comme moteur local de règles et d’historique à un ply, sans jamais fabriquer de FEN à partir d’un BoardSnapshot arbitraire.

**Architecture:** le lifecycle consomme chaque `BoardSnapshot` stable exactement une fois et le transmet à un `ChessGameState` indépendant de Chess.com. Le tracker initialise `new Chess()` uniquement si le premier snapshot correspond à la position standard, simule tous les coups légaux sur des copies, puis ne commit que l’unique transition produisant exactement le board observé. Un wrapper local est remplacé au build par l’ESM mono-fichier officiel de chess.js afin que Firefox ne voie aucun bare module specifier.

**Tech Stack:** TypeScript strict/NodeNext, Node test runner, chess.js 1.4.0, Firefox Manifest V3.

## Global Constraints

- Conserver les 183 tests existants et tous les diagnostics DOM/PlayerContext/clock actuels.
- Ne modifier ni `BoardReader`, ni `diffBoardSnapshots`, ni `MoveObserver`, ni scheduler/debounce/maxWait/retry, ni l’identité authentifiée, ni PlayerContext, ni ClockReader.
- Un snapshot différent doit correspondre à exactement un coup légal ; aucune recherche multi-ply.
- Aucun FEN complet n’est construit depuis les seules pièces observées.
- Aucun Stockfish, LLM, overlay, automatisation UI, CDN, fetch, XMLHttpRequest, WebSocket, EventSource ou permission réseau.
- `chess.js` est une dépendance runtime locale, épinglée exactement à `1.4.0`.
- Le dossier n’a pas de métadonnées Git : les validations/revues remplacent les commits.

---

### Task 1: Frontière package chess.js et artefact Firefox local

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Create: `src/chess/chessJs.ts`
- Create: `scripts/copy-chess-runtime.mjs`
- Modify: `scripts/copy-firefox-assets.mjs`
- Modify: `extension/firefox/manifest.json`
- Modify: `tests/firefoxPackage.test.ts`

**Interfaces:**
- Produces: `Chess` et types officiels réexportés par `src/chess/chessJs.ts`.
- Produces: `dist/chess/chessJs.js`, copie vérifiée du champ `module` du package npm.

- [ ] **Step 1: écrire les assertions package/build rouges**

```ts
assert.equal(packageJson.dependencies?.["chess.js"], "1.4.0")
assert.match(wrapper, /from ["']chess\.js["']/)
assert.match(packageJson.scripts.build, /copy-chess-runtime/)
assert.match(runtimeCopier, /dist\/esm\/chess\.js/)
```

Ajouter également une assertion interdisant tout import/export runtime non relatif dans le graphe final `dist/` et une assertion d’import dynamique de `dist/chess/chessJs.js` après build.

- [ ] **Step 2: vérifier le RED**

Run: `npm test`

Expected: échec des assertions dépendance/wrapper/script, sans régression des 183 tests.

- [ ] **Step 3: installer la dépendance exacte**

Run: `npm install --save-exact chess.js@1.4.0`

Expected: `dependencies.chess.js === "1.4.0"` et lockfile mis à jour.

- [ ] **Step 4: créer le wrapper typé**

```ts
export { Chess } from "chess.js";
export type {
  Color as ChessJsColor,
  Move as ChessJsMove,
  PieceSymbol as ChessJsPieceSymbol,
  Square as ChessJsSquare,
} from "chess.js";
```

- [ ] **Step 5: copier l’ESM officiel de façon fail-closed**

Le script lit `node_modules/chess.js/package.json`, exige `version === 1.4.0`, résout `module` à l’intérieur du package, refuse tout `import()`, import/export-from statique ou chemin sortant, copie le module vers `dist/chess/chessJs.js` et conserve la licence BSD. `copy-firefox-assets.mjs` valide ensuite tous les specifiers du graphe, et rejette tout bare specifier restant.

- [ ] **Step 6: vérifier le GREEN package**

Run: `npm test`

Expected: suite verte avec les nouveaux tests package.

---

### Task 2: Projection canonique et sélection d’une transition légale

**Files:**
- Create: `src/chess/chessTypes.ts`
- Create: `src/chess/chessBoardProjection.ts`
- Create: `src/chess/chessTransitionMatcher.ts`
- Create: `tests/chessBoardProjection.test.ts`
- Create: `tests/chessTransitionMatcher.test.ts`
- Modify: `tests/all.test.ts`

**Interfaces:**
- Produces: `projectChessBoard(chess): readonly PieceState[]`.
- Produces: `matchesObservedBoard(chess, snapshot): boolean`.
- Produces: `findMatchingLegalTransition(chess, snapshot): LegalTransitionMatch`.
- Produces: `selectMatchingCandidates<T>(candidates, predicate)` pour couvrir 0/1/>1 sans hook de test.

- [ ] **Step 1: écrire les tests rouges de projection**

Tester la position initiale, `e4`, `exd5`, `O-O`, en passant et promotion. Chaque projection doit comparer exactement couleur/type/case, indépendamment de l’ordre et du timestamp.

```ts
const chess = new Chess();
chess.move("e4");
assert.deepEqual(projectChessBoard(chess), expectedPiecesAfterE4);
```

- [ ] **Step 2: écrire les tests rouges du matcher**

```ts
assert.equal(findMatchingLegalTransition(chess, currentSnapshot).kind, "unchanged");
assert.equal(findMatchingLegalTransition(chess, afterE4).kind, "unique-match");
assert.equal(findMatchingLegalTransition(chess, impossible).kind, "no-match");
assert.equal(selectMatchingCandidates([1, 2], () => true).kind, "ambiguous");
```

- [ ] **Step 3: vérifier le RED**

Run: `npm test`

Expected: compilation/ tests en échec car les modules n’existent pas encore.

- [ ] **Step 4: implémenter la projection exacte**

Mapper exclusivement les types officiels `w|b` et `p|n|b|r|q|k` vers les types BoardRelay, puis trier via `createBoardSnapshot`. Ne lire ni username, ni top/bottom, ni orientation.

- [ ] **Step 5: implémenter la recherche à un ply**

```ts
if (matchesObservedBoard(chess, observed)) return { kind: "unchanged" };
const matches = selectMatchingCandidates(
  chess.moves({ verbose: true }),
  (move) => {
    const candidate = new Chess(chess.fen());
    candidate.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
    return matchesObservedBoard(candidate, observed);
  },
);
```

L’instance reçue reste inchangée. Le résultat unique conserve le `Move` officiel, incluant SAN et FEN `before/after`.

- [ ] **Step 6: vérifier le GREEN**

Run: `npm test`

Expected: projections et branches unchanged/unique/no-match/ambiguous vertes.

---

### Task 3: Machine d’état ChessGameState

**Files:**
- Create: `src/chess/ChessGameState.ts`
- Create: `tests/ChessGameState.test.ts`
- Modify: `tests/all.test.ts`

**Interfaces:**
- Produces: `ChessGameState.observe(snapshot, context?): ChessObservationResult`.
- Produces: `ChessGameState.getState(): ChessTrackingState`.
- Produces: `ChessGameState.reset(): void`.
- Context: `{ initializationDiscontinuity?: boolean }`.

```ts
type ChessTrackingStatus = "idle" | "tracking" | "reconstruction-required" | "desynced";

interface CommittedChessMove {
  color: Color;
  from: Square;
  to: Square;
  piece: PieceType;
  captured?: PieceType;
  promotion?: PieceType;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  isCapture: boolean;
  isEnPassant: boolean;
  isKingsideCastle: boolean;
  isQueensideCastle: boolean;
  isPromotion: boolean;
}
```

- [ ] **Step 1: écrire les tests rouges init/normal/suite/capture/duplicate**

Initial exact → tracking/FEN chess.js/white/historique vide. Puis `e4`, `e5`, `Nf3`, capture `exd5`, snapshot répété sans commit.

- [ ] **Step 2: écrire les tests rouges impossible/recovery/midgame/hydration**

```ts
initial -> illegal e2/e5                    => desynced
desynced -> exact last trusted board        => tracking, no move
idle -> midgame                             => reconstruction-required, fen null
initial -> DOM resync midgame with no moves => reconstruction-required, fen null
```

Le dernier cas passe `initializationDiscontinuity: true`, uniquement réservé au même snapshot signalé par `onResync` avant tout coup commité. Sans ce contexte explicite, un no-match en tracking devient `desynced`.

- [ ] **Step 3: vérifier le RED**

Run: `npm test`

Expected: module absent/ comportements absents.

- [ ] **Step 4: implémenter les transitions**

```text
idle + initial exact              -> tracking
idle + autre                      -> reconstruction-required
tracking + unchanged              -> tracking, aucun historique
tracking + unique                 -> commit autoritatif
tracking + no/ambiguous           -> desynced
tracking sans move + discontinuity-> reconstruction-required
desynced + last trusted exact     -> tracking, aucun historique
desynced + autre                  -> desynced
reconstruction-required + tout    -> reconstruction-required jusqu’au reset
reset                             -> idle, historique vide
```

Le FEN public n’est non-null qu’en `tracking`; `lastTrustedFen` reste disponible en `desynced` uniquement pour diagnostic. Aucun snapshot ni objet DOM n’est conservé par référence.

- [ ] **Step 5: vérifier le GREEN**

Run: `npm test`

Expected: machine d’état et invariants d’historique verts.

---

### Task 4: Coups spéciaux et états réglementaires

**Files:**
- Modify: `tests/chessTransitionMatcher.test.ts`
- Modify: `tests/ChessGameState.test.ts`
- Create: `src/chess/chessDiagnostics.ts`
- Create: `tests/chessDiagnostics.test.ts`
- Modify: `tests/all.test.ts`

**Interfaces:**
- Produces: `formatChessObservation(result)`.
- Produces: `formatChessState(state)`.
- Produces: `formatChessTurnMismatch(chessTurn, domTurn)`.

- [ ] **Step 1: écrire les tests rouges des coups spéciaux**

FENs contrôlés uniquement dans les tests :

```text
r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1  (white O-O / O-O-O)
r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1  (black O-O / O-O-O)
4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1     (white en passant e5d6)
4k3/8/8/8/3Pp3/8/8/4K3 b - d3 0 1     (black en passant e4d3)
4k3/P7/8/8/8/8/8/4K3 w - - 0 1        (white Q/R/B/N)
4k3/8/8/8/8/8/p7/4K3 b - - 0 1        (black Q + underpromotion)
1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1      (capture-promotion axb8)
```

Vérifier disparition en passant, expiration après un autre coup, FEN `after`, SAN, UCI et champs captured/promotion.

- [ ] **Step 2: écrire les tests rouges check/checkmate/stalemate/draw**

Utiliser une séquence légale pour check et `f3 e5 g4 Qh4#` pour checkmate. Utiliser `4k3/4P3/4K3/8/8/8/8/8 b - - 0 78` uniquement dans un helper de test pour le statut stalemate. Vérifier les méthodes 1.4.0 : `inCheck`, `isCheckmate`, `isStalemate`, `isGameOver`, `isDraw`, `isInsufficientMaterial`, `isThreefoldRepetition`, `isDrawByFiftyMoves`.

- [ ] **Step 3: vérifier le RED puis implémenter les formatteurs purs**

Run: `npm test`

Expected RED: formatteurs absents. Implémenter ensuite les signatures exactes `Chess state initialized`, `Chess transition candidates`, `Chess move committed`, `Chess state unchanged`, `Chess reconstruction required`, `Chess state desynchronized`, `Chess state recovered`, et le résumé `Chess state`.

- [ ] **Step 4: vérifier le GREEN**

Run: `npm test`

Expected: tous les coups spéciaux et statuts réglementaires verts.

---

### Task 5: Intégration lifecycle et identité de session

**Files:**
- Modify: `src/extension/ChessComOnlineLifecycle.ts`
- Modify: `src/extension/gameContext.ts`
- Modify: `tests/ChessComOnlineLifecycle.test.ts`

**Interfaces:**
- Consumes: `ChessGameState`, diagnostics chess et `extractChessComGameId`.
- Adds option: `chessGameStateFactory?: () => ChessGameStatePort`.

- [ ] **Step 1: écrire les tests lifecycle rouges**

Tester : consommation unique de `onSnapshot`; `onResync` marque seulement le snapshot suivant comme discontinuité; callbacks obsolètes ignorés; unavailable→A préserve; A→null→A préserve; A→null→B reset; A→B reset avant consommation; remplacement de board/reset; suppression/réinsertion même Element/reset; stop/restart/reset; turn DOM contradictoire logué sans desync.

- [ ] **Step 2: vérifier le RED**

Run: `npm test`

Expected: nouvelles assertions de tracker/session en échec.

- [ ] **Step 3: brancher le consumer minimal**

Le lifecycle lit l’URL une seule fois par snapshot, garde un gameId concret sticky, remplace le tracker uniquement sur conflit concret ou nouvelle génération d’adapter, et appelle `observe` une seule fois depuis `onSnapshot`. `onMove` reste ignoré par les règles. `onResync` ne commit rien et ne fait que marquer par identité le snapshot immédiatement suivant.

- [ ] **Step 4: ajouter les diagnostics sans supprimer les anciens**

Journaliser l’observation chess et le résumé séparément. Comparer `state.turn` à `clocks.activeColor` lorsqu’ils sont disponibles ; un mismatch est un warning sans mutation du tracker.

- [ ] **Step 5: vérifier le GREEN lifecycle**

Run: `npm test`

Expected: anciens diagnostics et nouveaux invariants lifecycle verts.

---

### Task 6: Documentation, build et audit final

**Files:**
- Modify: `research/online/dom-contract.md`
- Modify: `research/online/observations.md`
- Modify: `docs/firefox-live-smoke-test.md`

- [ ] **Step 1: documenter Observation state vs Rules state**

Définir explicitement : BoardSnapshot visible, tracking autoritatif, reconstruction-required sans FEN, desynced avec dernier FEN fiable inchangé, et full resync DOM sans adoption réglementaire.

- [ ] **Step 2: documenter le smoke attendu sans prétendre l’avoir exécuté**

```text
Chess state initialized
status: tracking
fen: <valeur chess.js 1.4.0>
turn: white
historyLength: 0

Chess move committed
san: e4
uci: e2e4
fen: <valeur retournée par chess.js>
turn: black
```

- [ ] **Step 3: exécuter la revue et les validations fraîches**

Run:

```powershell
npm test
npm run typecheck
npm run build
```

Expected: zéro échec, extension prête dans `dist/`.

- [ ] **Step 4: auditer `dist/`**

Vérifier : import dynamique du wrapper ESM copié exécutable, zéro bare import runtime, zéro CDN/réseau, manifest sans permission/background, absence Stockfish/LLM/overlay, et licence chess.js présente.

- [ ] **Step 5: consigner la limitation restante**

Le rapport final doit contenir exactement : « reload / join midgame nécessite encore la reconstruction depuis un historique fiable ».

---

## Self-review

- Toutes les sections 1–53 sont couvertes par une tâche ou une contrainte globale.
- Aucun mécanisme multi-ply, récupération midgame, UI, réseau ou moteur d’analyse n’est planifié.
- Les types `ChessObservationResult`, `ChessTrackingState`, `CommittedChessMove` et `ChessGameStatePort` sont définis avant l’intégration lifecycle.
- Les FEN contrôlés n’apparaissent que dans les tests ; la production initialise uniquement `new Chess()` après comparaison avec la position standard.
- Le wrapper utilise les types officiels et le build Firefox refuse tout bare specifier résiduel.
