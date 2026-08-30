# État d’observation et état de règles

BoardRelay maintient deux baselines volontairement distinctes.

`BoardSnapshot` décrit uniquement les pièces visibles dans le DOM Chess.com à un instant stable : couleur, type et case. Il ne contient ni droit de roque, ni case en passant, ni compteur de demi-coups, ni numéro de coup, ni historique de répétition.

`ChessGameState` décrit un état réglementaire complet seulement après un point de départ fiable. Il initialise `new Chess()` uniquement lorsque le premier snapshot correspond exactement à la position standard, puis accepte chaque position suivante seulement si elle est identique à l’état courant ou produite par exactement un coup légal.

## Algorithme à un demi-coup

Pour chaque snapshot stable :

1. projeter l’instance chess.js autoritative en pièces canoniques ;
2. si les positions sont identiques, conserver l’historique sans nouveau coup ;
3. sinon, énumérer tous les coups légaux depuis l’état fiable ;
4. simuler séparément chaque coup sans modifier l’instance autoritative ;
5. comparer exactement couleur, type et case de toutes les pièces ;
6. committer uniquement si un candidat unique correspond ;
7. avec zéro ou plusieurs candidats, ne rien deviner et passer en désynchronisation.

Il n’existe aucune recherche multi-ply dans l’étape 2A. `MoveObserver` continue ses diagnostics DOM (`Move detected`, `Capture detected`, `Full resync`), mais ces classifications ne valident jamais un coup réglementaire à elles seules.

## Machine d’état

| Statut | Signification | FEN exposé |
|---|---|---|
| `idle` | Aucun point de départ fiable. | Indisponible. |
| `tracking` | Position initiale exacte et tous les coups suivants validés. | Autoritatif, produit par chess.js. |
| `reconstruction-required` | Position visible non initiale sans historique fiable, y compris une discontinuité d’initialisation signalée par un full resync. | Indisponible. |
| `desynced` | Un historique fiable existait, mais le snapshot ne correspond à aucune transition légale unique. | Indisponible ; seul `lastTrustedFen` est conservé pour diagnostic. |

En `desynced`, l’instance et l’historique fiables ne sont jamais remplacés par le snapshot fautif. Si le board revient exactement à la dernière position fiable, le tracker reprend `tracking` sans ajouter de coup. En `reconstruction-required`, il attend un reset ou une reconstruction 2B depuis un historique DOM complet et vérifié.

## FEN, historique et coups spéciaux

Le FEN complet vient exclusivement de chess.js en `tracking`. Les droits de roque, la case en passant, les compteurs, le numéro de coup et les règles de nulle ne sont jamais reconstruits depuis les seules pièces visibles.

Le matching par position finale reconnaît naturellement :

- les roques roi et dame comme un seul coup ;
- l’en passant, y compris la victime située hors de la case d’arrivée ;
- les promotions et sous-promotions, avec ou sans capture ;
- l’échec, le mat, le pat et les nulles exposées par chess.js.

Chaque coup committé conserve un DTO data-only : couleur, pièce, cases, capture éventuelle, promotion éventuelle, SAN chess.js, UCI, FEN avant/après et descripteurs de coup spécial. Aucun objet DOM n’entre dans cet historique.

## Lifecycle Chess.com

Le lifecycle consomme exclusivement le callback stable `onSnapshot`. `onResync` arme un marqueur par identité d’objet ; le snapshot correspondant reçoit une fois le contexte `full-resync`, sans double traitement.

Le tracker est reset après suppression définitive du board, remplacement du board, réinsertion après déconnexion ou passage d’un gameId concret A à un gameId concret B. Sur le même board, `A → unavailable → A` conserve la session. Lors de `unavailable → A`, l’historique n’est conservé que si le snapshot concret reste compatible avec l’état `tracking`; une incompatibilité, ou un état déjà `reconstruction-required`/`desynced`, provoque une reclassification sûre du snapshot sans double consommation et sans FEN inventé.

Le tour DOM lu dans les horloges reste un cross-check. Un désaccord avec le tour chess.js produit `Chess turn mismatch`, sans réécriture de l’état réglementaire et sans désynchronisation automatique.

## Packaging Firefox

`chess.js@1.4.0` est une dépendance npm runtime locale et épinglée. Le code TypeScript importe une façade relative. Le build supprime d’abord uniquement l’ancien `dist/`, puis remplace cette façade compilée par l’artefact ESM mono-fichier officiel installé dans `node_modules`; sa version, sa licence, son chemin, l’absence de dépendances/imports internes et plusieurs vecteurs réglementaires sont vérifiés avant l’audit du graphe Firefox.

Il n’existe ni CDN, ni fetch, ni permission réseau ajoutée. Le validateur post-build importe réellement chess.js depuis `dist/`, exécute une transition, refuse tout bare module specifier, vérifie la fermeture exacte du graphe exposé et rejette les API réseau interdites.

## Reconstruction 2B

La lecture d’une position arbitraire ne suffit toujours pas à retrouver un état réglementaire complet. Le runtime ajoute donc une seconde chaîne déterministe pour reload / join midgame :

1. `MoveHistoryReader` lit uniquement la move list DOM prouvée ;
2. `MoveHistoryObserver` stabilise les mutations et republie l’historique logique ;
3. le lifecycle conserve séparément le dernier `BoardSnapshot` stable et le dernier `MoveHistorySnapshot` ;
4. `ChessHistoryReconstructor` rejoue l’historique dans une instance `Chess` candidate ;
5. la projection finale doit correspondre exactement au board stable courant ;
6. `ChessGameState.adoptReconstruction()` n’adopte la candidate que si le tracker attend toujours une reconstruction et si le board observé courant reste le même.

Après adoption, le tracking live 2A reprend immédiatement au coup suivant. Cette chaîne n’est pas utilisée pour masquer un état `desynced`.

## Noyau candidat 2B activé

`moveHistoryTypes.ts` définit six états explicites : `history-ready`, `history-empty`, `history-partial`, `history-hydrating`, `history-malformed` et `history-unavailable`. Chaque snapshot porte un `gameId`, un `sessionEpoch` opaque, sa révision, la révision du board échantillonnée avec lui (`observedBoardRevision`) et des plies ordonnés.

`ChessHistoryReconstructor` est pur par rapport au tracker autoritatif :

1. refuser ou différer tout historique non ready ;
2. exiger le même `sessionEpoch` et le même `gameId` ;
3. exiger que `observedBoardRevision` corresponde à la révision du board demandé ;
4. exiger les plies continus depuis `1.white`, avec numéros et couleurs cohérents ;
5. créer une nouvelle instance `Chess` candidate ;
6. pour chaque notation, accepter exactement un SAN identique parmi `moves({ verbose: true })` ;
7. appliquer ce coup par `from`, `to` et promotion éventuelle, sans parser SAN permissif ;
8. comparer exactement la projection finale avec le `BoardSnapshot` fourni ;
9. retourner le candidat et ses révisions, sans l’adopter.

Aucune normalisation spécifique à Chess.com n’est encore permise : espaces insécables, `0-0`, annotations ou glyphes attendent une observation DOM réelle. Les sorties stables sont `candidate-ready`, `deferred` et `rejected`; les refus couvrent notamment contexte stale, révision de board incompatible, séquence invalide, notation malformée, illégale ou non canonique, et mismatch history/board. Un raccourci SAN ambigu ne correspond à aucun SAN canonique chess.js et est donc refusé comme `illegal-history-move`; aucun reason code ambigu inatteignable n’est publié.

Le candidat conserve l’instance `Chess` rejouée plutôt qu’un FEN seul. C’est indispensable pour préserver l’historique de répétition et les états de nulle. L’adoption reste atomique et conservatrice : elle revérifie le contexte et le board observé courant avant de remplacer l’état authoritative.
