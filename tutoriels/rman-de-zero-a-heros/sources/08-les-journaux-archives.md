## Les journaux archivés, l'autre moitié de la sauvegarde

Depuis le chapitre 5, nous sauvegardons la base du Refuge pendant qu'elle tourne. C'est le grand avantage du mode ARCHIVELOG, mais il y a une contrepartie que nous avons laissée de côté. Une sauvegarde faite base ouverte n'est pas une photographie nette : pendant les quelques minutes qu'elle dure, les bénévoles continuent d'enregistrer des adoptions, et les fichiers changent sous les yeux de RMAN. Pour remettre ces fichiers d'aplomb, puis pour les amener jusqu'à l'instant de la panne, Oracle aura besoin des **journaux archivés** : ils contiennent tout ce qui s'est passé depuis.

Une sauvegarde de fichiers de données sans les journaux archivés qui la suivent, c'est la moitié d'une sauvegarde. Or ces journaux sont pour l'instant sur le disque de `srv-ora`, et nulle part ailleurs. Ce chapitre les met à l'abri, puis nous apprend à faire de la place.

### Où en sont les archives ?

Commençons par l'inventaire. RMAN connaît tous les journaux archivés, puisque ARCn les note un à un dans le fichier de contrôle :

{{step:ch8-list-archives}}

`LIST ARCHIVELOG ALL` affiche les **copies de journaux archivés** (*Archived Log Copies*) que RMAN connaît. Pour chacune, une clé (`Key`), le *thread* (`Thrd`, toujours 1 chez nous), le numéro de séquence (`Seq`), un état (`S`, `A` comme *available*, disponible) et la date du début du journal (`Low Time`). Sur la ligne suivante, le nom du fichier.

Ce sont des fichiers bien réels, sur le disque de `srv-ora` :

{{step:ch8-ls-archives}}

Un seul journal pour l'instant, celui du chapitre 4, et il ne pèse pas bien lourd.

::: question
Si les journaux sont si petits, pourquoi s'en soucier ?
:::

Chez nous, ils sont petits parce que la base du Refuge travaille peu. Sur une base de production, c'est une autre affaire : chaque modification laisse sa trace dans les journaux, et une journée chargée peut produire des dizaines de gigaoctets d'archives. Ils posent donc deux problèmes à la fois. Ils sont **précieux** : sans eux, impossible de ramener la base au-delà de l'instant de la dernière sauvegarde. Et ils sont **encombrants** : souvenez-vous du chapitre 4, quand le disque des archives est plein, toute la base se fige.

La solution tient en deux temps : copier les archives à l'abri, puis les effacer de `srv-ora`.

### Sauvegarder les archives

La commande ne vous surprendra pas :

{{step:ch8-sauvegarde}}

Lisons cette sortie dans l'ordre.

La première ligne est inattendue : `current log archived`, le journal courant a été archivé. Avant toute chose, RMAN a demandé un basculement de journal, exactement comme notre `ALTER SYSTEM SWITCH LOGFILE` du chapitre 4. Pourquoi ? Parce que les toutes dernières modifications ne sont encore dans aucune archive : elles sont dans le groupe de journaux `CURRENT`. En le faisant archiver, RMAN s'assure que la sauvegarde contient tout, jusqu'à la seconde où vous avez tapé la commande.

Ensuite, le canal ouvre un **jeu de journaux archivés** (`starting archived log backup set`) : c'est le même mécanisme que pour les fichiers de données, mais ce jeu-là ne contient que des journaux. Les lignes `input archived log` les énumèrent, avec leur numéro de séquence : celui du chapitre 4, et celui que RMAN vient de faire archiver.

Le morceau, enfin, part dans `/sauvegardes` : le canal applique le `FORMAT` que nous avons configuré au chapitre précédent. Et comme toute sauvegarde, celle-ci se termine par la sauvegarde automatique du fichier de contrôle.

Comme pour les fichiers de données, RMAN garde la trace de ce qu'il a sauvegardé :

{{step:ch8-list-backup}}

Pour chaque jeu, la liste des journaux qu'il contient, avec leur intervalle de SCN : `Low SCN`, le numéro du premier changement que contient le journal, et `Next SCN`, celui du premier changement du journal suivant. Chaque journal couvre ainsi une tranche de l'histoire de la base, et les tranches se suivent sans trou. C'est grâce à ces numéros que RMAN saura, le jour d'une restauration, quels journaux rejouer.

### Ne pas sauvegarder deux fois la même chose

Relancez la même commande :

{{step:ch8-encore}}

RMAN a tout recommencé : il a sauvegardé **une seconde fois** tous les journaux, en plus du nouveau qu'il vient de faire archiver. Ce n'est pas faux (deux copies valent mieux qu'une), mais c'est du gaspillage. Si vous sauvegardez les archives toutes les heures, chaque sauvegarde recopiera toutes celles de la journée.

La clause `NOT BACKED UP n TIMES` règle ce problème : elle demande à RMAN de ne prendre que les journaux qui ont été sauvegardés **moins de** `n` fois.

{{step:ch8-not-backed-up}}

Cette fois, un seul journal : celui que RMAN vient de faire archiver. Tous les autres ont déjà une sauvegarde, et RMAN les a laissés de côté.

### Faire de la place

Nos archives sont maintenant à l'abri sur `srv-sauv`. Nous pouvons les effacer de `srv-ora`. La clause `DELETE INPUT` (« effacer l'entrée ») demande à RMAN d'effacer chaque journal qu'il vient de sauvegarder, dès que son morceau est écrit :

{{step:ch8-delete-input}}

Nous avons laissé tomber `NOT BACKED UP` : nous voulons que la commande prenne **tous** les journaux du répertoire, pour pouvoir tous les effacer. Après la sauvegarde, une nouvelle étape apparaît : `deleting archived log(s)`, suivie d'une ligne par journal effacé, avec son nom complet. Vérifions :

{{step:ch8-ls-apres}}

Le répertoire est vide. Les journaux n'existent plus que dans les morceaux de sauvegarde, sur `srv-sauv`.

::: warning
`DELETE INPUT` est sûr : il n'efface un journal qu'après l'avoir écrit dans un morceau. Il existe aussi une commande qui efface les journaux archivés **sans** les sauvegarder, `DELETE ARCHIVELOG`, et celle-là ne se pose aucune question. Un soir de fatigue, un `DELETE ARCHIVELOG ALL` tapé au mauvais moment efface des journaux qui n'ont jamais été sauvegardés… et ce jour-là, la chaîne des journaux a un trou que rien ne pourra combler : impossible de ramener la base au-delà.
:::

### Une politique de suppression

Pour que RMAN refuse d'effacer un journal qui n'est pas à l'abri, on lui donne une **politique de suppression des journaux archivés** (*archived log deletion policy*). C'est un réglage, à poser une fois pour toutes avec `CONFIGURE`, comme ceux du chapitre précédent :

{{step:ch8-politique}}

La règle se lit comme elle s'écrit : un journal archivé ne peut être effacé que s'il a été sauvegardé au moins **une fois** sur **disque**. (RMAN a raccourci `TO DEVICE TYPE DISK` en `TO DISK` en réaffichant la règle ; c'est la même chose.)

Mettons-la à l'épreuve. Faisons archiver deux journaux, sans les sauvegarder. Petite nouveauté au passage : depuis la version 12c, RMAN accepte directement la plupart des commandes SQL, plus besoin d'ouvrir SQL\*Plus pour un basculement.

{{step:ch8-bascules}}

Et maintenant, demandons à RMAN d'effacer toutes les archives, avec `DELETE ARCHIVELOG ALL`. La clause `NOPROMPT` lui évite de nous demander confirmation :

{{step:ch8-delete-refuse}}

Refusé, et poliment : pour chaque journal, un avertissement `RMAN-08138` (« journal archivé non effacé : il faut faire davantage de sauvegardes ») suivi de la ligne `RMAN-08515` qui donne son nom, son *thread* et son numéro de séquence. Ce n'est pas une erreur : RMAN a simplement fait ce que la politique demandait. Les fichiers sont toujours là.

Sauvegardons-les, puis recommençons :

{{step:ch8-sauvegarde-politique}}

Bon à savoir : la politique sert aussi de `NOT BACKED UP n TIMES` par défaut. Avec une politique `BACKED UP n TIMES`, la commande `BACKUP ARCHIVELOG` saute d'elle-même les journaux qui ont déjà leurs `n` sauvegardes. Ici, aucun des trois journaux (nos deux journaux, plus celui que RMAN vient de faire archiver) n'en avait : RMAN les a tous pris.

{{step:ch8-delete-ok}}

Cette fois, chaque journal avait sa sauvegarde : RMAN les a tous effacés.

::: info
Il existe une porte de sortie : `DELETE FORCE ARCHIVELOG ALL` ignore la politique et efface tout. Elle sert en cas d'urgence, quand le disque est plein et que la base est figée. Si vous en arrivez là, sauvegardez les archives **dès que** la base repart, car tant que ce n'est pas fait, la chaîne a un trou.
:::

::: question
Et si je veux deux sauvegardes de chaque journal avant de l'effacer ?
:::

Il suffit de l'écrire : `BACKED UP 2 TIMES TO DEVICE TYPE DISK`. RMAN gardera chaque journal jusqu'à ce qu'il apparaisse dans deux jeux de sauvegarde différents, et `BACKUP ARCHIVELOG ALL` le sauvegardera tant qu'il n'a pas ses deux copies. C'est une bonne idée quand les deux sauvegardes partent à des endroits différents.

### Tout en une commande

Une sauvegarde complète, ce sont donc des fichiers de données **et** des journaux archivés. RMAN sait faire les deux d'un coup, avec la clause `PLUS ARCHIVELOG` :

{{step:ch8-plus-archivelog}}

La sortie est longue, mais elle se découpe en trois temps, faciles à repérer grâce aux lignes `Starting backup` et `Finished backup` :

1. RMAN fait archiver le journal courant et sauvegarde **toutes les archives** (une seule ici, puisque nous venons de faire le ménage), puis les efface (`DELETE INPUT`) ;
2. il sauvegarde **la base** ;
3. il fait de nouveau archiver le journal courant, et sauvegarde **les archives produites pendant la sauvegarde de la base**, puis les efface.

Le troisième temps est le plus important. Les modifications faites pendant la sauvegarde de la base sont exactement celles dont Oracle aura besoin pour remettre d'aplomb les fichiers sauvegardés. En les sauvegardant juste après, RMAN garantit que la sauvegarde se suffit à elle-même : avec ces morceaux-là, et rien d'autre, on peut reconstruire une base cohérente.

::: remember
`BACKUP DATABASE PLUS ARCHIVELOG DELETE INPUT` est la commande de sauvegarde la plus courante qui soit. Avec un canal configuré et une politique de suppression, c'est tout ce qu'il faut pour une sauvegarde nocturne : la base, ses journaux, le fichier de contrôle, et un disque d'archives qui ne déborde jamais.
:::

### Exercice

Pendant la journée portes ouvertes, la base du Refuge a beaucoup travaillé, et le disque des archives commence à se remplir. Il est 18 heures : vous n'avez pas le temps de sauvegarder toute la base, mais vous voulez que les archives de la journée soient sur `srv-sauv` et qu'elles libèrent le disque de `srv-ora`.

1. Simulez la journée en faisant basculer trois fois le journal, puis regardez ce que contient le répertoire des archives.
2. Trouvez **une** commande RMAN qui fait tout le travail.
3. Vérifiez que le répertoire des archives est vide, et que le morceau est arrivé sur `srv-sauv`.

#### Correction

Commençons par simuler la journée : trois basculements de journal, comme si la base avait beaucoup travaillé.

{{step:ch8-tp-journee}}

Le répertoire des archives se remplit :

{{step:ch8-tp-avant}}

La commande qui fait tout le travail est celle de ce chapitre, sans la base :

{{step:ch8-tp-sauvegarde}}

RMAN fait archiver le journal courant, sauvegarde les journaux qui n'ont pas encore leur sauvegarde (la politique de suppression sert de `NOT BACKED UP 1 TIMES`), puis les efface. Et la politique veille : il n'aurait effacé aucun journal qui ne soit pas à l'abri.

{{step:ch8-tp-vide}}

Le disque de `srv-ora` est libéré. Côté `srv-sauv`, le morceau est arrivé :

{{step:ch8-tp-verif}}

::: summary
- Une sauvegarde faite base ouverte n'est complète qu'avec les **journaux archivés** qui la suivent.
- **`LIST ARCHIVELOG ALL`** liste les journaux archivés que RMAN connaît ; **`BACKUP ARCHIVELOG ALL`** les sauvegarde, après avoir fait archiver le journal courant.
- **`NOT BACKED UP n TIMES`** ne prend que les journaux sauvegardés moins de `n` fois.
- **`DELETE INPUT`** efface les journaux après leur sauvegarde ; **`DELETE ARCHIVELOG ALL`** les efface sans sauvegarde.
- **`CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP n TIMES TO DEVICE TYPE DISK`** interdit d'effacer un journal qui n'a pas `n` sauvegardes (avertissement `RMAN-08138`) et sert de `NOT BACKED UP n TIMES` par défaut ; `FORCE` passe outre.
- **`BACKUP DATABASE PLUS ARCHIVELOG DELETE INPUT`** sauvegarde les archives, la base, puis les archives produites pendant la sauvegarde.
:::
