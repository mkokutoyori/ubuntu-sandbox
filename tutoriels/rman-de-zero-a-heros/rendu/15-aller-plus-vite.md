## Aller plus vite : plusieurs canaux

La sauvegarde complète du Refuge dure moins d'une demi-minute. Autant dire rien. Mais le Refuge est une toute petite base. Une base d'entreprise pèse facilement mille fois plus lourd, et à ce régime, la demi-minute devient sept ou huit heures. Lancée à 2 h 30, la sauvegarde tourne encore quand les utilisateurs arrivent.

Imaginez un déménagement. Un seul déménageur porte les cartons un par un : il y arrivera, mais il y passera la journée. Que faites-vous ? Vous en appelez deux autres.

C'est exactement ce que nous allons faire. Au programme de ce chapitre :

- ouvrir plusieurs **canaux** à la fois, avec le réglage `PARALLELISM` ;
- comprendre pourquoi trois canaux ne vont **pas** trois fois plus vite ;
- découper les gros fichiers en **sections**, avec `SECTION SIZE` ;
- suivre tout cela dans les vues : `V$BACKUP_SET`, `V$BACKUP_DATAFILE`, `V$BACKUP_PIECE` et **`V$SESSION_LONGOPS`** ;
- et, pour fermer la partie 2, un exercice qui rassemble tout ce que vous savez faire.

### Un seul déménageur

Pour savoir si l'on va plus vite, il faut d'abord savoir à quelle vitesse on allait. Prenons une sauvegarde complète avec nos réglages actuels :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE TAG 'un_canal';
Starting backup at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
skipping datafile 6; already backed up 2 time(s)
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
input datafile file number=00007 name=/u01/app/oracle/oradata/ORCL/photos01.dbf
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
channel ORA_DISK_1: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_425cr818_1_1.bkp tag=UN_CANAL comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:27
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-01 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

Souvenez-vous du chapitre 5 : un canal, c'est un processus serveur qui lit les fichiers de données et écrit la sauvegarde. Ici, il n'y en a qu'un, `ORA_DISK_1`. Il a mis tous les fichiers dans un seul jeu, et il les a traités les uns après les autres. Bilan : 27 secondes.

Et le fichier 6 ? RMAN l'a sauté : c'est le tablespace `REFUGE_ARCHIVES`, en lecture seule et déjà sauvegardé deux fois. C'est l'optimisation du chapitre 9.

### Trois déménageurs

Le nombre de canaux que RMAN ouvre de lui-même est un réglage. Nous l'avions croisé dans le `SHOW ALL` du chapitre 7 :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE DEVICE TYPE DISK PARALLELISM 3;
using target database control file instead of recovery catalog
new RMAN configuration parameters:
CONFIGURE DEVICE TYPE DISK PARALLELISM 3 BACKUP TYPE TO BACKUPSET;
new RMAN configuration parameters are successfully stored
```

C'est tout. Il n'y a **rien à changer** dans les commandes de sauvegarde. Relançons la même :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE TAG 'trois_canaux';
Starting backup at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=101 device type=DISK
allocated channel: ORA_DISK_3
channel ORA_DISK_3: SID=102 device type=DISK
skipping datafile 6; already backed up 2 time(s)
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00007 name=/u01/app/oracle/oradata/ORCL/photos01.dbf
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
channel ORA_DISK_2: starting full datafile backup set
channel ORA_DISK_2: specifying datafile(s) in backup set
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_2: starting piece 1 at 18-JAN-27
channel ORA_DISK_3: starting full datafile backup set
channel ORA_DISK_3: specifying datafile(s) in backup set
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_3: starting piece 1 at 18-JAN-27
channel ORA_DISK_3: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_465cr824_1_1.bkp tag=TROIS_CANAUX comment=NONE
channel ORA_DISK_3: backup set complete, elapsed time: 00:00:01
channel ORA_DISK_2: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_455cr824_1_1.bkp tag=TROIS_CANAUX comment=NONE
channel ORA_DISK_2: backup set complete, elapsed time: 00:00:11
channel ORA_DISK_1: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_445cr824_1_1.bkp tag=TROIS_CANAUX comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:16
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-02 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

La sortie est plus longue, et surtout, elle ne se lit plus de la même façon. Prenons-la dans l'ordre.

D'abord, trois canaux sont alloués au lieu d'un. Chacun a son propre `SID` : ce sont bien trois sessions distinctes dans la base.

Ensuite, RMAN **répartit** les fichiers. Il les prend du plus gros au plus petit, et donne chacun au canal le moins chargé. Le résultat :

| Canal | Fichiers | Taille des fichiers |
|---|---|---|
| `ORA_DISK_1` | `system01.dbf`, `photos01.dbf` | 830 Mo |
| `ORA_DISK_2` | `sysaux01.dbf`, `refuge01.dbf` | 600 Mo |
| `ORA_DISK_3` | `undotbs01.dbf`, `users01.dbf` | 300 Mo |

Chaque canal fabrique **son** jeu de sauvegarde : il y en a donc trois, avec trois fichiers sur le disque, au lieu d'un seul.

Enfin, regardez l'ordre des lignes. Les trois canaux annoncent leur départ (`starting piece 1`), et ce n'est qu'après qu'arrivent les `finished piece`, **dans l'ordre où chacun termine** : le 3, puis le 2, puis le 1. Les messages des canaux s'entremêlent parce que les canaux travaillent en même temps.

::: remember
Quand plusieurs canaux travaillent, ne lisez pas la sortie de RMAN de haut en bas comme une histoire. Suivez **un canal à la fois**, grâce à son nom en début de ligne.
:::

### Trois fois plus vite ?

Le tableau de bord du chapitre 14 va nous départager :

```sqlplus
SQL> SET LINESIZE 120
SQL> COLUMN duree FORMAT a8
SQL> COLUMN ecrit FORMAT a8
SQL> COLUMN debit FORMAT a8
SQL> SELECT session_key, status, time_taken_display duree,
  2         output_bytes_display ecrit, output_bytes_per_sec_display debit
  3    FROM v$rman_backup_job_details
  4   WHERE start_time > SYSDATE - 1 AND command_id LIKE '20%'
  5   ORDER BY session_key;

SESSION_KEY STATUS                  DUREE    ECRIT    DEBIT
----------- ----------------------- -------- -------- --------
        325 COMPLETED               00:00:28 1.32G    48.46M
        329 COMPLETED               00:00:17 1.32G    79.81M
```

La première ligne est la sauvegarde à un canal, la seconde celle à trois canaux. (Les durées comptent aussi la sauvegarde automatique du fichier de contrôle, d'où la seconde de plus.) La condition `command_id LIKE '20%'` écarte les travaux de nuit, qui portent un nom.

28 secondes contre 17. C'est mieux, mais nous avons triplé les canaux, et nous n'avons même pas doublé la vitesse. Où est passé le reste ?

La réponse est dans la sortie précédente. Le canal 3 a fini au bout d'**une** seconde : ses fichiers sont grands, mais presque vides, et RMAN n'écrit que les blocs utilisés. Le canal 2 a fini en 11 secondes. Et tous les deux ont ensuite attendu, les bras croisés, que le canal 1 en termine avec `system01.dbf`, qui en demande 16 à lui seul.

::: remember
Une sauvegarde dure aussi longtemps que son canal **le plus chargé**. Ajouter des canaux ne sert à rien si l'un d'eux porte un fichier énorme.
:::

::: question
Et si on faisait des jeux plus petits ? Avec `FILESPERSET 1`, il y aurait un fichier par jeu, et les canaux libres pourraient en prendre d'autres.
:::

L'idée est bonne. Essayons :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE FILESPERSET 1 TAG 'un_par_jeu';
[... 31 lignes omises ...]
channel ORA_DISK_3: starting full datafile backup set
channel ORA_DISK_3: specifying datafile(s) in backup set
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_3: starting piece 1 at 18-JAN-27
channel ORA_DISK_3: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_4c5cr82n_1_1.bkp tag=UN_PAR_JEU comment=NONE
channel ORA_DISK_3: backup set complete, elapsed time: 00:00:01
channel ORA_DISK_3: starting full datafile backup set
channel ORA_DISK_3: specifying datafile(s) in backup set
input datafile file number=00007 name=/u01/app/oracle/oradata/ORCL/photos01.dbf
channel ORA_DISK_3: starting piece 1 at 18-JAN-27
channel ORA_DISK_3: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_4d5cr82o_1_1.bkp tag=UN_PAR_JEU comment=NONE
channel ORA_DISK_3: backup set complete, elapsed time: 00:00:01
channel ORA_DISK_2: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_495cr82l_1_1.bkp tag=UN_PAR_JEU comment=NONE
channel ORA_DISK_2: backup set complete, elapsed time: 00:00:11
channel ORA_DISK_1: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_485cr82l_1_1.bkp tag=UN_PAR_JEU comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:16
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-03 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

Je ne montre que la fin. Vous voyez le canal 3 enchaîner : dès qu'il a fini un jeu, il prend le suivant dans la file d'attente. Il ne reste plus les bras croisés, il fait le travail de tous les petits fichiers. Mais regardez la dernière durée : toujours 16 secondes. `system01.dbf` est un seul fichier, il tient dans un seul jeu, et un jeu n'a qu'un canal. Nos trois déménageurs sont devant un piano, et un seul a le droit de le porter.

### Couper le piano en morceaux : `SECTION SIZE`

Un piano, ça ne se coupe pas. Un fichier de données, si. Avec **`SECTION SIZE`**, RMAN découpe les gros fichiers en **sections**, et plusieurs canaux peuvent travailler sur le même fichier :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE SECTION SIZE 300M TAG 'tranches';
Starting backup at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=101 device type=DISK
allocated channel: ORA_DISK_3
channel ORA_DISK_3: SID=102 device type=DISK
skipping datafile 6; already backed up 2 time(s)
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
backing up blocks 1 through 38400
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
channel ORA_DISK_2: starting full datafile backup set
channel ORA_DISK_2: specifying datafile(s) in backup set
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
backing up blocks 1 through 38400
channel ORA_DISK_2: starting piece 1 at 18-JAN-27
channel ORA_DISK_3: starting full datafile backup set
channel ORA_DISK_3: specifying datafile(s) in backup set
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
channel ORA_DISK_3: starting piece 1 at 18-JAN-27
channel ORA_DISK_3: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_4h5cr836_1_1.bkp tag=TRANCHES comment=NONE
channel ORA_DISK_3: backup set complete, elapsed time: 00:00:01
channel ORA_DISK_3: starting full datafile backup set
channel ORA_DISK_3: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
backing up blocks 38401 through 76800
channel ORA_DISK_3: starting piece 2 at 18-JAN-27
channel ORA_DISK_1: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_4f5cr836_1_1.bkp tag=TRANCHES comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:06
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
backing up blocks 76801 through 102400
channel ORA_DISK_1: starting piece 3 at 18-JAN-27
channel ORA_DISK_2: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_4g5cr836_1_1.bkp tag=TRANCHES comment=NONE
channel ORA_DISK_2: backup set complete, elapsed time: 00:00:06
channel ORA_DISK_2: starting full datafile backup set
channel ORA_DISK_2: specifying datafile(s) in backup set
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
backing up blocks 38401 through 70400
channel ORA_DISK_2: starting piece 2 at 18-JAN-27
channel ORA_DISK_3: finished piece 2 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_4f5cr836_2_1.bkp tag=TRANCHES comment=NONE
channel ORA_DISK_3: backup set complete, elapsed time: 00:00:06
channel ORA_DISK_3: starting full datafile backup set
channel ORA_DISK_3: specifying datafile(s) in backup set
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_3: starting piece 1 at 18-JAN-27
channel ORA_DISK_3: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_4i5cr83d_1_1.bkp tag=TRANCHES comment=NONE
channel ORA_DISK_3: backup set complete, elapsed time: 00:00:01
channel ORA_DISK_3: starting full datafile backup set
channel ORA_DISK_3: specifying datafile(s) in backup set
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
input datafile file number=00007 name=/u01/app/oracle/oradata/ORCL/photos01.dbf
channel ORA_DISK_3: starting piece 1 at 18-JAN-27
channel ORA_DISK_3: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_4j5cr83e_1_1.bkp tag=TRANCHES comment=NONE
channel ORA_DISK_3: backup set complete, elapsed time: 00:00:01
channel ORA_DISK_1: finished piece 3 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_4f5cr836_3_1.bkp tag=TRANCHES comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:04
channel ORA_DISK_2: finished piece 2 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_4g5cr836_2_1.bkp tag=TRANCHES comment=NONE
channel ORA_DISK_2: backup set complete, elapsed time: 00:00:05
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-04 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

La nouveauté, c'est la ligne `backing up blocks 1 through 38400`. Un bloc fait 8 Ko, et 38 400 blocs de 8 Ko font bien 300 Mo. Le fichier `system01.dbf`, avec ses 800 Mo, est donc coupé en trois : du bloc 1 au bloc 38 400, du bloc 38 401 au bloc 76 800, et du bloc 76 801 au bloc 102 400. La troisième section est plus petite : elle prend ce qui reste.

Suivez le canal 3. Il commence par `undotbs01.dbf`, l'expédie en une seconde, puis vient prêter main-forte sur `system01.dbf` en prenant la deuxième section. Les fichiers qui tiennent en une section, eux, sont sauvegardés comme d'habitude, sans ligne `backing up blocks`.

Et le chronomètre ?

```sqlplus
SQL> SET LINESIZE 120
SQL> COLUMN duree FORMAT a8
SQL> COLUMN ecrit FORMAT a8
SQL> COLUMN debit FORMAT a8
SQL> SELECT session_key, status, time_taken_display duree,
  2         output_bytes_display ecrit, output_bytes_per_sec_display debit
  3    FROM v$rman_backup_job_details
  4   WHERE start_time > SYSDATE - 1 AND command_id LIKE '20%'
  5   ORDER BY session_key;

SESSION_KEY STATUS                  DUREE    ECRIT    DEBIT
----------- ----------------------- -------- -------- --------
        325 COMPLETED               00:00:28 1.32G    48.46M
        329 COMPLETED               00:00:17 1.32G    79.81M
        332 COMPLETED               00:00:17 1.32G    79.81M
        335 COMPLETED               00:00:12 1.32G    113.06M
```

Quatre lignes, dans l'ordre : un canal, trois canaux, un fichier par jeu, et enfin les sections. 12 secondes contre 28, avec le même volume écrit. Cette fois, les trois canaux ont fini presque ensemble.

::: warning
Ne rêvez pas trop : dans le simulateur, chaque canal dispose de sa propre vitesse, sans gêner les autres. Dans la vraie vie, les canaux **se partagent** les disques, le processeur et le réseau. Si votre serveur de sauvegarde est au bout d'un câble déjà saturé par un seul canal, en ouvrir trois ne changera rien. La bonne méthode est celle que nous venons de suivre : ajouter un canal, **mesurer**, et s'arrêter quand la durée ne baisse plus.
:::

::: info
Le parallélisme et `SECTION SIZE` sont réservés à l'édition **Enterprise** d'Oracle. Dans les autres éditions, une sauvegarde n'utilise qu'un seul canal.
:::

### Un fichier, trois morceaux

Que donne un fichier coupé en trois du côté de l'inventaire ? Demandons à `LIST` :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST BACKUP OF DATAFILE 1 TAG 'tranches';
using target database control file instead of recovery catalog

List of Backup Sets
===================

BS Key  Type LV Size       Device Type Elapsed Time Completion Time
------- ---- -- ---------- ----------- ------------ ---------------
146     Full    800.00M    DISK        00:00:10     18-JAN-27
  List of Datafiles in backup set 146
  File LV Type Ckp SCN    Ckp Time  Abs Fuz SCN Sparse Name
  ---- -- ---- ---------- --------- ----------- ------ ----
  1       Full 1000853    18-JAN-27              NO    /u01/app/oracle/oradata/ORCL/system01.dbf

  Backup Set Copy #1 of backup set 146
  Device Type Elapsed Time Completion Time Compressed Tag
  ----------- ------------ --------------- ---------- ---
  DISK        00:00:10     18-JAN-27       NO         TRANCHES

    List of Backup Pieces for backup set 146 Copy #1
    BP Key  Pc# Status      Piece Name
    ------- --- ----------- ----------
    150     1   AVAILABLE   /sauvegardes/ORCL_20270118_4f5cr836_1_1.bkp
    151     2   AVAILABLE   /sauvegardes/ORCL_20270118_4f5cr836_2_1.bkp
    152     3   AVAILABLE   /sauvegardes/ORCL_20270118_4f5cr836_3_1.bkp
```

Un seul jeu, donc une seule clé, mais **trois pièces**, numérotées dans la colonne `Pc#`. C'est la première fois que nous croisons un jeu de plusieurs pièces, et RMAN change de présentation : d'abord les fichiers contenus dans le jeu, puis la liste des pièces.

::: warning
Les trois pièces sont inséparables. S'il en manque une, le fichier `system01.dbf` ne peut pas être restauré à partir de ce jeu. Si vous copiez une sauvegarde ailleurs, prenez **toutes** ses pièces.
:::

Les vues racontent la même chose. `V$BACKUP_SET` a une colonne faite pour cela, `MULTI_SECTION` :

```sqlplus
SQL> SELECT recid, set_count, pieces, multi_section, elapsed_seconds
  2    FROM v$backup_set
  3   WHERE recid >= (SELECT MIN(s.recid)
  4                     FROM v$backup_set s JOIN v$backup_piece p
  5                       ON p.set_stamp = s.set_stamp AND p.set_count = s.set_count
  6                    WHERE p.tag = 'TRANCHES')
  7   ORDER BY recid;

     RECID  SET_COUNT     PIECES MUL ELAPSED_SECONDS
---------- ---------- ---------- --- ---------------
       143        145          1 NO                1
       144        146          1 NO                1
       145        147          1 NO                1
       146        143          3 YES              10
       147        144          2 YES              11
       148        148          1 NO                1

6 rows selected.
```

Deux jeux sont en plusieurs sections : celui de `system01.dbf` (3 pièces) et celui de `sysaux01.dbf` (2 pièces). Le dernier de la liste est la sauvegarde automatique.

Comparez aussi les deux premières colonnes. `RECID`, la clé que `LIST` appelle `BS Key`, est attribué quand le jeu est **terminé**. `SET_COUNT` est attribué quand il **commence**. Avec un seul canal, les deux avancent du même pas. Avec plusieurs, ils se décalent : le jeu de `system01.dbf` a été commencé le premier, et terminé bien après les petits.

La taille des sections est dans `V$BACKUP_DATAFILE`, comptée en blocs :

```sqlplus
SQL> SELECT set_count, file#, datafile_blocks, section_size
  2    FROM v$backup_datafile
  3   WHERE section_size > 0
  4   ORDER BY file#;

 SET_COUNT      FILE# DATAFILE_BLOCKS SECTION_SIZE
---------- ---------- --------------- ------------
       143          1          102400        38400
       144          2           70400        38400
```

Les fichiers sauvegardés d'un seul tenant y ont un `SECTION_SIZE` à `0`. Quant aux pièces, `V$BACKUP_PIECE`, que nous connaissons depuis le chapitre 13, donne leur numéro dans la colonne `PIECE#`.

### Où en est ma sauvegarde ?

Sur une base de plusieurs téraoctets, une question revient toutes les dix minutes : « Il en reste pour longtemps ? » RMAN, lui, ne dit rien tant qu'une pièce n'est pas terminée. C'est la base qui a la réponse, dans **`V$SESSION_LONGOPS`**, la vue des opérations longues :

```sqlplus
SQL> SET LINESIZE 120
SQL> COLUMN message FORMAT a66
SQL> SELECT sid, elapsed_seconds, message
  2    FROM v$session_longops
  3   WHERE opname LIKE 'RMAN%' AND start_time > SYSDATE - 1/24
  4     AND elapsed_seconds > 1
  5   ORDER BY start_time;

       SID ELAPSED_SECONDS MESSAGE
---------- --------------- ------------------------------------------------------------------
       196              27 RMAN: aggregate input: backup 37: 221440 out of 221440 Blocks done
       198              16 RMAN: aggregate input: backup 37: 221440 out of 221440 Blocks done
       200              16 RMAN: aggregate input: backup 37: 221440 out of 221440 Blocks done
       201              11 RMAN: aggregate input: backup 37: 221440 out of 221440 Blocks done
```

Chaque travail y a sa ligne `RMAN: aggregate input`, le total de ce qui a été lu, compté en blocs. Ici, tout est fini : autant de blocs lus que de blocs à lire.

Pendant une vraie sauvegarde, cette vue est bien plus intéressante. Chaque canal y tient aussi sa propre ligne, `RMAN: full datafile backup`, et les chiffres montent sous vos yeux. Les colonnes à connaître :

| Colonne | Ce qu'elle dit |
|---|---|
| `SOFAR` | le nombre de blocs déjà traités |
| `TOTALWORK` | le nombre de blocs à traiter |
| `TIME_REMAINING` | l'estimation du temps restant, en secondes |
| `ELAPSED_SECONDS` | le temps écoulé |

La requête classique, à garder dans votre boîte à outils et à lancer **depuis une autre session** pendant que RMAN travaille :

```sql
SELECT sid, opname, sofar, totalwork,
       ROUND(sofar / totalwork * 100, 1) AS pourcent,
       time_remaining
  FROM v$session_longops
 WHERE opname LIKE 'RMAN%'
   AND totalwork > 0
   AND sofar <> totalwork;
```

Dans le simulateur, elle ne renverra jamais rien : une sauvegarde s'y termine dès que vous appuyez sur Entrée, on ne peut pas la surprendre en plein vol. La condition `totalwork > 0` n'est pas une coquetterie : certaines lignes n'ont pas de total connu, et sans elle, la division par zéro ferait échouer la requête.

::: info
Deux autres vues vous serviront pendant une vraie sauvegarde. `V$SESSION`, d'abord : la colonne `CLIENT_INFO` y contient `rman channel=ORA_DISK_1`, ce qui permet de savoir quelle session est quel canal. Et `V$BACKUP_ASYNC_IO`, qui détaille les lectures et les écritures fichier par fichier : c'est elle que l'on interroge pour savoir si c'est la lecture ou l'écriture qui freine.
:::

### Quand un déménageur se casse la jambe

Jusqu'ici, les canaux étaient ouverts par RMAN, tous identiques. On peut aussi les ouvrir soi-même dans un bloc `RUN`, comme au chapitre 6, et donner à chacun **son propre format**. On répartit ainsi une sauvegarde sur deux disques.

Faisons-le, avec un piège : le répertoire `/secours` n'existe pas.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RUN {
2> ALLOCATE CHANNEL nfs DEVICE TYPE DISK FORMAT '/sauvegardes/%U';
3> ALLOCATE CHANNEL secours DEVICE TYPE DISK FORMAT '/secours/%U';
4> BACKUP DATAFILE 2, 3, 5 TAG 'deux_disques';
5> }
using target database control file instead of recovery catalog
allocated channel: nfs
channel nfs: SID=100 device type=DISK

allocated channel: secours
channel secours: SID=101 device type=DISK

Starting backup at 18-JAN-27
channel nfs: starting full datafile backup set
channel nfs: specifying datafile(s) in backup set
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
channel nfs: starting piece 1 at 18-JAN-27
channel secours: starting full datafile backup set
channel secours: specifying datafile(s) in backup set
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel secours: starting piece 1 at 18-JAN-27
RMAN-03009: failure of backup command on secours channel at 01/18/2027 08:18:58
ORA-19504: failed to create file "/secours/4m5cr83i_1_1"
ORA-27040: file create error, unable to create file
Linux-x86_64 Error: 2: No such file or directory
Additional information: 1
channel secours disabled, job failed on it will be run on another channel
channel nfs: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/4l5cr83i_1_1 tag=DEUX_DISQUES comment=NONE
channel nfs: backup set complete, elapsed time: 00:00:11
channel nfs: starting full datafile backup set
channel nfs: specifying datafile(s) in backup set
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel nfs: starting piece 1 at 18-JAN-27
channel nfs: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/4n5cr83t_1_1 tag=DEUX_DISQUES comment=NONE
channel nfs: backup set complete, elapsed time: 00:00:01
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-05 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
released channel: nfs
released channel: secours
```

Lisez bien, c'est l'un des comportements les plus rassurants de RMAN. Le canal `secours` ne peut pas créer son fichier : `ORA-19504`. RMAN affiche l'erreur, met le canal hors service (`channel secours disabled`), et annonce que son travail **sera refait par un autre canal**. Et en effet, dès que `nfs` a fini son jeu, il reprend celui de `secours`.

La sauvegarde est complète, et la commande a **réussi** : on lit `Finished backup`, et aucun cadre `ERROR MESSAGE STACK FOLLOWS`. Avec un seul canal, la même erreur aurait tout arrêté.

::: warning
Le revers de la médaille : un script qui ne regarde que le code de retour ne verra pas qu'un disque a lâché. Cherchez aussi le mot `disabled` dans vos journaux.
:::

### Aller moins vite, exprès

Voilà une drôle d'idée, après tout ce chapitre. Pourtant, une sauvegarde qui avale les disques aussi vite que possible, c'est une base qui rame pour tous les autres. En pleine journée, on préfère parfois une sauvegarde lente et discrète. L'option **`RATE`** limite la vitesse de lecture d'un canal :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RUN {
2> ALLOCATE CHANNEL doux DEVICE TYPE DISK RATE 25M;
3> BACKUP DATAFILE 2 TAG 'en_douceur';
4> }
using target database control file instead of recovery catalog
allocated channel: doux
channel doux: SID=100 device type=DISK

Starting backup at 18-JAN-27
channel doux: starting full datafile backup set
channel doux: specifying datafile(s) in backup set
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
channel doux: starting piece 1 at 18-JAN-27
channel doux: finished piece 1 at 18-JAN-27
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/backupset/2027_01_18/o1_mf_nnndf_EN_DOUCEUR_haxnwfgv_.bkp tag=EN_DOUCEUR comment=NONE
channel doux: backup set complete, elapsed time: 00:00:33
channel doux: throttle time: 0:00:22
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-06 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
released channel: doux
```

`RATE 25M` : ce canal ne doit pas lire plus de 25 Mo par seconde. Sans limite, `sysaux01.dbf` prenait 11 secondes ; il en prend maintenant 33. La ligne `throttle time` indique combien de temps le canal a **attendu volontairement** : 22 secondes.

Notez aussi où la pièce est arrivée : dans la zone de récupération, et non dans `/sauvegardes`. C'est normal, et nous l'avions vu au chapitre 7 : un canal ouvert à la main ignore le `FORMAT` configuré pour les canaux automatiques.

### Exercice : fermer la partie 2

Vous savez maintenant ranger, régler, alléger, nettoyer, vérifier, automatiser et accélérer des sauvegardes. Il est temps de laisser le Refuge dans un état dont vous seriez fier. Votre cahier des charges :

1. Le serveur de sauvegarde est au bout d'un seul câble réseau. Réglez RMAN sur **deux** canaux, pas plus.
2. Modifiez `dimanche.rman` : la sauvegarde de niveau 0 doit découper les fichiers en sections de 300 Mo. Vérifiez la grammaire du script sans l'exécuter.
3. Lancez-le tout de suite, par son enveloppe. Combien de sections a-t-il écrites ? A-t-il été plus rapide que celui de dimanche dernier ?
4. Quelles sauvegardes RMAN prendrait-il pour restaurer la base maintenant ? Le résultat contient une surprise : saurez-vous l'expliquer ?
5. Terminez par un état des lieux : aucune sauvegarde expirée, aucune obsolète, aucun fichier en attente de sauvegarde.

Tout ce qu'il vous faut est dans les chapitres 7 à 15. Prenez votre temps, la correction ne bougera pas.

#### Correction

**Le réglage.** Une ligne, et RMAN rappelle l'ancienne valeur :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE DEVICE TYPE DISK PARALLELISM 2;
using target database control file instead of recovery catalog
old RMAN configuration parameters:
CONFIGURE DEVICE TYPE DISK PARALLELISM 3 BACKUP TYPE TO BACKUPSET;
new RMAN configuration parameters:
CONFIGURE DEVICE TYPE DISK PARALLELISM 2 BACKUP TYPE TO BACKUPSET;
new RMAN configuration parameters are successfully stored
```

**Le script.** Une seule option à ajouter, et `checksyntax` pour se relire :

```console
oracle@srv-ora:~$ cat > /home/oracle/rman/dimanche.rman <<'FIN'
RUN {
  SET COMMAND ID TO 'dimanche';
  BACKUP INCREMENTAL LEVEL 0 DATABASE SECTION SIZE 300M
    PLUS ARCHIVELOG DELETE INPUT;
}
DELETE NOPROMPT OBSOLETE;
FIN
oracle@srv-ora:~$ rman checksyntax cmdfile=/home/oracle/rman/dimanche.rman; echo $?
RMAN> RUN {
2>   SET COMMAND ID TO 'dimanche';
3>   BACKUP INCREMENTAL LEVEL 0 DATABASE SECTION SIZE 300M
4>     PLUS ARCHIVELOG DELETE INPUT;
5> }
6> DELETE NOPROMPT OBSOLETE;
7>
The cmdfile has no syntax errors

Recovery Manager complete.
0
```

**Le lancement.** Rien à changer dans l'enveloppe ni dans la crontab, c'est tout l'intérêt de les avoir séparées du fichier de commandes. Pour compter les sections, il suffit de compter les lignes `backing up blocks` du journal :

```console
oracle@srv-ora:~$ /home/oracle/rman/sauvegarde.sh dimanche
oracle@srv-ora:~$ grep -c 'backing up blocks' /home/oracle/logs/dimanche_$(date +%Y%m%d).log
5
```

Cinq sections : trois pour `system01.dbf`, deux pour `sysaux01.dbf`. Et l'enveloppe n'a rien envoyé à `syslog`, puisque RMAN n'a pas échoué. Le tableau de bord le confirme, et donne la durée :

```sqlplus
SQL> SET LINESIZE 120
SQL> COLUMN command_id FORMAT a10
SQL> COLUMN status FORMAT a9
SQL> COLUMN duree FORMAT a8
SQL> COLUMN ecrit FORMAT a8
SQL> SELECT session_key, command_id, status, time_taken_display duree,
  2         output_bytes_display ecrit
  3    FROM v$rman_backup_job_details
  4   WHERE command_id = 'dimanche'
  5   ORDER BY session_key;

SESSION_KEY COMMAND_ID STATUS    DUREE    ECRIT
----------- ---------- --------- -------- --------
        313 dimanche   COMPLETED 00:00:29 1.33G
        347 dimanche   COMPLETED 00:00:17 1.33G
```

29 secondes dimanche dernier, 17 aujourd'hui, pour le même volume. Avec deux canaux au lieu d'un, on est presque deux fois plus rapide : les sections ont bien équilibré le travail.

**La restauration.** `PREVIEW` fait la liste de courses, et `SUMMARY` la rend lisible :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RESTORE DATABASE PREVIEW SUMMARY;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=101 device type=DISK

List of Backups
===============
Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag
------- -- -- - ----------- --------------- ------- ------- ---------- ---
93      B  F  A DISK        05-JAN-27       1       1       NO         BILAN_2026
155     B  0  A DISK        18-JAN-27       3       1       NO         TAG20270118T081946
156     B  0  A DISK        18-JAN-27       1       1       NO         TAG20270118T081946
157     B  0  A DISK        18-JAN-27       1       1       NO         TAG20270118T081946
158     B  0  A DISK        18-JAN-27       2       1       NO         TAG20270118T081946
94      B  A  A DISK        05-JAN-27       1       1       NO         BILAN_2026
102     B  A  A DISK        13-JAN-27       1       1       NO         TAG20270113T171548
104     B  A  A DISK        13-JAN-27       1       1       NO         TAG20270113T171550
106     B  A  A DISK        14-JAN-27       1       1       NO         TAG20270114T023050
108     B  A  A DISK        14-JAN-27       1       1       NO         TAG20270114T023052
110     B  A  A DISK        14-JAN-27       1       1       NO         TAG20270114T081656
112     B  A  A DISK        14-JAN-27       1       1       NO         TAG20270114T081658
114     B  A  A DISK        15-JAN-27       1       1       NO         TAG20270115T023058
116     B  A  A DISK        15-JAN-27       1       1       NO         TAG20270115T023100
118     B  A  A DISK        16-JAN-27       1       1       NO         TAG20270116T023002
120     B  A  A DISK        16-JAN-27       1       1       NO         TAG20270116T023005
122     B  A  A DISK        17-JAN-27       1       1       NO         TAG20270117T023007
124     B  A  A DISK        17-JAN-27       1       1       NO         TAG20270117T023035
126     B  A  A DISK        18-JAN-27       1       1       NO         TAG20270118T023037
128     B  A  A DISK        18-JAN-27       1       1       NO         TAG20270118T023039
154     B  A  A DISK        18-JAN-27       1       1       NO         TAG20270118T081945
159     B  A  A DISK        18-JAN-27       1       1       NO         TAG20270118T082001

recovery will be done up to SCN 1000872
Media recovery start SCN is 1000746
Recovery must be done beyond SCN 1000870 to clear datafile fuzziness
Finished restore at 18-JAN-27
```

On reconnaît les quatre jeux de niveau 0 que nous venons de prendre, dont un de trois pièces et un de deux : ce sont les fichiers coupés en sections. Viennent ensuite les jeux de journaux archivés (`A` dans la colonne `LV`).

La surprise, c'est la première ligne : le jeu 93, étiqueté `BILAN_2026`. Que vient faire là une sauvegarde du 5 janvier ? Elle contient le fichier 6, celui du tablespace en lecture seule. Nos sauvegardes récentes l'ont toutes sauté, puisqu'il n'a pas changé. RMAN sait où trouver le dernier exemplaire, et va le chercher là où il est.

::: remember
Effacer « les vieilles sauvegardes » à la main, avec `rm`, aurait détruit le seul exemplaire utile de ce fichier. C'est pour cela qu'on laisse RMAN faire le ménage.
:::

**L'état des lieux.** Trois commandes :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST EXPIRED BACKUP;
using target database control file instead of recovery catalog
specification does not match any backup in the repository

RMAN> REPORT OBSOLETE;
RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
no obsolete backups found

RMAN> REPORT NEED BACKUP;
RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
Report of files that must be backed up to satisfy 7 days recovery window
File Days  Name
---- ----- -----------------------------------------------------
```

Rien d'expiré, rien d'obsolète, et la liste des fichiers à sauvegarder est vide. Le Refuge peut dormir tranquille.

### Et maintenant ?

Prenez une seconde pour regarder le chemin parcouru. Au début de cette partie, une sauvegarde du Refuge, c'était une commande tapée à la main, dont le résultat restait sur le même disque que la base. Aujourd'hui :

| Ce qui est en place | Chapitre |
|---|---|
| Les sauvegardes sont rangées sur une autre machine | 6, 7 |
| Les journaux archivés sont sauvegardés, puis effacés | 8 |
| Ce qui n'a pas changé n'est pas sauvegardé deux fois | 9 |
| Un niveau 0 le dimanche, un niveau 1 les autres nuits | 11, 14 |
| Sept jours de retour en arrière garantis, le ménage fait seul | 12 |
| Les sauvegardes sont vérifiées | 13 |
| Tout tourne sans vous, et laisse une trace | 14 |
| Le niveau 0 est découpé et réparti sur deux canaux | 15 |

Il ne manque qu'une chose, et c'est la plus importante. Toutes ces sauvegardes, nous ne nous en sommes **jamais servis**. Dans la partie 3, nous allons casser la base du Refuge. Exprès, de toutes les façons possibles. Et la réparer à chaque fois.

::: summary
- Un **canal** est une session qui lit et écrit. **`CONFIGURE DEVICE TYPE DISK PARALLELISM n`** fixe le nombre de canaux que RMAN ouvre de lui-même.
- RMAN répartit les fichiers entre les canaux, du plus gros au plus petit. Chaque canal écrit ses propres jeux, et prend le suivant dès qu'il est libre.
- Une sauvegarde dure aussi longtemps que son canal le plus chargé : un seul gros fichier annule le bénéfice du parallélisme.
- **`SECTION SIZE`** coupe les gros fichiers en sections, que plusieurs canaux se partagent. Un fichier coupé donne **un jeu de plusieurs pièces**, inséparables.
- Dans les vues : `MULTI_SECTION` et `PIECES` dans **`V$BACKUP_SET`**, `SECTION_SIZE` (en blocs) dans **`V$BACKUP_DATAFILE`**, `PIECE#` dans **`V$BACKUP_PIECE`**.
- `RECID` suit l'ordre de **fin** des jeux, `SET_COUNT` l'ordre de **début**.
- **`V$SESSION_LONGOPS`** montre l'avancement d'une sauvegarde (`SOFAR`, `TOTALWORK`, `TIME_REMAINING`), et `V$SESSION.CLIENT_INFO` relie une session à son canal.
- Un canal qui ne peut pas écrire est désactivé, et son travail est repris par un autre : cherchez `disabled` dans les journaux.
- **`RATE`** ralentit volontairement un canal, pour laisser respirer la base.
- Plus de canaux ne veut pas dire plus vite : on ajoute, on **mesure**, on s'arrête quand la durée ne baisse plus.
:::
