## Les journaux archivés, l'autre moitié de la sauvegarde

Depuis le chapitre 5, nous sauvegardons la base du Refuge pendant qu'elle tourne. C'est le grand avantage du mode ARCHIVELOG, mais il y a une contrepartie que nous avons laissée de côté. Une sauvegarde faite base ouverte n'est pas une photographie nette : pendant les quelques minutes qu'elle dure, les bénévoles continuent d'enregistrer des adoptions, et les fichiers changent sous les yeux de RMAN. Pour remettre ces fichiers d'aplomb, puis pour les amener jusqu'à l'instant de la panne, Oracle aura besoin des **journaux archivés** : ils contiennent tout ce qui s'est passé depuis.

Une sauvegarde de fichiers de données sans les journaux archivés qui la suivent, c'est la moitié d'une sauvegarde. Or ces journaux sont pour l'instant sur le disque de `srv-ora`, et nulle part ailleurs. Ce chapitre les met à l'abri, puis nous apprend à faire de la place.

### Où en sont les archives ?

Commençons par l'inventaire. RMAN connaît tous les journaux archivés, puisque ARCn les note un à un dans le fichier de contrôle :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST ARCHIVELOG ALL;
using target database control file instead of recovery catalog

List of Archived Log Copies for database with db_unique_name ORCL
=====================================================================

Key     Thrd Seq     S Low Time
------- ---- ------- - ---------
1       1    2       A 21-DEC-26
        Name: /u01/app/oracle/archivelog/1_2_1252283503.dbf
```

`LIST ARCHIVELOG ALL` affiche les **copies de journaux archivés** (*Archived Log Copies*) que RMAN connaît. Pour chacune, une clé (`Key`), le *thread* (`Thrd`, toujours 1 chez nous), le numéro de séquence (`Seq`), un état (`S`, `A` comme *available*, disponible) et la date du début du journal (`Low Time`). Sur la ligne suivante, le nom du fichier.

Ce sont des fichiers bien réels, sur le disque de `srv-ora` :

```console
oracle@srv-ora:~$ ls -l /u01/app/oracle/archivelog
total 548
-rw-r----- 1 oracle oinstall 559104 Dec 21 17:08 1_2_1252283503.dbf
```

Un seul journal pour l'instant, celui du chapitre 4, et il ne pèse pas bien lourd.

::: question
Si les journaux sont si petits, pourquoi s'en soucier ?
:::

Chez nous, ils sont petits parce que la base du Refuge travaille peu. Sur une base de production, c'est une autre affaire : chaque modification laisse sa trace dans les journaux, et une journée chargée peut produire des dizaines de gigaoctets d'archives. Ils posent donc deux problèmes à la fois. Ils sont **précieux** : sans eux, impossible de ramener la base au-delà de l'instant de la dernière sauvegarde. Et ils sont **encombrants** : souvenez-vous du chapitre 4, quand le disque des archives est plein, toute la base se fige.

La solution tient en deux temps : copier les archives à l'abri, puis les effacer de `srv-ora`.

### Sauvegarder les archives

La commande ne vous surprendra pas :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP ARCHIVELOG ALL;
Starting backup at 21-DEC-26
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=125 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=2 RECID=1 STAMP=1252602481
input archived log thread=1 sequence=3 RECID=2 STAMP=1252602659
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_0n5aicp3_1_1.bkp tag=TAG20261221T171059 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-04 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Lisons cette sortie dans l'ordre.

La première ligne est inattendue : `current log archived`, le journal courant a été archivé. Avant toute chose, RMAN a demandé un basculement de journal, exactement comme notre `ALTER SYSTEM SWITCH LOGFILE` du chapitre 4. Pourquoi ? Parce que les toutes dernières modifications ne sont encore dans aucune archive : elles sont dans le groupe de journaux `CURRENT`. En le faisant archiver, RMAN s'assure que la sauvegarde contient tout, jusqu'à la seconde où vous avez tapé la commande.

Ensuite, le canal ouvre un **jeu de journaux archivés** (`starting archived log backup set`) : c'est le même mécanisme que pour les fichiers de données, mais ce jeu-là ne contient que des journaux. Les lignes `input archived log` les énumèrent, avec leur numéro de séquence : celui du chapitre 4, et celui que RMAN vient de faire archiver.

Le morceau, enfin, part dans `/sauvegardes` : le canal applique le `FORMAT` que nous avons configuré au chapitre précédent. Et comme toute sauvegarde, celle-ci se termine par la sauvegarde automatique du fichier de contrôle.

Comme pour les fichiers de données, RMAN garde la trace de ce qu'il a sauvegardé :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST BACKUP OF ARCHIVELOG ALL;
using target database control file instead of recovery catalog

List of Backup Sets
===================

BS Key  Size       Device Type Elapsed Time Completion Time
------- ---------- ----------- ------------ ---------------
23      821.34K    DISK        00:00:01     21-DEC-26
        BP Key: 23   Status: AVAILABLE  Compressed: NO  Tag: TAG20261221T171059
        Piece Name: /sauvegardes/ORCL_20261221_0n5aicp3_1_1.bkp

  List of Archived Logs in backup set 23
  Thrd Seq     Low SCN    Low Time  Next SCN   Next Time
  ---- ------- ---------- --------- ---------- ---------
  1    2       1000727    21-DEC-26 1000730    21-DEC-26
  1    3       1000730    21-DEC-26 1000743    21-DEC-26
```

Pour chaque jeu, la liste des journaux qu'il contient, avec leur intervalle de SCN : `Low SCN`, le numéro du premier changement que contient le journal, et `Next SCN`, celui du premier changement du journal suivant. Chaque journal couvre ainsi une tranche de l'histoire de la base, et les tranches se suivent sans trou. C'est grâce à ces numéros que RMAN saura, le jour d'une restauration, quels journaux rejouer.

### Ne pas sauvegarder deux fois la même chose

Relancez la même commande :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP ARCHIVELOG ALL;
Starting backup at 21-DEC-26
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=130 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=2 RECID=1 STAMP=1252602481
input archived log thread=1 sequence=3 RECID=2 STAMP=1252602659
input archived log thread=1 sequence=4 RECID=3 STAMP=1252602661
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_0p5aicp5_1_1.bkp tag=TAG20261221T171101 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-05 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

RMAN a tout recommencé : il a sauvegardé **une seconde fois** tous les journaux, en plus du nouveau qu'il vient de faire archiver. Ce n'est pas faux (deux copies valent mieux qu'une), mais c'est du gaspillage. Si vous sauvegardez les archives toutes les heures, chaque sauvegarde recopiera toutes celles de la journée.

La clause `NOT BACKED UP n TIMES` règle ce problème : elle demande à RMAN de ne prendre que les journaux qui ont été sauvegardés **moins de** `n` fois.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP ARCHIVELOG ALL NOT BACKED UP 1 TIMES;
Starting backup at 21-DEC-26
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=133 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=5 RECID=4 STAMP=1252602663
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_0r5aicp7_1_1.bkp tag=TAG20261221T171103 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-06 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Cette fois, un seul journal : celui que RMAN vient de faire archiver. Tous les autres ont déjà une sauvegarde, et RMAN les a laissés de côté.

### Faire de la place

Nos archives sont maintenant à l'abri sur `srv-sauv`. Nous pouvons les effacer de `srv-ora`. La clause `DELETE INPUT` (« effacer l'entrée ») demande à RMAN d'effacer chaque journal qu'il vient de sauvegarder, dès que son morceau est écrit :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP ARCHIVELOG ALL DELETE INPUT;
Starting backup at 21-DEC-26
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=136 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=2 RECID=1 STAMP=1252602481
input archived log thread=1 sequence=3 RECID=2 STAMP=1252602659
input archived log thread=1 sequence=4 RECID=3 STAMP=1252602661
input archived log thread=1 sequence=5 RECID=4 STAMP=1252602663
input archived log thread=1 sequence=6 RECID=5 STAMP=1252602665
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_0t5aicp9_1_1.bkp tag=TAG20261221T171105 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
channel ORA_DISK_1: deleting archived log(s)
archived log file name=/u01/app/oracle/archivelog/1_2_1252283503.dbf RECID=1 STAMP=1252602481
archived log file name=/u01/app/oracle/archivelog/1_3_1252283503.dbf RECID=2 STAMP=1252602659
archived log file name=/u01/app/oracle/archivelog/1_4_1252283503.dbf RECID=3 STAMP=1252602661
archived log file name=/u01/app/oracle/archivelog/1_5_1252283503.dbf RECID=4 STAMP=1252602663
archived log file name=/u01/app/oracle/archivelog/1_6_1252283503.dbf RECID=5 STAMP=1252602665
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-07 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Nous avons laissé tomber `NOT BACKED UP` : nous voulons que la commande prenne **tous** les journaux du répertoire, pour pouvoir tous les effacer. Après la sauvegarde, une nouvelle étape apparaît : `deleting archived log(s)`, suivie d'une ligne par journal effacé, avec son nom complet. Vérifions :

```console
oracle@srv-ora:~$ ls -l /u01/app/oracle/archivelog
total 0
```

Le répertoire est vide. Les journaux n'existent plus que dans les morceaux de sauvegarde, sur `srv-sauv`.

::: warning
`DELETE INPUT` est sûr : il n'efface un journal qu'après l'avoir écrit dans un morceau. Il existe aussi une commande qui efface les journaux archivés **sans** les sauvegarder, `DELETE ARCHIVELOG`, et celle-là ne se pose aucune question. Un soir de fatigue, un `DELETE ARCHIVELOG ALL` tapé au mauvais moment efface des journaux qui n'ont jamais été sauvegardés… et ce jour-là, la chaîne des journaux a un trou que rien ne pourra combler : impossible de ramener la base au-delà.
:::

### Une politique de suppression

Pour que RMAN refuse d'effacer un journal qui n'est pas à l'abri, on lui donne une **politique de suppression des journaux archivés** (*archived log deletion policy*). C'est un réglage, à poser une fois pour toutes avec `CONFIGURE`, comme ceux du chapitre précédent :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 1 TIMES TO DEVICE TYPE DISK;
using target database control file instead of recovery catalog
new RMAN configuration parameters:
CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 1 TIMES TO DISK;
new RMAN configuration parameters are successfully stored
```

La règle se lit comme elle s'écrit : un journal archivé ne peut être effacé que s'il a été sauvegardé au moins **une fois** sur **disque**. (RMAN a raccourci `TO DEVICE TYPE DISK` en `TO DISK` en réaffichant la règle ; c'est la même chose.)

Mettons-la à l'épreuve. Faisons archiver deux journaux, sans les sauvegarder. Petite nouveauté au passage : depuis la version 12c, RMAN accepte directement la plupart des commandes SQL, plus besoin d'ouvrir SQL\*Plus pour un basculement.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> ALTER SYSTEM SWITCH LOGFILE;
using target database control file instead of recovery catalog
Statement processed

RMAN> ALTER SYSTEM SWITCH LOGFILE;
Statement processed

RMAN> LIST ARCHIVELOG ALL;
List of Archived Log Copies for database with db_unique_name ORCL
=====================================================================

Key     Thrd Seq     S Low Time
------- ---- ------- - ---------
6       1    7       A 21-DEC-26
        Name: /u01/app/oracle/archivelog/1_7_1252283503.dbf

7       1    8       A 21-DEC-26
        Name: /u01/app/oracle/archivelog/1_8_1252283503.dbf
```

Et maintenant, demandons à RMAN d'effacer toutes les archives, avec `DELETE ARCHIVELOG ALL`. La clause `NOPROMPT` lui évite de nous demander confirmation :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> DELETE NOPROMPT ARCHIVELOG ALL;
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=143 device type=DISK
RMAN-08138: warning: archived log not deleted - must create more backups
RMAN-08515: archived log file name=/u01/app/oracle/archivelog/1_7_1252283503.dbf thread=1 sequence=7
RMAN-08138: warning: archived log not deleted - must create more backups
RMAN-08515: archived log file name=/u01/app/oracle/archivelog/1_8_1252283503.dbf thread=1 sequence=8
```

Refusé, et poliment : pour chaque journal, un avertissement `RMAN-08138` (« journal archivé non effacé : il faut faire davantage de sauvegardes ») suivi de la ligne `RMAN-08515` qui donne son nom, son *thread* et son numéro de séquence. Ce n'est pas une erreur : RMAN a simplement fait ce que la politique demandait. Les fichiers sont toujours là.

Sauvegardons-les, puis recommençons :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP ARCHIVELOG ALL;
Starting backup at 21-DEC-26
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=146 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=7 RECID=6 STAMP=1252602667
input archived log thread=1 sequence=8 RECID=7 STAMP=1252602667
input archived log thread=1 sequence=9 RECID=8 STAMP=1252602667
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_0v5aicpb_1_1.bkp tag=TAG20261221T171107 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-08 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Bon à savoir : la politique sert aussi de `NOT BACKED UP n TIMES` par défaut. Avec une politique `BACKED UP n TIMES`, la commande `BACKUP ARCHIVELOG` saute d'elle-même les journaux qui ont déjà leurs `n` sauvegardes. Ici, aucun des trois journaux (nos deux journaux, plus celui que RMAN vient de faire archiver) n'en avait : RMAN les a tous pris.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> DELETE NOPROMPT ARCHIVELOG ALL;
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=149 device type=DISK
List of Archived Log Copies for database with db_unique_name ORCL
=====================================================================

Key     Thrd Seq     S Low Time
------- ---- ------- - ---------
6       1    7       A 21-DEC-26
        Name: /u01/app/oracle/archivelog/1_7_1252283503.dbf

7       1    8       A 21-DEC-26
        Name: /u01/app/oracle/archivelog/1_8_1252283503.dbf

8       1    9       A 21-DEC-26
        Name: /u01/app/oracle/archivelog/1_9_1252283503.dbf

deleted archived log
archived log file name=/u01/app/oracle/archivelog/1_7_1252283503.dbf RECID=6 STAMP=1252602667
deleted archived log
archived log file name=/u01/app/oracle/archivelog/1_8_1252283503.dbf RECID=7 STAMP=1252602667
deleted archived log
archived log file name=/u01/app/oracle/archivelog/1_9_1252283503.dbf RECID=8 STAMP=1252602667
Deleted 3 objects
```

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

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE PLUS ARCHIVELOG DELETE INPUT;
Starting backup at 21-DEC-26
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=152 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=10 RECID=9 STAMP=1252602669
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_115aicpd_1_1.bkp tag=TAG20261221T171109 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
channel ORA_DISK_1: deleting archived log(s)
archived log file name=/u01/app/oracle/archivelog/1_10_1252283503.dbf RECID=9 STAMP=1252602669
Finished backup at 21-DEC-26

Starting backup at 21-DEC-26
using channel ORA_DISK_1
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_125aicpe_1_1.bkp tag=TAG20261221T171110 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:27
Finished backup at 21-DEC-26

Starting backup at 21-DEC-26
current log archived
using channel ORA_DISK_1
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=11 RECID=10 STAMP=1252602697
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_135aicq9_1_1.bkp tag=TAG20261221T171137 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
channel ORA_DISK_1: deleting archived log(s)
archived log file name=/u01/app/oracle/archivelog/1_11_1252283503.dbf RECID=10 STAMP=1252602697
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-09 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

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

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> ALTER SYSTEM SWITCH LOGFILE;
using target database control file instead of recovery catalog
Statement processed

RMAN> ALTER SYSTEM SWITCH LOGFILE;
Statement processed

RMAN> ALTER SYSTEM SWITCH LOGFILE;
Statement processed
```

Le répertoire des archives se remplit :

```console
oracle@srv-ora:~$ ls -l /u01/app/oracle/archivelog
total 840
-rw-r----- 1 oracle oinstall 283648 Dec 21 17:11 1_12_1252283503.dbf
-rw-r----- 1 oracle oinstall 283648 Dec 21 17:11 1_13_1252283503.dbf
-rw-r----- 1 oracle oinstall 283648 Dec 21 17:11 1_14_1252283503.dbf
```

La commande qui fait tout le travail est celle de ce chapitre, sans la base :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP ARCHIVELOG ALL DELETE INPUT;
Starting backup at 21-DEC-26
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=157 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=12 RECID=11 STAMP=1252602699
input archived log thread=1 sequence=13 RECID=12 STAMP=1252602699
input archived log thread=1 sequence=14 RECID=13 STAMP=1252602699
input archived log thread=1 sequence=15 RECID=14 STAMP=1252602699
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_155aicqb_1_1.bkp tag=TAG20261221T171139 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
channel ORA_DISK_1: deleting archived log(s)
archived log file name=/u01/app/oracle/archivelog/1_12_1252283503.dbf RECID=11 STAMP=1252602699
archived log file name=/u01/app/oracle/archivelog/1_13_1252283503.dbf RECID=12 STAMP=1252602699
archived log file name=/u01/app/oracle/archivelog/1_14_1252283503.dbf RECID=13 STAMP=1252602699
archived log file name=/u01/app/oracle/archivelog/1_15_1252283503.dbf RECID=14 STAMP=1252602699
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-0a comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

RMAN fait archiver le journal courant, sauvegarde les journaux qui n'ont pas encore leur sauvegarde (la politique de suppression sert de `NOT BACKED UP 1 TIMES`), puis les efface. Et la politique veille : il n'aurait effacé aucun journal qui ne soit pas à l'abri.

```console
oracle@srv-ora:~$ ls -l /u01/app/oracle/archivelog
total 0
```

Le disque de `srv-ora` est libéré. Côté `srv-sauv`, le morceau est arrivé :

```console
root@srv-sauv:~# ls -lt /srv/sauvegardes | head -3
total 7056836
-rw-r----- 1 oracle oinstall    9650176 Dec 21 17:11 c-1603570525-20261221-0a
-rw-r----- 1 oracle oinstall    1130696 Dec 21 17:11 ORCL_20261221_155aicqb_1_1.bkp
```

::: summary
- Une sauvegarde faite base ouverte n'est complète qu'avec les **journaux archivés** qui la suivent.
- **`LIST ARCHIVELOG ALL`** liste les journaux archivés que RMAN connaît ; **`BACKUP ARCHIVELOG ALL`** les sauvegarde, après avoir fait archiver le journal courant.
- **`NOT BACKED UP n TIMES`** ne prend que les journaux sauvegardés moins de `n` fois.
- **`DELETE INPUT`** efface les journaux après leur sauvegarde ; **`DELETE ARCHIVELOG ALL`** les efface sans sauvegarde.
- **`CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP n TIMES TO DEVICE TYPE DISK`** interdit d'effacer un journal qui n'a pas `n` sauvegardes (avertissement `RMAN-08138`) et sert de `NOT BACKED UP n TIMES` par défaut ; `FORCE` passe outre.
- **`BACKUP DATABASE PLUS ARCHIVELOG DELETE INPUT`** sauvegarde les archives, la base, puis les archives produites pendant la sauvegarde.
:::
