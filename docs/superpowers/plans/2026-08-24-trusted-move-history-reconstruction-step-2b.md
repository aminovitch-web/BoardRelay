# Trusted Move-History Reconstruction Step 2B Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** préparer un noyau déterministe de reconstruction depuis un historique normalisé, tout en bloquant explicitement toute lecture DOM et toute adoption runtime tant que le DOM réel de la move list Chess.com n'est pas prouvé.

**Architecture:** un DTO indépendant du DOM décrit les plies et leur contexte de session. Un reconstructor pur rejoue les SAN canoniques dans une nouvelle instance `Chess`, compare la projection finale au `BoardSnapshot`, puis retourne seulement un candidat non adopté. Le lifecycle 2A, `ChessGameState`, l'adapter, les sélecteurs et le manifest restent inchangés ; la reconnaissance suivante est manuelle et ciblée sur un élément choisi dans l'inspecteur Firefox.

**Tech Stack:** TypeScript strict, Node test runner, chess.js 1.4.0 local, Firefox Manifest V3 existant.

## Global Constraints

- Baseline vérifiée avant modification : 232 tests, 232 pass, 0 fail.
- Ne jamais inventer un sélecteur Chess.com ni déclarer une fixture synthétique comme preuve DOM.
- Ne jamais fabriquer un FEN depuis le placement visible ; seul `new Chess()` + replay légal peut produire un candidat.
- Aucune activation runtime, aucune adoption dans `ChessGameState`, aucun réseau, aucune permission Firefox, aucun Stockfish, LLM ou overlay.
- La notation normalisée doit égaler exactement un SAN canonique de chess.js ; aucune normalisation Chess.com (`NBSP`, `0-0`, annotations, glyphes) n'est autorisée avant observation réelle.
- Le candidat doit conserver l'instance `Chess` rejouée afin de préserver répétition et états réglementaires.
- Le dépôt fourni ne contient pas de métadonnées Git ; les checkpoints seront vérifiés par tests et inspection de fichiers, sans commande de commit.

---

### Task 1: Figer le résultat de reconnaissance et la frontière de confiance

**Files:**
- Create: `research/online/move-history-reconnaissance.md`
- Modify: `research/online/dom-contract.md`
- Modify: `research/online/observations.md`
- Modify: `docs/chess-game-state.md`
- Modify: `docs/firefox-live-smoke-test.md`

**Interfaces:**
- Consumes: preuves locales dans `research/online`, pièces jointes et sélecteurs centralisés existants.
- Produces: verdict `BLOCKED_FOR_TRUSTED_MOVE_HISTORY_DOM` et protocole exact de collecte manuelle, sans sélecteur automatique.

- [x] **Step 1: consigner les preuves négatives exactes**

Documenter qu'aucun conteneur, élément de ply, attribut, ordre, mécanisme de complétude ou comportement de virtualisation n'est prouvé. Mentionner que `.move-list .move` n'apparaît que comme exemple interdit dans la spécification.

- [x] **Step 2: définir une reconnaissance manuelle bornée**

Demander, à partir d'un coup sélectionné visuellement dans l'inspecteur Firefox, l'`outerHTML` du plus petit nœud de ply et du plus petit ancêtre stable contenant toute la liste. Répéter pour 0/1/2 plies, capture, roque, promotion, échec/mat, hydratation après reload, scroll haut/bas d'une partie longue et navigation SPA.

- [x] **Step 3: interdire le scanner heuristique**

Expliquer qu'un scanner global ou une recherche par texte serait un sélecteur implicite non prouvé, pourrait mélanger analyse/variantes/ancienne partie et ne peut établir ni complétude ni virtualisation.

- [x] **Step 4: vérifier la documentation**

Run: `rg -n "BLOCKED_FOR_TRUSTED_MOVE_HISTORY_DOM|move-history|outerHTML|virtual" research/online docs`

Expected: le blocage, les lacunes et les fragments à collecter sont explicites ; aucun nouveau sélecteur n'est présenté comme confirmé.

### Task 2: Définir le DTO neutre et le reconstructor candidat pur

**Files:**
- Create: `src/chess/moveHistoryTypes.ts`
- Create: `src/chess/ChessHistoryReconstructor.ts`
- Modify: `src/chess/chessTransitionMatcher.ts`
- Create: `tests/ChessHistoryReconstructor.test.ts`
- Modify: `tests/all.test.ts`

**Interfaces:**
- Consumes: `BoardSnapshot`, `sameBoardPosition`, `projectChessBoard`, `Chess`, `CommittedChessMove`.
- Produces: `MoveHistorySnapshot`, `reconstructChessHistory(request)`, et un résultat `candidate-ready | deferred | rejected` qui ne mute aucun tracker.

- [x] **Step 1: écrire les tests rouges du contrat de contexte et de séquence**

Tester les statuts `history-empty`, `history-partial`, `history-hydrating`, `history-malformed`, `history-unavailable`, un `sessionEpoch`/`gameId` stale, un historique commençant après `1.white`, un trou, une couleur ou un numéro incohérent, et une notation vide/avec whitespace.

Run: `npm test`

Expected: compilation en échec car `moveHistoryTypes.ts` et `ChessHistoryReconstructor.ts` n'existent pas.

- [x] **Step 2: définir les DTO discriminés minimaux**

Créer les signatures suivantes :

```ts
export interface MoveHistoryPly {
  readonly plyIndex: number;
  readonly moveNumber: number;
  readonly color: "white" | "black";
  readonly notation: string;
}

export interface MoveHistorySnapshotBase {
  readonly gameId: string | null;
  readonly sessionEpoch: number;
  readonly revision: number;
  readonly timestamp: number;
  readonly source: string;
  readonly observedBoardRevision: number;
  readonly plies: readonly MoveHistoryPly[];
}

export type MoveHistorySnapshot =
  | (MoveHistorySnapshotBase & { readonly status: "history-ready"; readonly completeFromStart: true; readonly reason: null })
  | (MoveHistorySnapshotBase & { readonly status: "history-empty" | "history-partial" | "history-hydrating" | "history-malformed" | "history-unavailable"; readonly completeFromStart: boolean; readonly reason: MoveHistorySnapshotReason });
```

Le type transporte une déclaration du futur reader ; il ne rend jamais une source DOM fiable par lui-même.

- [x] **Step 3: écrire les tests rouges du replay et du matching final**

Tester `e4 e5 Nf3 Nc6`, captures, roques des deux couleurs et des deux côtés, perte des droits après retour roi/tour, en passant, promotions `=Q|R|B|N` dont capture-promotion, compteurs FEN, répétition, coup illégal/non canonique, board mismatch, race history/board puis retry compatible, et poursuite d'un coup légal depuis le candidat.

Run: `npm test`

Expected: les assertions échouent parce que `reconstructChessHistory` n'est pas implémenté.

- [x] **Step 4: implémenter le replay strict minimal**

`reconstructChessHistory` doit vérifier le contexte et la continuité, créer `new Chess()`, sélectionner exactement un élément de `chess.moves({ verbose: true })` dont `san === ply.notation`, appliquer par `{ from, to, promotion }`, puis comparer `projectChessBoard(candidate, observedBoard.timestamp)` avec `sameBoardPosition`.

Il doit aussi exiger `history.observedBoardRevision === request.boardRevision` avant replay. Ce garde-fou couvre le cas où un historique stale revient au même placement par répétition mais possède des compteurs et un état de nulle différents.

Le succès retourne :

```ts
{
  kind: "candidate-ready";
  candidate: {
    chess: Chess;
    history: readonly CommittedChessMove[];
    fen: string;
    turn: "white" | "black";
    gameId: string | null;
    sessionEpoch: number;
    historyRevision: number;
    boardRevision: number;
  };
}
```

Exporter sans changement comportemental le convertisseur de `ChessJsMove` déjà utilisé par le matcher 2A, puis le réutiliser.

- [x] **Step 5: vérifier le noyau pur**

Run: `npm test`

Expected: tous les anciens tests et les tests du reconstructor passent ; aucune méthode d'adoption ni import lifecycle n'existe.

### Task 3: Ajouter des diagnostics purs honnêtes

**Files:**
- Create: `src/chess/chessReconstructionDiagnostics.ts`
- Create: `tests/chessReconstructionDiagnostics.test.ts`
- Modify: `tests/all.test.ts`

**Interfaces:**
- Consumes: `MoveHistorySnapshot` et `ChessHistoryReconstructionResult`.
- Produces: diagnostics data-only pour snapshot, candidat, report et rejet ; aucune émission runtime tant que le reader n'existe pas.

- [x] **Step 1: écrire les tests rouges des messages exacts**

Exiger :

```text
Move history snapshot
status: history-unavailable
plies: 0
completeFromStart: false
source: unavailable
reason: trusted-move-history-dom-unconfirmed
```

et les titres `Chess reconstruction candidate ready`, `Chess reconstruction deferred`, `Chess reconstruction rejected` avec reason codes et contexte borné, sans DOM complet.

- [x] **Step 2: vérifier RED**

Run: `npm test`

Expected: compilation en échec car le formatter n'existe pas.

- [x] **Step 3: implémenter les formatters data-only**

Retourner des chaînes déterministes sans logger ni inspecter le DOM. Le mot `succeeded` reste réservé à la future adoption atomique ; un test pur ne doit produire que `candidate ready`.

- [x] **Step 4: vérifier GREEN**

Run: `npm test`

Expected: tous les tests passent.

### Task 4: Vérifier la frontière de sécurité et le build

**Files:**
- Verify only: `src/extension/ChessComOnlineLifecycle.ts`
- Verify only: `src/chess/ChessGameState.ts`
- Verify only: `src/chesscom/selectors.ts`
- Verify only: `extension/firefox/manifest.json`

**Interfaces:**
- Consumes: artefacts des tâches précédentes.
- Produces: preuve que le noyau est compilé mais non reachable depuis le content script.

- [ ] **Step 1: contrôler l'absence d'activation et de sélecteur**

Run: `rg -n "MoveHistory|reconstructChessHistory|move-list|move_history" src/extension src/chesscom extension/firefox`

Expected: aucune intégration lifecycle/adapter/manifest et aucun sélecteur move-list.

- [ ] **Step 2: lancer la suite complète**

Run: `npm test`

Expected: 232 tests historiques plus les nouveaux tests, 0 fail.

- [ ] **Step 3: lancer le typecheck**

Run: `npm run typecheck`

Expected: exit 0.

- [ ] **Step 4: construire et vérifier Firefox**

Run: `npm run build`

Expected: `Firefox extension ready in dist/`, puis `Firefox dist verification passed.`

- [ ] **Step 5: contrôler réseau et permissions**

Run: `rg -n "fetch\(|XMLHttpRequest|WebSocket|EventSource|permissions|host_permissions|background" src extension/firefox/manifest.json`

Expected: aucune API réseau ajoutée et manifest inchangé sans permissions/background.

## Self-review

- Spec coverage: le noyau pur couvre validation, replay strict, matching exact et conservation de l'historique chess.js ; reader/observer/lifecycle/adoption et tests DOM sont explicitement bloqués par manque de preuve.
- Placeholder scan: aucune étape `TBD`/`TODO`; chaque travail autorisé et chaque hard stop ont une sortie testable.
- Type consistency: `MoveHistorySnapshot` alimente `reconstructChessHistory`; le résultat `candidate-ready` alimente uniquement les diagnostics purs et n'est jamais traité comme un succès adopté.
