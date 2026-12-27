## TP : la base est lente

Lundi, 9 h 20. Karim, de la réception, pose son front sur le comptoir. « L'écran des demandes clients. Avant, c'était instantané. Depuis ce matin, j'ai le temps de faire un café entre deux clients. »

Puis il ajoute la phrase la plus précieuse de la matinée : « Vendredi, ça marchait. »

À vous. Ce TP réutilise toute la partie 3, et un peu de la partie 2. Je vous donne la situation, les questions, puis une correction complète.

### Le décor

Tapez ce script sans trop le regarder. Il reconstitue l'état dans lequel nous trouvons la base, bêtises comprises :

```sqlplus
SQL> CREATE TABLE hotel.demandes (
  2    demande_id NUMBER CONSTRAINT demandes_pk PRIMARY KEY,
  3    client_id  NUMBER NOT NULL,
  4    etat       VARCHAR2(10),
  5    texte      VARCHAR2(80)
  6  );

Table created.

SQL> CREATE INDEX hotel.demandes_client ON hotel.demandes (client_id);

Index created.

SQL> CREATE INDEX hotel.demandes_etat ON hotel.demandes (etat);

Index created.

SQL> EXEC DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'DEMANDES')

PL/SQL procedure successfully completed.

SQL> EXEC DBMS_STATS.LOCK_TABLE_STATS('HOTEL', 'DEMANDES')

PL/SQL procedure successfully completed.

SQL> INSERT INTO hotel.demandes
  2  SELECT LEVEL, MOD(LEVEL * 7919, 5000) + 1, CASE WHEN LEVEL <= 59960 THEN 'TRAITEE' ELSE 'A TRAITER' END, RPAD('x', 60, 'x')
  3  FROM dual CONNECT BY LEVEL <= 60000;

60000 rows created.

SQL> COMMIT;

Commit complete.

SQL> ALTER TABLE hotel.demandes MOVE;

Table altered.
```

::: info
Si vous avez lu le script malgré tout, vous avez peut-être déjà deviné. Ce n'est pas tricher : sur une vraie base aussi, la première question à poser est « qu'est-ce qui a changé ? ».
:::

Et voici l'écran de Karim. À chaque client, il lance deux requêtes : les demandes de ce client, puis toutes celles qui restent à traiter. Simulons une centaine de clients :

```sqlplus
SQL> DECLARE
  2    combien NUMBER;
  3  BEGIN
  4    FOR appel IN 1 .. 100 LOOP
  5      SELECT COUNT(texte) INTO combien FROM hotel.demandes WHERE client_id = appel;
  6      SELECT COUNT(texte) INTO combien FROM hotel.demandes WHERE etat = 'A TRAITER';
  7    END LOOP;
  8  END;
  9  /

PL/SQL procedure successfully completed.
```

### Votre mission

1. Écarter les fausses pistes : la machine, les blocages, les objets invalides.
2. Trouver les ordres SQL coupables, et **noter leur coût** avant de toucher à quoi que ce soit.
3. Comprendre pourquoi ils coûtent si cher.
4. Réparer. Attention, il y a **deux** problèmes, et le second se cache derrière le premier.
5. Prouver, chiffres à l'appui, que c'est réparé.

Une seule interdiction : pas de « j'ai redémarré, on va bien voir ». Redémarrer effacerait les compteurs de `V$SQL`, c'est-à-dire les empreintes.

Je vous laisse. Prenez une demi-heure, vraiment, avant de lire la suite.

::: question
Je ne sais pas par où commencer…
:::

Alors un indice par question. Pour la 1, relisez le rapport du TP précédent. Pour la 2, la vue sans licence du chapitre 19. Pour la 3, un plan d'exécution, puis l'état des index. Pour la 4, demandez-vous si l'optimiseur *sait* combien de lignes contient la table.

### Correction

#### 1. Écarter les fausses pistes

La machine d'abord :

```console
oracle@srv-ora:~$ uptime
 08:08:18 up 3 min,  1 user,  load average: 0.00, 0.00, 0.00
oracle@srv-ora:~$ df -h /u01
Filesystem      Size  Used Avail Use% Mounted on
/dev/sdb1       100G  2.0G   99G   2% /u01
```

Le `load average` est le nombre moyen de programmes qui veulent travailler, sur une, cinq et quinze minutes. Rien d'alarmant, et le disque a de la place. Au tour de la base :

```sqlplus
SQL> SELECT COUNT(*) AS sessions_bloquees FROM v$session WHERE blocking_session IS NOT NULL;

SESSIONS_BLOQUEES
-----------------
                0

SQL> SELECT COUNT(*) AS objets_invalides FROM dba_objects WHERE owner = 'HOTEL' AND status = 'INVALID';

OBJETS_INVALIDES
----------------
               0
```

Personne n'attend une clé, rien n'est cassé. Trois minutes de travail, et nous savons déjà **ce que ce n'est pas**. Ces trois minutes sont toujours rentables : elles vous évitent de passer la matinée à régler un problème qui n'existe pas.

#### 2. Les coupables, et leur prix

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN debut FORMAT a52
SQL> SELECT executions AS fois, buffer_gets AS blocs, ROUND(buffer_gets / executions) AS par_fois, SUBSTR(sql_text, 1, 52) AS debut
  2  FROM v$sql WHERE sql_text LIKE 'SELECT COUNT(TEXTE)%HOTEL.DEMANDES%' ORDER BY buffer_gets DESC;

      FOIS      BLOCS   PAR_FOIS DEBUT
---------- ---------- ---------- ----------------------------------------------------
       100      70900        709 SELECT COUNT(TEXTE) FROM HOTEL.DEMANDES WHERE CLIENT
       100      70900        709 SELECT COUNT(TEXTE) FROM HOTEL.DEMANDES WHERE ETAT =
```

Les deux requêtes de l'écran, cent exécutions chacune, plusieurs centaines de blocs **à chaque fois**. Pour compter douze lignes ou quarante ! Recopiez les chiffres de la colonne `PAR_FOIS` quelque part. Sans eux, vous ne pourrez rien prouver tout à l'heure.

#### 3. Pourquoi ?

```sqlplus
SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT COUNT(texte) FROM hotel.demandes WHERE client_id = 1234;

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 1295988729

-----------------------------------------------------------------------
| Id  | Operation          | Name     | Rows  | Cost (%CPU)| Time     |
-----------------------------------------------------------------------
|   0 | SELECT STATEMENT   |          |     1 |     2   (0)| 00:00:01 |
|   1 |  SORT AGGREGATE    |          |     1 |            |          |
|*  2 |   TABLE ACCESS FULL| DEMANDES |     1 |     2   (0)| 00:00:01 |
-----------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   2 - filter("CLIENT_ID"=1234)

14 rows selected.
```

Deux choses doivent vous faire lever un sourcil :

- `TABLE ACCESS FULL`, alors que le script a créé un index sur `CLIENT_ID` ;
- `Rows : 1` et un coût de 2, pour une table de soixante mille lignes. Oracle croit la table minuscule.

Commençons par l'index. Existe-t-il encore ?

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN index_name FORMAT a20
SQL> SELECT index_name, status, visibility FROM dba_indexes
  2  WHERE owner = 'HOTEL' AND table_name = 'DEMANDES' ORDER BY index_name;

INDEX_NAME           STATUS   VISIBILIT
-------------------- -------- ---------
DEMANDES_CLIENT      UNUSABLE VISIBLE
DEMANDES_ETAT        UNUSABLE VISIBLE
DEMANDES_PK          UNUSABLE VISIBLE
```

`UNUSABLE`. Inutilisable, tous les trois. L'explication se trouve à la dernière ligne du décor : `ALTER TABLE … MOVE`. Quelqu'un a déplacé la table pendant le week-end, sans doute pour récupérer de la place, comme au chapitre 10. Les lignes ont changé d'adresse, et les index pointent vers les anciennes. Oracle les met donc de côté.

::: question
Pourquoi personne n'a-t-il vu d'erreur ?
:::

Parce qu'un `SELECT` sait s'en passer : il lit la table entière, et ne dit rien. Une écriture, elle, ne peut pas :

```sqlplus
SQL> INSERT INTO hotel.demandes VALUES (70000, 1, 'A TRAITER', 'Un oreiller de plus');
INSERT INTO hotel.demandes VALUES (70000, 1, 'A TRAITER', 'Un oreiller de plus')
*
ERROR at line 1:
ORA-01502: index 'HOTEL.DEMANDES_PK' or partition of such index is in unusable
state
```

Avec un index unique hors service, Oracle ne peut plus vérifier les doublons. Il refuse. Le premier client à demander un oreiller aurait donc transformé la lenteur en panne.

#### 4. Réparer, premier problème

```sqlplus
SQL> ALTER INDEX hotel.demandes_pk REBUILD;

Index altered.

SQL> ALTER INDEX hotel.demandes_client REBUILD;

Index altered.

SQL> ALTER INDEX hotel.demandes_etat REBUILD;

Index altered.
```

::: remember
Après un `ALTER TABLE … MOVE`, on reconstruit **toujours** les index. Depuis Oracle 12.2, `ALTER TABLE … MOVE ONLINE` les maintient tout seul : c'est la forme à préférer.
:::

On pourrait s'arrêter là, l'écran serait déjà plus rapide. Mais le second indice est toujours là : pourquoi l'optimiseur attendait-il **une** ligne ?

#### 4 bis. Le problème qui se cachait derrière

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> SELECT num_rows, last_analyzed, stattype_locked, stale_stats FROM dba_tab_statistics
  2  WHERE owner = 'HOTEL' AND table_name = 'DEMANDES';

  NUM_ROWS LAST_ANAL STATT STALE_S
---------- --------- ----- -------
         0 28-DEC-26 ALL   YES
```

Tout est dit en une ligne. La fiche annonce **zéro** ligne : elle a été établie avant le remplissage. Elle est périmée (`YES`), donc la collecte de nuit aurait dû s'en charger. Elle ne l'a pas fait, parce que les statistiques sont **verrouillées** (`ALL`).

Quelqu'un a voulu bien faire, en appliquant le conseil du chapitre 18 au mauvais moment : il a verrouillé la fiche d'une table vide.

```sqlplus
SQL> EXEC DBMS_STATS.UNLOCK_TABLE_STATS('HOTEL', 'DEMANDES')

PL/SQL procedure successfully completed.

SQL> EXEC DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'DEMANDES')

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN column_name FORMAT a12
SQL> SELECT column_name, num_distinct, histogram FROM dba_tab_col_statistics
  2  WHERE owner = 'HOTEL' AND table_name = 'DEMANDES' ORDER BY column_name;

COLUMN_NAME  NUM_DISTINCT HISTOGRAM
------------ ------------ ---------------
CLIENT_ID            5000 NONE
DEMANDE_ID          60000 NONE
ETAT                    2 FREQUENCY
TEXTE                   1 NONE
```

La colonne `ETAT` a reçu un histogramme, sans que nous l'ayons demandé. Oracle avait noté qu'elle servait dans des `WHERE`, et que ses deux valeurs n'étaient pas du tout équilibrées.

```sqlplus
SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT COUNT(texte) FROM hotel.demandes WHERE client_id = 1234;

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 1306107723

--------------------------------------------------------------------------------------------------------
| Id  | Operation                            | Name            | Rows  | Bytes | Cost (%CPU)| Time     |
--------------------------------------------------------------------------------------------------------
|   0 | SELECT STATEMENT                     |                 |     1 |    65 |    13   (0)| 00:00:01 |
|   1 |  SORT AGGREGATE                      |                 |     1 |    65 |            |          |
|   2 |   TABLE ACCESS BY INDEX ROWID BATCHED| DEMANDES        |    12 |   780 |    13   (0)| 00:00:01 |
|*  3 |    INDEX RANGE SCAN                  | DEMANDES_CLIENT |    12 |       |     1   (0)| 00:00:01 |
--------------------------------------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   3 - access("CLIENT_ID"=1234)

15 rows selected.
```

Un index, et douze lignes attendues. L'optimiseur a enfin les pieds sur terre.

::: question
L'index aurait suffi. Pourquoi s'embêter avec les statistiques ?
:::

Parce qu'aujourd'hui, l'optimiseur a choisi juste **par chance**. Il croit la table vide. Demain, dans une requête qui la croise avec une autre, il la lira en premier, des milliers de fois, en pensant qu'elle ne coûte rien. Une fiche fausse est une panne qui attend son heure.

#### 5. Prouver

Même écran, mêmes cent clients :

```sqlplus
SQL> DECLARE
  2    combien NUMBER;
  3  BEGIN
  4    FOR appel IN 1 .. 100 LOOP
  5      SELECT COUNT(texte) INTO combien FROM hotel.demandes WHERE client_id = appel;
  6      SELECT COUNT(texte) INTO combien FROM hotel.demandes WHERE etat = 'A TRAITER';
  7    END LOOP;
  8  END;
  9  /

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN debut FORMAT a52
SQL> SELECT executions AS fois, buffer_gets AS blocs, ROUND(buffer_gets / executions) AS par_fois, SUBSTR(sql_text, 1, 52) AS debut
  2  FROM v$sql WHERE sql_text LIKE 'SELECT COUNT(TEXTE)%HOTEL.DEMANDES%' ORDER BY buffer_gets DESC;

      FOIS      BLOCS   PAR_FOIS DEBUT
---------- ---------- ---------- ----------------------------------------------------
       100       1400         14 SELECT COUNT(TEXTE) FROM HOTEL.DEMANDES WHERE CLIENT
       100        300          3 SELECT COUNT(TEXTE) FROM HOTEL.DEMANDES WHERE ETAT =
```

Comparez `PAR_FOIS` avec vos notes. Plusieurs centaines de blocs avant, une poignée maintenant. Vous n'avez pas changé une ligne de l'application, pas ajouté un gramme de mémoire. Karim devra trouver une autre excuse pour ses cafés.

::: info
Les compteurs sont repartis de zéro, et c'est heureux pour la comparaison : reconstruire un index modifie la structure de la table. Oracle a jeté les anciens plans, puis préparé les deux ordres à nouveau.
:::

### Le compte rendu

Le travail n'est fini que lorsqu'il est écrit. Voici ce que Mme Sapin a reçu, et rien de plus :

| | |
|---|---|
| **Symptôme** | écran des demandes très lent depuis lundi matin |
| **Cause** | table déplacée pendant le week-end, index non reconstruits |
| **Aggravant** | statistiques verrouillées sur une table vide |
| **Correction** | trois index reconstruits, statistiques refaites et déverrouillées |
| **Preuve** | des centaines de blocs lus par requête avant, une douzaine après |
| **Pour l'avenir** | vérifier `DBA_INDEXES.STATUS` après chaque déplacement |

La dernière ligne est la plus importante. Et vous savez l'automatiser : un job du planificateur, chaque matin, qui compte les index `UNUSABLE`.

### En résumé

- Demandez toujours **ce qui a changé**, et depuis quand.
- Éliminez vite les fausses pistes : machine, blocages, objets invalides.
- **Mesurez avant** de corriger. Sans « avant », pas de preuve.
- Un plan surprenant a une cause : un index absent ou `UNUSABLE`, ou des statistiques fausses.
- Une cause trouvée n'est pas forcément la seule. Vérifiez que tout s'explique.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les ordres coûteux | `V$SQL` (`BUFFER_GETS / EXECUTIONS`) |
| un index hors service | `DBA_INDEXES.STATUS` |
| des statistiques fausses ou verrouillées | `DBA_TAB_STATISTICS` |
| le plan choisi | `EXPLAIN PLAN`, `DBMS_XPLAN` |

La partie 3 s'achève. Votre base est debout, elle est entretenue, elle est rapide. Il lui reste un défaut : elle fait confiance à tout le monde. Au chapitre suivant, on change de regard, et on s'assoit à la place du voleur.
