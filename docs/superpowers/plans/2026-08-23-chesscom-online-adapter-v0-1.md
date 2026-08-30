# ChessComOnlineAdapter v0.1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (- [ ]) syntax for tracking.

**Goal:** Construire une v0.1 TypeScript qui transforme le DOM Chess.com Online observé en snapshots stables puis en événements normalisés de mouvement ou capture.

**Architecture:** Les dépendances CSS restent dans src/chesscom. Les lecteurs produisent des données immuables indépendantes du DOM, diffBoardSnapshots classe seulement les transitions confirmées, et MoveObserver utilise MutationObserver comme signal de saleté avant une lecture debouncée. Les transitions ambiguës provoquent une resynchronisation sans événement.

**Tech Stack:** TypeScript strict, API DOM navigateur, Node.js 26, node:test, npm.

## Global Constraints

- Cibler exclusivement Chess.com Online ; research/legacy-bot ne pilote aucun sélecteur.
- Ne pas ajouter chess.js, Stockfish, LLM, backend, API ou base de données.
- Ne jamais considérer une classe dragging comme un état stable.
- Ne jamais produire un événement depuis un MutationRecord individuel ou un childList isolé.
- Ne jamais conserver l’identité logique d’une pièce dans une référence HTMLElement.
- Centraliser tous les sélecteurs et tokens CSS Chess.com dans src/chesscom/selectors.ts.
- Classer roque, promotion, en passant, premove et transitions multiples comme resynchronisations sans événement.
- Conserver les six fixtures pending sous forme de commentaire uniquement.
- Aucun commit n’est prévu : BoardRelay n’est pas un dépôt Git.
- Mode d’exécution choisi par la demande : inline dans la session actuelle.

---

### Task 1: Toolchain TypeScript minimal

**Files:**
- Create: package.json
- Create: package-lock.json via npm install
- Create: tsconfig.json
- Create: tsconfig.build.json
- Create: tsconfig.test.json
- Create: .gitignore
- Create: tests/all.test.ts

**Interfaces:**
- Produces: scripts npm build, typecheck et test.
- Produces: compilation ESM NodeNext avec bibliothèques ES2022 et DOM.

- [ ] Step 1: créer package.json avec les scripts suivants.

    {
      "type": "module",
      "scripts": {
        "build": "tsc -p tsconfig.build.json",
        "typecheck": "tsc -p tsconfig.json --noEmit",
        "test:compile": "tsc -p tsconfig.test.json",
        "test": "npm run test:compile && node --test .test-dist/tests/all.test.js"
      }
    }

- [ ] Step 2: installer uniquement typescript et @types/node comme dépendances de développement.

Run: npm install --save-dev typescript @types/node
Expected: package-lock.json et node_modules créés, audit npm sans erreur bloquante.

- [ ] Step 3: configurer TypeScript strict, noUncheckedIndexedAccess et exactOptionalPropertyTypes.

Run: npm run typecheck
Expected: échec initial tant que tests/all.test.ts importe des modules non créés.

### Task 2: Types, cases et lecture de board en TDD

**Files:**
- Create: tests/squareParser.test.ts
- Create: tests/boardReader.test.ts
- Create: src/game/types.ts
- Create: src/game/boardSnapshot.ts
- Create: src/chesscom/selectors.ts
- Create: src/chesscom/squareParser.ts
- Create: src/chesscom/boardReader.ts

**Interfaces:**
- Produces: Color, PieceType, Square, PieceState, BoardSnapshot et MoveEvent.
- Produces: parseSquareClass(value): Square | null.
- Produces: parsePieceClass(classes): couleur/type ou null.
- Produces: readBoardSnapshot(root, timestamp): success | transient | invalid.

- [ ] Step 1: écrire les tests des conversions square-42=d2, square-44=d4, square-28=b8, square-36=c6, square-45=d5, square-56=e6 et des entrées invalides.

Run: npm test
Expected: RED, modules squareParser et boardReader introuvables.

- [ ] Step 2: implémenter parseSquareClass avec la correspondance fichier 1..8 vers a..h et rang 1..8.

Run: npm test
Expected: tests squareParser verts.

- [ ] Step 3: écrire les tests des douze tokens wp..bk, d’un board stable, d’une pièce dragging, d’une pièce sans case et d’une case dupliquée.

Run: npm test
Expected: RED sur readBoardSnapshot.

- [ ] Step 4: implémenter le lecteur ; une seule pièce dragging ou invalide rejette le snapshot entier et aucun élément highlight/element-pool n’entre dans pieces.

Run: npm test
Expected: tests squareParser et boardReader verts.

### Task 3: Diff pur et conservateur en TDD

**Files:**
- Create: tests/diffBoardSnapshots.test.ts
- Create: src/game/diffBoardSnapshots.ts

**Interfaces:**
- Consumes: BoardSnapshot.
- Produces: BoardDiffResult = none | move | capture | resync.
- Produces: diffBoardSnapshots(previous, current): BoardDiffResult.

- [ ] Step 1: écrire les tests quiet d2-d4, adversaire b8-c6, capture e6xd5, aucun changement, ordre différent et bruit visuel logique identique.

Run: npm test
Expected: RED, diffBoardSnapshots absent.

- [ ] Step 2: implémenter un diff par occupation de case, indépendant du timestamp, de l’ordre et des éléments DOM.

Run: npm test
Expected: cas confirmés verts.

- [ ] Step 3: écrire les tests roque, promotion, en passant, deux mouvements, disparition seule et capture alliée.

Run: npm test
Expected: RED si une transition non supportée est faussement classée.

- [ ] Step 4: retourner resync avec removed/added pour tout motif non prouvé.

Run: npm test
Expected: tous les tests diff verts.

### Task 4: Chronos et captured-pieces en TDD

**Files:**
- Create: tests/clockReader.test.ts
- Create: tests/capturedPiecesReader.test.ts
- Create: src/chesscom/clockReader.ts
- Create: src/chesscom/capturedPiecesReader.ts

**Interfaces:**
- Produces: readClocks(root, timestamp): ClockSnapshot.
- Produces: parseCapturedPieceClass(token): CapturedPieceCount | null.
- Produces: parseCapturedScore(text): number | null.
- Produces: readCapturedPieces(root, timestamp): CapturedPiecesSnapshot.

- [ ] Step 1: tester les deux chronos, 10:00 et la couleur active via clock-player-turn.

Run: npm test
Expected: RED, clockReader absent.

- [ ] Step 2: implémenter uniquement avec SELECTORS et CLASS_NAMES.

Run: npm test
Expected: tests chronos verts.

- [ ] Step 3: tester b-2-pawns, b-pawn, w-bishop, w-knight, nombres génériques, pluriels invalides et score +4.

Run: npm test
Expected: RED, capturedPiecesReader absent.

- [ ] Step 4: implémenter la grammaire générique et le lecteur diagnostique secondaire.

Run: npm test
Expected: tests captured-pieces verts.

### Task 5: MoveObserver debouncé en TDD

**Files:**
- Create: tests/moveObserver.test.ts
- Create: src/chesscom/moveObserver.ts
- Create: src/diagnostics/logger.ts

**Interfaces:**
- Produces: BOARD_STABILIZATION_MS, valeur unique documentée.
- Consumes: board root, reader injecté, observer factory, scheduler, logger et callback.
- Produces: start(), stop(), markDirty() et getSnapshot().

- [ ] Step 1: tester que plusieurs MutationRecords planifient une seule lecture et un seul événement après stabilisation.

Run: npm test
Expected: RED, MoveObserver absent.

- [ ] Step 2: implémenter le debounce et la baseline initiale sans événement.

Run: npm test
Expected: scénario quiet vert.

- [ ] Step 3: tester dragging sans adoption de baseline, bruit visuel sans événement, capture, resync ambigu puis mouvement depuis la nouvelle baseline.

Run: npm test
Expected: RED sur les branches manquantes.

- [ ] Step 4: implémenter les branches transient, none, move/capture et resync avec logs explicites.

Run: npm test
Expected: tous les tests MoveObserver verts.

### Task 6: Façade ChessComOnlineAdapter en TDD

**Files:**
- Create: tests/ChessComOnlineAdapter.test.ts
- Create: src/chesscom/ChessComOnlineAdapter.ts

**Interfaces:**
- Produces: detectBoard(), connect(), disconnect() et readState().
- Produces: ChessComOnlineState contenant board, clocks et capturedPieces.
- Consumes: un ParentNode et les dépendances runtime injectables.

- [ ] Step 1: tester board absent, board détecté, lecture initiale et délégation des événements.

Run: npm test
Expected: RED, ChessComOnlineAdapter absent.

- [ ] Step 2: implémenter la façade sans sélecteur littéral et sans conserver de référence de pièce.

Run: npm test
Expected: tous les tests adaptateur verts.

### Task 7: Consolidation Research dynamique

**Files:**
- Modify: research/online/dom-contract.md
- Modify: research/online/observations.md
- Create: research/online/move-observations.json
- Create: research/online/capture-observations.json

**Interfaces:**
- Produces: preuves exactes d2-d4, b8-c6, e6xd5, dragging, element-pool/highlight, childList et captured-pieces.
- Preserves: six fichiers pending commentaire-only.

- [ ] Step 1: ajouter les deux JSON sans timestamp, outerHTML, identité DOM ni ordre inventé.

Run: node -e avec JSON.parse sur les deux fichiers
Expected: deux JSON valides.

- [ ] Step 2: déplacer les nouvelles observations vers CONFIRMED et limiter UNCONFIRMED aux outerHTML complets, séquences universelles et cas non observés.

- [ ] Step 3: documenter l’architecture v0.1 réellement implémentée et la liste exacte des cas non supportés.

Run: recherche textuelle des preuves et contrôle comment-only de pending
Expected: toutes les preuves présentes, six pending inchangés dans leur nature.

### Task 8: Vérification et revue

**Files:**
- Review: tous les fichiers créés et modifiés.

- [ ] Step 1: exécuter la suite complète.

Run: npm test
Expected: tous les tests passent, zéro échec.

- [ ] Step 2: exécuter le typecheck et le build.

Run: npm run typecheck
Expected: exit 0.

Run: npm run build
Expected: exit 0.

- [ ] Step 3: demander une revue indépendante ciblée sur faux positifs de mouvements, encapsulation DOM et conformité Research.

- [ ] Step 4: corriger toute anomalie importante avec un nouveau test rouge avant le correctif, puis relancer test, typecheck et build.

