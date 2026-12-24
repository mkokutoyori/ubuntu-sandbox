## Une base de secours, toujours prête

Jusqu'ici, à chaque catastrophe, vous avez **restauré**. Vous le faites bien, et vite. Mais il y a une question que je vous ai laissée de côté depuis le début :

::: question
Et si c'est le serveur tout entier qui prend feu ? Il faut en acheter un autre, installer Linux, installer Oracle, puis recopier la base… Pendant ce temps, qui répond aux familles ?
:::

Personne. Une grosse base peut demander une journée de restauration, et votre commande `RESTORE` n'y changera rien : les octets doivent bien traverser les câbles.

La réponse est toute simple à énoncer : ayons une **deuxième base, déjà restaurée, qui suit la première en permanence**. Le jour où la première disparaît, on ne restaure rien, on change de base. Chez Oracle, cela s'appelle **Data Guard**, et vous savez déjà faire les trois quarts du travail. Je vous le prouve tout de suite.

### Le principe tient en une phrase

> La base de secours est une base en récupération, qui ne termine jamais.

Souvenez-vous du chapitre 16 : `RECOVER` rejoue les journaux archivés, l'un après l'autre, puis s'arrête quand il n'y en a plus. Imaginez maintenant qu'il ne s'arrête pas, et qu'il **attende le suivant**. Il suffit alors de lui envoyer chaque nouveau journal dès qu'il est fermé.

```
   srv-ora                                       srv-secours
   PRIMAIRE                                      SECOURS
   ┌──────────────┐                              ┌──────────────┐
   │ base ouverte │                              │ base montée  │
   │ on travaille │                              │ elle attend  │
   └──────┬───────┘                              └──────▲───────┘
          │ journal 12 fermé                            │ rejoué
          ▼                                             │
     archivelog  ─────────  par le réseau  ─────────►  archivelog
```

Le vocabulaire, maintenant :

| Terme | Chez nous | Son rôle |
|---|---|---|
| base **primaire** (*primary*) | `srv-ora` | celle où l'on travaille |
| base **de secours** (*physical standby*) | `srv-secours` | celle qui rejoue les journaux |
| **transport** | | l'envoi des journaux de l'une à l'autre |
| **application** (*apply*) | | leur relecture, par un processus nommé `MRP` |

::: info
Au chapitre 25, nous avons fabriqué une copie qui avait sa propre identité. Ici, c'est l'inverse : la base de secours doit être **la même base**, avec le même nom et le même DBID, sans quoi les journaux de l'une n'auraient aucun sens pour l'autre.
:::

### Premier préparatif : tout écrire dans le journal

Si la base de secours ne connaît du monde que les journaux, alors tout ce qui échappe au journal lui échappe aussi. Or certaines opérations ont le droit de ne pas s'y inscrire, pour aller plus vite : c'est l'option `NOLOGGING`. Nous allons le leur interdire :

```sqlplus
SQL> ALTER DATABASE FORCE LOGGING;

Database altered.

SQL> SELECT log_mode, force_logging FROM v$database;

LOG_MODE     FORCE_LOGGING
------------ ---------------------------------------
ARCHIVELOG   YES
```

`ARCHIVELOG` : c'est fait depuis le chapitre 4. `FORCE_LOGGING` vaut `YES` : plus personne ne pourra écrire en cachette.

### Deuxième préparatif : se connaître

Les deux bases vont se parler dans les deux sens. Il faut donc une adresse pour chacune, **sur chacun des serveurs** :

```console
oracle@srv-ora:~$ cat >> $ORACLE_HOME/network/admin/tnsnames.ora <<'FIN'
SECOURS =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = srv-secours)(PORT = 1521))
    (CONNECT_DATA = (SERVICE_NAME = ORCL))
  )
FIN
oracle@srv-ora:~$ tnsping refuge | tail -1
OK (0 msec)
oracle@srv-ora:~$ tnsping secours | tail -1
OK (0 msec)
```

```console
oracle@srv-secours:~$ cat >> $ORACLE_HOME/network/admin/tnsnames.ora <<'FIN'
REFUGE =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = srv-ora)(PORT = 1521))
    (CONNECT_DATA = (SERVICE_NAME = ORCL))
  )
SECOURS =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = srv-secours)(PORT = 1521))
    (CONNECT_DATA = (SERVICE_NAME = ORCL))
  )
FIN
oracle@srv-secours:~$ tnsping refuge | tail -1
OK (0 msec)
oracle@srv-secours:~$ tnsping secours | tail -1
OK (0 msec)
```

L'autre difficulté est plus subtile. Les deux bases porteront le même nom, `ORCL`. Comment les distinguer dans une conversation ? Avec un second nom, `DB_UNIQUE_NAME`, qui, lui, est différent pour chacune :

| Paramètre | sur `srv-ora` | sur `srv-secours` |
|---|---|---|
| `DB_NAME` | `ORCL` | `ORCL` |
| `DB_UNIQUE_NAME` | `ORCL` | `SECOURS` |
| `LOG_ARCHIVE_CONFIG` | `DG_CONFIG=(ORCL,SECOURS)` | `DG_CONFIG=(ORCL,SECOURS)` |

Le troisième paramètre est la liste des membres de la famille. Une base refuse les journaux d'une inconnue.

L'instance de `srv-secours` est éteinte depuis la fin du chapitre 25, et elle croit encore s'appeler `ESSAI`. Rebaptisons-la, puis laissons-la en `NOMOUNT` :

```sqlplus
SQL> STARTUP NOMOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
SQL> ALTER SYSTEM SET db_name = 'ORCL' SCOPE = SPFILE;

System altered.

SQL> ALTER SYSTEM SET db_unique_name = 'SECOURS' SCOPE = SPFILE;

System altered.

SQL> ALTER SYSTEM SET log_archive_config = 'DG_CONFIG=(ORCL,SECOURS)' SCOPE = SPFILE;

System altered.

SQL> SHUTDOWN IMMEDIATE
ORA-01507: database not mounted

ORACLE instance shut down.
SQL> STARTUP NOMOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
```

### Fabriquer la base de secours

Vous connaissez déjà la commande. Un seul mot change, ou plutôt deux : `FOR STANDBY`.

```console
oracle@srv-ora:~$ rman target sys/oracle@refuge auxiliary sys/oracle@secours log=/home/oracle/logs/secours.log <<'FIN'
DUPLICATE TARGET DATABASE FOR STANDBY
  FROM ACTIVE DATABASE DORECOVER NOFILENAMECHECK;
FIN
RMAN> RMAN>
oracle@srv-ora:~$ echo $?
0
oracle@srv-ora:~$ grep -E '^(Starting|Finished|database|media recovery)' /home/oracle/logs/secours.log
Starting Duplicate Db at 19-JAN-27
Starting backup at 19-JAN-27
Finished backup at 19-JAN-27
Starting restore at 19-JAN-27
Finished restore at 19-JAN-27
Starting restore at 19-JAN-27
Finished restore at 19-JAN-27
Starting restore at 19-JAN-27
Finished restore at 19-JAN-27
Starting recover at 19-JAN-27
media recovery complete, elapsed time: 00:00:01
Finished recover at 19-JAN-27
Finished Duplicate Db at 19-JAN-27
```

Avez-vous remarqué ce qui **manque**, par rapport au chapitre 25 ? Il n'y a pas de `database opened`. Et ailleurs, regardons les lignes où RMAN parle de *standby* :

```console
oracle@srv-ora:~$ grep -i standby /home/oracle/logs/secours.log
   restore clone from service  'refuge' standby controlfile;
   sql clone 'alter database mount standby database';
sql statement: alter database mount standby database
   standby
```

RMAN a rapporté un fichier de contrôle spécial, **de secours**, puis il a monté la base avec. Il n'a pas fabriqué de nouveau DBID, pas changé le nom, pas fait d'`OPEN RESETLOGS`. Comparons les deux bases, d'abord sur `srv-ora` :

```sqlplus
SQL> SELECT name, dbid, database_role, open_mode FROM v$database;

NAME            DBID DATABASE_ROLE    OPEN_MODE
--------- ---------- ---------------- --------------------
ORCL      1603570525 PRIMARY          READ WRITE
```

Puis sur `srv-secours` :

```sqlplus
SQL> SELECT name, dbid, database_role, open_mode FROM v$database;

NAME            DBID DATABASE_ROLE    OPEN_MODE
--------- ---------- ---------------- --------------------
ORCL      1603570525 PHYSICAL STANDBY MOUNTED
```

Même nom, même DBID, mais un **rôle** différent. Retenez cette colonne, `DATABASE_ROLE` : c'est la première chose que l'on demande à une base Data Guard.

::: remember
`DUPLICATE … TO nom` fabrique une base **indépendante**. `DUPLICATE … FOR STANDBY` fabrique une base **de secours** : la même, dans un autre rôle, montée et non ouverte.
:::

### Le transport

La primaire doit savoir où expédier ses journaux. Vous avez déjà rencontré `LOG_ARCHIVE_DEST_1` au chapitre 8 : c'est le répertoire d'archivage. Il existe une destination 2, 3, 4… jusqu'à 31, et une destination peut être une **autre base** :

```sqlplus
SQL> ALTER SYSTEM SET log_archive_config = 'DG_CONFIG=(ORCL,SECOURS)';

System altered.

SQL> ALTER SYSTEM SET log_archive_dest_2 =
  2    'SERVICE=secours ASYNC VALID_FOR=(ONLINE_LOGFILES,PRIMARY_ROLE) DB_UNIQUE_NAME=SECOURS';

System altered.

SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.
```

Décortiquons cette longue valeur :

| Morceau | Ce qu'il veut dire |
|---|---|
| `SERVICE=secours` | l'adresse, prise dans le `tnsnames.ora` |
| `ASYNC` | n'attends pas la réponse pour rendre la main aux utilisateurs |
| `VALID_FOR=(ONLINE_LOGFILES,PRIMARY_ROLE)` | n'expédie que lorsque tu es la primaire |
| `DB_UNIQUE_NAME=SECOURS` | à qui tu parles |

La dernière commande a fermé le journal en cours, pour qu'il y ait quelque chose à envoyer. La vue `V$ARCHIVE_DEST_STATUS` nous dit ce qui s'est passé :

```sqlplus
SQL> SELECT status, database_mode, archived_seq# AS envoye,
  2         applied_seq# AS applique, gap_status
  3    FROM v$archive_dest_status WHERE dest_id = 2;

STATUS    DATABASE_MODE       ENVOYE   APPLIQUE GAP_STATUS
--------- --------------- ---------- ---------- ------------------------
VALID     MOUNTED-STANDBY         12          0 NO GAP
```

`VALID` : le journal est parti. Mais `APPLIQUE` vaut 0. Allons voir en face :

```sqlplus
SQL> SELECT sequence#, registrar, applied FROM v$archived_log
  2   ORDER BY recid;

 SEQUENCE# REGISTR APPLIED
---------- ------- ---------
        11 SRMN    YES
        12 RFS     NO
```

La colonne `REGISTRAR` dit qui a déposé chaque journal. `SRMN`, c'est RMAN, pendant la duplication. `RFS`, c'est le processus qui **reçoit** les journaux de la primaire. Le dernier est bien arrivé, mais personne ne l'a rejoué : `NO`.

### L'application

C'est normal : nous n'avons pas encore demandé à la base de secours de travailler. Voici la commande la plus importante du chapitre :

```sqlplus
SQL> ALTER DATABASE RECOVER MANAGED STANDBY DATABASE
  2    DISCONNECT FROM SESSION;

Database altered.

SQL> SELECT process, status, sequence# FROM v$managed_standby;

PROCESS   STATUS        SEQUENCE#
--------- ------------ ----------
ARCH      CONNECTED             0
DGRD      ALLOCATED             0
DGRD      ALLOCATED             0
RFS       IDLE                  0
RFS       IDLE                 13
MRP0      WAIT_FOR_LOG         13

6 rows selected.
```

Le nom est interminable, mais lisez-le lentement : « récupère la base de secours, en continu, et rends-moi la main » (`DISCONNECT FROM SESSION`). Le processus `MRP0` est apparu, et son état résume tout : `WAIT_FOR_LOG`, il attend le journal suivant.

Donnons-lui en un. Un nouveau don arrive au Refuge :

```sqlplus
SQL> INSERT INTO refuge.dons VALUES (9010, 'Pharmacie du Port', 80, DATE '2027-01-19');

1 row created.

SQL> COMMIT;

Commit complete.

SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.

SQL> SELECT status, database_mode, archived_seq# AS envoye,
  2         applied_seq# AS applique, gap_status
  3    FROM v$archive_dest_status WHERE dest_id = 2;

STATUS    DATABASE_MODE       ENVOYE   APPLIQUE GAP_STATUS
--------- --------------- ---------- ---------- ------------------------
VALID     MOUNTED-STANDBY         13         13 NO GAP
```

`ENVOYE` et `APPLIQUE` portent le même numéro : la base de secours est à jour. Nous pouvons même le lire journal par journal, toujours depuis la primaire :

```sqlplus
SQL> SELECT sequence#, dest_id, creator, applied
  2    FROM v$archived_log
  3   WHERE completion_time > SYSDATE - 10/1440
  4   ORDER BY sequence#, dest_id;

 SEQUENCE#    DEST_ID CREATOR APPLIED
---------- ---------- ------- ---------
         9          1 ARCH    NO
        10          1 ARCH    NO
        11          1 ARCH    NO
        12          1 ARCH    NO
        12          2 LGWR    YES
        13          1 ARCH    NO
        13          2 LGWR    YES

7 rows selected.
```

Chaque journal récent apparaît **deux fois** : une ligne pour la destination 1, le fichier local, et une pour la destination 2, l'envoi à la base de secours. Seule la seconde peut être `APPLIED`.

Du côté de la base de secours, `V$DATAGUARD_STATS` mesure le retard :

```sqlplus
SQL> COLUMN name FORMAT a24
SQL> COLUMN value FORMAT a14
SQL> SELECT name, value FROM v$dataguard_stats;

NAME                     VALUE
------------------------ --------------
transport lag            +00 00:00:00
apply lag                +00 00:00:00
apply finish time
estimated startup time   6
```

- `transport lag` : combien de temps de travail n'est **pas encore arrivé** ;
- `apply lag` : combien de temps de travail n'est **pas encore rejoué**.

Deux zéros. Si vous ne deviez surveiller qu'une seule chose, que ce soit ces deux lignes.

### Peut-on la lire ?

Vous avez une seconde base, à jour, et elle ne sert à rien en attendant le désastre. Le trésorier aimerait justement y lancer ses gros rapports :

```sqlplus
SQL> ALTER DATABASE OPEN READ ONLY;
ALTER DATABASE OPEN READ ONLY
*
ERROR at line 1:
ORA-10456: cannot open standby database; media recovery session may be in
progress
```

Elle est occupée. Demandons d'abord au `MRP` de s'arrêter :

```sqlplus
SQL> ALTER DATABASE RECOVER MANAGED STANDBY DATABASE CANCEL;

Database altered.

SQL> ALTER DATABASE OPEN READ ONLY;

Database altered.

SQL> SELECT * FROM refuge.dons WHERE don_id = 9010;

    DON_ID DONATEUR                     MONTANT JOUR
---------- ------------------------- ---------- ---------
      9010 Pharmacie du Port                 80 19-JAN-27

SQL> DELETE FROM refuge.dons;
DELETE FROM refuge.dons
                   *
ERROR at line 1:
ORA-16000: database or pluggable database open for read-only access
```

Le don de la pharmacie est là. Et la dernière commande a été refusée : `read-only access`. On peut lire une base de secours, on ne peut **jamais** y écrire.

::: question
Mais si j'ai arrêté l'application, elle prend du retard pendant que le trésorier travaille ?
:::

Exactement. On peut relancer l'application, base ouverte :

```sqlplus
SQL> ALTER DATABASE RECOVER MANAGED STANDBY DATABASE
  2    DISCONNECT FROM SESSION;

Database altered.

SQL> SELECT name, dbid, database_role, open_mode FROM v$database;

NAME            DBID DATABASE_ROLE    OPEN_MODE
--------- ---------- ---------------- --------------------
ORCL      1603570525 PHYSICAL STANDBY READ ONLY WITH APPLY
```

`READ ONLY WITH APPLY` : on lit et on suit, en même temps.

::: warning
Cette possibilité s'appelle **Active Data Guard**, et c'est une option **payante** d'Oracle Enterprise Edition. La commande, elle, passe sans rien vous demander. Avant de l'utiliser dans une entreprise, vérifiez votre contrat.
:::

Au Refuge, nous resterons dans les clous. Remontons la base sans l'ouvrir, et relançons l'application :

```sqlplus
SQL> ALTER DATABASE RECOVER MANAGED STANDBY DATABASE CANCEL;

Database altered.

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

### Bernard et la base de secours

Bernard a tout suivi, et il est enthousiaste :

— Alors on n'a plus besoin de sauvegardes ! On a deux bases !

Laissons-le faire. Cinq minutes plus tard, en « nettoyant » les adoptions terminées :

```sqlplus
SQL> DELETE FROM refuge.adoptions;

6 rows deleted.

SQL> COMMIT;

Commit complete.

SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.
```

Allons chercher la table sur la base de secours :

```sqlplus
SQL> ALTER DATABASE RECOVER MANAGED STANDBY DATABASE CANCEL;

Database altered.

SQL> ALTER DATABASE OPEN READ ONLY;

Database altered.

SQL> SELECT COUNT(*) FROM refuge.adoptions;

  COUNT(*)
----------
         0
```

Zéro, là aussi. La base de secours a rejoué fidèlement **tout** ce qu'a fait la primaire, y compris la bêtise.

::: remember
Une base de secours protège d'une **panne**, pas d'une **erreur**. Le serveur brûle : elle vous sauve. Quelqu'un efface une table : elle l'efface aussi, au journal suivant. **Elle ne remplace pas les sauvegardes.**
:::

Heureusement, vous avez lu le chapitre 24 :

```sqlplus
SQL> INSERT INTO refuge.adoptions
  2    SELECT * FROM refuge.adoptions AS OF TIMESTAMP SYSTIMESTAMP - INTERVAL '15' MINUTE;

6 rows created.

SQL> COMMIT;

Commit complete.

SQL> SELECT COUNT(*) FROM refuge.adoptions;

  COUNT(*)
----------
         6
```

### Quand le lien se coupe

Un technicien vient changer l'onduleur de `srv-secours`. La base s'éteint :

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
```

Pendant ce temps, la vie continue au Refuge :

```sqlplus
SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.

SQL> INSERT INTO refuge.dons VALUES (9011, 'Librairie Ecume', 45, DATE '2027-01-19');

1 row created.

SQL> COMMIT;

Commit complete.

SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.

SQL> SELECT status, database_mode, archived_seq# AS envoye,
  2         applied_seq# AS applique, gap_status
  3    FROM v$archive_dest_status WHERE dest_id = 2;

STATUS    DATABASE_MODE       ENVOYE   APPLIQUE GAP_STATUS
--------- --------------- ---------- ---------- ------------------------
ERROR     MOUNTED-STANDBY         14         14 RESOLVABLE GAP

SQL> SELECT error FROM v$archive_dest_status WHERE dest_id = 2;

ERROR
--------------------------------------------------------------------------------
ORA-01034: ORACLE not available
```

`ERROR`, et la colonne `ERROR` de la même vue donne le motif : `ORACLE not available`. Remarquez surtout ce qui **ne s'est pas** produit : la primaire n'a pas ralenti, et le don a été enregistré. C'est tout l'intérêt de `ASYNC`. En revanche, deux journaux manquent en face. Oracle appelle cela un **trou** (*gap*), et il le juge `RESOLVABLE`, puisque les journaux sont toujours sur le disque de `srv-ora`.

Le technicien a fini. Rallumons :

```sqlplus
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

La primaire réessaiera d'elle-même, à la fermeture d'un prochain journal, dès que cinq minutes auront passé depuis l'échec. Inutile d'attendre, on peut lui demander de le faire tout de suite :

```sqlplus
SQL> ALTER SYSTEM SET log_archive_dest_state_2 = ENABLE;

System altered.

SQL> SELECT status, database_mode, archived_seq# AS envoye,
  2         applied_seq# AS applique, gap_status
  3    FROM v$archive_dest_status WHERE dest_id = 2;

STATUS    DATABASE_MODE       ENVOYE   APPLIQUE GAP_STATUS
--------- --------------- ---------- ---------- ------------------------
VALID     MOUNTED-STANDBY         16         16 NO GAP
```

Rattrapé. Vous n'avez copié aucun fichier : la primaire a comparé ce que la base de secours possédait à ce qu'elle aurait dû posséder, puis elle a envoyé la différence.

```sqlplus
SQL> SELECT sequence#, dest_id, creator, applied
  2    FROM v$archived_log
  3   WHERE completion_time > SYSDATE - 10/1440
  4   ORDER BY sequence#, dest_id;

 SEQUENCE#    DEST_ID CREATOR APPLIED
---------- ---------- ------- ---------
        13          1 ARCH    NO
        13          2 LGWR    YES
        14          1 ARCH    NO
        14          2 LGWR    YES
        15          1 ARCH    NO
        15          2 ARCH    YES
        16          1 ARCH    NO
        16          2 ARCH    YES

8 rows selected.
```

La colonne `CREATOR` en garde la trace. `LGWR` : envoyé en direct. `ARCH` : envoyé après coup, pour boucher le trou.

La base de secours tient elle aussi son journal de bord :

```sqlplus
SQL> SELECT * FROM v$archive_gap;

no rows selected

SQL> COLUMN message FORMAT a75
SQL> SELECT message FROM v$dataguard_status;

MESSAGE
---------------------------------------------------------------------------
Redo network throttle feature is disabled at mount time
STARTING ARCH PROCESSES
ARC0: Archival started
STARTING ARCH PROCESSES COMPLETE
Attempt to start background Managed Standby Recovery process
Background Managed Standby Recovery process started
Media Recovery Log /u01/app/oracle/archivelog/1_15_1255092853.dbf
Media Recovery Waiting for T-1.S-16
Media Recovery Log /u01/app/oracle/archivelog/1_16_1255092853.dbf
Media Recovery Waiting for T-1.S-17

10 rows selected.
```

La première vue, `V$ARCHIVE_GAP`, est vide : aucun trou. La seconde, `V$DATAGUARD_STATUS`, raconte l'histoire récente. `Media Recovery Waiting for…` est la phrase que vous voulez y voir en dernier.

::: error
Un trou ne se répare tout seul que si les journaux existent encore sur la primaire. S'ils ont été effacés entre-temps, il faudra les restaurer d'une sauvegarde, ou reconstruire la base de secours. D'où la section suivante.
:::

### RMAN et la base de secours

Notre script de nuit efface les journaux une fois sauvegardés. Si la base de secours était éteinte cette nuit-là ? Il effacerait des journaux qu'elle n'a pas encore reçus !

Au chapitre 8, nous avions donné une règle à RMAN : « ne supprime un journal que s'il est sauvegardé ». Ajoutons-lui une condition :

```rman
oracle@srv-ora:~$ rman target /

connected to target database: ORCL (DBID=1603570525)

RMAN> CONFIGURE ARCHIVELOG DELETION POLICY
2>   TO APPLIED ON ALL STANDBY BACKED UP 1 TIMES TO DISK;
using target database control file instead of recovery catalog
old RMAN configuration parameters:
CONFIGURE ARCHIVELOG DELETION POLICY TO BACKED UP 1 TIMES TO DISK;
new RMAN configuration parameters:
CONFIGURE ARCHIVELOG DELETION POLICY TO APPLIED ON ALL STANDBY BACKED UP 1 TIMES TO DISK;
new RMAN configuration parameters are successfully stored
```

Désormais, il faut **les deux** : appliqué sur la base de secours, et sauvegardé une fois. Mettons cette règle à l'épreuve. Suspendons l'application…

```sqlplus
SQL> ALTER DATABASE RECOVER MANAGED STANDBY DATABASE CANCEL;

Database altered.
```

… puis demandons à RMAN de tout sauvegarder et de tout effacer :

```rman
oracle@srv-ora:~$ rman target /
[... 3 lignes omises ...]
connected to target database: ORCL (DBID=1603570525)
[... 1 ligne omise ...]
RMAN> BACKUP ARCHIVELOG ALL;
[... 27 lignes omises ...]
Finished backup at 19-JAN-27
[... 5 lignes omises ...]
RMAN> DELETE NOPROMPT ARCHIVELOG ALL;
[... 6 lignes omises ...]
RMAN-08120: warning: archived log not deleted, not yet applied by standby
RMAN-08515: archived log file name=/u01/app/oracle/archivelog/1_17_1255092853.dbf thread=1 sequence=17
[... 118 lignes omises ...]
Deleted 11 objects
[... 3 lignes omises ...]
Deleted 12 objects
[... 2 lignes omises ...]
```

`RMAN-08120` : le dernier journal est sauvegardé, mais pas encore rejoué en face. RMAN le garde. Tous les autres sont partis. Relançons l'application :

```sqlplus
SQL> ALTER DATABASE RECOVER MANAGED STANDBY DATABASE
  2    DISCONNECT FROM SESSION;

Database altered.
```

Autre bonne nouvelle : puisque les deux bases sont identiques, on peut **sauvegarder depuis la base de secours**, et laisser la primaire tranquille. Sur `srv-secours` :

```rman
oracle@srv-secours:~$ rman target /

connected to target database: ORCL (DBID=1603570525, not open)

RMAN> LIST DB_UNIQUE_NAME ALL;
[... 2 lignes omises ...]
DB Key  DB Name  DB ID            Database Role    Db_unique_name
------- ------- ----------------- ---------------  ------------------
9       ORCL     1603570525       PHYSICAL STANDBY SECOURS

RMAN> BACKUP DATABASE TAG 'DEPUIS_SECOURS';
Starting backup at 19-JAN-27
[... 7 lignes omises ...]
input datafile file number=00001 name=/u01/app/oracle/oradata/ORCL/system01.dbf
input datafile file number=00005 name=/u01/app/oracle/oradata/ORCL/refuge01.dbf
input datafile file number=00007 name=/u02/oradata/ORCL/photos01.dbf
input datafile file number=00009 name=/u01/app/oracle/oradata/ORCL/refuge02.dbf
[... 3 lignes omises ...]
input datafile file number=00002 name=/u01/app/oracle/oradata/ORCL/sysaux01.dbf
input datafile file number=00003 name=/u01/app/oracle/oradata/ORCL/undotbs01.dbf
input datafile file number=00004 name=/u01/app/oracle/oradata/ORCL/users01.dbf
input datafile file number=00008 name=/u01/app/oracle/oradata/ORCL/soins01.dbf
[... 2 lignes omises ...]
piece handle=/sauvegardes/ORCL_20270119_985cuimi_1_1.bkp tag=DEPUIS_SECOURS comment=NONE
[... 2 lignes omises ...]
piece handle=/sauvegardes/ORCL_20270119_975cuimi_1_1.bkp tag=DEPUIS_SECOURS comment=NONE
[... 1 ligne omise ...]
Finished backup at 19-JAN-27

Starting Control File and SPFILE Autobackup at 19-JAN-27
piece handle=/sauvegardes/c-1603570525-20270119-0d comment=NONE
Finished Control File and SPFILE Autobackup at 19-JAN-27
```

RMAN sait à qui il parle : `PHYSICAL STANDBY`. Une pièce sauvegardée ici peut être restaurée sur `srv-ora`, et réciproquement. Même DBID, mêmes fichiers.

::: info
Il y a une condition : `srv-ora` doit connaître l'existence de ces pièces. Or chaque base a son propre fichier de contrôle. C'est le cas où le **catalogue** du chapitre 23 devient indispensable, puisqu'il est commun aux deux. À défaut, `CATALOG START WITH '/sauvegardes/'` fait l'affaire.
:::

### Échanger les rôles

`srv-ora` a besoin de barrettes de mémoire. D'habitude, on prévient tout le monde et on ferme le Refuge pour l'après-midi. Cette fois, nous allons **échanger les rôles** : `srv-secours` devient primaire, `srv-ora` devient secours. C'est ce qu'on appelle un *switchover*. Il est prévu, réversible, et on n'y perd rien.

Demandons d'abord si tout est prêt :

```sqlplus
SQL> SELECT switchover_status FROM v$database;

SWITCHOVER_STATUS
--------------------
TO STANDBY

SQL> ALTER DATABASE SWITCHOVER TO secours VERIFY;
ALTER DATABASE SWITCHOVER TO secours VERIFY
*
ERROR at line 1:
ORA-16475: succeeded with warnings, check alert log for more details
```

`TO STANDBY` signifie « je peux devenir secours ». La vérification a réussi, avec un avertissement. Allons le lire :

```console
oracle@srv-ora:~$ tail -2 $ORACLE_BASE/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log
SWITCHOVER VERIFY WARNING: no standby redo logfiles configured. Standby redo logfiles are recommended configuration for physical standby database.
ORA-16475 signalled during: ALTER DATABASE SWITCHOVER TO secours VERIFY...
```

Oracle nous recommande des **journaux de secours** (*standby redo logs*). Avec eux, la base de secours reçoit le travail au fil de l'eau, sans attendre la fermeture du journal. C'est un très bon conseil pour une vraie production, et cela ne nous empêche pas de basculer :

```sqlplus
SQL> ALTER DATABASE SWITCHOVER TO secours;

Database altered.

SQL> SELECT name, dbid, database_role, open_mode FROM v$database;
SELECT name, dbid, database_role, open_mode FROM v$database
*
ERROR at line 1:
ORA-01034: ORACLE not available
Process ID: 0
Session ID: 0 Serial number: 0
```

L'ancienne primaire a envoyé son tout dernier journal, puis elle s'est **éteinte**. L'erreur `ORA-01034` est donc attendue. En face :

```sqlplus
SQL> SELECT name, dbid, database_role, open_mode FROM v$database;

NAME            DBID DATABASE_ROLE    OPEN_MODE
--------- ---------- ---------------- --------------------
ORCL      1603570525 PRIMARY          MOUNTED

SQL> ALTER DATABASE OPEN;

Database altered.

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3315      34555.5
```

Primaire, au centime près. À `srv-ora` maintenant : elle redémarre dans son nouveau rôle, et se met à suivre.

```sqlplus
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

SQL> SELECT name, dbid, database_role, open_mode FROM v$database;

NAME            DBID DATABASE_ROLE    OPEN_MODE
--------- ---------- ---------------- --------------------
ORCL      1603570525 PHYSICAL STANDBY MOUNTED
```

Il reste une chose à faire, et on l'oublie toujours : la nouvelle primaire ne sait pas encore où expédier **ses** journaux.

```sqlplus
SQL> ALTER SYSTEM SET log_archive_dest_2 =
  2    'SERVICE=refuge ASYNC VALID_FOR=(ONLINE_LOGFILES,PRIMARY_ROLE) DB_UNIQUE_NAME=ORCL';

System altered.

SQL> INSERT INTO refuge.dons VALUES (9012, 'Cafe des Halles', 25, DATE '2027-01-19');

1 row created.

SQL> COMMIT;

Commit complete.

SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.

SQL> SELECT status, database_mode, archived_seq# AS envoye,
  2         applied_seq# AS applique, gap_status
  3    FROM v$archive_dest_status WHERE dest_id = 2;

STATUS    DATABASE_MODE       ENVOYE   APPLIQUE GAP_STATUS
--------- --------------- ---------- ---------- ------------------------
VALID     MOUNTED-STANDBY         19         19 NO GAP
```

Le don du café des Halles est enregistré, et déjà recopié. Le Refuge n'a été fermé que le temps de quelques commandes. La mémoire est installée, et chacun reprend sa place. Sur `srv-secours` :

```sqlplus
SQL> ALTER DATABASE SWITCHOVER TO orcl;

Database altered.
```

Sur `srv-ora` :

```sqlplus
SQL> ALTER DATABASE OPEN;

Database altered.

SQL> SELECT name, dbid, database_role, open_mode FROM v$database;

NAME            DBID DATABASE_ROLE    OPEN_MODE
--------- ---------- ---------------- --------------------
ORCL      1603570525 PRIMARY          READ WRITE

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3316      34580.5
```

Et de nouveau sur `srv-secours` :

```sqlplus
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

Le café des Halles a donné 25 € pendant que `srv-ora` était en travaux. Son don est bien là.

::: info
Rappelez-vous le `VALID_FOR=(…,PRIMARY_ROLE)`. Les deux bases ont maintenant une destination 2, qui pointe vers l'autre. Seule celle qui est primaire s'en sert, vous n'aurez donc plus jamais à y toucher.
:::

### Les vues de Data Guard

| Vue | À lire sur | La question à laquelle elle répond |
|---|---|---|
| `V$DATABASE` (`DATABASE_ROLE`, `SWITCHOVER_STATUS`) | les deux | Qui suis-je ? Puis-je basculer ? |
| `V$ARCHIVE_DEST_STATUS` | primaire | L'envoi fonctionne-t-il ? Où en est l'autre ? |
| `V$ARCHIVED_LOG` (`APPLIED`) | les deux | Ce journal-là a-t-il été rejoué ? |
| `V$DATAGUARD_STATS` | secours | Combien de retard ai-je ? |
| `V$MANAGED_STANDBY` | secours | Que font les processus `MRP` et `RFS` ? |
| `V$ARCHIVE_GAP` | secours | Me manque-t-il des journaux ? |
| `V$DATAGUARD_STATUS` | les deux | Que s'est-il passé récemment ? |

### Exercice : srv-ora ne répond plus

Il est 15 h. Le club de voile vient de donner 70 €, et une minute plus tard, `srv-ora` s'arrête net. Jouons la scène :

```sqlplus
SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.

SQL> INSERT INTO refuge.dons VALUES (9013, 'Club de voile', 70, DATE '2027-01-19');

1 row created.

SQL> COMMIT;

Commit complete.
```

```sqlplus
SQL> SHUTDOWN ABORT
ORACLE instance shut down.
```

On ne peut plus **échanger** les rôles, puisqu'une des deux bases ne répond plus. Il faut que `srv-secours` **prenne** le rôle. C'est un *failover*, et la commande est `ALTER DATABASE FAILOVER TO secours`.

1. Remettez le Refuge en service sur `srv-secours`.
2. Le don du club de voile est-il là ? Expliquez.
3. `srv-ora` redémarre une heure plus tard. Pourquoi faut-il surtout **ne pas** l'ouvrir ?
4. Faites-en une base de secours, sans la recopier. Indice : `V$DATABASE.STANDBY_BECAME_PRIMARY_SCN` et le chapitre 24.
5. Ramenez tout le monde à sa place.

#### Correction

**1. et 2.** Trois commandes, et le Refuge est ouvert :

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
      3316      34580.5
```

3316 dons, exactement ce que nous avions **avant** le club de voile. Son don manque ! Il se trouvait dans le journal en cours, qui n'était pas encore fermé, donc pas encore envoyé. C'est le prix de `ASYNC` : on perd ce qui n'avait pas encore voyagé.

::: info
Si cette perte est inacceptable, il existe le transport `SYNC` : la primaire n'annonce `Commit complete` qu'une fois le travail reçu en face. On ne perd alors plus rien, mais chaque validation attend un aller-retour sur le réseau.
:::

Le *failover* n'est pas anodin, il a ouvert une nouvelle **incarnation** :

```sqlplus
SQL> SELECT standby_became_primary_scn FROM v$database;

STANDBY_BECAME_PRIMARY_SCN
--------------------------
                   1001357

SQL> SELECT incarnation#, resetlogs_change#, status
  2    FROM v$database_incarnation ORDER BY incarnation# DESC FETCH FIRST 2 ROWS ONLY;

INCARNATION# RESETLOGS_CHANGE# STATUS
------------ ----------------- -------
          10           1001360 CURRENT
           9           1001267 PARENT
```

**3.** `srv-ora` revient à la vie :

```sqlplus
SQL> STARTUP MOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
SQL> SELECT name, dbid, database_role, open_mode FROM v$database;

NAME            DBID DATABASE_ROLE    OPEN_MODE
--------- ---------- ---------------- --------------------
ORCL      1603570525 PRIMARY          MOUNTED
```

Elle ne sait rien de ce qui s'est passé, et se croit toujours primaire. Si nous l'ouvrions, nous aurions **deux Refuges**, chacun recevant des dons que l'autre ignore. On appelle cela un *split-brain*, et personne ne sait recoller les morceaux.

**4.** Les deux bases ont la même histoire jusqu'à l'instant précis où `srv-secours` a pris le pouvoir. Cet instant est un SCN, et il est noté. Il suffit donc de **remonter le temps** jusque-là avec le Flashback, puis de changer de rôle :

```console
oracle@srv-ora:~$ SCN=$(sqlplus -s sys/oracle@secours as sysdba <<'FIN'
SET HEADING OFF PAGESIZE 0
SELECT standby_became_primary_scn FROM v$database;
FIN
)
oracle@srv-ora:~$ echo "retour au SCN $SCN"
retour au SCN                    1001357
oracle@srv-ora:~$ sqlplus -s / as sysdba <<FIN
FLASHBACK DATABASE TO SCN $SCN;
ALTER DATABASE CONVERT TO PHYSICAL STANDBY;
SHUTDOWN IMMEDIATE
STARTUP MOUNT
ALTER DATABASE RECOVER MANAGED STANDBY DATABASE
  DISCONNECT FROM SESSION;
FIN
Flashback complete.

Database altered.

ORA-01109: database not open

Database dismounted.
ORACLE instance shut down.
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.

Database altered.
```

Aucun fichier recopié. Sans le Flashback, activé au chapitre 24, il aurait fallu refaire tout le `DUPLICATE`.

Profitons-en pour ressaisir le don perdu, grâce au reçu papier, et vérifions que les journaux circulent :

```sqlplus
SQL> ALTER SYSTEM SET log_archive_dest_state_2 = ENABLE;

System altered.

SQL> INSERT INTO refuge.dons VALUES (9013, 'Club de voile', 70, DATE '2027-01-19');

1 row created.

SQL> COMMIT;

Commit complete.

SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.

SQL> SELECT status, database_mode, archived_seq# AS envoye,
  2         applied_seq# AS applique, gap_status
  3    FROM v$archive_dest_status WHERE dest_id = 2;

STATUS    DATABASE_MODE       ENVOYE   APPLIQUE GAP_STATUS
--------- --------------- ---------- ---------- ------------------------
VALID     MOUNTED-STANDBY          1          1 NO GAP
```

**5.** Vous connaissez la danse :

```sqlplus
SQL> ALTER DATABASE SWITCHOVER TO orcl;

Database altered.
```

```sqlplus
SQL> ALTER DATABASE OPEN;

Database altered.

SQL> SELECT name, dbid, database_role, open_mode FROM v$database;

NAME            DBID DATABASE_ROLE    OPEN_MODE
--------- ---------- ---------------- --------------------
ORCL      1603570525 PRIMARY          READ WRITE

SQL> SELECT COUNT(*), SUM(montant) FROM refuge.dons;

  COUNT(*) SUM(MONTANT)
---------- ------------
      3317      34650.5
```

```sqlplus
SQL> STARTUP MOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
SQL> ALTER DATABASE FLASHBACK ON;

Database altered.

SQL> ALTER DATABASE RECOVER MANAGED STANDBY DATABASE
  2    DISCONNECT FROM SESSION;

Database altered.
```

J'ai glissé un `ALTER DATABASE FLASHBACK ON` sur la base de secours : la prochaine fois, c'est peut-être elle qui aura besoin de remonter le temps.

Et puisque l'histoire de la base a changé, la règle du chapitre 19 s'applique toujours :

```rman
oracle@srv-ora:~$ rman target /
[... 1 ligne omise ...]

connected to target database: ORCL (DBID=1603570525)

RMAN> BACKUP DATABASE PLUS ARCHIVELOG;
[... 68 lignes omises ...]
Starting Control File and SPFILE Autobackup at 19-JAN-27
piece handle=/sauvegardes/c-1603570525-20270119-0e comment=NONE
Finished Control File and SPFILE Autobackup at 19-JAN-27
```

::: summary
- Une **base de secours** est la même base, même DBID, qui **rejoue en continu** les journaux de la **primaire**.
- On la fabrique avec **`DUPLICATE TARGET DATABASE FOR STANDBY`**. Les deux bases partagent `DB_NAME`, mais pas `DB_UNIQUE_NAME`.
- **`FORCE LOGGING`** est indispensable : ce qui n'est pas dans le journal n'arrive jamais en face.
- `LOG_ARCHIVE_DEST_2='SERVICE=…'` envoie les journaux, `RECOVER MANAGED STANDBY DATABASE DISCONNECT` les applique.
- Un journal manquant est renvoyé automatiquement, **s'il existe encore** : d'où la règle RMAN **`APPLIED ON ALL STANDBY`**.
- **Switchover** : échange prévu, sans perte. **Failover** : prise de pouvoir après une panne, avec une perte possible en `ASYNC`.
- L'ancienne primaire se réintègre par le **Flashback**, et ne doit **jamais** être ouverte telle quelle.
- Une base de secours protège des pannes, **pas des erreurs**. Gardez vos sauvegardes.
:::
