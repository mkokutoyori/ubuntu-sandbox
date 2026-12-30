## Les index et les plans d'exécution

::: info
Nouvelle partie, nouveau départ. Nous reprenons l'hôtel dans son état d'origine : ouvrez le laboratoire `labs/chapitre-17.json` avec le bouton **Import**. Si vous préférez continuer avec votre propre base, tout fonctionnera aussi, aux noms des tablespaces près.
:::

Vous savez maintenir une base debout. On va maintenant s'occuper de sa santé, et la première plainte que vous entendrez tient en deux mots : « C'est lent. »

La tentation est grande d'acheter un plus gros serveur. Avant de sortir le chéquier, allons voir comment Oracle s'y prend pour répondre. Très souvent, il fait exactement ce qu'on lui a demandé, et c'est bien le problème.

### Dix ans de séjours

Il nous faut de la matière. Mme Sapin a retrouvé l'historique complet des séjours, dix années, soixante mille lignes :

```sqlplus
SQL> ALTER DATABASE DATAFILE '/u01/app/oracle/oradata/ORCL/hotel01.dbf'
  2    AUTOEXTEND ON NEXT 10M MAXSIZE 500M;

Database altered.

SQL> CREATE TABLE hotel.sejours (
  2    sejour_id  NUMBER CONSTRAINT sejours_pk PRIMARY KEY,
  3    client_id  NUMBER NOT NULL,
  4    chambre_id NUMBER NOT NULL,
  5    arrivee    DATE NOT NULL,
  6    nuits      NUMBER,
  7    pays       VARCHAR2(20),
  8    remarque   VARCHAR2(80)
  9  );

Table created.

SQL> INSERT INTO hotel.sejours
  2  SELECT LEVEL, MOD(LEVEL * 7919, 5000) + 1, 101 + MOD(LEVEL, 8), DATE '2016-01-01' + MOD(LEVEL, 3600), 1 + MOD(LEVEL, 7),
  3         DECODE(MOD(LEVEL, 10), 0, 'Italie', 1, 'Belgique', 'France'), RPAD('x', 60, 'x')
  4  FROM dual CONNECT BY LEVEL <= 60000;

60000 rows created.

SQL> COMMIT;

Commit complete.

SQL> EXEC DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'SEJOURS')

PL/SQL procedure successfully completed.
```

La première commande autorise le fichier du tablespace à grandir, comme au chapitre 9 : dix ans d'archives n'y tiendraient pas. La dernière, `DBMS_STATS.GATHER_TABLE_STATS`, compte la table pour le compte d'Oracle. Le chapitre suivant lui est entièrement consacré ; pour l'instant, faites-moi confiance.

### Demander à Oracle ce qu'il compte faire

« Donnez-moi tous les séjours du client 1234. » Pour une même question, il existe souvent plusieurs façons de chercher. Le composant qui choisit s'appelle l'**optimiseur** (*optimizer*), et la méthode choisie, le **plan d'exécution** (*execution plan*).

On peut lui demander son plan sans lancer la requête :

```sqlplus
SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT * FROM hotel.sejours WHERE client_id = 1234;

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 1189509357

-----------------------------------------------------------------------------
| Id  | Operation         | Name    | Rows  | Bytes | Cost (%CPU)| Time     |
-----------------------------------------------------------------------------
|   0 | SELECT STATEMENT  |         |    12 |  1104 |   216   (0)| 00:00:01 |
|*  1 |  TABLE ACCESS FULL| SEJOURS |    12 |  1104 |   216   (0)| 00:00:01 |
-----------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   1 - filter("CLIENT_ID"=1234)

13 rows selected.
```

`EXPLAIN PLAN FOR` calcule le plan, `DBMS_XPLAN.DISPLAY` le met en page. Voici comment lire ce tableau :

- chaque ligne est une **opération**. La plus décalée vers la droite s'exécute en premier ;
- `TABLE ACCESS FULL` : la table est lue **en entier**, du premier bloc au dernier ;
- `Rows` : le nombre de lignes qu'Oracle *s'attend* à trouver. Douze ;
- `Cost` : le prix estimé, dans une unité qui n'appartient qu'à lui. Il ne sert qu'à comparer deux plans d'une même requête ;
- en bas, les **prédicats** : `filter` veut dire que chaque ligne a été lue, puis gardée ou jetée.

Autrement dit : pour retrouver douze séjours, Oracle va ouvrir soixante mille fiches. Mesurons le travail réel :

```sqlplus
SQL> SET AUTOTRACE TRACEONLY STATISTICS
SQL> SELECT * FROM hotel.sejours WHERE client_id = 1234;

12 rows selected.

Statistics
----------------------------------------------------------
          0  recursive calls
          0  db block gets
        825  consistent gets
        825  physical reads
          0  redo size
       2017  bytes sent via SQL*Net to client
         71  bytes received via SQL*Net from client
          1  SQL*Net roundtrips to/from client
          0  sorts (memory)
          0  sorts (disk)
         12  rows processed
```

`SET AUTOTRACE TRACEONLY STATISTICS` exécute la requête, cache le résultat et montre l'effort. Le chiffre à regarder est `consistent gets` : le nombre de blocs consultés.

### L'index, ou le répertoire de la réception

Quand un client se présente, Karim n'ouvre pas les huit chambres une à une. Il consulte son registre classé par nom, et y lit un numéro de chambre. Un **index** est exactement cela : une petite structure à part, triée, qui donne pour chaque valeur l'adresse des lignes concernées.

```sqlplus
SQL> CREATE INDEX hotel.sejours_client ON hotel.sejours (client_id);

Index created.
```

Et la même question :

```sqlplus
SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT * FROM hotel.sejours WHERE client_id = 1234;

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 2459716025

------------------------------------------------------------------------------------------------------
| Id  | Operation                           | Name           | Rows  | Bytes | Cost (%CPU)| Time     |
------------------------------------------------------------------------------------------------------
|   0 | SELECT STATEMENT                    |                |    12 |  1104 |    13   (0)| 00:00:01 |
|   1 |  TABLE ACCESS BY INDEX ROWID BATCHED| SEJOURS        |    12 |  1104 |    13   (0)| 00:00:01 |
|*  2 |   INDEX RANGE SCAN                  | SEJOURS_CLIENT |    12 |       |     1   (0)| 00:00:01 |
------------------------------------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   2 - access("CLIENT_ID"=1234)

14 rows selected.
```

Le plan a changé du tout au tout. On le lit de l'intérieur vers l'extérieur :

1. `INDEX RANGE SCAN` : Oracle descend dans l'index `SEJOURS_CLIENT` et y ramasse les entrées du client 1234. Le prédicat n'est plus un `filter`, c'est un `access` : on va **directement** au bon endroit ;
2. `TABLE ACCESS BY INDEX ROWID` : muni des adresses, il va chercher les lignes dans la table. (`BATCHED` signifie qu'il regroupe les visites aux mêmes blocs.)

```sqlplus
SQL> SET AUTOTRACE TRACEONLY STATISTICS
SQL> SELECT * FROM hotel.sejours WHERE client_id = 1234;

12 rows selected.

Statistics
----------------------------------------------------------
          0  recursive calls
          0  db block gets
         14  consistent gets
          0  physical reads
          0  redo size
       2017  bytes sent via SQL*Net to client
         71  bytes received via SQL*Net from client
          1  SQL*Net roundtrips to/from client
          0  sorts (memory)
          0  sorts (disk)
         12  rows processed
```

Comparez les deux nombres de blocs. Même question, même réponse, et une fraction de l'effort. Pour deux personnes, la différence ne se voit pas ; pour deux cents en même temps, c'est la différence entre une base qui respire et une base à genoux.

### L'index que vous aviez déjà

```sqlplus
SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT * FROM hotel.sejours WHERE sejour_id = 42;

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 254684882

------------------------------------------------------------------------------------------
| Id  | Operation                   | Name       | Rows  | Bytes | Cost (%CPU)| Time     |
------------------------------------------------------------------------------------------
|   0 | SELECT STATEMENT            |            |     1 |    92 |     2   (0)| 00:00:01 |
|   1 |  TABLE ACCESS BY INDEX ROWID| SEJOURS    |     1 |    92 |     2   (0)| 00:00:01 |
|*  2 |   INDEX UNIQUE SCAN         | SEJOURS_PK |     1 |       |     1   (0)| 00:00:01 |
------------------------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   2 - access("SEJOUR_ID"=42)

14 rows selected.
```

`INDEX UNIQUE SCAN` sur `SEJOURS_PK` : vous n'avez jamais créé cet index. Oracle l'a fait tout seul pour surveiller la clé primaire. Et comme la valeur est unique, il sait qu'il n'y aura qu'une ligne au plus.

### Quand l'optimiseur boude votre index

::: question
Alors, j'indexe toutes les colonnes ?
:::

Surtout pas ! Essayons avec le pays :

```sqlplus
SQL> CREATE INDEX hotel.sejours_pays ON hotel.sejours (pays);

Index created.

SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT * FROM hotel.sejours WHERE pays = 'France';

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 1189509357

-----------------------------------------------------------------------------
| Id  | Operation         | Name    | Rows  | Bytes | Cost (%CPU)| Time     |
-----------------------------------------------------------------------------
|   0 | SELECT STATEMENT  |         | 20000 |  1797K|   216   (0)| 00:00:01 |
|*  1 |  TABLE ACCESS FULL| SEJOURS | 20000 |  1797K|   216   (0)| 00:00:01 |
-----------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   1 - filter("PAYS"='France')

13 rows selected.
```

L'index existe, il est tout neuf, et Oracle l'ignore. Il a raison : les clients français remplissent l'essentiel de la table. Faire l'aller-retour entre l'index et la table des milliers de fois coûterait bien plus cher que de tout lire d'une traite. Pour appeler huit clients sur dix, on ne cherche pas dans le registre, on fait le tour des étages.

::: remember
Un index est rentable quand il désigne une **petite** partie de la table. Un `TABLE ACCESS FULL` n'est pas une erreur en soi : sur une petite table, ou pour lire presque tout, c'est la meilleure solution.
:::

Deuxième raison de bouder, plus sournoise. On indexe la date d'arrivée, puis on cherche une journée précise :

```sqlplus
SQL> CREATE INDEX hotel.sejours_arrivee ON hotel.sejours (arrivee);

Index created.

SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT * FROM hotel.sejours WHERE TRUNC(arrivee) = DATE '2020-05-01';

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 1189509357

-----------------------------------------------------------------------------
| Id  | Operation         | Name    | Rows  | Bytes | Cost (%CPU)| Time     |
-----------------------------------------------------------------------------
|   0 | SELECT STATEMENT  |         |   600 | 55200 |   216   (0)| 00:00:01 |
|*  1 |  TABLE ACCESS FULL| SEJOURS |   600 | 55200 |   216   (0)| 00:00:01 |
-----------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   1 - filter(TRUNC(INTERNAL_FUNCTION("ARRIVEE"))=TO_DATE(' 2020-05-01
              00:00:00', 'syyyy-mm-dd hh24:mi:ss'))

14 rows selected.
```

Pas d'index ! L'index est trié selon `ARRIVEE`, pas selon `TRUNC(ARRIVEE)`. En enveloppant la colonne dans une fonction, on a demandé une information que le registre ne contient pas. Remarquez aussi l'estimation : 600 lignes, un chiffre au doigt mouillé (un pour cent de la table), car Oracle n'a aucune idée du résultat.

Reformulons en laissant la colonne tranquille :

```sqlplus
SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT * FROM hotel.sejours
  2    WHERE arrivee >= DATE '2020-05-01' AND arrivee < DATE '2020-05-02';

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 1858849128

-------------------------------------------------------------------------------------------------------
| Id  | Operation                           | Name            | Rows  | Bytes | Cost (%CPU)| Time     |
-------------------------------------------------------------------------------------------------------
|   0 | SELECT STATEMENT                    |                 |    33 |  3036 |    36   (0)| 00:00:01 |
|   1 |  TABLE ACCESS BY INDEX ROWID BATCHED| SEJOURS         |    33 |  3036 |    36   (0)| 00:00:01 |
|*  2 |   INDEX RANGE SCAN                  | SEJOURS_ARRIVEE |    33 |       |     2   (0)| 00:00:01 |
-------------------------------------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   2 - access("ARRIVEE">=TO_DATE(' 2020-05-01 00:00:00', 'syyyy-mm-dd
              hh24:mi:ss') AND "ARRIVEE"<TO_DATE(' 2020-05-02 00:00:00', 'syyyy-mm-dd
              hh24:mi:ss'))

16 rows selected.
```

L'index revient, et l'estimation est sérieuse. C'est le conseil le plus rentable de ce chapitre.

::: warning
**Ne transformez jamais la colonne, transformez la valeur.** `WHERE TRUNC(arrivee) = …`, `WHERE prix * 1.1 > 100` ou `WHERE TO_CHAR(client_id) = '42'` rendent l'index inutilisable.
:::

### Encore mieux : ne pas ouvrir la table

```sqlplus
SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT COUNT(*) FROM hotel.sejours WHERE client_id = 1234;

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 2625987586

------------------------------------------------------------------------------------
| Id  | Operation         | Name           | Rows  | Bytes | Cost (%CPU)| Time     |
------------------------------------------------------------------------------------
|   0 | SELECT STATEMENT  |                |     1 |     4 |     1   (0)| 00:00:01 |
|   1 |  SORT AGGREGATE   |                |     1 |     4 |            |          |
|*  2 |   INDEX RANGE SCAN| SEJOURS_CLIENT |    12 |    48 |     1   (0)| 00:00:01 |
------------------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   2 - access("CLIENT_ID"=1234)

14 rows selected.
```

Plus aucune ligne `TABLE ACCESS`. Pour compter, l'index suffit : la réponse est déjà dans le registre. On peut provoquer ce cadeau en indexant plusieurs colonnes ensemble, avec un index **composite** :

```sqlplus
SQL> CREATE INDEX hotel.sejours_client_date ON hotel.sejours (client_id, arrivee);

Index created.

SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT arrivee FROM hotel.sejours WHERE client_id = 1234 ORDER BY arrivee;

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 1298465421

----------------------------------------------------------------------------------------
| Id  | Operation        | Name                | Rows  | Bytes | Cost (%CPU)| Time     |
----------------------------------------------------------------------------------------
|   0 | SELECT STATEMENT |                     |    12 |   144 |     2   (0)| 00:00:01 |
|*  1 |  INDEX RANGE SCAN| SEJOURS_CLIENT_DATE |    12 |   144 |     2   (0)| 00:00:01 |
----------------------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   1 - access("CLIENT_ID"=1234)

13 rows selected.
```

Deux victoires d'un coup. La date se trouve dans l'index, donc on n'ouvre pas la table ; et pour un même client, les dates y sont déjà rangées dans l'ordre : il n'y a pas d'opération `SORT`, malgré le `ORDER BY`.

L'ordre des colonnes compte. Un annuaire trié par nom puis par prénom est parfait pour trouver « Dupin, Anne », et parfait pour trouver tous les Dupin. Pour trouver toutes les Anne, il ne sert à rien.

### Le prix d'un index

Un index accélère les lectures et **ralentit les écritures**, puisque chaque `INSERT` doit aussi mettre à jour le registre. Et il prend de la place. Faisons l'inventaire :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN index_name FORMAT a20
SQL> COLUMN uniqueness FORMAT a10
SQL> SELECT index_name, uniqueness, distinct_keys, leaf_blocks, status, visibility
  2  FROM dba_indexes WHERE owner = 'HOTEL' AND table_name = 'SEJOURS' ORDER BY index_name;

INDEX_NAME           UNIQUENESS DISTINCT_KEYS LEAF_BLOCKS STATUS   VISIBILIT
-------------------- ---------- ------------- ----------- -------- ---------
SEJOURS_ARRIVEE      NONUNIQUE           3600         139 VALID    VISIBLE
SEJOURS_CLIENT       NONUNIQUE           5000         106 VALID    VISIBLE
SEJOURS_CLIENT_DATE  NONUNIQUE          60000         171 VALID    VISIBLE
SEJOURS_PAYS         NONUNIQUE              3         131 VALID    VISIBLE
SEJOURS_PK           UNIQUE             60000         106 VALID    VISIBLE
```

`DISTINCT_KEYS` est le nombre de valeurs différentes : trois pays, cinq mille clients. `LEAF_BLOCKS` est sa taille en blocs. Il y a ici deux candidats au départ : `SEJOURS_PAYS`, dont personne ne se sert, et `SEJOURS_CLIENT`, qui fait double emploi avec l'index composite, dont la première colonne est la même.

Supprimer un index en production fait toujours un peu peur. On peut d'abord le rendre **invisible** : il continue d'être tenu à jour, mais l'optimiseur fait comme s'il n'existait pas.

```sqlplus
SQL> ALTER INDEX hotel.sejours_client INVISIBLE;

Index altered.

SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT * FROM hotel.sejours WHERE client_id = 1234;

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 3809537910

-----------------------------------------------------------------------------------------------------------
| Id  | Operation                           | Name                | Rows  | Bytes | Cost (%CPU)| Time     |
-----------------------------------------------------------------------------------------------------------
|   0 | SELECT STATEMENT                    |                     |    12 |  1104 |    14   (0)| 00:00:01 |
|   1 |  TABLE ACCESS BY INDEX ROWID BATCHED| SEJOURS             |    12 |  1104 |    14   (0)| 00:00:01 |
|*  2 |   INDEX RANGE SCAN                  | SEJOURS_CLIENT_DATE |    12 |       |     2   (0)| 00:00:01 |
-----------------------------------------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   2 - access("CLIENT_ID"=1234)

14 rows selected.
```

L'index composite a pris le relais. Si quelqu'un s'était plaint, un simple `ALTER INDEX … VISIBLE` aurait tout remis en place à la seconde. Personne ne se plaint, donc on fait le ménage :

```sqlplus
SQL> DROP INDEX hotel.sejours_client;

Index dropped.

SQL> DROP INDEX hotel.sejours_pays;

Index dropped.
```

### À vous de jouer

1. Demandez le plan de cette recherche : les séjours de la chambre 103 commençant le 14 juillet 2024. Quel index est utilisé, et que devient la condition sur la chambre ?
2. La réception cherche les clients par leur nom, sans se soucier des majuscules : `WHERE UPPER(nom) = 'DUPIN'`. Nous venons de voir que la fonction gêne l'index. Trouvez la parade. (Indice : rien n'interdit d'indexer la fonction elle-même.)

#### Correction

```sqlplus
SQL> SET LINESIZE 110 PAGESIZE 50
SQL> EXPLAIN PLAN FOR SELECT * FROM hotel.sejours WHERE chambre_id = 103 AND arrivee = DATE '2024-07-14';

Explained.

SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

PLAN_TABLE_OUTPUT
--------------------------------------------------------------------------------------------------------------
Plan hash value: 1858849128

-------------------------------------------------------------------------------------------------------
| Id  | Operation                           | Name            | Rows  | Bytes | Cost (%CPU)| Time     |
-------------------------------------------------------------------------------------------------------
|   0 | SELECT STATEMENT                    |                 |     2 |   184 |    18   (0)| 00:00:01 |
|*  1 |  TABLE ACCESS BY INDEX ROWID BATCHED| SEJOURS         |     2 |   184 |    18   (0)| 00:00:01 |
|*  2 |   INDEX RANGE SCAN                  | SEJOURS_ARRIVEE |    17 |       |     1   (0)| 00:00:01 |
-------------------------------------------------------------------------------------------------------

Predicate Information (identified by operation id):
---------------------------------------------------

   1 - filter("CHAMBRE_ID"=103)
   2 - access("ARRIVEE"=TO_DATE(' 2024-07-14 00:00:00', 'syyyy-mm-dd
              hh24:mi:ss'))

16 rows selected.
```

L'index sur la date fait le tri principal (`access`), et la chambre est vérifiée ensuite, ligne par ligne, dans la table (`filter`). Les deux mots cohabitent dans un même plan, et cette combinaison est très courante.

```sqlplus
SQL> CREATE INDEX hotel.clients_nom ON hotel.clients (UPPER(nom));

Index created.

SQL> BEGIN
  2    DBMS_STATS.GATHER_TABLE_STATS('HOTEL', 'CLIENTS');
  3  END;
  4  /

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN index_name FORMAT a16
SQL> COLUMN index_type FORMAT a24
SQL> COLUMN column_expression FORMAT a16
SQL> SELECT i.index_name, i.index_type, e.column_expression
  2  FROM dba_indexes i JOIN dba_ind_expressions e ON e.index_owner = i.owner AND e.index_name = i.index_name
  3  WHERE i.owner = 'HOTEL' AND i.table_name = 'CLIENTS';

INDEX_NAME       INDEX_TYPE               COLUMN_EXPRESSIO
---------------- ------------------------ ----------------
CLIENTS_NOM      FUNCTION-BASED NORMAL    UPPER("NOM")
```

Un **index de fonction** range les valeurs de `UPPER(nom)`. La recherche insensible à la casse peut désormais s'appuyer dessus. Sur six clients, Oracle ne prendra d'ailleurs pas la peine de l'utiliser : lire un seul bloc est imbattable !

### En résumé

- L'**optimiseur** choisit un **plan d'exécution**. On le consulte avec `EXPLAIN PLAN` et `DBMS_XPLAN.DISPLAY`.
- On lit un plan de l'intérieur vers l'extérieur. `access` : on va droit au but. `filter` : on trie après avoir lu.
- `consistent gets` mesure le vrai travail.
- Un index est rentable quand il désigne peu de lignes.
- Une fonction sur la colonne neutralise l'index ; on transforme la valeur, ou on indexe la fonction.
- Un index composite peut éviter la table et le tri. L'ordre de ses colonnes compte.
- Chaque index ralentit les écritures. `INVISIBLE` permet de tester une suppression sans risque.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| le plan prévu | `EXPLAIN PLAN FOR …`, puis `DBMS_XPLAN.DISPLAY` |
| l'effort réel | `SET AUTOTRACE TRACEONLY STATISTICS` |
| les index d'une table | `DBA_INDEXES`, `DBA_IND_COLUMNS` |
| les expressions indexées | `DBA_IND_EXPRESSIONS` |
