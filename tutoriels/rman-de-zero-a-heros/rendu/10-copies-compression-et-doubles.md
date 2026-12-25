## Copies, compression et doubles exemplaires

Depuis le chapitre 5, toutes nos sauvegardes ont pris la même forme : des **jeux de sauvegarde** (*backup sets*), des fichiers au format propre à RMAN, que lui seul sait relire. C'est la forme par défaut, mais ce n'est pas la seule. RMAN sait aussi faire des **copies image**, des répliques exactes des fichiers de données. Il sait compresser ses jeux, et il sait en écrire deux exemplaires d'un coup.

Ce chapitre vous présente ces trois outils. Vous verrez qu'ils ne coûtent pas la même chose : l'un prend de la place, l'autre du processeur, le troisième les deux. Choisir, c'est mesurer, et c'est ce que nous allons faire, fichiers en main, sur `srv-sauv`.

### La copie image

Une copie image, c'est la photocopie d'un fichier de données : même taille, mêmes blocs, dans le même ordre. On la demande avec `BACKUP AS COPY` :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP AS COPY TABLESPACE refuge_data;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=201 device type=DISK
channel ORA_DISK_1: starting datafile copy
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
output file name=/sauvegardes/ORCL_20261221_data_D-ORCL_I-1603570525_TS-REFUGE_DATA_FNO-5_1p5aicte.bkp tag=TAG20261221T171318 RECID=57 STAMP=1252602799
channel ORA_DISK_1: datafile copy complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-14 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

La sortie est un peu différente de celle d'un jeu de sauvegarde. Le canal annonce `starting datafile copy`, une ligne `input datafile` nomme le fichier copié, et `output file name` donne le nom de la copie. Il n'y a ni « piece », ni « backup set » : une copie image n'est rangée dans aucun jeu, c'est un fichier, point.

Regardez son nom. Le format du canal est toujours `/sauvegardes/%d_%T_%U.bkp`, mais `%U` ne donne pas la même chose que pour un jeu : pour une copie image, il devient `data_D-ORCL_I-…_TS-REFUGE_DATA_FNO-5_…`, c'est-à-dire la base, son DBID, le tablespace et le numéro du fichier. RMAN fait en sorte qu'on reconnaisse une copie à son seul nom.

Les copies ne s'affichent pas avec `LIST BACKUP`, qui ne liste que les jeux. Elles ont leur propre commande :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST COPY OF TABLESPACE refuge_data;
using target database control file instead of recovery catalog
List of Datafile Copies
=======================

Key     File S Completion Time Ckp SCN    Ckp Time        Sparse
------- ---- - --------------- ---------- --------------- ------
57      5    A 21-DEC-26       1000789    21-DEC-26       NO
        Name: /sauvegardes/ORCL_20261221_data_D-ORCL_I-1603570525_TS-REFUGE_DATA_FNO-5_1p5aicte.bkp
        Tag: TAG20261221T171318
```

Chaque copie a une clé (`Key`), le numéro du fichier copié (`File`), son statut (`S`, `A` pour *available*), sa date et le SCN de son point de reprise (`Ckp SCN`) : la copie est le fichier tel qu'il était à ce SCN. La colonne `Sparse` ne concerne que certaines bases particulières, que nous ne croiserons pas. Les deux dernières lignes donnent le nom de la copie et son tag.

### Copie contre jeu : la pesée

Pour comparer, faisons un jeu de sauvegarde du même tablespace, à l'ancienne :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP TABLESPACE refuge_data;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=206 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_1r5aictg_1_1.bkp tag=TAG20261221T171320 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-15 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Puis allons voir, sur `srv-sauv`, ce que pèsent les deux fichiers. La commande `grep -v` cache les sauvegardes automatiques du fichier de contrôle, dont les noms commencent par `c-` :

```console
root@srv-sauv:~# ls -lt /srv/sauvegardes | grep -v ' c-' | head -3
total 11397896
-rw-r----- 1 oracle oinstall    1703936 Dec 21 17:13 ORCL_20261221_1r5aictg_1_1.bkp
-rw-r----- 1 oracle oinstall   52428800 Dec 21 17:13 ORCL_20261221_data_D-ORCL_I-1603570525_TS-REFUGE_DATA_FNO-5_1p5aicte.bkp
```

La copie pèse 52 428 800 octets, exactement 50 Mo, la taille du fichier `refuge01.dbf`. Le jeu de sauvegarde, lui, tient en 1 703 936 octets, à peine plus d'1,6 Mo. Trente fois moins ! Pourquoi une telle différence ?

Parce qu'un fichier de données n'est presque jamais plein. Quand on le crée, Oracle réserve toute la place d'un coup, mais il ne la remplit qu'au fur et à mesure que les tables grandissent. La vue `DBA_FREE_SPACE` dit combien de place il reste libre :

```sqlplus
SQL> SELECT file_id, ROUND(SUM(bytes)/1024/1024, 1) AS libre_mo
  2    FROM dba_free_space
  3   WHERE tablespace_name = 'REFUGE_DATA'
  4   GROUP BY file_id;

   FILE_ID   LIBRE_MO
---------- ----------
         5       48.4
```

Plus de 48 Mo libres sur 50. Ces blocs-là ne contiennent rien, et RMAN le sait : quand il écrit un jeu de sauvegarde sur disque, il **saute les blocs qui n'appartiennent à aucun objet**. Oracle appelle cela la *compression des blocs inutilisés* (*unused block compression*), même s'il ne s'agit pas de compression au sens habituel : RMAN ne lit tout simplement pas ce qui est vide. La copie image, elle, est une photocopie fidèle : elle recopie tout, le vide compris.

::: question
Mais alors, à quoi sert une copie image, si elle prend autant de place ?
:::

À restaurer vite, très vite. Un jeu de sauvegarde doit être relu et décodé par RMAN, bloc par bloc, pour reconstruire le fichier. Une copie image *est* déjà le fichier : en cas de panne, on peut dire à la base de l'utiliser telle quelle, à l'endroit où elle se trouve, sans rien recopier. Nous verrons cette manœuvre dans la troisième partie. Retenez pour l'instant que la copie image échange de la place contre du temps de restauration.

### Compresser les jeux de sauvegarde

On peut aller plus loin que le saut des blocs vides et compresser pour de bon le contenu des blocs, comme le ferait `gzip`. Il suffit d'ajouter un mot :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP AS COMPRESSED BACKUPSET TABLESPACE refuge_data;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=210 device type=DISK
channel ORA_DISK_1: starting compressed full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_1t5aicti_1_1.bkp tag=TAG20261221T171322 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-16 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Le canal annonce cette fois `starting compressed full datafile backup set`. Le reste ne change pas, et `LIST BACKUP` garde la trace de la compression dans sa colonne `Compressed` :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST BACKUP OF TABLESPACE refuge_data SUMMARY;
using target database control file instead of recovery catalog

List of Backups
===============
Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag
------- -- -- - ----------- --------------- ------- ------- ---------- ---
1       B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T170801
3       B  F  A DISK        21-DEC-26       1       1       NO         PORTES_OUVERTES
5       B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T170857
9       B  F  A DISK        21-DEC-26       1       1       NO         REFUGE_COMPLET
11      B  F  A DISK        21-DEC-26       1       1       NO         CANAL_MANUEL
13      B  F  A DISK        21-DEC-26       1       1       NO         REFUGE_DONNEES
15      B  F  A DISK        21-DEC-26       1       1       NO         REGLEE
21      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171057
34      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171110
39      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171141
41      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171143
47      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171149
49      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171217
51      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171246
59      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171320
61      B  F  A DISK        21-DEC-26       1       1       YES        TAG20261221T171322
```

Le dernier jeu, tout en bas, est le seul marqué `YES`. Et sur `srv-sauv` :

```console
root@srv-sauv:~# ls -lt /srv/sauvegardes | grep -v ' c-' | head -4
total 11407632
-rw-r----- 1 oracle oinstall     319094 Dec 21 17:13 ORCL_20261221_1t5aicti_1_1.bkp
-rw-r----- 1 oracle oinstall    1703936 Dec 21 17:13 ORCL_20261221_1r5aictg_1_1.bkp
-rw-r----- 1 oracle oinstall   52428800 Dec 21 17:13 ORCL_20261221_data_D-ORCL_I-1603570525_TS-REFUGE_DATA_FNO-5_1p5aicte.bkp
```

Trois sauvegardes du même tablespace, trois tailles : 50 Mo pour la copie, 1,6 Mo pour le jeu, et à peine plus de 300 Ko pour le jeu compressé, cinq fois moins que le jeu ordinaire. Le rapport dépend entièrement des données : du texte répétitif se compresse très bien, des photos déjà compressées pas du tout. Oracle prend d'ailleurs soin de ne promettre aucun chiffre.

La compression a un prix : le processeur de `srv-ora` travaille pour compresser chaque bloc, et il travaillera de nouveau pour décompresser le jour de la restauration. Sur une base chargée, en pleine journée, ce n'est pas anodin.

::: info
RMAN propose plusieurs algorithmes. `SHOW COMPRESSION ALGORITHM` donne celui qui est configuré :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> SHOW COMPRESSION ALGORITHM;
using target database control file instead of recovery catalog
RMAN configuration parameters for database with db_unique_name ORCL are:
CONFIGURE COMPRESSION ALGORITHM 'BASIC' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD TRUE ; # default
```

`BASIC` est l'algorithme par défaut, le seul qui soit compris dans la licence de base d'Oracle Database. Les trois autres, `LOW`, `MEDIUM` et `HIGH`, demandent l'option payante *Advanced Compression* : `LOW` compresse peu mais vite, `HIGH` compresse beaucoup mais lentement, et `MEDIUM` est le compromis qu'Oracle recommande. `BASIC` compresse à peu près comme `MEDIUM`, en consommant un peu plus de processeur.
:::

### Changer le type par défaut

Écrire `AS COMPRESSED BACKUPSET` à chaque commande, c'est vite fastidieux. Comme le format au chapitre 7, le type de sauvegarde se règle une fois pour toutes, pour chaque type de périphérique :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE DEVICE TYPE DISK BACKUP TYPE TO COMPRESSED BACKUPSET;
using target database control file instead of recovery catalog
new RMAN configuration parameters:
CONFIGURE DEVICE TYPE DISK BACKUP TYPE TO COMPRESSED BACKUPSET PARALLELISM 1;
new RMAN configuration parameters are successfully stored
```

Désormais, une sauvegarde sur disque produit un jeu compressé sans qu'on le demande :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP TABLESPACE users;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=219 device type=DISK
channel ORA_DISK_1: starting compressed full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_1v5aictk_1_1.bkp tag=TAG20261221T171324 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-17 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

On aurait pu, de la même façon, choisir `BACKUP TYPE TO COPY` pour que toutes les sauvegardes soient des copies image. Et une commande peut toujours imposer sa forme : `BACKUP AS BACKUPSET` ou `BACKUP AS COPY` passent outre le réglage.

Faut-il garder la compression au Refuge ? `srv-sauv` a de la place, et `srv-ora` est une petite machine dont le processeur sert d'abord aux bénévoles qui saisissent les adoptions. Le Refuge choisit donc de ne pas compresser, et nous revenons au type par défaut :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE DEVICE TYPE DISK CLEAR;
using target database control file instead of recovery catalog
old RMAN configuration parameters:
CONFIGURE DEVICE TYPE DISK BACKUP TYPE TO COMPRESSED BACKUPSET PARALLELISM 1;
RMAN configuration parameters are successfully reset to default value
```

RMAN rappelle l'ancien réglage (`old RMAN configuration parameters`) avant de confirmer le retour à la valeur par défaut. `CLEAR` marche ainsi pour tous les paramètres de `CONFIGURE`.

### Deux exemplaires valent mieux qu'un

Une sauvegarde, c'est un fichier, et un fichier peut se perdre : un disque qui lâche, un administrateur qui fait le ménage un peu trop vite. RMAN sait écrire **plusieurs exemplaires** d'un même jeu de sauvegarde en une seule passe, ce qu'on appelle le *multiplexage* ou *duplexage*. On le demande avec `COPIES`, placé **avant** ce qu'on sauvegarde (écrit après `TABLESPACE refuge_data`, RMAN le refuse par une erreur de syntaxe) :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP COPIES 2 TABLESPACE refuge_data;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=224 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26 with 2 copies and tag TAG20261221T171326
piece handle=/sauvegardes/ORCL_20261221_215aictm_1_1.bkp comment=NONE
piece handle=/sauvegardes/ORCL_20261221_215aictm_1_2.bkp comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-18 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Regardez la fin : `finished piece 1 … with 2 copies`, suivi de deux lignes `piece handle`. Les deux exemplaires ne diffèrent que par le dernier chiffre de leur nom, `_1_1` et `_1_2`. Souvenez-vous de `%U` : c'est `%u_%p_%c`, et `%c` est justement le numéro de l'exemplaire.

Seulement voilà, les deux exemplaires sont au même endroit, sur `srv-sauv`. Si ce serveur tombe, ils tombent ensemble. Un double n'a de sens que s'il est rangé **ailleurs**. Préparons un second emplacement, sur le disque de `srv-ora` :

```console
oracle@srv-ora:~$ mkdir /home/oracle/double
oracle@srv-ora:~$ ls -ld /home/oracle/double
drwxr-xr-x 2 oracle oinstall 4096 Dec 21 17:13 /home/oracle/double
```

Puis donnons à la commande deux formats, un par exemplaire, séparés par une virgule :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP COPIES 2 TABLESPACE refuge_data
2>   FORMAT '/sauvegardes/%d_%T_%U.bkp', '/home/oracle/double/%d_%T_%U.bkp';
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=227 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26 with 2 copies and tag TAG20261221T171328
piece handle=/sauvegardes/ORCL_20261221_235aicto_1_1.bkp comment=NONE
piece handle=/home/oracle/double/ORCL_20261221_235aicto_1_2.bkp comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-19 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Le premier exemplaire part sur `srv-sauv`, le second reste sur `srv-ora`. Si le réseau ou `srv-sauv` fait défaut, l'exemplaire local est là ; si `srv-ora` brûle, celui de `srv-sauv` survit. Vous reconnaissez la règle du 3-2-1 du chapitre 1 : plusieurs copies, à plusieurs endroits.

::: warning
Le duplexage ne vaut que pour les jeux de sauvegarde, et il est limité à quatre exemplaires. Il est refusé avec `AS COPY` : pour avoir deux copies image, il faut lancer deux `BACKUP AS COPY`. Il ne fonctionne pas non plus dans la zone de récupération rapide, où Oracle choisit seul les noms ; c'est une raison de plus d'avoir donné un `FORMAT` à notre canal.
:::

Comme le reste, le nombre d'exemplaires se règle une fois pour toutes, séparément pour les fichiers de données et pour les journaux archivés :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK TO 2;
using target database control file instead of recovery catalog
new RMAN configuration parameters:
CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK TO 2;
new RMAN configuration parameters are successfully stored
```

Avec ce réglage, chaque sauvegarde de fichiers de données sur disque produit deux exemplaires, sans qu'on écrive `COPIES` :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATAFILE 4;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=232 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26 with 2 copies and tag TAG20261221T171330
piece handle=/sauvegardes/ORCL_20261221_255aictq_1_1.bkp comment=NONE
piece handle=/sauvegardes/ORCL_20261221_255aictq_1_2.bkp comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-1a comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Le paramètre jumeau, `CONFIGURE ARCHIVELOG BACKUP COPIES`, fait de même pour les journaux archivés. Mais regardez où sont partis les deux exemplaires : tous les deux dans `/sauvegardes`, puisqu'ils suivent le seul format connu, celui du canal. Ils protègent contre un morceau abîmé, pas contre la perte de `srv-sauv`. Le Refuge préfère placer ses doubles à la main, quand ils en valent la peine, et revient au réglage par défaut :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK CLEAR;
using target database control file instead of recovery catalog
old RMAN configuration parameters:
CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK TO 2;
RMAN configuration parameters are successfully reset to default value
```

### Exercice

Les archives de 2025, dans `refuge_archives`, ne changeront plus, et le trésorier y tient comme à la prunelle de ses yeux. Il vous demande une sauvegarde spéciale :

1. compressée, puisqu'elle sera gardée longtemps ;
2. en deux exemplaires, l'un dans `/sauvegardes`, l'autre dans `/home/oracle/double` ;
3. avec le tag `ARCHIVES_2025`, pour la retrouver facilement.

Vérifiez ensuite avec `LIST BACKUP` que le jeu est bien compressé et en deux exemplaires.

#### Correction

Tout tient dans une seule commande, qui combine ce que nous avons vu :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP AS COMPRESSED BACKUPSET COPIES 2 TABLESPACE refuge_archives
2>   FORMAT '/sauvegardes/%d_%T_%U.bkp', '/home/oracle/double/%d_%T_%U.bkp'
3>   TAG 'archives_2025';
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=237 device type=DISK
channel ORA_DISK_1: starting compressed full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00006 name=/u01/app/oracle/oradata/ORCL/archives01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26 with 2 copies and tag ARCHIVES_2025
piece handle=/sauvegardes/ORCL_20261221_275aicts_1_1.bkp comment=NONE
piece handle=/home/oracle/double/ORCL_20261221_275aicts_1_2.bkp comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-1b comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Le canal annonce un jeu compressé, puis deux morceaux, un dans chaque répertoire. Et `LIST BACKUP` le confirme :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST BACKUP OF TABLESPACE refuge_archives SUMMARY;
using target database control file instead of recovery catalog

List of Backups
===============
Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag
------- -- -- - ----------- --------------- ------- ------- ---------- ---
47      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171149
49      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171217
53      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171314
71      B  F  A DISK        21-DEC-26       1       2       YES        ARCHIVES_2025
```

La dernière ligne porte notre tag, `2` dans la colonne `#Copies` et `YES` dans la colonne `Compressed`.

::: summary
- **`BACKUP AS COPY`** fait une copie image : une réplique exacte du fichier, de la même taille, listée par **`LIST COPY`**.
- Un **jeu de sauvegarde** sur disque saute les blocs qui n'appartiennent à aucun objet : il est bien plus petit que le fichier, comme le montre `DBA_FREE_SPACE`.
- **`BACKUP AS COMPRESSED BACKUPSET`** compresse en plus le contenu des blocs, au prix de temps processeur ; `BASIC` est le seul algorithme sans licence supplémentaire.
- **`CONFIGURE DEVICE TYPE DISK BACKUP TYPE TO …`** choisit la forme par défaut : `BACKUPSET`, `COMPRESSED BACKUPSET` ou `COPY`.
- **`COPIES n`** écrit jusqu'à quatre exemplaires d'un jeu ; avec un format par exemplaire, on les range à des endroits différents.
- **`CONFIGURE DATAFILE BACKUP COPIES`** et **`CONFIGURE ARCHIVELOG BACKUP COPIES`** règlent le nombre d'exemplaires par défaut ; **`CLEAR`** remet un réglage à sa valeur d'origine.
:::
