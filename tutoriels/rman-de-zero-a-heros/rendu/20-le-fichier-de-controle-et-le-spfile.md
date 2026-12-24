## Perdre la mémoire : le fichier de contrôle et le SPFILE

Depuis le début de cette partie, nous cassons des fichiers de données. Et chaque fois, RMAN les répare sans hésiter, parce qu'il sait où sont les sauvegardes. D'où le sait-il ? Du fichier de contrôle. Aujourd'hui, c'est lui que nous allons perdre.

C'est un peu comme perdre ses clés alors que le double est dans la maison. Rassurez-vous : nous avons laissé une fenêtre ouverte, au chapitre 7. Elle s'appelle `CONTROLFILE AUTOBACKUP`.

### Le fichier qui sait tout

Commençons par regarder ce que nous avons à perdre. Où est-il, ce fichier de contrôle ?

```sqlplus
SQL> SELECT name FROM v$controlfile;

NAME
--------------------------------------------------------------------------------
/u01/app/oracle/oradata/ORCL/control01.ctl
/u01/app/oracle/oradata/ORCL/control02.ctl
```

Il y en a deux, et ce sont des **jumeaux** : Oracle écrit la même chose dans les deux, au même moment. Et que contiennent-ils ? Une vue en donne la table des matières :

```sqlplus
SQL> SELECT type, records_total, records_used
  2    FROM v$controlfile_record_section
  3   WHERE type IN ('DATAFILE', 'REDO LOG', 'ARCHIVED LOG', 'BACKUP SET',
  4                  'BACKUP PIECE', 'RMAN CONFIGURATION');

TYPE                         RECORDS_TOTAL RECORDS_USED
---------------------------- ------------- ------------
REDO LOG                                16            3
DATAFILE                               100            8
RMAN CONFIGURATION                      50            6
ARCHIVED LOG                           280           44
BACKUP SET                            1700          183
BACKUP PIECE                          2090          193

6 rows selected.
```

Chaque ligne est un tiroir du fichier de contrôle. `RECORDS_TOTAL` est le nombre de fiches que le tiroir peut contenir, `RECORDS_USED` le nombre de fiches remplies. Vous reconnaissez tout le monde :

- les huit fichiers de données et les trois groupes de journaux : c'est la **carte** de la base ;
- les journaux archivés, les jeux et les pièces de sauvegarde : c'est la **mémoire** de RMAN, celle que lisent `LIST` et toutes les vues `V$BACKUP_…` ;
- les six réglages que nous avons faits avec `CONFIGURE`.

::: info
Les tiroirs de RMAN finissent par se remplir. Oracle y recycle alors les fiches les plus anciennes, à condition qu'elles aient plus de `CONTROL_FILE_RECORD_KEEP_TIME` jours (7 par défaut). Si vos sauvegardes doivent rester connues plus longtemps que cela, augmentez ce paramètre.
:::

### Perdre un jumeau

Bernard cherche de la place sur le disque. Il tombe sur deux fichiers de même taille, dont les noms se ressemblent beaucoup. Un doublon, pense-t-il :

```console
oracle@srv-ora:~$ ls -l /u01/app/oracle/oradata/ORCL/*.ctl
-rw-r----- 1 oracle oinstall 15941632 Jan 18 13:25 /u01/app/oracle/oradata/ORCL/control01.ctl
-rw-r----- 1 oracle oinstall 15941632 Jan 18 13:25 /u01/app/oracle/oradata/ORCL/control02.ctl
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/control02.ctl
```

Et la base ?

```sqlplus
SQL> SELECT COUNT(*) FROM refuge.animaux;

  COUNT(*)
----------
        12

SQL> ALTER SYSTEM CHECKPOINT;

System altered.
```

Rien. Pas la moindre plainte. Souvenez-vous du chapitre 17 : sous Linux, un programme qui tient déjà un fichier ouvert continue de s'en servir, même après un `rm`. Oracle ne découvre l'absence qu'au moment où il doit **rouvrir** le fichier. Par exemple en s'arrêtant :

```sqlplus
SQL> SHUTDOWN IMMEDIATE
ORA-00210: cannot open the specified control file
ORA-00202: control file: '/u01/app/oracle/oradata/ORCL/control02.ctl'
ORA-27041: unable to open file
Linux-x86_64 Error: 2: No such file or directory
Additional information: 3
```

Lisez cette pile de haut en bas : je n'arrive pas à ouvrir un fichier de contrôle (`ORA-00210`), c'est celui-ci (`ORA-00202`), et voici pourquoi, d'après Linux (`No such file or directory`). La base a refusé de s'arrêter proprement. Il ne reste que la manière forte :

```sqlplus
SQL> SHUTDOWN ABORT
ORACLE instance shut down.
```

Et maintenant, que restaurer, et depuis quelle sauvegarde ?

::: question
Aucune ! Il nous reste l'autre jumeau, non ?
:::

Exactement. Les deux copies étaient identiques à l'octet près, et celle qui a survécu est parfaitement à jour, bien plus que n'importe quelle sauvegarde. Un simple `cp`, base arrêtée, suffit :

```console
oracle@srv-ora:~$ cp /u01/app/oracle/oradata/ORCL/control01.ctl /u01/app/oracle/oradata/ORCL/control02.ctl
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL/*.ctl
/u01/app/oracle/oradata/ORCL/control01.ctl
/u01/app/oracle/oradata/ORCL/control02.ctl
```

```sqlplus
SQL> STARTUP
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
Database opened.
```

::: remember
Il reste **un** fichier de contrôle ? On ne restaure rien. On arrête la base, on copie le survivant à la place du disparu, on redémarre. Aucune perte, aucun `RESETLOGS`.
:::

### Le mauvais jumeau

Bernard veut se faire pardonner. « La prochaine fois, je serai prêt ! » Et il met une copie du jumeau de côté, dans un coin, au cas où :

```console
oracle@srv-ora:~$ cp /u01/app/oracle/oradata/ORCL/control02.ctl /tmp/control02_au_cas_ou.ctl
oracle@srv-ora:~$ ls -l /tmp/control02_au_cas_ou.ctl
-rw-r----- 1 oracle oinstall 15941632 Jan 18 13:37 /tmp/control02_au_cas_ou.ctl
```

L'intention est bonne. Mais la base, elle, continue de vivre. Un changement de journal, puis un arrêt :

```sqlplus
SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.

SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
```

Bernard profite de l'arrêt pour « réparer » `control02.ctl` avec sa copie toute neuve. Enfin, toute neuve… elle a déjà un peu vieilli.

```console
oracle@srv-ora:~$ cp /tmp/control02_au_cas_ou.ctl /u01/app/oracle/oradata/ORCL/control02.ctl
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL/*.ctl
/u01/app/oracle/oradata/ORCL/control01.ctl
/u01/app/oracle/oradata/ORCL/control02.ctl
```

```sqlplus
SQL> STARTUP
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
ORA-00214: control file '/u01/app/oracle/oradata/ORCL/control01.ctl' version
395 inconsistent with file '/u01/app/oracle/oradata/ORCL/control02.ctl' version
393
```

Les deux fichiers sont là, lisibles, et pourtant la base refuse de se monter. Chaque fichier de contrôle porte un **numéro de version**, qui augmente à chaque écriture. Oracle les compare au montage : s'ils diffèrent, les jumeaux n'en sont plus, et il ne sait pas à qui faire confiance. Regardez la phrase : le fichier nommé **en premier** est toujours le plus récent.

::: question
Donc c'est lui qu'il faut garder ?
:::

Oui. On copie le plus récent par-dessus le plus vieux, jamais l'inverse :

```console
oracle@srv-ora:~$ cp /u01/app/oracle/oradata/ORCL/control01.ctl /u01/app/oracle/oradata/ORCL/control02.ctl
oracle@srv-ora:~$ rm /tmp/control02_au_cas_ou.ctl
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL/*.ctl
/u01/app/oracle/oradata/ORCL/control01.ctl
/u01/app/oracle/oradata/ORCL/control02.ctl
```

L'instance était restée démarrée. Il suffit de reprendre l'escalier là où elle s'était arrêtée :

```sqlplus
SQL> ALTER DATABASE MOUNT;

Database altered.

SQL> ALTER DATABASE OPEN;

Database altered.

SQL> SELECT controlfile_sequence# FROM v$database;

CONTROLFILE_SEQUENCE#
---------------------
                  398
```

La colonne `CONTROLFILE_SEQUENCE#` de `V$DATABASE` donne ce fameux numéro de version.

::: warning
La copie d'un fichier de contrôle faite avec `cp` se périme en quelques minutes. Pour en garder une, on passe par RMAN, dont c'est le métier.
:::

### Séparer les jumeaux

Nous avons eu de la chance. Deux copies dans le **même répertoire**, cela protège de Bernard, pas d'un disque mort. Profitons-en pour installer la seconde sur l'autre disque.

L'adresse des fichiers de contrôle est notée dans un paramètre, `control_files`. On le change dans le SPFILE, puis on arrête la base :

```sqlplus
SQL> ALTER SYSTEM SET control_files =
  2    '/u01/app/oracle/oradata/ORCL/control01.ctl',
  3    '/u02/oradata/ORCL/control02.ctl' SCOPE=SPFILE;

System altered.

SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
```

On déplace le fichier, à l'arrêt, pour que la réalité corresponde à la nouvelle adresse :

```console
oracle@srv-ora:~$ mv /u01/app/oracle/oradata/ORCL/control02.ctl /u02/oradata/ORCL/
oracle@srv-ora:~$ ls /u02/oradata/ORCL
control02.ctl  photos01.dbf
```

Et on redémarre :

```sqlplus
SQL> STARTUP
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
Database opened.
SQL> SELECT name FROM v$controlfile;

NAME
--------------------------------------------------------------------------------
/u01/app/oracle/oradata/ORCL/control01.ctl
/u02/oradata/ORCL/control02.ctl
```

Un sur `/u01`, un sur `/u02`. Il faudrait maintenant un sacré manque de chance pour perdre les deux.

### Perdre les deux

Le sacré manque de chance arrive le jour même, juste après un nouveau don :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9004, 'Club de lecture', 75, DATE '2027-01-18');

1 row created.

SQL> COMMIT;

Commit complete.
```

```console
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/control01.ctl /u02/oradata/ORCL/control02.ctl
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL
archives01.dbf	redo03.log    suivi_blocs.chg  temp01.dbf
redo01.log	refuge01.dbf  sysaux01.dbf     undotbs01.dbf
redo02.log	soins01.dbf   system01.dbf     users01.dbf
```

Notez bien ce don de 75 euros : il n'est dans aucune sauvegarde. Nous lui demanderons des nouvelles à la fin.

```sqlplus
SQL> SHUTDOWN ABORT
ORACLE instance shut down.
SQL> STARTUP
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
ORA-00205: error in identifying control file, check alert log for more info
```

L'instance démarre, puis se cogne à la deuxième marche. Rappelez-vous l'escalier du chapitre 3 : `NOMOUNT` lit le SPFILE, `MOUNT` lit le fichier de contrôle, `OPEN` ouvre les fichiers de données. Nous sommes bloqués entre la première et la deuxième :

```sqlplus
SQL> SELECT status FROM v$instance;

STATUS
------------
STARTED

SQL> SELECT name FROM v$database;
SELECT name FROM v$database
                 *
ERROR at line 1:
ORA-01507: database not mounted
```

`V$INSTANCE` répond, parce qu'elle parle de la mémoire. `V$DATABASE` ne peut pas : ce qu'elle raconte est écrit dans le fichier qui manque. Et RMAN est dans la même situation. `LIST BACKUP` ? Impossible, la liste a disparu avec le reste. Allons-y quand même :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (not mounted)

RMAN> RESTORE CONTROLFILE FROM AUTOBACKUP;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=657 device type=DISK

recovery area destination: /u01/app/oracle/fast_recovery_area
database name (or database unique name) used for search: ORCL
channel ORA_DISK_1: no AUTOBACKUPS found in the recovery area
AUTOBACKUP search with format "%F" not attempted because DBID was not set

RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of restore command at 01/18/2027 14:17:53
RMAN-06172: no AUTOBACKUP found or specified handle is not a valid copy or piece
```

RMAN a cherché, honnêtement. D'abord dans la zone de récupération rapide : rien, puisque nous envoyons nos sauvegardes automatiques ailleurs. Puis il s'est arrêté sur une phrase capitale : `not attempted because DBID was not set`.

#### Ce que RMAN ne sait plus

Il lui manque deux informations, toutes les deux perdues avec le fichier de contrôle :

1. le **DBID**, le numéro d'identité de la base ;
2. le **format** des sauvegardes automatiques, que nous avions réglé avec `CONFIGURE`. RMAN est revenu au réglage d'usine, `%F` tout court.

Le DBID, vous l'aviez noté au chapitre 5, en dehors du serveur, n'est-ce pas ? Si le post-it s'est décollé, il reste une ruse : nos sauvegardes automatiques portent le DBID **dans leur nom**.

```console
oracle@srv-ora:~$ ls /sauvegardes/c-*-20270118-*
/sauvegardes/c-1603570525-20270118-00  /sauvegardes/c-1603570525-20270118-08
/sauvegardes/c-1603570525-20270118-01  /sauvegardes/c-1603570525-20270118-09
/sauvegardes/c-1603570525-20270118-02  /sauvegardes/c-1603570525-20270118-0a
/sauvegardes/c-1603570525-20270118-03  /sauvegardes/c-1603570525-20270118-0b
/sauvegardes/c-1603570525-20270118-04  /sauvegardes/c-1603570525-20270118-0c
/sauvegardes/c-1603570525-20270118-05  /sauvegardes/c-1603570525-20270118-0d
/sauvegardes/c-1603570525-20270118-06  /sauvegardes/c-1603570525-20270118-0e
/sauvegardes/c-1603570525-20270118-07  /sauvegardes/c-1603570525-20270118-0f
```

`c-`, puis le DBID, puis la date, puis un numéro qui augmente à chaque sauvegarde automatique du jour. C'était tout l'intérêt de `%F`. On donne les deux informations à RMAN (chez vous, tapez le DBID que **vous** lisez), et cette fois :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (not mounted)

RMAN> SET DBID 1603570525;
executing command: SET DBID

RMAN> RUN {
2>   SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/sauvegardes/%F';
3>   RESTORE CONTROLFILE FROM AUTOBACKUP;
4> }
executing command: SET CONTROLFILE AUTOBACKUP FORMAT

Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=660 device type=DISK

recovery area destination: /u01/app/oracle/fast_recovery_area
database name (or database unique name) used for search: ORCL
channel ORA_DISK_1: no AUTOBACKUPS found in the recovery area
channel ORA_DISK_1: looking for AUTOBACKUP on day: 20270118
channel ORA_DISK_1: AUTOBACKUP found: /sauvegardes/c-1603570525-20270118-0f
channel ORA_DISK_1: restoring control file from AUTOBACKUP /sauvegardes/c-1603570525-20270118-0f
channel ORA_DISK_1: control file restore from AUTOBACKUP complete
output file name=/u01/app/oracle/oradata/ORCL/control01.ctl
output file name=/u02/oradata/ORCL/control02.ctl
Finished restore at 18-JAN-27
```

Lisez-le calmement, c'est un beau moment. RMAN ne connaît aucune sauvegarde. Il a pris la date du jour, **fabriqué** le nom que devrait porter une sauvegarde automatique, et regardé si un tel fichier existait. S'il n'avait rien trouvé, il aurait essayé la veille, puis l'avant-veille, jusqu'à sept jours en arrière. Puis il a extrait le fichier de contrôle et l'a écrit aux **deux** endroits indiqués par `control_files`.

::: warning
`SET DBID` se tape **avant** le bloc `RUN`, `SET CONTROLFILE AUTOBACKUP FORMAT` **dedans**. Et un `SET` ne vaut que pour la session en cours : si vous quittez RMAN, il faudra le refaire.
:::

#### Un souvenir n'est pas le présent

On monte la base :

```sqlplus
SQL> ALTER DATABASE MOUNT;

Database altered.

SQL> SELECT controlfile_type, open_resetlogs FROM v$database;

CONTROL OPEN_RESETL
------- -----------
BACKUP  ALLOWED
```

`BACKUP` : Oracle sait que ce fichier de contrôle est un **souvenir**. Il date de la dernière sauvegarde, et depuis, la vie a continué. D'où ce refus :

```sqlplus
SQL> ALTER DATABASE OPEN;
ALTER DATABASE OPEN
*
ERROR at line 1:
ORA-01589: must use RESETLOGS or NORESETLOGS option for database open
```

Il faut d'abord le remettre à l'heure, avec la commande que vous connaissez :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> RECOVER DATABASE;
Starting recover at 18-JAN-27
Starting implicit crosscheck backup at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=665 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=666 device type=DISK
Crosschecked 49 objects
Crosschecked 49 objects
Finished implicit crosscheck backup at 18-JAN-27

Starting implicit crosscheck copy at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2
Crosschecked 1 objects
Finished implicit crosscheck copy at 18-JAN-27

searching for all files in the recovery area
cataloging files...
no files cataloged

using channel ORA_DISK_1
using channel ORA_DISK_2
datafile 6 not processed because file is read-only

starting media recovery

archived log for thread 1 with sequence 4 is already on disk as file /u01/app/oracle/oradata/ORCL/redo01.log
archived log file name=/u01/app/oracle/oradata/ORCL/redo01.log thread=1 sequence=4
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27
```

La sortie est plus bavarde que d'habitude, et chaque ligne a sa raison :

- **`implicit crosscheck`** : RMAN vient de recevoir une vieille liste de sauvegardes. Avant de lui faire confiance, il va vérifier lui-même que les fichiers existent. C'est le `CROSSCHECK` du chapitre 13, sans qu'on le demande ;
- **`searching for all files in the recovery area`** : il regarde s'il n'y aurait pas, dans la zone de récupération rapide, des sauvegardes faites **depuis** et que son souvenir ignore ;
- **`already on disk as file …/redo…log`** : voilà la plus importante. RMAN lit un journal **en ligne**, comme s'il était archivé. C'est là que se trouve le don de 75 euros.

::: question
Je n'ai pas fait de `RESTORE DATABASE`. J'ai oublié quelque chose ?
:::

Non. Les fichiers de données, eux, vont très bien : personne n'y a touché. On ne restaure que ce qu'on a perdu. `RECOVER`, en revanche, est obligatoire, parce que le fichier de contrôle restauré ne sait plus jusqu'où la base était allée.

Dernière étape :

```sqlplus
SQL> ALTER DATABASE OPEN RESETLOGS;

Database altered.

SQL> SELECT controlfile_type FROM v$database;

CONTROL
-------
CURRENT

SQL> SELECT * FROM refuge.dons WHERE don_id > 9000;

    DON_ID DONATEUR                     MONTANT JOUR
---------- ------------------------- ---------- ---------
      9001 Bernard                           50 18-JAN-27
      9002 Mairie de Rennes                 500 18-JAN-27
      9003 Boulangerie du port               30 18-JAN-27
      9004 Club de lecture                   75 18-JAN-27
```

Le don du club de lecture est là. Nous n'avons **rien** perdu, et le fichier de contrôle est redevenu `CURRENT`.

::: question
Mais `RESETLOGS`, ce n'était pas pour les récupérations incomplètes ?
:::

Pas seulement. Après un `RESTORE CONTROLFILE`, on ouvre **toujours** avec `RESETLOGS`, même quand la récupération est complète. Vous entrez donc dans une nouvelle incarnation, et vous connaissez la suite :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
Starting backup at 18-JAN-27
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=670 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=671 device type=DISK
channel ORA_DISK_1: starting archived log backup set
[... 59 lignes omises ...]

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-11 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

### Perdre le SPFILE

Il reste un fichier, tout petit, dont dépend la toute première marche de l'escalier. Bernard, dans un dernier élan :

```console
oracle@srv-ora:~$ rm $ORACLE_HOME/dbs/spfileORCL.ora
oracle@srv-ora:~$ ls $ORACLE_HOME/dbs
orapwORCL  snapcf_ORCL.f
```

La base tourne toujours : elle a lu ce fichier au démarrage, elle n'en a plus besoin… sauf pour y **écrire** :

```sqlplus
SQL> SELECT COUNT(*) FROM refuge.animaux;

  COUNT(*)
----------
        12

SQL> ALTER SYSTEM SET open_cursors = 400;
ALTER SYSTEM SET open_cursors = 400
*
ERROR at line 1:
ORA-01565: error in identifying file
'/u01/app/oracle/product/19c/dbhome_1/dbs/spfileORCL.ora'
ORA-27037: unable to obtain file status
Linux-x86_64 Error: 2: No such file or directory
Additional information: 7
```

Bonne nouvelle si vous vous en apercevez à ce moment-là : l'instance a encore tous les réglages en mémoire, et `CREATE PFILE = '…' FROM MEMORY` les recopie dans un fichier texte. Mais supposons que personne n'ait rien vu, et qu'on redémarre le serveur :

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP
ORA-01078: failure in processing system parameters
LRM-00109: could not open parameter file '/u01/app/oracle/product/19c/dbhome_1/dbs/initORCL.ora'
```

Pas de SPFILE, alors Oracle cherche son ancêtre, `initORCL.ora`. Il n'existe pas non plus. L'instance ne démarre pas du tout.

::: question
Mais pour lancer RMAN et restaurer le SPFILE, il faut une instance. Et pour avoir une instance, il faut le SPFILE. On tourne en rond !
:::

RMAN a prévu le coup :

```rman
oracle@srv-ora:~$ rman target /

connected to target database (not started)

RMAN> STARTUP NOMOUNT;
startup failed: ORA-01078: failure in processing system parameters
LRM-00109: could not open parameter file '/u01/app/oracle/product/19c/dbhome_1/dbs/initORCL.ora'

starting Oracle instance without parameter file for retrieval of spfile
Oracle instance started

Total System Global Area    1073739832 bytes

Fixed Size                     8898616 bytes
Variable Size                310378496 bytes
Database Buffers             746586112 bytes
Redo Buffers                   7876608 bytes
```

`starting Oracle instance without parameter file for retrieval of spfile` : il a démarré une instance **factice**, avec des réglages inventés, dans le seul but de pouvoir travailler. À la connexion suivante, regardez comment elle s'appelle :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: DUMMY (not mounted)

RMAN> SET DBID 1603570525;
executing command: SET DBID

RMAN> RUN {
2>   SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/sauvegardes/%F';
3>   RESTORE SPFILE FROM AUTOBACKUP;
4> }
executing command: SET CONTROLFILE AUTOBACKUP FORMAT

Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=677 device type=DISK

channel ORA_DISK_1: looking for AUTOBACKUP on day: 20270118
channel ORA_DISK_1: AUTOBACKUP found: /sauvegardes/c-1603570525-20270118-11
channel ORA_DISK_1: restoring spfile from AUTOBACKUP /sauvegardes/c-1603570525-20270118-11
channel ORA_DISK_1: SPFILE restore from AUTOBACKUP complete
Finished restore at 18-JAN-27

RMAN> STARTUP FORCE;
Oracle instance started
database mounted
database opened

Total System Global Area     536868920 bytes

Fixed Size                     8898616 bytes
Variable Size                205520896 bytes
Database Buffers             314572800 bytes
Redo Buffers                   7876608 bytes
```

`DUMMY`, le mannequin. Le reste est la même recette que pour le fichier de contrôle : le DBID, le format, puis `FROM AUTOBACKUP`. Quant au `STARTUP FORCE` final, il renvoie le mannequin au placard (`FORCE` arrête l'instance brutalement avant de la redémarrer) et relance la vraie base avec le SPFILE retrouvé.

```sqlplus
SQL> SHOW PARAMETER spfile

NAME                                 TYPE        VALUE
------------------------------------ ----------- ------------------------------
spfile                               string      /u01/app/oracle/product/19c/db
                                                 home_1/dbs/spfileORCL.ora
SQL> SELECT recid, completion_time, db_unique_name
  2    FROM v$backup_spfile
  3   ORDER BY recid DESC
  4   FETCH FIRST 3 ROWS ONLY;

     RECID COMPLETIO DB_UNIQUE_NAME
---------- --------- ------------------------------
        27 18-JAN-27 ORCL
        26 18-JAN-27 ORCL
        25 18-JAN-27 ORCL
```

`V$BACKUP_SPFILE` donne la liste des sauvegardes du SPFILE, une par sauvegarde automatique. Pas de `RESETLOGS` cette fois : le SPFILE ne contient aucune donnée, seulement des réglages.

### Un kit de secours

Deux commandes, à lancer après chaque changement important, produisent des fichiers **lisibles par un humain** :

```sqlplus
SQL> CREATE PFILE = '/sauvegardes/initORCL.ora' FROM SPFILE;

File created.

SQL> ALTER DATABASE BACKUP CONTROLFILE TO TRACE AS '/sauvegardes/controle.sql';

Database altered.
```

Le premier est le SPFILE en clair. N'importe quel éditeur l'ouvre, et l'on peut démarrer dessus avec `STARTUP PFILE='/sauvegardes/initORCL.ora'` :

```console
oracle@srv-ora:~$ grep -E 'control_files|db_name|recovery' /sauvegardes/initORCL.ora
*.control_files='/u01/app/oracle/oradata/ORCL/control01.ctl','/u02/oradata/ORCL/control02.ctl'
*.db_name='ORCL'
*.db_recovery_file_dest_size=4G
*.db_recovery_file_dest='/u01/app/oracle/fast_recovery_area'
```

Le second est plus étonnant. Ce n'est pas une copie du fichier de contrôle, c'est la **commande SQL qui permet d'en fabriquer un neuf** :

```console
oracle@srv-ora:~$ sed -n '/^CREATE CONTROLFILE.*NORESETLOGS/,/^;/p' /sauvegardes/controle.sql
CREATE CONTROLFILE REUSE DATABASE "ORCL" NORESETLOGS  ARCHIVELOG
    MAXLOGFILES 16
    MAXLOGMEMBERS 3
    MAXDATAFILES 100
    MAXINSTANCES 8
    MAXLOGHISTORY 292
LOGFILE
  GROUP 1 '/u01/app/oracle/oradata/ORCL/redo01.log'  SIZE 50M BLOCKSIZE 512,
  GROUP 2 '/u01/app/oracle/oradata/ORCL/redo02.log'  SIZE 50M BLOCKSIZE 512,
  GROUP 3 '/u01/app/oracle/oradata/ORCL/redo03.log'  SIZE 50M BLOCKSIZE 512
-- STANDBY LOGFILE
DATAFILE
  '/u01/app/oracle/oradata/ORCL/system01.dbf',
  '/u01/app/oracle/oradata/ORCL/sysaux01.dbf',
  '/u01/app/oracle/oradata/ORCL/undotbs01.dbf',
  '/u01/app/oracle/oradata/ORCL/users01.dbf',
  '/u01/app/oracle/oradata/ORCL/refuge01.dbf',
  '/u02/oradata/ORCL/photos01.dbf',
  '/u01/app/oracle/oradata/ORCL/soins01.dbf'
CHARACTER SET AL32UTF8
;
```

C'est la roue de secours de la roue de secours : si toutes les sauvegardes automatiques ont disparu, ce script reconstruit la carte de la base. Mais il ne reconstruit pas la mémoire de RMAN. Il faudrait ensuite lui faire relire tout le répertoire des sauvegardes, avec `CATALOG START WITH '/sauvegardes/';` : RMAN ouvre chaque pièce qu'il y trouve et la réinscrit dans sa liste.

::: remember
Le kit de secours du Refuge, à garder **hors du serveur** : le DBID, le format des sauvegardes automatiques, une copie texte du SPFILE et le script du fichier de contrôle.
:::

### Exercice

Le grand classique : tout a disparu en même temps. Les deux fichiers de contrôle **et** le SPFILE :

```console
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/control01.ctl /u02/oradata/ORCL/control02.ctl $ORACLE_HOME/dbs/spfileORCL.ora
oracle@srv-ora:~$ ls $ORACLE_HOME/dbs
orapwORCL  snapcf_ORCL.f
```

```sqlplus
SQL> SHUTDOWN ABORT
ORACLE instance shut down.
```

1. Par lequel des deux faut-il commencer ? Pourquoi ?
2. Trouvez le nom de la sauvegarde automatique la plus récente.
3. Remettez la base en route. Contrainte : pas de `SET CONTROLFILE AUTOBACKUP FORMAT` cette fois. Indice : `FROM` accepte aussi le nom d'une pièce, entre apostrophes.
4. Vérifiez qu'il ne manque aucun don. Dans quelle incarnation êtes-vous ?

#### Correction

**L'ordre** est celui de l'escalier : d'abord le SPFILE, puis le fichier de contrôle. C'est le SPFILE qui contient `control_files` : sans lui, RMAN ne saurait même pas **où** écrire le fichier de contrôle.

**La pièce la plus récente** est la dernière de la liste :

```console
oracle@srv-ora:~$ ls /sauvegardes/c-*-20270118-* | tail -1
/sauvegardes/c-1603570525-20270118-11
```

::: info
Le numéro de fin est en hexadécimal : après `09` vient `0a`, et après `0f` vient `10`. L'ordre alphabétique reste donc le bon.
:::

**Le SPFILE**, depuis le mannequin. On connaît le nom exact de la pièce, donc plus besoin de format ni de recherche ; le DBID, lui, reste demandé tant que l'instance est factice :

```rman
oracle@srv-ora:~$ rman target /

connected to target database (not started)

RMAN> SET DBID 1603570525;
executing command: SET DBID

RMAN> STARTUP NOMOUNT;
startup failed: ORA-01078: failure in processing system parameters
LRM-00109: could not open parameter file '/u01/app/oracle/product/19c/dbhome_1/dbs/initORCL.ora'

starting Oracle instance without parameter file for retrieval of spfile
Oracle instance started

Total System Global Area    1073739832 bytes

Fixed Size                     8898616 bytes
Variable Size                310378496 bytes
Database Buffers             746586112 bytes
Redo Buffers                   7876608 bytes

RMAN> RESTORE SPFILE FROM '/sauvegardes/c-1603570525-20270118-11';
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=684 device type=DISK

channel ORA_DISK_1: restoring spfile from AUTOBACKUP /sauvegardes/c-1603570525-20270118-11
channel ORA_DISK_1: SPFILE restore from AUTOBACKUP complete
Finished restore at 18-JAN-27

RMAN> STARTUP FORCE NOMOUNT;
Oracle instance started

Total System Global Area     536868920 bytes

Fixed Size                     8898616 bytes
Variable Size                205520896 bytes
Database Buffers             314572800 bytes
Redo Buffers                   7876608 bytes
```

Remarquez le `STARTUP FORCE NOMOUNT` : la vraie instance démarre, mais on l'arrête à la première marche, puisque le fichier de contrôle manque toujours.

**Le fichier de contrôle**, puis la même fin que tout à l'heure :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (not mounted)

RMAN> RESTORE CONTROLFILE FROM '/sauvegardes/c-1603570525-20270118-11';
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=687 device type=DISK

channel ORA_DISK_1: restoring control file
channel ORA_DISK_1: restore complete, elapsed time: 00:00:01
output file name=/u01/app/oracle/oradata/ORCL/control01.ctl
output file name=/u02/oradata/ORCL/control02.ctl
Finished restore at 18-JAN-27

RMAN> ALTER DATABASE MOUNT;
released channel: ORA_DISK_1
Statement processed

RMAN> RECOVER DATABASE;
Starting recover at 18-JAN-27
Starting implicit crosscheck backup at 18-JAN-27
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=687 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=688 device type=DISK
Crosschecked 52 objects
Crosschecked 52 objects
Finished implicit crosscheck backup at 18-JAN-27

Starting implicit crosscheck copy at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2
Crosschecked 1 objects
[... 5 lignes omises ...]

using channel ORA_DISK_1
using channel ORA_DISK_2
datafile 6 not processed because file is read-only

starting media recovery

archived log for thread 1 with sequence 3 is already on disk as file /u01/app/oracle/oradata/ORCL/redo03.log
archived log file name=/u01/app/oracle/oradata/ORCL/redo03.log thread=1 sequence=3
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27

RMAN> ALTER DATABASE OPEN RESETLOGS;
Statement processed
```

**La vérification** :

```sqlplus
SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3309      34055.5

SQL> SELECT name FROM v$controlfile;

NAME
--------------------------------------------------------------------------------
/u01/app/oracle/oradata/ORCL/control01.ctl
/u02/oradata/ORCL/control02.ctl

SQL> SELECT MAX(incarnation#) FROM v$database_incarnation;

MAX(INCARNATION#)
-----------------
                5
```

3309 dons, comme avant l'accident. Et nous voici dans la **cinquième** incarnation : deux au chapitre précédent en plus de l'originale, deux dans celui-ci. On termine, comme toujours, par une sauvegarde :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
Starting backup at 18-JAN-27
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=692 device type=DISK
allocated channel: ORA_DISK_2
[... 64 lignes omises ...]

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-13 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

Fichiers de données, journaux, fichier de contrôle, SPFILE : vous savez maintenant tout reconstruire. Il reste une panne plus sournoise que toutes les autres, celle où aucun fichier ne manque. Tout est là, à sa place, à la bonne taille… et à l'intérieur, un petit morceau est illisible.

::: summary
- Le **fichier de contrôle** contient la carte de la base et la mémoire de RMAN. **`V$CONTROLFILE`** dit où il est, **`V$CONTROLFILE_RECORD_SECTION`** ce qu'il contient.
- **Une copie perdue** : on arrête, on copie le survivant, on redémarre. Gardez les copies sur des **disques différents** (paramètre `control_files`).
- **Deux copies d'âge différent** (`ORA-00214`) : on copie la plus récente, celle que le message nomme en premier, par-dessus l'autre.
- **Toutes les copies perdues** (`ORA-00205`) : `STARTUP NOMOUNT`, **`SET DBID`**, **`RESTORE CONTROLFILE FROM AUTOBACKUP`**, `ALTER DATABASE MOUNT`, **`RECOVER DATABASE`**, **`ALTER DATABASE OPEN RESETLOGS`**. Rien n'est perdu si les journaux sont là.
- Sans fichier de contrôle, RMAN a oublié ses réglages : on lui redonne le format avec **`SET CONTROLFILE AUTOBACKUP FORMAT`**, ou le nom de la pièce avec **`FROM '…'`**.
- **`V$DATABASE.CONTROLFILE_TYPE`** vaut `BACKUP` tant que la base n'est pas rouverte avec `RESETLOGS`.
- **SPFILE perdu** (`ORA-01078`, `LRM-00109`) : dans RMAN, `STARTUP NOMOUNT` lance une instance factice, **`RESTORE SPFILE FROM AUTOBACKUP`**, puis `STARTUP FORCE`. **`V$BACKUP_SPFILE`** liste ses sauvegardes.
- Les deux perdus ? Le **SPFILE d'abord**.
- Kit de secours : le DBID, `CREATE PFILE … FROM SPFILE`, `ALTER DATABASE BACKUP CONTROLFILE TO TRACE AS '…'`.
:::
