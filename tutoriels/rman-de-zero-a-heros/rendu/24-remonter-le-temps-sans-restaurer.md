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

```sqlplus
SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3312      34280.5

SQL> SELECT COUNT(*) FROM refuge.adoptions;

  COUNT(*)
----------
         6
```

Bernard trouve que les tout petits dons encombrent les listes. Il « fait le tri » :

```sqlplus
SQL> DELETE FROM refuge.dons WHERE montant <= 5;

300 rows deleted.

SQL> COMMIT;

Commit complete.
```

Voilà les pièces de la kermesse envolées. Vous êtes prévenu dix minutes plus tard. Faut-il sortir RMAN ? Regardez plutôt ceci :

```sqlplus
SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3012      32780.5

SQL> SELECT COUNT(*), SUM(montant)
  2    FROM refuge.dons AS OF TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3312      34280.5
```

La première requête montre la table d'aujourd'hui. La seconde montre la table **telle qu'elle était il y a un quart d'heure**. Rien n'a été restauré : nous avons seulement ajouté `AS OF TIMESTAMP`, « tel qu'au moment de ».

::: question
Mais d'où sort-il ces lignes, puisqu'elles sont supprimées et validées ?
:::

Du tablespace `UNDO`. Avant de modifier une ligne, Oracle en note toujours l'ancienne valeur, pour pouvoir répondre à un `ROLLBACK`. Après le `COMMIT`, ces notes ne sont pas effacées tout de suite : elles attendent que quelqu'un ait besoin de la place. Tant qu'elles sont là, on peut relire le passé.

Il existe même une commande pour remettre la table entière à son état d'avant, `FLASHBACK TABLE`. Essayons :

```sqlplus
SQL> FLASHBACK TABLE refuge.dons
  2    TO TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE;
FLASHBACK TABLE refuge.dons
                       *
ERROR at line 1:
ORA-08189: cannot flashback the table because row movement is not enabled
```

*Row movement is not enabled*. Pour reculer, Oracle supprime et réinsère des lignes, qui changent donc de place. Il exige que la table l'autorise, et par défaut elle ne l'autorise pas. Qu'à cela ne tienne : puisque nous savons **lire** le passé, il suffit de le **recopier**.

```sqlplus
SQL> INSERT INTO refuge.dons
  2    SELECT * FROM refuge.dons AS OF TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE
  3     WHERE montant <= 5;

300 rows created.

SQL> COMMIT;

Commit complete.

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3312      34280.5
```

Les 3312 dons sont de retour. Pas une seconde d'arrêt, et les dons arrivés entre-temps, s'il y en avait eu, seraient toujours là.

::: question
Pourquoi ne pas avoir simplement autorisé le déplacement des lignes, puis relancé `FLASHBACK TABLE` ?
:::

Parce que cela ne marche pas. Voyez vous-même :

```sqlplus
SQL> ALTER TABLE refuge.dons ENABLE ROW MOVEMENT;

Table altered.

SQL> FLASHBACK TABLE refuge.dons
  2    TO TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE;
FLASHBACK TABLE refuge.dons
                       *
ERROR at line 1:
ORA-01466: unable to read data - table definition has changed
```

`ALTER TABLE` a modifié la définition de la table, et `FLASHBACK TABLE` ne sait pas franchir un tel changement. L'autorisation se donne donc **avant** l'accident. C'est chose faite pour la prochaine fois.

#### La corbeille

Et une table supprimée ? Bernard, décidément en forme :

```sqlplus
SQL> DROP TABLE refuge.adoptions;

Table dropped.

SQL> COLUMN original_name FORMAT a14
SQL> COLUMN object_name FORMAT a32
SQL> COLUMN type FORMAT a6
SQL> SELECT original_name, object_name, type
  2    FROM dba_recyclebin WHERE owner = 'REFUGE';

ORIGINAL_NAME  OBJECT_NAME                      TYPE
-------------- -------------------------------- ------
ADOPTIONS      BIN$OanJ5mBU7zSzKubSWo21TF==$0   TABLE
SYS_C010054    BIN$7VTYH3KvHW5bHjX8Gidd48==$0   INDEX
```

Comme sur votre bureau, `DROP TABLE` ne détruit pas : il range dans une **corbeille**, sous un nom barbare qui commence par `BIN$`. On l'en ressort ainsi :

```sqlplus
SQL> FLASHBACK TABLE refuge.adoptions TO BEFORE DROP;

Flashback complete.

SQL> SELECT COUNT(*) FROM refuge.adoptions;

  COUNT(*)
----------
         6
```

::: warning
Un `DROP TABLE … PURGE` ne passe pas par la corbeille, pas plus que `TRUNCATE`. Et la corbeille se vide toute seule quand le tablespace manque de place. Quant aux notes d'`UNDO`, elles se comptent en minutes ou en heures, pas en jours. Ces petites machines sont faites pour les erreurs que l'on remarque **vite**.
:::

### Le jour de la migration

Passons à plus gros. L'éditeur du logiciel du Refuge livre sa version 4, avec un script qui modifie plusieurs tables à la fois. Il assure l'avoir testé. Vous n'êtes pas obligé de le croire.

Au chapitre 19, nous avions posé un point de restauration, simple marque-page. Il donnait un nom à un instant, mais il fallait quand même tout restaurer pour y revenir. Cette fois, nous allons demander à Oracle de garder **de quoi reculer**. Ces informations iront dans la zone de récupération rapide. Voyons d'abord ce qu'elle contient :

```sqlplus
SQL> SHOW PARAMETER db_recovery_file

NAME                                 TYPE        VALUE
------------------------------------ ----------- ------------------------------
db_recovery_file_dest                string      /u01/app/oracle/fast_recovery_
                                                 area
db_recovery_file_dest_size           big integer 4G
SQL> SELECT space_limit/1048576 AS limite_mo, space_used/1048576 AS utilise_mo,
  2         number_of_files AS fichiers
  3    FROM v$recovery_file_dest;

 LIMITE_MO UTILISE_MO   FICHIERS
---------- ---------- ----------
      4096          0          0
```

La vue **`V$RECOVERY_FILE_DEST`** donne le total : 4 Go autorisés, rien d'occupé, puisque nos sauvegardes partent dans `/sauvegardes`. Posons notre point :

```sqlplus
SQL> CREATE RESTORE POINT avant_migration GUARANTEE FLASHBACK DATABASE;

Restore point created.
```

Tout est dans les trois derniers mots, `GUARANTEE FLASHBACK DATABASE`. C'est un point de restauration **garanti** :

```sqlplus
SQL> COLUMN name FORMAT a16
SQL> SELECT name, scn, guarantee_flashback_database AS garanti,
  2         storage_size/1048576 AS mo
  3    FROM v$restore_point;

NAME                    SCN GAR         MO
---------------- ---------- --- ----------
AVANT_MIGRATION     1001224 YES        200
AVANT_MENAGE        1000989 NO           0

SQL> SELECT flashback_on FROM v$database;

FLASHBACK_ON
------------------
RESTORE POINT ONLY
```

Comparez les deux lignes. `AVANT_MENAGE`, celui du chapitre 19, n'occupe rien : un nom et un numéro. `AVANT_MIGRATION` a déjà réservé 200 Mo. Et la base affiche `RESTORE POINT ONLY` : elle enregistre de quoi reculer, mais seulement jusqu'à ses points garantis.

Sur le disque, cela donne un nouveau type de fichier, le **journal de flashback** :

```console
oracle@srv-ora:~$ ls -lh /u01/app/oracle/fast_recovery_area/ORCL/flashback
total 201M
-rw-r----- 1 oracle oinstall 201M Jan 19 08:43 o1_mf_ge4mflir_.flb
```

```sqlplus
SQL> SELECT space_limit/1048576 AS limite_mo, space_used/1048576 AS utilise_mo,
  2         number_of_files AS fichiers
  3    FROM v$recovery_file_dest;

 LIMITE_MO UTILISE_MO   FICHIERS
---------- ---------- ----------
      4096        200          1

SQL> SELECT file_type, percent_space_used, number_of_files
  2    FROM v$recovery_area_usage
  3   WHERE number_of_files > 0;

FILE_TYPE               PERCENT_SPACE_USED NUMBER_OF_FILES
----------------------- ------------------ ---------------
FLASHBACK LOG                         4.88               1
```

La seconde vue, **`V$RECOVERY_AREA_USAGE`**, dit **qui** occupe la place : ici les `FLASHBACK LOG`, pour 4,88 % de la zone.

::: info
Ne confondez pas les deux sortes de journaux. Un journal de **reprise** (*redo*) contient ce qu'il faut pour **refaire** les modifications : il fait avancer. Un journal de **flashback** contient d'anciennes images des blocs, de quoi les **défaire** : il fait reculer.
:::

Nous sommes parés. Voici le fameux script :

```console
oracle@srv-ora:~$ cat > /home/oracle/migration_v4.sql <<'FIN'
ALTER TABLE refuge.dons ADD (devise VARCHAR2(3) DEFAULT 'EUR');
UPDATE refuge.dons SET montant = TRUNC(montant);
CREATE TABLE refuge.recus (recu_id NUMBER PRIMARY KEY, don_id NUMBER);
DROP TABLE refuge.adoptions PURGE;
COMMIT;
EXIT
FIN
oracle@srv-ora:~$ sqlplus -s / as sysdba @/home/oracle/migration_v4.sql
Table altered.

3312 rows updated.

Table created.

Table dropped.

Commit complete.
```

Aucune erreur. La vie reprend, et un don arrive :

```sqlplus
SQL> INSERT INTO refuge.dons (don_id, donateur, montant, jour)
  2    VALUES (9009, 'Garage Morel', 150, DATE '2027-01-19');

1 row created.

SQL> COMMIT;

Commit complete.
```

Puis quelqu'un ouvre la liste des adoptions :

```sqlplus
SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3313        34430

SQL> SELECT COUNT(*) FROM refuge.adoptions;
SELECT COUNT(*) FROM refuge.adoptions
                            *
ERROR at line 1:
ORA-00942: table or view does not exist
```

Les centimes des dons ont été coupés, et la table des adoptions a disparu, avec `PURGE`, donc sans passer par la corbeille. Deux tables abîmées, une troisième créée, une colonne en plus : réparer cela morceau par morceau serait un cauchemar.

### Le grand saut en arrière

`FLASHBACK DATABASE` recule **toute** la base. Elle doit être montée, pas ouverte :

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP MOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
SQL> FLASHBACK DATABASE TO RESTORE POINT avant_migration;

Flashback complete.
```

*Flashback complete*. Aucun `RESTORE`, aucune pièce de sauvegarde lue. Ouvrons :

```sqlplus
SQL> ALTER DATABASE OPEN;
ALTER DATABASE OPEN
*
ERROR at line 1:
ORA-01589: must use RESETLOGS or NORESETLOGS option for database open
```

Vous connaissez cette réponse : comme au chapitre 19, nous avons quitté le cours de l'histoire, et il faudra un `RESETLOGS`. Mais `RESETLOGS` est définitif, et nous voudrions d'abord vérifier. C'est là que Flashback devient très agréable :

```sqlplus
SQL> ALTER DATABASE OPEN READ ONLY;

Database altered.

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3312      34280.5

SQL> SELECT COUNT(*) FROM refuge.adoptions;

  COUNT(*)
----------
         6

SQL> SELECT * FROM refuge.dons WHERE don_id = 9009;

no rows selected
```

`OPEN READ ONLY` : on entre dans le passé en visiteur, sans rien toucher. Les chiffres du matin sont là, centimes compris, et les six adoptions aussi. En revanche, pas de don numéro 9009.

::: question
Aïe, le Garage Morel ! Il est arrivé après la migration. Il est perdu ?
:::

Pas encore. Tant que nous n'avons pas fait `RESETLOGS`, le voyage est à **double sens**. Les journaux de reprise n'ont pas bougé : il suffit de les rejouer jusqu'au bout pour revenir au présent.

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP MOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
SQL> RECOVER DATABASE;
Media recovery complete.
SQL> ALTER DATABASE OPEN;

Database altered.

SQL> SELECT * FROM refuge.dons WHERE don_id = 9009;

    DON_ID DONATEUR                     MONTANT JOUR      DEV
---------- ------------------------- ---------- --------- ---
      9009 Garage Morel                     150 19-JAN-27 EUR
```

Nous voici de nouveau **après** la migration, avec ses dégâts, mais aussi avec le don : 150 euros, le 19 janvier. On le note sur un papier. Dans la vraie vie, on exporterait toutes les lignes arrivées depuis.

Maintenant, on repart, et cette fois pour de bon. On monte la base :

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP MOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
```

Et on recule. RMAN connaît la même commande que SQL\*Plus, avec exactement la même syntaxe :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> FLASHBACK DATABASE TO RESTORE POINT avant_migration;
Starting flashback at 19-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=907 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=908 device type=DISK
starting media recovery
media recovery complete, elapsed time: 00:00:01
Finished flashback at 19-JAN-27

RMAN> ALTER DATABASE OPEN RESETLOGS;
Statement processed
```

On ressaisit le don, et on contrôle :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9009, 'Garage Morel', 150, DATE '2027-01-19');

1 row created.

SQL> COMMIT;

Commit complete.

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3313      34430.5

SQL> SELECT COUNT(*) FROM refuge.adoptions;

  COUNT(*)
----------
         6
```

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

```sqlplus
SQL> DROP RESTORE POINT avant_migration;

Restore point dropped.

SQL> SELECT flashback_on FROM v$database;

FLASHBACK_ON
------------------
NO
```

```console
oracle@srv-ora:~$ ls -lh /u01/app/oracle/fast_recovery_area/ORCL/flashback
total 0
```

La place est rendue immédiatement.

### Un rétroviseur permanent

Un point garanti sert quand on **sait** qu'on va prendre un risque. Et les accidents imprévus ? On peut demander à la base d'enregistrer en permanence de quoi reculer :

```sqlplus
SQL> ALTER DATABASE FLASHBACK ON;

Database altered.

SQL> SHOW PARAMETER db_flashback_retention_target

NAME                                 TYPE        VALUE
------------------------------------ ----------- ------------------------------
db_flashback_retention_target        integer     1440
SQL> SELECT flashback_on FROM v$database;

FLASHBACK_ON
------------------
YES
```

Il faut être en mode `ARCHIVELOG`, et avoir une zone de récupération rapide. Le paramètre `DB_FLASHBACK_RETENTION_TARGET` dit jusqu'où l'on aimerait pouvoir reculer, en minutes : 1440, soit une journée. Trois heures plus tard, voyons où nous en sommes :

```sqlplus
SQL> SELECT TO_CHAR(oldest_flashback_time, 'DD/MM HH24:MI') AS depuis,
  2         retention_target, flashback_size/1048576 AS mo
  3    FROM v$flashback_database_log;

DEPUIS      RETENTION_TARGET         MO
----------- ---------------- ----------
19/01 09:24             1440        200
```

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

```sqlplus
SQL> UPDATE refuge.adoptions SET adoptant_id = 1;

6 rows updated.

SQL> DELETE FROM refuge.soins;

1 row deleted.

SQL> UPDATE refuge.dons SET donateur = 'ANONYME';

3313 rows updated.

SQL> COMMIT;

Commit complete.
```

3. Avec RMAN, essayez d'abord de remonter de trois jours. Que se passe-t-il, et pourquoi ?
4. Revenez à `avant_import`, et vérifiez.
5. Faites le ménage dans les points de restauration.

#### Correction

Un point ordinaire suffit. La base enregistre déjà de quoi reculer d'une journée, et l'import aura lieu dans l'heure :

```sqlplus
SQL> CREATE RESTORE POINT avant_import;

Restore point created.
```

Après l'import, on monte la base, puis on tente trois jours en arrière :

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP MOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
```

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> FLASHBACK DATABASE TO TIME 'SYSDATE-3';
Starting flashback at 19-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=931 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=932 device type=DISK

RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of flashback command at 01/19/2027 12:54:13
RMAN-06796: Not enough flashback database log data to do FLASHBACK.
```

`Not enough flashback database log data`. Flashback n'est activé que depuis ce matin : au-delà, il n'y a pas de journaux, donc pas de voyage. Il faudrait passer par une sauvegarde. RMAN s'en est aperçu avant de toucher à quoi que ce soit, nous pouvons donc enchaîner :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> FLASHBACK DATABASE TO RESTORE POINT avant_import;
Starting flashback at 19-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=935 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=936 device type=DISK
starting media recovery
media recovery complete, elapsed time: 00:00:01
Finished flashback at 19-JAN-27

RMAN> ALTER DATABASE OPEN RESETLOGS;
Statement processed
```

```sqlplus
SQL> SELECT COUNT(DISTINCT adoptant_id) AS adoptants FROM refuge.adoptions;

 ADOPTANTS
----------
         4

SQL> SELECT COUNT(*) AS anonymes FROM refuge.dons WHERE donateur = 'ANONYME';

  ANONYMES
----------
         0
```

Plus aucun donateur anonyme, et chaque animal a retrouvé sa famille. Pour les points de restauration, RMAN en donne aussi la liste :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST RESTORE POINT ALL;
using target database control file instead of recovery catalog
SCN              RSP Time  Type       Time      Name
---------------- --------- ---------- --------- ----
1000989                               18-JAN-27 AVANT_MENAGE
1001265                               19-JAN-27 AVANT_IMPORT
```

Tiens, `AVANT_MENAGE` était toujours là. Il ne coûte rien, mais il ne sert plus à rien non plus. Un repère que l'on garde sans savoir pourquoi finit toujours par tromper quelqu'un :

```sqlplus
SQL> DROP RESTORE POINT avant_menage;

Restore point dropped.

SQL> DROP RESTORE POINT avant_import;

Restore point dropped.

SQL> SELECT COUNT(*) FROM v$restore_point;

  COUNT(*)
----------
         0
```

Et comme après tout `RESETLOGS`, la journée se termine par une sauvegarde :

```rman
oracle@srv-ora:~$ rman target /
[... 1 ligne omise ...]

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
[... 68 lignes omises ...]
Starting Control File and SPFILE Autobackup at 19-JAN-27
piece handle=/sauvegardes/c-1603570525-20270119-08 comment=NONE
Finished Control File and SPFILE Autobackup at 19-JAN-27
```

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
