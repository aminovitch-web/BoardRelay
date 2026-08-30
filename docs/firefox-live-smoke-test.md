# BoardRelay v0.1.1 — Firefox live smoke test

Cette extension est un outil de diagnostic local. Elle n’ajoute ni interface, ni moteur d’analyse, ni dépendance réseau.

## 1. Construire l’extension

Dans PowerShell :

```powershell
Set-Location -LiteralPath 'C:\Users\novan\Desktop\project\BoardRelay'
npm install
npm test
npm run typecheck
npm run build
```

Le build doit terminer par :

```text
Firefox extension ready in dist/
```

Le fichier à charger dans Firefox est exactement :

```text
C:\Users\novan\Desktop\project\BoardRelay\dist\manifest.json
```

## 2. Charger temporairement dans Firefox

1. Ouvrir `about:debugging` dans Firefox.
2. Cliquer sur **Ce Firefox** (`This Firefox`).
3. Cliquer sur **Charger un module complémentaire temporaire…** (`Load Temporary Add-on…`).
4. Sélectionner `C:\Users\novan\Desktop\project\BoardRelay\dist\manifest.json`.
5. Vérifier que **BoardRelay 0.1.1** apparaît dans la liste.

L’extension temporaire est retirée au prochain redémarrage de Firefox.

## 3. Ouvrir la bonne console

1. Ouvrir ou rejoindre une vraie partie Chess.com Online sous `https://www.chess.com/`.
2. Ouvrir les outils de développement de cet onglet avec `F12` ou `Ctrl+Shift+I`.
3. Choisir **Console** et activer le niveau **Debug** ou **Tous / All**.
4. Filtrer sur `BoardRelay` — ne pas filtrer sur la chaîne exacte `[BoardRelay]`, car les diagnostics runtime normaux contiennent maintenant un temps, par exemple `[BoardRelay +18432ms]`. Seul un échec très précoce du loader conserve le préfixe brut `[BoardRelay] Startup failed:`.

Les diagnostics du content script apparaissent dans la console de l’onglet Chess.com. Les lignes `Board mutation observed`, `Board snapshot flush`, `Board snapshot read`, `Board snapshot retry`, `Game context`, `Authenticated identity`, `Player context`, `Clock context` et `Game state summary` sont au niveau **Debug**. Les contradictions de PlayerContext sont des warnings.

## 4. Vérifier le démarrage et le contexte

Le démarrage stable doit contenir les signatures suivantes. `N` est un entier monotone en millisecondes depuis l’initialisation du logger :

```text
[BoardRelay +Nms] Adapter started
[BoardRelay +Nms] Board detected
[BoardRelay +Nms] Board snapshot read: attempt=1, batch=initial, result=stable
[BoardRelay +Nms] Board snapshot synchronized
[BoardRelay +Nms] Game context
url: /game/live/173449543784
gameId: 173449543784
boardInstance: 1
observerInstance: 1
observerAgeMs: 0
[BoardRelay +Nms] Snapshot synchronized
total: 32
white: 16
black: 16
...
[BoardRelay +Nms] Turn: white
[BoardRelay +Nms] Clock white: 10:00
[BoardRelay +Nms] Clock black: 10:00
```

Le préfixe console `+Nms` ne décroît jamais. `observerAgeMs` mesure séparément l’âge de l’observer attaché au board courant. Une URL qui ne porte pas d’identifiant reconnu affiche `gameId: unavailable` ; aucun identifiant n’est deviné.

Pour un même node `wc-chess-board#board-single`, `boardInstance` et `observerInstance` doivent rester identiques. Le remplacement du node crée de nouvelles instances. Un changement de `gameId` sans changement d’instance révèle que Chess.com a réutilisé le même node pendant sa navigation SPA.

## 5. Effectuer le smoke PlayerContext final

### Statut de ces diagnostics

Les blocs post-correctif de cette section sont les **signatures exactes attendues par le code et les tests actuels**. Ils n’ont pas encore été capturés dans Firefox avec le build corrigé et ne doivent pas être présentés comme des logs live déjà observés.

Le dernier smoke réel, effectué avant la correction, a confirmé l’identité sidebar `Dalkoniow`, son matching exclusif avec le joueur bottom, `varaa2` top, puis `.clock-bottom.clock-black`. Après `e2 -> e4`, il a aussi donné `Turn: black`, `Clock white: 9:58` et `Clock black: 8:59`. L’ancien runtime a toutefois invalidé le contexte à cause du suffixe visuel `cc-user-username-white`. Ce faux conflit est précisément le bug supprimé ; le prochain smoke doit confirmer les blocs ci-dessous sans warning PlayerContext.

### Cas nominal

Après les blocs `Game context` et `Snapshot synchronized` de chaque snapshot stable accepté, rechercher cet ordre. Les valeurs ci-dessous sont un exemple cohérent, pas la transcription d’une partie déjà smokée :

```text
[BoardRelay +Nms] Authenticated identity
username: Dalkoniow
source: sidebar-member-link
[BoardRelay +Nms] Player context
localUsername: Dalkoniow
localPosition: bottom
localColor: white
opponentUsername: varaa2
opponentPosition: top
opponentColor: black
[BoardRelay +Nms] Turn: white
[BoardRelay +Nms] Clock white: 9:58
[BoardRelay +Nms] Clock black: 10:00
[BoardRelay +Nms] Clock context
localTime: 9:58
opponentTime: 10:00
[BoardRelay +Nms] Captured-pieces cross-check: match
[BoardRelay +Nms] Game state summary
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

`Captured-pieces cross-check: match` peut légitimement être remplacé par la forme `Captured-pieces cross-check unavailable: captured-pieces-not-found`. Cela ne bloque pas PlayerContext.

### Prochain smoke post-correctif — Dalkoniow joue Noir

Pour reproduire la partie qui a révélé le bug, les diagnostics attendus après `e2 -> e4` sont exactement les suivants, à la valeur monotone `+Nms` près :

```text
[BoardRelay +Nms] Authenticated identity
username: Dalkoniow
source: sidebar-member-link
[BoardRelay +Nms] Player context
localUsername: Dalkoniow
localPosition: bottom
localColor: black
opponentUsername: varaa2
opponentPosition: top
opponentColor: white
[BoardRelay +Nms] Turn: black
[BoardRelay +Nms] Clock white: 9:58
[BoardRelay +Nms] Clock black: 8:59
[BoardRelay +Nms] Clock context
localTime: 8:59
opponentTime: 9:58
[BoardRelay +Nms] Captured-pieces cross-check: match
[BoardRelay +Nms] Game state summary
localUsername: Dalkoniow
localColor: black
localTime: 8:59
localPieces: 16
localMissing: 0
opponentUsername: varaa2
opponentColor: white
opponentTime: 9:58
opponentPieces: 16
opponentMissing: 0
```

Il ne doit apparaître ni `Player context mismatch`, ni `signal-conflict`, ni `usernameColor`. Comme dans le cas nominal, le cross-check des captures peut être indisponible sans invalider PlayerContext.

### Blanc, Noir, Flip Board et White Always on Bottom

1. Jouer une partie où le compte connecté reçoit les Blancs. Vérifier que `localUsername` correspond au compte authentifié, que `localColor: white`, puis que `localTime`, `localPieces` et `localMissing` suivent les valeurs blanches.
2. Sans réutiliser les conclusions de la première partie, ouvrir une nouvelle partie où le même compte reçoit les Noirs. Vérifier `localUsername` inchangé, `localColor: black` et les champs locaux associés aux valeurs noires. La position peut être top ou bottom ; le bloc Dalkoniow Noir ci-dessus montre le cas réellement observé en position bottom.

3. Utiliser la commande **Flip Board** de Chess.com pendant une partie, puis jouer ou attendre le coup suivant afin d’obtenir un nouveau snapshot stable. `localPosition` peut passer de top à bottom ou inversement ; `localUsername` et `localColor` doivent rester ceux du même compte et les chronos/pièces doivent continuer à suivre cette couleur.
4. Tester séparément les états activé et désactivé de **White Always on Bottom**, en lançant une nouvelle partie après chaque changement. L’identité locale doit toujours venir du username authentifié, jamais de la position. Un joueur local affiché en haut reste local si son username est celui du compte connecté.

Il n’existe aucun fallback `bottom=local`. La position seule ne doit jamais rendre le contexte disponible.

Si la couleur locale est confirmée mais que l’emplacement adverse n’expose aucun signal de couleur, `opponentColor` peut être déduit comme la couleur opposée uniquement en l’absence de signal adverse ambigu ou contradictoire. Il s’agit d’une déduction white/black après identification du joueur local, jamais d’un fallback top/bottom. Tout mismatch adverse bloque cette déduction et les projections relatives.

### Formes indisponibles exactes

Si aucun lien sidebar ne correspond au sélecteur :

```text
[BoardRelay +Nms] Authenticated identity unavailable: authenticated-member-link-not-found
[BoardRelay +Nms] Player context unavailable: authenticated-member-link-not-found
[BoardRelay +Nms] Turn: white
[BoardRelay +Nms] Clock white: 9:58
[BoardRelay +Nms] Clock black: 10:00
[BoardRelay +Nms] Clock context unavailable: authenticated-member-link-not-found
[BoardRelay +Nms] Captured-pieces cross-check unavailable: captured-pieces-not-found
[BoardRelay +Nms] Game state summary unavailable: authenticated-member-link-not-found
```

Les autres raisons d’identité possibles sont `authenticated-member-link-invalid` et `authenticated-member-links-conflict`. Si l’identité est valide mais ne correspond à aucun joueur, la raison est `authenticated-player-not-found` ; si elle correspond aux deux blocs, elle est `authenticated-player-ambiguous`.

Les suffixes `cc-user-username-white|black` n’ont aucun effet, même s’ils diffèrent de la clock-color. En revanche, une horloge de position portant simultanément `clock-white` et `clock-black` reste un signal ambigu. Le bloc exact attendu est :

```text
[BoardRelay +Nms] Authenticated identity
username: Dalkoniow
source: sidebar-member-link
[BoardRelay +Nms] Player context mismatch
kind: ambiguous-clock-color
position: bottom
[BoardRelay +Nms] Player context
localUsername: Dalkoniow
localPosition: bottom
localColor: unavailable
opponentUsername: varaa2
opponentPosition: top
opponentColor: white
[BoardRelay +Nms] Turn: unavailable
[BoardRelay +Nms] Clock white: 9:58
[BoardRelay +Nms] Clock black: unavailable
[BoardRelay +Nms] Clock context unavailable: player-context-mismatch
[BoardRelay +Nms] Captured-pieces cross-check unavailable: captured-pieces-not-found
[BoardRelay +Nms] Game state summary unavailable: player-context-mismatch
```

Si l’horloge locale n’expose aucune classe couleur, aucun mismatch n’est inventé : `localColor: unavailable`, puis `Clock context unavailable: local-player-color-unavailable` et `Game state summary unavailable: local-player-color-unavailable`. Une classe username visuelle ne doit jamais compléter cette valeur.

Les tests automatisés couvrent aussi les candidats sidebar identiques ou contradictoires, l’URL relative/absolue, la casse, l’absence de match, le double match, Flip Board et White Always on Bottom. Ces tests ne remplacent pas le smoke live nominal Blanc/Noir.

### Contrôles négatifs facultatifs dans une page de test

Ces deux manipulations modifient seulement le DOM de l’onglet courant et sont récupérables par rechargement. Elles ne sont pas nécessaires au smoke nominal puisque les cas sont déjà unit-testés.

Pour simuler une sidebar absente dans la console de la page :

```javascript
document
  .querySelectorAll('a.sidebar-link.cc-button-component[href*="/member/"]')
  .forEach((link) => link.remove());
```

Pour simuler ensuite un candidat contradictoire sur une page rechargée :

```javascript
const conflict = document.createElement("a");
conflict.className = "sidebar-link cc-button-component";
conflict.href = "/member/boardrelay-conflict";
conflict.textContent = "boardrelay-conflict";
document.body.append(conflict);
```

Après chaque injection, attendre ou jouer un coup pour provoquer un nouveau snapshot stable, vérifier la raison exacte attendue, puis recharger la page avant de poursuivre. Ne jamais utiliser ces manipulations pendant une partie que l’on souhaite conserver intacte.

## 6. Vérifier les coups et captures

Jouer un coup calme, attendre un coup adverse et, si possible, effectuer ou subir une capture normale.

Exemple de coup calme :

```text
[BoardRelay +Nms] Board mutation observed: batch=1
[BoardRelay +Nms] Board snapshot flush: trigger=debounce
[BoardRelay +Nms] Board snapshot read: attempt=2, batch=1, result=stable
[BoardRelay +Nms] Board diff
Previous: white=16 black=16 total=32
Current: white=16 black=16 total=32
Removed: none
Moved: white pawn d2 -> d4
Added: none
Classification: move
[BoardRelay +Nms] Move detected: d2 -> d4; pieces: white=16 black=16 total=32
```

Exemple de capture confirmée :

```text
[BoardRelay +Nms] Board diff
Previous: white=15 black=15 total=30
Current: white=14 black=15 total=29
Removed: white knight d5
Moved: black pawn e6 -> d5
Added: none
Classification: capture
[BoardRelay +Nms] Capture detected: e6xd5; captured: white knight; pieces: white=14 black=15 total=29
```

Une transition ambiguë, notamment plusieurs coups regroupés entre deux snapshots visibles, ne produit pas de faux coup :

```text
[BoardRelay +Nms] Ambiguous DOM transition, full resync performed
[BoardRelay +Nms] Full resync: 30 pieces
[BoardRelay +Nms] Game context
...
[BoardRelay +Nms] Snapshot synchronized
total: 30
...
```

La position à 30 pièces devient immédiatement la nouvelle baseline. BoardRelay ne reconstruit pas les positions intermédiaires que le DOM ne lui a pas exposées.

## 7. Lire les diagnostics de vivacité

Le debounce calme reste de 50 ms. Une rafale continue de mutations ne peut plus repousser indéfiniment la lecture : dans un onglet actif dont le thread principal peut exécuter les timers, le maxWait force un flush au plus tard après 250 ms.

```text
[BoardRelay +Nms] Board mutation observed: batch=12
[BoardRelay +Nms] Board snapshot flush: trigger=max-wait
[BoardRelay +Nms] Board snapshot read: attempt=7, batch=12, result=stable
```

Un snapshot temporairement illisible conserve la baseline précédente et déclenche au maximum trois retries espacées de 50 ms :

```text
[BoardRelay +Nms] Board snapshot read: attempt=2, batch=1, result=not-ready:dragging
[BoardRelay +Nms] Board snapshot not ready: dragging
[BoardRelay +Nms] Board snapshot retry scheduled: attempt=1/3, delayMs=50, reason=dragging
[BoardRelay +Nms] Board snapshot retry: attempt=1/3
[BoardRelay +Nms] Board snapshot read: attempt=3, batch=retry-1, result=stable
```

Si l’état reste transitoire :

```text
[BoardRelay +Nms] Board snapshot retry exhausted: attempts=3, lastReason=dragging
```

Il n’existe ensuite aucune boucle autonome. Une nouvelle mutation ouvre une nouvelle fenêtre debounce/maxWait. La disparition du board annule aussi le timer ou la retry en attente lors de l’arrêt de l’adapter.

Les timers navigateur peuvent néanmoins être exécutés tard si l’onglet est en arrière-plan, si Firefox le suspend ou si le thread principal est occupé. Les préfixes monotones et `observerAgeMs` servent précisément à rendre ce délai visible.

## 8. Distinguer les hypothèses lors du prochain smoke test

Le smoke déjà observé — une lecture initiale stable à 32 pièces et 10:00/10:00, puis seulement `batch=1`, `attempt=2`, 30 pièces et 6:13/9:23 — ne démontre pas à lui seul des coups live perdus. Il est compatible avec une mise à jour groupée du même node, une hydratation tardive ou un réveil tardif du thread/timer. Aucun diagnostic ne l’étiquette automatiquement comme « placeholder » ou « late hydration ».

Pour le prochain essai, conserver ensemble :

- le préfixe `+Nms` des deux snapshots ;
- le bloc `Game context` complet avant chacun ;
- toutes les lignes `Board mutation observed`, `flush` et `read` entre les deux ;
- l’état actif ou arrière-plan de l’onglet.

Interprétation :

- même `gameId`, même `boardInstance`, même `observerInstance`, âge court et un seul batch : compatible avec une mise à jour DOM groupée ; ce n’est pas une preuve d’hydratation ;
- nombreux batches rapprochés : le maxWait doit désormais produire des lectures intermédiaires ;
- grand saut de `+Nms` sans exécution intermédiaire : compatible avec un onglet ou un thread principal retardé ;
- nouvelle instance : le lifecycle a vu un remplacement de board, qui doit aussi produire un arrêt puis un nouveau démarrage ;
- nouveau `gameId` avec les mêmes instances : le même node a été réutilisé pour une nouvelle partie SPA ;
- `32 → 30` en une seule lecture stable : resync correct vers 30, mais aucune conclusion possible sur les transitions que Chess.com n’a pas rendues observables.

Une qualification certaine de placeholder/hydratation demanderait une preuve DOM supplémentaire enregistrée au même instant ; cette version se limite volontairement aux faits observables ci-dessus.

## 9. Cross-check secondaire des captures

Le snapshot détaillé du board reste la source primaire. Le sélecteur confirmé reste `wc-captured-pieces` : aucun élément alternatif n’a été démontré lors du smoke test.

```text
[BoardRelay +Nms] Captured-pieces cross-check: match
```

ou :

```text
[BoardRelay +Nms] Captured-pieces cross-check unavailable: captured-pieces-not-found
```

`captured-pieces-not-found` signifie seulement qu’aucun composant correspondant n’était accessible au moment du snapshot ; cela ne prouve pas que le sélecteur est obsolète. En cas de désaccord, `State mismatch` reste un warning secondaire et ne remplace jamais la baseline du board.

## 10. Vérifier le lifecycle SPA

Sans recharger manuellement l’onglet :

1. Quitter la partie jusqu’à disparition du board et vérifier :

   ```text
   [BoardRelay +Nms] Adapter stopped: board removed
   ```

2. Rejoindre une autre partie et vérifier un nouveau `Board detected`, puis un bloc `Game context` avec les instances attendues.
3. Jouer un coup et vérifier qu’un seul `Move detected` est produit.

Si Chess.com remplace directement le node board, l’arrêt peut être :

```text
[BoardRelay +Nms] Adapter stopped: board replaced
```

## 11. Recharger après une modification

1. Exécuter `npm run build`.
2. Dans `about:debugging` > **Ce Firefox**, cliquer sur **Recharger** pour BoardRelay.
3. Recharger aussi l’onglet Chess.com pour réinjecter le content script compilé.

## 12. Vérifier ChessGameState (étape 2A)

Ce smoke reste humain : les tests automatisés valident déjà les règles, mais aucun log ci-dessous ne constitue une exécution Firefox prétendument réalisée par l’implémentation.

1. Exécuter `npm run build`.
2. Dans `about:debugging#/runtime/this-firefox`, cliquer sur **Recharger** pour BoardRelay.
3. Recharger l’onglet Chess.com, ouvrir une nouvelle partie Online depuis sa position initiale et afficher le niveau **Debug** de la console.
4. Au premier snapshot standard, attendre :

   ```text
   [BoardRelay +Nms] Chess state initialized
   status: tracking
   fen: <FEN initial produit par chess.js>
   turn: white
   historyLength: 0

   [BoardRelay +Nms] Chess state
   status: tracking
   fen: <même FEN>
   turn: white
   historyLength: 0
   ...
   ```

5. Jouer un coup légal et vérifier :

   ```text
   [BoardRelay +Nms] Chess transition candidates
   count: 1

   [BoardRelay +Nms] Chess move committed
   san: <SAN chess.js>
   uci: <from><to><promotion éventuelle>
   fen: <FEN réellement retourné par chess.js 1.4.0>
   turn: <white|black>
   ```

   Le FEN post-coup n’est pas figé dans ce guide : chess.js reste la référence, notamment pour sa convention du champ en passant.

6. Un snapshot répété doit produire `Chess state unchanged` sans augmenter `historyLength`. Un écart temporaire du trait DOM peut produire :

   ```text
   [BoardRelay +Nms] Chess turn mismatch
   chessTurn: <white|black>
   domTurn: <white|black>
   action: warning-only
   ```

   Le coup légal suivant doit encore pouvoir être committé.

7. Une page rejointe en milieu de partie doit maintenant montrer la séquence 2B suivante :

   ```text
   [BoardRelay +Nms] Chess reconstruction required
   reason: non-initial-board-without-history
   authoritativeFen: unavailable
   [BoardRelay +Nms] Move history snapshot
   status: history-ready
   plies: N
   completeFromStart: true
   source: chesscom-dom-move-list
   ...
   [BoardRelay +Nms] Chess reconstruction attempt
   gameId: <id courant>
   ...
   [BoardRelay +Nms] Chess reconstruction candidate ready
   ...
   [BoardRelay +Nms] Chess reconstruction succeeded
   gameId: <id courant>
   historyLength: N
   fen: <FEN authoritative chess.js>
   turn: <white|black>
   ```

8. Jouer ensuite exactement un nouveau coup live et vérifier la reprise immédiate du tracking 2A :

   ```text
   [BoardRelay +Nms] Chess observe completed
   snapshotSequence: <N>
   statusAfter: tracking
   historyLength: <N+1>
   resultKind: move-committed

   [BoardRelay +Nms] Chess move committed
   san: <SAN chess.js>
   uci: <UCI chess.js>
   fen: <nouveau FEN authoritative>
   turn: <white|black>
   ```

9. Une move list incomplète ou hydrating doit au contraire rester conservatrice :

   ```text
   [BoardRelay +Nms] Move history snapshot
   status: history-hydrating
   ...
   [BoardRelay +Nms] Chess reconstruction deferred
   reason: history-hydrating
   ```

   Une transition impossible après un historique fiable doit afficher `Chess state desynchronized` avec `lastTrustedFen`, sans adopter le board fautif.

Les roques, l’en passant et les promotions sont couverts par les tests automatisés. Ce premier smoke humain ne doit pas forcer ces situations et ne les requalifie pas en preuves DOM live.

## Dépannage rapide

- Aucun log : vérifier l’URL `https://www.chess.com/`, le niveau **Debug** et la console de l’onglet Chess.com.
- `[BoardRelay] Startup failed:` : reconstruire et vérifier que le manifest chargé est celui de `dist`.
- `Adapter started` sans `Board detected` : vérifier en lecture seule `document.querySelector("wc-chess-board#board-single")`.
- `Authenticated identity unavailable: authenticated-member-link-not-found` : vérifier en lecture seule `document.querySelectorAll('a.sidebar-link.cc-button-component[href*="/member/"]')` ; ne jamais remplacer l’absence du signal par `bottom=local`.
- `Player context unavailable: authenticated-player-not-found` : comparer le username du lien sidebar aux deux `[data-test-element="user-tagline-username"]`, sans tenir compte de la casse seulement.
- `Player context mismatch` : conserver le bloc complet et l’outerHTML des horloges top/bottom concernées ; les chronos white/black restent exploitables, les projections relatives restent volontairement indisponibles.
- `Chess reconstruction required` : le board visible est connu, mais BoardRelay n’a pas d’historique réglementaire fiable ; aucun FEN complet n’est inventé.
- `Chess state desynchronized` : conserver le snapshot et `lastTrustedFen`; le tracker a refusé une transition qui n’était pas reliée par un unique coup légal.
- Fenêtre privée : autoriser explicitement BoardRelay dans `about:addons`, les extensions y étant désactivées par défaut.

## Références officielles

- [Firefox Extension Workshop — Temporary installation](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)
- [MDN — Content scripts](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Content_scripts)
- [MDN — Performance.now()](https://developer.mozilla.org/en-US/docs/Web/API/Performance/now)
- [MDN — MutationObserver.observe()](https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver/observe)
- [MDN — setTimeout()](https://developer.mozilla.org/en-US/docs/Web/API/Window/setTimeout)
