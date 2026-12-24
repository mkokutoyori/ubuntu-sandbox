## Remonter le temps

Jusqu'ici, nos ennemis étaient des disques morts et des fichiers effacés. Dans tous les cas, nous voulions la même chose : revenir **au présent**, sans rien perdre. Et si c'était le présent lui-même, le problème ?

### La faute de frappe

Voici le registre des animaux, ce lundi matin :

```sqlplus
SQL> SELECT animal_id, nom, statut FROM refuge.animaux ORDER BY animal_id;

 ANIMAL_ID NOM             STATUT
---------- --------------- ----------
         1 Rex             ADOPTE
         2 Minouche        ADOPTE
         3 Caramel         ADOPTE
         4 Filou           ADOPTE
         5 Coco            ADOPTE
         6 Pirate          ADOPTE
         7 Bella           ADOPTE
         8 Gribouille      SOINS
         9 Noisette        PRESENT
        10 Oscar           ADOPTE
        11 Plume           PRESENT

 ANIMAL_ID NOM             STATUT
---------- --------------- ----------
        12 Tornade         ADOPTE

12 rows selected.
```

Bernard a remarqué une petite erreur : Caramel, le lapin numéro 3, s'écrit avec un K. Karamel. Il a le droit de modifier la table, il connaît un peu de SQL, et il se lance :

```sqlplus
SQL> UPDATE refuge.animaux SET nom = 'Karamel';

12 rows updated.

SQL> COMMIT;

Commit complete.
```

::: question
« 12 rows updated » ? Pour un seul lapin ?
:::

Vous l'avez vu avant lui. Il manque un petit bout à cette commande : `WHERE animal_id = 3`. Sans lui, `UPDATE` s'applique à **toutes** les lignes. Et comme Bernard a tapé `COMMIT` juste derrière, plus de `ROLLBACK` possible.

Bernard referme sa session, content de lui. La vie du refuge continue, et une demi-heure plus tard un don arrive :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9003, 'Boulangerie du port', 30, DATE '2027-01-18');

1 row created.

SQL> COMMIT;

Commit complete.
```

Ce n'est qu'en fin de matinée que quelqu'un ouvre le registre :

```sqlplus
SQL> SELECT nom, COUNT(*) FROM refuge.animaux GROUP BY nom;

NOM               COUNT(*)
--------------- ----------
Karamel                 12
```

Douze animaux, douze Karamel. Même le perroquet.

### Pourquoi `RECOVER` n'y peut rien

Premier réflexe, après quatre chapitres d'entraînement : `RESTORE DATABASE`, `RECOVER DATABASE`. La sauvegarde du matin contient les bons noms, non ?

Elle, oui. Mais souvenez-vous de ce que fait `RECOVER` : il rejoue **tous** les journaux, jusqu'au dernier. Et dans les journaux, il y a l'`UPDATE` de Bernard. RMAN remettrait donc les bons noms, puis referait consciencieusement la bêtise. Pour les journaux, une erreur validée est une modification comme une autre.

Il faut donc rejouer les journaux, mais **s'arrêter juste avant** l'erreur :

```text
   sauvegarde                          erreur         maintenant
       |                                  |                |
  -----o==================================x----------------o--->
       |                                 ^
       '--- RESTORE     RECOVER ... UNTIL ici
```

C'est la récupération **incomplète**, celle du tableau du chapitre 16. On l'appelle aussi *point-in-time recovery* : la récupération à un instant donné.

::: warning
« Incomplète » veut bien dire ce que cela veut dire : tout ce qui a été enregistré **après** l'instant choisi disparaît, le bon comme le mauvais. Le don de la boulangerie est arrivé après l'erreur : nous allons le perdre. Notez toujours, avant de partir, ce qu'il faudra ressaisir.
:::

### Trouver l'instant

Tout repose sur une question : **quand**, exactement ? Demander à Bernard est une idée, mais il vous répondra « ce matin ». Demandons plutôt à la base.

Oracle se souvient du SCN de la dernière modification de chaque ligne. On le lit avec une colonne cachée, `ORA_ROWSCN`, et la fonction `SCN_TO_TIMESTAMP` traduit ce SCN en date :

```sqlplus
SQL> COLUMN quand FORMAT a32
SQL> SELECT MAX(ora_rowscn) AS scn,
  2         SCN_TO_TIMESTAMP(MAX(ora_rowscn)) AS quand
  3    FROM refuge.animaux;

       SCN QUAND
---------- --------------------------------
   1000968 18-JAN-27 08.59.33.000000000 AM
```

Nous y voilà : la table a été modifiée pour la dernière fois un peu avant 9 heures. C'est notre suspect.

::: info
Cette traduction est approximative, à trois secondes près, et Oracle n'en garde la mémoire que quelques jours. De plus, `ORA_ROWSCN` donne la date du dernier changement du **bloc**, pas forcément de la ligne. Autrement dit, elle peut annoncer une date trop tardive, jamais trop précoce. On s'en sert pour cadrer la recherche, puis on prend une marge.
:::

Nous viserons donc quelques minutes plus tôt : **8 h 55**. Avant de le faire, vérifions qu'il ne s'est rien passé d'important entre 8 h 55 et l'erreur. Ici, non.

### Un filet avant de sauter

Une récupération incomplète se rate facilement : on vise trop tôt, ou trop tard. Pour pouvoir recommencer, il faut que **tous** les journaux soient à l'abri, y compris les plus récents :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP ARCHIVELOG ALL;
Starting backup at 18-JAN-27
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=601 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=602 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=39 RECID=38 STAMP=1255001373
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
channel ORA_DISK_1: finished piece 1 at 18-JAN-27
piece handle=/sauvegardes/ORCL_20270118_5d5crj8t_1_1.bkp tag=TAG20270118T112933 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-0b comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

::: remember
Avant toute récupération incomplète : sauvegardez les journaux archivés. Tant que vous avez la sauvegarde de la base **et** tous ses journaux, vous pouvez viser un autre instant.
:::

### Le voyage

La base doit être montée, et cette fois c'est toute la base qui voyage : pas question de renvoyer le fichier 5 à 8 h 55 en laissant les autres à midi. On indique l'instant une seule fois, avec `SET UNTIL TIME`, dans un bloc `RUN` ; `RESTORE` et `RECOVER` le respectent tous les deux :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> STARTUP FORCE MOUNT;
Oracle instance started
database mounted

Total System Global Area     536868920 bytes

Fixed Size                     8898616 bytes
Variable Size                205520896 bytes
Database Buffers             314572800 bytes
Redo Buffers                   7876608 bytes

RMAN> RUN {
2>   SET UNTIL TIME "TO_DATE('18/01/2027 08:55:00', 'DD/MM/YYYY HH24:MI:SS')";
3>   RESTORE DATABASE;
4>   RECOVER DATABASE;
5> }
executing command: SET until clause

Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=605 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=606 device type=DISK

skipping datafile 6; already restored to file /u01/app/oracle/oradata/ORCL/archives01.dbf
channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00002 to /u01/app/oracle/oradata/ORCL/sysaux01.dbf
channel ORA_DISK_1: restoring datafile 00003 to /u01/app/oracle/oradata/ORCL/undotbs01.dbf
channel ORA_DISK_1: restoring datafile 00004 to /u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_1: restoring datafile 00008 to /u01/app/oracle/oradata/ORCL/soins01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_5a5cr8bs_1_1.bkp
channel ORA_DISK_2: starting datafile backup set restore
channel ORA_DISK_2: specifying datafile(s) to restore from backup set
channel ORA_DISK_2: restoring datafile 00001 to /u01/app/oracle/oradata/ORCL/system01.dbf
channel ORA_DISK_2: restoring datafile 00005 to /u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_2: restoring datafile 00007 to /u02/oradata/ORCL/photos01.dbf
channel ORA_DISK_2: reading from backup piece /sauvegardes/ORCL_20270118_595cr8bs_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_5a5cr8bs_1_1.bkp tag=TAG20270118T082324
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:18
channel ORA_DISK_2: piece handle=/sauvegardes/ORCL_20270118_595cr8bs_1_1.bkp tag=TAG20270118T082324
channel ORA_DISK_2: restored backup piece 1
channel ORA_DISK_2: restore complete, elapsed time: 00:00:18
Finished restore at 18-JAN-27

Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2
datafile 6 not processed because file is read-only

starting media recovery

archived log for thread 1 with sequence 39 is already on disk as file /u01/app/oracle/archivelog/1_39_1252283503.dbf
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27
```

Regardez la commande de près :

- `SET UNTIL TIME` ne fonctionne que dans un bloc `RUN`, et vaut pour tout le bloc ;
- la date est écrite avec `TO_DATE` et son format, le tout entre guillemets **doubles**, puisqu'il y a déjà des apostrophes à l'intérieur ;
- `RESTORE` choisit une sauvegarde **antérieure** à l'instant demandé, et `RECOVER` s'arrête à cet instant.

::: question
Pourquoi le dire à `RESTORE` aussi ? Il suffirait d'arrêter `RECOVER` au bon moment.
:::

Parce que `RECOVER` ne sait qu'avancer. Si `RESTORE` prenait une sauvegarde faite à 10 heures, l'erreur serait déjà dedans, et aucun journal ne permettrait de revenir à 8 h 55. Oublier le `SET UNTIL` devant le `RESTORE` est l'erreur classique.

### Une nouvelle vie : `RESETLOGS`

Ouvrons :

```sqlplus
SQL> ALTER DATABASE OPEN;
ALTER DATABASE OPEN
*
ERROR at line 1:
ORA-01589: must use RESETLOGS or NORESETLOGS option for database open
```

Oracle refuse, et il nous demande de choisir. C'est normal. Les fichiers de données sont à 8 h 55, mais les journaux en ligne, eux, contiennent encore la suite de l'ancienne histoire, avec la bêtise de Bernard dedans. Il ne faut surtout pas que ces deux-là se remélangent. `RESETLOGS` tranche : les journaux repartent à zéro, à partir de maintenant.

```sqlplus
SQL> ALTER DATABASE OPEN RESETLOGS;

Database altered.
```

Et le registre ?

```sqlplus
SQL> SELECT animal_id, nom, statut FROM refuge.animaux ORDER BY animal_id;

 ANIMAL_ID NOM             STATUT
---------- --------------- ----------
         1 Rex             ADOPTE
         2 Minouche        ADOPTE
         3 Caramel         ADOPTE
         4 Filou           ADOPTE
         5 Coco            ADOPTE
         6 Pirate          ADOPTE
         7 Bella           ADOPTE
         8 Gribouille      SOINS
         9 Noisette        PRESENT
        10 Oscar           ADOPTE
        11 Plume           PRESENT

 ANIMAL_ID NOM             STATUT
---------- --------------- ----------
        12 Tornade         ADOPTE

12 rows selected.

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3307      33950.5
```

Tout le monde a retrouvé son nom. Quant aux dons, il y en a 3307 : celui de la boulangerie a disparu, comme prévu. On le ressaisit :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9003, 'Boulangerie du port', 30, DATE '2027-01-18');

1 row created.

SQL> COMMIT;

Commit complete.
```

Et on n'oublie pas Karamel, avec son `WHERE` cette fois :

```sqlplus
SQL> UPDATE refuge.animaux SET nom = 'Karamel' WHERE animal_id = 3;

1 row updated.

SQL> COMMIT;

Commit complete.
```

### Les incarnations

En ouvrant avec `RESETLOGS`, nous avons fait bien plus que vider des journaux. Nous avons créé un embranchement dans l'histoire de la base. Oracle appelle cela une nouvelle **incarnation** :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST INCARNATION;
using target database control file instead of recovery catalog

List of Database Incarnations
DB Key  Inc Key DB Name  DB ID            STATUS  Reset SCN  Reset Time
------- ------- -------- ---------------- --- ---------- ----------
1       1       ORCL     1603570525       PARENT  1          18-DEC-26
2       2       ORCL     1603570525       CURRENT 1000969    18-JAN-27
```

```text
  incarnation 1                 8 h 55   erreur        11 h 30
  ----------------------------------o------x--------------o   (abandonnée)
                                    \
  incarnation 2                      '------------------------->  aujourd'hui
```

L'ancienne branche est marquée `PARENT`, la nouvelle `CURRENT`. La colonne `Reset SCN` donne le point exact où elles se séparent. Depuis SQL\*Plus, la même information se lit dans `V$DATABASE_INCARNATION` :

```sqlplus
SQL> SELECT incarnation#, resetlogs_change#, resetlogs_time, status, prior_incarnation#
  2    FROM v$database_incarnation;

INCARNATION# RESETLOGS_CHANGE# RESETLOGS STATUS  PRIOR_INCARNATION#
------------ ----------------- --------- ------- ------------------
           1                 1 18-DEC-26 PARENT                   0
           2           1000969 18-JAN-27 CURRENT                  1
```

Et les journaux ? Leur numérotation repart de 1 :

```sqlplus
SQL> SELECT group#, sequence#, status FROM v$log ORDER BY group#;

    GROUP#  SEQUENCE# STATUS
---------- ---------- ----------------
         1          1 CURRENT
         2          0 UNUSED
         3          0 UNUSED
```

::: question
Il va donc y avoir deux journaux numéro 1, l'ancien et le nouveau ?
:::

Oui, et Oracle ne les confond pas : le nom de chaque journal archivé contient aussi un identifiant de l'incarnation, le `%r` que nous avions croisé dans `LOG_ARCHIVE_FORMAT` au chapitre 4. Vous savez maintenant à quoi il sert.

Dernière chose, et pas la moindre : une sauvegarde toute neuve. Les anciennes restent utilisables : RMAN sait suivre l'histoire de la base, et il s'arrête de lui-même à l'embranchement. Mais repartir d'une base saine, dans la nouvelle incarnation, simplifiera la prochaine panne :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
Starting backup at 18-JAN-27
current log archived
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=618 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=619 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=39 RECID=38 STAMP=1255001373
input archived log thread=1 sequence=40 RECID=39 STAMP=1255001394
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
channel ORA_DISK_2: starting archived log backup set
channel ORA_DISK_2: specifying archived log(s) in backup set
[... 44 lignes omises ...]
piece handle=/sauvegardes/ORCL_20270118_5k5crja4_1_1.bkp tag=TAG20270118T113012 comment=NONE
channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-0d comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

### Les autres façons de dire « jusque-là »

L'heure n'est pas la seule manière de désigner un instant :

| Clause | S'arrête… | Quand l'utiliser |
|---|---|---|
| `UNTIL TIME "TO_DATE(…)"` | à une date | la plupart du temps |
| `UNTIL SCN 1000968` | juste **avant** ce SCN | quand on connaît le SCN exact |
| `UNTIL SEQUENCE 41` | juste **avant** ce journal | quand un journal est perdu ou illisible |
| `UNTIL RESTORE POINT nom` | à un repère posé d'avance | avant une opération risquée |

Notez le « juste avant » : le SCN et le journal que vous citez ne sont **pas** rejoués. Si `ORA_ROWSCN` vous a donné le SCN de l'erreur, c'est donc bien lui qu'il faut écrire.

La dernière ligne mérite qu'on s'y arrête. Un **point de restauration** est un simple marque-page : un nom que l'on donne à l'instant présent. On le pose **avant** de faire quelque chose de risqué, et le jour où il faut revenir, plus besoin de chercher l'heure. Vous allez en poser un tout de suite.

### Exercice

Une bénévole doit faire du ménage dans les tables cet après-midi. Échaudé par l'histoire du matin, vous prenez les devants.

1. Posez un point de restauration nommé `avant_menage`, puis retrouvez-le dans `V$RESTORE_POINT`.
2. Le ménage commence, et il tourne mal :

```sqlplus
SQL> DELETE FROM refuge.adoptions;

6 rows deleted.

SQL> DROP TABLE refuge.dons PURGE;

Table dropped.

SQL> SELECT COUNT(*) FROM refuge.dons;
SELECT COUNT(*) FROM refuge.dons
                            *
ERROR at line 1:
ORA-00942: table or view does not exist
```

3. Ramenez la base au point de restauration.
4. Combien d'incarnations compte maintenant la base ?
5. Et si vous essayiez de retourner encore plus loin, à 8 h 30 ce matin ?

#### Correction

Le repère, posé avant le ménage :

```sqlplus
SQL> CREATE RESTORE POINT avant_menage;

Restore point created.

SQL> COLUMN name FORMAT a15
SQL> COLUMN time FORMAT a32
SQL> SELECT name, scn, time FROM v$restore_point;

NAME                   SCN TIME
--------------- ---------- --------------------------------
AVANT_MENAGE       1000989 18-JAN-27 01.00.14.000000000 PM
```

Puis, après la catastrophe, le même voyage que ce matin. Seule la façon de désigner l'instant change :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> STARTUP FORCE MOUNT;
Oracle instance started
database mounted

Total System Global Area     536868920 bytes

Fixed Size                     8898616 bytes
Variable Size                205520896 bytes
Database Buffers             314572800 bytes
Redo Buffers                   7876608 bytes

RMAN> RUN {
2>   SET UNTIL RESTORE POINT avant_menage;
3>   RESTORE DATABASE;
4>   RECOVER DATABASE;
5> }
executing command: SET until clause

Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=624 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=625 device type=DISK

skipping datafile 6; already restored to file /u01/app/oracle/oradata/ORCL/archives01.dbf
channel ORA_DISK_1: starting datafile backup set restore
channel ORA_DISK_1: specifying datafile(s) to restore from backup set
channel ORA_DISK_1: restoring datafile 00002 to /u01/app/oracle/oradata/ORCL/sysaux01.dbf
channel ORA_DISK_1: restoring datafile 00003 to /u01/app/oracle/oradata/ORCL/undotbs01.dbf
channel ORA_DISK_1: restoring datafile 00004 to /u01/app/oracle/oradata/ORCL/users01.dbf
channel ORA_DISK_1: restoring datafile 00008 to /u01/app/oracle/oradata/ORCL/soins01.dbf
channel ORA_DISK_1: reading from backup piece /sauvegardes/ORCL_20270118_5j5crj9k_1_1.bkp
channel ORA_DISK_2: starting datafile backup set restore
channel ORA_DISK_2: specifying datafile(s) to restore from backup set
channel ORA_DISK_2: restoring datafile 00001 to /u01/app/oracle/oradata/ORCL/system01.dbf
channel ORA_DISK_2: restoring datafile 00005 to /u01/app/oracle/oradata/ORCL/refuge01.dbf
channel ORA_DISK_2: restoring datafile 00007 to /u02/oradata/ORCL/photos01.dbf
channel ORA_DISK_2: reading from backup piece /sauvegardes/ORCL_20270118_5i5crj9k_1_1.bkp
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_5j5crj9k_1_1.bkp tag=TAG20270118T112956
channel ORA_DISK_1: restored backup piece 1
channel ORA_DISK_1: restore complete, elapsed time: 00:00:18
[... 2 lignes omises ...]
channel ORA_DISK_2: restore complete, elapsed time: 00:00:18
Finished restore at 18-JAN-27

Starting recover at 18-JAN-27
using channel ORA_DISK_1
using channel ORA_DISK_2
datafile 6 not processed because file is read-only

starting media recovery

archived log for thread 1 with sequence 2 is already on disk as file /u01/app/oracle/archivelog/1_2_1255001394.dbf
media recovery complete, elapsed time: 00:00:01
Finished recover at 18-JAN-27

RMAN> ALTER DATABASE OPEN RESETLOGS;
Statement processed
```

Pas d'heure à chercher, pas de fonction de date à recopier sans se tromper de guillemet. Les dons et les adoptions sont revenus, et Karamel a gardé son K :

```sqlplus
SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3308      33980.5

SQL> SELECT COUNT(*) FROM refuge.adoptions;

  COUNT(*)
----------
         6

SQL> SELECT nom FROM refuge.animaux WHERE animal_id = 3;

NOM
---------------
Karamel
```

Combien d'incarnations ? **Trois**, une par `RESETLOGS`, plus celle d'origine :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> LIST INCARNATION;
using target database control file instead of recovery catalog

List of Database Incarnations
DB Key  Inc Key DB Name  DB ID            STATUS  Reset SCN  Reset Time
------- ------- -------- ---------------- --- ---------- ----------
1       1       ORCL     1603570525       PARENT  1          18-DEC-26
2       2       ORCL     1603570525       PARENT  1000969    18-JAN-27
3       3       ORCL     1603570525       CURRENT 1000990    18-JAN-27
```

Reste la dernière question. Essayons 8 h 30 :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> STARTUP FORCE MOUNT;
Oracle instance started
database mounted

Total System Global Area     536868920 bytes

Fixed Size                     8898616 bytes
Variable Size                205520896 bytes
Database Buffers             314572800 bytes
Redo Buffers                   7876608 bytes

RMAN> RUN {
2>   SET UNTIL TIME "TO_DATE('18/01/2027 08:30:00', 'DD/MM/YYYY HH24:MI:SS')";
3>   RESTORE DATABASE;
4> }
executing command: SET until clause

Starting restore at 18-JAN-27
using target database control file instead of recovery catalog
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=631 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=632 device type=DISK

RMAN-00571: ===========================================================
RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============
RMAN-00571: ===========================================================
RMAN-03002: failure of restore command at 01/18/2027 13:25:34
RMAN-20207: UNTIL TIME or RECOVERY WINDOW is before RESETLOGS time
```

`UNTIL TIME … is before RESETLOGS time` : l'instant demandé est **avant** la naissance de l'incarnation actuelle. À 8 h 30, la base vivait encore dans l'incarnation 1, et RMAN ne quitte pas sa branche sans qu'on le lui demande.

::: question
Et si je le lui demande ?
:::

C'est possible, base montée, avec `RESET DATABASE` :

```text
RMAN> RESET DATABASE TO INCARNATION 1;
RMAN> RUN {
2>   SET UNTIL TIME "TO_DATE('18/01/2027 08:30:00', 'DD/MM/YYYY HH24:MI:SS')";
3>   RESTORE DATABASE;
4>   RECOVER DATABASE;
5> }
RMAN> ALTER DATABASE OPEN RESETLOGS;
```

La base repartirait de l'incarnation 1 et en créerait une quatrième. Les incarnations 2 et 3, elles, deviendraient `ORPHAN`, « orphelines » : des branches que plus personne ne suit. C'est la corde de rappel de celui qui a visé trop tard dès la première fois. Et c'est pour cela que nous avions mis **tous** les journaux à l'abri avant de sauter.

Nous n'en avons pas besoin aujourd'hui. RMAN a refusé avant de toucher au moindre fichier : on rouvre tout simplement, et on termine par la sauvegarde qui suit tout `RESETLOGS` :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> ALTER DATABASE OPEN;
using target database control file instead of recovery catalog
Statement processed

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
Starting backup at 18-JAN-27
current log archived
allocated channel: ORA_DISK_1
channel ORA_DISK_1: SID=635 device type=DISK
allocated channel: ORA_DISK_2
channel ORA_DISK_2: SID=636 device type=DISK
channel ORA_DISK_1: starting archived log backup set
channel ORA_DISK_1: specifying archived log(s) in backup set
input archived log thread=1 sequence=39 RECID=38 STAMP=1255001373
input archived log thread=1 sequence=40 RECID=39 STAMP=1255001394
input archived log thread=1 sequence=1 RECID=40 STAMP=1255001395
channel ORA_DISK_1: starting piece 1 at 18-JAN-27
channel ORA_DISK_2: starting archived log backup set
channel ORA_DISK_2: specifying archived log(s) in backup set
[... 48 lignes omises ...]
Finished backup at 18-JAN-27

Starting Control File and SPFILE Autobackup at 18-JAN-27
piece handle=/sauvegardes/c-1603570525-20270118-0f comment=NONE
Finished Control File and SPFILE Autobackup at 18-JAN-27
```

Vous savez maintenant revenir au présent, et revenir au passé. Dans les deux cas, une chose n'a jamais manqué : le fichier de contrôle, celui qui dit à RMAN où sont les sauvegardes. Et s'il disparaissait, lui aussi ?

::: summary
- Une erreur **validée** est dans les journaux : une récupération complète la rejoue. Il faut s'arrêter **avant** : c'est la récupération **incomplète**.
- Tout ce qui a été enregistré après l'instant choisi est perdu. On note avant de partir ce qu'il faudra ressaisir.
- **`ORA_ROWSCN`** et **`SCN_TO_TIMESTAMP`** aident à dater l'erreur. On garde une marge.
- Avant de sauter : **`BACKUP ARCHIVELOG ALL`**, pour pouvoir recommencer.
- Base montée, puis **`RUN { SET UNTIL TIME "TO_DATE(…)"; RESTORE DATABASE; RECOVER DATABASE; }`**. Le `SET UNTIL` doit précéder le `RESTORE`.
- On ouvre avec **`ALTER DATABASE OPEN RESETLOGS`** : la base entre dans une nouvelle **incarnation**, et ses journaux repartent de 1. Ensuite, on sauvegarde.
- **`LIST INCARNATION`** et **`V$DATABASE_INCARNATION`** montrent l'arbre ; `RESET DATABASE TO INCARNATION n` permet de changer de branche.
- **`CREATE RESTORE POINT nom`** avant une opération risquée, et `SET UNTIL RESTORE POINT nom` s'il faut revenir. **`V$RESTORE_POINT`** en donne la liste.
:::
