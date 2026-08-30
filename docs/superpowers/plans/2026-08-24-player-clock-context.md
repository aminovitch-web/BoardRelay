# PlayerContext authentifié — plan d’implémentation

**Objectif :** identifier le joueur local à partir du compte Chess.com authentifié, puis exposer joueurs, couleurs, chronos et inventaires en sémantique `local/opponent`, sans aucune hypothèse positionnelle.

**Architecture :** un lecteur DOM stateless lit séparément l’identité authentifiée et les deux emplacements `top/bottom`. Il associe l’identité à exactement un emplacement par username normalisé, puis lit la couleur exclusivement sur l’horloge de cet emplacement. `ChessComOnlineAdapter.readState()` produit un contexte frais à chaque snapshot accepté. Des fonctions pures dérivent chronos et inventaires relatifs, tandis que les diagnostics bruts `white/black` restent inchangés.

**Contrat d’identité confirmé :** le compte connecté est exposé hors des blocs joueurs par `a.sidebar-link.cc-button-component[href*="/member/"]`. Le username d’identité est extrait du segment `/member/<username>` d’une URL relative ou absolue. Le texte du lien peut uniquement préserver la casse d’affichage lorsqu’il désigne le même username. Les blocs de partie restent lus via `#board-layout-player-top|bottom [data-test-element="user-tagline-username"]`.

**Correction live :** `cc-user-username-white|black` avait été interprété comme couleur sans preuve corrélée. Deux observations réelles l’ont réfuté, dont `sofianrezazgui` jouant Noir avec le suffixe `white` et Dalkoniow bottom/Noir avec `clock-bottom.clock-black` mais le même suffixe visuel. Ces classes sont désormais ignorées ; une clock-color absente ou ambiguë reste indisponible.

## Contraintes globales

- Conserver les 144 tests de référence et tous les comportements existants.
- Ne pas modifier `BoardReader`, `diffBoardSnapshots`, `MoveObserver`, scheduler, debounce, maxWait ou retry.
- Ne jamais déduire `local` de `top`, `bottom`, `white` ou `black` sans correspondance d’identité authentifiée unique.
- Ne jamais utiliser `bottom = local`, même temporairement ou silencieusement.
- Comparer les usernames sans tenir compte de la casse, tout en conservant leur forme d’affichage dans les diagnostics.
- La couleur vient uniquement de l’horloge positionnelle avec exactement une classe `clock-white|black`. Les classes username ne confirment, ne contredisent et ne remplacent jamais ce signal.
- Une identité absente, ambiguë ou non appariée rend les projections relatives indisponibles ; aucune donnée antérieure n’est réutilisée.
- Les chronos et compteurs bruts `white/black` restent disponibles.
- Aucun cache de `PlayerContext` dans l’adapter ou le lifecycle.
- Aucun chess.js, Stockfish, LLM, overlay, réseau, backend, API ou nouvelle dépendance.
- Ce workspace n’étant pas un dépôt Git, les checkpoints de revue remplacent les commits.

---

### Tâche 1 — Lecteur DOM PlayerContext

**Fichiers :**

- Modifier `src/chesscom/selectors.ts`
- Modifier `src/chesscom/clockReader.ts`
- Créer `src/chesscom/playerContextReader.ts`
- Créer `tests/playerContextReader.test.ts`
- Modifier `tests/all.test.ts`

- [x] Écrire d’abord les tests rouges couvrant : identité bottom, identité top, URL absolue, URL relative, casse différente, sidebar absente, candidats sidebar identiques, candidats contradictoires, aucun joueur correspondant, deux joueurs correspondant, changement White → Black, inversion top/bottom, absence explicite de fallback bottom.
- [x] Ajouter aussi les cas couleur : local top/bottom avec clock white/black, clock absente ou ambiguë, suffixes username visuels opposés ou doubles ignorés, couleurs clock identiques aux deux positions, username absent et hydratation lors d’une lecture ultérieure.
- [x] Centraliser les tokens suivants :

```ts
SELECTORS.AUTHENTICATED_MEMBER_LINK =
  'a.sidebar-link.cc-button-component[href*="/member/"]';
SELECTORS.PLAYER_RATING = '[class*="cc-user-rating-"]';
CLASS_NAMES.CLOCK_TOP = "clock-top";
CLASS_NAMES.CLOCK_BOTTOM = "clock-bottom";
```

- [x] Exporter la règle exclusive existante sous `readClockColor(element)` sans la modifier.
- [x] Extraire chaque candidat avec `getAttribute("href")`, `new URL(href, "https://www.chess.com")`, un hostname Chess.com valide et un pathname correspondant exactement à `/member/<segment>` avec slash final optionnel. Décoder prudemment le segment ; une URL ou un segment invalide ne produit pas d’identité.
- [x] Accepter plusieurs candidats seulement s’ils normalisent tous vers le même username. Préserver la casse du texte du lien si son contenu normalisé égale le segment ; sinon préserver la casse du segment.
- [x] Lire les usernames top/bottom, les normaliser uniquement pour la comparaison et exiger une correspondance exclusive : zéro ou deux correspondances rendent le joueur local indisponible.
- [x] Conserver `localPosition` et `opponentPosition` dans le contexte disponible afin que Flip Board ne change jamais l’identité, uniquement la position observée.
- [x] Lire uniquement la clock-color de chaque position ; une clock locale absente donne `null`, une clock ambiguë produit un mismatch, et les suffixes username sont ignorés. Si top/bottom ont la même couleur clock, produire un mismatch et invalider les deux couleurs. Déduire la couleur adverse opposée d’une couleur locale fiable seulement si aucun signal/mismatch clock adverse ne l’interdit.
- [x] Parser le rating uniquement si le texte entier correspond à `(<entier>)`; il reste nullable et non bloquant.
- [x] Exécuter `npm test` au RED puis au GREEN.

Types attendus, à affiner sans affaiblir le contrat :

```ts
type PlayerPosition = "top" | "bottom";

type AuthenticatedIdentity =
  | { kind: "available"; username: string; source: "sidebar-member-link" }
  | { kind: "unavailable"; reason: AuthenticatedIdentityUnavailableReason };

interface PlayerIdentity {
  readonly username: string | null;
  readonly position: PlayerPosition | null;
  readonly color: Color | null;
  readonly rating: number | null;
}

interface PlayerContext {
  readonly authenticated: AuthenticatedIdentity;
  readonly local: PlayerIdentity;
  readonly opponent: PlayerIdentity;
  readonly unavailableReason: PlayerContextUnavailableReason | null;
  readonly mismatches: readonly PlayerContextMismatch[];
  readonly timestamp: number;
}
```

---

### Tâche 2 — Projections sémantiques et diagnostics purs

**Fichiers :**

- Créer `src/chesscom/playerDiagnostics.ts`
- Créer `tests/playerDiagnostics.test.ts`
- Modifier `tests/all.test.ts`

- [x] Écrire les tests rouges de `deriveClockContext`, `deriveRelativePieceContext`, `deriveGameStateSummary` et des formatteurs exacts.
- [x] Une projection est utilisable seulement si l’identité locale est résolue, aucun mismatch n’existe, les deux couleurs sont présentes et opposées, et les comptes de pièces ne dépassent pas 16 par couleur.
- [x] Associer les temps et pièces uniquement via `local.color`; ne jamais compléter une couleur absente à partir d’une position ou d’une valeur précédente.
- [x] Conserver `whitePieces` et `blackPieces` même lorsque les champs relatifs sont indisponibles.
- [x] Rendre tout `null` sous forme `unavailable`.
- [x] Produire les diagnostics exacts `Authenticated identity`, `Player context`, `Clock context` et `Game state summary`, ainsi que leurs formes indisponibles/mismatch.
- [x] Exécuter `npm test` au RED puis au GREEN.

Format disponible attendu :

```text
Authenticated identity
username: Dalkoniow
source: sidebar-member-link
```

```text
Player context
localUsername: Dalkoniow
localPosition: bottom
localColor: white
opponentUsername: varaa2
opponentPosition: top
opponentColor: black
```

```text
Clock context
localTime: 9:58
opponentTime: 10:00
```

```text
Game state summary
localUsername: Dalkoniow
localColor: white
localTime: 9:58
localPieces: 16
localMissing: 0
opponentUsername: varaa2
opponentColor: black
opponentTime: 10:00
opponentPieces: 16
opponentMissing: 0
```

---

### Tâche 3 — Intégration adapter et lifecycle SPA

**Fichiers :**

- Modifier `src/chesscom/ChessComOnlineAdapter.ts`
- Modifier `src/extension/ChessComOnlineLifecycle.ts`
- Modifier `tests/ChessComOnlineAdapter.test.ts`
- Modifier `tests/ChessComOnlineLifecycle.test.ts`

- [x] Écrire les tests rouges exigeant `players: PlayerContext` dans `readState(timestamp)` et une lecture fraîche après mutation du DOM.
- [x] Ajouter uniquement `players: readPlayerContext(this.root, timestamp)` à l’état adapter ; ne pas modifier `connect`, `MoveObserver` ou le runtime.
- [x] Écrire les tests lifecycle rouges pour : partie A local White puis partie B local Black, board remplacé, même board avec nouveau `gameId`, callback obsolète ignoré, mismatch bloquant les projections, Flip Board et White Always on Bottom représentés par des permutations top/bottom sans changement d’identité locale.
- [x] Conserver un seul `adapter.readState(snapshot.timestamp)` par snapshot accepté.
- [x] Journaliser dans l’ordre : snapshot brut, identité authentifiée, mismatches, contexte joueur, turn et clocks brutes, contexte clock, cross-check captured-pieces, résumé de partie.
- [x] Utiliser le snapshot accepté du callback pour les pièces, sans cache de contexte.
- [x] Exécuter `npm test` au RED puis au GREEN.

---

### Tâche 4 — Graphe Firefox, contrat DOM et protocole live

**Fichiers :**

- Modifier `extension/firefox/manifest.json`
- Modifier `tests/firefoxPackage.test.ts`
- Modifier `research/online/players-initial.html`
- Modifier `research/online/dom-contract.md`
- Modifier `research/online/observations.md`
- Modifier `docs/firefox-live-smoke-test.md`

- [x] Exécuter le test du graphe avant le manifest afin d’observer le RED des nouveaux modules atteignables.
- [x] Ajouter uniquement `chesscom/playerContextReader.js` et `chesscom/playerDiagnostics.js` aux ressources web accessibles, sans permission, background ou réseau.
- [x] Documenter le sélecteur sidebar confirmé, l’extraction relative/absolue, le matching exclusif, la couleur clock-only et l’interdiction de tout fallback positionnel ou visuel.
- [x] Ajouter un protocole Firefox précis couvrant local White, local Black, Flip Board, White Always on Bottom, sidebar absente et conflit contrôlé.
- [x] Ne pas prétendre disposer de logs d’un smoke test live qui n’a pas été exécuté dans Firefox ; distinguer les signatures attendues des logs réellement observés.
- [x] Vérifier le périmètre interdit :

```powershell
rg -n -i "stockfish|chess\.js|openai|anthropic|gemini|ollama|fetch\(|xmlhttprequest|websocket|overlay" src extension scripts package.json
```

- [x] Exécuter les validations finales fraîches :

```powershell
npm test
npm run typecheck
npm run build
```

Résultat attendu : trois codes zéro, suite complète verte et extension Firefox prête dans `dist/`.
