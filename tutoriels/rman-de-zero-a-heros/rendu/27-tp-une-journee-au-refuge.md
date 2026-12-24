## TP : une journée ordinaire au Refuge

Ordinaire… pour vous, désormais. Voici le dernier TP du cours. Il réunit tout : les sauvegardes, les vues, le Flashback, la base de secours. Trois missions dans la même journée, et je ne vous dirai pas quel outil employer.

Les règles sont celles du chapitre 22 : on lit l'énoncé, on pose le livre, on cherche, et on ne regarde la solution qu'ensuite. Ressortez votre tableau des cinq questions. Et **enregistrez** votre laboratoire avant de commencer.

### Première mission : le bilan de santé

*Difficulté : moyenne. Temps accordé : 20 minutes.*

La mairie veut renouveler la subvention du Refuge, à une condition : que quelqu'un certifie que les données sont bien protégées. Ce quelqu'un, c'est vous.

Pendant que vous cherchiez un stylo, Bernard a voulu « faire un peu de place » dans les réglages. Tapez ceci sans essayer de comprendre :

```console
oracle@srv-ora:~$ crontab -l | grep -v journaux | crontab -
oracle@srv-ora:~$ rman target / <<'FIN' > /dev/null
CONFIGURE CONTROLFILE AUTOBACKUP OFF;
FIN
oracle@srv-ora:~$ echo 'Et voila, bien range !'
Et voila, bien range !
```

Votre mission : remplir ce certificat, une preuve par ligne, puis corriger ce qui doit l'être.

| | Question | Oui / non | Preuve |
|---|---|---|---|
| 1 | La base est-elle dans le bon rôle, archivée, avec le Flashback ? | | |
| 2 | Les sauvegardes récentes ont-elles réussi ? | | |
| 3 | Aucun fichier perdu, aucun bloc corrompu ? | | |
| 4 | Les sauvegardes sont-elles **restaurables** ? | | |
| 5 | Les réglages de RMAN sont-ils corrects ? | | |
| 6 | Les sauvegardes automatiques sont-elles programmées ? | | |
| 7 | La base de secours est-elle à jour ? | | |

::: info
**Indice.** Trois réponses sur sept sont « non ». Deux sont l'œuvre de Bernard.
:::

#### Une solution

**1.** Tout tient dans une vue :

```sqlplus
SQL> SELECT database_role, open_mode, log_mode, flashback_on
  2    FROM v$database;

DATABASE_ROLE    OPEN_MODE            LOG_MODE     FLASHBACK_ON
---------------- -------------------- ------------ ------------------
PRIMARY          READ WRITE           ARCHIVELOG   YES
```

**2.** Les travaux des quatre dernières heures :

```sqlplus
SQL> SELECT TO_CHAR(end_time, 'DD/MM HH24:MI') AS fin, input_type, status
  2    FROM v$rman_backup_job_details
  3   WHERE end_time > SYSDATE - 4/24
  4   ORDER BY end_time;

FIN         INPUT_TYPE    STATUS
----------- ------------- -----------------------
19/01 11:00 ARCHIVELOG    COMPLETED
19/01 12:00 ARCHIVELOG    COMPLETED
19/01 12:54 DB FULL       COMPLETED
19/01 13:00 ARCHIVELOG    COMPLETED
19/01 14:00 ARCHIVELOG    COMPLETED
19/01 14:25 ARCHIVELOG    COMPLETED
19/01 14:38 ARCHIVELOG    COMPLETED
19/01 14:48 DB FULL       COMPLETED

8 rows selected.
```

Que des `COMPLETED`.

**3.** Deux vues, qu'on aime voir vides :

```sqlplus
SQL> SELECT file#, error FROM v$recover_file;

no rows selected

SQL> SELECT file#, block# FROM v$database_block_corruption;

no rows selected
```

**4.** Une sauvegarde réussie n'est pas forcément une sauvegarde lisible (chapitre 13). On les fait relire en entier, sans rien restaurer :

```rman
oracle@srv-ora:~$ rman target /
[... 5 lignes omises ...]
RMAN> RESTORE DATABASE VALIDATE;
[... 11 lignes omises ...]
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270118_7f5csed9_1_1.bkp tag=NOTAIRE
[... 3 lignes omises ...]
channel ORA_DISK_2: piece handle=/sauvegardes/ORCL_20270119_9d5cuj9s_1_1.bkp tag=TAG20270119T144828
[... 3 lignes omises ...]
channel ORA_DISK_1: piece handle=/sauvegardes/ORCL_20270119_9c5cuj9s_1_1.bkp tag=TAG20270119T144828
[... 2 lignes omises ...]
Finished restore at 19-JAN-27
[... 1 ligne omise ...]
```

**5.** Les réglages :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> SHOW ALL;
using target database control file instead of recovery catalog
RMAN configuration parameters for database with db_unique_name ORCL are:
CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;
CONFIGURE BACKUP OPTIMIZATION ON;
CONFIGURE DEFAULT DEVICE TYPE TO DISK; # default
CONFIGURE CONTROLFILE AUTOBACKUP OFF;
CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/sauvegardes/%F';
CONFIGURE DEVICE TYPE DISK PARALLELISM 2 BACKUP TYPE TO BACKUPSET;
CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK TO 1; # default
CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE DISK TO 1; # default
CONFIGURE CHANNEL DEVICE TYPE DISK FORMAT   '/sauvegardes/%d_%T_%U.bkp';
CONFIGURE MAXSETSIZE TO UNLIMITED; # default
CONFIGURE ENCRYPTION FOR DATABASE OFF; # default
CONFIGURE ENCRYPTION ALGORITHM 'AES128'; # default
CONFIGURE COMPRESSION ALGORITHM 'BASIC' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD TRUE ; # default
CONFIGURE RMAN OUTPUT TO KEEP FOR 7 DAYS; # default
CONFIGURE ARCHIVELOG DELETION POLICY TO APPLIED ON ALL STANDBY BACKED UP 1 TIMES TO DISK;
CONFIGURE SNAPSHOT CONTROLFILE NAME TO '/u01/app/oracle/product/19c/dbhome_1/dbs/snapcf_ORCL.f'; # default
```

Lisez ligne à ligne. `CONFIGURE CONTROLFILE AUTOBACKUP OFF` ! Sans cette sauvegarde automatique, un incendie nous laisserait des pièces, et aucun moyen simple de les relire. Première trouvaille.

**6.** Le planificateur :

```console
oracle@srv-ora:~$ crontab -l
30 2 * * 1-6 /home/oracle/rman/sauvegarde.sh nuit
30 2 * * 0 /home/oracle/rman/sauvegarde.sh dimanche
15 3 * * * /home/oracle/rman/synchro.sh
```

Trois lignes, alors qu'il y en avait quatre. La sauvegarde des journaux, toutes les heures, a disparu. Rien n'aurait signalé son absence : **un travail qui n'est pas lancé n'échoue jamais.** Deuxième trouvaille, et la plus dangereuse. Le RPO était d'une heure, il venait de passer à une journée.

**7.** La base de secours :

```sqlplus
SQL> SELECT status, database_mode, archived_seq# AS envoye,
  2         applied_seq# AS applique, gap_status
  3    FROM v$archive_dest_status WHERE dest_id = 2;

STATUS    DATABASE_MODE       ENVOYE   APPLIQUE GAP_STATUS
--------- --------------- ---------- ---------- ------------------------
ERROR     UNKNOWN                  0          0 RESOLVABLE GAP
```

Pour celle-ci, Bernard n'y est pour rien. À la fin du chapitre précédent, la primaire a frappé à la porte de `srv-secours` pendant qu'elle redémarrait. Elle a noté l'erreur, et elle n'est pas encore revenue. Elle ignore donc tout de l'état d'en face : `UNKNOWN`.

Trois corrections, donc. Le réglage :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE CONTROLFILE AUTOBACKUP ON;
using target database control file instead of recovery catalog
old RMAN configuration parameters:
CONFIGURE CONTROLFILE AUTOBACKUP OFF;
new RMAN configuration parameters:
CONFIGURE CONTROLFILE AUTOBACKUP ON;
new RMAN configuration parameters are successfully stored
```

Le planificateur :

```console
oracle@srv-ora:~$ (crontab -l; echo '0 8-19 * * * /home/oracle/rman/sauvegarde.sh journaux') | crontab -
oracle@srv-ora:~$ crontab -l
30 2 * * 1-6 /home/oracle/rman/sauvegarde.sh nuit
30 2 * * 0 /home/oracle/rman/sauvegarde.sh dimanche
15 3 * * * /home/oracle/rman/synchro.sh
0 8-19 * * * /home/oracle/rman/sauvegarde.sh journaux
```

Et la destination, que l'on réveille :

```sqlplus
SQL> ALTER SYSTEM SET log_archive_dest_state_2 = ENABLE;

System altered.

SQL> SELECT status, database_mode, archived_seq# AS envoye,
  2         applied_seq# AS applique, gap_status
  3    FROM v$archive_dest_status WHERE dest_id = 2;

STATUS    DATABASE_MODE       ENVOYE   APPLIQUE GAP_STATUS
--------- --------------- ---------- ---------- ------------------------
VALID     MOUNTED-STANDBY          4          4 NO GAP
```

Vous pouvez signer.

::: remember
Un contrôle se fait sur des **preuves**, jamais sur des souvenirs. « Je l'avais configuré » n'est pas une preuve.
:::

### Deuxième mission : la table disparue

*Difficulté : élevée. Temps accordé : 30 minutes.*

La matinée passe, un don arrive :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9014, 'Fromagerie du Marche', 35, DATE '2027-01-19');

1 row created.

SQL> COMMIT;

Commit complete.
```

Puis Bernard se trompe de fenêtre :

```sqlplus
SQL> DROP TABLE refuge.adoptions PURGE;

Table dropped.

SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.
```

Personne ne s'en aperçoit tout de suite, et le Refuge continue de travailler :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9015, 'Atelier du Pont', 60, DATE '2027-01-19');

1 row created.

SQL> COMMIT;

Commit complete.
```

Vingt minutes plus tard, votre téléphone sonne :

— La liste des adoptions ne s'affiche plus. Ah, et la mairie passe dans une heure. Surtout, **ne perdez aucun don** !

**Chronomètre !**

::: info
**Indice 1.** Regardez bien le mot `PURGE`. Quel outil du chapitre 24 vous interdit-il ?

**Indice 2.** Ramener toute la base une demi-heure en arrière rendrait les adoptions, mais effacerait le don de l'Atelier du Pont. Sauf si… ce n'est pas *cette* base que l'on ramène en arrière.
:::

#### Une solution

Le constat, d'abord :

```sqlplus
SQL> SELECT COUNT(*) FROM refuge.adoptions;
SELECT COUNT(*) FROM refuge.adoptions
                            *
ERROR at line 1:
ORA-00942: table or view does not exist

SQL> FLASHBACK TABLE refuge.adoptions TO BEFORE DROP;
FLASHBACK TABLE refuge.adoptions TO BEFORE DROP
*
ERROR at line 1:
ORA-38305: object not in RECYCLE BIN

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3319      34745.5
```

La table n'est plus là, et la corbeille non plus : `PURGE` l'a contournée. Il nous reste trois chemins :

| Le chemin | Son défaut |
|---|---|
| `FLASHBACK DATABASE` sur `srv-ora` | on perd les dons reçus depuis |
| `DUPLICATE … UNTIL TIME` vers un autre serveur (chapitre 25) | ça marche, mais il faut recopier toute la base |
| … | |

Le troisième, le voici. Nous avons une **seconde base**, complète, sur laquelle personne ne travaille, et dont le Flashback est activé : vous l'avez fait vous-même, à la fin du chapitre 26. Rien ne nous interdit de ramener **la base de secours** une demi-heure en arrière !

```sqlplus
SQL> ALTER DATABASE RECOVER MANAGED STANDBY DATABASE CANCEL;

Database altered.

SQL> FLASHBACK DATABASE TO TIMESTAMP SYSDATE - 30/1440;

Flashback complete.

SQL> ALTER DATABASE OPEN READ ONLY;

Database altered.

SQL> SELECT COUNT(*) FROM refuge.adoptions;

  COUNT(*)
----------
         6
```

Six adoptions. `srv-secours` est arrêtée à un instant où Bernard n'avait encore rien cassé, pendant que `srv-ora` continue sa vie dans le présent.

Il ne reste qu'à rapporter la table d'une base à l'autre. Un **lien de base de données** (*database link*) permet justement de lire une table à distance, en ajoutant `@` et le nom du lien :

```sqlplus
SQL> CREATE DATABASE LINK passe CONNECT TO system IDENTIFIED BY oracle
  2    USING 'secours';

Database link created.

SQL> CREATE TABLE refuge.adoptions AS
  2    SELECT * FROM refuge.adoptions@passe;

Table created.

SQL> ALTER TABLE refuge.adoptions ADD PRIMARY KEY (adoption_id);

Table altered.

SQL> ALTER TABLE refuge.adoptions ADD FOREIGN KEY (animal_id) REFERENCES refuge.animaux;

Table altered.

SQL> ALTER TABLE refuge.adoptions ADD FOREIGN KEY (adoptant_id) REFERENCES refuge.adoptants;

Table altered.

SQL> DROP DATABASE LINK passe;

Database link dropped.

SQL> SELECT COUNT(*) FROM refuge.adoptions;

  COUNT(*)
----------
         6

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3319      34745.5
```

Six adoptions **et** 3319 dons. Rien n'est perdu.

::: warning
`CREATE TABLE … AS SELECT` recopie les lignes, pas les contraintes. La clé primaire et les deux clés étrangères sont à recréer, d'où les trois `ALTER TABLE`. Oubliez-les, et tout semblera marcher… jusqu'au jour où deux adoptions porteront le même numéro.
:::

La base de secours est restée dans le passé. Il suffit de relancer l'application, et elle rejoue toute seule la demi-heure qui lui manque :

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP MOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
SQL> ALTER DATABASE RECOVER MANAGED STANDBY DATABASE
  2    DISCONNECT FROM SESSION;

Database altered.
```

Depuis `srv-ora`, on vérifie qu'elle a bien rattrapé le présent :

```sqlplus
SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.

SQL> ALTER SYSTEM SET log_archive_dest_state_2 = ENABLE;

System altered.

SQL> SELECT status, database_mode, archived_seq# AS envoye,
  2         applied_seq# AS applique, gap_status
  3    FROM v$archive_dest_status WHERE dest_id = 2;

STATUS    DATABASE_MODE       ENVOYE   APPLIQUE GAP_STATUS
--------- --------------- ---------- ---------- ------------------------
VALID     MOUNTED-STANDBY          8          8 NO GAP
```

::: remember
Une base de secours **seule** ne protège pas d'une erreur. Une base de secours **avec le Flashback** devient une machine à remonter le temps, que l'on utilise sans arrêter personne.
:::

### Troisième mission : le grand noir

*Difficulté : élevée. Temps accordé : 15 minutes.*

La mairie est repartie ravie. L'après-midi, Inès lance un gros calcul sur `srv-secours`, et pour être tranquille, elle suspend l'application :

```sqlplus
SQL> ALTER DATABASE RECOVER MANAGED STANDBY DATABASE CANCEL;

Database altered.
```

Elle oublie de la relancer. Deux dons arrivent dans la demi-heure :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9016, 'Ecole Jules Verne', 150, DATE '2027-01-19');

1 row created.

SQL> COMMIT;

Commit complete.

SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.

SQL> INSERT INTO refuge.dons VALUES (9017, 'Chorale du Lavoir', 40, DATE '2027-01-19');

1 row created.

SQL> COMMIT;

Commit complete.

SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.
```

Et puis il y a un orage. Tapez, sous l'utilisateur `root` :

```console
root@srv-ora:~# pkill -9 -f ora_pmon_ORCL
root@srv-ora:~# rm -rf /u01/app/oracle/oradata/ORCL /u02/oradata/ORCL
root@srv-ora:~# ls /u01/app/oracle/oradata | wc -l
0
```

Le téléphone sonne. Ce n'est pas Bernard, c'est la présidente : « Plus rien ne répond. Combien de temps, et combien de dons perdus ? »

**Chronomètre !** Et répondez à ses **deux** questions, avec une preuve pour la seconde.

::: info
**Indice.** Recevoir un journal et l'appliquer sont deux choses différentes. Laquelle des deux Inès a-t-elle arrêtée ?
:::

#### Une solution

On regarde d'abord dans quel état est `srv-ora` :

```sqlplus
SQL> SELECT status FROM v$instance;
SELECT status FROM v$instance
*
ERROR at line 1:
ORA-01034: ORACLE not available
Process ID: 0
Session ID: 0 Serial number: 0

SQL> STARTUP
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
ORA-00205: error in identifying control file, check alert log for more info
```

L'instance est morte, et ses fichiers de contrôle ont disparu, avec tout le reste. On pourrait restaurer, vous savez le faire. Mais nous avons mieux. Avant de basculer, combien allons-nous perdre ? La base de secours connaît la réponse :

```sqlplus
SQL> SELECT name, dbid, database_role, open_mode FROM v$database;

NAME            DBID DATABASE_ROLE    OPEN_MODE
--------- ---------- ---------------- --------------------
ORCL      1603570525 PHYSICAL STANDBY MOUNTED

SQL> COLUMN name FORMAT a24
SQL> COLUMN value FORMAT a14
SQL> SELECT name, value FROM v$dataguard_stats WHERE name LIKE '%lag';

NAME                     VALUE
------------------------ --------------
transport lag            +00 00:00:00
apply lag                +00 00:30:00

SQL> SELECT * FROM v$archive_gap;

no rows selected
```

Prenez le temps de lire ces deux lignes, elles ne disent pas la même chose :

- `apply lag` : une demi-heure de journaux n'a pas été **rejouée**. C'est l'oubli d'Inès ;
- `transport lag` : zéro. Tout a été **reçu**.

Ce qui est reçu est sauvé. `FAILOVER` rejoue tous les journaux arrivés avant de prendre le rôle :

```sqlplus
SQL> ALTER DATABASE FAILOVER TO secours;

Database altered.

SQL> ALTER DATABASE OPEN;

Database altered.

SQL> SELECT name, dbid, database_role, open_mode FROM v$database;

NAME            DBID DATABASE_ROLE    OPEN_MODE
--------- ---------- ---------------- --------------------
ORCL      1603570525 PRIMARY          READ WRITE

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3321      34935.5

SQL> SELECT COUNT(*) FROM refuge.adoptions;

  COUNT(*)
----------
         6
```

3321 dons, 34 935,50 €. Les deux derniers, l'école et la chorale, sont là. Vous pouvez répondre à la présidente : « deux minutes, et zéro ».

::: warning
Il existe une commande voisine, `ALTER DATABASE ACTIVATE PHYSICAL STANDBY DATABASE`. Elle prend le rôle **sans** rejouer ce qui attend : les deux dons seraient perdus. On la garde pour le cas où `FAILOVER` échoue.
:::

Et le réflexe de toujours, puisque `srv-secours` porte maintenant tout sur ses épaules :

```rman
oracle@srv-secours:~$ rman target /
[... 1 ligne omise ...]

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
[... 80 lignes omises ...]
Starting Control File and SPFILE Autobackup at 19-JAN-27
piece handle=/sauvegardes/c-1603570525-20270119-11 comment=NONE
Finished Control File and SPFILE Autobackup at 19-JAN-27
```

Il resterait à y recopier vos scripts et votre `crontab`, à réparer `srv-ora`, puis à en faire la nouvelle base de secours. Ses fichiers n'existent plus : pas de Flashback possible cette fois, il faudra un `DUPLICATE … FOR STANDBY`, dans l'autre sens. Vous avez tout ce qu'il faut. Je vous laisse les clés.

### Votre barème

| Mission | Vous avez… | Points |
|---|---|---|
| 1 | trouvé les trois anomalies | 3 |
| 1 | relu les sauvegardes avec `VALIDATE` | 1 |
| 2 | retrouvé les six adoptions | 3 |
| 2 | sans perdre un seul don | 3 |
| 2 | pensé aux contraintes | 2 |
| 3 | basculé sur `srv-secours` | 3 |
| 3 | prouvé la perte **avant** de basculer | 3 |
| 3 | relancé une sauvegarde après coup | 2 |

Moins de 10 : refaites le TP demain, à tête reposée. Entre 10 et 16 : je vous confierais ma base. Plus de 16 : c'est vous qui auriez dû écrire ce livre.

::: summary
- Un bilan se remplit avec des **preuves**, et il cherche aussi ce qui **n'a pas été lancé**.
- Une base de secours avec Flashback permet de retrouver une table effacée **sans arrêter la production**.
- `transport lag` mesure ce que l'on **perdrait**, `apply lag` mesure le temps qu'il faudrait pour **rattraper**.
- **`FAILOVER`** applique tout ce qui a été reçu, **`ACTIVATE`** l'abandonne.
- Après chaque sauvetage : vérifier, puis **sauvegarder**.
:::
