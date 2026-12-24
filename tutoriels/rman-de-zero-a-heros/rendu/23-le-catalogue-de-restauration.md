# Partie 4 : Vers l'héroïsme {.part}

::: part-intro
Vous savez sauvegarder, et vous savez restaurer. Franchement, beaucoup de gens dont c'est le métier s'arrêtent là. Il reste pourtant une marche, celle qui sépare « je sais réparer » de « il n'y a presque rien à réparer ». Dans cette dernière partie, RMAN va se doter d'une mémoire à l'épreuve des catastrophes, la base va apprendre à remonter le temps sans restaurer quoi que ce soit, nous allons la cloner, et `srv-secours` va enfin quitter son coin de rack pour devenir la doublure de `srv-ora`.

Nous quittons aussi le confort d'une seule machine : à partir de maintenant, plusieurs bases se parlent à travers le réseau. Gardez toujours un œil sur le nom du serveur affiché dans l'invite.
:::

## Une mémoire de rechange : le catalogue

Au chapitre 20, nous avons perdu le fichier de contrôle, et RMAN avec lui a tout oublié : la liste des sauvegardes, les réglages, jusqu'au nom de la base. Nous nous en sommes sortis avec un DBID noté sur un post-it et un nom de fichier bien choisi. Avouez que pour un refuge entier, c'est un peu léger.

Et si RMAN tenait un **deuxième carnet**, rangé dans une autre maison ?

### Trois trous de mémoire

Le fichier de contrôle est un bon carnet, mais il a trois défauts. Le premier se lit ici :

```sqlplus
SQL> SHOW PARAMETER control_file_record_keep_time

NAME                                 TYPE        VALUE
------------------------------------ ----------- ------------------------------
control_file_record_keep_time        integer     7
SQL> SELECT type, records_total, records_used
  2    FROM v$controlfile_record_section
  3   WHERE type IN ('ARCHIVED LOG', 'BACKUP SET', 'RMAN STATUS');

TYPE                         RECORDS_TOTAL RECORDS_USED
---------------------------- ------------- ------------
ARCHIVED LOG                           280           60
BACKUP SET                            1700          128
RMAN STATUS                           1410          531
```

280 emplacements pour les journaux archivés, pas un de plus. Quand le tiroir est plein, Oracle réutilise la fiche la plus ancienne dès qu'elle a dépassé 7 jours, ou il agrandit le tiroir si elles sont toutes plus jeunes. Une sauvegarde d'il y a un an ? Le fichier existe peut-être encore sur `/sauvegardes`, mais plus personne ne sait ce qu'il contient.

Le deuxième, nous l'avons payé : ce carnet est **dans la maison qui brûle**. Le troisième ne se voit pas encore au Refuge : il ne connaît **qu'une seule base**. L'administrateur qui en a quarante doit consulter quarante carnets.

Oracle a prévu une solution, le **catalogue de restauration** (*recovery catalog*). C'est un ensemble de tables, tout ce qu'il y a de plus ordinaire, rangées dans une **autre base Oracle**. RMAN y recopie ce que dit le fichier de contrôle. Rien ne s'y recycle, rien n'y brûle en même temps que la base, et on peut y inscrire autant de bases que l'on veut.

::: question
Alors le fichier de contrôle ne sert plus à rien ?
:::

Si ! C'est toujours lui l'original. RMAN continue d'y écrire, avec ou sans catalogue. Le catalogue n'en est qu'une **copie**, qui a une bien meilleure mémoire.

### Où le mettre ?

Réfléchissez une seconde à la seule règle qui compte ici, vous l'avez déjà appliquée aux sauvegardes au chapitre 6.

Tout juste : **pas sur `srv-ora`**. Un catalogue rangé dans la base qu'il protège disparaît avec elle. Nous allons l'installer sur `srv-sauv`, où une instance Oracle attend sans rien faire.

Une formalité d'abord. Au chapitre 12, nous avons avancé l'horloge de `srv-ora` de quinze jours, puis de huit. `srv-sauv`, lui, n'a pas suivi. Deux machines qui se racontent des histoires de dates doivent être d'accord sur la date, alors on le recale, en `root` **sur `srv-sauv`** :

```console
root@srv-sauv:~# date
Sat Dec 26 19:07:19 UTC 2026
root@srv-sauv:~# date -s '+23 days'
Mon Jan 18 19:07:19 UTC 2027
```

::: info
Dans la vraie vie, on ne règle pas les horloges à la main : un service comme `chrony` les tient synchronisées. Une base et son catalogue qui vivent à des heures différentes donnent des `REPORT` et des `SET UNTIL TIME` incompréhensibles.
:::

Regardons l'instance de `srv-sauv` :

```sqlplus
SQL> SELECT name, dbid, open_mode FROM v$database;

NAME            DBID OPEN_MODE
--------- ---------- --------------------
ORCL      2256424894 READ WRITE
```

Attention au piège : elle s'appelle **`ORCL`, elle aussi**. Comment les distinguer ? Par le DBID, évidemment. Celui du Refuge est 1603570525, celui-ci n'a rien à voir. Vous comprenez maintenant pourquoi RMAN préfère ce numéro au nom.

### Le construire, en trois temps

#### Un propriétaire

Le catalogue appartient à un utilisateur. On lui donne un tablespace à lui, un quota, et un rôle fait exprès, `RECOVERY_CATALOG_OWNER`. Toujours sur `srv-sauv` :

```sqlplus
SQL> CREATE TABLESPACE rcat_data
  2    DATAFILE '/u01/app/oracle/oradata/ORCL/rcat01.dbf' SIZE 50M AUTOEXTEND ON;

Tablespace created.

SQL> CREATE USER rcat IDENTIFIED BY Coffre2027
  2    DEFAULT TABLESPACE rcat_data
  3    QUOTA UNLIMITED ON rcat_data;

User created.

SQL> GRANT recovery_catalog_owner TO rcat;

Grant succeeded.
```

::: warning
N'installez jamais le catalogue chez `SYS`, ni dans le tablespace `SYSTEM`. Il a besoin d'un propriétaire bien à lui, qu'on puisse sauvegarder, déplacer ou supprimer sans toucher au reste.
:::

#### Une adresse

Retour sur `srv-ora`. Pour joindre une base à travers le réseau, on lui donne un petit nom dans le fichier `tnsnames.ora`, et `tnsping` vérifie que quelqu'un répond à cette adresse :

```console
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ cd
oracle@srv-ora:~$ cat >> $ORACLE_HOME/network/admin/tnsnames.ora <<'FIN'
CATALOGUE =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = srv-sauv)(PORT = 1521))
    (CONNECT_DATA = (SERVICE_NAME = ORCL))
  )
FIN
oracle@srv-ora:~$ tnsping catalogue | tail -1
OK (0 msec)
```

`HOST` est la machine, `PORT` celui de l'écouteur (*listener*), `SERVICE_NAME` la base que l'on veut derrière cet écouteur. Dorénavant, `catalogue` désigne tout cela d'un seul mot.

#### Les tables

RMAN sait se connecter à deux bases en même temps : la **cible**, celle que l'on protège, et le **catalogue**. Essayons :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> LIST BACKUP SUMMARY;
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of list command at 01/18/2027 19:07:19
RMAN-06428: recovery catalog is not installed
```

La connexion réussit, mais l'étagère est vide : `recovery catalog is not installed`. On la remplit d'un mot, `CREATE CATALOG` :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> CREATE CATALOG;
recovery catalog created
```

::: info
On peut aussi donner les deux connexions au lancement : `rman target / catalog rcat/…@catalogue`. C'est pratique dans un script, mais le mot de passe apparaît alors dans la liste des processus (`ps`), que tout le monde peut lire. Au clavier, préférez `CONNECT CATALOG`.
:::

### Présenter la base

Le catalogue existe. Que sait-il ?

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> LIST BACKUP SUMMARY;
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of list command at 01/18/2027 19:07:19
RMAN-06004: Oracle error from recovery catalog database: RMAN-20001: target database not found in recovery catalog
```

`target database not found in recovery catalog`. C'est poli, mais ferme : « nous n'avons pas été présentés ». Et tant que ce n'est pas fait, RMAN refuse de travailler. Même un `BACKUP` échouerait. Faisons les présentations :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> REGISTER DATABASE;
database registered in recovery catalog
starting full resync of recovery catalog
full resync complete
```

`REGISTER DATABASE` ne se tape **qu'une fois** par base. La ligne importante est la suivante : `starting full resync`. RMAN vient de lire tout le fichier de contrôle et de le recopier. Est-ce qu'il a tout pris ? Allons vérifier de nos yeux, avec un simple SQL*Plus, directement dans le catalogue :

```console
oracle@srv-ora:~$ sqlplus -s rcat/Coffre2027@catalogue <<'FIN'
SELECT db_key, dbid, name FROM rc_database;
SELECT COUNT(*) FROM rc_backup_set;
FIN
    DB_KEY       DBID NAME
---------- ---------- --------
         1 1603570525 ORCL

  COUNT(*)
----------
       128
```

Et du côté de l'original :

```sqlplus
SQL> SELECT COUNT(*) FROM v$backup_set;

  COUNT(*)
----------
       128
```

Le compte est bon. Vous remarquez les noms ? `V$BACKUP_SET` d'un côté, `RC_BACKUP_SET` de l'autre. Presque toutes les vues que nous avons croisées depuis le chapitre 5 ont leur jumelle dans le catalogue, il suffit de changer le préfixe :

| Dans la cible | Dans le catalogue | On y trouve |
|---|---|---|
| `V$DATABASE` | `RC_DATABASE` | les bases inscrites |
| `V$DATABASE_INCARNATION` | `RC_DATABASE_INCARNATION` | leurs incarnations |
| `V$DATAFILE`, `V$TABLESPACE` | `RC_DATAFILE`, `RC_TABLESPACE` | leur carte, **avec son passé** |
| `V$BACKUP_SET`, `V$BACKUP_PIECE` | `RC_BACKUP_SET`, `RC_BACKUP_PIECE` | les jeux et les pièces |
| `V$BACKUP_DATAFILE` | `RC_BACKUP_DATAFILE` | quel fichier dans quel jeu |
| `V$DATAFILE_COPY` | `RC_DATAFILE_COPY` | les copies image |
| `V$ARCHIVED_LOG`, `V$BACKUP_REDOLOG` | `RC_ARCHIVED_LOG`, `RC_BACKUP_REDOLOG` | les journaux archivés et leurs sauvegardes |
| `V$RMAN_CONFIGURATION` | `RC_RMAN_CONFIGURATION` | les réglages de `CONFIGURE` |
| `V$RMAN_STATUS`, `V$RMAN_BACKUP_JOB_DETAILS` | `RC_RMAN_STATUS`, `RC_RMAN_BACKUP_JOB_DETAILS` | l'histoire des travaux |
| *(rien)* | `RC_RESYNC` | les recopies du fichier de contrôle |
| *(rien)* | `RC_STORED_SCRIPT`, `RC_STORED_SCRIPT_LINE` | les scripts, nous y arrivons |

::: remember
Une vue `V$` parle de **sa** base, et se tait quand la base n'est pas montée. Une vue `RC_` parle de **toutes** les bases inscrites, et répond même quand elles sont en cendres. Pensez à filtrer sur `DB_NAME` ou `DB_KEY` quand il y en a plusieurs.
:::

### Garder les deux carnets d'accord

Le Refuge manque de place pour ses fiches. Ajoutons un fichier à son tablespace, depuis RMAN, catalogue ouvert :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> ALTER TABLESPACE refuge_data
2>   ADD DATAFILE '/u01/app/oracle/oradata/ORCL/refuge02.dbf' SIZE 20M;
Statement processed
starting full resync of recovery catalog
full resync complete
```

RMAN a remarqué que la **structure** de la base venait de changer, et il a recopié la nouvelle carte sans qu'on le lui demande. Et l'ancienne carte, est-elle perdue ? C'est là que le catalogue commence à épater :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> REPORT SCHEMA AT TIME 'SYSDATE-1/24';
Report of database schema for database with db_unique_name ORCL

List of Permanent Datafiles
===========================
File Size(MB) Tablespace           RB segs Datafile Name
---- -------- -------------------- ------- ------------------------
1    800      SYSTEM               YES     /u01/app/oracle/oradata/ORCL/system01.dbf
2    550      SYSAUX               NO      /u01/app/oracle/oradata/ORCL/sysaux01.dbf
3    200      UNDOTBS1             YES     /u01/app/oracle/oradata/ORCL/undotbs01.dbf
4    100      USERS                NO      /u01/app/oracle/oradata/ORCL/users01.dbf
5    50       REFUGE_DATA          NO      /u01/app/oracle/oradata/ORCL/refuge01.dbf
6    20       REFUGE_ARCHIVES      NO      /u01/app/oracle/oradata/ORCL/archives01.dbf
7    30       REFUGE_PHOTOS        NO      /u02/oradata/ORCL/photos01.dbf
8    20       REFUGE_SOINS         NO      /u01/app/oracle/oradata/ORCL/soins01.dbf

List of Temporary Files
=======================
File Size(MB) Tablespace           Maxsize(MB) Tempfile Name
---- -------- -------------------- ----------- --------------------
1    100      TEMP                 32767       /u01/app/oracle/oradata/ORCL/temp01.dbf
```

Voilà la base **telle qu'elle était il y a une heure**, sans `refuge02.dbf`. Le fichier de contrôle ne connaît que le présent ; il serait bien incapable de répondre. Le jour où vous devrez restaurer la base d'avant une migration, cette commande vous dira quels fichiers elle avait.

Mais que se passe-t-il si on oublie de se connecter au catalogue ?

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATAFILE 9 TAG 'SANS_TEMOIN';
Starting backup at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=831 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=832 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00009 name=/u01/app/oracle/oradata/ORCL/refuge02.dbf
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
channel ORA_DISK_1: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_745csecj_1_1.bkp tag=SANS_TEMOIN comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-1a comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

Relisez la phrase que RMAN nous répète depuis le chapitre 5 : `using target database control file instead of recovery catalog`. Vous en comprenez enfin chaque mot. La sauvegarde est parfaitement valable, seulement le catalogue n'en a pas été témoin :

```console
oracle@srv-ora:~$ sqlplus -s rcat/Coffre2027@catalogue <<'FIN'
SELECT bs_key, tag FROM rc_backup_piece WHERE tag = 'SANS_TEMOIN';
FIN
no rows selected
```

Pas de panique : l'original, lui, a tout noté. On demande une recopie, une **resynchronisation** :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> RESYNC CATALOG;
starting full resync of recovery catalog
full resync complete
```

```console
oracle@srv-ora:~$ sqlplus -s rcat/Coffre2027@catalogue <<'FIN'
SELECT bs_key, tag FROM rc_backup_piece WHERE tag = 'SANS_TEMOIN';
FIN
    BS_KEY TAG
---------- --------------------------------
      1143 SANS_TEMOIN
```

::: remember
- `BACKUP`, `DELETE`, `CROSSCHECK`… **avec** le catalogue le mettent à jour tout seuls.
- Ce qui s'est fait **sans** lui le rejoint au prochain passage de RMAN avec catalogue, ou tout de suite avec `RESYNC CATALOG`.
- Il faut resynchroniser **avant** que le fichier de contrôle ne recycle ses fiches. Une fois par jour, c'est très bien.
:::

### Ce que l'on gagne

#### Des scripts rangés avec les sauvegardes

Au chapitre 14, nous avons écrit `nuit.rman`, un fichier sur le disque de `srv-ora`. Vous voyez venir le problème : si le serveur brûle, le script brûle aussi. Le catalogue peut le garder :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> CREATE SCRIPT nuit COMMENT 'incrementale puis menage'
2> {
3>   SET COMMAND ID TO 'nuit';
4>   BACKUP INCREMENTAL LEVEL 1 DATABASE PLUS ARCHIVELOG DELETE INPUT;
5>   DELETE NOPROMPT OBSOLETE;
6> }
created script nuit

RMAN> LIST SCRIPT NAMES;
List of Stored Scripts in Recovery Catalog

    Scripts of Target Database ORCL

       Script Name
       Description
       -----------------------------------------------------------------------
       nuit
       incrementale puis menage
```

Et n'importe quelle session connectée au catalogue peut le lancer :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> RUN { EXECUTE SCRIPT nuit; }
executing script: nuit

executing command: SET COMMAND ID

Starting backup at 18-JAN-27
[... 29 lignes omises ...]
Finished backup at 18-JAN-27

Starting backup at 18-JAN-27
[... 37 lignes omises ...]
Finished backup at 18-JAN-27

Starting backup at 18-JAN-27
[... 12 lignes omises ...]
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
[... 1 ligne omise ...]
Finished Control File and SPFILE Autobackup at 18-JAN-27

[... 4 lignes omises ...]
no obsolete backups found
```

`PRINT SCRIPT nuit` le relit, `REPLACE SCRIPT` le remplace, `DELETE SCRIPT` l'efface. Un script créé avec `CREATE GLOBAL SCRIPT` est commun à toutes les bases du catalogue.

#### Des sauvegardes éternelles

Au chapitre 12, RMAN avait refusé notre `KEEP FOREVER`. Le notaire du Refuge, lui, insiste : il veut la base telle qu'elle est le jour de la donation Lavande, **pour toujours**. Maintenant, c'est possible, puisqu'il existe un carnet dont les pages ne se recyclent jamais :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> BACKUP DATABASE TAG 'NOTAIRE' KEEP FOREVER;
Starting backup at 18-JAN-27
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=843 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=844 device type=DISK
backup will never be obsolete
archived logs required to recover from this backup will be backed up
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
input datafile file number=00007 name=/u02/oradata/ORCL/photos01.dbf
input datafile file number=00009 name=/u01/app/oracle/oradata/ORCL/refuge02.dbf
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
[... 44 lignes omises ...]
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
channel ORA_DISK_1: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_7i5csedr_1_1.bkp tag=NOTAIRE comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-1c comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

`backup will never be obsolete` : voilà une phrase qu'on n'avait pas encore lue. Et le catalogue les connaît toutes, avec leur date de fin quand il y en a une :

```console
oracle@srv-ora:~$ sqlplus -s rcat/Coffre2027@catalogue <<'FIN'
COLUMN tag FORMAT a12
SELECT p.tag, COUNT(*) AS jeux, MAX(s.keep_until) AS garder_jusque
  FROM rc_backup_set s
  JOIN rc_backup_piece p ON p.bs_key = s.bs_key
 WHERE s.keep = 'YES'
 GROUP BY p.tag
 ORDER BY p.tag;
FIN
TAG                JEUX GARDER_JU
------------ ---------- ---------
BILAN_2026            4 05-JAN-28
NOTAIRE               5
```

#### Perdre la mémoire, et s'en moquer

Rejouons la catastrophe du chapitre 20. Un don arrive :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9008, 'Ecole des Tilleuls', 60, DATE '2027-01-18');

1 row created.

SQL> COMMIT;

Commit complete.
```

Et Bernard, qui avait juré qu'on ne l'y reprendrait plus, fait un peu de place :

```console
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/control01.ctl /u02/oradata/ORCL/control02.ctl
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL/*.ctl
ls: cannot access '/u01/app/oracle/oradata/ORCL/*.ctl': No such file or directory
```

```sqlplus
SQL> SHUTDOWN ABORT
ORACLE instance shut down.
```

Sans catalogue, c'est l'amnésie, exactement comme la dernière fois :

```rman
oracle@srv-ora:~$ rman target /

connected to target database (not started)

RMAN> STARTUP NOMOUNT;
Oracle instance started

Total System Global Area     536868920 bytes

Fixed Size                     8898616 bytes
Variable Size                205520896 bytes
Database Buffers             314572800 bytes
Redo Buffers                   7876608 bytes

RMAN> LIST BACKUP SUMMARY;
using target database control file instead of recovery catalog
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of list command at 01/18/2027 19:13:01
ORA-01507: database not mounted
```

Avec, tenez-vous bien :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (not mounted)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> RESTORE CONTROLFILE;
Starting restore at 18-JAN-27
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=852 device type=DISK

channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: restoring control file
channel ORA_DISK_1: reading from backup piece /sauvegardes/c-1603570525-20270118-1c
channel ORA_DISK_1: piece handle=/sauvegardes/c-1603570525-20270118-1c tag=TAG20270118T191300
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:01
output file name=/u01/app/oracle/oradata/ORCL/control01.ctl
output file name=/u02/oradata/ORCL/control02.ctl
Finished restore at 18-JAN-27
```

Pas de `SET DBID`. Pas de `SET CONTROLFILE AUTOBACKUP FORMAT`. Pas même de `FROM AUTOBACKUP`. Comparez avec le chapitre 20 : RMAN n'a rien **deviné**, il n'a fabriqué aucun nom de fichier. Il a cherché dans son carnet la dernière sauvegarde du fichier de contrôle, et il est allé la prendre. La suite, vous pourriez l'écrire les yeux fermés :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (not mounted)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> ALTER DATABASE MOUNT;
Statement processed

RMAN> RECOVER DATABASE;
Starting recover at 18-JAN-27
[... 8 lignes omises ...]

[... 5 lignes omises ...]

[... 3 lignes omises ...]

[... 3 lignes omises ...]

[... 1 ligne omise ...]

archived log for thread 1 with sequence 7 is already on disk as file /u01/app/oracle/oradata/ORCL/redo01.log
archived log file name=/u01/app/oracle/oradata/ORCL/redo01.log thread=1 sequence=7
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27

RMAN> ALTER DATABASE OPEN RESETLOGS;
Statement processed
new incarnation of database registered in recovery catalog
starting full resync of recovery catalog
full resync complete
```

```sqlplus
SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3312      34280.5
```

Le don des Tilleuls est là. Et relisez la fin de la sortie précédente : `new incarnation of database registered in recovery catalog`. Même le changement d'incarnation est noté. Comme après chaque `RESETLOGS`, on repart sur une sauvegarde fraîche :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONNECT CATALOG rcat/Coffre2027@catalogue
connected to recovery catalog database

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
[... 22 lignes omises ...]

[... 25 lignes omises ...]

[... 12 lignes omises ...]

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-1e comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

### Et quand c'est le catalogue qui tombe ?

Tout service supplémentaire peut tomber en panne à son tour. Arrêtons l'écouteur de `srv-sauv`, et lançons le script de la nuit comme le ferait `cron` :

```console
oracle@srv-sauv:~$ lsnrctl stop
LSNRCTL for Linux: Version 19.0.0.0.0 - Production on 18-JAN-2027 19:13:22

Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=0.0.0.0)(PORT=1521)))
The command completed successfully
```

```console
oracle@srv-ora:~$ rman target / catalog rcat/Coffre2027@catalogue script nuit
connected to target database: ORCL (DBID=1603570525)

RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-00554: initialization of internal recovery manager package failed
RMAN-04004: error from recovery catalog database: ORA-12541: TNS:no listener
oracle@srv-ora:~$ echo $?
1
```

Code de retour 1, et **aucune sauvegarde**. Relisez cette phrase, elle fait froid dans le dos : le carnet de rechange était indisponible, alors on n'a pas protégé la maison. L'outil qui devait nous rendre plus forts vient d'ajouter une façon d'échouer.

Rallumons avant d'aller plus loin :

```console
oracle@srv-sauv:~$ lsnrctl start | tail -1
The command completed successfully
```

::: remember
La sauvegarde de nuit ne doit **pas** dépendre du catalogue. On sauvegarde sans lui, puis on resynchronise à part. Si le catalogue est absent ce soir-là, il rattrapera demain.
:::

::: question
Et si le catalogue est perdu pour de bon ?
:::

Rien de grave, tant que la base va bien : on recrée un catalogue vide et on refait `REGISTER DATABASE`. Il récupère tout ce que le fichier de contrôle sait encore. Ce qu'on perd, c'est la mémoire longue : les sauvegardes recyclées, les scripts, les cartes du passé. Raison de plus pour… mais je vous laisse finir la phrase dans l'exercice.

### Exercice

1. Le catalogue est une base comme les autres. Faites-en une **sauvegarde complète à chaud**, avec son fichier de contrôle.
2. Gardez la crontab de `srv-ora` telle qu'elle est, sans catalogue, et ajoutez-lui une resynchronisation quotidienne à 3 h 15. Si le catalogue ne répond pas, il faut une ligne dans le journal du système, comme au chapitre 14.
3. Le lendemain matin, prouvez **depuis le catalogue** que la sauvegarde de la nuit a réussi.

#### Correction

Sur `srv-sauv`, première tentative :

```rman
oracle@srv-sauv:~$ rman target /

connected to target database: ORCL (DBID=2256424894)

RMAN> BACKUP DATABASE;
Starting backup at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=37 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of backup command at 01/18/2027 19:13:22
RMAN-06149: cannot BACKUP DATABASE in NOARCHIVELOG mode
```

`NOARCHIVELOG`, comme le Refuge au début du chapitre 4. Même cause, même remède :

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
SQL> ALTER DATABASE ARCHIVELOG;

Database altered.

SQL> ALTER DATABASE OPEN;

Database altered.
```

```rman
oracle@srv-sauv:~$ rman target /

connected to target database: ORCL (DBID=2256424894)

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
Starting backup at 18-JAN-27
[... 9 lignes omises ...]
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/backupset/2027_01_18/o1_mf_annnn_TAG20270118T191322_ltrsqvo4_.bkp tag=TAG20270118T191322 comment=NONE
[... 1 ligne omise ...]
Finished backup at 18-JAN-27

Starting backup at 18-JAN-27
[... 7 lignes omises ...]
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/rcat01.dbf
[... 2 lignes omises ...]
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/backupset/2027_01_18/o1_mf_nnndf_TAG20270118T191323_hsziblru_.bkp tag=TAG20270118T191323 comment=NONE
[... 1 ligne omise ...]
Finished backup at 18-JAN-27

Starting backup at 18-JAN-27
[... 7 lignes omises ...]
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/backupset/2027_01_18/o1_mf_annnn_TAG20270118T191350_o6m53cqn_.bkp tag=TAG20270118T191350 comment=NONE
[... 1 ligne omise ...]
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/autobackup/2027_01_18/o1_mf_s_1255029231_d9j7wf8h_.bkp comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

Ces pièces sont dans la zone de récupération rapide de `srv-sauv`, à côté de la base qu'elles protègent. Vous connaissez la suite : il leur faudrait une copie ailleurs, et `srv-ora` ferait un bon voisin. Chacun garde les clés de l'autre.

Passons à la resynchronisation, sur `srv-ora` :

```console
oracle@srv-ora:~$ cat > /home/oracle/rman/synchro.sh <<'FIN'
#!/bin/bash
export ORACLE_SID=ORCL
export ORACLE_HOME=/u01/app/oracle/product/19c/dbhome_1
export PATH=$ORACLE_HOME/bin:/usr/bin:/bin
JOURNAL=/home/oracle/logs/synchro_$(date +%Y%m%d).log
echo 'RESYNC CATALOG;' | rman target / catalog rcat/Coffre2027@catalogue log=$JOURNAL > /dev/null
if [ $? -ne 0 ]; then
  logger -t sauvegarde "catalogue injoignable, voir $JOURNAL"
fi
FIN
oracle@srv-ora:~$ chmod 700 /home/oracle/rman/synchro.sh
oracle@srv-ora:~$ (crontab -l; echo '15 3 * * * /home/oracle/rman/synchro.sh') | crontab -
oracle@srv-ora:~$ crontab -l
30 2 * * 1-6 /home/oracle/rman/sauvegarde.sh nuit
30 2 * * 0 /home/oracle/rman/sauvegarde.sh dimanche
0 8-19 * * * /home/oracle/rman/sauvegarde.sh journaux
15 3 * * * /home/oracle/rman/synchro.sh
```

`chmod 700`, parce que ce fichier contient un mot de passe : seul `oracle` doit pouvoir le lire. (Oracle propose mieux, un coffre appelé *wallet*, mais c'est une autre histoire.) La nuit passe. À huit heures, on interroge le catalogue, et lui seul :

```console
oracle@srv-ora:~$ sqlplus -s rcat/Coffre2027@catalogue <<'FIN'
COLUMN command_id FORMAT a10
COLUMN input_type FORMAT a12
COLUMN status FORMAT a10
SELECT command_id, input_type, status, TO_CHAR(end_time, 'DD/MM HH24:MI') AS fin
  FROM rc_rman_backup_job_details
 WHERE command_id = 'nuit' AND end_time > SYSDATE - 1;
SELECT resync_type, TO_CHAR(MAX(resync_time), 'DD/MM HH24:MI') AS le FROM rc_resync GROUP BY resync_type;
FIN
COMMAND_ID INPUT_TYPE   STATUS     FIN
---------- ------------ ---------- -----------
nuit       DB INCR      COMPLETED  18/01 19:12
nuit       DB INCR      COMPLETED  19/01 02:30

RESYNC_TYPE LE
----------- -----------
FULL        19/01 03:15
PARTIAL     18/01 19:13
```

La sauvegarde de 2 h 30 s'est faite sans le catalogue, et la recopie de 3 h 15 le lui a raconté. Si `srv-ora` avait brûlé à 4 heures, nous saurions quand même, au réveil, exactement ce qu'il y a sur `/sauvegardes`.

::: summary
- Le **catalogue de restauration** est un schéma dans une **autre base**, sur une **autre machine**. RMAN y recopie le contenu du fichier de contrôle, qui reste l'original.
- Mise en place : un utilisateur avec le rôle `RECOVERY_CATALOG_OWNER`, puis `CREATE CATALOG`, puis `REGISTER DATABASE` (une seule fois par base).
- Les vues **`RC_…`** sont les jumelles des vues `V$…`, pour toutes les bases inscrites, même éteintes.
- `RESYNC CATALOG` rattrape ce qui s'est fait sans lui.
- On y gagne : une mémoire qui ne se recycle pas, `REPORT SCHEMA AT TIME`, les scripts stockés, `KEEP FOREVER`, et un `RESTORE CONTROLFILE` sans DBID ni devinettes.
- La sauvegarde de nuit ne doit **jamais dépendre** du catalogue. Et le catalogue se sauvegarde, lui aussi.
:::
