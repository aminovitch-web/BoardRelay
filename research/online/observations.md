# Observations — Chess.com Online

## Périmètre et provenance

Ces recherches concernent uniquement les parties Chess.com Online contre un autre joueur. Les données Bot, si elles sont ajoutées, restent dans ../legacy-bot et ne doivent pas piloter ChessComOnlineAdapter.

L’ancien fragment board-initial ne suffisait pas à prouver seul une provenance Online ou Bot. Ses 32 pièces et son SVG ont été conservés parce qu’ils correspondent au snapshot initial demandé. Les nouvelles observations Online indépendantes confirment maintenant element-pool, highlights, dragging, mouvements et capture. Le highlight square-54 historique ne constitue pas une preuve supplémentaire.

Les six fichiers online/pending restent commentaire-only : les transitions de classes sont réelles, mais aucun outerHTML complet avant/après n’a été fourni. `players-initial.html` conserve lui aussi explicitement la frontière entre fragments réels, champs relevés manuellement et outerHTML encore manquant.

## Preuves dynamiques confirmées

| Contexte | Ancienne classe | Nouvelle classe | Interprétation |
|---|---|---|---|
| Drag local | piece wp square-42 | piece wp square-42 dragging | état transitoire, ignorer |
| Drag sans case | piece wp square-42 dragging | piece wp dragging | état transitoire, ignorer |
| Coup local | piece wp square-42 | piece wp square-44 | pion blanc d2-d4 |
| Coup adverse | piece bn square-28 | piece bn square-36 | cavalier noir b8-c6 |
| Highlight | element-pool | highlight square-71 | bruit visuel |
| Highlight retiré | highlight square-33 | element-pool | bruit visuel |
| Pièce capturée | piece wn square-45 | element-pool | cavalier blanc retiré de d5 |
| Attaquant | piece bp square-56 | piece bp square-45 | pion noir e6xd5 |

Les preuves structurées, sans timestamp ni ordre de MutationRecords inventé, sont dans move-observations.json et capture-observations.json.

## Preuve manuelle d’identité authentifiée

Une inspection d’une vraie page de partie Online, menée hors de `#board-layout-player-top` et `#board-layout-player-bottom`, a relevé trois liens `/member/` :

| Rôle observé | href | classes | texte |
|---|---|---|---|
| Compte connecté / sidebar | `https://www.chess.com/member/dalkoniow` | `sidebar-link cc-button-component` | `Dalkoniow` |
| Joueur de partie | `https://www.chess.com/member/varaa2` | `user-username username` | `varaa2` |
| Joueur de partie | `https://www.chess.com/member/dalkoniow` | `user-username username` | `Dalkoniow` |

Le signal indépendant retenu est donc `a.sidebar-link.cc-button-component[href*="/member/"]`. Cette preuve est une inspection DOM manuelle, pas un diagnostic console BoardRelay. Seule l’URL absolue a été observée ; les URL relatives, candidats identiques ou contradictoires et différences de casse sont des cas de robustesse couverts par les tests.

## Preuve live PlayerContext Noir et correction du signal couleur

Un premier smoke PlayerContext a identifié `Dalkoniow` via la sidebar, puis l’a apparié uniquement au bloc bottom face à `varaa2` top. Ce même bloc bottom portait une horloge `clock-black` et un suffixe username `cc-user-username-white`. Après `e2 -> e4`, BoardRelay a lu `Turn: black`, `Clock white: 9:58` et `Clock black: 8:59`, ce qui est cohérent avec `varaa2=White` et `Dalkoniow=Black`.

Cette observation rejoint le fragment antérieur `sofianrezazgui` : ce joueur était Noir alors que son élément portait `cc-user-username-white`. Le suffixe username avait été qualifié à tort à partir de son nom de classe, sans corrélation avec une horloge ou une couleur de pièces. Sa signification visuelle exacte reste inconnue ; le fait confirmé est qu’il ne peut pas servir de couleur échiquéenne.

## Définition d’un snapshot stable

Une lecture est stable seulement si chaque élément sélectionné par .piece possède :

- un unique code parmi wp, wn, wb, wr, wq, wk, bp, bn, bb, br, bq, bk ;
- une unique classe square-XY valide ;
- aucune classe dragging ;
- une case non occupée par une autre pièce du même snapshot.

Si une seule pièce échoue, le snapshot complet est not-ready et la dernière baseline stable est conservée. Les données normalisées ne contiennent que color, type et square ; elles ne conservent ni classe CSS ni HTMLElement.

## Architecture v0.1 implémentée

~~~text
ChessComOnlineAdapter
    |
    +-- boardReader
    +-- squareParser
    +-- clockReader
    +-- playerContextReader
    +-- capturedPiecesReader
    +-- MoveObserver
    +-- moveHistoryReader
    +-- MoveHistoryObserver
    |
    +-- BoardSnapshot data-only
    +-- diffBoardSnapshots pur
    +-- MoveHistorySnapshot data-only
    |
    -> LogicalMoveEvent: move | capture

ChessComOnlineLifecycle
    |
    +-- readState(snapshot.timestamp), une fois par snapshot accepté
    +-- onlineDiagnostics pur
    +-- playerDiagnostics pur
    +-- ChessGameState, règles/historique à un ply
    +-- ChessHistoryReconstructor, seulement sur historique trusted + board exact
    |
    -> diagnostics console white/black et local/opponent
~~~

Tous les sélecteurs et tokens CSS Chess.com sont centralisés dans src/chesscom/selectors.ts. Les modules src/game restent indépendants du DOM Chess.com.

## Couche de règles déterministe — étape 2A

Le `BoardSnapshot` reste la preuve de ce qui est visible. Il ne devient jamais directement un FEN complet. Si le premier snapshot correspond exactement à la position standard, `ChessGameState` initialise chess.js puis compare chaque nouveau snapshot à l’état courant et aux positions produites par tous les coups légaux à un demi-coup. Un unique résultat est committé ; zéro ou plusieurs résultats provoquent une désynchronisation sans remplacer le dernier état fiable.

Une première position non initiale reste `reconstruction-required` avec FEN indisponible. Un full resync DOM immédiatement après une initialisation encore sans coup peut signaler la même discontinuité d’initialisation ; après un coup validé, un saut reste une vraie désynchronisation. Le baseline DOM peut continuer à adopter ses snapshots pour l’observation, tandis que le baseline chess.js reste au dernier état légal fiable.

Les tests réglementaires couvrent roques, en passant, promotions, échec, mat et pat. Ces résultats prouvent l’intégration déterministe de chess.js, pas la forme ou le timing du DOM Chess.com pour ces événements, qui restent à confirmer en live.

## Algorithme MoveObserver

~~~text
MutationObserver
  -> ignore la sémantique des MutationRecords individuels
  -> marque le board dirty
  -> annule et reprogramme un debounce centralisé de 50 ms
  -> relit toutes les pièces
  -> abandonne la lecture si dragging ou snapshot incomplet
  -> compare avec la dernière baseline stable
  -> none : aucun événement
  -> move/capture : adopte la position et émet une fois
  -> ambigu : adopte la position comme full resync, sans MoveEvent
~~~

Les mutations element-pool, highlight et childList peuvent provoquer une relecture, mais ne produisent jamais directement un événement. Plusieurs mutations d’un même coup aboutissent au maximum à un événement logique pour la position stabilisée.

La valeur 50 ms est une heuristique v0.1 centralisée et injectable. Sa valeur optimale reste à mesurer sur davantage de parties Online.

## Diff de position

diffBoardSnapshots est pur, indépendant de MutationObserver, du timestamp, de l’ordre DOM et de l’identité des nœuds.

Il reconnaît seulement :

- un removed + un added de même couleur/type : move ;
- deux removed + un added, avec attaquant apparié et victime adverse sur la destination : capture normale ;
- aucun changement logique : none.

Roque, promotion, en passant, changements multiples, disparition ou apparition isolée donnent resync. Cette prudence empêche de prétendre supporter des comportements non observés.

La production ne marque pas un `LogicalMoveEvent` comme local ou remote. Elle expose la couleur du coup. La perspective local/adversaire est une projection diagnostique séparée, résolue depuis l’identité authentifiée et relue à chaque snapshot accepté.

## PlayerContext authentifié

Le flux implémenté est :

~~~text
liens sidebar /member/
  -> extraction d’une identité authentifiée unique
usernames des blocs top/bottom
  -> matching exclusif, insensible à la casse
horloges top/bottom + couleurs white/black
  -> unique signal couleur par emplacement
PlayerContext
  -> local/opponent clocks, pieces et missing
~~~

L’identité vient du segment exact `/member/<username>` d’un href Chess.com HTTP(S), relatif ou absolu. Le texte du lien ne sert qu’à préserver sa casse d’affichage s’il désigne le même username. Plusieurs liens sidebar ne sont acceptés que s’ils normalisent tous vers le même nom.

Le matching exige que l’identité corresponde à exactement un username de partie. Une identité absente ou invalide, des candidats sidebar contradictoires, zéro correspondance ou deux correspondances rendent le contexte indisponible. Aucun de ces cas ne déclenche `bottom=local` ou un autre fallback positionnel.

La couleur d’un emplacement vient uniquement de son horloge `clock-top|bottom` + exactement une classe `clock-white|black`. Les classes `cc-user-username-white|black` sont ignorées : elles ne confirment pas l’horloge, ne la contredisent pas et ne servent jamais de fallback. Après le matching d’identité, une couleur locale fiable permet de déduire la couleur adverse opposée seulement si l’emplacement adverse n’expose aucun signal clock ambigu ou contradictoire. Cette déduction binaire white/black n’utilise pas la position. Une horloge locale absente ou ambiguë laisse `localColor` indisponible. Deux couleurs clock concurrentes ou la même couleur explicite aux deux positions produit un mismatch ; les projections relatives deviennent indisponibles.

Lorsque le contexte est valide, `localTime` et `opponentTime` sont indexés par les couleurs résolues. Les comptes de pièces viennent du snapshot accepté : `localMissing` et `opponentMissing` valent `16 - pieces`. Un compte supérieur à 16 est traité comme non standard et bloque la projection relative. Les données brutes white/black restent journalisées même lorsque la perspective locale est indisponible.

Le lecteur est stateless : il ne conserve ni username, ni couleur, ni rating, ni association de chrono d’une partie ou d’un snapshot antérieur. Un changement SPA, un remplacement de board ou une nouvelle hydratation provoque une nouvelle lecture du DOM courant.

Les tests couvrent notamment URL absolue/relative, casse, doublons identiques ou contradictoires, identité top/bottom, absence ou ambiguïté des horloges, classes username visuelles opposées ou doubles, local White puis Black, permutation des blocs représentant Flip Board ou White Always on Bottom et absence explicite de fallback. Les cas non observés en Firefox restent distingués des preuves live ci-dessus.

## Chronos et pièces capturées

Le trait vient uniquement de .clock-component.clock-player-turn puis de clock-white ou clock-black. Le texte du temps reste brut et vient de .clock-time-monospace[role="timer"].

Le lecteur captured-pieces comprend les observations b-2-pawns, w-bishop, w-knight et score +4, ainsi qu’une grammaire générique nombre/type. Les groupes restent anonymes : aucune sémantique n’est déduite de player-color="1|2".

## Prochains tests UNCONFIRMED

- [ ] OuterHTML complet avant et après un mouvement
- [ ] OuterHTML complet avant et après une capture
- [ ] OuterHTML complet de wc-captured-pieces après capture
- [ ] OuterHTML complet du lien sidebar authentifié
- [ ] Smoke PlayerContext avec le joueur local Blanc
- [ ] Smoke PlayerContext clock-only post-correctif avec le joueur local Noir
- [ ] Smoke Flip Board : identité et couleur locales inchangées
- [ ] Smoke White Always on Bottom : aucune identité déduite de la position
- [ ] Invariance de square-XY lorsque le board est inversé
- [ ] Roque
- [ ] Promotion
- [ ] Prise en passant
- [ ] Premove
- [ ] Refresh/rejoin en milieu de partie
- [ ] Historique complet
- [ ] FEN et PGN
- [ ] Fin de partie

## Hors périmètre de l’étape 2A

Aucun Stockfish, moteur d’analyse, LLM, backend, API, base de données, automatisation UI ou réseau n’est ajouté. chess.js 1.4.0 est désormais présent uniquement comme moteur local de règles et d’historique. La reconstruction reload/rejoin midgame, le PGN Chess.com et toute recherche multi-ply restent hors périmètre.

## Reconnaissance 2B : resultat runtime active

La preuve DOM reelle de la move list est maintenant archivee dans `research/online/move-list-real.html`. Elle confirme le chemin principal :

`wc-mode-swap-move-list`
-> `wc-simple-move-list`
-> `.main-line-row.move-list-row[data-whole-move-number]`
-> `.node.white-move.main-line-ply[data-node]` / `.node.black-move.main-line-ply[data-node]`
-> `.node-highlight-content`
-> `[data-figurine]`

Le runtime 2B est donc branche de facon conservative :

- `moveHistoryReader` lit uniquement cette main line prouvee ;
- `MoveHistoryObserver` stabilise les mutations et republie l'historique logique complet ;
- le lifecycle croise `latestMoveHistory` et `latestBoardSnapshot` par `gameId`, `sessionEpoch`, `historyRevision` et `boardRevision` ;
- `ChessHistoryReconstructor` rejoue toute la sequence dans un `Chess` neuf ;
- `ChessGameState.adoptReconstruction()` n'adopte le candidat qu'apres coherence interne et match exact final avec le board observe.

Un resultat `candidate-ready` reste un candidat non adopte. Le succes runtime n'est journalise qu'apres l'adoption atomique effective.

Les zones encore non prouvees en live restent le scroll long/virtualisation, certaines variantes SAN visuelles et d'autres cas de reload/rejoin, mais elles n'empechent plus l'activation prudente de l'etape 2B sur le chemin DOM actuellement confirme.
