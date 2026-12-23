## Un petit morceau illisible : les blocs corrompus

Jusqu'ici, nos pannes avaient une politesse : elles se voyaient. Un fichier disparaît, Oracle crie, on restaure. Celle d'aujourd'hui est mal élevée. Tous les fichiers sont là, à la bonne taille, avec les bons droits. La base démarre. Les adoptions s'enregistrent. Et pendant ce temps, quelque part au milieu d'un fichier, huit kilo-octets ne veulent plus rien dire.

C'est un livre dont une page a pris l'eau. Il tient sa place sur l'étagère, sa couverture est impeccable, et personne ne le sait avant d'arriver à cette page-là.

### Une page parmi six mille

Rappelez-vous le chapitre 3 : Oracle ne lit jamais un fichier de données ligne par ligne, il le lit **par blocs** de 8 Ko. Le fichier `refuge01.dbf` en contient 6400. Et l'on peut demander à Oracle dans quel bloc habite une ligne :

```sqlplus
SQL> SELECT dbms_rowid.rowid_block_number(rowid) AS bloc, COUNT(*) AS dons,
  2         MIN(don_id), MAX(don_id)
  3    FROM refuge.dons
  4   GROUP BY dbms_rowid.rowid_block_number(rowid)
  5   ORDER BY bloc
  6   FETCH FIRST 11 ROWS ONLY;

      BLOC       DONS MIN(DON_ID) MAX(DON_ID)
---------- ---------- ----------- -----------
       195        179           1         274
       196        179         275         453
       197        179         454         632
       198        179         633         811
       199        179         812         990
       200        179         991        1169
       201        179        1170        1348
       202        179        1349        1527
       203        179        1528        1706
       204        179        1707        1885
       205        179        1886        2064

11 rows selected.
```

`ROWID` est l'adresse exacte d'une ligne : le fichier, le bloc, la place dans le bloc. Le paquet `DBMS_ROWID` sait la décortiquer. Voici les onze premiers blocs de la table : moins de deux cents dons dans chacun, soit une vingtaine de blocs pour les 3309 dons.

::: question
Comment un bloc peut-il s'abîmer tout seul ? Bernard y est pour quelque chose ?
:::

Pour une fois, non. Un secteur de disque qui vieillit, un câble fatigué, un contrôleur qui se trompe, une coupure de courant pendant une écriture : le matériel suffit. C'est rare, mais une base qui vit dix ans a le temps de rencontrer des choses rares.

Nous n'allons pas attendre dix ans. La commande Linux `dd` sait écrire à un endroit précis d'un fichier. Demandons-lui de remplir le bloc 205 avec n'importe quoi :

```console
oracle@srv-ora:~$ dd if=/dev/urandom of=/u01/app/oracle/oradata/ORCL/refuge01.dbf bs=8192 seek=205 count=1 conv=notrunc
1+0 records in
1+0 records out
8192 bytes (8.2 kB, 8.0 KiB) copied, 0.00545836 s, 1.5 MB/s
oracle@srv-ora:~$ ls -l /u01/app/oracle/oradata/ORCL/refuge01.dbf
-rw-r----- 1 oracle oinstall 52436992 Jan 18 14:17 /u01/app/oracle/oradata/ORCL/refuge01.dbf
```

`bs=8192` : on compte par blocs de 8 Ko. `seek=205` : on avance de 205 blocs avant d'écrire. `count=1` : on n'en écrit qu'un seul. Et `conv=notrunc` demande à `dd` de ne pas couper le fichier après l'écriture.

::: warning
Ne faites **jamais** cela ailleurs que dans un laboratoire. `dd` ne pose aucune question, et une faute de frappe dans `of=` suffit à détruire le mauvais fichier.
:::

### Le silence

La base est ouverte. Vérifions les dégâts :

```sqlplus
SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3309      34055.5
```

::: question
Tout va bien ? `dd` n'a pas marché ?
:::

Il a très bien marché. Mais Oracle avait déjà lu ces blocs : ils sont dans le **buffer cache**, en mémoire, et tant qu'ils y restent, il n'a aucune raison de retourner sur le disque. La page est mouillée, mais il en avait une photocopie.

C'est ce qui rend cette panne sournoise. Elle peut dormir des heures ou des mois. Elle se réveille le jour où le bloc est relu, par exemple après un redémarrage :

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

La base s'ouvre sans la moindre remarque : au démarrage, Oracle vérifie l'en-tête de chaque fichier, pas ses 6400 blocs. Puis le trésorier demande le total des dons :

```sqlplus
SQL> SELECT SUM(montant) FROM refuge.dons;
SELECT SUM(montant) FROM refuge.dons
*
ERROR at line 1:
ORA-01578: ORACLE data block corrupted (file # 5, block # 205)
ORA-01110: data file 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf'
```

Voici `ORA-01578`, la grande erreur de ce chapitre. Elle est d'une précision admirable : fichier 5, bloc 205.

::: question
Comment Oracle sait-il que ces octets sont faux ? Il n'a pas l'original pour comparer !
:::

Chaque bloc porte une **somme de contrôle**, calculée au moment de l'écriture. À la lecture, Oracle refait le calcul. Si les deux ne correspondent pas, le bloc a changé depuis, et ce n'est pas Oracle qui l'a changé. C'est le réglage `DB_BLOCK_CHECKSUM`, actif par défaut (`TYPICAL`).

### Mesurer l'étendue des dégâts

Un seul bloc est perdu. Le reste de la table fonctionne donc encore :

```sqlplus
SQL> SELECT COUNT(*) FROM refuge.dons;

  COUNT(*)
----------
      3309

SQL> SELECT * FROM refuge.dons WHERE don_id = 9004;

    DON_ID DONATEUR                     MONTANT JOUR
---------- ------------------------- ---------- ---------
      9004 Club de lecture                   75 18-JAN-27

SQL> SELECT * FROM refuge.dons WHERE don_id = 2000;
SELECT * FROM refuge.dons WHERE don_id = 2000
*
ERROR at line 1:
ORA-01578: ORACLE data block corrupted (file # 5, block # 205)
ORA-01110: data file 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf'
```

Trois requêtes, trois résultats :

- compter les dons fonctionne : Oracle les compte dans l'**index** de la clé primaire, sans ouvrir la table ;
- le don 9004 fonctionne : il habite un autre bloc ;
- le don 2000 échoue : lui, il habite le bloc 205.

::: remember
Un bloc corrompu ne rend pas la base inutilisable, ni même la table. Il rend inutilisables les requêtes qui **passent par lui**.
:::

Oracle a noté l'incident. D'abord dans une vue, qui est un peu le registre des pages abîmées :

```sqlplus
SQL> SELECT * FROM v$database_block_corruption;

     FILE#     BLOCK#     BLOCKS CORRUPTION_CHANGE# CORRUPTIO     CON_ID
---------- ---------- ---------- ------------------ --------- ----------
         5        205          1                  0 CORRUPT            0
```

`FILE#` et `BLOCK#` disent où, `BLOCKS` combien de blocs sont touchés à partir de celui-là, et `CORRUPTION_TYPE` de quelle manière : `CORRUPT` pour un contenu qui n'a pas de sens.

::: warning
Cette vue ne contient que les blocs qu'Oracle ou RMAN ont **essayé de lire**. Une vue vide veut dire « rien trouvé », pas « rien d'abîmé ».
:::

Un numéro de bloc ne parle à personne. Pour savoir **à qui** il appartient, on croise avec `DBA_EXTENTS`, qui sait quel objet occupe quels blocs :

```sqlplus
SQL> COLUMN owner FORMAT a8
SQL> COLUMN segment_name FORMAT a14
SQL> SELECT e.owner, e.segment_name, e.segment_type, c.file#, c.block#
  2    FROM v$database_block_corruption c
  3    JOIN dba_extents e ON e.file_id = c.file#
  4     AND c.block# BETWEEN e.block_id AND e.block_id + e.blocks - 1
  5   ORDER BY c.block#;

OWNER    SEGMENT_NAME   SEGMENT_TYPE            FILE#     BLOCK#
-------- -------------- ------------------ ---------- ----------
REFUGE   DONS           TABLE                       5        205
```

La table des dons du Refuge. Gardez cette requête : c'est la première chose que l'on vous demandera, un jour, au téléphone. Si la réponse avait été un **index**, l'affaire aurait été plus simple encore, car un index se reconstruit à partir de sa table, avec `ALTER INDEX … REBUILD ONLINE`.

L'incident est aussi raconté dans le journal d'alerte :

```console
oracle@srv-ora:~$ tail -10 /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log
Reread (file 5, block 205) found same corrupt data (no logical check)
Corrupt Block Found
         TIME STAMP (GMT) = 01/18/2027 14:17:16
         CONT = 0, TSN = 5, TSNAME = REFUGE_DATA
         RFN = 5, BLK = 205, RDBA = 20971725
         OBJN = 1031, OBJD = 1031, OBJECT = DONS, SUBOBJECT =
         SEGMENT OWNER = REFUGE, SEGMENT TYPE = Table Segment
Errors in file /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/ORCL_ora_1183.trc:
ORA-01578: ORACLE data block corrupted (file # 5, block # 205)
ORA-01110: data file 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf'
```

### RMAN refuse de sauvegarder

Et si nous n'avions rien remarqué ? Si personne ne lisait ce vieux don ? La sauvegarde de cette nuit s'en serait chargée :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE;
Starting backup at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=101 device type=DISK
skipping datafile 6; already backed up 2 time(s)
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
RMAN-03009: failure of backup command on ORA_DISK_1 channel at 01/18/2027 14:17:16
ORA-19566: exceeded limit of 0 corrupt blocks for file /u01/app/oracle/oradata/ORCL/refuge01.dbf
continuing other job steps, job failed will not be re-run
channel ORA_DISK_1: starting full datafile backup set
channel ORA_DISK_1: specifying datafile(s) in backup set
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00008 name=/u01/app/oracle/oradata/ORCL/soins01.dbf
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
channel ORA_DISK_1: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_685crt3c_1_1.bkp tag=TAG20270118T141716 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:11
RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03009: failure of backup command on ORA_DISK_1 channel at 01/18/2027 14:17:16
ORA-19566: exceeded limit of 0 corrupt blocks for file /u01/app/oracle/oradata/ORCL/refuge01.dbf
```

`ORA-19566: exceeded limit of 0 corrupt blocks`. RMAN lit **tous** les blocs utilisés, vérifie leur somme de contrôle, et abandonne le jeu de sauvegarde au premier mauvais. Regardez bien : l'autre jeu, lui, a été fait (`continuing other job steps`). Il vous manque donc le nôtre, celui qui contient `refuge01.dbf`, et avec lui tous les fichiers qui voyageaient dans le même jeu.

::: question
C'est embêtant, non ? À cause d'un bloc, plus de sauvegarde du tout !
:::

C'est au contraire l'un de ses plus grands services. Un `cp` aurait copié la page mouillée sans rien dire, nuit après nuit, jusqu'à ce que la dernière bonne sauvegarde soit supprimée par la politique de rétention. RMAN préfère vous réveiller.

::: info
On peut lui demander de fermer les yeux avec `SET MAXCORRUPT FOR DATAFILE 5 TO 1;` dans un bloc `RUN`. C'est une solution d'attente, pour avoir **quelque chose** avant de réparer. La sauvegarde contient alors le bloc abîmé.
:::

### Réparer un seul bloc

Avec ce que vous savez depuis le chapitre 17, vous pourriez déjà vous en sortir : mettre le fichier hors ligne, le restaurer, le récupérer, le remettre en ligne. Mais pour 8 Ko, vous rendriez indisponibles les animaux, les adoptants et les adoptions. On ne rachète pas le livre pour une page.

RMAN sait remplacer **une page** :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RECOVER DATAFILE 5 BLOCK 205;
Starting recover at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=101 device type=DISK
channel ORA_DISK_1: restoring block(s)
channel ORA_DISK_1: specifying block(s) to restore from backup set
restoring blocks of datafile 00005
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_635crt2q_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_635crt2q_1_1.bkp tag=TAG20270118T141658
channel ORA_DISK_1: restored block(s) from backup piece 1
channel ORA_DISK_1: block restore complete, elapsed time: 00:00:01
starting media recovery
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27
```

La base est restée ouverte, le fichier est resté en ligne. RMAN a :

1. extrait de la sauvegarde la bonne version du bloc 205, et d'aucun autre ;
2. relu les journaux pour lui rejouer ce qui lui était arrivé depuis ;
3. remis le bloc à sa place.

Le trésorier a son total, et le registre s'est vidé :

```sqlplus
SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3309      34055.5

SQL> SELECT * FROM v$database_block_corruption;

no rows selected
```

::: remember
`RECOVER DATAFILE n BLOCK m` répare un bloc **sans arrêter la base ni le fichier**. Il faut une sauvegarde d'avant l'accident, tous les journaux depuis, et le mode `ARCHIVELOG`.
:::

### Chercher avant de trébucher

Attendre que le trésorier tombe sur le bloc n'est pas une méthode. Abîmons-en deux autres, dont un dans une zone encore vide du fichier :

```console
oracle@srv-ora:~$ cd /u01/app/oracle/oradata/ORCL
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ dd if=/dev/urandom of=refuge01.dbf bs=8192 seek=199 count=1 conv=notrunc
1+0 records in
1+0 records out
8192 bytes (8.2 kB, 8.0 KiB) copied, 0.00821157 s, 998 kB/s
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ dd if=/dev/urandom of=refuge01.dbf bs=8192 seek=5000 count=1 conv=notrunc
1+0 records in
1+0 records out
8192 bytes (8.2 kB, 8.0 KiB) copied, 0.00502183 s, 1.6 MB/s
```

Vous connaissez déjà la commande qui lit tout sans rien écrire. Au chapitre 13, elle vérifiait que la base était *sauvegardable*. Elle devient ici un détecteur :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> VALIDATE DATABASE;
Starting validate at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=101 device type=DISK
channel ORA_DISK_1: starting validation of datafile
channel ORA_DISK_1: specifying datafile(s) for validation
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
[... 10 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
1    OK     0              0            102400          1001046
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
2    OK     0              0            70400           1001046
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
3    OK     0              25472        25600           1001046
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
4    OK     0              12424        12800           1001046
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
5    FAILED 0              6167         6400            1001046
[... 5 lignes omises ...]
  Other      2              130
[... 1 ligne omise ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
6    OK     0              2416         2560            1000779
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
7    OK     0              3712         3840            1001046
[... 7 lignes omises ...]
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
8    OK     0              2416         2560            1001046
[... 7 lignes omises ...]
validate found one or more corrupt blocks
See trace file /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/ORCL_ora_1189.trc for details
channel ORA_DISK_1: starting validation of datafile
channel ORA_DISK_1: specifying datafile(s) for validation
including current control file for validation
including current SPFILE in backup set
channel ORA_DISK_1: validation complete, elapsed time: 00:00:01
List of Control File and SPFILE
===============================
File Type    Status Blocks Failing Blocks Examined
------------ ------ -------------- ---------------
SPFILE       OK     0              1
Control File OK     0              7
Finished validate at 18-JAN-27
```

Le statut du fichier 5 est passé à `FAILED`. Dans le détail, la colonne `Blocks Failing` les compte, et RMAN donne le nom d'un fichier de trace où se trouvent les numéros. Mais la vue est plus pratique :

```sqlplus
SQL> SELECT * FROM v$database_block_corruption;

     FILE#     BLOCK#     BLOCKS CORRUPTION_CHANGE# CORRUPTIO     CON_ID
---------- ---------- ---------- ------------------ --------- ----------
         5        199          1                  0 CORRUPT            0
         5       5000          1                  0 CORRUPT            0
```

Le bloc 5000 n'appartient à personne : aucune requête ne l'aurait jamais lu, et `DBA_EXTENTS` n'en saurait rien. `VALIDATE` l'a vu quand même, parce qu'il lit tout.

Faut-il les réparer un par un ? Non. Puisque la vue contient la liste, autant la donner à RMAN :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RECOVER CORRUPTION LIST;
Starting recover at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=101 device type=DISK
channel ORA_DISK_1: restoring block(s)
channel ORA_DISK_1: specifying block(s) to restore from backup set
restoring blocks of datafile 00005
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_635crt2q_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_635crt2q_1_1.bkp tag=TAG20270118T141658
channel ORA_DISK_1: restored block(s) from backup piece 1
channel ORA_DISK_1: block restore complete, elapsed time: 00:00:01
starting media recovery
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27
```

```sqlplus
SQL> SELECT * FROM v$database_block_corruption;

no rows selected
```

`RECOVER CORRUPTION LIST` : « répare tout ce qui est dans `V$DATABASE_BLOCK_CORRUPTION` ». Le duo `VALIDATE DATABASE` puis `RECOVER CORRUPTION LIST` tient en deux lignes. Ajoutez le premier, une fois par semaine, aux scripts du chapitre 14 : il vous évitera bien des surprises.

### Demander conseil

Un dernier outil. Vous l'avez peut-être croisé dans une vieille documentation : le **Data Recovery Advisor**, un conseiller intégré à RMAN. On abîme un bloc des animaux, et l'on relit la table :

```console
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ dd if=/dev/urandom of=/u01/app/oracle/oradata/ORCL/refuge01.dbf bs=8192 seek=147 count=1 conv=notrunc
1+0 records in
1+0 records out
8192 bytes (8.2 kB, 8.0 KiB) copied, 0.00520913 s, 1.6 MB/s
```

```sqlplus
SQL> ALTER SYSTEM FLUSH BUFFER_CACHE;

System altered.

SQL> SELECT nom, statut FROM refuge.animaux;
SELECT nom, statut FROM refuge.animaux
*
ERROR at line 1:
ORA-01578: ORACLE data block corrupted (file # 5, block # 147)
ORA-01110: data file 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf'
```

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST FAILURE DETAIL;
using target database control file instead of recovery catalog
Database Role: PRIMARY

List of Database Failures
=========================

Failure ID Priority Status    Time Detected Summary
---------- -------- --------- ------------- -------
142        HIGH     OPEN      18-JAN-27     Datafile 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf' contains one or more corrupt blocks
  Impact: Some objects in tablespace REFUGE_DATA might be unavailable
  List of child failures for parent failure ID 142
  Failure ID Priority Status    Time Detected Summary
  ---------- -------- --------- ------------- -------
  145        HIGH     OPEN      18-JAN-27     Block 147 in datafile 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf' is media corrupt
    Impact: Object ANIMAUX owned by REFUGE might be unavailable
```

`LIST FAILURE` donne la liste des pannes ouvertes, avec leur priorité. `DETAIL` descend jusqu'au bloc et nomme l'objet touché. On lui demande ensuite ce qu'il ferait à notre place :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST FAILURE;
using target database control file instead of recovery catalog
Database Role: PRIMARY

List of Database Failures
=========================

Failure ID Priority Status    Time Detected Summary
---------- -------- --------- ------------- -------
142        HIGH     OPEN      18-JAN-27     Datafile 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf' contains one or more corrupt blocks

RMAN> ADVISE FAILURE;
Database Role: PRIMARY

List of Database Failures
=========================

Failure ID Priority Status    Time Detected Summary
---------- -------- --------- ------------- -------
142        HIGH     OPEN      18-JAN-27     Datafile 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf' contains one or more corrupt blocks

analyzing automatic repair options; this may take some time
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=101 device type=DISK
analyzing automatic repair options complete

Mandatory Manual Actions
========================
no manual actions available

Optional Manual Actions
=======================
no manual actions available

Automated Repair Options
========================
Option Repair Description
------ ------------------
1      Perform block media recovery of block 147 in file 5
  Strategy: The repair includes complete media recovery with no data loss
  Repair script: /u01/app/oracle/diag/rdbms/orcl/ORCL/hm/reco_4269129938.hm
```

Il distingue les **actions manuelles**, celles qui demandent des mains (aucune ici ; pour un fichier disparu, il aurait suggéré de vérifier que personne ne l'avait déplacé), et les **réparations automatiques**. Il a même écrit un script. On demande toujours à le lire, avec `PREVIEW`, **avant** de l'exécuter :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST FAILURE;
using target database control file instead of recovery catalog
Database Role: PRIMARY

List of Database Failures
=========================

Failure ID Priority Status    Time Detected Summary
---------- -------- --------- ------------- -------
142        HIGH     OPEN      18-JAN-27     Datafile 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf' contains one or more corrupt blocks

RMAN> ADVISE FAILURE;
Database Role: PRIMARY

List of Database Failures
=========================

Failure ID Priority Status    Time Detected Summary
---------- -------- --------- ------------- -------
142        HIGH     OPEN      18-JAN-27     Datafile 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf' contains one or more corrupt blocks

analyzing automatic repair options; this may take some time
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=101 device type=DISK
analyzing automatic repair options complete

Mandatory Manual Actions
========================
no manual actions available

Optional Manual Actions
=======================
no manual actions available

Automated Repair Options
========================
Option Repair Description
------ ------------------
1      Perform block media recovery of block 147 in file 5
  Strategy: The repair includes complete media recovery with no data loss
  Repair script: /u01/app/oracle/diag/rdbms/orcl/ORCL/hm/reco_4269129938.hm

RMAN> REPAIR FAILURE PREVIEW;
Strategy: The repair includes complete media recovery with no data loss
Repair script: /u01/app/oracle/diag/rdbms/orcl/ORCL/hm/reco_4269129938.hm

contents of repair script:
   # block media recovery
   recover datafile 5 block 147;

RMAN> REPAIR FAILURE NOPROMPT;
Strategy: The repair includes complete media recovery with no data loss
Repair script: /u01/app/oracle/diag/rdbms/orcl/ORCL/hm/reco_4269129938.hm

contents of repair script:
   # block media recovery
   recover datafile 5 block 147;
executing repair script

Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2
channel ORA_DISK_1: restoring block(s)
channel ORA_DISK_1: specifying block(s) to restore from backup set
restoring blocks of datafile 00005
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_635crt2q_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_635crt2q_1_1.bkp tag=TAG20270118T141658
channel ORA_DISK_1: restored block(s) from backup piece 1
channel ORA_DISK_1: block restore complete, elapsed time: 00:00:01
starting media recovery
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27

repair failure complete
```

Rien de magique : au milieu de cette sortie, `recover datafile 5 block 147;` est exactement la commande que vous auriez tapée.

::: info
`NOPROMPT` évite la question « Do you really want to execute the above repair? ». L'ordre compte : `LIST`, puis `ADVISE`, puis `REPAIR`, dans la même session.
:::

À chaque `LIST FAILURE`, le conseiller retourne voir sur place si les pannes qu'il connaît existent encore :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST FAILURE;
using target database control file instead of recovery catalog
Database Role: PRIMARY

no failures found that match specification
```

Plus rien. Et il tient son propre carnet, dans une famille de vues dont le nom commence par `V$IR_` (pour *Intelligent Repair*) :

```sqlplus
SQL> SET LINESIZE 120
SQL> COLUMN description FORMAT a60 WORD_WRAPPED
SQL> COLUMN priority FORMAT a8
SQL> COLUMN status FORMAT a7
SQL> SELECT failure_id, parent_id, priority, status, description
  2    FROM v$ir_failure
  3   ORDER BY failure_id;

FAILURE_ID  PARENT_ID PRIORITY STATUS  DESCRIPTION
---------- ---------- -------- ------- ------------------------------------------------------------
       142          0 HIGH     CLOSED  Datafile 5: '/u01/app/oracle/oradata/ORCL/refuge01.dbf'
                                       contains one or more corrupt blocks

       145        142 HIGH     CLOSED  Block 147 in datafile 5:
                                       '/u01/app/oracle/oradata/ORCL/refuge01.dbf' is media corrupt

SQL> SELECT repair_id, advise_id, status FROM v$ir_repair;

 REPAIR_ID  ADVISE_ID STATUS
---------- ---------- -------
       149        148 NOT RUN
       152        151 NOT RUN
```

`V$IR_FAILURE` garde toutes les pannes diagnostiquées, y compris celles qui sont refermées (`CLOSED`), là où `LIST FAILURE` ne montre que les pannes ouvertes. Une ligne dont `PARENT_ID` vaut 0 est la panne elle-même ; les lignes qui portent son numéro en sont le détail. `V$IR_REPAIR` garde les réparations **proposées** : deux ici, puisque nous avons lancé `ADVISE FAILURE` deux fois.

::: warning
Ne vous fiez pas à la colonne `STATUS` de `V$IR_REPAIR`. Sur une vraie base 19c, elle reste à `NOT RUN` même après une réparation réussie. C'est `V$IR_FAILURE`, avec son `CLOSED`, qui dit si le problème est réglé.
:::

::: question
Mais alors, pourquoi avoir appris tout le reste ? Il suffisait de lui demander depuis le début !
:::

Pour deux raisons. La première : ce conseiller propose, il ne réfléchit pas. Il ne sait pas que `cp` du jumeau survivant vaut mieux qu'une restauration, ni que Bernard a simplement déplacé le fichier. La seconde : Oracle l'a déclaré **obsolète** à partir de la version 19c. Les quatre commandes `LIST`, `ADVISE`, `REPAIR` et `CHANGE FAILURE` fonctionnent encore, mais elles sont condamnées. Utilisez-les pour apprendre et pour vérifier votre raisonnement, pas pour vous en passer.

### Exercice

Cette fois, le disque n'a pas écrit n'importe quoi : il a écrit des **zéros**. Lancez ceci et ne regardez pas trop les numéros :

```console
oracle@srv-ora:/u01/app/oracle/oradata/ORCL$ dd if=/dev/zero of=/u01/app/oracle/oradata/ORCL/refuge01.dbf bs=8192 seek=179 count=3 conv=notrunc
3+0 records in
3+0 records out
24576 bytes (25 kB, 24 KiB) copied, 0.00518497 s, 4.7 MB/s
```

1. Sans interroger une seule table du Refuge, trouvez combien de blocs sont abîmés, et où.
2. À quel objet appartiennent-ils ? Qu'est-ce qui ne marche plus ?
3. Réparez en **une** commande, base ouverte.
4. Prouvez que c'est réparé, et protégez-vous.

#### Correction

**Trouver.** Toujours le même détecteur, limité ici au fichier suspect, puis la vue :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> VALIDATE DATAFILE 5;
Starting validate at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=101 device type=DISK
channel ORA_DISK_1: starting validation of datafile
channel ORA_DISK_1: specifying datafile(s) for validation
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: validation complete, elapsed time: 00:00:01
List of Datafiles
=================
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
5    FAILED 0              6168         6400            1001046
  File Name: /u01/app/oracle/oradata/ORCL/refuge01.dbf
  Block Type Blocks Failing Blocks Processed
  ---------- -------------- ----------------
  Data       0              53
  Index      0              48
  Other      3              131

validate found one or more corrupt blocks
See trace file /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/ORCL_ora_1199.trc for details
Finished validate at 18-JAN-27
```

```sqlplus
SQL> SELECT * FROM v$database_block_corruption;

     FILE#     BLOCK#     BLOCKS CORRUPTION_CHANGE# CORRUPTIO     CON_ID
---------- ---------- ---------- ------------------ --------- ----------
         5        179          1                  0 ALL ZERO           0
         5        180          1                  0 ALL ZERO           0
         5        181          1                  0 ALL ZERO           0
```

`ALL ZERO` : le bloc ne contient que des zéros. Un bloc Oracle, même vide, n'est jamais tout à zéro une fois formaté.

**À qui ?** La requête que vous aviez gardée :

```sqlplus
SQL> COLUMN owner FORMAT a8
SQL> COLUMN segment_name FORMAT a14
SQL> SELECT e.owner, e.segment_name, e.segment_type, c.file#, c.block#
  2    FROM v$database_block_corruption c
  3    JOIN dba_extents e ON e.file_id = c.file#
  4     AND c.block# BETWEEN e.block_id AND e.block_id + e.blocks - 1
  5   ORDER BY c.block#;

OWNER    SEGMENT_NAME   SEGMENT_TYPE            FILE#     BLOCK#
-------- -------------- ------------------ ---------- ----------
REFUGE   ADOPTIONS      TABLE                       5        179
REFUGE   ADOPTIONS      TABLE                       5        180
REFUGE   ADOPTIONS      TABLE                       5        181
```

La table des adoptions : toute requête qui la parcourt échouera avec `ORA-01578`. Les animaux, les adoptants et les dons, eux, vont bien.

**Réparer** :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> RECOVER CORRUPTION LIST;
Starting recover at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=101 device type=DISK
channel ORA_DISK_1: restoring block(s)
channel ORA_DISK_1: specifying block(s) to restore from backup set
restoring blocks of datafile 00005
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_635crt2q_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_635crt2q_1_1.bkp tag=TAG20270118T141658
channel ORA_DISK_1: restored block(s) from backup piece 1
channel ORA_DISK_1: block restore complete, elapsed time: 00:00:01
starting media recovery
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27
```

**Prouver**, avec le détecteur, pas avec une requête : une requête ne lit que ce dont elle a besoin. Puis sauvegarder :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> VALIDATE DATAFILE 5;
Starting validate at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=101 device type=DISK
channel ORA_DISK_1: starting validation of datafile
channel ORA_DISK_1: specifying datafile(s) for validation
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_1: validation complete, elapsed time: 00:00:01
List of Datafiles
=================
File Status Marked Corrupt Empty Blocks Blocks Examined High SCN
---- ------ -------------- ------------ --------------- ----------
5    OK     0              6168         6400            1001046
  File Name: /u01/app/oracle/oradata/ORCL/refuge01.dbf
  Block Type Blocks Failing Blocks Processed
  ---------- -------------- ----------------
  Data       0              56
  Index      0              48
  Other      0              128

Finished validate at 18-JAN-27
```

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
Starting backup at 18-JAN-27
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=100 device type=DISK
allocated channel: ORA_DISK_2
[... 66 lignes omises ...]

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-10 comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

Vous savez maintenant réparer une base entière, un fichier, une erreur humaine, un fichier de contrôle, et jusqu'à une page unique. Il est temps de vérifier que tout cela tient ensemble. Au prochain chapitre, plus d'explications : une panne, un chronomètre, et vous.

::: summary
- Un **bloc corrompu** est une page de 8 Ko illisible dans un fichier présent. Oracle le découvre en le **relisant** : `ORA-01578`, avec le fichier et le bloc.
- **`V$DATABASE_BLOCK_CORRUPTION`** liste les blocs abîmés **déjà rencontrés**. Croisée avec **`DBA_EXTENTS`**, elle dit quel objet est touché.
- `BACKUP` lit et vérifie chaque bloc, et refuse de continuer (`ORA-19566`). Un `cp` ne verrait rien.
- **`VALIDATE DATABASE`** cherche les blocs abîmés sans rien écrire. À programmer régulièrement.
- **`RECOVER DATAFILE n BLOCK m`** répare un bloc ; **`RECOVER CORRUPTION LIST`** répare tous ceux de la vue. La base reste ouverte, le fichier en ligne, et il n'y a **aucune** perte.
- Un index abîmé peut simplement être reconstruit.
- `LIST FAILURE`, `ADVISE FAILURE`, `REPAIR FAILURE` : le Data Recovery Advisor, instructif mais **obsolète** depuis la version 19c.
:::
