## Les statistiques de l'optimiseur

Au chapitre précédent, l'optimiseur annonçait « environ douze lignes » **avant** d'avoir cherché. Voyance ? Non : il tient des fiches. Combien de lignes dans la table, combien de valeurs différentes dans chaque colonne, la plus petite, la plus grande. On les appelle les **statistiques**.

Quand les fiches sont justes, l'optimiseur est brillant. Quand elles sont fausses, il prend de très mauvaises décisions, avec une parfaite assurance. Comme nous tous.

### Une table que personne n'a comptée

Mme Sapin nous confie les dossiers clients : soixante mille dossiers, dont trente en litige.

```sqlplus
SQL> CREATE TABLE hotel.dossiers (
  2    dossier_id NUMBER CONSTRAINT dossiers_pk PRIMARY KEY,
  3    client_id  NUMBER NOT NULL,
  4    etat       VARCHAR2(10),
  5    remarque   VARCHAR2(80)
  6  );

Table created.

SQL> INSERT INTO hotel.dossiers
  2  SELECT LEVEL, MOD(LEVEL * 7919, 5000) + 1, CASE WHEN LEVEL <= 30 THEN 'LITIGE' ELSE 'CLOS' END, RPAD('x', 60, 'x')
  3  FROM dual CONNECT BY LEVEL <= 60000;

60000 rows created.

SQL> COMMIT;

Commit complete.

SQL> CREATE INDEX hotel.dossiers_etat ON hotel.dossiers (etat);

Index created.
```

Que sait Oracle de cette table ?

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN table_name FORMAT a14
SQL> COLUMN column_name FORMAT a12
SQL> SELECT table_name, num_rows, blocks, last_analyzed, stale_stats
  2  FROM dba_tab_statistics WHERE owner = 'HOTEL' AND table_name = 'DOSSIERS';

TABLE_NAME       NUM_ROWS     BLOCKS LAST_ANAL STALE_S
-------------- ---------- ---------- --------- -------
DOSSIERS
```

Rien. Pas de nombre de lignes, pas de date d'analyse. Que fait alors l'optimiseur ?

```sqlplus
SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT * FROM hotel.dossiers WHERE etat = 'LITIGE';

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 917187630

-----------------------------------------------------------------------------------------------------
| Id  | Operation                           | Name          | Rows  | Bytes | Cost (%CPU)| Time     |
-----------------------------------------------------------------------------------------------------
|   0 | SELECT STATEMENT                    |               |    30 |  2250 |     2   (0)| 00:00:01 |
|   1 |  TABLE ACCESS BY INDEX ROWID BATCHED| DOSSIERS      |    30 |  2250 |     2   (0)| 00:00:01 |
|*  2 |   INDEX RANGE SCAN                  | DOSSIERS_ETAT |    30 |       |     1   (0)| 00:00:01 |
-----------------------------------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   2 - access("ETAT"='LITIGE')

Note
-----
   - dynamic statistics used: dynamic sampling (level=2)

18 rows selected.
```

Lisez la note, tout en bas : `dynamic statistics used`. Faute de fiche, Oracle a fait un petit **sondage** : il a lu un échantillon avant de décider. Et il est tombé juste, trente lignes, par l'index. Bravo ! Seulement, un sondage coûte du temps, il faut le refaire pour chaque nouvelle requête, et rien ne garantit qu'il vise toujours aussi bien.

### Compter pour de bon

Le paquet `DBMS_STATS` établit les fiches. Pour bien voir ce qui se passe, commençons par une collecte volontairement sommaire :

```sqlplus
SQL> BEGIN
  2    DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'DOSSIERS', method_opt => 'FOR ALL COLUMNS SIZE 1');
  3  END;
  4  /

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN table_name FORMAT a14
SQL> COLUMN column_name FORMAT a12
SQL> SELECT table_name, num_rows, blocks, stale_stats
  2  FROM dba_tab_statistics WHERE owner = 'HOTEL' AND table_name = 'DOSSIERS';

TABLE_NAME       NUM_ROWS     BLOCKS STALE_S
-------------- ---------- ---------- -------
DOSSIERS            60000        653 NO

SQL> SELECT column_name, num_distinct, num_nulls, histogram, num_buckets
  2  FROM dba_tab_col_statistics WHERE owner = 'HOTEL' AND table_name = 'DOSSIERS' ORDER BY column_name;

COLUMN_NAME  NUM_DISTINCT  NUM_NULLS HISTOGRAM       NUM_BUCKETS
------------ ------------ ---------- --------------- -----------
CLIENT_ID            5000          0 NONE                      1
DOSSIER_ID          60000          0 NONE                      1
ETAT                    2          0 NONE                      1
REMARQUE                1          0 NONE                      1
```

Cette fois, Oracle connaît la table (60 000 lignes) et chaque colonne. La colonne `ETAT` a **deux** valeurs différentes. Et maintenant, le même plan que tout à l'heure :

```sqlplus
SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT * FROM hotel.dossiers WHERE etat = 'LITIGE';

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 14221250

------------------------------------------------------------------------------
| Id  | Operation         | Name     | Rows  | Bytes | Cost (%CPU)| Time     |
------------------------------------------------------------------------------
|   0 | SELECT STATEMENT  |          | 30000 |  2197K|   179   (0)| 00:00:01 |
|*  1 |  TABLE ACCESS FULL| DOSSIERS | 30000 |  2197K|   179   (0)| 00:00:01 |
------------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   1 - filter("ETAT"='LITIGE')

13 rows selected.
```

Aïe ! C'est pire qu'avant. Lecture complète, et 30 000 lignes attendues. Il n'y en a que trente !

::: question
Il a compté la table entière et il se trompe d'un facteur mille ?
:::

Il a fait une division : 60 000 lignes, deux états, donc 30 000 lignes par état. Sans autre information, il suppose que les valeurs sont **réparties également**. Autant déduire de « l'hôtel accueille des chats et des humains » que la moitié des clients a des moustaches.

### L'histogramme

Le remède est de lui donner la répartition réelle, valeur par valeur. C'est un **histogramme** :

```sqlplus
SQL> BEGIN
  2    DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'DOSSIERS', method_opt => 'FOR COLUMNS etat SIZE 254');
  3  END;
  4  /

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN table_name FORMAT a14
SQL> COLUMN column_name FORMAT a12
SQL> SELECT column_name, num_distinct, histogram, num_buckets
  2  FROM dba_tab_col_statistics WHERE owner = 'HOTEL' AND table_name = 'DOSSIERS' AND column_name = 'ETAT';

COLUMN_NAME  NUM_DISTINCT HISTOGRAM       NUM_BUCKETS
------------ ------------ --------------- -----------
ETAT                    2 FREQUENCY                 2
```

`FREQUENCY`, avec deux barres : une pour `CLOS`, l'autre pour `LITIGE`. Dans le paramètre `method_opt`, `SIZE` donne le nombre maximum de barres ; `SIZE 1`, tout à l'heure, signifiait « pas d'histogramme ».

```sqlplus
SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT * FROM hotel.dossiers WHERE etat = 'LITIGE';

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 917187630

-----------------------------------------------------------------------------------------------------
| Id  | Operation                           | Name          | Rows  | Bytes | Cost (%CPU)| Time     |
-----------------------------------------------------------------------------------------------------
|   0 | SELECT STATEMENT                    |               |    30 |  2250 |     2   (0)| 00:00:01 |
|   1 |  TABLE ACCESS BY INDEX ROWID BATCHED| DOSSIERS      |    30 |  2250 |     2   (0)| 00:00:01 |
|*  2 |   INDEX RANGE SCAN                  | DOSSIERS_ETAT |    30 |       |     1   (0)| 00:00:01 |
-----------------------------------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   2 - access("ETAT"='LITIGE')

14 rows selected.
```

Trente lignes, et l'index est de retour.

::: info
D'ordinaire, on ne règle rien de tout cela. Par défaut (`FOR ALL COLUMNS SIZE AUTO`), Oracle regarde quelles colonnes apparaissent dans vos `WHERE` et construit un histogramme là où la répartition est inégale. Il lui faut donc avoir déjà vu passer des requêtes : une base toute neuve se trompe plus qu'une base qui a vécu.
:::

### Des fiches qui vieillissent

La table continue de vivre. Dix mille dossiers arrivent d'un coup :

```sqlplus
SQL> INSERT INTO hotel.dossiers
  2  SELECT 60000 + LEVEL, 1, 'CLOS', 'reprise' FROM dual CONNECT BY LEVEL <= 10000;

10000 rows created.

SQL> COMMIT;

Commit complete.

SQL> EXEC DBMS_STATS.FLUSH_DATABASE_MONITORING_INFO

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN table_name FORMAT a14
SQL> COLUMN column_name FORMAT a12
SQL> SELECT inserts, updates, deletes FROM dba_tab_modifications
  2  WHERE table_owner = 'HOTEL' AND table_name = 'DOSSIERS';

   INSERTS    UPDATES    DELETES
---------- ---------- ----------
     10000          0          0

SQL> SELECT num_rows, stale_stats FROM dba_tab_statistics
  2  WHERE owner = 'HOTEL' AND table_name = 'DOSSIERS';

  NUM_ROWS STALE_S
---------- -------
     60000 YES
```

Oracle compte discrètement les changements dans `DBA_TAB_MODIFICATIONS`. (`FLUSH_DATABASE_MONITORING_INFO` le force à publier son compteur tout de suite, au lieu d'attendre.) Et comme plus de dix pour cent des lignes ont bougé, la colonne `STALE_STATS` passe à `YES` : la fiche est **périmée**.

On la refait :

```sqlplus
SQL> EXEC DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'DOSSIERS')

PL/SQL procedure successfully completed.

SQL> SELECT num_rows, stale_stats FROM dba_tab_statistics
  2  WHERE owner = 'HOTEL' AND table_name = 'DOSSIERS';

  NUM_ROWS STALE_S
---------- -------
     70000 NO
```

::: remember
Vous n'avez pas à le faire tous les jours : c'est la tâche `auto optimizer stats collection` du chapitre 15. Chaque nuit, elle s'occupe des tables sans statistiques et des tables périmées. Votre rôle est d'intervenir **juste après un gros chargement**, sans attendre la nuit.
:::

### Combien de temps cela prend-il ?

Compter soixante mille lignes est une affaire de secondes. Compter deux milliards de lignes, beaucoup moins. Faut-il tout lire ?

Laissez Oracle décider. Par défaut, le paramètre `estimate_percent` vaut `AUTO_SAMPLE_SIZE`, et le résultat est à la fois rapide et très proche de la vérité. Vous croiserez de vieux scripts qui imposent `estimate_percent => 10`, « pour aller plus vite ». C'était un bon conseil il y a vingt ans. Aujourd'hui, on y perd en précision, et l'on n'y gagne même plus de temps.

::: question
Et si la nouvelle fiche donne de plus mauvais plans que l'ancienne ?
:::

Cela arrive. Une requête rapide depuis des mois devient lente un matin, sans que personne n'ait rien changé… sauf la collecte de la nuit. Oracle garde donc les anciennes fiches pendant trente et un jours, et sait les remettre en place :

```
SQL> EXEC DBMS_STATS.RESTORE_TABLE_STATS('HOTEL', 'DOSSIERS', SYSTIMESTAMP - 1)
```

« Rends-moi la fiche de `DOSSIERS` telle qu'elle était hier, à la même heure. » C'est un pansement, pas un traitement : il vous rend une matinée tranquille pour comprendre ce qui a changé dans les données. Retenez surtout le réflexe. Devant une requête subitement lente, regardez `LAST_ANALYZED` avant de regarder le code.

### Interdire d'y toucher

Certaines tables sont pleines le jour et vides la nuit. La collecte nocturne noterait consciencieusement « zéro ligne », et la journée du lendemain serait un enfer. On collecte donc une bonne fois, en pleine journée, et on **verrouille** la fiche :

```sqlplus
SQL> EXEC DBMS_STATS.LOCK_TABLE_STATS('HOTEL', 'DOSSIERS')

PL/SQL procedure successfully completed.

SQL> EXEC DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'DOSSIERS')
BEGIN DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'DOSSIERS'); END;

*
ERROR at line 1:
ORA-20005: object statistics are locked (stattype = ALL)
ORA-06512: at "SYS.DBMS_STATS", line 40751
ORA-06512: at "SYS.DBMS_STATS", line 40035
ORA-06512: at "SYS.DBMS_STATS", line 9393
ORA-06512: at "SYS.DBMS_STATS", line 10317
ORA-06512: at "SYS.DBMS_STATS", line 39324
ORA-06512: at "SYS.DBMS_STATS", line 40183
ORA-06512: at "SYS.DBMS_STATS", line 40732
ORA-06512: at line 1

SQL> EXEC DBMS_STATS.UNLOCK_TABLE_STATS('HOTEL', 'DOSSIERS')

PL/SQL procedure successfully completed.
```

`ORA-20005` : la collecte est refusée, exactement ce que l'on voulait.

### L'estimation face à la réalité

Un plan annonce des lignes. La table, elle, les contient. Rien ne vous empêche de comparer :

```sqlplus
SQL> SELECT COUNT(*) FROM hotel.dossiers WHERE etat = 'LITIGE';

  COUNT(*)
----------
        30
```

Trente. Avec l'histogramme, l'optimiseur disait la même chose ; sans lui, il en promettait trente mille. Cet écart-là est la question à poser devant **tout** plan surprenant : combien de lignes croyait-il trouver, et combien y en a-t-il ?

Sur une requête à dix tables, compter à la main devient pénible. Oracle peut noter lui-même, pendant l'exécution, ce qu'il trouve à chaque étape. On ajoute une petite consigne dans la requête, puis on demande le rapport :

```
SQL> SELECT /*+ GATHER_PLAN_STATISTICS */ COUNT(*) FROM hotel.dossiers WHERE etat = 'LITIGE';
SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR(format => 'ALLSTATS LAST'));
```

Le commentaire `/*+ … */` est une **directive** (*hint*), une consigne glissée à l'optimiseur. Le rapport ajoute au plan deux colonnes précieuses : `E-Rows`, le nombre de lignes **estimé**, et `A-Rows`, le nombre **réel** (*actual*).

::: info
Notre laboratoire ne connaît pas encore `DISPLAY_CURSOR`. Gardez ces deux lignes pour une vraie base : c'est l'outil que vous utiliserez le plus souvent.
:::

::: remember
Quand un plan est mauvais, cherchez la première ligne où `E-Rows` et `A-Rows` diffèrent beaucoup. C'est là que l'optimiseur a perdu le fil, et presque toujours, c'est une histoire de statistiques.
:::

### À vous de jouer

Dressez la liste des tables de `HOTEL` dont les statistiques manquent ou sont périmées, puis remettez-les toutes à jour en **une seule** commande. (Indice : `GATHER_SCHEMA_STATS` accepte un paramètre `options`.)

#### Correction

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN table_name FORMAT a14
SQL> COLUMN column_name FORMAT a12
SQL> SELECT table_name, num_rows, last_analyzed, stale_stats FROM dba_tab_statistics
  2  WHERE owner = 'HOTEL' AND (stale_stats = 'YES' OR last_analyzed IS NULL) ORDER BY table_name;

TABLE_NAME       NUM_ROWS LAST_ANAL STALE_S
-------------- ---------- --------- -------
CHAMBRES
EMPLOYES
FACTURES
RESERVATIONS

SQL> EXEC DBMS_STATS.GATHER_SCHEMA_STATS('HOTEL', options => 'GATHER AUTO')

PL/SQL procedure successfully completed.

SQL> SELECT COUNT(*) AS restantes FROM dba_tab_statistics
  2  WHERE owner = 'HOTEL' AND (stale_stats = 'YES' OR last_analyzed IS NULL);

 RESTANTES
----------
         0
```

`GATHER AUTO` ne traite que ce qui en a besoin. Sur une grosse base, c'est la différence entre trois minutes et trois heures.

### En résumé

- L'optimiseur décide d'après des **statistiques**, établies par `DBMS_STATS`.
- Sans statistiques, il fait un sondage. Avec de mauvaises, il se trompe avec aplomb.
- Il suppose les valeurs également réparties, sauf si un **histogramme** lui dit le contraire.
- Au-delà de dix pour cent de changements, la fiche est `STALE`. La nuit, Oracle s'en occupe ; après un gros chargement, c'est à vous.
- `E-Rows` contre `A-Rows` : l'écart désigne le coupable.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| l'âge et l'état des statistiques | `DBA_TAB_STATISTICS` |
| la fiche de chaque colonne | `DBA_TAB_COL_STATISTICS` |
| ce qui a changé depuis | `DBA_TAB_MODIFICATIONS` |
| l'estimation face au réel | `DBMS_XPLAN.DISPLAY_CURSOR(format => 'ALLSTATS LAST')` |
