# Reconnaissance DOM - historique des coups Chess.com Online

## Etat actuel

Le blocage structurel initial est leve pour la move list principale Chess.com Online.

La preuve DOM de reference est maintenant le fichier [move-list-real.html](/abs/path/C:/Users/novan/Desktop/project/BoardRelay/research/online/move-list-real.html), collecte sur une vraie partie Online. Elle confirme le conteneur `wc-mode-swap-move-list`, la liste `wc-simple-move-list`, les rows `.main-line-row.move-list-row[data-whole-move-number]`, les plies `.node.white-move.main-line-ply[data-node]` et `.node.black-move.main-line-ply[data-node]`, le contenu SAN `.node-highlight-content` et les figurines `[data-figurine]`.

Le runtime 2B est donc autorise sur ce chemin prouve, avec une lecture conservatrice de la seule main line et une reconstruction adoptee uniquement apres replay legal complet et match exact avec le `BoardSnapshot`.

## Ce qui est maintenant prouve

- `wc-mode-swap-move-list[board-id="board-single"]`
- `wc-simple-move-list.move-list.chessboard-pkg-move-list-component[board-id="board-single"]`
- `.main-line-row.move-list-row[data-whole-move-number]`
- `.node.white-move.main-line-ply[data-node]`
- `.node.black-move.main-line-ply[data-node]`
- `.node-highlight-content`
- `[data-figurine]`
- Un `data-node` de main line au format `0-X`, continu et 0-based dans la fixture reelle
- Les timestamps `data-move-list-el="timestamp"`, `data-ply` et `data-time`, observes mais hors chemin critique

## Contrat de lecture retenu

Le reader runtime ne tente aucune heuristique hors de cette structure prouvee.

Il exige :

1. `data-whole-move-number="1"` sur la premiere row, puis une continuite stricte.
2. Un `data-node` supporte uniquement au format `0-X`, avec continuite stricte des plies.
3. Une alternance white puis black coherente, la row finale pouvant ne contenir que le coup blanc.
4. Une reconstruction SAN exacte depuis `.node-highlight-content`, en remplacant chaque descendant `[data-figurine]` par sa valeur.
5. Un refus immediat de toute structure inconnue, incomplete ou contradictoire.

Le reader n'invente jamais le debut d'une partie, n'interprete pas les timestamps et ne juge jamais la legalite des coups.

## Ce qui reste a confirmer

- La presence ou l'absence de virtualisation sur parties longues
- Les variantes de rendu live pour roque, promotion, echec, mat et annotations additionnelles
- Le comportement live exact pendant hydratation/reload/rejoin sur davantage de cas reels
- La stabilite de ces classes et custom elements sur toutes les versions Chess.com

Le runtime reste volontairement conservateur sur ces points :

- historique tronque => `history-partial`
- structure inconnue => `history-malformed`
- board/history incompatibles => reconstruction differee ou rejetee
- aucun match exact apres replay => aucune adoption

## Protocole de preuve complementaire

Les prochaines captures utiles restent :

- une move list longue tout en haut et tout en bas pour verifier la virtualisation ;
- des exemples live de SAN pour roque, promotion, echec et mat ;
- un cas reel de reload/rejoin midgame avec la move list deja hydratee ;
- un exemple ou la row finale ne contient que le coup blanc dans une vraie partie.

Ces preuves completeront le contrat, mais ne bloquent plus l'activation prudente de l'etape 2B sur le chemin actuellement prouve.
