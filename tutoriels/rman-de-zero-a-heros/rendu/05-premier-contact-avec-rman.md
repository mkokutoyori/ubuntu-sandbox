## Premier contact avec RMAN

Quatre chapitres sans avoir sauvegardé le moindre octet : je sais, vous commencez à trouver le temps long. Mais regardez le chemin parcouru. Vous savez pourquoi on sauvegarde, vous connaissez les fichiers qui composent une base Oracle, et la base du Refuge tourne maintenant en mode ARCHIVELOG : elle garde l'historique de tout ce qui lui arrive. Le terrain est prêt.

Dans ce chapitre, nous faisons enfin connaissance avec **RMAN**. Nous allons lui parler, lui demander ce qu'il sait de la base, regarder comment il est réglé… et lancer notre toute première sauvegarde. À la fin du chapitre, si le disque du serveur rendait l'âme, le Refuge aurait de quoi repartir.

### Qu'est-ce que RMAN ?

RMAN, c'est le *Recovery Manager*, le « gestionnaire de restauration » d'Oracle. C'est un programme livré avec la base, dans le même répertoire que SQL*Plus. Vous l'avez d'ailleurs déjà croisé au chapitre 2, quand nous avons vérifié que la commande `rman` existait bien sur `srv-ora`.

::: question
Pourquoi un outil spécial ? Je ne peux pas simplement copier les fichiers de données avec `cp` ?
:::

Vous pourriez, et c'est d'ailleurs comme ça qu'on faisait avant RMAN. Mais copier les fichiers d'une base **ouverte**, pendant que DBW0 écrit dedans, donne des copies incohérentes : le début d'un fichier est copié à 22 h 00, la fin à 22 h 05, et entre les deux des blocs ont changé. Pour s'en sortir, il fallait prévenir Oracle avant la copie, le prévenir après, ne pas oublier un seul fichier, noter où l'on avait rangé chaque copie… et prier pour ne pas s'être trompé le jour où il faudrait tout remettre en place.

RMAN fait tout cela pour vous, et bien plus :

- il **sait** quels fichiers composent la base : impossible d'en oublier un ;
- il lit les fichiers **bloc par bloc** et vérifie chaque bloc au passage : un bloc abîmé est repéré au moment de la sauvegarde, pas le jour de la restauration ;
- il ne copie que les blocs qui ont déjà servi : une sauvegarde est souvent bien plus petite que les fichiers eux-mêmes ;
- il **note chaque sauvegarde** qu'il fait : quand, quoi, où. Le jour de la panne, c'est lui qui retrouve les bons fichiers ;
- et surtout, il sait **restaurer** : la sauvegarde n'est que la moitié du travail, et c'est la moitié la plus facile.

::: info
RMAN est inclus dans toutes les éditions d'Oracle, sans licence supplémentaire. Si vous avez une base Oracle, vous avez RMAN.
:::

Le fonctionnement est simple : RMAN est un **client**. Il se connecte à la base que l'on veut sauvegarder, que l'on appelle la **base cible** (*target database*), et il lui donne des ordres. Ce sont des processus serveur de la base cible qui font le vrai travail : lire les fichiers, écrire les sauvegardes. RMAN, lui, orchestre.

### Se connecter à la base cible

Connectez-vous à `srv-ora` en tant qu'`oracle`, puis lancez RMAN en lui indiquant la base cible :

```rman
[oracle@srv-ora ~]$ rman target /

Recovery Manager: Release 19.0.0.0.0 - Production on Tue Dec 15 22:24:46 2026
Version 19.3.0.0.0

Copyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.

connected to target database: ORCL (DBID=2191922239)

RMAN> EXIT;

Recovery Manager complete.
```

Décortiquons ce qui s'est passé.

`rman target /` demande à RMAN de se connecter à la base cible désignée par la variable `ORACLE_SID` (ici `ORCL`), sans mot de passe. La barre oblique fonctionne exactement comme dans `sqlplus / as sysdba` : comme l'utilisateur `oracle` fait partie du groupe système `dba`, Oracle lui fait confiance et lui ouvre la porte avec les pleins pouvoirs.

RMAN commence par se présenter : version 19c (plus précisément 19.3), date et heure de lancement. Puis il annonce la bonne nouvelle : `connected to target database: ORCL`, suivi d'un nombre entre parenthèses, le **DBID**.

Le DBID (*database identifier*) est le numéro d'identité de la base. Il a été tiré au sort à la création de la base, et il ne change jamais. Deux bases peuvent porter le même nom, `ORCL` par exemple ; elles n'auront jamais le même DBID. RMAN s'en sert pour vérifier qu'il ne mélange pas les sauvegardes de deux bases différentes.

::: remember
Notez le DBID de votre base quelque part, **en dehors du serveur** : dans votre documentation, dans votre gestionnaire de mots de passe, sur un post-it collé dans le classeur de la présidente du refuge. Le jour où vous aurez tout perdu, y compris le fichier de contrôle, c'est lui que RMAN vous demandera. Nous verrons pourquoi dans la partie 3.
:::

Enfin, RMAN affiche son invite, `RMAN>`, et attend vos ordres. Ici, nous lui avons simplement demandé de partir avec `EXIT`, et il nous a salués d'un sobre `Recovery Manager complete.`

::: question
Pourquoi « target » ? Il y a d'autres sortes de bases ?
:::

Oui ! RMAN sait se connecter à trois sortes de bases : la base **cible**, celle que l'on sauvegarde ou que l'on restaure ; une base **catalogue**, où RMAN peut ranger ses notes ailleurs que dans la base cible ; et une base **auxiliaire**, que l'on fabrique à partir des sauvegardes d'une autre. Nous rencontrerons les deux dernières dans la partie 4. Pour l'instant, seule la base cible nous intéresse.

### L'histoire du point-virgule

Avant d'aller plus loin, une petite expérience. Tapez la commande `SHOW RETENTION POLICY`, qui affiche un des réglages de RMAN, mais **sans** point-virgule, et appuyez sur Entrée. Puis tapez un point-virgule tout seul, et Entrée à nouveau :

```rman
[oracle@srv-ora ~]$ rman target /

connected to target database: ORCL (DBID=2191922239)

RMAN> SHOW RETENTION POLICY
2> ;
using target database control file instead of recovery catalog
RMAN configuration parameters for database with db_unique_name ORCL are:
CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default
```

Au premier Entrée, il ne s'est rien passé, ou presque : au lieu de vous répondre, RMAN a affiché une drôle d'invite, `2>`. C'est sa façon de dire « je vous écoute, continuez ». Pour RMAN, une commande n'est terminée que lorsqu'il lit un **point-virgule**. Tant qu'il n'en a pas vu, il considère que vous écrivez une longue commande sur plusieurs lignes, et il numérote les lignes suivantes : `2>`, `3>`, `4>`… Dès que le point-virgule arrive, la commande part.

C'est très pratique pour les commandes à rallonge, que l'on peut aérer sur plusieurs lignes. Mais c'est aussi le piège numéro un du débutant, qui attend devant son `2>` en se demandant pourquoi RMAN boude.

::: remember
Les commandes RMAN se terminent par un **point-virgule**. Si RMAN vous répond par `2>`, c'est que vous l'avez oublié : tapez `;` puis Entrée.
:::

::: info
Une poignée de commandes font exception et partent dès la fin de la ligne : `EXIT` et `QUIT`, `STARTUP` et `SHUTDOWN`, `CONNECT`, `SPOOL`, et `@`, qui lance un script. C'est pour cela que notre `EXIT;` aurait aussi bien marché sans point-virgule. L'inverse est vrai aussi : `EXIT;` ou `STARTUP;` sont acceptés, le point-virgule ne les dérange pas.
:::

### Ce que RMAN sait de la base

Reconnectez-vous et demandez à RMAN de décrire la base avec `REPORT SCHEMA` :

```rman
[oracle@srv-ora ~]$ rman target /

connected to target database: ORCL (DBID=2191922239)

RMAN> REPORT SCHEMA;
using target database control file instead of recovery catalog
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

List of Temporary Files
=======================
File Size(MB) Tablespace           Maxsize(MB) Tempfile Name
---- -------- -------------------- ----------- --------------------
1    100      TEMP                 32767       /u01/app/oracle/oradata/ORCL/temp01.dbf
```

Vous reconnaissez le tableau ? Ce sont les cinq fichiers de données du chapitre 3, avec leur numéro, leur taille en mégaoctets et leur tablespace, puis le fichier temporaire du tablespace `TEMP`. La colonne `RB segs` indique si le fichier contient des segments d'annulation (*rollback segments*, le vieux nom de l'undo) : c'est le cas de `SYSTEM` et de `UNDOTBS1`.

La première ligne mérite qu'on s'y arrête : `using target database control file instead of recovery catalog`. RMAN doit bien tenir quelque part la liste des fichiers de la base et celle des sauvegardes qu'il a faites. Toutes ces notes forment le **référentiel RMAN** (*RMAN repository*). Par défaut, RMAN les range dans le **fichier de contrôle** de la base cible ; il pourrait aussi les ranger dans une base catalogue (*recovery catalog*), mais nous n'en avons pas. RMAN nous prévient simplement qu'il travaille avec le fichier de contrôle. Ce message apparaît une seule fois par session, à la première commande qui a besoin du référentiel.

::: info
Encore une raison de chouchouter le fichier de contrôle : en plus de décrire la base, il contient tout l'historique des sauvegardes. C'est pour cela que la base du Refuge en garde deux exemplaires, `control01.ctl` et `control02.ctl`.
:::

### Les réglages de RMAN

RMAN a des **réglages persistants** : des valeurs par défaut qu'il applique à chaque commande, pour vous éviter de tout répéter. La commande `SHOW ALL` les affiche tous :

```rman
[oracle@srv-ora ~]$ rman target /

connected to target database: ORCL (DBID=2191922239)

RMAN> SHOW ALL;
using target database control file instead of recovery catalog
RMAN configuration parameters for database with db_unique_name ORCL are:
CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default
CONFIGURE BACKUP OPTIMIZATION OFF; # default
CONFIGURE DEFAULT DEVICE TYPE TO DISK; # default
CONFIGURE CONTROLFILE AUTOBACKUP ON; # default
CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '%F'; # default
CONFIGURE DEVICE TYPE DISK PARALLELISM 1 BACKUP TYPE TO BACKUPSET; # default
CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK TO 1; # default
CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE DISK TO 1; # default
CONFIGURE MAXSETSIZE TO UNLIMITED; # default
CONFIGURE ENCRYPTION FOR DATABASE OFF; # default
CONFIGURE ENCRYPTION ALGORITHM 'AES128'; # default
CONFIGURE COMPRESSION ALGORITHM 'BASIC' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD TRUE ; # default
CONFIGURE ARCHIVELOG DELETION POLICY TO NONE; # default
CONFIGURE SNAPSHOT CONTROLFILE NAME TO '/u01/app/oracle/product/19c/dbhome_1/dbs/snapcf_ORCL.f'; # default
```

Pas de panique devant cette liste ! Chaque ligne est écrite sous la forme de la commande `CONFIGURE` qui permettrait de la modifier, et le commentaire `# default` signale une valeur que personne n'a encore changée. Ici, tout est à sa valeur par défaut : la base du Refuge n'a jamais été sauvegardée avec RMAN.

Retenez déjà ces quelques lignes, nous y reviendrons tout au long de la partie 2 :

- `RETENTION POLICY TO REDUNDANCY 1` : la **politique de conservation**. RMAN considère qu'une sauvegarde de chaque fichier suffit ; les plus anciennes deviennent « obsolètes ». Nous en reparlerons longuement.
- `DEFAULT DEVICE TYPE TO DISK` : les sauvegardes vont sur **disque**. L'autre possibilité, `SBT`, désigne une bande magnétique ou un logiciel de sauvegarde tiers.
- `CONTROLFILE AUTOBACKUP ON` : après chaque sauvegarde, RMAN sauvegarde **automatiquement** le fichier de contrôle et le fichier de paramètres. Gardez cette ligne en tête, nous allons la voir à l'œuvre dans un instant.
- `DEVICE TYPE DISK PARALLELISM 1 BACKUP TYPE TO BACKUPSET` : un seul **canal** travaille à la fois, et les sauvegardes sont écrites sous forme de **jeux de sauvegarde** (*backup sets*), le format propre à RMAN.

::: info
Ces réglages sont rangés, eux aussi, dans le fichier de contrôle : ils survivent à la fermeture de RMAN et au redémarrage de la base. Ils appartiennent à la base, pas à votre session.
:::

### Où vont les sauvegardes ?

Bonne question : nous n'avons indiqué aucun répertoire ! Pour le savoir, un petit détour par SQL*Plus s'impose :

```sqlplus
SQL> SHOW PARAMETER db_recovery_file_dest

NAME                                 TYPE        VALUE
------------------------------------ ----------- ------------------------------
db_recovery_file_dest                string      /u01/app/oracle/fast_recovery_
                                                 area
db_recovery_file_dest_size           big integer 4G
```

Le paramètre `DB_RECOVERY_FILE_DEST` désigne la **zone de récupération rapide** (*Fast Recovery Area*, ou FRA pour les intimes). C'est un répertoire réservé à tout ce qui sert à restaurer la base : sauvegardes RMAN, sauvegardes automatiques du fichier de contrôle, journaux archivés… Le paramètre `DB_RECOVERY_FILE_DEST_SIZE` lui fixe une taille maximale, ici 4 Go. Oracle gère lui-même le contenu de cette zone : il range chaque fichier dans un sous-répertoire à son nom, lui donne un nom unique, et sait faire de la place quand elle se remplit.

Quand une zone de récupération rapide existe et qu'on ne lui dit rien de plus, c'est là que RMAN écrit ses sauvegardes.

::: question
Et les journaux archivés du chapitre 4, ils ne sont pas dans la FRA ?
:::

Bien vu ! Au chapitre 4, `ARCHIVE LOG LIST` nous a montré qu'ils partent dans `/u01/app/oracle/archivelog`, parce que la base du Refuge a reçu une destination d'archivage explicite (le paramètre `LOG_ARCHIVE_DEST_1`). Sans elle, ils iraient eux aussi dans la FRA. Ce n'est pas gênant : RMAN sait où les trouver, puisque ARCn les a tous notés dans le fichier de contrôle.

### Avant la première sauvegarde

Avant de sauvegarder, demandons à RMAN ce qui, selon lui, a besoin de l'être :

```rman
[oracle@srv-ora ~]$ rman target /

connected to target database: ORCL (DBID=2191922239)

RMAN> REPORT NEED BACKUP;
using target database control file instead of recovery catalog
RMAN retention policy will be applied to the command
RMAN retention policy is set to redundancy 1
Report of files with less than 1 redundant backups
File #bkps Name
---- ----- -----------------------------------------------------
1    0     /u01/app/oracle/oradata/ORCL/system01.dbf
2    0     /u01/app/oracle/oradata/ORCL/sysaux01.dbf
3    0     /u01/app/oracle/oradata/ORCL/undotbs01.dbf
4    0     /u01/app/oracle/oradata/ORCL/users01.dbf
5    0     /u01/app/oracle/oradata/ORCL/refuge01.dbf
```

RMAN applique la politique de conservation (une sauvegarde par fichier) et dresse la liste des fichiers qui ne la respectent pas. La colonne `#bkps` donne le nombre de sauvegardes connues de chaque fichier : zéro partout. Autrement dit, **aucun** fichier de la base n'est protégé. Si le disque lâchait maintenant, le Refuge perdrait tout.

Il est temps d'y remédier.

### Notre première sauvegarde

Le moment est venu. Une seule commande suffit :

```rman
[oracle@srv-ora ~]$ rman target /

connected to target database: ORCL (DBID=2191922239)

RMAN> BACKUP DATABASE;
Starting backup at 15-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 15-DEC-26
channel ORA_DISK_1: finished piece 1 at 15-DEC-26
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/backupset/2026_12_15/o1_mf_nnndf_TAG20261215T222446_wwvfcqm6_.bkp tag=TAG20261215T222446 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:34
Finished backup at 15-DEC-26

Starting Control File and SPFILE Autobackup at 15-DEC-26
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/autobackup/2026_12_15/o1_mf_s_1229379920_izdybpfm_.bkp comment=NONE
Finished Control File and SPFILE Autobackup at 15-DEC-26
```

Et voilà ! La base du Refuge est sauvegardée. Pendant ce temps, elle est restée **ouverte** : les bénévoles auraient pu continuer à enregistrer des adoptions sans s'apercevoir de rien. C'est le mode ARCHIVELOG qui le permet : les modifications faites pendant la sauvegarde sont dans les journaux, et RMAN saura les rejouer.

Prenons le temps de lire ce compte rendu ligne par ligne, car vous en verrez des centaines.

`Starting backup at` ouvre la commande, avec la date du jour.

`allocated channel: ORA_DISK_1` : RMAN a ouvert un **canal** (*channel*). Un canal, c'est un processus serveur de la base cible chargé de lire les fichiers et d'écrire la sauvegarde ; la ligne suivante donne son numéro de session (`SID`) et son type de support (`DISK`). Avec un parallélisme de 1, il n'y en a qu'un.

`starting full datafile backup set` : le canal commence un **jeu de sauvegarde** complet (*full*) de fichiers de données. Les lignes `input datafile` énumèrent les cinq fichiers qu'il y met, du plus gros au plus petit.

`piece handle=…` : le nom du fichier produit. Un jeu de sauvegarde est un objet logique ; sur le disque, il est écrit dans un ou plusieurs fichiers appelés **morceaux de sauvegarde** (*backup pieces*). Ici, un seul morceau. Sur la même ligne, le **tag** : une étiquette que RMAN colle sur la sauvegarde. Faute de mieux, il la fabrique à partir de la date et de l'heure (`TAG` suivi de l'année, du mois, du jour, d'un `T` et de l'heure).

`backup set complete, elapsed time` : le jeu est terminé, et RMAN indique le temps qu'il a pris. Puis `Finished backup at` referme la commande.

Mais RMAN n'a pas fini ! Souvenez-vous de la ligne `CONTROLFILE AUTOBACKUP ON` : la sauvegarde terminée, il enchaîne sur une **sauvegarde automatique** du fichier de contrôle et du fichier de paramètres (le SPFILE), dans un second morceau, rangé ailleurs.

::: question
Pourquoi sauvegarder le fichier de contrôle à part ?
:::

Parce que c'est lui qui contient la liste des sauvegardes ! Imaginez que vous perdiez tout le serveur : pour restaurer les fichiers de données, RMAN doit savoir où sont les morceaux… et cette information est dans le fichier de contrôle, perdu lui aussi. La sauvegarde automatique résout ce problème de l'œuf et de la poule : elle est rangée à un endroit et sous un nom que RMAN sait retrouver **sans rien d'autre** que le DBID. Encore lui.

::: remember
Une sauvegarde de la base sans sauvegarde du fichier de contrôle ne vaut pas grand-chose. Laissez `CONTROLFILE AUTOBACKUP` sur `ON`.
:::

### Ce que RMAN a noté

Comme promis, RMAN a tout noté dans son référentiel. La commande `LIST` permet de le consulter, et `LIST BACKUP SUMMARY` en donne un résumé, une ligne par jeu de sauvegarde :

```rman
[oracle@srv-ora ~]$ rman target /

connected to target database: ORCL (DBID=2191922239)

RMAN> LIST BACKUP SUMMARY;
using target database control file instead of recovery catalog

List of Backups
===============
Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag
------- -- -- - ----------- --------------- ------- ------- ---------- ---
1       B  F  A DISK        15-DEC-26       1       1       NO         TAG20261215T222446
2       B  F  A DISK        15-DEC-26       1       1       NO         TAG20261215T222520
```

Deux jeux de sauvegarde : le premier contient les fichiers de données, le second la sauvegarde automatique du fichier de contrôle, avec son propre tag. Les colonnes se lisent ainsi :

- `Key` : le numéro du jeu dans le référentiel, qui permet de le désigner dans d'autres commandes ;
- `TY` : le type, `B` pour un jeu de sauvegarde (*backup set*) ;
- `LV` : le niveau, `F` pour une sauvegarde complète (*full*) ; nous verrons d'autres niveaux avec les sauvegardes incrémentales ;
- `S` : l'état, `A` pour disponible (*available*) ;
- `#Pieces` et `#Copies` : le nombre de morceaux et d'exemplaires ;
- `Compressed` : la sauvegarde est-elle compressée ? Pas encore.

Pour le détail des fichiers de données sauvegardés, on demande `LIST BACKUP OF DATABASE` :

```rman
[oracle@srv-ora ~]$ rman target /

connected to target database: ORCL (DBID=2191922239)

RMAN> LIST BACKUP OF DATABASE;
using target database control file instead of recovery catalog

List of Backup Sets
===================

BS Key  Type LV Size       Device Type Elapsed Time Completion Time
------- ---- -- ---------- ----------- ------------ ---------------
1       Full    1.66G      DISK        00:00:34     15-DEC-26
        BP Key: 1   Status: AVAILABLE  Compressed: NO  Tag: TAG20261215T222446
        Piece Name: /u01/app/oracle/fast_recovery_area/ORCL/backupset/2026_12_15/o1_mf_nnndf_TAG20261215T222446_wwvfcqm6_.bkp
  List of Datafiles in backup set 1
  File LV Type Ckp SCN    Ckp Time  Abs Fuz SCN Sparse Name
  ---- -- ---- ---------- --------- ----------- ------ ----
  1       Full 1000322    15-DEC-26              NO    /u01/app/oracle/oradata/ORCL/system01.dbf
  2       Full 1000322    15-DEC-26              NO    /u01/app/oracle/oradata/ORCL/sysaux01.dbf
  3       Full 1000322    15-DEC-26              NO    /u01/app/oracle/oradata/ORCL/undotbs01.dbf
  4       Full 1000322    15-DEC-26              NO    /u01/app/oracle/oradata/ORCL/users01.dbf
  5       Full 1000322    15-DEC-26              NO    /u01/app/oracle/oradata/ORCL/refuge01.dbf
```

On retrouve le jeu numéro 1, sa taille, le temps qu'il a pris, son morceau (`BP Key` est le numéro du morceau, `Piece Name` son chemin), puis la liste des cinq fichiers qu'il contient. La colonne `Ckp SCN` mérite un mot : c'est le **numéro de changement** (*System Change Number*) auquel chaque fichier a été lu. Le SCN est l'horloge interne d'Oracle, un compteur qui avance à chaque transaction validée. C'est lui qui dira à RMAN, le jour de la restauration, à partir de quel point il faut rejouer les journaux archivés.

Et le fichier de contrôle ?

```rman
[oracle@srv-ora ~]$ rman target /

connected to target database: ORCL (DBID=2191922239)

RMAN> LIST BACKUP OF CONTROLFILE;
using target database control file instead of recovery catalog

List of Backup Sets
===================

BS Key  Type LV Size       Device Type Elapsed Time Completion Time
------- ---- -- ---------- ----------- ------------ ---------------
2       Full    9.20M      DISK        00:00:01     15-DEC-26
        BP Key: 2   Status: AVAILABLE  Compressed: NO  Tag: TAG20261215T222520
        Piece Name: /u01/app/oracle/fast_recovery_area/ORCL/autobackup/2026_12_15/o1_mf_s_1229379920_izdybpfm_.bkp
  Control File Included: Ckp SCN: 1000323      Ckp time: 15-DEC-26
```

Il est bien dans le jeu numéro 2, avec le SCN auquel il a été copié. Ce jeu contient aussi le SPFILE ; `LIST BACKUP OF SPFILE` vous le confirmerait.

::: info
Sur un vrai serveur, vous remarqueriez que le jeu de sauvegarde est souvent **plus petit** que la somme des fichiers de données : RMAN saute les blocs qui n'ont jamais servi. Dans notre lab, les fichiers de données sont décrits par leur taille nominale, et le jeu de sauvegarde a donc la même taille qu'eux.
:::

### Les sauvegardes sur le disque

Quittez RMAN et allons voir ce qu'il a écrit dans la zone de récupération rapide :

```console
[oracle@srv-ora ~]$ ls -lR /u01/app/oracle/fast_recovery_area/ORCL
/u01/app/oracle/fast_recovery_area/ORCL:
total 8
drwxr-x--- 3 oracle oinstall 4096 Dec 15 22:25 autobackup
drwxr-x--- 3 oracle oinstall 4096 Dec 15 22:24 backupset

/u01/app/oracle/fast_recovery_area/ORCL/autobackup:
total 4
drwxr-x--- 2 oracle oinstall 4096 Dec 15 22:25 2026_12_15

/u01/app/oracle/fast_recovery_area/ORCL/autobackup/2026_12_15:
total 9424
-rw-r----- 1 oracle oinstall 9650176 Dec 15 22:25 o1_mf_s_1229379920_izdybpfm_.bkp

/u01/app/oracle/fast_recovery_area/ORCL/backupset:
total 4
drwxr-x--- 2 oracle oinstall 4096 Dec 15 22:24 2026_12_15

/u01/app/oracle/fast_recovery_area/ORCL/backupset/2026_12_15:
total 1740800
-rw-r----- 1 oracle oinstall 1782579200 Dec 15 22:24 o1_mf_nnndf_TAG20261215T222446_wwvfcqm6_.bkp
```

Oracle a créé deux sous-répertoires sous `ORCL` : `backupset` pour les sauvegardes, et `autobackup` pour les sauvegardes automatiques du fichier de contrôle. Dans chacun, un répertoire par jour, et dedans, nos deux morceaux.

Leurs noms suivent la règle des fichiers gérés par Oracle (*Oracle Managed Files*, ou OMF) : `o1_mf_` en tête, puis un code qui dit ce que contient le fichier, puis un suffixe tiré au hasard pour garantir l'unicité. `nnndf` désigne un jeu de fichiers de données complet, et `s` une sauvegarde automatique, suivie d'un numéro qui horodate la sauvegarde. Vous n'aurez jamais à retenir ces noms : c'est RMAN qui s'en souvient pour vous.

Regardez aussi les droits : `-rw-r-----`. Seul `oracle` peut écrire ces fichiers, et seuls les membres du groupe `oinstall` peuvent les lire. Le reste du monde n'y a pas accès, et c'est voulu.

::: warning
Une sauvegarde contient **toutes** les données de la base : les adoptants, leurs adresses, les dons. Quiconque met la main sur un morceau de sauvegarde peut reconstruire la base chez lui. Traitez vos sauvegardes avec le même soin que la base elle-même. Nous verrons dans la partie 2 comment les chiffrer.
:::

### La base est-elle protégée ?

Retournons dans RMAN et posons la question du début :

```rman
[oracle@srv-ora ~]$ rman target /

connected to target database: ORCL (DBID=2191922239)

RMAN> REPORT NEED BACKUP;
using target database control file instead of recovery catalog
RMAN retention policy will be applied to the command
RMAN retention policy is set to redundancy 1
Report of files with less than 1 redundant backups
File #bkps Name
---- ----- -----------------------------------------------------
```

La liste est vide. Chaque fichier de données possède désormais au moins une sauvegarde, comme l'exige la politique de conservation. La base du Refuge est **protégée**. Vous pouvez aller annoncer la nouvelle à la présidente du refuge.

::: question
C'est tout ? Une commande et c'est fini ?
:::

C'est tout pour une **première** sauvegarde. Mais une sauvegarde isolée vieillit vite : demain soir, elle aura un jour de retard, et il faudra rejouer une journée entière de journaux archivés pour revenir au présent. Il faut aussi sauvegarder ces journaux archivés, faire de la place quand la FRA se remplit, vérifier que les sauvegardes sont lisibles, et automatiser tout cela pour ne plus jamais y penser. C'est tout le programme de la partie 2.

### TP : à vous de jouer

Fin de la première partie, place au TP ! Faites-le avant de lire la correction : dans le lab, une erreur ne coûte rien.

La présidente du refuge vous demande une seconde sauvegarde, facile à reconnaître, avant la grande journée portes ouvertes de samedi. Voici ce qu'elle attend :

1. une sauvegarde complète de la base, avec le tag `PORTES_OUVERTES` ;
2. la liste des jeux de sauvegarde qui portent ce tag, et rien d'autre ;
3. la preuve que chaque fichier de données possède maintenant **deux** sauvegardes.

Un indice pour le point 1 : la commande `BACKUP` accepte une clause `TAG 'étiquette'`. Pour le point 2, `LIST BACKUP` aussi. Pour le point 3, `REPORT NEED BACKUP` accepte une clause `REDUNDANCY n` qui remplace, le temps d'une commande, la politique de conservation.

#### Correction

Pour le point 1, il suffit d'ajouter le tag à la commande que vous connaissez déjà :

```rman
[oracle@srv-ora ~]$ rman target /

connected to target database: ORCL (DBID=2191922239)

RMAN> BACKUP DATABASE TAG 'portes_ouvertes';
Starting backup at 15-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 15-DEC-26
channel ORA_DISK_1: finished piece 1 at 15-DEC-26
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/backupset/2026_12_15/o1_mf_nnndf_PORTES_OUVERTES_c4dia340_.bkp tag=PORTES_OUVERTES comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:34
Finished backup at 15-DEC-26

Starting Control File and SPFILE Autobackup at 15-DEC-26
piece handle=/u01/app/oracle/fast_recovery_area/ORCL/autobackup/2026_12_15/o1_mf_s_1229379955_t5x8npyh_.bkp comment=NONE
Finished Control File and SPFILE Autobackup at 15-DEC-26
```

Le tag apparaît sur la ligne `piece handle` du jeu de fichiers de données, et jusque dans le nom du morceau. RMAN l'a écrit en majuscules : les tags ne font pas de différence entre majuscules et minuscules. La sauvegarde automatique, elle, ne porte pas votre tag : c'est une sauvegarde à part, et `LIST BACKUP SUMMARY` vous montrerait qu'elle a reçu, comme la première fois, un tag fabriqué à partir de la date et de l'heure.

Pour le point 2, `LIST BACKUP TAG` filtre les jeux par étiquette :

```rman
[oracle@srv-ora ~]$ rman target /

connected to target database: ORCL (DBID=2191922239)

RMAN> LIST BACKUP TAG 'PORTES_OUVERTES';
using target database control file instead of recovery catalog

List of Backup Sets
===================

BS Key  Type LV Size       Device Type Elapsed Time Completion Time
------- ---- -- ---------- ----------- ------------ ---------------
3       Full    1.66G      DISK        00:00:34     15-DEC-26
        BP Key: 3   Status: AVAILABLE  Compressed: NO  Tag: PORTES_OUVERTES
        Piece Name: /u01/app/oracle/fast_recovery_area/ORCL/backupset/2026_12_15/o1_mf_nnndf_PORTES_OUVERTES_c4dia340_.bkp
  List of Datafiles in backup set 3
  File LV Type Ckp SCN    Ckp Time  Abs Fuz SCN Sparse Name
  ---- -- ---- ---------- --------- ----------- ------ ----
  1       Full 1000323    15-DEC-26              NO    /u01/app/oracle/oradata/ORCL/system01.dbf
  2       Full 1000323    15-DEC-26              NO    /u01/app/oracle/oradata/ORCL/sysaux01.dbf
  3       Full 1000323    15-DEC-26              NO    /u01/app/oracle/oradata/ORCL/undotbs01.dbf
  4       Full 1000323    15-DEC-26              NO    /u01/app/oracle/oradata/ORCL/users01.dbf
  5       Full 1000323    15-DEC-26              NO    /u01/app/oracle/oradata/ORCL/refuge01.dbf
```

Pour le point 3, on demande à RMAN la liste des fichiers qui ont moins de deux sauvegardes :

```rman
[oracle@srv-ora ~]$ rman target /

connected to target database: ORCL (DBID=2191922239)

RMAN> REPORT NEED BACKUP REDUNDANCY 2;
using target database control file instead of recovery catalog
Report of files with less than 2 redundant backups
File #bkps Name
---- ----- -----------------------------------------------------
```

La liste est vide : chaque fichier a deux sauvegardes. Comparez avec le rapport de tout à l'heure : les deux lignes `RMAN retention policy…` ont disparu, et le titre parle maintenant de `less than 2 redundant backups`. RMAN a appliqué la redondance que vous lui avez demandée, sans toucher à la politique enregistrée, qui reste `REDUNDANCY 1`.

Si vous avez trouvé tout seul, bravo : vous savez maintenant sauvegarder une base Oracle. Si vous avez bloqué, relisez le chapitre en tapant chaque commande, puis recommencez le TP.

::: summary
- **RMAN** est le client de sauvegarde et de restauration d'Oracle ; il se connecte à la **base cible** avec `rman target /`.
- Le **DBID** identifie la base de façon unique : notez-le en lieu sûr.
- Les commandes RMAN se terminent par un **point-virgule** ; l'invite `2>` signale qu'il manque.
- Le **référentiel RMAN** (fichiers de la base, sauvegardes, réglages) est rangé dans le **fichier de contrôle**.
- `REPORT SCHEMA` décrit la base, `SHOW ALL` affiche les réglages persistants.
- Les sauvegardes vont par défaut dans la **zone de récupération rapide** (`DB_RECOVERY_FILE_DEST`).
- `BACKUP DATABASE` écrit un **jeu de sauvegarde**, fait d'un ou plusieurs **morceaux**, identifié par un **tag** ; la base reste ouverte.
- Avec `CONTROLFILE AUTOBACKUP ON`, chaque sauvegarde est suivie d'une sauvegarde automatique du fichier de contrôle et du SPFILE.
- `LIST BACKUP` consulte le référentiel, `REPORT NEED BACKUP` dit ce qui n'est pas protégé.
:::
