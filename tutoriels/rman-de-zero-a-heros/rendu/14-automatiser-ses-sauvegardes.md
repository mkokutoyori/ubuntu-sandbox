## Automatiser ses sauvegardes

Depuis le début de cette partie, chaque sauvegarde du Refuge commence de la même façon : vous ouvrez un terminal, vous lancez RMAN, vous tapez la commande. C'est parfait pour apprendre, et intenable en production. Le jour où vous partez en vacances, où vous êtes malade, ou simplement le soir où vous oubliez, la base n'est pas sauvegardée. Et ce soir-là, bien sûr, sera celui où le disque lâche.

Une sauvegarde doit tourner **toute seule**, à heure fixe, sans personne devant l'écran. Et puisque personne ne la regarde tourner, il faut aussi pouvoir vérifier le lendemain matin, en une requête, qu'elle s'est bien passée. C'est le programme de ce chapitre :

- écrire les commandes RMAN dans un **fichier de commandes**, et le faire exécuter sans clavier ;
- savoir, à coup sûr, si l'exécution a réussi : le **code de retour** et le **journal** ;
- confier le travail à **cron**, le planificateur de tâches de Linux ;
- lire le compte rendu dans les vues **`V$RMAN_STATUS`**, **`V$RMAN_OUTPUT`** et **`V$RMAN_BACKUP_JOB_DETAILS`** ;
- donner un nom à ses travaux avec **`SET COMMAND ID`**.

### Un fichier de commandes

Ce que vous tapez à l'invite `RMAN>` peut tout aussi bien être écrit dans un fichier texte. Par convention, on lui donne l'extension `.rman` (RMAN s'en moque, mais vous le retrouverez plus facilement). Rangeons les scripts dans `/home/oracle/rman`, et leurs journaux dans `/home/oracle/logs` :

```console
oracle@srv-ora:~$ mkdir -p /home/oracle/rman /home/oracle/logs
oracle@srv-ora:~$ cat > /home/oracle/rman/nuit.rman <<'FIN'
BACKUP INCREMENTAL LEVEL 1 DATABASE PLUS ARCHIVELOG DELETE INPUT;
DELETE NOPROMPT OBSOLETE;
FIN
oracle@srv-ora:~$ cat /home/oracle/rman/nuit.rman
BACKUP INCREMENTAL LEVEL 1 DATABASE PLUS ARCHIVELOG DELETE INPUT;
DELETE NOPROMPT OBSOLETE;
```

Deux commandes, une par ligne, chacune terminée par son point-virgule, exactement comme à l'invite :

- la sauvegarde **incrémentale de niveau 1** du chapitre 11, avec les journaux archivés (`PLUS ARCHIVELOG`) qu'elle efface du disque une fois sauvegardés (`DELETE INPUT`, chapitre 8) ;
- le ménage du chapitre 12 : `DELETE NOPROMPT OBSOLETE` supprime ce que la politique de rétention déclare inutile. `NOPROMPT` est indispensable ici : sans lui, RMAN poserait sa question `Do you really want to delete…` et attendrait une réponse que personne ne donnera.

::: warning
Un script qui tourne sans personne ne doit **jamais** poser de question. Relisez chaque commande en vous demandant : « et si RMAN attendait une réponse ici ? ».
:::

### RMAN sans clavier : `cmdfile` et `log`

Pour exécuter ce fichier, on le donne à RMAN au lancement, avec le paramètre `cmdfile`. Et pour garder une trace, on ajoute `log`. Juste derrière, sur la même ligne, `echo $?` nous dira comment ça s'est passé :

```console
oracle@srv-ora:~$ rman target / cmdfile=/home/oracle/rman/nuit.rman log=/home/oracle/logs/nuit.log; echo $?
RMAN> 2> 3> 0
```

Une seule ligne à l'écran, et pas très bavarde. Décortiquons-la.

`RMAN> 2> 3> `, ce sont les **invites** de RMAN. Il lit le fichier exactement comme si vous tapiez au clavier : une invite par ligne lue (`RMAN>` pour la première, puis `2>`, `3>`…), plus une dernière, celle où il découvre la fin du fichier. Tout le reste, la sortie de chaque commande, part dans le journal. Et comme RMAN ne revient pas à la ligne après sa dernière invite, la réponse de `echo $?` vient se coller derrière.

Cette réponse, `0`, c'est le **code de retour** de RMAN. `$?` vaut toujours le code de retour de la dernière commande : c'est la façon dont un programme Linux dit à celui qui l'a lancé comment ça s'est passé. La convention est simple : `0` veut dire « tout va bien », n'importe quoi d'autre veut dire « il y a eu un problème ». Pour RMAN :

| Code de retour | Signification |
|---|---|
| `0` | toutes les commandes ont réussi |
| `1` | au moins une commande a échoué |

Le journal, lui, contient exactement ce que vous auriez vu à l'écran :

```console
oracle@srv-ora:~$ cat /home/oracle/logs/nuit.log
connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP INCREMENTAL LEVEL 1 DATABASE PLUS ARCHIVELOG DELETE INPUT;
2> DELETE NOPROMPT OBSOLETE;
3>

Starting backup at 13-JAN-27
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=386 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=17 RECID=16 STAMP=1254590252
channel ORA_DISK_1: starting piece 1 at 13-JAN-27
channel ORA_DISK_1: finished piece 1 at 13-JAN-27
piece handle=/sauvegardes/ORCL_20270113_365cf1pc_1_1.bkp tag=TAG20270113T171732 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
channel ORA_DISK_1: deleting archived log(s)
archived log file name=/u01/app/oracle/archivelog/1_17_1252283503.dbf RECID=16 STAMP=1254590252
Finished backup at 13-JAN-27

Starting backup at 13-JAN-27
using channel ORA_DISK_1
skipping datafile 6; already backed up 2 time(s)
channel ORA_DISK_1: starting incremental level 1 datafile backup set
[... 24 lignes omises ...]
archived log file name=/u01/app/oracle/archivelog/1_18_1252283503.dbf RECID=17 STAMP=1254590254
Finished backup at 13-JAN-27

Starting Control File and SPFILE Autobackup at 13-JAN-27
piece handle=/sauvegardes/c-1603570525-20270113-01 comment=NONE
Finished Control File and SPFILE Autobackup at 13-JAN-27

RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
using channel ORA_DISK_1
no obsolete backups found

Recovery Manager complete.
```

On y retrouve la connexion (précédée de la bannière, que je ne recopie plus depuis longtemps), puis le fichier de commandes recopié avec ses invites (`RMAN>`, `2>`, `3>`), et enfin la sortie de chaque commande. Tout en bas, `Recovery Manager complete.` : RMAN est allé au bout du fichier.

::: info
`log` accepte un complément, `append`, pour écrire à la suite d'un journal existant au lieu de l'écraser.
:::

### Quand ça casse

Un script qui marche, c'est bien. Mais ce qui nous intéresse vraiment, c'est de savoir quand il **ne** marche **pas**. Fabriquons un script fautif : le Refuge n'a pas de fichier de données numéro 99.

```console
oracle@srv-ora:~$ echo 'BACKUP DATAFILE 99;' > /home/oracle/rman/casse.rman
oracle@srv-ora:~$ rman target / cmdfile=/home/oracle/rman/casse.rman log=/home/oracle/logs/casse.log; echo $?
RMAN> 2> 1
oracle@srv-ora:~$ tail -12 /home/oracle/logs/casse.log
Starting backup at 13-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=389 device type=DISK
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of backup command at 01/13/2027 17:17:36
RMAN-20201: datafile not found in the recovery catalog
RMAN-06010: error while looking up datafile: 99

Recovery Manager complete.
```

Cette fois, le code de retour vaut `1`, et il suit deux invites seulement : le fichier n'a qu'une ligne. Le journal se termine par la pile d'erreurs, que vous savez lire depuis le chapitre 5 : on commence par le bas. `RMAN-06010` dit l'essentiel : le fichier 99 n'existe pas. Remarquez aussi ce qui **manque** : pas de `Finished backup at`. RMAN a commencé la sauvegarde, ouvert son canal, cherché le fichier 99 dans le fichier de contrôle, ne l'a pas trouvé, et s'est arrêté là.

C'est **ce code de retour** que tout outil d'automatisation regarde pour décider si un travail a réussi. Un script qui enchaîne plusieurs étapes doit le tester après chaque appel à RMAN, et s'arrêter (ou prévenir quelqu'un) s'il ne vaut pas `0`.

::: question
On ne pourrait pas vérifier le script avant de le lancer ?
:::

En partie. RMAN a un mode qui lit le fichier sans rien exécuter, `checksyntax` :

```console
oracle@srv-ora:~$ rman checksyntax cmdfile=/home/oracle/rman/casse.rman; echo $?
RMAN> BACKUP DATAFILE 99;
2>
The cmdfile has no syntax errors

Recovery Manager complete.
0
```

`The cmdfile has no syntax errors` : le script est grammaticalement correct. `BACKUP DATAFILE 99` est une phrase RMAN parfaitement valide ; que le fichier 99 n'existe pas, `checksyntax` ne peut pas le savoir, puisqu'il ne se connecte même pas à la base. Il attrape en revanche les fautes de frappe :

```console
oracle@srv-ora:~$ echo 'BACKUP DATABSE;' > /home/oracle/rman/faute.rman
oracle@srv-ora:~$ rman checksyntax cmdfile=/home/oracle/rman/faute.rman; echo $?
RMAN> BACKUP DATABSE;
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-00558: error encountered while parsing input commands
RMAN-01009: syntax error: found "identifier": expecting one of: "application, archivelog, as, auxiliary, backuppiece, backupset, backup, channel, check, consistent, controlfilecopy, copies, copy, cumulative, current, database, database root, datafilecopy, datafile, datapump, db_file_name_convert, db_recovery_file_dest, device, diskratio, duration, filesperset, force, format, for, from, full, incremental, keep, maxsetsize, nochecksum, noexclude, nokeep, not, passwordfile, pluggable, pool, proxy, recovery, reuse, section, skipoffline, skip readonly, skipinaccessible, spfile, tablespace, tag, to, validate, ("
RMAN-01008: the bad identifier was: DATABSE
RMAN-01007: at line 1 column 8 file: /home/oracle/rman/faute.rman

Recovery Manager complete.
1
```

Ici RMAN n'a pas reconnu `DATABSE`, il le dit, et rend `1`. Prenez l'habitude de passer chaque nouveau script par `checksyntax` avant de le confier à la planification : c'est gratuit, et ça évite de découvrir une faute de frappe le lendemain matin.

### Confier la tâche à cron

Sous Linux, le programme qui lance des tâches à heure fixe s'appelle **cron**. Chaque utilisateur a sa propre table de tâches, la **crontab**, qu'on affiche avec `crontab -l`. Une ligne de crontab, c'est cinq champs pour dire *quand*, puis la commande à lancer :

```
30 2 * * * /home/oracle/rman/nuit.sh
│  │ │ │ │
│  │ │ │ └── jour de la semaine (0-7, 0 et 7 = dimanche)
│  │ │ └──── mois (1-12)
│  │ └────── jour du mois (1-31)
│  └──────── heure (0-23)
└─────────── minute (0-59)
```

Une étoile veut dire « n'importe lequel ». Cette ligne se lit donc : « à 2 h 30, tous les jours ». On choisit le milieu de la nuit parce que c'est le moment où les bénévoles du Refuge n'utilisent pas l'application : la sauvegarde ne ralentit personne.

Avant d'écrire cette ligne, une question qui a piégé des générations d'administrateurs : **dans quel environnement cron lance-t-il ses tâches ?** Demandons-le-lui. Cinq étoiles, c'est « toutes les minutes » ; la tâche écrit son environnement dans un fichier :

```console
oracle@srv-ora:~$ echo '* * * * * env > /home/oracle/logs/env_cron.txt' | crontab -
oracle@srv-ora:~$ crontab -l
* * * * * env > /home/oracle/logs/env_cron.txt
```

Une minute plus tard, le fichier est là. Comparez avec votre propre session :

```console
oracle@srv-ora:~$ cat /home/oracle/logs/env_cron.txt
HOME=/home/oracle
LOGNAME=oracle
PATH=/usr/bin:/bin
LANG=en_US.UTF-8
SHELL=/bin/sh
PWD=/home/oracle
oracle@srv-ora:~$ echo ---
---
oracle@srv-ora:~$ env | grep -E '^(PATH|SHELL|ORACLE_SID|ORACLE_HOME)='
ORACLE_HOME=/u01/app/oracle/product/19c/dbhome_1
ORACLE_SID=ORCL
PATH=/u01/app/oracle/product/19c/dbhome_1/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/games:/usr/local/games:/snap/bin
SHELL=/bin/bash
```

Six variables, pas une de plus. Un `PATH` réduit à `/usr/bin:/bin`, un shell `/bin/sh`, et surtout **aucune variable Oracle** : ni `ORACLE_SID`, ni `ORACLE_HOME`. Votre session, elle, les a reçues à la connexion, ainsi qu'un `PATH` qui contient `$ORACLE_HOME/bin`, le répertoire où vivent `rman` et `sqlplus`.

::: question
Et si j'écris quand même `rman target / cmdfile=…` directement dans la crontab ?
:::

Essayons, le script et le journal sont prêts :

```console
oracle@srv-ora:~$ echo '* * * * * rman target / cmdfile=/home/oracle/rman/nuit.rman > /home/oracle/logs/direct.txt 2>&1' | crontab -
oracle@srv-ora:~$ crontab -l
* * * * * rman target / cmdfile=/home/oracle/rman/nuit.rman > /home/oracle/logs/direct.txt 2>&1
```

On laisse passer une minute, puis on lit ce que la tâche a écrit :

```console
oracle@srv-ora:~$ cat /home/oracle/logs/direct.txt
/bin/sh: 1: rman: not found
oracle@srv-ora:~$ rm /home/oracle/logs/direct.txt
oracle@srv-ora:~$ crontab -r
```

`rman` n'est ni dans `/usr/bin` ni dans `/bin` : le shell de cron ne le trouve pas, et la sauvegarde n'a jamais lieu. Écrire le chemin complet ne suffirait pas : sans `ORACLE_HOME`, RMAN ne trouve pas ses fichiers de messages et s'arrête aussitôt ; sans `ORACLE_SID`, il ne sait pas à quelle base `target /` doit se connecter et répond `ORA-12162`. C'est l'erreur classique de la première sauvegarde planifiée : la commande marche parfaitement quand on la tape, et jamais la nuit.

La solution est un petit script shell, une « enveloppe », qui prépare l'environnement avant d'appeler RMAN :

```console
oracle@srv-ora:~$ cat > /home/oracle/rman/nuit.sh <<'FIN'
#!/bin/bash
export ORACLE_SID=ORCL
export ORACLE_HOME=/u01/app/oracle/product/19c/dbhome_1
export PATH=$ORACLE_HOME/bin:/usr/bin:/bin
JOURNAL=/home/oracle/logs/nuit_$(date +%Y%m%d).log
rman target / cmdfile=/home/oracle/rman/nuit.rman log=$JOURNAL > /dev/null
if [ $? -ne 0 ]; then
  logger -t sauvegarde "echec de la sauvegarde de nuit, voir $JOURNAL"
fi
FIN
oracle@srv-ora:~$ chmod +x /home/oracle/rman/nuit.sh
oracle@srv-ora:~$ echo '30 2 * * * /home/oracle/rman/nuit.sh' | crontab -
oracle@srv-ora:~$ crontab -l
30 2 * * * /home/oracle/rman/nuit.sh
```

Quelques détails qui comptent :

- la première ligne, `#!/bin/bash`, dit quel interpréteur exécute le script ;
- les trois `export` reconstruisent l'environnement Oracle, sans dépendre de rien ;
- le nom du journal contient la date du jour (`$(date +%Y%m%d)`) : chaque nuit a son propre journal, au lieu d'écraser celui de la veille ;
- `> /dev/null` jette les invites `RMAN> 2> 3> ` que RMAN écrit à l'écran. Pour une tâche cron, « l'écran » n'existe pas : tout ce qu'elle écrit est envoyé **par courrier** à son propriétaire. Sans cette redirection, `oracle` recevrait chaque nuit un message ne contenant que des invites ;
- le `if` teste le code de retour. En cas d'échec, `logger` écrit un message dans le journal du système, là où les outils de supervision vont le chercher ;
- `chmod +x` rend le script exécutable ;
- `crontab -` remplace la crontab par ce qu'il lit sur son entrée : ici, notre unique ligne. Au passage, la tâche de test disparaît.

::: warning
`crontab -` **remplace** toute la table. Pour **ajouter** une ligne à une crontab existante, la tournure habituelle est `(crontab -l; echo 'nouvelle ligne') | crontab -`. Ou bien `crontab -e`, qui ouvre la table dans un éditeur.
:::

Il ne reste plus qu'à attendre 2 h 30. Dans le simulateur, inutile de veiller : avancez l'horloge, et regardez au matin ce qui s'est passé pendant la nuit :

```console
oracle@srv-ora:~$ date
Thu Jan 14 08:19:42 UTC 2027
oracle@srv-ora:~$ ls -l /home/oracle/logs
total 16
-rw-r--r-- 1 oracle oinstall  837 Jan 13 17:17 casse.log
-rw-r--r-- 1 oracle oinstall  100 Jan 13 17:18 env_cron.txt
-rw-r--r-- 1 oracle oinstall 3182 Jan 14 02:30 nuit_20270114.log
-rw-r--r-- 1 oracle oinstall 3182 Jan 13 17:17 nuit.log
```

Un journal daté du jour est apparu, écrit à 2 h 30. Côté système, cron a laissé sa trace dans `/var/log/syslog` :

```console
root@srv-ora:~# grep CRON /var/log/syslog | grep oracle | tail -3
Jan 13 17:18:01 srv-ora CRON[756]: (oracle) CMD (env > /home/oracle/logs/env_cron.txt)
Jan 13 17:19:01 srv-ora CRON[762]: (oracle) CMD (rman target / cmdfile=/home/oracle/rman/nuit.rman > /home/oracle/logs/direct.txt 2>&1)
Jan 14 02:30:01 srv-ora CRON[833]: (oracle) CMD (/home/oracle/rman/nuit.sh)
```

La dernière ligne, `CMD`, dit que la tâche d'`oracle` a été lancée à 2 h 30. Elle ne dit pas si elle a réussi : pour cron, le travail est fait dès que la commande est partie. Pas de message de `logger` non plus, c'est bon signe. La réponse définitive est dans le journal :

```console
oracle@srv-ora:~$ tail -9 /home/oracle/logs/nuit_$(date +%Y%m%d).log
piece handle=/sauvegardes/c-1603570525-20270114-00 comment=NONE
Finished Control File and SPFILE Autobackup at 14-JAN-27

RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
using channel ORA_DISK_1
no obsolete backups found

Recovery Manager complete.
```

### Le compte rendu dans la base : `V$RMAN_STATUS`

Lire des journaux, c'est bien quand on a un serveur et une sauvegarde par nuit. Mais RMAN tient aussi le registre de ses travaux **dans la base elle-même**, et une requête SQL est autrement plus pratique pour surveiller : on peut l'automatiser, la brancher sur un outil de supervision, l'interroger depuis n'importe où.

La première vue s'appelle `V$RMAN_STATUS`. Elle contient une ligne par **session** RMAN, et une ligne par **opération** exécutée dans chaque session. Regardons ce qu'a laissé la nuit, c'est-à-dire ce qui a commencé depuis minuit (`TRUNC(SYSDATE)`) :

```sqlplus
SQL> SET LINESIZE 120
SQL> COLUMN operation FORMAT a33
SQL> COLUMN status FORMAT a9
SQL> COLUMN object_type FORMAT a11
SQL> SELECT recid, parent_recid, row_level, operation, status, object_type,
  2         TO_CHAR(start_time, 'HH24:MI:SS') debut
  3    FROM v$rman_status
  4   WHERE start_time > TRUNC(SYSDATE)
  5   ORDER BY recid;

     RECID PARENT_RECID  ROW_LEVEL OPERATION                         STATUS    OBJECT_TYPE DEBUT
---------- ------------ ---------- --------------------------------- --------- ----------- --------
       289                       0 RMAN                              COMPLETED             02:30:01
       290          289          1 BACKUP                            COMPLETED ARCHIVELOG  02:30:01
       291          289          1 BACKUP                            COMPLETED DB INCR     02:30:02
       292          289          1 BACKUP                            COMPLETED ARCHIVELOG  02:30:03
       293          289          1 CONTROL FILE AND SPFILE AUTOBACK  COMPLETED             02:30:04
       294          289          1 DELETE OBSOLETE                   COMPLETED             02:30:05

6 rows selected.
```

Les colonnes à connaître :

- `RECID` : le numéro de la ligne ;
- `ROW_LEVEL` et `ROW_TYPE` : `0` et `SESSION` pour une session RMAN (son `OPERATION` vaut alors `RMAN`), `1` et `COMMAND` pour une opération de cette session ;
- `PARENT_RECID` : pour une opération, le numéro de la ligne à laquelle elle appartient ;
- `OPERATION` : ce qui a été fait ;
- `STATUS` : `RUNNING` pendant l'exécution, puis `COMPLETED` ou `FAILED`. Il existe aussi `COMPLETED WITH WARNINGS` et `COMPLETED WITH ERRORS` ;
- `OBJECT_TYPE` : ce sur quoi l'opération portait (`DB INCR` pour une incrémentale de toute la base, `DB FULL`, `DATAFILE FULL`, `ARCHIVELOG`…) ;
- `START_TIME` et `END_TIME` : le début et la fin.

Notre fichier contenait deux commandes. La vue, elle, compte **cinq** opérations sous la session. Pourquoi ?

- `BACKUP … PLUS ARCHIVELOG` n'est pas une sauvegarde, mais **trois** : les journaux archivés d'abord, puis la base, puis les journaux produits pendant la sauvegarde de la base. Vous les aviez vues passer dans le journal, avec leurs trois `Starting backup at` ; la vue les compte séparément, chacune avec son `OBJECT_TYPE` ;
- `CONTROL FILE AND SPFILE AUTOBACK` (le nom est coupé à 33 caractères) est la **sauvegarde automatique** du fichier de contrôle et du SPFILE (chapitre 7), qui suit toute sauvegarde ;
- `DELETE OBSOLETE`, enfin, est le ménage.

::: info
Quand la sauvegarde automatique suit une commande `BACKUP` sans `PLUS ARCHIVELOG`, RMAN la range **sous** cette commande : elle devient une ligne de niveau 2 (`ROW_LEVEL` 2, `ROW_TYPE` `RECURSIVE OPERATION`), dont le `PARENT_RECID` est la ligne du `BACKUP`. Ici, elle conclut un ensemble de trois sauvegardes, et RMAN la rattache directement à la session.
:::

Et le script fautif d'hier ? Cherchons ce qui ne s'est pas bien passé depuis 24 heures :

```sqlplus
SQL> SET LINESIZE 120
SQL> COLUMN row_type FORMAT a8
SQL> COLUMN operation FORMAT a9
SQL> COLUMN status FORMAT a21
SQL> SELECT recid, row_type, operation, status, TO_CHAR(start_time, 'DD/MM HH24:MI') debut
  2    FROM v$rman_status
  3   WHERE start_time > SYSDATE - 1 AND status <> 'COMPLETED'
  4   ORDER BY recid;

     RECID ROW_TYPE OPERATION STATUS                DEBUT
---------- -------- --------- --------------------- -----------
       260 SESSION  RMAN      COMPLETED WITH ERRORS 13/01 17:17
       261 COMMAND  VALIDATE  FAILED                13/01 17:17
       287 SESSION  RMAN      COMPLETED WITH ERRORS 13/01 17:17
       288 COMMAND  BACKUP    FAILED                13/01 17:17
```

Quatre lignes, qui vont par paires. Les deux premières datent du chapitre 13 : c'est le `VALIDATE BACKUPSET 98` qui avait buté sur la pièce abîmée. Les deux suivantes sont celles de `casse.rman`. Dans chaque paire, la commande est `FAILED`, ce qui n'étonne personne. Mais la session, elle, est `COMPLETED WITH ERRORS` : RMAN est allé au bout de son travail, normalement, en rencontrant une erreur en chemin. Une session entière `FAILED`, c'est une session qui n'a pas pu finir, parce qu'on l'a tuée ou que la machine s'est arrêtée sous elle.

::: info
Les travaux en cours ne sont tenus qu'en mémoire ; une fois terminés, ils sont enregistrés dans le fichier de contrôle. `V$RMAN_STATUS` survit donc à un redémarrage de la base.
:::

### Ce que RMAN a dit : `V$RMAN_OUTPUT`

`V$RMAN_OUTPUT` contient le texte que RMAN a écrit, ligne par ligne. Chaque ligne est rattachée, par sa colonne `RMAN_STATUS_RECID`, à la ligne de `V$RMAN_STATUS` qui l'a produite. Relisons ce qu'a dit le ménage de la nuit, sans ouvrir le moindre fichier :

```sqlplus
SQL> SELECT output FROM v$rman_output
  2   WHERE rman_status_recid = (SELECT MAX(recid) FROM v$rman_status
  3                               WHERE operation = 'DELETE OBSOLETE')
  4   ORDER BY recid;

OUTPUT
--------------------------------------------------------------------------------
RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
using channel ORA_DISK_1
no obsolete backups found
```

C'est mot pour mot ce qu'on lit à la fin du journal. Pratique quand le journal a été effacé, ou quand vous n'avez pas d'accès au système de fichiers du serveur. Le reste appartient à la ligne de la **session** : la connexion, le fichier de commandes recopié, et la pile d'erreurs quand une commande échoue.

::: info
Vous croiserez aussi des lignes dont le `RMAN_STATUS_RECID` vaut `0` : `Starting backup at…`, `allocated channel…`. RMAN les a écrites avant que son canal soit ouvert, donc avant que l'opération ait sa propre ligne dans `V$RMAN_STATUS`. Pour relire une session entière dans l'ordre, filtrez plutôt sur `SESSION_RECID`, et triez par `RECID`.
:::

::: warning
`V$RMAN_OUTPUT` ne vit qu'en mémoire, et garde au plus 32 768 lignes. Elle est **vidée** au redémarrage de l'instance, alors que `V$RMAN_STATUS` survit. Pour l'historique à long terme, ce sont les journaux, ou `V$RMAN_STATUS`, qui font foi.
:::

### Le tableau de bord : `V$RMAN_BACKUP_JOB_DETAILS`

Les deux vues précédentes sont détaillées ; la troisième résume. `V$RMAN_BACKUP_JOB_DETAILS` donne **une ligne par travail de sauvegarde**, c'est-à-dire par session RMAN qui a lancé au moins un `BACKUP` (un `BACKUP VALIDATE` compte aussi). Les sessions qui n'ont fait que lister, vérifier ou supprimer n'y figurent pas. Les dernières 24 heures :

```sqlplus
SQL> SET LINESIZE 120
SQL> COLUMN command_id FORMAT a19
SQL> COLUMN input_type FORMAT a13
SQL> COLUMN status FORMAT a9
SQL> COLUMN lu FORMAT a8
SQL> COLUMN ecrit FORMAT a8
SQL> COLUMN duree FORMAT a8
SQL> SELECT session_key, command_id, input_type, status,
  2         input_bytes_display lu, output_bytes_display ecrit, time_taken_display duree
  3    FROM v$rman_backup_job_details
  4   WHERE start_time > SYSDATE - 1
  5   ORDER BY session_key;

SESSION_KEY COMMAND_ID          INPUT_TYPE    STATUS    LU       ECRIT    DUREE
----------- ------------------- ------------- --------- -------- -------- --------
        254 2027-01-13T17:17:00 DB FULL       COMPLETED 1.71G    0.00K    00:00:02
        264 2027-01-13T17:17:02 DB INCR       COMPLETED 1.69G    1.32G    00:00:28
        281 2027-01-13T17:17:32 DB INCR       COMPLETED 1.69G    989.91K  00:00:04
        287 2027-01-13T17:17:36 DATAFILE FULL FAILED    0.00K    0.00K    00:00:00
        289 2027-01-14T02:30:01 DB INCR       COMPLETED 1.69G    989.91K  00:00:04
```

C'est la vue que les administrateurs consultent le matin, café en main :

- `SESSION_KEY` : la session, le `RECID` de sa ligne dans `V$RMAN_STATUS` ;
- `INPUT_TYPE` : le type du travail. Quand une session sauvegarde plusieurs sortes de fichiers, c'est le plus « gros » qui l'emporte : une base entière l'emporte sur des journaux archivés ;
- `STATUS` : le résultat. Notez que le travail du script fautif est `FAILED`, alors que sa session était `COMPLETED WITH ERRORS` : la vue juge le travail sur ses sauvegardes, et l'unique sauvegarde a échoué ;
- `TIME_TAKEN_DISPLAY` : la durée, en heures:minutes:secondes ;
- `INPUT_BYTES_DISPLAY` et `OUTPUT_BYTES_DISPLAY` : ce qui a été lu et ce qui a été écrit, en unités lisibles. Rien du tout s'écrit `0.00K`.

Cinq travaux en 24 heures. Les deux premiers viennent du chapitre 13 : le `BACKUP VALIDATE CHECK LOGICAL DATABASE`, qui a lu toute la base et n'a rien écrit (`0.00K`), puis le nouveau niveau 0 `dimanche`, qui a écrit toute la base. Viennent ensuite le premier lancement de `nuit.rman`, le script fautif, et la nuit.

Comparez les deux sauvegardes de niveau 1, celle d'hier soir et celle de la nuit : RMAN a **lu** toute la base les deux fois, mais n'a **écrit** que quelques centaines de kilooctets. C'est tout l'intérêt de l'incrémentale de niveau 1 du chapitre 11 : seuls les blocs modifiés depuis la sauvegarde précédente partent dans la sauvegarde. Les volumes de la vue ne comptent que les sauvegardes elles-mêmes, pas la sauvegarde automatique du fichier de contrôle.

### Donner un nom à ses travaux : `SET COMMAND ID`

Dans la colonne `COMMAND_ID`, RMAN a mis une date et une heure : c'est le nom qu'il donne d'office à chaque travail, l'instant où il a été lancé. Ce n'est pas très parlant. Quand plusieurs scripts tournent sur le même serveur (la sauvegarde de la nuit, celle du dimanche, une copie pour l'équipe de développement…), on aimerait les reconnaître au premier coup d'œil.

La commande `SET COMMAND ID` donne un nom au travail. Elle s'écrit dans un bloc `RUN` :

```console
oracle@srv-ora:~$ cat > /home/oracle/rman/nuit.rman <<'FIN'
RUN {
  SET COMMAND ID TO 'nuit';
  BACKUP INCREMENTAL LEVEL 1 DATABASE PLUS ARCHIVELOG DELETE INPUT;
}
DELETE NOPROMPT OBSOLETE;
FIN
oracle@srv-ora:~$ /home/oracle/rman/nuit.sh; echo $?
0
```

Le script est relancé par l'enveloppe, à la main, et le nouveau travail porte son nom :

```sqlplus
SQL> SET LINESIZE 120
SQL> COLUMN operation FORMAT a33
SQL> COLUMN command_id FORMAT a19
SQL> SELECT recid, row_level, operation, command_id
  2    FROM v$rman_status
  3   WHERE recid >= (SELECT MAX(recid) FROM v$rman_status WHERE row_level = 0)
  4   ORDER BY recid;

     RECID  ROW_LEVEL OPERATION                         COMMAND_ID
---------- ---------- --------------------------------- -------------------
       295          0 RMAN                              2027-01-14T08:19:43
       296          1 BACKUP                            nuit
       297          1 BACKUP                            nuit
       298          1 BACKUP                            nuit
       299          1 CONTROL FILE AND SPFILE AUTOBACK  nuit
       300          1 DELETE OBSOLETE                   nuit

6 rows selected.
```

Le nom vaut pour les opérations du bloc, et pour celles qui suivent dans la même session : le `DELETE OBSOLETE`, écrit après l'accolade fermante, s'appelle `nuit` lui aussi. Seule la ligne de la session garde son nom d'origine, la date et l'heure de son lancement.

`SET COMMAND ID` a un autre effet, utile quand une sauvegarde est **en cours** : pendant tout le bloc, la session RMAN dans la base porte `id=nuit` dans la colonne `CLIENT_INFO` de `V$SESSION`. Un administrateur qui se demande « quelle est cette session qui lit toute la base ? » a sa réponse.

### Une surveillance en une requête

Avec ces vues, la surveillance tient en une requête : « combien de travaux de sauvegarde des dernières 24 heures n'ont pas réussi ? »

```console
oracle@srv-ora:~$ sqlplus -s / as sysdba <<'FIN'
SET HEADING OFF FEEDBACK OFF
SELECT COUNT(*) FROM v$rman_backup_job_details
 WHERE start_time > SYSDATE - 1 AND status <> 'COMPLETED';
FIN
         1
```

`sqlplus -s` (pour *silent*) n'affiche ni bannière ni invite, `SET HEADING OFF FEEDBACK OFF` supprime les titres et le compte des lignes : il ne reste que le nombre. Un script de supervision n'a plus qu'à comparer ce nombre à zéro.

Ici, il vaut `1` : c'est le script `casse.rman` d'hier, que la base n'a pas oublié. Exactement ce qu'on veut d'un outil de surveillance : il ne laisse rien passer.

### TP : la semaine du Refuge

Une incrémentale de niveau 1 chaque nuit, c'est bien, mais il lui faut une base : une sauvegarde de niveau 0, qui prend toute la base. La nôtre, `dimanche`, date du chapitre 13, et chaque nuit, les incrémentales s'éloignent un peu plus d'elle. Le rythme le plus répandu est simple : **un niveau 0 le dimanche, un niveau 1 les autres nuits**.

À vous de jouer. Écrivez :

1. un second fichier de commandes, `dimanche.rman`, identique à `nuit.rman` à ceci près qu'il prend une sauvegarde de niveau 0, avec `SET COMMAND ID TO 'dimanche'` ;
2. une enveloppe unique, `sauvegarde.sh`, qui reçoit le nom du fichier de commandes en argument (`sauvegarde.sh nuit` ou `sauvegarde.sh dimanche`), et nomme son journal d'après lui ;
3. une crontab de deux lignes : `nuit` du lundi au samedi à 2 h 30, `dimanche` le dimanche à 2 h 30.

Un indice pour le troisième point : le cinquième champ accepte un intervalle, `1-6`.

Prêt ? Voici une solution.

```console
oracle@srv-ora:~$ cat > /home/oracle/rman/dimanche.rman <<'FIN'
RUN {
  SET COMMAND ID TO 'dimanche';
  BACKUP INCREMENTAL LEVEL 0 DATABASE PLUS ARCHIVELOG DELETE INPUT;
}
DELETE NOPROMPT OBSOLETE;
FIN
oracle@srv-ora:~$ cat > /home/oracle/rman/sauvegarde.sh <<'FIN'
#!/bin/bash
export ORACLE_SID=ORCL
export ORACLE_HOME=/u01/app/oracle/product/19c/dbhome_1
export PATH=$ORACLE_HOME/bin:/usr/bin:/bin
JOURNAL=/home/oracle/logs/$1_$(date +%Y%m%d).log
rman target / cmdfile=/home/oracle/rman/$1.rman log=$JOURNAL > /dev/null
if [ $? -ne 0 ]; then
  logger -t sauvegarde "echec de la sauvegarde $1, voir $JOURNAL"
fi
FIN
oracle@srv-ora:~$ chmod +x /home/oracle/rman/sauvegarde.sh
oracle@srv-ora:~$ wc -l /home/oracle/rman/dimanche.rman /home/oracle/rman/sauvegarde.sh
  5 /home/oracle/rman/dimanche.rman
  9 /home/oracle/rman/sauvegarde.sh
 14 total
```

Dans un script shell, `$1` est le premier argument reçu. Le reste n'a rien de nouveau. Et la crontab :

```console
oracle@srv-ora:~$ crontab - <<'FIN'
30 2 * * 1-6 /home/oracle/rman/sauvegarde.sh nuit
30 2 * * 0 /home/oracle/rman/sauvegarde.sh dimanche
FIN
oracle@srv-ora:~$ crontab -l
30 2 * * 1-6 /home/oracle/rman/sauvegarde.sh nuit
30 2 * * 0 /home/oracle/rman/sauvegarde.sh dimanche
```

Nous sommes jeudi matin. Laissons passer les nuits jusqu'à lundi matin :

```console
oracle@srv-ora:~$ date
Mon Jan 18 08:20:31 UTC 2027
oracle@srv-ora:~$ ls /home/oracle/logs
casse.log	       env_cron.txt	  nuit_20270115.log  nuit_20270118.log
dimanche_20270117.log  nuit_20270114.log  nuit_20270116.log  nuit.log
```

Quatre journaux, un par nuit, et c'est bien la nuit de dimanche qui a pris le niveau 0. Le tableau de bord le confirme :

```sqlplus
SQL> SET LINESIZE 120
SQL> COLUMN command_id FORMAT a10
SQL> COLUMN input_type FORMAT a10
SQL> COLUMN status FORMAT a9
SQL> COLUMN ecrit FORMAT a8
SQL> COLUMN debut FORMAT a12
SQL> SELECT session_key, command_id, input_type, status, output_bytes_display ecrit,
  2         TO_CHAR(start_time, 'Dy DD HH24:MI') debut
  3    FROM v$rman_backup_job_details
  4   WHERE start_time > SYSDATE - 4
  5   ORDER BY session_key;

SESSION_KEY COMMAND_ID INPUT_TYPE STATUS    ECRIT    DEBUT
----------- ---------- ---------- --------- -------- ------------
        301 nuit       DB INCR    COMPLETED 989.91K  Fri 15 02:30
        307 nuit       DB INCR    COMPLETED 989.91K  Sat 16 02:30
        313 dimanche   DB INCR    COMPLETED 1.33G    Sun 17 02:30
        319 nuit       DB INCR    COMPLETED 989.91K  Mon 18 02:30
```

Regardez la colonne des volumes écrits : quelques centaines de kilooctets pour les nuits ordinaires, toute la base pour le dimanche. Le type, lui, ne change pas : un niveau 0 est une sauvegarde **incrémentale** (chapitre 11), simplement de tous les blocs, et la vue le range sous `DB INCR` comme les autres. Et lundi, l'incrémentale repart de ce nouveau niveau 0.

::: summary
- Les commandes RMAN s'écrivent dans un **fichier de commandes**, lancé avec **`rman target / cmdfile=… log=…`**. Avec `log`, seules les invites s'affichent (`RMAN> 2> 3> `) : tout le reste va dans le journal.
- Le **code de retour** (`echo $?`) vaut `0` si toutes les commandes ont réussi, `1` sinon. C'est lui qu'un script teste.
- **`rman checksyntax cmdfile=…`** vérifie la grammaire d'un script sans se connecter ni rien exécuter.
- Un script lancé sans personne ne doit poser aucune question : **`NOPROMPT`**.
- **cron** lance les tâches à heure fixe, avec un environnement minimal et sans écran : on passe par un script **enveloppe** qui exporte `ORACLE_SID`, `ORACLE_HOME` et `PATH`, jette la sortie écran et teste le code de retour.
- **`V$RMAN_STATUS`** : une ligne par session (`ROW_LEVEL` 0) et par opération (`ROW_LEVEL` 1, ou 2 pour une opération rangée sous une autre). `BACKUP … PLUS ARCHIVELOG` y fait trois lignes, la sauvegarde automatique une de plus. Conservée dans le fichier de contrôle.
- Une session qui a rencontré une erreur est **`COMPLETED WITH ERRORS`** ; la commande fautive est `FAILED`.
- **`V$RMAN_OUTPUT`** : le texte écrit par RMAN, ligne par ligne, en mémoire seulement : un redémarrage la vide.
- **`V$RMAN_BACKUP_JOB_DETAILS`** : une ligne par travail de sauvegarde, avec type, statut, durée, volumes lus et écrits.
- **`SET COMMAND ID TO '…'`**, dans un bloc `RUN`, donne un nom au travail : on le retrouve dans `COMMAND_ID`, et dans `V$SESSION.CLIENT_INFO` pendant l'exécution.
:::
