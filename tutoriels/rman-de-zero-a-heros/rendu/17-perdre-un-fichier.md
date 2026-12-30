## Perdre un fichier de données

Bernard, bénévole au Refuge, est quelqu'un de très serviable. Ce matin, il a remarqué que le disque du serveur se remplissait, alors il a fait un peu de place. « J'ai supprimé un gros fichier, il finissait en `.dbf`, je ne savais pas ce que c'était. »

Vous, vous savez. Respirez, posez votre café : nous allons remettre ce fichier en place **sans arrêter la base**, et sans perdre un seul don.

### L'accident

Regardons ce qu'il y a dans le dossier de la base, puis jouons le rôle de Bernard :

```console
oracle@srv-ora:~$ cd /u01/app/oracle/oradata/ORCL
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ ls -l *.dbf
-rw-r----- 1 oracle oinstall  20979712 Jan 18 08:22 archives01.dbf
-rw-r----- 1 oracle oinstall  31465472 Jan 18 08:22 photos01.dbf
-rw-r----- 1 oracle oinstall  52436992 Jan 18 08:22 refuge01.dbf
-rw-r----- 1 oracle oinstall 576724992 Jan 18 08:22 sysaux01.dbf
-rw-r----- 1 oracle oinstall 838868992 Jan 18 08:22 system01.dbf
-rw-r----- 1 oracle oinstall 104865792 Dec 21 17:08 temp01.dbf
-rw-r----- 1 oracle oinstall 209723392 Jan 18 08:22 undotbs01.dbf
-rw-r----- 1 oracle oinstall 104865792 Jan 18 08:22 users01.dbf
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ rm refuge01.dbf
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ cd
```

::: warning
C'est le moment de vérifier que vous êtes bien sur votre lab, et pas sur le serveur de l'entreprise. Vraiment.
:::

Dans la foulée, un visiteur fait un don. La personne à l'accueil l'enregistre :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9001, 'Bernard', 50, DATE '2027-01-18');
INSERT INTO refuge.dons VALUES (9001, 'Bernard', 50, DATE '2027-01-18')
*
ERROR at line 1:
ORA-01116: error in opening database file 5
ORA-01110: data file 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf'
ORA-27041: unable to open file
Linux-x86_64 Error: 2: No such file or directory
Additional information: 3
```

Lisez ce message de haut en bas, il est très bien fait :

- `ORA-01116` : Oracle n'a pas pu ouvrir un fichier de la base, le numéro 5 ;
- `ORA-01110` : voici son nom et son chemin ;
- `ORA-27041` et la ligne `Linux-x86_64 Error: 2` : c'est Linux qui répond, et il dit `No such file or directory`. Le fichier n'existe pas.

::: info
Sur un vrai serveur Linux, l'erreur peut se faire attendre. Un processus Oracle qui avait **déjà** ouvert le fichier continue de le voir, même après un `rm` : Linux ne libère vraiment un fichier que lorsque plus personne ne le tient ouvert. Certaines sessions travaillent donc comme si de rien n'était, pendant que d'autres tombent en erreur. Ne vous laissez pas rassurer par celles qui marchent encore.
:::

### Le constat

Avant de réparer, on mesure les dégâts. Y a-t-il **un** fichier perdu, ou plusieurs ? C'est le travail de `V$RECOVER_FILE`, que vous connaissez depuis le chapitre précédent :

```sqlplus
SQL> SELECT file#, online_status, error FROM v$recover_file;

     FILE# ONLINE_
---------- -------
ERROR
-----------------------------------------------------------------
         5 ONLINE
FILE NOT FOUND
```

La colonne `ERROR` dit cette fois `FILE NOT FOUND`. Au chapitre précédent, elle était vide : le fichier était là, simplement en retard. Une seule ligne, donc un seul fichier à réparer. Tout le reste va bien.

::: remember
Le premier réflexe n'est pas `RESTORE`. C'est `SELECT … FROM v$recover_file`. On ne soigne bien que ce qu'on a compris.
:::

### Réparer sans arrêter la base

::: question
On sait déjà faire : `RESTORE`, puis `RECOVER`. Qu'est-ce qu'on attend ?
:::

Essayons :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RESTORE DATAFILE 5;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=499 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=500 device type=DISK

channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00005 to /u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_4u5cr8ad_1_1.bkp

RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of restore command at 01/18/2027 08:22:45
ORA-19870: error while restoring backup piece /sauvegardes/ORCL_20270118_4u5cr8ad_1_1.bkp
ORA-19573: cannot obtain exclusive enqueue for datafile 5
ORA-19890: data file already in use
ORA-45909: restore, recover or block media recovery may be in progress
```

::: error
`ORA-19573: cannot obtain exclusive enqueue for datafile 5` : pour réécrire un fichier, RMAN a besoin de l'avoir **pour lui tout seul**. Or la base est ouverte, et ce fichier est en ligne : Oracle le considère comme en service. On ne change pas la roue d'une voiture qui roule.
:::

Il faut donc d'abord sortir ce fichier de la circulation, avec `OFFLINE`. Seulement lui :

```sqlplus
SQL> ALTER DATABASE DATAFILE 5 OFFLINE;

Database altered.

SQL> SELECT COUNT(*) FROM refuge.animaux;
SELECT COUNT(*) FROM refuge.animaux
                            *
ERROR at line 1:
ORA-00376: file 5 cannot be read at this time
ORA-01110: data file 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf'

SQL> SELECT COUNT(*) FROM refuge.dons_2025;

  COUNT(*)
----------
         3
```

Voilà le grand avantage de cette méthode. Les animaux, qui vivent dans le fichier 5, sont momentanément inaccessibles (`ORA-00376`). Mais les dons de 2025, rangés dans un autre tablespace, se lisent toujours. Au Refuge, ça ne change pas grand-chose ; dans une entreprise où la base sert à vingt services, dix-neuf d'entre eux ne se rendront compte de rien.

Et maintenant, les deux gestes, encadrés par la mise hors ligne et le retour en ligne :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RESTORE DATAFILE 5;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=504 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=505 device type=DISK

channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00005 to /u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_4u5cr8ad_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_4u5cr8ad_1_1.bkp tag=TAG20270118T082224
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:01
Finished restore at 18-JAN-27

RMAN> RECOVER DATAFILE 5;
Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2

starting media recovery

archived log for thread 1 with sequence 32 is already on disk as file /u01/app/oracle/archivelog/1_32_1252283503.dbf
archived log for thread 1 with sequence 33 is already on disk as file /u01/app/oracle/archivelog/1_33_1252283503.dbf
archived log for thread 1 with sequence 34 is already on disk as file /u01/app/oracle/archivelog/1_34_1252283503.dbf
archived log for thread 1 with sequence 35 is already on disk as file /u01/app/oracle/archivelog/1_35_1252283503.dbf
archived log for thread 1 with sequence 36 is already on disk as file /u01/app/oracle/archivelog/1_36_1252283503.dbf
archived log file name=/u01/app/oracle/archivelog/1_32_1252283503.dbf thread=1 sequence=32
archived log file name=/u01/app/oracle/archivelog/1_33_1252283503.dbf thread=1 sequence=33
archived log file name=/u01/app/oracle/archivelog/1_34_1252283503.dbf thread=1 sequence=34
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27

RMAN> ALTER DATABASE DATAFILE 5 ONLINE;
Statement processed
```

Rien de nouveau dans cette sortie : c'est celle du chapitre 16. RMAN remet le fichier de ce matin, puis rejoue les journaux jusqu'à maintenant. Vérifions en enregistrant enfin notre don :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9001, 'Bernard', 50, DATE '2027-01-18');

1 row created.

SQL> COMMIT;

Commit complete.

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3306      33450.5
```

Le don de Bernard (c'est lui qui a payé, il se sentait un peu coupable) est enregistré, et tous les précédents sont là.

::: remember
Perdre un fichier de données, base ouverte, c'est **quatre commandes**, toujours dans le même ordre :

1. `ALTER DATABASE DATAFILE n OFFLINE;`
2. `RESTORE DATAFILE n;`
3. `RECOVER DATAFILE n;`
4. `ALTER DATABASE DATAFILE n ONLINE;`
:::

### Tout un tablespace d'un coup

Un tablespace peut compter dix fichiers. S'ils sont sur le disque qui vient de lâcher, on ne va pas taper quarante commandes. RMAN accepte aussi un nom de tablespace, et le bloc `RUN` du chapitre 14 permet de tout enchaîner. Bernard ? Encore une fois, s'il te plaît.

```console
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/refuge01.dbf
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL/refuge01.dbf
ls: cannot access '/u01/app/oracle/oradata/ORCL/refuge01.dbf': No such file or directory
```

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RUN {
2>   ALTER TABLESPACE refuge_data OFFLINE IMMEDIATE;
3>   RESTORE TABLESPACE refuge_data;
4>   RECOVER TABLESPACE refuge_data;
5>   ALTER TABLESPACE refuge_data ONLINE;
6> }
Statement processed

Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=509 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=510 device type=DISK

channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00005 to /u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_4u5cr8ad_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_4u5cr8ad_1_1.bkp tag=TAG20270118T082224
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:01
Finished restore at 18-JAN-27

Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2

starting media recovery

archived log for thread 1 with sequence 32 is already on disk as file /u01/app/oracle/archivelog/1_32_1252283503.dbf
archived log for thread 1 with sequence 33 is already on disk as file /u01/app/oracle/archivelog/1_33_1252283503.dbf
archived log for thread 1 with sequence 34 is already on disk as file /u01/app/oracle/archivelog/1_34_1252283503.dbf
archived log for thread 1 with sequence 35 is already on disk as file /u01/app/oracle/archivelog/1_35_1252283503.dbf
archived log for thread 1 with sequence 36 is already on disk as file /u01/app/oracle/archivelog/1_36_1252283503.dbf
archived log file name=/u01/app/oracle/archivelog/1_32_1252283503.dbf thread=1 sequence=32
archived log file name=/u01/app/oracle/archivelog/1_33_1252283503.dbf thread=1 sequence=33
archived log file name=/u01/app/oracle/archivelog/1_34_1252283503.dbf thread=1 sequence=34
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27

Statement processed
```

Notez le mot `IMMEDIATE`. Un simple `OFFLINE` demande à Oracle de ranger le tablespace avant de le fermer, donc d'**écrire** dans ses fichiers : impossible, il n'y en a plus. `OFFLINE IMMEDIATE` ferme la porte sans ranger. Le prix à payer, c'est qu'il faudra un `RECOVER` avant de la rouvrir. Ça tombe bien, c'était prévu.

### Quand c'est SYSTEM qui disparaît

::: question
Et si Bernard avait supprimé `system01.dbf` ?
:::

Bonne question. `SYSTEM` contient le **dictionnaire** : la liste des tables, des utilisateurs, des droits… Sans lui, Oracle ne sait plus rien de lui-même. Essayons quand même notre recette :

```console
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/system01.dbf
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL/system01.dbf
ls: cannot access '/u01/app/oracle/oradata/ORCL/system01.dbf': No such file or directory
```

```sqlplus
SQL> ALTER DATABASE DATAFILE 1 OFFLINE;
ALTER DATABASE DATAFILE 1 OFFLINE
*
ERROR at line 1:
ORA-01541: system tablespace cannot be brought offline; shut down if necessary
```

Refusé, et le message donne la marche à suivre : *shut down if necessary*. On n'opère pas le cerveau pendant que le patient fait son jogging. Cette fois, il faut arrêter la base :

```sqlplus
SQL> SHUTDOWN IMMEDIATE
ORA-01116: error in opening database file 1
ORA-01110: data file 1: '/u01/app/oracle/oradata/ORCL/system01.dbf'
ORA-27041: unable to open file
Linux-x86_64 Error: 2: No such file or directory
Additional information: 3
```

::: question
Même l'arrêt est refusé ?
:::

Oui. `SHUTDOWN IMMEDIATE` est un arrêt propre : Oracle veut écrire un dernier point de reprise dans **tous** les fichiers, y compris celui qui n'existe plus. C'est l'un des rares cas où le bouton rouge est le bon :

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
Database mounted.
ORA-01157: cannot identify/lock data file 1 - see DBWR trace file
ORA-01110: data file 1: '/u01/app/oracle/oradata/ORCL/system01.dbf'
```

Le démarrage s'arrête en chemin. L'instance est lancée, le fichier de contrôle est lu (`Database mounted.`), mais Oracle ne trouve pas le fichier 1 et n'ouvre pas : `ORA-01157`. C'est exactement l'état qu'il nous faut. Base **montée**, aucun fichier n'est en service, et RMAN peut tous les réécrire. Pas besoin d'`OFFLINE` :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> RESTORE DATAFILE 1;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=517 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=518 device type=DISK

channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00001 to /u01/app/oracle/oradata/ORCL/system01.dbf
channel ORA_DISK_1: restoring section 1 of 3
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_4r5cr8a0_1_1.bkp
channel ORA_DISK_2: starting datafile backup set restore
channel ORA_DISK_2: specifying datafile(s) to restore from backup set
channel ORA_DISK_2: restoring datafile 00001 to /u01/app/oracle/oradata/ORCL/system01.dbf
channel ORA_DISK_2: restoring section 2 of 3
channel ORA_DISK_2: reading from backup piece /sauvegardes/ORCL_20270118_4r5cr8a0_2_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_4r5cr8a0_1_1.bkp tag=TAG20270118T082224
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:06
channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00001 to /u01/app/oracle/oradata/ORCL/system01.dbf
channel ORA_DISK_1: restoring section 3 of 3
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_4r5cr8a0_3_1.bkp
channel ORA_DISK_2: piece handle=/sauvegardes/ORCL_20270118_4r5cr8a0_2_1.bkp tag=TAG20270118T082224
channel ORA_DISK_2: restored backup piece 2
channel ORA_DISK_2: restore complete, elapsed time: 00:00:06
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_4r5cr8a0_3_1.bkp tag=TAG20270118T082224
channel ORA_DISK_1: restored backup piece 3
channel ORA_DISK_1: restore complete, elapsed time: 00:00:04
Finished restore at 18-JAN-27

RMAN> RECOVER DATAFILE 1;
Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2

starting media recovery

archived log for thread 1 with sequence 32 is already on disk as file /u01/app/oracle/archivelog/1_32_1252283503.dbf
archived log for thread 1 with sequence 33 is already on disk as file /u01/app/oracle/archivelog/1_33_1252283503.dbf
archived log for thread 1 with sequence 34 is already on disk as file /u01/app/oracle/archivelog/1_34_1252283503.dbf
archived log for thread 1 with sequence 35 is already on disk as file /u01/app/oracle/archivelog/1_35_1252283503.dbf
archived log for thread 1 with sequence 36 is already on disk as file /u01/app/oracle/archivelog/1_36_1252283503.dbf
archived log file name=/u01/app/oracle/archivelog/1_32_1252283503.dbf thread=1 sequence=32
archived log file name=/u01/app/oracle/archivelog/1_33_1252283503.dbf thread=1 sequence=33
archived log file name=/u01/app/oracle/archivelog/1_34_1252283503.dbf thread=1 sequence=34
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27

RMAN> ALTER DATABASE OPEN;
Statement processed
```

Au passage, regardez les `restoring section 1 of 3` : au chapitre 15, nous avions découpé le « piano » en trois morceaux pour le sauvegarder plus vite. RMAN s'en souvient, et le restaure lui aussi en trois morceaux, sur deux canaux.

Voici donc la règle, qui tient en un tableau :

| Fichier perdu | Base ouverte ? | La recette |
|---|---|---|
| un tablespace ordinaire (`USERS`, `REFUGE_DATA`…) | oui, elle le reste | `OFFLINE`, `RESTORE`, `RECOVER`, `ONLINE` |
| `SYSTEM` | non | `SHUTDOWN ABORT`, `STARTUP MOUNT`, `RESTORE`, `RECOVER`, `OPEN` |
| le tablespace d'annulation en service (`UNDOTBS1`) | non | la même que pour `SYSTEM` |

### Le disque est mort : restaurer ailleurs

Jusqu'ici, le fichier avait disparu, mais son dossier existait toujours. Dans la vraie vie, c'est souvent le **disque** qui meurt, et il n'y a plus d'endroit où remettre le fichier. Il faut le restaurer ailleurs.

Préparons un nouvel emplacement, `/u02`, comme si l'on venait d'installer un disque neuf, puis perdons le fichier des photos :

```console
root@srv-ora:~# mkdir -p /u02/oradata/ORCL
root@srv-ora:~# chown -R oracle:oinstall /u02/oradata
root@srv-ora:~# ls -ld /u02/oradata/ORCL
drwxr-xr-x 2 oracle oinstall 4096 Jan 18 08:23 /u02/oradata/ORCL
```

```console
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/photos01.dbf
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL/photos01.dbf
ls: cannot access '/u01/app/oracle/oradata/ORCL/photos01.dbf': No such file or directory
```

Deux nouvelles commandes entrent en scène :

- **`SET NEWNAME FOR DATAFILE 7 TO '…'`** dit à RMAN : « quand tu restaureras le fichier 7, écris-le ici » ;
- **`SWITCH DATAFILE ALL`** dit à la base : « et désormais, c'est là que tu le trouveras ».

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RUN {
2>   ALTER DATABASE DATAFILE 7 OFFLINE;
3>   SET NEWNAME FOR DATAFILE 7 TO '/u02/oradata/ORCL/photos01.dbf';
4>   RESTORE DATAFILE 7;
5>   SWITCH DATAFILE ALL;
6>   RECOVER DATAFILE 7;
7>   ALTER DATABASE DATAFILE 7 ONLINE;
8> }
Statement processed

executing command: SET NEWNAME

Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=521 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=522 device type=DISK

channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00007 to /u02/oradata/ORCL/photos01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_4u5cr8ad_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_4u5cr8ad_1_1.bkp tag=TAG20270118T082224
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:01
Finished restore at 18-JAN-27

datafile 7 switched to datafile copy
input datafile copy RECID=171 STAMP=1254990181 file name=/u02/oradata/ORCL/photos01.dbf

Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2

starting media recovery

archived log for thread 1 with sequence 32 is already on disk as file /u01/app/oracle/archivelog/1_32_1252283503.dbf
archived log for thread 1 with sequence 33 is already on disk as file /u01/app/oracle/archivelog/1_33_1252283503.dbf
archived log for thread 1 with sequence 34 is already on disk as file /u01/app/oracle/archivelog/1_34_1252283503.dbf
archived log for thread 1 with sequence 35 is already on disk as file /u01/app/oracle/archivelog/1_35_1252283503.dbf
archived log for thread 1 with sequence 36 is already on disk as file /u01/app/oracle/archivelog/1_36_1252283503.dbf
archived log file name=/u01/app/oracle/archivelog/1_32_1252283503.dbf thread=1 sequence=32
archived log file name=/u01/app/oracle/archivelog/1_33_1252283503.dbf thread=1 sequence=33
archived log file name=/u01/app/oracle/archivelog/1_34_1252283503.dbf thread=1 sequence=34
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27

Statement processed
```

::: question
Pourquoi deux commandes ? Si je dis à RMAN d'écrire ailleurs, il pourrait prévenir la base lui-même !
:::

Parce que ce sont deux choses différentes. `SET NEWNAME` ne concerne que RMAN, et seulement pendant ce bloc `RUN` : il pose un fichier à un endroit. La base, elle, lit les chemins dans son **fichier de contrôle**, et rien ne l'a prévenue. `SWITCH` y corrige l'adresse. Sans lui, `RECOVER` chercherait encore le fichier à l'ancien endroit… et ne le trouverait pas.

C'est aussi pour cela que l'ordre compte : `RESTORE`, puis `SWITCH`, puis `RECOVER`.

```sqlplus
SQL> COLUMN name FORMAT a45
SQL> SELECT file#, status, name FROM v$datafile ORDER BY file#;

     FILE# STATUS  NAME
---------- ------- ---------------------------------------------
         1 SYSTEM  /u01/app/oracle/oradata/ORCL/system01.dbf
         2 ONLINE  /u01/app/oracle/oradata/ORCL/sysaux01.dbf
         3 ONLINE  /u01/app/oracle/oradata/ORCL/undotbs01.dbf
         4 ONLINE  /u01/app/oracle/oradata/ORCL/users01.dbf
         5 ONLINE  /u01/app/oracle/oradata/ORCL/refuge01.dbf
         6 ONLINE  /u01/app/oracle/oradata/ORCL/archives01.dbf
         7 ONLINE  /u02/oradata/ORCL/photos01.dbf

7 rows selected.
```

Le fichier 7 habite désormais dans `/u02`. Les tables qu'il contient n'ont pas bougé : pour les utilisateurs, rien n'a changé.

::: info
Si c'est tout un disque qui est mort, on n'écrit pas une ligne par fichier. `SET NEWNAME FOR DATABASE TO '/u02/oradata/ORCL/%b';` déplace tous les fichiers d'un coup : `%b` est remplacé par le nom de chaque fichier, sans son dossier.
:::

### La roue de secours

Restaurer notre fichier a pris une seconde. Un fichier de 2 To, lui, prendra des heures, même avec quatre canaux. Et si le fichier de rechange était déjà là, prêt à l'emploi ?

C'est le retour de la **copie image**, rencontrée au chapitre 10. Contrairement à un jeu de sauvegarde, c'est une copie exacte du fichier : Oracle peut s'en servir **telle quelle**. Posons-en une sur le nouveau disque :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP AS COPY DATAFILE 5 FORMAT '/u02/oradata/ORCL/refuge01.dbf';
Starting backup at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=526 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=527 device type=DISK
channel ORA_DISK_1: starting datafile copy
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
output file name=/u02/oradata/ORCL/refuge01.dbf tag=TAG20270118T082302 RECID=172 STAMP=1254990183
channel ORA_DISK_1: datafile copy complete, elapsed time: 00:00:01
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-08 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

La vie continue, Bella trouve une famille… et Bernard passe par là.

```sqlplus
SQL> UPDATE refuge.animaux SET statut = 'ADOPTE' WHERE nom = 'Bella';

1 row updated.

SQL> COMMIT;

Commit complete.
```

```console
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/refuge01.dbf
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL/refuge01.dbf
ls: cannot access '/u01/app/oracle/oradata/ORCL/refuge01.dbf': No such file or directory
```

Pas de `RESTORE` cette fois. On dit simplement à la base d'utiliser la copie :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> ALTER DATABASE DATAFILE 5 OFFLINE;
using target database control file instead of recovery catalog
Statement processed

RMAN> SWITCH DATAFILE 5 TO COPY;
datafile 5 switched to datafile copy "/u02/oradata/ORCL/refuge01.dbf"

RMAN> RECOVER DATAFILE 5;
Starting recover at 18-JAN-27
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=531 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=532 device type=DISK

starting media recovery
media recovery complete, elapsed time: 00:00:01

Finished recover at 18-JAN-27

RMAN> ALTER DATABASE DATAFILE 5 ONLINE;
Statement processed
```

`SWITCH DATAFILE 5 TO COPY` n'a rien copié du tout : il a changé une adresse dans le fichier de contrôle. Que le fichier fasse 50 Mo ou 2 To, c'est instantané. Il ne reste qu'à rejouer ce qui s'est passé depuis la copie :

```sqlplus
SQL> SELECT nom, statut FROM refuge.animaux WHERE nom = 'Bella';

NOM             STATUT
--------------- ----------
Bella           ADOPTE
```

La copie datait d'**avant** l'adoption de Bella, et Bella est bien adoptée : le journal a encore fait son travail.

::: question
Mais maintenant, je roule avec ma roue de secours. Et si elle crève ?
:::

Excellent réflexe ! Refaites-vous vite une copie. Le plus élégant est de la faire à l'emplacement d'origine, puis de basculer dans l'autre sens, à un moment calme :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP AS COPY DATAFILE 5 FORMAT '/u01/app/oracle/oradata/ORCL/refuge01.dbf';
Starting backup at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=536 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=537 device type=DISK
channel ORA_DISK_1: starting datafile copy
input datafile file number=00005 name=/u02/oradata/ORCL/refuge01.dbf
output file name=/u01/app/oracle/oradata/ORCL/refuge01.dbf tag=TAG20270118T082305 RECID=174 STAMP=1254990186
channel ORA_DISK_1: datafile copy complete, elapsed time: 00:00:01
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-09 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27

RMAN> ALTER DATABASE DATAFILE 5 OFFLINE;
Statement processed

RMAN> SWITCH DATAFILE 5 TO COPY;
datafile 5 switched to datafile copy "/u01/app/oracle/oradata/ORCL/refuge01.dbf"

RMAN> RECOVER DATAFILE 5;
Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2

starting media recovery
media recovery complete, elapsed time: 00:00:01

Finished recover at 18-JAN-27

RMAN> ALTER DATABASE DATAFILE 5 ONLINE;
Statement processed

RMAN> LIST COPY OF DATAFILE 5;
List of Datafile Copies
=======================

Key     File S Completion Time Ckp SCN    Ckp Time        Sparse
------- ---- - --------------- ---------- --------------- ------
166     5    A 18-JAN-27       1000941    18-JAN-27       NO
        Name: /u02/oradata/ORCL/refuge01.dbf
        Tag: TAG20270118T082302
```

Regardez la fin de la sortie : l'ancien fichier, dans `/u02`, est maintenant enregistré comme une copie. Les deux fichiers ont simplement échangé leurs rôles, et vous avez de nouveau une roue de secours dans le coffre.

::: info
Cette copie, on peut la garder presque à jour avec les sauvegardes incrémentales du chapitre 11 : `BACKUP INCREMENTAL LEVEL 1 FOR RECOVER OF COPY`, suivi de `RECOVER COPY OF DATABASE`, y applique chaque nuit les seuls blocs modifiés. Le jour de l'accident, il n'y a presque plus rien à rejouer. C'est la stratégie préférée des grosses bases pressées.
:::

### Le fichier qu'on n'a jamais sauvegardé

Voici un cas qui donne des sueurs froides. Ce midi, vous créez un tablespace pour suivre les soins des animaux. La première ligne est pour Gribouille, qui a eu son vaccin :

```sqlplus
SQL> CREATE TABLESPACE refuge_soins DATAFILE '/u01/app/oracle/oradata/ORCL/soins01.dbf' SIZE 20M;

Tablespace created.

SQL> ALTER USER refuge QUOTA UNLIMITED ON refuge_soins;

User altered.

SQL> CREATE TABLE refuge.soins (soin_id NUMBER PRIMARY KEY, animal_id NUMBER, jour DATE, acte VARCHAR2(30)) TABLESPACE refuge_soins;

Table created.

SQL> INSERT INTO refuge.soins VALUES (1, 8, DATE '2027-01-18', 'Vaccin');

1 row created.

SQL> COMMIT;

Commit complete.
```

```console
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/soins01.dbf
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL/soins01.dbf
ls: cannot access '/u01/app/oracle/oradata/ORCL/soins01.dbf': No such file or directory
```

La prochaine sauvegarde est cette nuit. Il n'existe donc **aucune** sauvegarde de ce fichier. RMAN vous l'aurait dit, si vous le lui aviez demandé :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> REPORT NEED BACKUP;
using target database control file instead of recovery catalog
RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
Report of files that must be backed up to satisfy 7 days recovery window
File Days  Name
---- ----- -----------------------------------------------------
8    7     /u01/app/oracle/oradata/ORCL/soins01.dbf
```

::: question
Alors là, c'est fichu ?
:::

Tentons quand même notre recette, sans trop y croire :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> ALTER DATABASE DATAFILE 8 OFFLINE;
using target database control file instead of recovery catalog
Statement processed

RMAN> RESTORE DATAFILE 8;
Starting restore at 18-JAN-27
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=543 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=544 device type=DISK

creating datafile file number=8 name=/u01/app/oracle/oradata/ORCL/soins01.dbf
restore not done; all files read only, offline, excluded, or already restored
Finished restore at 18-JAN-27

RMAN> RECOVER DATAFILE 8;
Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2

starting media recovery
media recovery complete, elapsed time: 00:00:01

Finished recover at 18-JAN-27

RMAN> ALTER DATABASE DATAFILE 8 ONLINE;
Statement processed
```

```sqlplus
SQL> SELECT * FROM refuge.soins;

   SOIN_ID  ANIMAL_ID JOUR      ACTE
---------- ---------- --------- ------------------------------
         1          8 18-JAN-27 Vaccin
```

Gribouille est bien vacciné ! Que s'est-il passé ? Tout est dans cette ligne :

`creating datafile file number=8 name=…/soins01.dbf`

RMAN n'a rien trouvé à restaurer, alors il a **recréé** le fichier, vide, tel qu'il était à sa naissance : le fichier de contrôle connaît sa taille et sa date de création. Puis `RECOVER` a rejoué **toute** sa vie depuis le journal : la création de la table, l'insertion, tout.

::: remember
Tant que vous avez **tous les journaux** depuis la création d'un fichier, ce fichier n'est pas perdu, même sans aucune sauvegarde. Les journaux archivés ne sont pas un complément de la sauvegarde : ils en sont la moitié.
:::

::: warning
Ce n'est pas une raison pour s'en contenter. Rejouer un vaccin, c'est rapide ; rejouer trois mois d'activité, non. Et cela ne marche que si la création du fichier est postérieure au plus ancien journal conservé, et si le fichier de contrôle est toujours là. Après avoir ajouté un fichier, faites une sauvegarde.
:::

### Le fichier temporaire

Il reste un fichier dont nous n'avons jamais parlé, et que RMAN n'a jamais sauvegardé : `temp01.dbf`. C'est le brouillon d'Oracle, l'endroit où il pose les tris trop gros pour la mémoire. Rien de durable n'y est jamais écrit. S'il disparaît ?

```console
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/temp01.dbf
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL/temp01.dbf
ls: cannot access '/u01/app/oracle/oradata/ORCL/temp01.dbf': No such file or directory
```

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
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

Aucune erreur. Le journal d'alerte raconte la suite :

```console
oracle@srv-ora:~$ grep 'tempfile' /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log
Re-creating tempfile /u01/app/oracle/oradata/ORCL/temp01.dbf
oracle@srv-ora:~$ ls -l /u01/app/oracle/oradata/ORCL/temp01.dbf
-rw-r----- 1 oracle oinstall 104865792 Jan 18 08:23 /u01/app/oracle/oradata/ORCL/temp01.dbf
```

À l'ouverture, Oracle a vu que son brouillon manquait et en a pris un neuf. Voilà pourquoi RMAN ne s'en occupe pas : on ne sauvegarde pas une feuille de brouillon.

::: info
Pas envie de redémarrer ? Base ouverte, on ajoute un brouillon neuf et on retire l'ancien :
`ALTER TABLESPACE temp ADD TEMPFILE '…/temp02.dbf' SIZE 100M;` puis `ALTER TABLESPACE temp DROP TEMPFILE '…/temp01.dbf';`.
:::

### Exercice

Bernard a suivi vos conseils : il ne supprime plus qu'**un** fichier à la fois. Enfin, presque. Ce soir, il en manque deux : `users01.dbf` et `soins01.dbf`.

Préparez l'accident :

```console
oracle@srv-ora:~$ rm /u01/app/oracle/oradata/ORCL/users01.dbf /u01/app/oracle/oradata/ORCL/soins01.dbf
oracle@srv-ora:~$ ls /u01/app/oracle/oradata/ORCL/users01.dbf /u01/app/oracle/oradata/ORCL/soins01.dbf
ls: cannot access '/u01/app/oracle/oradata/ORCL/users01.dbf': No such file or directory
ls: cannot access '/u01/app/oracle/oradata/ORCL/soins01.dbf': No such file or directory
```

Puis, base ouverte du début à la fin :

1. trouvez, avec une seule requête, les fichiers perdus ;
2. réparez les deux avec **un seul** bloc `RUN` (indice : `RESTORE DATAFILE 4, 8;` est permis) ;
3. avant de regarder la sortie, devinez : lequel sera restauré, lequel sera recréé ? ;
4. prouvez que plus aucun fichier n'a de problème ;
5. faites ce qu'il aurait fallu faire dès midi.

#### Correction

```sqlplus
SQL> SELECT file#, online_status, error FROM v$recover_file;

     FILE# ONLINE_
---------- -------
ERROR
-----------------------------------------------------------------
         4 ONLINE
FILE NOT FOUND

         8 ONLINE
FILE NOT FOUND
```

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RUN {
2>   ALTER DATABASE DATAFILE 4, 8 OFFLINE;
3>   RESTORE DATAFILE 4, 8;
4>   RECOVER DATAFILE 4, 8;
5>   ALTER DATABASE DATAFILE 4, 8 ONLINE;
6> }
Statement processed

Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=551 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=552 device type=DISK

creating datafile file number=8 name=/u01/app/oracle/oradata/ORCL/soins01.dbf
channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00004 to /u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_4u5cr8ad_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_4u5cr8ad_1_1.bkp tag=TAG20270118T082224
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:02
Finished restore at 18-JAN-27

Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2

starting media recovery

archived log for thread 1 with sequence 32 is already on disk as file /u01/app/oracle/archivelog/1_32_1252283503.dbf
archived log for thread 1 with sequence 33 is already on disk as file /u01/app/oracle/archivelog/1_33_1252283503.dbf
archived log for thread 1 with sequence 34 is already on disk as file /u01/app/oracle/archivelog/1_34_1252283503.dbf
archived log for thread 1 with sequence 35 is already on disk as file /u01/app/oracle/archivelog/1_35_1252283503.dbf
archived log for thread 1 with sequence 36 is already on disk as file /u01/app/oracle/archivelog/1_36_1252283503.dbf
archived log file name=/u01/app/oracle/archivelog/1_32_1252283503.dbf thread=1 sequence=32
archived log file name=/u01/app/oracle/archivelog/1_33_1252283503.dbf thread=1 sequence=33
archived log file name=/u01/app/oracle/archivelog/1_34_1252283503.dbf thread=1 sequence=34
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27

Statement processed
```

Le fichier 4 vient de la sauvegarde de ce matin. Le fichier 8, lui, n'a toujours pas été sauvegardé (nous l'avions réparé, pas sauvegardé !) : RMAN le recrée une deuxième fois. Le `RECOVER`, lui, s'occupe des deux en une seule passe sur les journaux.

```sqlplus
SQL> SELECT file#, online_status, error FROM v$recover_file;

no rows selected

SQL> SELECT * FROM refuge.soins;

   SOIN_ID  ANIMAL_ID JOUR      ACTE
---------- ---------- --------- ------------------------------
         1          8 18-JAN-27 Vaccin
```

`no rows selected` : la plus belle réponse que puisse donner `V$RECOVER_FILE`. Et pour finir, la sauvegarde que nous aurions dû faire à midi :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE PLUS ARCHIVELOG DELETE INPUT;
Starting backup at 18-JAN-27
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=556 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=557 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=33 RECID=32 STAMP=1254990161
input archived log thread=1 sequence=34 RECID=33 STAMP=1254990161
input archived log thread=1 sequence=35 RECID=34 STAMP=1254990161
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
channel ORA_DISK_2: starting archived log backup set
[... 55 lignes omises ...]
channel ORA_DISK_1: deleting archived log(s)
archived log file name=/u01/app/oracle/archivelog/1_38_1252283503.dbf RECID=37 STAMP=1254990209
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-0a comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

Les nouveaux emplacements, le nouveau tablespace : tout y est. La base est prête pour le chapitre suivant. Et c'est tant mieux, parce que cette fois, nous n'allons pas perdre un fichier. Nous allons les perdre **tous**.

::: summary
- Premier réflexe devant un fichier perdu : **`V$RECOVER_FILE`**. `FILE NOT FOUND` dans la colonne `ERROR` veut dire disparu ; une colonne vide, simplement en retard.
- Base ouverte, un fichier ordinaire se répare en quatre temps : **`OFFLINE`, `RESTORE`, `RECOVER`, `ONLINE`**. Le reste de la base continue de travailler.
- Oublier l'`OFFLINE` donne `ORA-19573` : RMAN ne réécrit pas un fichier en service.
- **`SYSTEM`** et le tablespace d'annulation ne se mettent pas hors ligne : `SHUTDOWN ABORT`, `STARTUP MOUNT`, puis on répare base montée.
- **`SET NEWNAME`** restaure à un autre endroit, **`SWITCH DATAFILE ALL`** met l'adresse à jour dans le fichier de contrôle.
- **`SWITCH DATAFILE n TO COPY`** met une copie image en service sans rien copier : c'est la réparation la plus rapide qui soit.
- Un fichier **jamais sauvegardé** est recréé vide par `RESTORE`, puis reconstruit par `RECOVER`, si tous les journaux depuis sa création existent encore.
- Un **fichier temporaire** perdu est recréé tout seul à l'ouverture.
:::
