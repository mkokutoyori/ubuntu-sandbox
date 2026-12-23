## Sauvegarder à la carte

Jusqu'ici, nous avons toujours tout sauvegardé : `BACKUP DATABASE`, et RMAN recopiait chacun des fichiers de données. Sur la base du Refuge, qui tient dans quelques gigaoctets, c'est l'affaire d'une minute. Mais imaginez une base de plusieurs téraoctets : la sauvegarde complète dure des heures, et il n'est pas toujours possible de l'attendre.

Heureusement, une base n'est pas un bloc. Elle est faite de tablespaces, eux-mêmes faits de fichiers, et toutes ces pièces ne vivent pas au même rythme. Certaines changent sans arrêt, d'autres presque jamais. Ce chapitre vous apprend à choisir ce que vous sauvegardez : un fichier, un tablespace, le fichier de contrôle, le fichier de paramètres. Et à laisser RMAN de côté ce qui n'a pas changé.

### Retrouver ses fichiers

Pour sauvegarder un morceau de la base, il faut d'abord savoir comment elle est découpée. Vous connaissez déjà la commande qui le dit, nous l'avons vue au chapitre 5 :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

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

Cinq fichiers de données, numérotés de 1 à 5, et un fichier temporaire. Gardez ce tableau sous les yeux : dans ce chapitre, nous désignerons les fichiers tantôt par leur numéro, tantôt par le nom de leur tablespace.

### Un fichier, un tablespace

Le fichier numéro 5, `refuge01.dbf`, porte toutes les données du Refuge : les animaux, les adoptants, les adoptions, les dons. C'est le plus précieux de tous. Pour le sauvegarder seul, on le désigne par son numéro :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATAFILE 5;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_175aicqd_1_1.bkp tag=TAG20261221T171141 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-0b comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

La sortie ressemble trait pour trait à celle d'un `BACKUP DATABASE`, mais le jeu de sauvegarde ne contient qu'une ligne `input datafile`. Le morceau part dans `/sauvegardes`, selon le format configuré au chapitre 7, et la sauvegarde automatique du fichier de contrôle suit, comme après toute sauvegarde.

Retenir des numéros n'a rien de naturel. Le plus souvent, on raisonne en tablespaces, et c'est d'ailleurs ce que nous avons fait dans le TP du chapitre 7. On peut en nommer plusieurs à la fois, séparés par des virgules :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP TABLESPACE users, refuge_data;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_195aicqf_1_1.bkp tag=TAG20261221T171143 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-0c comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Les deux fichiers, `users01.dbf` et `refuge01.dbf`, sont partis dans **le même** jeu de sauvegarde. RMAN ne fait pas un jeu par tablespace : il regroupe les fichiers comme pour une sauvegarde complète.

Pour retrouver les sauvegardes d'un tablespace, `LIST BACKUP` accepte la clause `OF`, et `SUMMARY` réduit l'affichage à une ligne par jeu :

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
```

Onze jeux contiennent le fichier de `REFUGE_DATA` : toutes les sauvegardes complètes faites depuis le chapitre 5, celle du fichier 5 seul, et celle que nous venons de faire, tout en bas. Les colonnes sont celles de `LIST BACKUP SUMMARY`, que nous avons lues au chapitre 5 ; la colonne `Tag` permet de reconnaître au passage les sauvegardes que nous avions étiquetées.

::: question
Une sauvegarde de tablespace, ça suffit pour restaurer ce tablespace ?
:::

Oui, à condition d'avoir aussi les journaux archivés qui la suivent, exactement comme pour une sauvegarde complète. Le chapitre précédent vaut pour un tablespace comme pour la base entière : les fichiers sauvegardés base ouverte sont « flous », et ce sont les journaux qui les remettront d'aplomb.

### Le fichier de contrôle et le fichier de paramètres

Deux fichiers ne sont pas des fichiers de données, mais ils sont tout aussi indispensables : le **fichier de contrôle**, qui sait où tout se trouve, et le **fichier de paramètres serveur** (*spfile*), qui dit comment démarrer l'instance. Nous les sauvegardons depuis le chapitre 7 grâce à la sauvegarde automatique, mais on peut aussi les sauvegarder à la demande :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP CURRENT CONTROLFILE;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
including current control file in backup set
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_1b5aicqh_1_1.bkp tag=TAG20261221T171145 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-0d comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP SPFILE;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
including current SPFILE in backup set
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_1d5aicqj_1_1.bkp tag=TAG20261221T171147 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-0e comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Le premier jeu contient un fichier de contrôle (`including current control file in backup set`), le second un fichier de paramètres (`including current SPFILE in backup set`). Leurs morceaux partent dans `/sauvegardes` avec les autres, puisque le canal applique son `FORMAT` à tout ce qu'il écrit. Et chaque commande est suivie, comme d'habitude, de la sauvegarde automatique : après ces deux commandes, le fichier de contrôle a été sauvegardé quatre fois.

::: info
Pourquoi faire à la main ce que la sauvegarde automatique fait déjà ? Parce qu'une sauvegarde manuelle porte le format et le tag que vous choisissez, et qu'elle se range avec les autres morceaux, là où vous la chercherez. La sauvegarde automatique reste votre filet de sécurité : c'est elle qui permet de retrouver le fichier de contrôle quand on a tout perdu, nous le verrons dans la troisième partie.
:::

### Les données qui ne changent plus

Au Refuge, l'année 2025 est close. Le trésorier a rendu ses comptes, et la liste des dons de cette année-là ne bougera plus jamais. Il faut pourtant la garder : la loi impose de conserver les justificatifs comptables plusieurs années.

Créons-lui un tablespace à part, `refuge_archives`, et une table pour les dons de 2025 :

```sqlplus
SQL> CREATE TABLESPACE refuge_archives DATAFILE '/u01/app/oracle/oradata/ORCL/archives01.dbf' SIZE 20M;

Tablespace created.

SQL> ALTER USER refuge QUOTA UNLIMITED ON refuge_archives;

User altered.

SQL> CREATE TABLE refuge.dons_2025 (don_id NUMBER PRIMARY KEY, donateur VARCHAR2(25) NOT NULL, montant NUMBER(8,2) NOT NULL, jour DATE NOT NULL) TABLESPACE refuge_archives;

Table created.

SQL> INSERT INTO refuge.dons_2025 VALUES (1, 'Boulangerie Le Fournil', 180, DATE '2025-03-14');

1 row created.

SQL> INSERT INTO refuge.dons_2025 VALUES (2, 'Mairie de Rennes', 1200, DATE '2025-06-02');

1 row created.

SQL> INSERT INTO refuge.dons_2025 VALUES (3, 'Claire Fontaine', 45, DATE '2025-11-23');

1 row created.

SQL> COMMIT;

Commit complete.
```

Puisque ces données ne doivent plus changer, disons-le à Oracle. Un tablespace peut être mis **en lecture seule** (*read only*) :

```sqlplus
SQL> ALTER TABLESPACE refuge_archives READ ONLY;

Tablespace altered.

SQL> SELECT tablespace_name, status FROM dba_tablespaces;

TABLESPACE_NAME                STATUS
------------------------------ ---------
SYSTEM                         ONLINE
SYSAUX                         ONLINE
UNDOTBS1                       ONLINE
TEMP                           ONLINE
USERS                          ONLINE
REFUGE_DATA                    ONLINE
REFUGE_ARCHIVES                READ ONLY

7 rows selected.
```

Le tablespace `REFUGE_ARCHIVES` est maintenant `READ ONLY`. On peut toujours lire ses tables, mais plus les modifier. Essayez donc d'ajouter un don :

```sqlplus
SQL> INSERT INTO refuge.dons_2025 VALUES (4, 'Anonyme', 20, DATE '2025-12-31');
INSERT INTO refuge.dons_2025 VALUES (4, 'Anonyme', 20, DATE '2025-12-31')
*
ERROR at line 1:
ORA-00372: file 6 cannot be modified at this time
ORA-01110: data file 6: '/u01/app/oracle/oradata/ORCL/archives01.dbf'
```

Refusé : `ORA-00372`, le fichier 6 ne peut pas être modifié pour l'instant, et `ORA-01110` précise de quel fichier il s'agit. Les dons de 2025 sont à l'abri des fausses manœuvres.

Et pour la sauvegarde ? Un fichier en lecture seule a une propriété précieuse : il ne change plus du tout. Oracle a même figé son **point de reprise** (*checkpoint*) au moment du passage en lecture seule : son numéro SCN ne bougera plus. Sauvegardons la base :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE;
Starting backup at 21-DEC-26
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
input datafile file number=00006 name=/u01/app/oracle/oradata/ORCL/archives01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_1f5aicql_1_1.bkp tag=TAG20261221T171149 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:27
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-0f comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Le fichier 6, `archives01.dbf`, est dans la liste. Rien d'étonnant : c'est sa première sauvegarde. Mais demain soir, et le soir suivant, la sauvegarde nocturne le recopiera encore, alors qu'il n'aura pas changé d'un octet. Sur une base où les archives des années passées pèsent des centaines de gigaoctets, c'est beaucoup de temps et de place perdus.

### L'optimisation des sauvegardes

Pour que RMAN ne recopie pas ce qui est déjà à l'abri, on active l'**optimisation des sauvegardes** (*backup optimization*). C'est encore un réglage, à poser une fois pour toutes :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE BACKUP OPTIMIZATION ON;
using target database control file instead of recovery catalog
new RMAN configuration parameters:
CONFIGURE BACKUP OPTIMIZATION ON;
new RMAN configuration parameters are successfully stored
```

Avec l'optimisation, avant de sauvegarder un fichier, RMAN se demande si une sauvegarde **identique** existe déjà. Identique, cela veut dire : le même fichier, au même point de reprise. Seuls trois genres de fichiers de données peuvent l'être : ceux d'un tablespace en lecture seule, ceux d'un tablespace mis hors ligne normalement, et ceux d'une base fermée proprement. Un fichier ouvert en écriture change sans cesse : deux de ses sauvegardes ne sont jamais identiques, et RMAN le sauvegarde à chaque fois.

Relançons la sauvegarde :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE;
Starting backup at 21-DEC-26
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
input datafile file number=00006 name=/u01/app/oracle/oradata/ORCL/archives01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_1h5aicrh_1_1.bkp tag=TAG20261221T171217 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:27
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-10 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Surprise : le fichier 6 a encore été sauvegardé ! L'optimisation ne marche pas ?

Si, mais elle est prudente. Elle ne saute un fichier que s'il en existe **assez** de sauvegardes identiques, et « assez » dépend de la **politique de conservation** (*retention policy*), un réglage que nous n'avons pas encore touché :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> SHOW RETENTION POLICY;
using target database control file instead of recovery catalog
RMAN configuration parameters for database with db_unique_name ORCL are:
CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default
```

`REDUNDANCY 1` : RMAN doit conserver au moins une sauvegarde de chaque fichier. Nous verrons au chapitre 12 comment cette règle décide de ce qu'on peut effacer. Pour l'instant, retenez ce qu'elle implique pour l'optimisation : avec une redondance `r`, RMAN ne saute un fichier que s'il en possède **r + 1** sauvegardes identiques, une de plus que ce que la politique exige. Avant notre dernière commande, le fichier 6 n'en avait qu'une ; il en a maintenant deux. Troisième essai :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE;
Starting backup at 21-DEC-26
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
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_1j5aicse_1_1.bkp tag=TAG20261221T171246 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:27
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-11 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Cette fois, une ligne nouvelle apparaît avant le jeu de sauvegarde : `skipping datafile 6; already backed up 2 time(s)`. RMAN a sauté le fichier 6, déjà sauvegardé deux fois, et pris tous les autres.

::: remember
L'optimisation des sauvegardes ne saute que les fichiers **qui n'ont pas changé** : lecture seule, hors ligne normal, base fermée proprement. Avec la politique par défaut (`REDUNDANCY 1`), il lui faut deux sauvegardes identiques avant de sauter un fichier.
:::

### Quand RMAN n'optimise pas

L'optimisation ne s'applique qu'aux commandes qui balaient tout : `BACKUP DATABASE`, `BACKUP ARCHIVELOG ALL`, et quelques autres que nous verrons plus tard. Quand vous **nommez** un fichier ou un tablespace, RMAN considère que vous savez ce que vous faites, et il obéit :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP TABLESPACE refuge_archives;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00006 name=/u01/app/oracle/oradata/ORCL/archives01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_1l5aicta_1_1.bkp tag=TAG20261221T171314 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-12 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Le fichier 6 est sauvegardé, optimisation ou pas. Et si vous voulez forcer la main à une commande optimisée, la clause `FORCE` est là pour ça : `BACKUP DATABASE FORCE` sauvegarde tout, y compris les fichiers que l'optimisation aurait sautés.

::: question
Le tablespace est en lecture seule pour toujours ?
:::

Non. Le jour où il faut corriger un don mal saisi, `ALTER TABLESPACE refuge_archives READ WRITE` lui rend l'écriture. Son point de reprise se remet alors à bouger, ses anciennes sauvegardes ne sont plus identiques au fichier, et la sauvegarde suivante le reprendra. Pensez à le remettre en lecture seule une fois la correction faite.

### Exercice

Le Refuge se lance dans la photo : chaque animal aura bientôt son portrait dans la base. Les photos auront leur propre tablespace, `refuge_photos`, de 30 Mo, dans le fichier `photos01.dbf`.

1. Créez le tablespace.
2. Sauvegardez-le immédiatement, et lui seul.
3. Vérifiez que RMAN en connaît maintenant une sauvegarde.
4. Question subsidiaire : la prochaine sauvegarde complète va-t-elle le sauter ?

#### Correction

Le tablespace se crée dans SQL\*Plus, comme `refuge_archives` tout à l'heure :

```sqlplus
SQL> CREATE TABLESPACE refuge_photos DATAFILE '/u01/app/oracle/oradata/ORCL/photos01.dbf' SIZE 30M;

Tablespace created.
```

Il est vide, mais c'est un fichier de données comme un autre, et il n'a encore aucune sauvegarde. On le sauvegarde en le nommant :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP TABLESPACE refuge_photos;
Starting backup at 21-DEC-26
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00007 name=/u01/app/oracle/oradata/ORCL/photos01.dbf
channel ORA_DISK_1: starting piece 1 at 21-DEC-26
channel ORA_DISK_1: finished piece 1 at 21-DEC-26
piece handle=/sauvegardes/ORCL_20261221_1n5aictc_1_1.bkp tag=TAG20261221T171316 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 21-DEC-26

Starting Control File and SPFILE Autobackup at 21-DEC-26
piece handle=/sauvegardes/c-1603570525-20261221-13 comment=NONE
Finished Control File and SPFILE Autobackup at 21-DEC-26
```

Le nouveau fichier porte le numéro 7. `LIST BACKUP OF TABLESPACE` le confirme :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST BACKUP OF TABLESPACE refuge_photos SUMMARY;
using target database control file instead of recovery catalog

List of Backups
===============
Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag
------- -- -- - ----------- --------------- ------- ------- ---------- ---
55      B  F  A DISK        21-DEC-26       1       1       NO         TAG20261221T171316
```

Et la question subsidiaire ? Non : `refuge_photos` est en lecture-écriture, son point de reprise avance à chaque checkpoint, et aucune de ses sauvegardes ne sera jamais identique au fichier. La prochaine `BACKUP DATABASE` le sauvegardera, comme tous les fichiers qui vivent. Seul `refuge_archives`, figé en lecture seule, continuera d'être sauté.

::: summary
- **`REPORT SCHEMA`** donne les numéros et les tablespaces des fichiers de données.
- **`BACKUP DATAFILE n`** et **`BACKUP TABLESPACE a, b`** sauvegardent une partie de la base ; les fichiers nommés vont dans un même jeu.
- **`BACKUP CURRENT CONTROLFILE`** et **`BACKUP SPFILE`** sauvegardent à la demande le fichier de contrôle et le fichier de paramètres.
- **`ALTER TABLESPACE … READ ONLY`** fige un tablespace : plus d'écriture (`ORA-00372`), et un point de reprise qui ne bouge plus.
- **`CONFIGURE BACKUP OPTIMIZATION ON`** fait sauter à `BACKUP DATABASE` les fichiers qui ont déjà assez de sauvegardes identiques : `r + 1` avec `REDUNDANCY r`.
- L'optimisation ne joue pas quand on nomme un fichier ou un tablespace ; **`FORCE`** la désactive pour une commande.
:::
