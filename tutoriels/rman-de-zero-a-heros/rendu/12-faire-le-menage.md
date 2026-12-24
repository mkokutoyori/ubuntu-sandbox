## Faire le ménage : la politique de conservation

Depuis le chapitre 5, le Refuge n'a jamais rien effacé. Chaque sauvegarde complète, chaque copie, chaque niveau 0 et chaque niveau 1 est toujours là, sur `srv-sauv`. Allons voir l'état du disque :

```console
root@srv-sauv:~# df -h /srv/sauvegardes
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        48G   13G   36G  26% /
root@srv-sauv:~# ls /srv/sauvegardes | wc -l
83
```

83 fichiers et 13 Go, en une poignée de chapitres. Au rythme d'une vraie entreprise, avec une sauvegarde par nuit, le disque serait plein en quelques semaines. Il faut faire le ménage.

La pire façon de le faire serait d'ouvrir le répertoire et de lancer un `rm` sur les fichiers qui ont l'air vieux. RMAN, lui, continuerait à croire qu'ils existent, et vous ne sauriez jamais si vous venez d'effacer la seule sauvegarde capable de remettre la base debout. La bonne façon, c'est de dire à RMAN **jusqu'où vous voulez pouvoir revenir en arrière**, et de le laisser calculer ce qui ne sert plus. C'est le rôle de la **politique de conservation** (*retention policy*).

### La politique actuelle

Nous l'avons croisée au chapitre 5 dans la sortie de `SHOW ALL`. Demandons-la seule :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> SHOW RETENTION POLICY;
using target database control file instead of recovery catalog
RMAN configuration parameters for database with db_unique_name ORCL are:
CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default
```

`REDUNDANCY 1`, et le commentaire `# default` nous rappelle que personne ne l'a choisie : c'est la valeur par défaut. Elle signifie : « garde **une** sauvegarde de chaque fichier ». Tout ce qui dépasse est dit **obsolète** : RMAN n'en a plus besoin pour restaurer la base.

### Ce qui est obsolète

RMAN ne supprime rien sans qu'on le lui demande. Avant d'effacer, on regarde avec `REPORT OBSOLETE` :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> REPORT OBSOLETE;
using target database control file instead of recovery catalog
RMAN retention policy will be applied to the command
RMAN retention policy is set to redundancy 1
Report of obsolete backups and copies
Type                 Key    Completion Time    Filename/Handle
-------------------- ------ ------------------ --------------------
Backup Set           1      21-DEC-26
  Backup Piece       1      21-DEC-26          /u01/app/oracle/fast_recovery_area/ORCL/backupset/2026_12_21/o1_mf_nnndf_TAG20261221T170801_cs9ojdw7_.bkp
Backup Set           2      21-DEC-26
[... 173 lignes omises ...]
  Backup Piece       92     21-DEC-26          /sauvegardes/c-1603570525-20261221-23
Backup Set           90     21-DEC-26
  Backup Piece       94     21-DEC-26          /sauvegardes/c-1603570525-20261221-24
```

La liste est longue : presque tout ce que nous avons fait depuis le début du livre. Chaque jeu de sauvegarde occupe deux lignes, une ligne `Backup Set` avec sa clé, puis une ligne `Backup Piece` par pièce, avec le nom du fichier. Cherchez aussi, au milieu de la liste, la ligne `Datafile Copy` : c'est la copie de `refuge_data` faite au chapitre 10. Une copie n'est pas un jeu, elle n'a pas de pièce, d'où son type à part.

Le plus instructif, c'est ce qui **manque** dans la liste. Cinq jeux n'y sont pas :

- **89**, le niveau 0 `DIMANCHE` du chapitre 11, la sauvegarde la plus récente des fichiers 1 à 5 et 7 ;
- **71**, la sauvegarde compressée `ARCHIVES_2025` du chapitre 10 : le niveau 0 du dimanche a sauté le fichier 6, en lecture seule, donc 71 reste sa sauvegarde la plus récente ;
- **91**, le niveau 1 `MERCREDI` ;
- **92**, la dernière sauvegarde automatique du fichier de contrôle et du SPFILE ;
- **45**, la sauvegarde du SPFILE faite au chapitre 9.

Pour décider, RMAN applique une règle en deux temps :

1. pour chaque fichier de données, il garde les *n* sauvegardes **complètes ou de niveau 0** (ou copies) les plus récentes, *n* étant la redondance ; toute sauvegarde plus ancienne de ce fichier est obsolète. Un jeu qui contient plusieurs fichiers n'est obsolète que lorsque **tous** ses fichiers le sont ;
2. les **niveaux 1** et les **journaux archivés** ne comptent pas dans ce calcul. RMAN les garde tant qu'ils peuvent encore s'appliquer à une sauvegarde conservée, c'est-à-dire tant qu'ils sont plus récents qu'elle ; plus vieux, ils deviennent obsolètes.

Le fichier de contrôle suit la même règle que les fichiers de données : avec `REDUNDANCY 1`, seule sa sauvegarde la plus récente, 92, est gardée.

::: question
Le niveau 1 du mercredi est plus récent que le niveau 0 du dimanche. Pourquoi RMAN ne garde-t-il pas seulement le mercredi ?
:::

Parce qu'un niveau 1 ne contient que les blocs qui ont changé depuis son parent. Seul, il ne permet de rien restaurer : il faut d'abord remettre le niveau 0, puis appliquer le niveau 1 par-dessus. C'est pourquoi la règle ne compte que les sauvegardes complètes, de niveau 0 ou les copies : ce sont les seules qui peuvent servir de point de départ. Le niveau 1 du mercredi est gardé parce qu'il s'applique au dimanche. À l'inverse, le jeu 87, le niveau 1 du chapitre 11 pris *avant* le dimanche, est dans la liste : il ne s'applique plus à rien de ce qu'on garde.

### Compter en jours plutôt qu'en sauvegardes

La redondance compte des sauvegardes, pas du temps. Faites trois sauvegardes complètes dans la même matinée avec `REDUNDANCY 1`, et les deux premières deviennent obsolètes : vous ne pouvez plus revenir avant la dernière, même si elle date d'il y a dix minutes.

Or la question que se pose le responsable du Refuge n'est pas « combien de sauvegardes ? », c'est « jusqu'à quand puis-je revenir en arrière ? ». Si un bénévole efface les dons du mois par erreur et qu'on ne s'en aperçoit que six jours plus tard, il faut pouvoir remettre la base dans l'état d'avant l'erreur. C'est ce que dit la **fenêtre de restauration** (*recovery window*) :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;
using target database control file instead of recovery catalog
new RMAN configuration parameters:
CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;
new RMAN configuration parameters are successfully stored
```

Avec une fenêtre de 7 jours, RMAN garde de quoi remettre la base dans l'état où elle était à **n'importe quel instant** des 7 derniers jours. Pour cela, il lui faut, pour chaque fichier, une sauvegarde faite **avant** le début de la fenêtre (sinon, impossible de reconstruire le fichier tel qu'il était il y a 7 jours), puis tout ce qui suit : les niveaux 1 et les journaux archivés pour avancer jusqu'à l'instant voulu. Cette sauvegarde d'avant la fenêtre, la plus récente de toutes celles qui sont plus vieilles que 7 jours, est l'**ancre** du fichier. Tout ce qui est plus ancien que l'ancre est obsolète.

Que dit RMAN avec cette nouvelle règle ?

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> REPORT OBSOLETE;
using target database control file instead of recovery catalog
RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
no obsolete backups found
```

Plus rien n'est obsolète ! Toutes nos sauvegardes datent d'aujourd'hui : aucune n'est antérieure au début de la fenêtre, aucun fichier n'a d'ancre, et RMAN garde donc tout. `REPORT NEED BACKUP` confirme qu'il nous manque quelque chose :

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
1    0     /u01/app/oracle/oradata/ORCL/system01.dbf
2    0     /u01/app/oracle/oradata/ORCL/sysaux01.dbf
3    0     /u01/app/oracle/oradata/ORCL/undotbs01.dbf
4    0     /u01/app/oracle/oradata/ORCL/users01.dbf
5    0     /u01/app/oracle/oradata/ORCL/refuge01.dbf
6    0     /u01/app/oracle/oradata/ORCL/archives01.dbf
7    0     /u01/app/oracle/oradata/ORCL/photos01.dbf
```

Les sept fichiers sont listés : aucun n'a de sauvegarde assez ancienne pour remonter 7 jours en arrière. Ce n'est pas grave, et c'est logique : on ne peut pas revenir à un instant antérieur à sa toute première sauvegarde. Le problème se réglera de lui-même avec le temps.

### Faire passer le temps

Encore faut-il que le temps passe. Dans le laboratoire, nous allons tricher : avancer l'horloge de `srv-ora` de quinze jours, en root.

```console
root@srv-ora:~# date
Mon Dec 21 17:14:28 UTC 2026
root@srv-ora:~# date -s '+15 days'
Tue Jan  5 17:14:28 UTC 2027
```

::: warning
Ne faites **jamais** cela sur un vrai serveur. La base, les tâches planifiées, les journaux du système, les certificats et l'authentification réseau se fient tous à l'horloge ; l'avancer de quinze jours dérègle tout cela d'un coup. Ici, c'est un simulateur, et c'est le seul moyen de vivre deux semaines en cinq secondes.
:::

La base voit bien la nouvelle date :

```sqlplus
SQL> SELECT TO_CHAR(SYSDATE, 'DD/MM/YYYY') AS aujourd_hui FROM dual;

AUJOURD_HU
----------
05/01/2027
```

Et pour RMAN, nos sauvegardes ont maintenant quinze jours, toutes plus vieilles que le début de la fenêtre :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> REPORT OBSOLETE;
using target database control file instead of recovery catalog
RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
Report of obsolete backups and copies
Type                 Key    Completion Time    Filename/Handle
-------------------- ------ ------------------ --------------------
Backup Set           1      21-DEC-26
  Backup Piece       1      21-DEC-26          /u01/app/oracle/fast_recovery_area/ORCL/backupset/2026_12_21/o1_mf_nnndf_TAG20261221T170801_cs9ojdw7_.bkp
Backup Set           2      21-DEC-26
[... 173 lignes omises ...]
  Backup Piece       92     21-DEC-26          /sauvegardes/c-1603570525-20261221-23
Backup Set           90     21-DEC-26
  Backup Piece       94     21-DEC-26          /sauvegardes/c-1603570525-20261221-24
```

On retrouve la même liste qu'avec `REDUNDANCY 1`, et pour cause : l'ancre de chaque fichier est sa sauvegarde la plus récente d'avant la fenêtre, c'est-à-dire, ici, sa sauvegarde la plus récente tout court. 89 et 71 sont les ancres, 91 s'applique à 89, 92 est l'ancre du fichier de contrôle. Et `REPORT NEED BACKUP` n'a plus rien à signaler :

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
```

### Supprimer : DELETE OBSOLETE

La commande qui fait le ménage reprend exactement la liste de `REPORT OBSOLETE`, et demande confirmation avant d'effacer quoi que ce soit. Répondons d'abord `NO`, pour voir :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> DELETE OBSOLETE;
using target database control file instead of recovery catalog
RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=301 device type=DISK
Deleting the following obsolete backups and copies:
Type                 Key    Completion Time    Filename/Handle
-------------------- ------ ------------------ --------------------
Backup Set           1      21-DEC-26
  Backup Piece       1      21-DEC-26          /u01/app/oracle/fast_recovery_area/ORCL/backupset/2026_12_21/o1_mf_nnndf_TAG20261221T170801_cs9ojdw7_.bkp
Backup Set           2      21-DEC-26
[... 174 lignes omises ...]
Backup Set           90     21-DEC-26
  Backup Piece       94     21-DEC-26          /sauvegardes/c-1603570525-20261221-24

Do you really want to delete the above objects (enter YES or NO)? NO
```

Rien n'a été supprimé. Cette fois, répondons `YES` :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> DELETE OBSOLETE;
using target database control file instead of recovery catalog
RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=304 device type=DISK
Deleting the following obsolete backups and copies:
Type                 Key    Completion Time    Filename/Handle
-------------------- ------ ------------------ --------------------
Backup Set           1      21-DEC-26
[... 109 lignes omises ...]
Datafile Copy        57     21-DEC-26          /sauvegardes/ORCL_20261221_data_D-ORCL_I-1603570525_TS-REFUGE_DATA_FNO-5_1p5aicte.bkp
[... 69 lignes omises ...]
Do you really want to delete the above objects (enter YES or NO)? YES
[... 110 lignes omises ...]
deleted datafile copy
datafile copy file name=/sauvegardes/ORCL_20261221_data_D-ORCL_I-1603570525_TS-REFUGE_DATA_FNO-5_1p5aicte.bkp RECID=57 STAMP=1252602799
[... 66 lignes omises ...]
deleted backup piece
backup piece handle=/sauvegardes/c-1603570525-20261221-24 RECID=94 STAMP=1252602866
Deleted 90 objects
```

Pour chaque pièce, RMAN efface le fichier **et** sa ligne dans le fichier de contrôle : `deleted backup piece`, suivi du nom du fichier. La copie du chapitre 10 est supprimée de la même façon, avec les mots `deleted datafile copy`. Le bilan tient en une ligne : `Deleted 90 objects`. Côté `srv-sauv` :

```console
root@srv-sauv:~# df -h /srv/sauvegardes
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        48G  1.4G   47G   3% /
root@srv-sauv:~# ls /srv/sauvegardes | wc -l
5
```

De 13 Go à 1,4 Go, de 83 fichiers à 5. Et voici ce que RMAN a gardé :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST BACKUP SUMMARY;
using target database control file instead of recovery catalog

List of Backups
===============
Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag
------- -- -- - ----------- --------------- ------- ------- ---------- ---
45      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171147
71      B  F  A DISK        21-DEC-26       1       2       YES        ARCHIVES_2025
89      B  0  A DISK        21-DEC-26       1       1       NO         DIMANCHE
91      B  1  A DISK        21-DEC-26       1       1       NO         MERCREDI
92      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171427
```

Exactement les cinq jeux qui manquaient à la liste.

::: info
`DELETE OBSOLETE` accepte, comme `REPORT OBSOLETE`, une autre règle que celle configurée, pour une fois : `DELETE OBSOLETE REDUNDANCY 2;` ou `DELETE OBSOLETE RECOVERY WINDOW OF 30 DAYS;`. Et dans un script, où personne n'est là pour répondre `YES`, on écrit `DELETE NOPROMPT OBSOLETE;`. Nous nous en servirons pour automatiser les sauvegardes, au chapitre 14.
:::

### Garder une sauvegarde hors des règles

Fin d'année : le trésorier du Refuge doit pouvoir consulter les comptes tels qu'ils sont aujourd'hui pendant toute une année, quoi qu'il arrive aux sauvegardes ordinaires. Avec une fenêtre de 7 jours, la sauvegarde de ce soir sera obsolète dans une semaine. Il nous faut une sauvegarde qui échappe à la politique de conservation : une **sauvegarde d'archivage**, faite avec l'option `KEEP`.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE TAG 'bilan_2026'
2>   KEEP UNTIL TIME 'SYSDATE+365';
Starting backup at 05-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=309 device type=DISK
backup will be obsolete on date 05-JAN-28
archived logs required to recover from this backup will be backed up
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
input datafile file number=00007 name=/u01/app/oracle/oradata/ORCL/photos01.dbf
input datafile file number=00006 name=/u01/app/oracle/oradata/ORCL/archives01.dbf
channel ORA_DISK_1: starting piece 1 at 05-JAN-27
channel ORA_DISK_1: finished piece 1 at 05-JAN-27
piece handle=/sauvegardes/ORCL_20270105_2t5bpujk_1_1.bkp tag=BILAN_2026 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:27
current log archived
using channel ORA_DISK_1
backup will be obsolete on date 05-JAN-28
archived logs required to recover from this backup will be backed up
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=16 RECID=15 STAMP=1253898895
channel ORA_DISK_1: starting piece 1 at 05-JAN-27
channel ORA_DISK_1: finished piece 1 at 05-JAN-27
piece handle=/sauvegardes/ORCL_20270105_2u5bpukf_1_1.bkp tag=BILAN_2026 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
using channel ORA_DISK_1
backup will be obsolete on date 05-JAN-28
archived logs required to recover from this backup will be backed up
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
including current SPFILE in backup set
channel ORA_DISK_1: starting piece 1 at 05-JAN-27
channel ORA_DISK_1: finished piece 1 at 05-JAN-27
piece handle=/sauvegardes/ORCL_20270105_2v5bpukg_1_1.bkp tag=BILAN_2026 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
using channel ORA_DISK_1
backup will be obsolete on date 05-JAN-28
archived logs required to recover from this backup will be backed up
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
including current control file in backup set
channel ORA_DISK_1: starting piece 1 at 05-JAN-27
channel ORA_DISK_1: finished piece 1 at 05-JAN-27
piece handle=/sauvegardes/ORCL_20270105_305bpukh_1_1.bkp tag=BILAN_2026 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 05-JAN-27

Starting Control File and SPFILE Autobackup at 05-JAN-27
piece handle=/sauvegardes/c-1603570525-20270105-00 comment=NONE
Finished Control File and SPFILE Autobackup at 05-JAN-27
```

Plusieurs choses ont changé par rapport à une sauvegarde ordinaire :

- RMAN annonce tout de suite `backup will be obsolete on date`, la date que nous avons choisie, dans un an ;
- le fichier 6, en lecture seule, n'est **pas** sauté : une sauvegarde d'archivage doit pouvoir remettre la base debout à elle seule, l'optimisation ne s'y applique pas ;
- RMAN fait archiver le journal courant (`current log archived`) et sauvegarde les journaux archivés nécessaires pour rendre cette sauvegarde cohérente : c'est le sens de `archived logs required to recover from this backup will be backed up` ;
- il sauvegarde aussi le SPFILE et le fichier de contrôle, chacun dans son propre jeu.

Quatre jeux, le même tag, et tous dans `/sauvegardes`. `LIST BACKUP` affiche leur échéance :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST BACKUP TAG 'bilan_2026';
using target database control file instead of recovery catalog

List of Backup Sets
===================

BS Key  Type LV Size       Device Type Elapsed Time Completion Time
------- ---- -- ---------- ----------- ------------ ---------------
93      Full    1.33G      DISK        00:00:27     05-JAN-27
[... 43 lignes omises ...]
```

`Keep: BACKUP_LOGS` rappelle que les journaux nécessaires font partie de la sauvegarde, `Until` donne sa date d'échéance. D'ici là, aucune politique ne la rendra obsolète :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> REPORT OBSOLETE;
using target database control file instead of recovery catalog
RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
no obsolete backups found
```

Le jour de l'échéance passé, elle redeviendra une sauvegarde comme les autres, obsolète, et le prochain `DELETE OBSOLETE` l'emportera.

::: info
On peut aussi changer d'avis après coup : `CHANGE BACKUPSET 93 KEEP UNTIL TIME 'SYSDATE+730';` prolonge une sauvegarde existante, et `CHANGE BACKUPSET 93 NOKEEP;` la remet sous la politique de conservation.
:::

Et si l'on veut garder une sauvegarde **pour toujours** ?

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE TAG 'eternel' KEEP FOREVER;
Starting backup at 05-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=316 device type=DISK
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of backup command at 01/05/2027 17:14:59
RMAN-06522: KEEP FOREVER option is not supported without the recovery catalog
```

`KEEP FOREVER` est refusé : une sauvegarde éternelle doit être enregistrée ailleurs que dans le fichier de contrôle, dont les lignes les plus anciennes finissent par être recyclées. Il faut un **catalogue de restauration**, une petite base dédiée que nous installerons dans la quatrième partie.

### Exercice

Une semaine plus tard, le Refuge reprend son rythme :

1. faites le niveau 0 du dimanche, sur toute la base, avec le tag `DIMANCHE` ;
2. demandez à RMAN ce qui est obsolète. Avant de taper la commande, essayez de prévoir sa réponse ;
3. avancez l'horloge de `srv-ora` de huit jours ;
4. redemandez ce qui est obsolète, en essayant encore de prévoir ;
5. faites le ménage sans confirmation, puis vérifiez ce qui reste.

#### Correction

Le niveau 0 :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP INCREMENTAL LEVEL 0 DATABASE TAG 'dimanche';
Starting backup at 05-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=319 device type=DISK
skipping datafile 6; already backed up 2 time(s)
channel ORA_DISK_1: starting incremental level 0 datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
input datafile file number=00007 name=/u01/app/oracle/oradata/ORCL/photos01.dbf
channel ORA_DISK_1: starting piece 1 at 05-JAN-27
channel ORA_DISK_1: finished piece 1 at 05-JAN-27
piece handle=/sauvegardes/ORCL_20270105_325bpukj_1_1.bkp tag=DIMANCHE comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:27
Finished backup at 05-JAN-27

Starting Control File and SPFILE Autobackup at 05-JAN-27
piece handle=/sauvegardes/c-1603570525-20270105-01 comment=NONE
Finished Control File and SPFILE Autobackup at 05-JAN-27
```

Le fichier 6 est encore sauté. Avec une fenêtre de restauration, sur disque, il suffit d'**une** sauvegarde identique pour que l'optimisation saute un fichier en lecture seule, même si cette sauvegarde est plus vieille que la fenêtre : la politique la gardera de toute façon, puisqu'elle en a besoin.

Ce qui est obsolète :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> REPORT OBSOLETE;
using target database control file instead of recovery catalog
RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
no obsolete backups found
```

Rien. Le début de la fenêtre est sept jours en arrière, avant notre nouveau dimanche : 89 reste l'ancre des fichiers 1 à 5 et 7, 71 celle du fichier 6, et 91 s'applique à 89. Le nouveau niveau 0 est dans la fenêtre, il ne remplace encore rien.

Huit jours plus tard :

```console
root@srv-ora:~# date -s '+8 days'
Wed Jan 13 17:15:27 UTC 2027
```

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> REPORT OBSOLETE;
using target database control file instead of recovery catalog
RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
Report of obsolete backups and copies
Type                 Key    Completion Time    Filename/Handle
-------------------- ------ ------------------ --------------------
Backup Set           89     21-DEC-26
  Backup Piece       93     21-DEC-26          /sauvegardes/ORCL_20261221_2p5aicum_1_1.bkp
Backup Set           91     21-DEC-26
  Backup Piece       95     21-DEC-26          /sauvegardes/ORCL_20261221_2r5aicvi_1_1.bkp
Backup Set           92     21-DEC-26
  Backup Piece       96     21-DEC-26          /sauvegardes/c-1603570525-20261221-25
Backup Set           97     05-JAN-27
  Backup Piece       101    05-JAN-27          /sauvegardes/c-1603570525-20270105-00
```

Le nouveau dimanche est maintenant antérieur au début de la fenêtre : il devient l'ancre des fichiers 1 à 5 et 7. L'ancien dimanche, 89, plus vieux que l'ancre, est obsolète, et son niveau 1, 91, ne s'applique plus à rien de ce qu'on garde. Les anciennes sauvegardes automatiques du fichier de contrôle partent aussi. 71, lui, reste : c'est toujours la seule sauvegarde du fichier 6, donc son ancre. La sauvegarde du bilan n'apparaît pas : elle est hors des règles pour un an.

Le ménage :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> DELETE NOPROMPT OBSOLETE;
using target database control file instead of recovery catalog
RMAN retention policy will be applied to the command
RMAN retention policy is set to recovery window of 7 days
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=326 device type=DISK
Deleting the following obsolete backups and copies:
Type                 Key    Completion Time    Filename/Handle
-------------------- ------ ------------------ --------------------
Backup Set           89     21-DEC-26
  Backup Piece       93     21-DEC-26          /sauvegardes/ORCL_20261221_2p5aicum_1_1.bkp
Backup Set           91     21-DEC-26
  Backup Piece       95     21-DEC-26          /sauvegardes/ORCL_20261221_2r5aicvi_1_1.bkp
Backup Set           92     21-DEC-26
  Backup Piece       96     21-DEC-26          /sauvegardes/c-1603570525-20261221-25
Backup Set           97     05-JAN-27
  Backup Piece       101    05-JAN-27          /sauvegardes/c-1603570525-20270105-00
deleted backup piece
backup piece handle=/sauvegardes/ORCL_20261221_2p5aicum_1_1.bkp RECID=93 STAMP=1252602865
deleted backup piece
backup piece handle=/sauvegardes/ORCL_20261221_2r5aicvi_1_1.bkp RECID=95 STAMP=1252602867
deleted backup piece
backup piece handle=/sauvegardes/c-1603570525-20261221-25 RECID=96 STAMP=1252602868
deleted backup piece
backup piece handle=/sauvegardes/c-1603570525-20270105-00 RECID=101 STAMP=1253898899
Deleted 4 objects
```

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST BACKUP SUMMARY;
using target database control file instead of recovery catalog

List of Backups
===============
Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag
------- -- -- - ----------- --------------- ------- ------- ---------- ---
45      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171147
71      B  F  A DISK        21-DEC-26       1       2       YES        ARCHIVES_2025
93      B  F  A DISK        05-JAN-27       1       1       NO         BILAN_2026
94      B  A  A DISK        05-JAN-27       1       1       NO         BILAN_2026
95      B  F  A DISK        05-JAN-27       1       1       NO         BILAN_2026
96      B  F  A DISK        05-JAN-27       1       1       NO         BILAN_2026
98      B  0  A DISK        05-JAN-27       1       1       NO         DIMANCHE
99      B  F  A DISK        05-JAN-27       1       1       NO         TAG20270105T171526
```

Il reste le SPFILE du chapitre 9, la sauvegarde 71 du fichier 6, les quatre jeux du bilan, le nouveau dimanche et la dernière sauvegarde automatique : de quoi revenir à n'importe quel instant de la semaine écoulée, et aux comptes du bilan pendant un an.

::: summary
- La **politique de conservation** dit jusqu'où on veut pouvoir revenir en arrière ; `SHOW RETENTION POLICY` l'affiche, `CONFIGURE RETENTION POLICY TO …` la change.
- **`REDUNDANCY n`** garde, pour chaque fichier, les *n* sauvegardes complètes, de niveau 0 ou copies les plus récentes. **`RECOVERY WINDOW OF n DAYS`** garde de quoi revenir à n'importe quel instant des *n* derniers jours : pour chaque fichier, la dernière sauvegarde d'avant la fenêtre (l'ancre) et tout ce qui suit.
- Les **niveaux 1** et les **journaux archivés** ne comptent pas comme des sauvegardes : ils sont gardés tant qu'ils s'appliquent à une sauvegarde conservée.
- **`REPORT OBSOLETE`** liste ce qui ne sert plus, **`REPORT NEED BACKUP`** les fichiers qui manquent de sauvegardes, **`DELETE OBSOLETE`** efface les fichiers et leurs lignes dans le fichier de contrôle, après confirmation (ou sans, avec `NOPROMPT`).
- Une sauvegarde **`KEEP UNTIL TIME`** échappe à la politique jusqu'à sa date ; elle sauvegarde aussi les journaux nécessaires, le SPFILE et le fichier de contrôle. **`KEEP FOREVER`** exige un catalogue de restauration.
- On n'efface jamais une sauvegarde avec `rm` : RMAN ne le saurait pas.
:::
