## TP : une panne, un chronomètre, et vous

Voilà six chapitres que je vous tiens la main. Je casse, j'explique, vous réparez. C'est confortable, et c'est exactement ce que vous n'aurez pas un vrai jour de panne : personne ne vous dira « aujourd'hui, nous allons parler du fichier de contrôle ». Vous aurez un message d'erreur, un téléphone qui sonne, et Bernard, debout derrière vous, qui demande si c'est grave.

Ce chapitre vous met dans cette situation. Trois appels, du plus simple au plus terrible. Aucune commande nouvelle : vous savez déjà tout ce qu'il faut.

### Les règles du jeu

1. Pour chaque appel, je vous donne **ce qui est arrivé** au serveur, à taper dans le terminal sans trop réfléchir, puis **ce que l'on vous dit au téléphone**. Rien d'autre.
2. Dès que vous avez raccroché, lancez un chronomètre. Un vrai : votre téléphone fera l'affaire.
3. Réparez. Arrêtez le chronomètre quand la base est **ouverte** et que vous avez **vérifié** les données.
4. Des indices suivent chaque appel. Les prendre n'est pas tricher, mais notez-le à côté de votre temps.
5. La solution vient après. Lisez-la même si vous avez réussi : il y a souvent plusieurs chemins.

::: question
Et si je m'enfonce ? Si je casse tout en essayant de réparer ?
:::

Alors vous aurez appris quelque chose, et sans rien coûter au Refuge. Allez voir la solution, comprenez où votre chemin s'est écarté du sien, et reprenez. Mieux encore : cliquez sur **Enregistrer** (chapitre 2) **avant** chaque appel, et vous pourrez rejouer la panne autant de fois que vous voudrez. C'est le grand luxe d'un simulateur : ici, on a le droit de se tromper. Profitez-en.

### Cinq questions avant de toucher au clavier

Le pire ennemi, ce n'est pas la panne. C'est la première commande, tapée trop vite, qui transforme un petit problème en gros. Avant de réparer, un bon administrateur se pose toujours les cinq mêmes questions, dans cet ordre :

| La question | Où trouver la réponse |
|---|---|
| 1. Dans quel état est l'instance ? | `SELECT status FROM v$instance;` |
| 2. Qu'est-ce qui manque, **exactement** ? | le message d'erreur, le journal d'alerte, `V$RECOVER_FILE`, `ls` |
| 3. Qu'est-ce qui a **survécu** ? | `ls` encore : l'autre fichier de contrôle, les journaux, les sauvegardes |
| 4. Quel est le plus petit geste qui suffit ? | un bloc, un fichier, un tablespace, la base ? |
| 5. Qu'est-ce que je vais perdre ? | jusqu'où vont les journaux que j'ai encore |

Recopiez ce tableau sur une feuille, une vraie, en papier. Le jour où le serveur est tombé, le fichier `procedure.txt` qui était dessus est tombé avec.

::: remember
On ne répare pas ce que l'on n'a pas identifié. Trente secondes à regarder en font gagner trente minutes.
:::

### Premier appel : « Les photos ne s'affichent plus »

*Difficulté : facile. Temps accordé : 15 minutes.*

Il est 15 heures. Le Garage des Lilas vient de faire un don, que l'on enregistre :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9005, 'Garage des Lilas', 120, DATE '2027-01-18');

1 row created.

SQL> COMMIT;

Commit complete.
```

Puis, dans la salle des machines, le second disque du serveur rend l'âme. Tapez ceci, et oubliez-le aussitôt :

```console
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ rm /u02/oradata/ORCL/*
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ ls -l /u02/oradata/ORCL
total 0
```

Votre téléphone sonne. C'est Bernard : « Je n'ai touché à rien, mais les photos des animaux ne s'affichent plus. Et maintenant plus rien ne marche. C'est grave ? »

**Chronomètre !**

::: info
**Indice 1.** Deux fichiers habitaient ce disque, pas un seul. Oracle ne vous parlera que du premier qui le gêne.

**Indice 2.** L'un des deux a un jumeau, en parfaite santé, sur l'autre disque.
:::

#### Une solution

On commence par regarder. Bernard dit « plus rien ne marche » : voyons cela.

```sqlplus
SQL> SELECT COUNT(*) FROM refuge.animaux;

  COUNT(*)
----------
        12

SQL> ALTER SYSTEM CHECKPOINT;
ALTER SYSTEM CHECKPOINT
*
ERROR at line 1:
ORA-03113: end-of-file on communication channel
Process ID: 1955
Session ID: 754 Serial number: 5625
```

La première requête répond encore, puis l'instance s'effondre sous nos yeux : `ORA-03113`, la connexion est coupée. Une instance qui meurt toute seule, c'est presque toujours un fichier **vital** qui manque. Essayons de la relancer :

```sqlplus
SQL> STARTUP
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
ORA-00205: error in identifying control file, check alert log for more info
```

`ORA-00205` : vous le reconnaissez, c'est le chapitre 20. Le fichier de contrôle. Lequel des deux ? Le message nous envoie au journal d'alerte :

```console
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ tail -5 /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log
ORA-00202: control file: '/u02/oradata/ORCL/control02.ctl'
ORA-27037: unable to obtain file status
Linux-x86_64 Error: 2: No such file or directory
Additional information: 7
ORA-205 signalled during: ALTER DATABASE   MOUNT...
```

`control02.ctl`, sur `/u02`. Avant de courir chercher une sauvegarde, la question 3 : qu'est-ce qui a survécu ?

```console
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ ls -l /u02/oradata/ORCL /u01/app/oracle/oradata/ORCL/control01.ctl
-rw-r----- 1 oracle oinstall 15941632 Jan 18 14:17 /u01/app/oracle/oradata/ORCL/control01.ctl

/u02/oradata/ORCL:
total 0
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ cp /u01/app/oracle/oradata/ORCL/control01.ctl /u02/oradata/ORCL/control02.ctl
```

Le disque est vide, mais `control01.ctl` est là. Une copie suffit : le fichier de contrôle est réparé, il est à jour, et l'on n'a rien restauré.

Deuxième marche, la montée, puis l'ouverture :

```sqlplus
SQL> ALTER DATABASE MOUNT;

Database altered.

SQL> ALTER DATABASE OPEN;
ALTER DATABASE OPEN
*
ERROR at line 1:
ORA-01157: cannot identify/lock data file 7 - see DBWR trace file
ORA-01110: data file 7: '/u02/oradata/ORCL/photos01.dbf'

SQL> SELECT file#, online_status, error FROM v$recover_file;

     FILE# ONLINE_
---------- -------
ERROR
-----------------------------------------------------------------
         7 ONLINE
FILE NOT FOUND
```

Et voilà le piège de cet appel. **Une panne peut en cacher une autre.** Le fichier de contrôle manquait, donc Oracle n'est jamais allé jusqu'aux fichiers de données. Maintenant qu'il y arrive, il découvre que `photos01.dbf` manque aussi. Celui-là n'a pas de jumeau, c'est un travail pour RMAN :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> RESTORE DATAFILE 7;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=760 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=761 device type=DISK

channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00007 to /u02/oradata/ORCL/photos01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_6e5crt3p_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_6e5crt3p_1_1.bkp tag=TAG20270118T141729
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:01
Finished restore at 18-JAN-27

RMAN> RECOVER DATAFILE 7;
Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2

starting media recovery

archived log for thread 1 with sequence 4 is already on disk as file /u01/app/oracle/archivelog/1_4_1255011416.dbf
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27

RMAN> ALTER DATABASE OPEN;
Statement processed
```

Un seul fichier restauré, pas toute la base. Et la vérification, sans laquelle on n'arrête pas le chronomètre :

```sqlplus
SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3310      34175.5

SQL> SELECT file#, online_status, error FROM v$recover_file;

no rows selected
```

3310 dons : celui du Garage des Lilas est là. Rien n'est perdu, et `V$RECOVER_FILE` est vide.

::: warning
Le disque de `/u02` était mort. Dans notre lab, il est revenu tout de suite, vide et en bonne santé. En vrai, il faudrait d'abord le remplacer, ou bien restaurer ailleurs avec `SET NEWNAME` (chapitre 17) et retirer `control02.ctl` du paramètre `CONTROL_FILES`.
:::

### Deuxième appel : « J'ai fait un peu de ménage »

*Difficulté : moyenne. Temps accordé : 20 minutes.*

Une heure plus tard. Un nouveau don, et une sauvegarde des journaux archivés, comme on le fait de temps en temps en cours de journée :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9006, 'Fleuriste Lavande', 45, DATE '2027-01-18');

1 row created.

SQL> COMMIT;

Commit complete.

SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.
```

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP ARCHIVELOG ALL;
Starting backup at 18-JAN-27
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=766 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=767 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=5 RECID=53 STAMP=1255017589
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
channel ORA_DISK_2: starting archived log backup set
channel ORA_DISK_2: specifying archived log(s) in backup set
input archived log thread=1 sequence=6 RECID=54 STAMP=1255017589
channel ORA_DISK_2: starting piece 1 at 18-JAN-27
channel ORA_DISK_1: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_6i5cs33l_1_1.bkp tag=TAG20270118T155949 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
channel ORA_DISK_2: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_6j5cs33l_1_1.bkp tag=TAG20270118T155949 comment=NONE
channel ORA_DISK_2: backup set complete, elapsed time: 00:00:01
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-15 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

Bernard a reçu un message : le disque de la base est plein à 80 %. Bernard est serviable. Bernard a le mot de passe d'`oracle`, et il faudra vraiment que l'on en reparle.

```console
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ rm /u01/app/oracle/archivelog/*
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ rm /u01/app/oracle/oradata/ORCL/refuge01.dbf /u01/app/oracle/oradata/ORCL/soins01.dbf
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ ls -l /u01/app/oracle/archivelog
total 0
```

Le téléphone : « C'est moi. J'ai libéré plein de place ! J'ai supprimé les vieux fichiers qui ne servaient à rien, ceux avec des numéros. Et deux autres, je ne sais plus lesquels. Par contre, la fiche de Filou ne s'ouvre plus. »

**Chronomètre !** Et une contrainte de plus : la secrétaire est en train de travailler. **Interdiction d'arrêter la base.**

::: info
**Indice 1.** La vue `V$DATAFILE_HEADER` va relire l'en-tête de chaque fichier. Elle sait tout de suite lesquels ne répondent plus.

**Indice 2.** Un fichier qui n'appartient ni à `SYSTEM` ni à l'annulation peut être mis hors ligne pendant que le reste travaille.

**Indice 3.** Vous vous inquiétez pour les journaux archivés ? Demandez-vous où il en existe une autre copie, et qui sait aller la chercher.
:::

#### Une solution

Question 1, question 2 :

```sqlplus
SQL> COLUMN name FORMAT a45
SQL> SELECT status FROM v$instance;

STATUS
------------
OPEN

SQL> SELECT d.file#, d.name, h.error
  2    FROM v$datafile d
  3    JOIN v$datafile_header h ON h.file# = d.file#
  4   WHERE h.error IS NOT NULL;

     FILE# NAME
---------- ---------------------------------------------
ERROR
-----------------------------------------------------------------
         5 /u01/app/oracle/oradata/ORCL/refuge01.dbf
FILE NOT FOUND

         8 /u01/app/oracle/oradata/ORCL/soins01.dbf
FILE NOT FOUND
```

L'instance est `OPEN`. Il manque **deux** fichiers, le 5 et le 8. La panne signalée par Bernard n'en aurait révélé qu'un : c'est pour cela qu'on interroge la vue au lieu de se fier au message d'erreur.

On les met hors ligne, on les répare, on les remet en ligne. La secrétaire ne s'arrête pas de travailler :

```sqlplus
SQL> ALTER DATABASE DATAFILE 5, 8 OFFLINE;

Database altered.

SQL> SELECT file#, online_status, error FROM v$recover_file;

     FILE# ONLINE_
---------- -------
ERROR
-----------------------------------------------------------------
         5 OFFLINE
FILE NOT FOUND

         8 OFFLINE
FILE NOT FOUND
```

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RESTORE DATAFILE 5, 8;
Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=772 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=773 device type=DISK

channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00008 to /u01/app/oracle/oradata/ORCL/soins01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_6f5crt3p_1_1.bkp
channel ORA_DISK_2: starting datafile backup set restore
channel ORA_DISK_2: specifying datafile(s) to restore from backup set
channel ORA_DISK_2: restoring datafile 00005 to /u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_2: reading from backup piece /sauvegardes/ORCL_20270118_6e5crt3p_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_6f5crt3p_1_1.bkp tag=TAG20270118T141729
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:01
channel ORA_DISK_2: piece handle=/sauvegardes/ORCL_20270118_6e5crt3p_1_1.bkp tag=TAG20270118T141729
channel ORA_DISK_2: restored backup piece 1
channel ORA_DISK_2: restore complete, elapsed time: 00:00:01
Finished restore at 18-JAN-27

RMAN> RECOVER DATAFILE 5, 8;
Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2

starting media recovery
channel ORA_DISK_1: starting archived log restore to default destination
channel ORA_DISK_1: restoring archived log
archived log thread=1 sequence=4
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_6g5crt49_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_6g5crt49_1_1.bkp tag=TAG20270118T141745
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:01
archived log file name=/u01/app/oracle/archivelog/1_4_1255011416.dbf thread=1 sequence=4
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27

RMAN> ALTER DATABASE DATAFILE 5, 8 ONLINE;
Statement processed
```

::: question
Mais Bernard avait effacé **tous** les journaux archivés ! Comment `RECOVER` a-t-il pu les rejouer ?
:::

Relisez la sortie du `RECOVER`. Il lui fallait un journal qui n'était plus sur le disque. Il a cherché dans sa liste, l'a trouvé **dans une sauvegarde**, l'en a sorti, et l'a rejoué. Vous n'avez rien eu à demander. Quant aux journaux les plus récents, ils étaient encore dans les redo logs en ligne, que Bernard n'a pas trouvés.

Cette sauvegarde-là, c'est la vôtre : celle que vous avez lancée à la fin du chapitre 21, avec `PLUS ARCHIVELOG`. Deux mots de plus, et Bernard peut effacer ce qu'il veut.

```sqlplus
SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3311      34220.5

SQL> SELECT file#, online_status, error FROM v$recover_file;

no rows selected
```

3311 dons. Chronomètre !

#### Le ménage après le ménage

La base est réparée, mais l'histoire n'est pas finie. Après un incident, on refait toujours une sauvegarde. Essayez :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
Starting backup at 18-JAN-27
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=777 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=778 device type=DISK
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of backup plus archivelog command at 01/18/2027 15:59:54
RMAN-06059: expected archived log not found, loss of archived log compromises recoverability
ORA-19625: error identifying file /u01/app/oracle/archivelog/1_39_1252283503.dbf
ORA-27037: unable to obtain file status
Linux-x86_64 Error: 2: No such file or directory
Additional information: 7
```

`RMAN-06059`. Vous rencontrerez ce message, je vous le promets : c'est ce qui arrive **chaque fois** que quelqu'un efface des journaux archivés à la main. Pour RMAN, ces journaux existent, sa liste le dit. Il ne les trouve pas, et il refuse de faire comme si de rien n'était : un journal qui manque, c'est un trou dans l'histoire de la base.

::: warning
Remarquez ce que cela veut dire pour les nuits à venir. La sauvegarde de 2 h 30 aurait échoué, elle aussi. Et la suivante. Et toutes les autres, jusqu'à ce que quelqu'un lise le journal. Bernard a libéré quelques mégaoctets, et supprimé les sauvegardes du Refuge.
:::

La cure, vous la connaissez depuis le chapitre 13 : on demande à RMAN de confronter sa liste à la réalité, puis d'oublier ce qui n'existe plus.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CROSSCHECK ARCHIVELOG ALL;
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=781 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=782 device type=DISK
validation failed for archived log
archived log file name=/u01/app/oracle/archivelog/1_39_1252283503.dbf RECID=38 STAMP=1255001294
validation failed for archived log
archived log file name=/u01/app/oracle/archivelog/1_40_1252283503.dbf RECID=39 STAMP=1255001315
validation failed for archived log
archived log file name=/u01/app/oracle/archivelog/1_1_1255001315.dbf RECID=40 STAMP=1255001316
validation failed for archived log
[... 25 lignes omises ...]
validation failed for archived log
archived log file name=/u01/app/oracle/archivelog/1_6_1255011416.dbf RECID=54 STAMP=1255017589
validation succeeded for archived log
archived log file name=/u01/app/oracle/archivelog/1_7_1255011416.dbf RECID=55 STAMP=1255017594
Crosschecked 18 objects

RMAN> DELETE NOPROMPT EXPIRED ARCHIVELOG ALL;
released channel: ORA_DISK_1
released channel: ORA_DISK_2
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=781 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=782 device type=DISK
deleted archived log
archived log file name=/u01/app/oracle/archivelog/1_39_1252283503.dbf RECID=38 STAMP=1255001294
deleted archived log
archived log file name=/u01/app/oracle/archivelog/1_40_1252283503.dbf RECID=39 STAMP=1255001315
deleted archived log
archived log file name=/u01/app/oracle/archivelog/1_1_1255001315.dbf RECID=40 STAMP=1255001316
[... 23 lignes omises ...]
archived log file name=/u01/app/oracle/archivelog/1_5_1255011416.dbf RECID=53 STAMP=1255017589
deleted archived log
archived log file name=/u01/app/oracle/archivelog/1_6_1255011416.dbf RECID=54 STAMP=1255017589
Deleted 16 EXPIRED objects
```

Et cette fois :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
Starting backup at 18-JAN-27
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=785 device type=DISK
allocated channel: ORA_DISK_2
[... 55 lignes omises ...]

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-16 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

::: info
Il existe une clause `SKIP INACCESSIBLE`, qui saute les fichiers introuvables avec un simple avertissement (`RMAN-06061`). Elle dépanne, une fois. Ne la mettez **jamais** dans un script de nuit : elle ferait taire l'alarme que vous venez d'entendre.
:::

La bonne façon de faire de la place, celle que Bernard aurait dû utiliser, c'est `DELETE ARCHIVELOG`, ou `BACKUP … DELETE INPUT` : RMAN efface alors lui-même les fichiers, et il le sait.

### Troisième appel : « Il y a eu de la fumée »

*Difficulté : redoutable. Temps accordé : 45 minutes.*

Il est 18 heures. Un donateur anonyme vient de laisser mille euros :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9007, 'Anonyme', 1000, DATE '2027-01-18');

1 row created.

SQL> COMMIT;

Commit complete.
```

Puis le serveur grille. Pas un disque : tout. On vous en a remis un autre, avec Oracle installé et des disques vides. Il ne reste **que** le partage `/sauvegardes`, parce qu'il est sur une autre machine :

```console
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ rm /u01/app/oracle/oradata/ORCL/* /u02/oradata/ORCL/* /u01/app/oracle/archivelog/*
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ rm $ORACLE_HOME/dbs/spfileORCL.ora
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ ls -l /u01/app/oracle/oradata/ORCL /u02/oradata/ORCL /u01/app/oracle/archivelog
/u01/app/oracle/archivelog:
total 0

/u01/app/oracle/oradata/ORCL:
total 0

/u02/oradata/ORCL:
total 0
```

Au téléphone, cette fois, c'est la présidente. Sa voix est très calme, ce qui n'est pas bon signe. « Il y a eu de la fumée. Bernard n'y est pour rien. Dites-moi deux choses : quand est-ce que ça remarche, et qu'est-ce qu'on a perdu ? »

**Chronomètre !**

::: info
**Indice 1.** Remontez les trois marches dans l'ordre : ce qu'il faut pour `NOMOUNT`, puis pour `MOUNT`, puis pour `OPEN`.

**Indice 2.** Sans fichier de contrôle, RMAN ne sait pas de quelle base on parle. Le numéro est écrit dans le nom de certains fichiers de `/sauvegardes`.

**Indice 3.** Le `RECOVER` va se terminer par une erreur. Lisez-la jusqu'au bout avant de paniquer : que lui manque-t-il, et ce journal existe-t-il encore quelque part ?
:::

#### Une solution

Le constat est rapide :

```sqlplus
SQL> SHUTDOWN ABORT
ORACLE instance shut down.
SQL> STARTUP
ORA-01078: failure in processing system parameters
LRM-00109: could not open parameter file '/u01/app/oracle/product/19c/dbhome_1/dbs/initORCL.ora'
```

Même le SPFILE a disparu. Il nous faut le DBID ; les autobackups le portent dans leur nom :

```console
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ ls /sauvegardes/c-*-20270118-* | tail -1
/sauvegardes/c-1603570525-20270118-16
```

**Première marche** : une instance de fortune, le SPFILE, puis la vraie instance (chapitre 20).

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

RMAN> RUN {
2> SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/sauvegardes/%F';
3> RESTORE SPFILE FROM AUTOBACKUP;
4> }
executing command: SET CONTROLFILE AUTOBACKUP FORMAT

Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=792 device type=DISK

channel ORA_DISK_1: looking for AUTOBACKUP on day: 20270118
channel ORA_DISK_1: AUTOBACKUP found: /sauvegardes/c-1603570525-20270118-16
channel ORA_DISK_1: restoring spfile from AUTOBACKUP /sauvegardes/c-1603570525-20270118-16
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

**Deuxième marche** : le fichier de contrôle, et avec lui toute la mémoire de RMAN. La base est montée ; on enchaîne sur la restauration de tous les fichiers.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (not mounted)

RMAN> SET DBID 1603570525;
executing command: SET DBID

RMAN> RUN {
2> SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/sauvegardes/%F';
3> RESTORE CONTROLFILE FROM AUTOBACKUP;
4> }
executing command: SET CONTROLFILE AUTOBACKUP FORMAT

Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=795 device type=DISK

recovery area destination: /u01/app/oracle/fast_recovery_area
database name (or database unique name) used for search: ORCL
channel ORA_DISK_1: no AUTOBACKUPS found in the recovery area
channel ORA_DISK_1: looking for AUTOBACKUP on day: 20270118
channel ORA_DISK_1: AUTOBACKUP found: /sauvegardes/c-1603570525-20270118-16
channel ORA_DISK_1: restoring control file from AUTOBACKUP /sauvegardes/c-1603570525-20270118-16
channel ORA_DISK_1: control file restore from AUTOBACKUP complete
output file name=/u01/app/oracle/oradata/ORCL/control01.ctl
output file name=/u02/oradata/ORCL/control02.ctl
Finished restore at 18-JAN-27

RMAN> ALTER DATABASE MOUNT;
released channel: ORA_DISK_1
Statement processed

RMAN> RESTORE DATABASE;
Starting restore at 18-JAN-27
Starting implicit crosscheck backup at 18-JAN-27
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=795 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=796 device type=DISK
Crosschecked 63 objects
Crosschecked 63 objects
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

channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00006 to /u01/app/oracle/oradata/ORCL/archives01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270105_2t5bpujc_1_1.bkp
channel ORA_DISK_2: starting datafile backup set restore
channel ORA_DISK_2: specifying datafile(s) to restore from backup set
channel ORA_DISK_2: restoring datafile 00002 to /u01/app/oracle/oradata/ORCL/sysaux01.dbf
channel ORA_DISK_2: restoring datafile 00003 to /u01/app/oracle/oradata/ORCL/undotbs01.dbf
channel ORA_DISK_2: restoring datafile 00004 to /u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_2: restoring datafile 00008 to /u01/app/oracle/oradata/ORCL/soins01.dbf
channel ORA_DISK_2: reading from backup piece /sauvegardes/ORCL_20270118_6o5cs33r_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270105_2t5bpujc_1_1.bkp tag=BILAN_2026
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:01
channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00001 to /u01/app/oracle/oradata/ORCL/system01.dbf
channel ORA_DISK_1: restoring datafile 00005 to /u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: restoring datafile 00007 to /u02/oradata/ORCL/photos01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_6n5cs33r_1_1.bkp
channel ORA_DISK_2: piece handle=/sauvegardes/ORCL_20270118_6o5cs33r_1_1.bkp tag=TAG20270118T155955
channel ORA_DISK_2: restored backup piece 1
channel ORA_DISK_2: restore complete, elapsed time: 00:00:18
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_6n5cs33r_1_1.bkp tag=TAG20270118T155955
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:18
Finished restore at 18-JAN-27
```

**Troisième marche** : rejouer les journaux.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> RECOVER DATABASE;
Starting recover at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=799 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=800 device type=DISK
datafile 6 not processed because file is read-only

starting media recovery
channel ORA_DISK_1: starting archived log restore to default destination
channel ORA_DISK_1: restoring archived log
archived log thread=1 sequence=9
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_6p5cs34b_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_6p5cs34b_1_1.bkp tag=TAG20270118T160011
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:01
archived log file name=/u01/app/oracle/archivelog/1_9_1255011416.dbf thread=1 sequence=9
unable to find archived log
archived log thread=1 sequence=10

RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of recover command at 01/18/2027 18:10:33
RMAN-06054: media recovery requesting unknown archived log for thread 1 with sequence 10 and starting SCN of 1001079
```

::: question
Une erreur ! J'ai raté quelque chose ?
:::

Non. Relisez-la calmement : `media recovery requesting unknown archived log`. Oracle a rejoué tous les journaux qu'il a trouvés, jusqu'au dernier. Puis il a demandé le suivant, parce qu'il ne sait pas où l'histoire s'arrête. Ce journal suivant n'a jamais été sauvegardé : il était dans les redo logs en ligne, sur le disque qui a brûlé.

Ce n'est donc pas un échec, c'est **la fin de la pellicule**. Et l'on sait précisément à quelle heure elle s'arrête :

```sqlplus
SQL> SELECT TO_CHAR(MAX(next_time), 'DD/MM HH24:MI:SS') AS fin_connue,
  2         TO_CHAR(SYSDATE, 'DD/MM HH24:MI:SS') AS maintenant
  3    FROM v$backup_redolog;

FIN_CONNUE     MAINTENANT
-------------- --------------
18/01 16:00:11 18/01 18:10:33
```

La première colonne est la fin du dernier journal sauvegardé. La seconde, l'heure qu'il est. Entre les deux, tout ce qui a été saisi est perdu. Il n'y a rien d'autre à rejouer ; on ouvre, en commençant une nouvelle histoire :

```sqlplus
SQL> ALTER DATABASE OPEN RESETLOGS;

Database altered.
```

```sqlplus
SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3311      34220.5

SQL> SELECT * FROM refuge.dons WHERE don_id > 9004 ORDER BY don_id;

    DON_ID DONATEUR                     MONTANT JOUR
---------- ------------------------- ---------- ---------
      9005 Garage des Lilas                 120 18-JAN-27
      9006 Fleuriste Lavande                 45 18-JAN-27
```

Le Garage des Lilas est là, la fleuriste aussi. Le don anonyme de mille euros, lui, n'a jamais existé.

::: warning
N'utilisez jamais `OPEN RESETLOGS` par réflexe après une erreur de `RECOVER`. Vérifiez **d'abord** que le journal réclamé est introuvable : s'il traîne sur un autre disque, un `CATALOG START WITH` (chapitre 20) le fera connaître à RMAN, et vous ne perdrez rien. Après le `RESETLOGS`, il est trop tard pour changer d'avis à bon compte.
:::

Et, comme après chaque `RESETLOGS`, une sauvegarde neuve. Attention : la mémoire de RMAN est celle d'**avant** l'incendie. Il croit encore aux journaux archivés qui ont brûlé, et vous savez maintenant ce que cela provoque. On lui fait d'abord constater les dégâts :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CROSSCHECK ARCHIVELOG ALL;
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=806 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=807 device type=DISK
validation failed for archived log
archived log file name=/u01/app/oracle/archivelog/1_4_1255011416.dbf RECID=52 STAMP=1255011465
validation failed for archived log
archived log file name=/u01/app/oracle/archivelog/1_7_1255011416.dbf RECID=55 STAMP=1255017594
validation failed for archived log
archived log file name=/u01/app/oracle/archivelog/1_8_1255011416.dbf RECID=56 STAMP=1255017594
validation succeeded for archived log
archived log file name=/u01/app/oracle/archivelog/1_9_1255011416.dbf RECID=57 STAMP=1255017611
Crosschecked 4 objects

RMAN> DELETE NOPROMPT EXPIRED ARCHIVELOG ALL;
released channel: ORA_DISK_1
released channel: ORA_DISK_2
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=806 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=807 device type=DISK
deleted archived log
archived log file name=/u01/app/oracle/archivelog/1_4_1255011416.dbf RECID=52 STAMP=1255011465
deleted archived log
archived log file name=/u01/app/oracle/archivelog/1_7_1255011416.dbf RECID=55 STAMP=1255017594
deleted archived log
archived log file name=/u01/app/oracle/archivelog/1_8_1255011416.dbf RECID=56 STAMP=1255017594
Deleted 3 EXPIRED objects

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
Starting backup at 18-JAN-27
current log archived
using channel ORA_DISK_1
using channel ORA_DISK_2
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=9 RECID=57 STAMP=1255017611
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
channel ORA_DISK_2: starting archived log backup set
channel ORA_DISK_2: specifying archived log(s) in backup set
[... 47 lignes omises ...]

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-18 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

### Le débriefing

La présidente avait deux questions. Nous pouvons y répondre, avec des chiffres.

**Quand est-ce que ça remarche ?** Demandons à RMAN combien de temps ont pris nos réparations de l'après-midi :

```sqlplus
SQL> COLUMN operation FORMAT a10
SQL> COLUMN status FORMAT a10
SQL> COLUMN object_type FORMAT a14
SQL> COLUMN debut FORMAT a8
SQL> SELECT operation, object_type, status,
  2         TO_CHAR(start_time, 'HH24:MI:SS') AS debut,
  3         ROUND((end_time - start_time) * 86400) AS secondes
  4    FROM v$rman_status
  5   WHERE start_time > TRUNC(SYSDATE) + 15/24
  6     AND operation IN ('RESTORE', 'RECOVER')
  7   ORDER BY recid;

OPERATION  OBJECT_TYPE    STATUS     DEBUT      SECONDES
---------- -------------- ---------- -------- ----------
RESTORE    DATAFILE FULL  COMPLETED  15:04:47          1
RECOVER    DATAFILE FULL  COMPLETED  15:04:48          1
RESTORE    DATAFILE FULL  COMPLETED  15:59:51          1
RECOVER    DATAFILE FULL  COMPLETED  15:59:52          2
RESTORE    SPFILE         COMPLETED  18:10:13          0
RESTORE    CONTROLFILE    COMPLETED  18:10:13          0
RESTORE    DB FULL        COMPLETED  18:10:13         19
RECOVER    DB FULL        FAILED     18:10:32          1

8 rows selected.
```

La machine a travaillé une vingtaine de secondes au pire : notre base est toute petite. (Le dernier `RECOVER` est marqué `FAILED`, et vous savez pourquoi : c'est la fin de la pellicule.) Regardez maintenant votre chronomètre. La différence, c'est **vous** : le temps de comprendre, de chercher la bonne commande, de relire le chapitre 20. C'est cette part-là que l'entraînement fait fondre. Refaites le troisième appel demain, sans le livre : vous diviserez votre temps par trois.

**Qu'est-ce qu'on a perdu ?** Un peu plus de deux heures de saisie, dont un don de mille euros. Au chapitre 1, la présidente voulait un RPO de zéro. Et jusqu'à cet après-midi, nous avions toujours tenu parole. Que s'est-il passé ?

| La panne | Ce qui a survécu | Perdu |
|---|---|---|
| Un disque de données | journaux archivés et redo logs en ligne | rien |
| Des fichiers et tous les journaux archivés | redo logs en ligne, sauvegardes | rien |
| Tout le serveur | les sauvegardes | tout ce qui suit la **dernière sauvegarde des journaux** |

::: remember
Quand le serveur entier disparaît, votre RPO est l'âge de la dernière sauvegarde de journaux archivés rangée **ailleurs**.
:::

La conclusion s'impose : il faut les sauvegarder beaucoup plus souvent. Une fois par nuit ne suffit pas. Et cela ne coûte presque rien, car un journal archivé est petit, et on ne sauvegarde chacun qu'une fois.

### Exercice

La présidente accepte de perdre **une heure** de travail, pas davantage. Complétez l'automatisation du chapitre 14 :

1. écrivez un fichier de commandes `journaux.rman` qui sauvegarde les journaux archivés, mais seulement ceux qui ne l'ont pas déjà été ;
2. faites-le lancer par `sauvegarde.sh` à chaque heure pleine, de 8 h à 19 h, **sans perdre** les deux lignes déjà présentes dans la crontab ;
3. prouvez, une heure plus tard, que cela fonctionne.

#### Correction

`NOT BACKED UP 1 TIMES` (chapitre 8) fait le tri. Et pour ne rien perdre de la crontab, on la relit, on lui ajoute une ligne, et on réinstalle le tout :

```console
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ cat > /home/oracle/rman/journaux.rman <<'FIN'
RUN {
  SET COMMAND ID TO 'journaux';
  BACKUP ARCHIVELOG ALL NOT BACKED UP 1 TIMES;
}
FIN
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ (crontab -l; echo '0 8-19 * * * /home/oracle/rman/sauvegarde.sh journaux') | crontab -
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ crontab -l
30 2 * * 1-6 /home/oracle/rman/sauvegarde.sh nuit
30 2 * * 0 /home/oracle/rman/sauvegarde.sh dimanche
0 8-19 * * * /home/oracle/rman/sauvegarde.sh journaux
```

`8-19` dans le champ des heures : toutes les heures de cet intervalle. Attendons 19 heures, puis allons voir le tableau de bord :

```sqlplus
SQL> COLUMN command_id FORMAT a10
SQL> COLUMN input_type FORMAT a12
SQL> COLUMN status FORMAT a10
SQL> COLUMN fin FORMAT a8
SQL> SELECT command_id, input_type, status,
  2         TO_CHAR(end_time, 'HH24:MI') AS fin
  3    FROM v$rman_backup_job_details
  4   WHERE command_id = 'journaux';

COMMAND_ID INPUT_TYPE   STATUS     FIN
---------- ------------ ---------- --------
journaux   ARCHIVELOG   COMPLETED  19:00
```

Et l'heure jusqu'à laquelle le Refuge est maintenant couvert :

```sqlplus
SQL> SELECT TO_CHAR(MAX(next_time), 'HH24:MI:SS') AS couvert_jusqu_a
  2    FROM v$backup_redolog;

COUVERT_
--------
19:00:20
```

::: question
Et si même une heure, c'est trop ?
:::

Alors les sauvegardes ne suffisent plus, si fréquentes soient-elles. Il faut que chaque journal parte vers une autre machine **au moment même** où il s'écrit. Cette machine s'appelle une base de secours, elle nous attend dans la dernière partie, et c'est `srv-secours` qui jouera le rôle.

### Ce que vous savez faire maintenant

Prenez une minute pour mesurer le chemin. Au début de cette partie, vous n'aviez jamais rien restauré. Voici la carte complète des pannes que vous savez réparer :

| Ce qui est perdu | Le geste | La base | Perte | Chapitre |
|---|---|---|---|---|
| L'instance (coupure de courant) | `STARTUP` | redémarre seule | aucune | 16 |
| Un fichier de données | `RESTORE` + `RECOVER DATAFILE` | ouverte | aucune | 17 |
| Tous les fichiers de données | `RESTORE` + `RECOVER DATABASE` | montée | aucune | 18 |
| Des données effacées par erreur | `SET UNTIL`, puis `RESTORE` + `RECOVER DATABASE` | montée | ce qui suit l'instant choisi | 19 |
| Un fichier de contrôle sur deux | `cp` du jumeau | arrêtée | aucune | 20 |
| Tous les fichiers de contrôle, le SPFILE | `RESTORE … FROM AUTOBACKUP` | montée | aucune | 20 |
| Un bloc | `RECOVER … BLOCK` | ouverte | aucune | 21 |
| Le serveur entier | tout cela, dans l'ordre | reconstruite | depuis la dernière sauvegarde des journaux | 22 |

::: summary
- Avant de réparer, **cinq questions** : quel état, qu'est-ce qui manque, qu'est-ce qui a survécu, quel est le plus petit geste, que vais-je perdre.
- **Une panne peut en cacher une autre** : Oracle s'arrête au premier fichier qui manque. `V$RECOVER_FILE` et `V$DATAFILE_HEADER` les montrent tous.
- `RECOVER` va chercher **tout seul** les journaux archivés dans les sauvegardes.
- **`RMAN-06059`** : un journal archivé a été effacé à la main, et plus aucune sauvegarde de journaux ne passe. `CROSSCHECK ARCHIVELOG ALL`, `DELETE EXPIRED ARCHIVELOG ALL`, puis une sauvegarde.
- **`RMAN-06054`** après la perte du serveur n'est pas un échec : c'est la fin des journaux connus. On vérifie que le journal réclamé n'existe plus, puis `OPEN RESETLOGS`.
- Si tout le serveur brûle, le **RPO** est l'âge de la dernière sauvegarde de journaux rangée ailleurs. Une sauvegarde des journaux **toutes les heures** coûte peu et change tout.
- On ne connaît son RTO qu'en s'entraînant, chronomètre en main.
:::
