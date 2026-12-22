## Vérifier ses sauvegardes

Le chapitre précédent se terminait sur une règle : on n'efface jamais une sauvegarde avec `rm`, parce que RMAN ne le saurait pas. Mais vous n'êtes pas seul à toucher au serveur de sauvegarde. Un collègue qui range un répertoire, un disque qui vieillit, un script de nettoyage trop zélé, et une sauvegarde que RMAN croit intacte ne l'est plus. Vous ne le découvririez que le jour où vous en auriez besoin, c'est-à-dire le pire jour possible.

Une sauvegarde qu'on n'a jamais vérifiée n'est pas une sauvegarde : c'est un espoir. Ce chapitre vous apprend à remplacer l'espoir par des certitudes, en posant trois questions :

- **la sauvegarde est-elle encore là ?** C'est le rôle de `CROSSCHECK` ;
- **est-elle lisible, bloc par bloc ?** C'est le rôle de `VALIDATE` ;
- **le jour J, que prendrait RMAN, et cela suffirait-il ?** C'est le rôle de `RESTORE … VALIDATE` et de `RESTORE … PREVIEW`.

Pour chacune, nous irons aussi voir ce qu'en disent les vues du dictionnaire : c'est là que vos scripts de surveillance iront chercher la réponse, sans lancer RMAN.

### Le grand rangement

Pendant que vous lisiez le chapitre 12, Bernard, le bénévole qui s'occupe des serveurs du Refuge, a trouvé que le partage des sauvegardes était en désordre. Ces fichiers `c-…` au milieu des autres, ça faisait brouillon. Il les a rangés à part :

```console
root@srv-sauv:~# mkdir /srv/rangement
root@srv-sauv:~# mv /srv/sauvegardes/c-* /srv/rangement/
root@srv-sauv:~# ls /srv/sauvegardes
ORCL_20261221_1d5aicqj_1_1.bkp	ORCL_20270105_2v5bpuka_1_1.bkp
ORCL_20261221_275aicts_1_1.bkp	ORCL_20270105_305bpukb_1_1.bkp
ORCL_20270105_2t5bpuje_1_1.bkp	ORCL_20270105_325bpukd_1_1.bkp
ORCL_20270105_2u5bpuk9_1_1.bkp
```

Plus aucun fichier `c-…` dans le partage. Bernard est content, et RMAN ne s'est aperçu de rien.

::: question
Et alors ? Le fichier est toujours sur le serveur, juste dans un autre répertoire.
:::

Pour vous, oui. Pour RMAN, une pièce de sauvegarde, c'est un **nom de fichier** noté dans le fichier de contrôle. Le jour de la restauration, RMAN ira à cette adresse et nulle part ailleurs ; peu lui importe que le fichier dorme un répertoire plus loin. Et ce fichier-là, c'est justement la sauvegarde automatique du fichier de contrôle et du SPFILE, celle dont on a besoin quand **tout** est perdu (nous la retrouverons dans la partie 3).

### CROSSCHECK : la sauvegarde est-elle encore là ?

`CROSSCHECK` (« vérification croisée ») prend chaque pièce que le fichier de contrôle connaît et va voir si le fichier est toujours à l'endroit noté, avec un en-tête de pièce RMAN valide. Il ne lit pas le reste du fichier : c'est un contrôle rapide, qu'on peut lancer souvent.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CROSSCHECK BACKUP;
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
crosschecked backup piece: found to be 'AVAILABLE'
backup piece handle=/sauvegardes/ORCL_20261221_1d5aicqj_1_1.bkp RECID=45 STAMP=1252602708
crosschecked backup piece: found to be 'AVAILABLE'
backup piece handle=/sauvegardes/ORCL_20261221_275aicts_1_1.bkp RECID=74 STAMP=1252602813
crosschecked backup piece: found to be 'AVAILABLE'
backup piece handle=/home/oracle/double/ORCL_20261221_275aicts_1_2.bkp RECID=75 STAMP=1252602813
crosschecked backup piece: found to be 'AVAILABLE'
backup piece handle=/sauvegardes/ORCL_20270105_2t5bpuje_1_1.bkp RECID=97 STAMP=1253898889
crosschecked backup piece: found to be 'AVAILABLE'
backup piece handle=/sauvegardes/ORCL_20270105_2u5bpuk9_1_1.bkp RECID=98 STAMP=1253898890
crosschecked backup piece: found to be 'AVAILABLE'
backup piece handle=/sauvegardes/ORCL_20270105_2v5bpuka_1_1.bkp RECID=99 STAMP=1253898891
crosschecked backup piece: found to be 'AVAILABLE'
backup piece handle=/sauvegardes/ORCL_20270105_305bpukb_1_1.bkp RECID=100 STAMP=1253898892
crosschecked backup piece: found to be 'AVAILABLE'
backup piece handle=/sauvegardes/ORCL_20270105_325bpukd_1_1.bkp RECID=102 STAMP=1253898920
crosschecked backup piece: found to be 'EXPIRED'
backup piece handle=/sauvegardes/c-1603570525-20270105-01 RECID=103 STAMP=1253898921
Crosschecked 9 objects
```

Pour chaque pièce, deux lignes : le verdict, puis le nom de la pièce avec sa clé (`RECID`). Huit pièces sont `AVAILABLE` (disponibles). Une seule est `EXPIRED` (expirée) : celle que Bernard a déplacée. Au passage, comptez les objets : 9, alors que `LIST BACKUP SUMMARY` affichait 8 jeux au chapitre précédent. Le jeu 71 a deux exemplaires depuis le chapitre 10, et chaque exemplaire est vérifié séparément.

Le mot est trompeur. **`EXPIRED` ne veut pas dire « périmée »**, ni « trop vieille » : ça, c'est `OBSOLETE`, le vocabulaire du chapitre 12. `EXPIRED` veut dire « introuvable ». Une sauvegarde d'hier peut être expirée, une sauvegarde d'il y a un an parfaitement disponible.

| Statut | Ce que ça veut dire | Qui le décide |
|---|---|---|
| `AVAILABLE` | le fichier est là où RMAN l'a noté | `CROSSCHECK` |
| `EXPIRED` | le fichier n'y est plus | `CROSSCHECK` |
| `OBSOLETE` | le fichier ne sert plus à la politique de conservation | la politique, lue par `REPORT OBSOLETE` |

RMAN ne restaure jamais à partir d'une pièce expirée : pour lui, elle n'existe plus. On peut d'ailleurs lister les sauvegardes dans cet état :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST EXPIRED BACKUP SUMMARY;
using target database control file instead of recovery catalog

List of Backups
===============
Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag
------- -- -- - ----------- --------------- ------- ------- ---------- ---
99      B  F  X DISK        05-JAN-27       1       1       NO         TAG20270105T171520
```

La colonne `S` (*status*) vaut `X` : c'est la lettre d'une sauvegarde expirée, là où une sauvegarde disponible porte `A`.

### Ce que dit le fichier de contrôle

`LIST` lit le fichier de contrôle. Vos scripts de surveillance, eux, passeront plutôt par SQL : la vue **`V$BACKUP_PIECE`** montre une ligne par pièce, avec la même lettre dans sa colonne `STATUS`. Comptons :

```sqlplus
SQL> SELECT status, COUNT(*) FROM v$backup_piece
  2   GROUP BY status ORDER BY status;

S   COUNT(*)
- ----------
A          8
D         93
X          1
```

Trois lettres :

- `A` (*available*) : la pièce est disponible ;
- `X` (*expired*) : `CROSSCHECK` ne l'a pas trouvée ;
- `D` (*deleted*) : la pièce a été supprimée par RMAN.

::: question
Des pièces supprimées ? Mais pourquoi les garder ?
:::

Ce sont les pièces effacées par `DELETE OBSOLETE` au chapitre 12. Les fichiers ont bien disparu du disque, mais leurs lignes restent dans le fichier de contrôle, marquées `D`, jusqu'à ce qu'Oracle ait besoin de la place pour d'autres. C'est utile pour l'historique, mais pensez-y en écrivant vos requêtes : sans filtre sur `STATUS`, vous compteriez des sauvegardes qui n'existent plus. La requête qu'un script de surveillance lancera chaque matin ressemble plutôt à ceci :

```sqlplus
SQL> COLUMN handle FORMAT a50
SQL> SELECT recid, status, handle FROM v$backup_piece
  2   WHERE status <> 'D' ORDER BY recid;

     RECID S HANDLE
---------- - --------------------------------------------------
        45 A /sauvegardes/ORCL_20261221_1d5aicqj_1_1.bkp
        74 A /sauvegardes/ORCL_20261221_275aicts_1_1.bkp
        75 A /home/oracle/double/ORCL_20261221_275aicts_1_2.bkp
        97 A /sauvegardes/ORCL_20270105_2t5bpuje_1_1.bkp
        98 A /sauvegardes/ORCL_20270105_2u5bpuk9_1_1.bkp
        99 A /sauvegardes/ORCL_20270105_2v5bpuka_1_1.bkp
       100 A /sauvegardes/ORCL_20270105_305bpukb_1_1.bkp
       102 A /sauvegardes/ORCL_20270105_325bpukd_1_1.bkp
       103 X /sauvegardes/c-1603570525-20270105-01

9 rows selected.
```

Les huit pièces disponibles, et la ligne qui doit déclencher une alerte : la pièce 103, en `X`.

### Remettre de l'ordre

Bernard, à qui vous avez expliqué la situation, remet le fichier à sa place :

```console
root@srv-sauv:~# mv /srv/rangement/c-* /srv/sauvegardes/
root@srv-sauv:~# ls /srv/sauvegardes | grep c-
c-1603570525-20270105-01
```

Il suffit de relancer la vérification : une pièce expirée que `CROSSCHECK` retrouve redevient disponible.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CROSSCHECK BACKUP;
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
crosschecked backup piece: found to be 'AVAILABLE'
backup piece handle=/sauvegardes/ORCL_20261221_1d5aicqj_1_1.bkp RECID=45 STAMP=1252602708
[... 14 lignes omises ...]
crosschecked backup piece: found to be 'AVAILABLE'
backup piece handle=/sauvegardes/c-1603570525-20270105-01 RECID=103 STAMP=1253898921
Crosschecked 9 objects
```

```sqlplus
SQL> SELECT status, COUNT(*) FROM v$backup_piece
  2   GROUP BY status ORDER BY status;

S   COUNT(*)
- ----------
A          9
D         93
```

Tout est revenu à `A`. Retenez la leçon : **`CROSSCHECK` ne supprime rien.** Il ne fait que noter ce qu'il voit, et il change d'avis quand le fichier revient. C'est volontaire : un partage NFS démonté pendant la vérification, et toutes les pièces passeraient `EXPIRED` d'un coup ; il serait dommage de les effacer pour si peu.

Quand le fichier est vraiment perdu, en revanche, on fait le ménage dans le fichier de contrôle avec `DELETE EXPIRED`. Elle retire les lignes des pièces expirées (et efface le fichier s'il est réapparu entre-temps). Nous l'utiliserons dans l'exercice de fin de chapitre.

::: warning
`CROSSCHECK` vérifie que la pièce est là et que son en-tête est celui d'une pièce RMAN. Il ne lit pas les blocs qu'elle contient. Une pièce présente mais abîmée à l'intérieur reste `AVAILABLE`. Pour la démasquer, il faut un autre outil.
:::

### VALIDATE : lire chaque bloc

L'autre outil, c'est **`VALIDATE`**. Il lit réellement les fichiers, bloc par bloc, et vérifie chacun : que son en-tête et sa somme de contrôle sont cohérents, qu'il n'a pas été coupé en deux par une écriture interrompue. Il n'écrit rien : c'est une lecture d'inspection.

On peut l'appliquer aux fichiers de la base elle-même. Commençons par un seul tablespace :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> VALIDATE TABLESPACE refuge_data;
Starting validate at 13-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
channel ORA_DISK_1: starting validation of datafile
channel ORA_DISK_1: specifying datafile(s) for validation
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: validation complete, elapsed time: 00:00:01
List of Datafiles
=================
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
5    OK     0              6168         6400            1000769
  File Name: /u01/app/oracle/oradata/ORCL/refuge01.dbf
  Block Type Blocks Failing Blocks Processed
  ---------- -------------- ----------------
  Data       0              56
  Index      0              48
  Other      0              128

Finished validate at 13-JAN-27
```

La première partie ressemble à une sauvegarde : RMAN alloue un canal et nomme les fichiers qu'il lit. La seconde est un rapport, `List of Datafiles`, avec une ligne par fichier :

| Colonne | Ce qu'elle compte |
|---|---|
| `Status` | `OK`, ou `FAILED` si un bloc est corrompu |
| `Marked Corrupt` | les blocs qu'Oracle avait déjà marqués corrompus |
| `Empty Blocks` | les blocs jamais utilisés |
| `Blocks Examined` | tous les blocs du fichier |
| `High SCN` | le plus grand SCN trouvé dans le fichier |

Puis le détail des blocs lus, par type : `Data` pour les blocs de tables, `Index` pour les blocs d'index, `Other` pour le reste (en-tête du fichier, cartes d'espace libre…). Pour chaque type, `Blocks Failing` compte les blocs en erreur, et `Blocks Processed` les blocs lus.

Faites l'addition : les blocs vides, plus les blocs de données, d'index et les autres, donnent exactement `Blocks Examined`. Tout le fichier a été lu, et aucun bloc n'est en erreur.

`VALIDATE DATABASE` fait la même chose pour tous les fichiers de données, puis pour le fichier de contrôle et le SPFILE :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> VALIDATE DATABASE;
Starting validate at 13-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
[... 12 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
1    OK     0              0            102400          1000769
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
2    OK     0              0            70400           1000769
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
3    OK     0              25472        25600           1000769
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
4    OK     0              12424        12800           1000769
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
5    OK     0              6168         6400            1000769
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
6    OK     0              2416         2560            1000720
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
7    OK     0              3712         3840            1000769
[... 11 lignes omises ...]
channel ORA_DISK_1: validation complete, elapsed time: 00:00:01
List of Control File and SPFILE
===============================
File Type    Status Blocks Failing Blocks Examined
------------ ------ -------------- ---------------
SPFILE       OK     0              1
Control File OK     0              1
Finished validate at 13-JAN-27
```

Sept fichiers `OK`, le fichier de contrôle et le SPFILE aussi. Si un bloc avait été trouvé corrompu, `VALIDATE` l'aurait noté dans une vue que tout DBA connaît :

```sqlplus
SQL> SELECT * FROM v$database_block_corruption;

no rows selected
```

**`V$DATABASE_BLOCK_CORRUPTION`** liste les blocs corrompus trouvés par la dernière vérification : le numéro de fichier, le numéro du premier bloc, le nombre de blocs et le type de corruption. Vide, c'est la bonne nouvelle du jour. Pleine, c'est la liste de travail de la réparation bloc par bloc que nous verrons dans la partie 3.

::: info
Deux vues voisines notent les corruptions rencontrées **pendant une sauvegarde** : `V$BACKUP_CORRUPTION` pour les jeux de sauvegarde, `V$COPY_CORRUPTION` pour les copies image. Par défaut, une sauvegarde s'arrête au premier bloc corrompu. On peut l'autoriser à en franchir quelques-uns, avec `SET MAXCORRUPT` dans un bloc `RUN` ; ces deux vues gardent alors la trace de ceux qu'elle a croisés.
:::

`VALIDATE` contrôle les blocs **physiquement** : un bloc illisible, une somme de contrôle fausse. Un bloc peut être physiquement intact et pourtant incohérent, par exemple une ligne d'index qui pointe vers une ligne de table qui n'existe pas. Pour aller jusque-là, on ajoute `CHECK LOGICAL`. Et pour vérifier tout ce qu'une vraie sauvegarde lirait, sans rien écrire, on peut aussi l'écrire comme une sauvegarde :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP VALIDATE CHECK LOGICAL DATABASE;
Starting backup at 13-JAN-27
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
input datafile file number=00007 name=/u01/app/oracle/oradata/ORCL/photos01.dbf
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
[... 2 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
1    OK     0              0            102400          1000769
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
2    OK     0              0            70400           1000769
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
3    OK     0              25472        25600           1000769
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
4    OK     0              12424        12800           1000769
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
5    OK     0              6168         6400            1000769
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
6    OK     0              2416         2560            1000720
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
7    OK     0              3712         3840            1000769
[... 10 lignes omises ...]
including current SPFILE in backup set
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
List of Control File and SPFILE
===============================
File Type    Status Blocks Failing Blocks Examined
------------ ------ -------------- ---------------
SPFILE       OK     0              1
Control File OK     0              1
Finished backup at 13-JAN-27
```

`BACKUP VALIDATE` lit tout ce que lirait `BACKUP DATABASE`, mais ne produit aucune pièce : regardez, il n'y a pas de ligne `piece handle=`. C'est la façon habituelle de vérifier une base avant une opération délicate.

### Une sauvegarde abîmée

Vérifier la base, c'est bien. Mais ce qui nous inquiète, c'est la **sauvegarde**. Un disque qui vieillit ne fait pas disparaître les fichiers : il en abîme des morceaux. Simulons cette panne-là sur la pièce du dernier niveau 0. Retrouvons d'abord son nom :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST BACKUP TAG 'dimanche';
using target database control file instead of recovery catalog

List of Backup Sets
===================

BS Key  Type LV Size       Device Type Elapsed Time Completion Time
------- ---- -- ---------- ----------- ------------ ---------------
98      Incr 0  1.32G      DISK        00:00:27     05-JAN-27
        BP Key: 102   Status: AVAILABLE  Compressed: NO  Tag: DIMANCHE
        Piece Name: /sauvegardes/ORCL_20270105_325bpukd_1_1.bkp
  List of Datafiles in backup set 98
  File LV Type Ckp SCN    Ckp Time  Abs Fuz SCN Sparse Name
  ---- -- ---- ---------- --------- ----------- ------ ----
  1    0  Full 1000768    05-JAN-27              NO    /u01/app/oracle/oradata/ORCL/system01.dbf
  2    0  Full 1000768    05-JAN-27              NO    /u01/app/oracle/oradata/ORCL/sysaux01.dbf
  3    0  Full 1000768    05-JAN-27              NO    /u01/app/oracle/oradata/ORCL/undotbs01.dbf
  4    0  Full 1000768    05-JAN-27              NO    /u01/app/oracle/oradata/ORCL/users01.dbf
  5    0  Full 1000768    05-JAN-27              NO    /u01/app/oracle/oradata/ORCL/refuge01.dbf
  7    0  Full 1000768    05-JAN-27              NO    /u01/app/oracle/oradata/ORCL/photos01.dbf
```

Le jeu 98 tient en une seule pièce. Sur `srv-sauv`, écrasons un kilo-octet de zéros au milieu de cette pièce, à 100 Ko du début, sans toucher au reste (`conv=notrunc` empêche `dd` de couper le fichier) :

```console
root@srv-sauv:~# dd if=/dev/zero of=/srv/sauvegardes/ORCL_20270105_325bpukd_1_1.bkp bs=1k seek=100 count=1 conv=notrunc
1+0 records in
1+0 records out
1024 bytes (1.0 kB, 1.0 KiB) copied, 0.0517416 s, 19.8 kB/s
root@srv-sauv:~# ls -l /srv/sauvegardes/ORCL_20270105_325bpukd_1_1.bkp
-rw-r----- 1 oracle oinstall 1422655488 Dec 21 17:15 /srv/sauvegardes/ORCL_20270105_325bpukd_1_1.bkp
```

Même nom, même taille, même propriétaire : `ls` ne voit aucune différence. Et `CROSSCHECK` ?

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CROSSCHECK BACKUPSET 98;
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
crosschecked backup piece: found to be 'AVAILABLE'
backup piece handle=/sauvegardes/ORCL_20270105_325bpukd_1_1.bkp RECID=102 STAMP=1253898920
Crosschecked 1 objects
```

`AVAILABLE`. L'en-tête de la pièce est intact, `CROSSCHECK` est satisfait. C'est exactement le piège annoncé plus haut. `VALIDATE`, lui, accepte aussi un jeu de sauvegarde : il lit alors toutes les pièces du jeu, et contrôle chaque bloc qu'elles contiennent.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> VALIDATE BACKUPSET 98;
Starting validate at 13-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK

RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of validate command at 01/13/2027 17:15:21
ORA-19870: error while restoring backup piece /sauvegardes/ORCL_20270105_325bpukd_1_1.bkp
ORA-19501: read error on file "/sauvegardes/ORCL_20270105_325bpukd_1_1.bkp"
```

Cette fois, RMAN s'arrête. Lisez la pile d'erreurs **de bas en haut**, comme toujours :

- `ORA-19501` : une erreur de lecture sur le fichier de la pièce ;
- `ORA-19870` : l'erreur pendant la restauration de cette pièce (pour vérifier un jeu, RMAN fait une vraie restauration, simplement sans rien écrire) ;
- `RMAN-03002` : la commande `validate` a échoué.

::: question
Et si je n'avais pas vérifié ? Le jour J, RMAN aurait planté ?
:::

Pas forcément, et c'est encore plus sournois. Quand une pièce est illisible pendant une restauration, RMAN **bascule** (*restore failover*) : il cherche un autre exemplaire de la même pièce (d'où l'intérêt des doubles du chapitre 10), puis une sauvegarde **plus ancienne** des mêmes fichiers. La restauration réussit, mais elle part de plus loin, et il faudra appliquer beaucoup plus de journaux archivés pour revenir à l'instant voulu… à condition de les avoir encore. Si la politique de conservation a déjà effacé les sauvegardes plus anciennes, il n'y a plus rien vers quoi basculer.

Une pièce abîmée ne se répare pas. On la supprime, et on refait la sauvegarde :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> DELETE NOPROMPT BACKUPSET 98;
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK

List of Backup Pieces
BP Key  BS Key  Pc# Cp# Status      Device Type Piece Name
------- ------- --- --- ----------- ----------- ----------
102     98      1   1   AVAILABLE   DISK        /sauvegardes/ORCL_20270105_325bpukd_1_1.bkp
deleted backup piece
backup piece handle=/sauvegardes/ORCL_20270105_325bpukd_1_1.bkp RECID=102 STAMP=1253898920
Deleted 1 objects
```

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP INCREMENTAL LEVEL 0 DATABASE TAG 'dimanche';
Starting backup at 13-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
skipping datafile 6; already backed up 2 time(s)
channel ORA_DISK_1: starting incremental level 0 datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
input datafile file number=00007 name=/u01/app/oracle/oradata/ORCL/photos01.dbf
channel ORA_DISK_1: starting piece 1 at 13-JAN-27
channel ORA_DISK_1: finished piece 1 at 13-JAN-27
piece handle=/sauvegardes/ORCL_20270113_345cf1l9_1_1.bkp tag=DIMANCHE comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:27
Finished backup at 13-JAN-27

Starting Control File and SPFILE Autobackup at 13-JAN-27
piece handle=/sauvegardes/c-1603570525-20270113-00 comment=NONE
Finished Control File and SPFILE Autobackup at 13-JAN-27
```

Le fichier 6 est encore sauté par l'optimisation : sa sauvegarde du bilan, dans le jeu 93, est toujours là et intacte.

### Le jour J, à blanc

Reste la question qui compte vraiment : si la base disparaissait maintenant, RMAN saurait-il la remettre debout ? Plutôt que de vérifier les sauvegardes une à une, on peut lui demander de **jouer la restauration à blanc** :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RESTORE DATABASE VALIDATE;
Starting restore at 13-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK

channel ORA_DISK_1: starting validation of datafile backup set
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270105_2t5bpuje_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270105_2t5bpuje_1_1.bkp tag=BILAN_2026
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: validation complete, elapsed time: 00:00:01
channel ORA_DISK_1: starting validation of datafile backup set
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270113_345cf1l9_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270113_345cf1l9_1_1.bkp tag=DIMANCHE
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: validation complete, elapsed time: 00:00:01
Finished restore at 13-JAN-27
```

`RESTORE … VALIDATE` choisit les sauvegardes exactement comme le ferait une vraie restauration, puis les lit entièrement, sans rien écrire. RMAN a pris deux jeux : le bilan pour le fichier 6, le nouveau dimanche pour les autres. Tout se lit. C'est la seule vérification qui réponde vraiment à la question « puis-je restaurer ? » : faites-la régulièrement, et toujours avant de compter sur une sauvegarde.

Et pour savoir **ce que** RMAN prendrait, sans rien lire du tout, il y a `PREVIEW` :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RESTORE DATABASE PREVIEW SUMMARY;
Starting restore at 13-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK

List of Backups
===============
Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag
------- -- -- - ----------- --------------- ------- ------- ---------- ---
93      B  F  A DISK        05-JAN-27       1       1       NO         BILAN_2026
100     B  0  A DISK        13-JAN-27       1       1       NO         DIMANCHE

List of Archived Log Copies for database with db_unique_name ORCL
=====================================================================

Key     Thrd Seq     S Low Time
------- ---- ------- - ---------
15      1    16      A 21-DEC-26
        Name: /u01/app/oracle/archivelog/1_16_1252283503.dbf

recovery will be done up to SCN 1000770
Media recovery start SCN is 1000720
Recovery must be done beyond SCN 1000770 to clear datafile fuzziness
Finished restore at 13-JAN-27
```

`PREVIEW` n'ouvre aucun fichier : il consulte le fichier de contrôle et dresse la liste de courses de la restauration. On y voit les deux jeux de sauvegarde, puis les journaux archivés dont la récupération aura besoin : la séquence 16, toujours sur le disque. Les trois dernières lignes parlent de SCN, et nous les comprendrons pleinement dans la partie 3 :

- `Media recovery start SCN` : le SCN à partir duquel il faudra rejouer les journaux. C'est le plus petit SCN de point de reprise parmi les fichiers restaurés, ici celui du fichier 6, figé depuis son passage en lecture seule au chapitre 9 ;
- `recovery will be done up to SCN` : le SCN que la récupération pourra atteindre avec ce qui est disponible ;
- `Recovery must be done beyond SCN … to clear datafile fuzziness` : le SCN qu'il faudra au moins dépasser. Une sauvegarde faite base ouverte n'est pas nette (souvenez-vous du chapitre 8) ; avant ce SCN, les fichiers restaurés seraient encore incohérents.

::: remember
`CROSSCHECK` regarde si la sauvegarde est là. `VALIDATE` la lit. `RESTORE … VALIDATE` lit ce qu'une restauration prendrait. `RESTORE … PREVIEW` dit ce qu'elle prendrait, sans rien lire.
:::

### Exercice

Une mauvaise manipulation a effacé un journal archivé sur `srv-ora`. Voici ce qui s'est passé :

```console
oracle@srv-ora:~$ ls /u01/app/oracle/archivelog/
1_16_1252283503.dbf
oracle@srv-ora:~$ rm /u01/app/oracle/archivelog/1_16_*.dbf
```

La séquence 16 n'est plus sur le disque. À vous :

1. faites constater à RMAN la disparition du journal, puis listez les journaux expirés ;
2. vérifiez ce que dit la vue `V$ARCHIVED_LOG` des séquences 14 à 16 ;
3. retirez le journal perdu du fichier de contrôle ;
4. la séquence 16 est-elle perdue pour de bon ? Que prendrait RMAN pour restaurer la base maintenant ?

#### Correction

`CROSSCHECK` s'applique aussi aux journaux archivés :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CROSSCHECK ARCHIVELOG ALL;
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
validation failed for archived log
archived log file name=/u01/app/oracle/archivelog/1_16_1252283503.dbf RECID=15 STAMP=1253898889
Crosschecked 1 objects
```

Le message diffère un peu, `validation failed for archived log`, mais le verdict est le même : le journal passe `EXPIRED`.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST EXPIRED ARCHIVELOG ALL;
using target database control file instead of recovery catalog

List of Archived Log Copies for database with db_unique_name ORCL
=====================================================================

Key     Thrd Seq     S Low Time
------- ---- ------- - ---------
15      1    16      X 21-DEC-26
        Name: /u01/app/oracle/archivelog/1_16_1252283503.dbf
```

Dans la vue des journaux archivés :

```sqlplus
SQL> COLUMN name FORMAT a50
SQL> SELECT sequence#, status, deleted, name FROM v$archived_log
  2   WHERE sequence# >= 14 ORDER BY sequence#;

 SEQUENCE# S DEL NAME
---------- - --- --------------------------------------------------
        14 D YES /u01/app/oracle/archivelog/1_14_1252283503.dbf
        15 D YES /u01/app/oracle/archivelog/1_15_1252283503.dbf
        16 X NO  /u01/app/oracle/archivelog/1_16_1252283503.dbf
```

`V$ARCHIVED_LOG` utilise les mêmes lettres que `V$BACKUP_PIECE` : la séquence 16 est en `X`. Les séquences plus anciennes sont en `D`, avec `DELETED` à `YES` : ce sont celles que nous avons effacées au chapitre 8, chaque fois après les avoir sauvegardées.

Le ménage dans le fichier de contrôle :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> DELETE EXPIRED ARCHIVELOG ALL;
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
List of Archived Log Copies for database with db_unique_name ORCL
=====================================================================

Key     Thrd Seq     S Low Time
------- ---- ------- - ---------
15      1    16      X 21-DEC-26
        Name: /u01/app/oracle/archivelog/1_16_1252283503.dbf

Do you really want to delete the above objects (enter YES or NO)? YES
deleted archived log
archived log file name=/u01/app/oracle/archivelog/1_16_1252283503.dbf RECID=15 STAMP=1253898889
Deleted 1 EXPIRED objects
```

Le journal est-il perdu ? Pas du tout : il a été sauvegardé avec le bilan du chapitre 12, dans le jeu 94.

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST BACKUP OF ARCHIVELOG ALL;
using target database control file instead of recovery catalog

List of Backup Sets
===================

BS Key  Size       Device Type Elapsed Time Completion Time
------- ---------- ----------- ------------ ---------------
94      913.15K    DISK        00:00:01     05-JAN-27
        BP Key: 98   Status: AVAILABLE  Compressed: NO  Tag: BILAN_2026
        Piece Name: /sauvegardes/ORCL_20270105_2u5bpuk9_1_1.bkp
        Keep: BACKUP_LOGS        Until: 05-JAN-28

  List of Archived Logs in backup set 94
  Thrd Seq     Low SCN    Low Time  Next SCN   Next Time
  ---- ------- ---------- --------- ---------- ---------
  1    16      1000709    21-DEC-26 1000766    05-JAN-27
```

Et `PREVIEW` le sait :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RESTORE DATABASE PREVIEW SUMMARY;
Starting restore at 13-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK

List of Backups
===============
Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag
------- -- -- - ----------- --------------- ------- ------- ---------- ---
93      B  F  A DISK        05-JAN-27       1       1       NO         BILAN_2026
100     B  0  A DISK        13-JAN-27       1       1       NO         DIMANCHE
94      B  A  A DISK        05-JAN-27       1       1       NO         BILAN_2026

recovery will be done up to SCN 1000770
Media recovery start SCN is 1000720
Recovery must be done beyond SCN 1000770 to clear datafile fuzziness
Finished restore at 13-JAN-27
```

Pour la séquence 16, RMAN prendrait maintenant le jeu 94 : il restaurera le journal depuis la sauvegarde, avant de le rejouer. C'est toute la différence entre un fichier perdu et une information perdue : tant qu'une sauvegarde le contient, rien n'est perdu.

::: summary
- **`CROSSCHECK`** vérifie que chaque sauvegarde est à l'endroit noté, avec un en-tête valide. Introuvable, elle passe **`EXPIRED`** (lettre `X`) ; retrouvée, elle redevient **`AVAILABLE`** (`A`). `EXPIRED` veut dire introuvable, pas périmée.
- **`LIST EXPIRED`** liste les sauvegardes expirées, **`DELETE EXPIRED`** retire leurs lignes du fichier de contrôle.
- **`V$BACKUP_PIECE`** et **`V$ARCHIVED_LOG`** montrent le même statut par une lettre : `A` disponible, `X` expiré, `D` supprimé. Filtrez toujours sur `STATUS`.
- **`VALIDATE`** lit les fichiers bloc par bloc, sans rien écrire : `VALIDATE DATABASE`, `VALIDATE TABLESPACE`, `VALIDATE BACKUPSET`. `CHECK LOGICAL` ajoute le contrôle logique, **`BACKUP VALIDATE`** lit tout ce que lirait une sauvegarde.
- Les blocs corrompus trouvés vont dans **`V$DATABASE_BLOCK_CORRUPTION`** ; ceux qu'une sauvegarde a croisés dans **`V$BACKUP_CORRUPTION`** et **`V$COPY_CORRUPTION`**.
- **`RESTORE … VALIDATE`** joue la restauration à blanc ; **`RESTORE … PREVIEW`** dit quelles sauvegardes et quels journaux elle prendrait.
- Une pièce abîmée ne se répare pas : on la supprime, et on refait la sauvegarde.
:::
