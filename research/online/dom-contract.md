# Contrat DOM — Chess.com Online

Ce contrat concerne exclusivement les parties Chess.com Online contre un autre joueur. Les données de research/legacy-bot ne constituent jamais une référence d’implémentation Online. Les règles dynamiques ci-dessous viennent uniquement des nouvelles transitions réellement observées.

## CONFIRMED

### Échiquier, pièces et cases

- Le conteneur externe observé est identifié par #board-layout-chessboard.
- Le board actif observé est wc-chess-board#board-single ; l’exemple fourni porte la classe board.
- Les pièces sont des éléments div.piece.
- Classes blanches : wp = pawn, wn = knight, wb = bishop, wr = rook, wq = queen, wk = king.
- Classes noires : bp = pawn, bn = knight, bb = bishop, br = rook, bq = queen, bk = king.
- Une case utilise square-XY : X vaut 1 à 8 pour les fichiers a à h ; Y vaut 1 à 8 pour la rangée.
- Conversions confirmées : square-42 = d2, square-44 = d4, square-28 = b8, square-36 = c6, square-33 = c3, square-45 = d5 et square-56 = e6.
- La case logique vient de square-XY, jamais de la position visuelle de l’élément.

Un snapshot logique stable contient uniquement des éléments .piece ayant exactement un code couleur/type reconnu, exactement une classe square-XY valide et aucune classe dragging. Une seule pièce transitoire ou mal formée rend la lecture entière non stable.

### Mouvement local et dragging

Le mouvement local blanc d2 vers d4 est confirmé :

~~~text
piece wp square-42
->
piece wp square-44
~~~

Pendant le drag, les états suivants ont été observés :

~~~text
piece wp square-42 dragging
piece wp dragging
piece wp dragging square-42
~~~

Toute classe contenant dragging décrit un état transitoire. Elle ne doit jamais mettre à jour le snapshot logique ni produire un MoveEvent.

### Mouvement adverse

Le mouvement du cavalier noir b8 vers c6 est confirmé :

~~~text
piece bn square-28
->
piece bn square-36
~~~

La transition logique reste square-from vers square-to. Le `LogicalMoveEvent` conserve la couleur de la pièce et n’est pas requalifié en local ou remote. Le contexte diagnostique local/adversaire est résolu séparément à partir de l’identité authentifiée ; il ne modifie pas le diff de position.

### Element pool, highlights et childList

Les transitions visuelles suivantes sont confirmées Online :

~~~text
element-pool -> highlight square-71
highlight square-33 -> element-pool
~~~

Elles ne représentent pas un mouvement. Chess.com recycle des éléments ; un HTMLElement ne constitue donc jamais l’identité persistante d’une pièce.

Les mutations childList added et childList removed sont nombreuses pendant drag, effets, highlights et animations. Un MutationRecord childList isolé ne peut jamais produire un MoveEvent.

### Capture normale

La capture noire e6xd5 du cavalier blanc est confirmée :

~~~text
piece wn square-45 -> element-pool
piece bp square-56 -> piece bp square-45
~~~

La séquence individuelle des MutationRecords n’est pas contractuelle. La règle fiable est le diff entre deux positions stables :

1. l’attaquant noir pawn quitte e6 et apparaît sur d5 ;
2. la pièce white knight précédemment sur d5 disparaît ;
3. le résultat normalisé est une capture e6xd5 avec la victime sur d5.

### Observation et diff stables

La chaîne contractuelle v0.1 est :

~~~text
MutationObserver
  -> board dirty
  -> debounce centralisé
  -> lecture complète d’un snapshot stable
  -> diff avec la dernière position stable
  -> zéro ou un événement logique
~~~

Une position identique ne produit aucun événement. Un mouvement simple ou une capture normale confirmée produit un événement. Toute autre forme entraîne une resynchronisation complète sans MoveEvent.

### Chronos

- Les chronos Online utilisent .clock-component.
- Les couleurs sont .clock-white et .clock-black.
- Les positions observées sont .clock-top et .clock-bottom.
- Le joueur au trait porte .clock-player-turn.
- La valeur vient de .clock-time-monospace[role="timer"].
- La rotation du SVG timer n’est jamais une source de vérité.
- move-time-content et move-time-time restent des sélecteurs Bot legacy, interdits comme source Online.

### Joueurs

- Les emplacements observés sont #board-layout-player-top et #board-layout-player-bottom.
- Les composants utilisent .player-component.player-top et .player-component.player-bottom.
- Le nom utilise notamment [data-test-element="user-tagline-username"].
- Un fragment réel a montré `cc-user-username-white` sur le username de `sofianrezazgui` et `cc-user-rating-white` sur le rating adjacent `(402)`. Un smoke live ultérieur a établi que ce joueur jouait les Noirs : ces suffixes ne sont donc pas des signaux de couleur échiquéenne. Leur fonction de présentation exacte reste inconnue et le runtime les ignore.
- Une inspection manuelle d’une vraie partie a trouvé, hors des deux blocs joueurs, un lien de compte connecté avec `href=https://www.chess.com/member/dalkoniow`, `class="sidebar-link cc-button-component"` et `text=Dalkoniow`.
- La même page contenait deux liens de joueurs de partie `class="user-username username"` : `varaa2` et `Dalkoniow`. Ces liens ne sont pas le signal d’identité authentifiée.
- Le sélecteur centralisé du compte authentifié est `a.sidebar-link.cc-button-component[href*="/member/"]`.

Le username authentifié est extrait de `getAttribute("href")`, jamais déduit de la position du board :

1. résoudre le href relatif ou absolu avec `new URL(href, "https://www.chess.com")` ;
2. accepter uniquement HTTP(S) sur `chess.com` ou `www.chess.com` ;
3. exiger un pathname exactement de la forme `/member/<segment>` avec slash final optionnel ;
4. décoder prudemment le segment et rejeter un segment vide, mal encodé, contenant slash, antislash ou caractère de contrôle ;
5. comparer les candidats après trim/lowercase seulement ; plusieurs candidats sont acceptés uniquement s’ils désignent tous le même username ;
6. préserver pour le diagnostic la casse du texte du lien lorsque ce texte désigne le même segment, sinon celle du segment du pathname.

La forme absolue est la seule forme observée manuellement. La résolution d’un href relatif est un comportement de robustesse couvert par les tests.

Les usernames de partie sont lus séparément dans les blocs top et bottom. Le username authentifié est comparé sans tenir compte de la casse :

- une correspondance uniquement avec bottom donne `local=bottom`, `opponent=top` ;
- une correspondance uniquement avec top donne `local=top`, `opponent=bottom` ;
- aucune correspondance ou une correspondance avec les deux blocs rend le contexte local indisponible ;
- un lien absent, invalide ou plusieurs candidats sidebar contradictoires rendent également l’identité indisponible.

Il n’existe aucun fallback positionnel : `bottom=local`, `top=opponent`, `bottom=white` et `top=black` sont interdits. Flip Board ou White Always on Bottom peuvent changer les positions observées, jamais la règle d’identité.

La couleur est résolue exclusivement depuis les horloges positionnelles :

1. après le matching d’identité, sélectionner la position locale `top|bottom` correspondante ;
2. lire l’horloge de cette position et exiger exactement une classe `.clock-white|black` ;
3. une couleur clock absente laisse `localColor` indisponible, sans fallback ;
4. une horloge portant les deux classes, des horloges concurrentes d’une même position ou la même couleur explicite aux deux positions produit un mismatch et bloque les projections relatives ;
5. `cc-user-username-white|black` et `cc-user-rating-white|black` sont ignorés, même s’ils diffèrent de l’horloge ;
6. si la couleur locale est fiable et que l’emplacement adverse n’expose aucun signal clock ambigu ou contradictoire, déduire `opponentColor` comme la couleur opposée.

Cette déduction de la couleur adverse utilise uniquement le fait qu’une partie oppose Blancs et Noirs ; elle ne dépend jamais de top/bottom. Les projections `localTime/opponentTime` et `localPieces/opponentPieces/localMissing/opponentMissing` ne sont produites que si l’identité est résolue, qu’aucun mismatch n’existe et que les deux couleurs finales sont présentes et opposées. Les chronos et comptes bruts white/black restent disponibles en cas d’échec ; aucune ancienne valeur et aucune position ne servent de fallback.

Le smoke live qui a déclenché cette correction a donné `authenticatedUsername=Dalkoniow`, `localPosition=bottom`, `.clock-bottom.clock-black`, un suffixe visuel username `white`, puis `Turn: black` après `e2 -> e4`, avec `Clock white: 9:58` et `Clock black: 8:59`. L’identité, le coup et le trait sont cohérents avec Dalkoniow jouant Noir ; l’ancien mismatch clock/username était donc un faux positif.

### Pièces capturées

- Le composant est wc-captured-pieces avec board-id="board-single".
- captured-pieces-b-2-pawns a été observé pour le joueur blanc et signifie deux pions noirs capturés.
- captured-pieces-w-bishop et captured-pieces-w-knight ont été observés pour le joueur noir.
- captured-pieces-score avec le texte +4 a été observé comme avantage matériel affiché.
- Le parser v0.1 accepte une grammaire générique avec quantité optionnelle :

~~~text
^(?:captured-pieces-)?([wb])-(?:(\d+)-)?(pawn|knight|bishop|rook|queen)s?$
~~~

Les pièces capturées du DOM restent une information secondaire et diagnostique. Depuis l’étape 2A, `ChessGameState` devient la source réglementaire déterministe uniquement après une initialisation standard exacte et une suite continue de transitions légales uniques. Cela ne transforme pas les cas rares unit-testés en observations DOM live.

### Move list

- Le conteneur observé est `wc-mode-swap-move-list[board-id="board-single"]`.
- La liste principale observée est `wc-simple-move-list.move-list.chessboard-pkg-move-list-component[board-id="board-single"]`.
- Les lignes observées sont `.main-line-row.move-list-row[data-whole-move-number]`.
- Les plies de la main line observés sont `.node.white-move.main-line-ply[data-node]` et `.node.black-move.main-line-ply[data-node]`.
- Le SAN visible est lu dans `.node-highlight-content`.
- Un figurine tokenisé est exposé par `[data-figurine]`. L’exemple réel `[data-figurine="N"]` suivi du texte `c3` doit être reconstruit en `Nc3`.
- Les attributs `data-whole-move-number`, `data-node`, `data-ply` et `data-time` sont observés dans la fixture réelle `research/online/move-list-real.html`.

Le reader runtime 2B lit uniquement cette main line prouvée. Il exige :

1. des rows continues à partir de `data-whole-move-number="1"` ;
2. un `data-node` conservateur au format `0-X`, continu et 0-based ;
3. une alternance white/black cohérente ;
4. aucune structure inconnue dans `.node-highlight-content` ;
5. aucune lacune silencieusement tolérée.

Une row finale avec seulement le coup blanc reste un préfixe complet acceptable. En revanche, un premier ply absent produit `history-partial` avec `reason: history-start-missing`, un trou ultérieur produit `history-malformed` avec `reason: history-gap`, et une structure SAN inconnue produit `history-malformed`.

Au runtime, `MoveHistoryObserver` observe le root Chess.com, stabilise les mutations, relit la liste complète puis republie un `MoveHistorySnapshot` normalisé. Le lifecycle recroise ensuite cet historique avec le dernier `BoardSnapshot` stable et n’adopte une reconstruction que si `ChessHistoryReconstructor` rejoue toute la séquence, retrouve exactement le board et passe la garde atomique de `ChessGameState`.

## UNCONFIRMED

- La signification exacte de board-disabled ; son apparition après interruption est observée, pas son interprétation universelle.
- Les outerHTML complets du board avant et après un mouvement.
- Les outerHTML complets du board avant et après une capture.
- L’ordre universel des MutationRecords pour un mouvement ou une capture.
- La durée optimale du debounce ; 50 ms est une heuristique centralisée de v0.1.
- L’invariance de square-XY après inversion du board.
- L’orientation et le contenu de svg.coordinates dans une partie Online ; l’ancien fragment seul ne prouve pas sa provenance Online.
- La relation universelle top/bottom avec joueur local/adversaire reste volontairement non supposée et n’est plus une dépendance d’implémentation.
- Le comportement live du signal sidebar après Flip Board et après activation de White Always on Bottom ; les invariants sont couverts par tests, pas encore par un smoke réel communiqué.
- La présence d’un href sidebar relatif en production ; seule l’URL absolue a été observée.
- La correspondance sémantique de player-color="1" et player-color="2".
- Les formes captured-pieces autres que b-2-pawns, w-bishop, w-knight et score +4 comme observations réelles, même si la grammaire sait les parser.
- Le rôle Online exact de .hover-square et svg.arrows présents dans l’ancien fragment sans discriminant de mode.
- Le comportement DOM live du roque, de la promotion et de la prise en passant ; leur reconnaissance réglementaire par chess.js est couverte séparément par tests.
- Le premove.
- Le refresh ou rejoin en milieu de partie.
- La présence ou l’absence de virtualisation sur parties longues ; une move list tronquée doit rester `history-partial`.
- Toutes les formes de SAN Chess.com non encore observées en live, notamment roque, promotion, échec, mat et annotations additionnelles.
- La reconstruction du PGN complet ; le runtime reconstruit aujourd'hui l'etat chess.js et l'historique de coups valides.
- La fin de partie.

## PENDING TESTS

- [ ] OuterHTML complet du board immédiatement avant un mouvement Online.
- [ ] OuterHTML complet du même board immédiatement après ce mouvement.
- [ ] OuterHTML complet avant une capture.
- [ ] OuterHTML complet après une capture.
- [ ] OuterHTML complet de wc-captured-pieces après capture.
- [ ] Vérifier en Firefox les diagnostics PlayerContext clock-only post-correctif avec le joueur local Blanc puis Noir.
- [ ] Vérifier en Firefox que Flip Board conserve l’identité et la couleur locales.
- [ ] Vérifier en Firefox que White Always on Bottom ne change pas la règle d’identité.
- [ ] Capturer l’outerHTML complet du lien sidebar authentifié.
- [ ] Vérifier l’orientation des coordonnées avec Noir en bas.
- [ ] Vérifier si square-XY reste absolu après inversion.
- [ ] Observer un roque.
- [ ] Observer une promotion.
- [ ] Observer une prise en passant.
- [ ] Observer un premove.
- [ ] Tester refresh/rejoin en milieu de partie.
- [ ] Observer en live une partie longue pour confirmer ou infirmer la virtualisation du début de liste.
- [ ] Observer des SAN live de roque, promotion, échec et mat dans la move list.
- [ ] Étudier l’export ou la reconstruction PGN complète si cette étape devient nécessaire.
- [ ] Observer la fin de partie.

L'etape 2B n'est plus bloquee pour la move list principale prouvee dans `move-list-real.html`. Les selecteurs centralises de move list peuvent etre utilises uniquement sur ce chemin observe, avec les garde-fous suivants : lecture conservative de la seule main line, `history-partial` des que le debut ou une portion de sequence manque, et adoption atomique uniquement apres replay legal complet puis match exact avec le `BoardSnapshot`.
