## Remonter le temps sans restaurer

Souvenez-vous des douze Karamel du chapitre 19. Pour une seule ligne de SQL malheureuse, nous avions remis en place **toute** la base, puis rejoué les journaux jusqu'à 8 h 55. Sur le Refuge, cela prend une minute. Sur une base de deux téraoctets, comptez une bonne partie de la journée.

Avouez que c'est frustrant : on déménage la maison entière pour redresser un cadre. Oracle propose autre chose, une famille d'outils appelée **Flashback**. L'idée tient en une phrase : au lieu de repartir d'une vieille copie et d'**avancer**, on part du présent et on **recule**.

```text
  RESTORE + RECOVER    sauvegarde ------------------> instant voulu
                                  (on avance)

  FLASHBACK                       instant voulu <---- maintenant
                                             (on recule)
```

Le temps nécessaire ne dépend plus de la taille de la base, mais de la quantité de changements à défaire.

### Les petites machines

Voici où en est le Refuge ce mardi matin. Notez les chiffres, nous allons les retrouver souvent :

{{step:ch24-avant}}

Bernard trouve que les tout petits dons encombrent les listes. Il « fait le tri » :

{{step:ch24-petits-dons}}

Voilà les pièces de la kermesse envolées. Vous êtes prévenu dix minutes plus tard. Faut-il sortir RMAN ? Regardez plutôt ceci :

{{step:ch24-as-of}}

La première requête montre la table d'aujourd'hui. La seconde montre la table **telle qu'elle était il y a un quart d'heure**. Rien n'a été restauré : nous avons seulement ajouté `AS OF TIMESTAMP`, « tel qu'au moment de ».

::: question
Mais d'où sort-il ces lignes, puisqu'elles sont supprimées et validées ?
:::

Du tablespace `UNDO`. Avant de modifier une ligne, Oracle en note toujours l'ancienne valeur, pour pouvoir répondre à un `ROLLBACK`. Après le `COMMIT`, ces notes ne sont pas effacées tout de suite : elles attendent que quelqu'un ait besoin de la place. Tant qu'elles sont là, on peut relire le passé.

Il existe même une commande pour remettre la table entière à son état d'avant, `FLASHBACK TABLE`. Essayons :

{{step:ch24-row-movement}}

*Row movement is not enabled*. Pour reculer, Oracle supprime et réinsère des lignes, qui changent donc de place. Il exige que la table l'autorise, et par défaut elle ne l'autorise pas. Qu'à cela ne tienne : puisque nous savons **lire** le passé, il suffit de le **recopier**.

{{step:ch24-recopier}}

Les 3312 dons sont de retour. Pas une seconde d'arrêt, et les dons arrivés entre-temps, s'il y en avait eu, seraient toujours là.

::: question
Pourquoi ne pas avoir simplement autorisé le déplacement des lignes, puis relancé `FLASHBACK TABLE` ?
:::

Parce que cela ne marche pas. Voyez vous-même :

{{step:ch24-activer-movement}}

`ALTER TABLE` a modifié la définition de la table, et `FLASHBACK TABLE` ne sait pas franchir un tel changement. L'autorisation se donne donc **avant** l'accident. C'est chose faite pour la prochaine fois.

#### La corbeille

Et une table supprimée ? Bernard, décidément en forme :

{{step:ch24-drop}}

Comme sur votre bureau, `DROP TABLE` ne détruit pas : il range dans une **corbeille**, sous un nom barbare qui commence par `BIN$`. On l'en ressort ainsi :

{{step:ch24-before-drop}}

::: warning
Un `DROP TABLE … PURGE` ne passe pas par la corbeille, pas plus que `TRUNCATE`. Et la corbeille se vide toute seule quand le tablespace manque de place. Quant aux notes d'`UNDO`, elles se comptent en minutes ou en heures, pas en jours. Ces petites machines sont faites pour les erreurs que l'on remarque **vite**.
:::

### Le jour de la migration

Passons à plus gros. L'éditeur du logiciel du Refuge livre sa version 4, avec un script qui modifie plusieurs tables à la fois. Il assure l'avoir testé. Vous n'êtes pas obligé de le croire.

Au chapitre 19, nous avions posé un point de restauration, simple marque-page. Il donnait un nom à un instant, mais il fallait quand même tout restaurer pour y revenir. Cette fois, nous allons demander à Oracle de garder **de quoi reculer**. Ces informations iront dans la zone de récupération rapide. Voyons d'abord ce qu'elle contient :

{{step:ch24-zone}}

La vue **`V$RECOVERY_FILE_DEST`** donne le total : 4 Go autorisés, rien d'occupé, puisque nos sauvegardes partent dans `/sauvegardes`. Posons notre point :

{{step:ch24-point}}

Tout est dans les trois derniers mots, `GUARANTEE FLASHBACK DATABASE`. C'est un point de restauration **garanti** :

{{step:ch24-point-vue}}

Comparez les deux lignes. `AVANT_MENAGE`, celui du chapitre 19, n'occupe rien : un nom et un numéro. `AVANT_MIGRATION` a déjà réservé 200 Mo. Et la base affiche `RESTORE POINT ONLY` : elle enregistre de quoi reculer, mais seulement jusqu'à ses points garantis.

Sur le disque, cela donne un nouveau type de fichier, le **journal de flashback** :

{{step:ch24-fichier}}

{{step:ch24-usage}}

La seconde vue, **`V$RECOVERY_AREA_USAGE`**, dit **qui** occupe la place : ici les `FLASHBACK LOG`, pour 4,88 % de la zone.

::: info
Ne confondez pas les deux sortes de journaux. Un journal de **reprise** (*redo*) contient ce qu'il faut pour **refaire** les modifications : il fait avancer. Un journal de **flashback** contient d'anciennes images des blocs, de quoi les **défaire** : il fait reculer.
:::

Nous sommes parés. Voici le fameux script :

{{step:ch24-migration}}

Aucune erreur. La vie reprend, et un don arrive :

{{step:ch24-morel}}

Puis quelqu'un ouvre la liste des adoptions :

{{step:ch24-degats}}

Les centimes des dons ont été coupés, et la table des adoptions a disparu, avec `PURGE`, donc sans passer par la corbeille. Deux tables abîmées, une troisième créée, une colonne en plus : réparer cela morceau par morceau serait un cauchemar.

### Le grand saut en arrière

`FLASHBACK DATABASE` recule **toute** la base. Elle doit être montée, pas ouverte :

{{step:ch24-flashback}}

*Flashback complete*. Aucun `RESTORE`, aucune pièce de sauvegarde lue. Ouvrons :

{{step:ch24-ouvrir}}

Vous connaissez cette réponse : comme au chapitre 19, nous avons quitté le cours de l'histoire, et il faudra un `RESETLOGS`. Mais `RESETLOGS` est définitif, et nous voudrions d'abord vérifier. C'est là que Flashback devient très agréable :

{{step:ch24-lecture}}

`OPEN READ ONLY` : on entre dans le passé en visiteur, sans rien toucher. Les chiffres du matin sont là, centimes compris, et les six adoptions aussi. En revanche, pas de don numéro 9009.

::: question
Aïe, le Garage Morel ! Il est arrivé après la migration. Il est perdu ?
:::

Pas encore. Tant que nous n'avons pas fait `RESETLOGS`, le voyage est à **double sens**. Les journaux de reprise n'ont pas bougé : il suffit de les rejouer jusqu'au bout pour revenir au présent.

{{step:ch24-present}}

Nous voici de nouveau **après** la migration, avec ses dégâts, mais aussi avec le don : 150 euros, le 19 janvier. On le note sur un papier. Dans la vraie vie, on exporterait toutes les lignes arrivées depuis.

Maintenant, on repart, et cette fois pour de bon. On monte la base :

{{step:ch24-remonter}}

Et on recule. RMAN connaît la même commande que SQL\*Plus, avec exactement la même syntaxe :

{{step:ch24-definitif}}

On ressaisit le don, et on contrôle :

{{step:ch24-ressaisir}}

3312 dons plus un, 34 280,50 euros plus 150, six adoptions. La migration n'a jamais eu lieu.

```text
        avant_migration                             maintenant
  -------------o-------- migration ---- don 9009 -------o
               |                                        |
               |<--------- FLASHBACK DATABASE ----------|
               |
               |--- OPEN READ ONLY     on regarde, sans rien décider
               |
               |--- RECOVER DATABASE   on revient à « maintenant »
               |
               '--- OPEN RESETLOGS     on repart d'ici, c'est définitif
```

::: remember
Avant une migration : **`CREATE RESTORE POINT … GUARANTEE FLASHBACK DATABASE`**. Si tout va mal : base montée, `FLASHBACK DATABASE`, `OPEN READ ONLY` pour vérifier, et seulement ensuite `OPEN RESETLOGS`.
:::

### Ne l'oubliez pas en partant

Un point garanti tient parole **coûte que coûte**. Oracle ne supprimera aucun journal de flashback dont il a besoin, même si la zone de récupération déborde. Et quand elle est pleine, il n'y a plus de place pour y archiver les journaux : la base se fige. Beaucoup d'administrateurs ont vécu cette scène, trois semaines après une migration réussie, à cause d'un point que tout le monde avait oublié.

La migration est terminée, d'une façon ou d'une autre ? On le supprime :

{{step:ch24-supprimer}}

{{step:ch24-vide}}

La place est rendue immédiatement.

### Un rétroviseur permanent

Un point garanti sert quand on **sait** qu'on va prendre un risque. Et les accidents imprévus ? On peut demander à la base d'enregistrer en permanence de quoi reculer :

{{step:ch24-on}}

Il faut être en mode `ARCHIVELOG`, et avoir une zone de récupération rapide. Le paramètre `DB_FLASHBACK_RETENTION_TARGET` dit jusqu'où l'on aimerait pouvoir reculer, en minutes : 1440, soit une journée. Trois heures plus tard, voyons où nous en sommes :

{{step:ch24-journal}}

La vue **`V$FLASHBACK_DATABASE_LOG`** répond à **la** question à se poser avant tout voyage : *jusqu'où puis-je remonter ?* Ici, à l'activation, pas une minute avant.

Désormais, on peut viser n'importe quel instant depuis cette date, sans avoir posé de repère :

```text
FLASHBACK DATABASE TO TIMESTAMP SYSTIMESTAMP - INTERVAL '30' MINUTE;
FLASHBACK DATABASE TO SCN 1001240;
FLASHBACK DATABASE TO BEFORE RESETLOGS;
```

La troisième forme est savoureuse : elle annule un `RESETLOGS` que l'on regrette.

::: info
La durée de conservation est un **objectif**, pas une promesse. Si la zone de récupération se remplit, Oracle sacrifie les plus vieux journaux de flashback, et votre horizon se rapproche. Seul un point garanti est… garanti. Comptez aussi un léger ralentissement des écritures : la base travaille un peu plus.
:::

### Ce que Flashback ne sait pas faire

::: question
C'est formidable ! On peut arrêter les sauvegardes, alors ?
:::

Surtout pas. Flashback défait des **modifications**, dans des fichiers qui sont **présents et en bon état**. Un disque mort, un fichier effacé, un bloc illisible : il n'y peut rien, car il n'a aucune copie des données. Pire, ses journaux vivent sur le même serveur que la base. Ils brûlent avec elle.

| Ce qui est arrivé | L'outil |
|---|---|
| quelques lignes modifiées, on s'en aperçoit vite | `AS OF`, `FLASHBACK TABLE` |
| une table supprimée | `FLASHBACK TABLE … TO BEFORE DROP` |
| une migration ratée, plusieurs tables abîmées | `FLASHBACK DATABASE` |
| une erreur plus vieille que les journaux de flashback | `RESTORE` et `RECOVER … UNTIL` (chapitre 19) |
| un fichier perdu, un disque mort | `RESTORE` et `RECOVER` (chapitres 17 et 18) |

Les deux familles se complètent : Flashback contre les **erreurs humaines** récentes, RMAN contre **tout le reste**.

### Exercice

Une bénévole va importer un fichier cet après-midi. Flashback est maintenant activé en permanence.

1. Posez un point de restauration `avant_import`. Doit-il être garanti ?
2. L'import tourne mal :

{{step:ch24-ex-accident}}

3. Avec RMAN, essayez d'abord de remonter de trois jours. Que se passe-t-il, et pourquoi ?
4. Revenez à `avant_import`, et vérifiez.
5. Faites le ménage dans les points de restauration.

#### Correction

Un point ordinaire suffit. La base enregistre déjà de quoi reculer d'une journée, et l'import aura lieu dans l'heure :

{{step:ch24-ex-point}}

Après l'import, on monte la base, puis on tente trois jours en arrière :

{{step:ch24-ex-monter}}

{{step:ch24-ex-trop-loin}}

`Not enough flashback database log data`. Flashback n'est activé que depuis ce matin : au-delà, il n'y a pas de journaux, donc pas de voyage. Il faudrait passer par une sauvegarde. RMAN s'en est aperçu avant de toucher à quoi que ce soit, nous pouvons donc enchaîner :

{{step:ch24-ex-retour}}

{{step:ch24-ex-verif}}

Plus aucun donateur anonyme, et chaque animal a retrouvé sa famille. Pour les points de restauration, RMAN en donne aussi la liste :

{{step:ch24-ex-points}}

Tiens, `AVANT_MENAGE` était toujours là. Il ne coûte rien, mais il ne sert plus à rien non plus. Un repère que l'on garde sans savoir pourquoi finit toujours par tromper quelqu'un :

{{step:ch24-ex-menage}}

Et comme après tout `RESETLOGS`, la journée se termine par une sauvegarde :

{{step:ch24-ex-sauver}}

::: summary
- **Flashback** recule au lieu de restaurer : la durée dépend des changements à défaire, pas de la taille de la base.
- **`SELECT … AS OF TIMESTAMP`** relit le passé d'une table grâce à l'`UNDO`. **`FLASHBACK TABLE`** l'y ramène, si `ROW MOVEMENT` a été activé **avant**.
- **`FLASHBACK TABLE … TO BEFORE DROP`** ressort une table de la corbeille, sauf après un `PURGE`.
- Un point de restauration **garanti** protège une migration. On le supprime aussitôt après : il peut remplir la zone de récupération et bloquer la base.
- **`FLASHBACK DATABASE`** se lance base montée. `OPEN READ ONLY` pour regarder, `RECOVER DATABASE` pour revenir au présent, `OPEN RESETLOGS` pour valider.
- **`ALTER DATABASE FLASHBACK ON`** enregistre en permanence de quoi reculer, sur la durée de `DB_FLASHBACK_RETENTION_TARGET`.
- Les vues : **`V$RESTORE_POINT`** (les repères), **`V$FLASHBACK_DATABASE_LOG`** (jusqu'où remonter), **`V$RECOVERY_FILE_DEST`** (la place totale) et **`V$RECOVERY_AREA_USAGE`** (qui l'occupe).
- Flashback **ne remplace pas** les sauvegardes : il ne peut rien contre un fichier perdu.
:::
