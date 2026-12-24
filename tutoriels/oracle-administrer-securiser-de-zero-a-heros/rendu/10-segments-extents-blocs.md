## Segments, extents et blocs

Le serrurier est passé. Toutes les portes de service s'ouvrent désormais avec un badge, et chaque « bip » doit être consigné dans la base. Il promet « deux ou trois lignes par jour ». Vous, vous avez déjà rencontré des serruriers optimistes, et vous préférez savoir combien de place prend **vraiment** une table.

Au chapitre précédent, un pense-bête de vingt caractères réservait 64 Ko. Il est temps d'expliquer ce mystère, et d'en résoudre un second, plus surprenant : pourquoi une table vidée à 97 % reste aussi grosse et aussi lente qu'avant.

### Trois poupées russes

Oracle ne distribue pas la place octet par octet. Il la range dans trois emballages, l'un dans l'autre :

- le **bloc** est le plus petit : 8 Ko chez nous. C'est l'unité de lecture. Pour vous montrer une seule ligne, Oracle lit tout le bloc qui la contient ;
- l'**extent** est un paquet de blocs qui se suivent. C'est l'unité de distribution : une table qui a besoin de place reçoit un extent entier ;
- le **segment** est l'ensemble des extents d'un même objet. Une table a son segment, un index a le sien.

À l'hôtel, le bloc est un carton, l'extent une palette de cartons, et le segment toutes les palettes qui portent l'étiquette « linge ». Quand la lingère manque de place, on ne lui donne pas un carton : on lui livre une palette. Tant pis si elle n'y met qu'une serviette.

::: remember
**Bloc** : on lit. **Extent** : on distribue. **Segment** : tout ce qui appartient à un objet. Et le segment, lui, habite dans un tablespace.
:::

La taille du bloc se choisit à la création de la base, une fois pour toutes :

```sqlplus
SQL> SHOW PARAMETER db_block_size

NAME                                 TYPE        VALUE
------------------------------------ ----------- ------------------------------
db_block_size                        integer     8192
```

8192 octets, c'est la valeur habituelle. Voyons maintenant tous les segments de l'hôtel :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN owner FORMAT a8
SQL> COLUMN segment_name FORMAT a16
SQL> COLUMN segment_type FORMAT a12
SQL> COLUMN tablespace_name FORMAT a14
SQL> SELECT segment_name, segment_type, tablespace_name, extents, blocks, bytes/1024 AS ko
  2  FROM dba_segments WHERE owner = 'HOTEL' ORDER BY segment_type DESC, segment_name;

SEGMENT_NAME     SEGMENT_TYPE TABLESPACE_NAM    EXTENTS     BLOCKS         KO
---------------- ------------ -------------- ---------- ---------- ----------
CHAMBRES         TABLE        HOTEL_DATA              1          8         64
CLIENTS          TABLE        HOTEL_DATA              1          8         64
EMPLOYES         TABLE        HOTEL_DATA              1          8         64
FACTURES         TABLE        HOTEL_FACTURES          1          8         64
RESERVATIONS     TABLE        HOTEL_DATA              1          8         64
SYS_C010043      INDEX        HOTEL_DATA              1          8         64
SYS_C010045      INDEX        HOTEL_DATA              1          8         64
SYS_C010050      INDEX        HOTEL_DATA              1          8         64
SYS_C010056      INDEX        HOTEL_DATA              1          8         64
SYS_C010061      INDEX        HOTEL_DATA              1          8         64

10 rows selected.
```

Prenez `CHAMBRES` : 1 extent, 8 blocs, 64 Ko. Pour huit chambres ! Voilà l'explication du pense-bête : la première livraison est toujours une palette de 8 blocs, et 8 × 8 Ko = 64 Ko. Une ligne ou cinq cents lignes, c'est le même prix.

Les segments de type `INDEX` ont des noms peu engageants, comme `SYS_C010…`. Personne ne les a créés à la main : Oracle en fabrique un pour chaque clé primaire, afin de vérifier les doublons sans relire toute la table.

### Regarder une table grossir

Créons le journal des badges et regardons aussitôt son segment :

```sqlplus
SQL> CREATE TABLE hotel.passages (
  2    passage_id NUMBER,
  3    porte      VARCHAR2(12),
  4    badge      NUMBER,
  5    instant    DATE,
  6    note       VARCHAR2(60)
  7  ) TABLESPACE hotel_data;

Table created.

SQL> SELECT segment_name, extents, blocks FROM dba_segments WHERE owner = 'HOTEL' AND segment_name = 'PASSAGES';

no rows selected
```

`no rows selected` : la table existe, mais elle n'a pas de segment. Nous l'avions croisée au chapitre 9, cette paresse bien organisée : la première palette n'arrive qu'avec la première ligne.

Le serrurier avait dit deux ou trois lignes par jour. Mettons-en trente mille, pour voir venir :

```sqlplus
SQL> INSERT INTO hotel.passages
  2  SELECT LEVEL, 'PORTE ' || MOD(LEVEL, 8), MOD(LEVEL, 40), DATE '2026-12-01' + LEVEL/1440, RPAD('passage', 50, '.')
  3  FROM dual CONNECT BY LEVEL <= 30000;

30000 rows created.

SQL> COMMIT;

Commit complete.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN owner FORMAT a8
SQL> COLUMN segment_name FORMAT a16
SQL> COLUMN segment_type FORMAT a12
SQL> COLUMN tablespace_name FORMAT a14
SQL> SELECT segment_name, extents, blocks, bytes/1024 AS ko
  2  FROM dba_segments WHERE owner = 'HOTEL' AND segment_name = 'PASSAGES';

SEGMENT_NAME        EXTENTS     BLOCKS         KO
---------------- ---------- ---------- ----------
PASSAGES                 18        384       3072
```

::: info
`SELECT LEVEL … FROM dual CONNECT BY LEVEL <= 30000` est une petite astuce d'Oracle pour fabriquer autant de lignes qu'on veut à partir de rien. Très commode pour les essais, et parfaitement inutile dans la vraie vie.
:::

3 Mo, 384 blocs, 18 extents. Où sont-ils ? `DBA_EXTENTS` les donne un par un :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> SELECT extent_id, file_id, block_id, blocks, bytes/1024 AS ko
  2  FROM dba_extents WHERE owner = 'HOTEL' AND segment_name = 'PASSAGES'
  3  ORDER BY extent_id;

 EXTENT_ID    FILE_ID   BLOCK_ID     BLOCKS         KO
---------- ---------- ---------- ---------- ----------
         0          5        208          8         64
         1          5        216          8         64
         2          5        224          8         64
         3          5        232          8         64
         4          5        240          8         64
         5          5        248          8         64
         6          5        256          8         64
         7          5        264          8         64
         8          5        272          8         64
         9          5        280          8         64
        10          5        288          8         64
        11          5        296          8         64
        12          5        304          8         64
        13          5        312          8         64
        14          5        320          8         64
        15          5        328          8         64
        16          5        336        128       1024
        17          5        464        128       1024

18 rows selected.
```

`FILE_ID` dit dans quel fichier, `BLOCK_ID` à partir de quel bloc, `BLOCKS` combien. Et regardez cette dernière colonne : seize fois 8, puis 128 !

C'est la sagesse d'Oracle, lorsqu'on le laisse choisir : tant qu'un objet est petit, il lui donne de petites palettes. Quand il devine que l'objet va devenir grand, à partir de 1 Mo, il passe à des palettes de 1 Mo. Inutile de faire mille livraisons.

Vous comprenez maintenant pourquoi `ORA-01653` réclamait 128 blocs au chapitre 9 : la dix-septième palette n'entrait plus dans le placard.

### L'adresse exacte d'une ligne

Si chaque ligne est dans un bloc et chaque bloc dans un fichier, alors chaque ligne a une adresse. Oracle vous la montre volontiers, il suffit de demander la colonne cachée `ROWID` :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> SELECT ROWID, passage_id,
  2         DBMS_ROWID.ROWID_BLOCK_NUMBER(ROWID) AS bloc,
  3         DBMS_ROWID.ROWID_ROW_NUMBER(ROWID) AS place
  4  FROM hotel.passages WHERE passage_id IN (1, 2, 3, 20000);

ROWID              PASSAGE_ID       BLOC      PLACE
------------------ ---------- ---------- ----------
AAAAPyAAFAAAADTAAA          1        211          0
AAAAPyAAFAAAADTAAB          2        211          1
AAAAPyAAFAAAADTAAC          3        211          2
AAAAPyAAFAAAAG2AAX      20000        438         23
```

Le `ROWID` est l'adresse postale complète d'une ligne, sous forme codée. Le paquet `DBMS_ROWID` la décode : les trois premiers passages sont dans le même bloc, aux places 0, 1 et 2. Le vingt millième est bien plus loin.

À quoi sert cette adresse ? C'est elle qui est notée dans les index. « Badge 7 ? Bloc tant, place tant. » Gardez cela en tête, car tout à l'heure nous allons déménager les lignes, et les adresses vont changer.

### Qui prend toute la place ?

La question revient tous les mois. Elle tient en une requête :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN owner FORMAT a8
SQL> COLUMN segment_name FORMAT a16
SQL> COLUMN segment_type FORMAT a12
SQL> COLUMN tablespace_name FORMAT a14
SQL> SELECT owner, segment_name, segment_type, bytes/1024/1024 AS mo
  2  FROM dba_segments WHERE tablespace_name LIKE 'HOTEL%'
  3  ORDER BY bytes DESC FETCH FIRST 3 ROWS ONLY;

OWNER    SEGMENT_NAME     SEGMENT_TYPE         MO
-------- ---------------- ------------ ----------
HOTEL    PASSAGES         TABLE                 3
HOTEL    CHAMBRES         TABLE             .0625
HOTEL    SYS_C010043      INDEX             .0625
```

Le serrurier est en tête. En trente secondes, son journal a dépassé tout le reste de l'hôtel réuni.

### Le mystère de la table vide et lente

Mme Sapin estime qu'il suffit de garder les mille premiers passages. Avant de nettoyer, mesurons ce que coûte la lecture de la table entière. SQL\*Plus sait compter, avec `SET AUTOTRACE` :

```sqlplus
SQL> SET AUTOTRACE TRACEONLY STATISTICS
SQL> SELECT COUNT(note) FROM hotel.passages;

Statistics
----------------------------------------------------------
          0  recursive calls
          0  db block gets
        344  consistent gets
          0  physical reads
          0  redo size
        183  bytes sent via SQL*Net to client
         59  bytes received via SQL*Net from client
          1  SQL*Net roundtrips to/from client
          0  sorts (memory)
          0  sorts (disk)
          1  rows processed
```

`TRACEONLY STATISTICS` signifie : exécute la requête, ne me montre pas son résultat, donne-moi seulement les compteurs. Un seul nous intéresse aujourd'hui, `consistent gets` : le nombre de blocs qu'il a fallu consulter. Il y en a plusieurs centaines.

Et maintenant, le grand ménage :

```sqlplus
SQL> DELETE FROM hotel.passages WHERE passage_id > 1000;

29000 rows deleted.

SQL> COMMIT;

Commit complete.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN owner FORMAT a8
SQL> COLUMN segment_name FORMAT a16
SQL> COLUMN segment_type FORMAT a12
SQL> COLUMN tablespace_name FORMAT a14
SQL> SELECT segment_name, extents, blocks, bytes/1024 AS ko
  2  FROM dba_segments WHERE owner = 'HOTEL' AND segment_name = 'PASSAGES';

SEGMENT_NAME        EXTENTS     BLOCKS         KO
---------------- ---------- ---------- ----------
PASSAGES                 18        384       3072
```

29 000 lignes supprimées sur 30 000… et le segment fait toujours 384 blocs, 3 Mo. Rien n'a bougé ! Mesurons à nouveau la lecture :

```sqlplus
SQL> SET AUTOTRACE TRACEONLY STATISTICS
SQL> SELECT COUNT(note) FROM hotel.passages;

Statistics
----------------------------------------------------------
          0  recursive calls
          0  db block gets
        344  consistent gets
          0  physical reads
          0  redo size
        182  bytes sent via SQL*Net to client
         59  bytes received via SQL*Net from client
          1  SQL*Net roundtrips to/from client
          0  sorts (memory)
          0  sorts (disk)
          1  rows processed
```

Exactement le même effort, pour trente fois moins de lignes.

::: question
C'est absurde ! Pourquoi Oracle lit-il des blocs vides ?
:::

Parce qu'il ne sait pas qu'ils sont vides. Il sait seulement jusqu'où la table est allée **au maximum**. Cette limite s'appelle la **marque des hautes eaux** (*high water mark*) : comme le trait laissé sur un mur par la dernière inondation, elle reste là quand la rivière est redescendue. Et lire toute la table, pour Oracle, c'est lire jusqu'au trait.

De son point de vue, garder la place n'est pas idiot non plus : une table qui a eu trente mille lignes en aura probablement encore trente mille. Les prochains `INSERT` rempliront les blocs libérés, sans demander de nouvelle palette.

::: remember
`DELETE` libère de la place **à l'intérieur** du segment, pour les futures lignes de cette table. Il ne rend rien au tablespace, et n'accélère pas la lecture complète.
:::

### Faire redescendre le trait

Il faut tasser les lignes qui restent au début du segment, puis abaisser le trait. C'est `SHRINK SPACE`, « rétrécir » :

```sqlplus
SQL> ALTER TABLE hotel.passages SHRINK SPACE;
ALTER TABLE hotel.passages SHRINK SPACE
*
ERROR at line 1:
ORA-10636: ROW MOVEMENT is not enabled
```

Refusé. `ROW MOVEMENT is not enabled` : tasser les lignes, c'est changer leur `ROWID`, et une table n'a pas le droit de le faire sans votre permission explicite. Donnons-la :

```sqlplus
SQL> ALTER TABLE hotel.passages ENABLE ROW MOVEMENT;

Table altered.

SQL> ALTER TABLE hotel.passages SHRINK SPACE;

Table altered.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN owner FORMAT a8
SQL> COLUMN segment_name FORMAT a16
SQL> COLUMN segment_type FORMAT a12
SQL> COLUMN tablespace_name FORMAT a14
SQL> SELECT segment_name, extents, blocks, bytes/1024 AS ko
  2  FROM dba_segments WHERE owner = 'HOTEL' AND segment_name = 'PASSAGES';

SEGMENT_NAME        EXTENTS     BLOCKS         KO
---------------- ---------- ---------- ----------
PASSAGES                  2         16        128
```

De 384 blocs à 16. Et la lecture ?

```sqlplus
SQL> SET AUTOTRACE TRACEONLY STATISTICS
SQL> SELECT COUNT(note) FROM hotel.passages;

Statistics
----------------------------------------------------------
          0  recursive calls
          0  db block gets
         15  consistent gets
          0  physical reads
          0  redo size
        182  bytes sent via SQL*Net to client
         59  bytes received via SQL*Net from client
          1  SQL*Net roundtrips to/from client
          0  sorts (memory)
          0  sorts (disk)
          1  rows processed
```

Quelques blocs au lieu de plusieurs centaines. C'est le genre de correction qui vous vaut un café offert.

`SHRINK SPACE` travaille pendant que l'application tourne et tient les index à jour. Il ne marche toutefois que dans les tablespaces en gestion `AUTO`, la colonne `SEGMENT_SPACE_MANAGEMENT` que vous aviez vue au chapitre 9.

### L'autre méthode : déménager

`ALTER TABLE … MOVE` reconstruit toute la table dans un segment neuf. Vous l'avez utilisé pour changer de tablespace ; sans préciser de destination, elle est reconstruite sur place, bien tassée. Mais il y a un piège, et vous l'avez déjà aperçu :

```sqlplus
SQL> ALTER USER hotel QUOTA UNLIMITED ON hotel_index;

User altered.

SQL> CREATE INDEX hotel.passages_badge ON hotel.passages (badge) TABLESPACE hotel_index;

Index created.

SQL> ALTER TABLE hotel.passages MOVE;

Table altered.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN index_name FORMAT a16
SQL> SELECT index_name, status FROM dba_indexes WHERE owner = 'HOTEL' AND table_name = 'PASSAGES';

INDEX_NAME       STATUS
---------------- --------
PASSAGES_BADGE   UNUSABLE
```

`UNUSABLE`, inutilisable ! Les lignes ont toutes changé d'adresse, et l'index ne contient plus que des adresses périmées. Plutôt que de le laisser mentir, Oracle ne s'en sert plus.

Sur un index ordinaire comme celui-ci, la panne est sournoise : aucune erreur, mais les recherches par badge relisent désormais toute la table, et l'application devient lente sans que personne comprenne pourquoi. Sur l'index d'une **clé primaire**, elle est brutale. Souvenez-vous des factures de Lucie, déménagées au chapitre 9 :

```sqlplus
SQL> INSERT INTO hotel.factures
  2  SELECT 9001, MIN(reservation_id), 68, 'N' FROM hotel.reservations;
INSERT INTO hotel.factures
*
ERROR at line 1:
ORA-01502: index 'HOTEL.SYS_C010056' or partition of such index is in unusable
state
```

`ORA-01502` : sans index valide, Oracle ne peut plus vérifier que la facture 9001 n'existe pas déjà. Il refuse donc toute nouvelle facture. Nous réparerons celui-là dans l'exercice.

La réparation est simple, on reconstruit l'index. Voici pour les badges :

```sqlplus
SQL> ALTER INDEX hotel.passages_badge REBUILD;

Index altered.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN index_name FORMAT a16
SQL> SELECT index_name, status FROM dba_indexes WHERE owner = 'HOTEL' AND table_name = 'PASSAGES';

INDEX_NAME       STATUS
---------------- --------
PASSAGES_BADGE   VALID
```

Et depuis la version 12.2, on peut éviter l'incident en ajoutant un mot, `ONLINE` : Oracle entretient alors les index pendant le déménagement, et laisse les utilisateurs travailler.

```sqlplus
SQL> ALTER TABLE hotel.passages MOVE ONLINE;

Table altered.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN index_name FORMAT a16
SQL> SELECT index_name, status FROM dba_indexes WHERE owner = 'HOTEL' AND table_name = 'PASSAGES';

INDEX_NAME       STATUS
---------------- --------
PASSAGES_BADGE   VALID
```

L'index est resté `VALID`.

| | `SHRINK SPACE` | `MOVE` | `MOVE ONLINE` |
|---|---|---|---|
| Autorisation préalable | `ENABLE ROW MOVEMENT` | aucune | aucune |
| Changer de tablespace | non | oui | oui |
| Index après coup | utilisables | à reconstruire | utilisables |
| Place nécessaire | presque rien | une seconde copie de la table | une seconde copie de la table |

### Tout vider d'un coup

Et si l'on veut supprimer **toutes** les lignes ? `DELETE` sans condition le ferait, une par une, en gardant la trace de chacune pour pouvoir revenir en arrière. `TRUNCATE` est bien plus radical : il rend les palettes et remet le trait à zéro.

```sqlplus
SQL> TRUNCATE TABLE hotel.passages;

Table truncated.

SQL> ROLLBACK;

Rollback complete.

SQL> SELECT COUNT(*) FROM hotel.passages;

  COUNT(*)
----------
         0

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN owner FORMAT a8
SQL> COLUMN segment_name FORMAT a16
SQL> COLUMN segment_type FORMAT a12
SQL> COLUMN tablespace_name FORMAT a14
SQL> SELECT segment_name, extents, blocks, bytes/1024 AS ko
  2  FROM dba_segments WHERE owner = 'HOTEL' AND segment_name LIKE 'PASSAGES%';

SEGMENT_NAME        EXTENTS     BLOCKS         KO
---------------- ---------- ---------- ----------
PASSAGES                  1          8         64
PASSAGES_BADGE            1          8         64
```

Instantané, et les deux segments sont revenus à leur taille minimale. Mais regardez les deux lignes suivantes : nous avons tapé `ROLLBACK`, et la table contient toujours 0 ligne.

::: error
`TRUNCATE` est une instruction qui modifie la **structure**, comme `CREATE` ou `DROP`. Elle est validée aussitôt : aucun `ROLLBACK` ne la rattrapera. À réserver aux tables dont vous êtes absolument certain.
:::

### À vous de jouer

Au chapitre 9, vous avez déménagé les factures de Lucie, et vous avez laissé un index en morceaux derrière vous. Il est temps de réparer.

1. Combien pèsent les tables de `HOTEL` en tout ? Et ses index ?
2. Écrivez une requête qui trouve les index inutilisables de l'hôtel, et qui **écrit elle-même** les instructions pour les reconstruire. (Indice : `||` colle des morceaux de texte.)
3. Reconstruisez l'index des factures, en profitant de l'occasion pour le ranger dans `HOTEL_INDEX`.

#### Correction

```sqlplus
SQL> SELECT segment_type, COUNT(*) AS nombre, SUM(bytes)/1024 AS ko
  2  FROM dba_segments WHERE owner = 'HOTEL' GROUP BY segment_type;

SEGMENT_TYPE           NOMBRE         KO
------------------ ---------- ----------
TABLE                       6        384
INDEX                       6        384
```

Pour la deuxième question, la requête fabrique du SQL. L'idée surprend la première fois, puis on ne peut plus s'en passer : quand il y a quarante index à reconstruire, personne n'a envie de taper quarante lignes.

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN instruction FORMAT a60
SQL> SELECT 'ALTER INDEX ' || owner || '.' || index_name || ' REBUILD;' AS instruction
  2  FROM dba_indexes WHERE status = 'UNUSABLE' AND owner = 'HOTEL';

INSTRUCTION
------------------------------------------------------------
ALTER INDEX HOTEL.SYS_C010056 REBUILD;
```

Il ne reste qu'à copier la ligne, en ajoutant le tablespace :

```sqlplus
SQL> ALTER INDEX hotel.SYS_C010056 REBUILD TABLESPACE hotel_index;

Index altered.

SQL> SELECT COUNT(*) AS inutilisables FROM dba_indexes WHERE owner = 'HOTEL' AND status = 'UNUSABLE';

INUTILISABLES
-------------
            0
```

Zéro index inutilisable. Lucie peut à nouveau enregistrer des factures, et avec un peu de chance, elle ne saura jamais qu'elle ne le pouvait plus.

### En résumé

- Un **segment** (une table, un index) est fait d'**extents**, eux-mêmes faits de **blocs** de 8 Ko.
- Oracle livre de petits extents de 8 blocs aux petits objets, puis de 128 blocs quand ils grandissent.
- Le **ROWID** est l'adresse d'une ligne. C'est ce que les index contiennent.
- `DELETE` ne réduit pas le segment et n'accélère pas la lecture complète : la **marque des hautes eaux** ne redescend pas.
- Pour récupérer la place : `SHRINK SPACE` (avec `ENABLE ROW MOVEMENT`), ou `MOVE` suivi d'un `REBUILD` des index, ou `MOVE ONLINE`.
- `TRUNCATE` vide tout, immédiatement et sans retour possible.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| la taille d'une table ou d'un index | `DBA_SEGMENTS` |
| le détail de ses extents | `DBA_EXTENTS` |
| les index à reconstruire | `DBA_INDEXES`, colonne `STATUS` |
| l'adresse d'une ligne | la colonne `ROWID` et le paquet `DBMS_ROWID` |
| le nombre de blocs lus par une requête | `SET AUTOTRACE TRACEONLY STATISTICS` |
