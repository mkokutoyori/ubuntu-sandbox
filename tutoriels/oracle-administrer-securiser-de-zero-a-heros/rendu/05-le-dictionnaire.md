## Le dictionnaire de données

Vous arrivez dans une ville inconnue. Vous pouvez errer dans les rues en espérant tomber sur la mairie, ou bien acheter un plan. Une base Oracle a son plan, elle aussi, et il est gratuit, toujours à jour, et rangé… dans la base. C'est le **dictionnaire de données**.

C'est sans doute le chapitre le plus rentable de tout le cours. Un bon administrateur ne connaît pas toutes les réponses par cœur : il sait dans quelle vue les trouver.

### Une base qui se décrit elle-même

Quand vous créez une table, Oracle note quelque part son nom, son propriétaire, ses colonnes, l'endroit où elle est rangée. Quand vous créez un utilisateur, pareil. Toutes ces notes sont conservées dans des tables internes, illisibles pour un humain normalement constitué. Par-dessus, Oracle a posé des **vues** aux noms clairs, que l'on interroge avec un simple `SELECT`.

Il y a même une vue qui liste toutes les autres, et qui s'appelle… `DICTIONARY` :

```sqlplus
SQL> COLUMN table_name FORMAT a22
SQL> COLUMN comments FORMAT a56
SQL> SET PAGESIZE 50
SQL> SELECT table_name, comments FROM dictionary WHERE table_name IN ('USER_TABLES','ALL_TABLES','DBA_TABLES') ORDER BY 1;

TABLE_NAME             COMMENTS
---------------------- --------------------------------------------------------
ALL_TABLES             Description of relational tables accessible to the user
DBA_TABLES             Description of all relational tables in the database
USER_TABLES            Description of the user's own relational tables
```

Trois vues pour dire presque la même chose ? Regardez bien les commentaires : « tables accessibles à l'utilisateur », « toutes les tables de la base », « les tables de l'utilisateur ».

### USER, ALL, DBA : trois points de vue

C'est **la** règle à connaître. La plupart des vues du dictionnaire existent en trois exemplaires, qui ne diffèrent que par leur préfixe :

| Préfixe | Ce que la vue montre | L'image |
|---------|----------------------|---------|
| `USER_` | ce qui m'**appartient** | les clés de ma chambre |
| `ALL_` | ce à quoi j'ai **accès**, que cela m'appartienne ou non | toutes les portes que ma clé peut ouvrir |
| `DBA_` | **tout**, sans exception | le tableau de clés de la réception |

Vérifions en nous connectant avec le compte `HOTEL` :

```sqlplus
SQL> CONNECT hotel/hotel
Connected.
SQL> SELECT COUNT(*) FROM user_tables;

  COUNT(*)
----------
         5

SQL> SELECT COUNT(*) FROM all_tables;

  COUNT(*)
----------
         7

SQL> SELECT COUNT(*) FROM dba_tables;
SELECT COUNT(*) FROM dba_tables
                     *
ERROR at line 1:
ORA-00942: table or view does not exist
```

Le compte `HOTEL` possède cinq tables. Il a accès à deux de plus, qui appartiennent à quelqu'un d'autre (sur un vrai serveur, vous en compteriez bien davantage, car Oracle ouvre à tous une partie de ses propres tables). Et la vue `DBA_TABLES` lui est refusée.

::: error
`ORA-00942: table or view does not exist` : c'est le message le plus trompeur, et le plus malin, de toute la maison. La vue existe bel et bien ! Mais vous n'y avez pas droit, et Oracle ne veut pas vous donner d'indice. Répondre « interdit » à un curieux, c'est déjà lui apprendre que la chose existe. Quand vous lisez ce message, posez-vous donc deux questions : l'ai-je bien orthographiée ? Et y ai-je droit ?
:::

::: question
Combien y en a-t-il, de ces vues ?
:::

```sqlplus
SQL> SELECT COUNT(*) FROM dictionary;

  COUNT(*)
----------
      1046
```

Plus de mille dans notre laboratoire, et plusieurs milliers sur un vrai serveur. Personne ne les connaît toutes, et ce n'est pas le but. Avec le préfixe et un peu d'anglais, on devine : les utilisateurs sont dans `DBA_USERS`, les index dans `DBA_INDEXES`, les fichiers de données dans `DBA_DATA_FILES`. Et quand on ne devine pas, on cherche dans `DICTIONARY`.

### Le tour des vues utiles

Tout le reste du chapitre se fait en tant que `SYS`, donc avec les vues `DBA_`.

#### Les colonnes d'une table

`DESC` nous montre les colonnes à l'écran. `DBA_TAB_COLUMNS` nous permet de les interroger, de les trier, de les filtrer :

```sqlplus
SQL> COLUMN column_name FORMAT a14
SQL> COLUMN data_type FORMAT a10
SQL> SELECT column_name, data_type, data_length, nullable FROM dba_tab_columns WHERE owner = 'HOTEL' AND table_name = 'CLIENTS' ORDER BY column_id;

COLUMN_NAME    DATA_TYPE  DATA_LENGTH N
-------------- ---------- ----------- -
CLIENT_ID      NUMBER              22 N
NOM            VARCHAR2            20 N
COURRIEL       VARCHAR2            28 Y
CARTE          VARCHAR2            19 Y
```

L'intérêt ? On peut chercher dans **toutes** les tables à la fois. « Dans quelles tables de la base y a-t-il une colonne dont le nom contient `CARTE` ? » : c'est la question qu'il faut savoir poser quand on veut protéger des données sensibles, et une seule requête y répond. Nous la poserons.

#### Les contraintes

Les contraintes sont les règles du jeu : clé primaire, clé étrangère, valeur obligatoire. Elles sont dans `DBA_CONSTRAINTS` :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN table_name FORMAT a14
SQL> COLUMN constraint_name FORMAT a16
SQL> SELECT table_name, constraint_type, COUNT(*) FROM dba_constraints WHERE owner = 'HOTEL' GROUP BY table_name, constraint_type ORDER BY 1, 2;

TABLE_NAME     C   COUNT(*)
-------------- - ----------
CHAMBRES       C          2
CHAMBRES       P          1
CLIENTS        C          1
CLIENTS        P          1
EMPLOYES       C          3
EMPLOYES       P          1
FACTURES       C          3
FACTURES       P          1
FACTURES       R          1
RESERVATIONS   C          4
RESERVATIONS   P          1
RESERVATIONS   R          2

12 rows selected.
```

La colonne `C` (son vrai nom est `CONSTRAINT_TYPE`, mais elle ne fait qu'un caractère de large) se lit ainsi :

- `P` : *primary key*, la clé primaire ;
- `R` : *referential*, une clé étrangère. `RESERVATIONS` en a deux : l'une vers les clients, l'autre vers les chambres ;
- `C` : *check*, une vérification. Les `NOT NULL` en font partie ;
- `U` : *unique*. Nous n'en avons pas ici.

#### Tous les objets

Et si l'on veut une vue d'ensemble, `DBA_OBJECTS` recense absolument tout ce que possède un utilisateur :

```sqlplus
SQL> COLUMN object_type FORMAT a12
SQL> SELECT object_type, COUNT(*) FROM dba_objects WHERE owner = 'HOTEL' GROUP BY object_type ORDER BY 1;

OBJECT_TYPE    COUNT(*)
------------ ----------
INDEX                 5
TABLE                 5
```

Cinq tables, et cinq index que personne n'a créés explicitement. D'où viennent-ils ? Chaque clé primaire a besoin d'un index pour vérifier rapidement qu'une valeur n'existe pas déjà. Oracle les a donc créés pour nous.

### Le piège des majuscules

Un collègue vous appelle, paniqué : « Le schéma de l'hôtel est vide ! » Voici ce qu'il a tapé :

```sqlplus
SQL> SELECT COUNT(*) FROM dba_tables WHERE owner = 'hotel';

  COUNT(*)
----------
         0
```

Zéro. A-t-on été cambriolé ? Non. Oracle range les noms **en majuscules**, même si vous avez créé la table en minuscules. Dans une requête, `hotel.clients` et `HOTEL.CLIENTS` sont équivalents, car ce sont des noms. Mais ici, `'hotel'` est entre apostrophes : c'est une *valeur*, que l'on compare lettre à lettre avec `HOTEL`. Et elle ne correspond pas.

::: remember
Dans le dictionnaire, les noms sont en **majuscules**. On écrit `WHERE owner = 'HOTEL'`, jamais `'hotel'`.
:::

### Les vues V$, le tableau de bord

Les vues `DBA_` décrivent ce qui est **rangé** : les tables, les comptes, les droits. Une autre famille décrit ce qui **se passe en ce moment** : les vues dynamiques, dont le nom commence par `V$` (on prononce « V dollar »). Si le dictionnaire est le plan de la ville, les vues `V$` sont les caméras de circulation.

```sqlplus
SQL> SELECT COUNT(*) FROM v$fixed_table WHERE name LIKE 'V$%';

  COUNT(*)
----------
       265

SQL> COLUMN sid FORMAT 9999
SQL> COLUMN username FORMAT a10
SQL> COLUMN program FORMAT a34
SQL> SELECT sid, username, status, program FROM v$session WHERE username IS NOT NULL;

  SID USERNAME   STATUS   PROGRAM
----- ---------- -------- ----------------------------------
   31 SYS        ACTIVE   sqlplus@srv-ora (TNS V1-V3)
```

`V$FIXED_TABLE` en donne la liste : elles sont plus de deux cent cinquante dans le laboratoire. Et `V$SESSION`, la plus célèbre, montre qui est connecté à cet instant. Pour l'heure, il n'y a que vous.

Il y a entre les deux familles une différence très pratique, que nous exploiterons dès le prochain chapitre :

| | Vues `DBA_` | Vues `V$` |
|---|-------------|-----------|
| D'où viennent-elles ? | des fichiers de la base | de la mémoire et du fichier de contrôle |
| La base est arrêtée ou à moitié démarrée ? | inaccessibles | beaucoup répondent déjà |
| Leur nom est | au pluriel : `DBA_USERS` | au singulier : `V$SESSION` |

### Refaire une table à l'identique

Dernière astuce, et non des moindres. Comment retrouver l'instruction qui a servi à créer une table ? On la demande au paquet `DBMS_METADATA` :

```sqlplus
SQL> SET LONG 5000 PAGESIZE 0
SQL> SELECT DBMS_METADATA.GET_DDL('TABLE', 'CHAMBRES', 'HOTEL') FROM dual;

  CREATE TABLE "HOTEL"."CHAMBRES"
   (	"CHAMBRE_ID" NUMBER,
	"CATEGORIE" VARCHAR2(12) NOT NULL ENABLE,
	"PRIX_NUIT" NUMBER(6,2) NOT NULL ENABLE,
	 PRIMARY KEY ("CHAMBRE_ID")
  USING INDEX PCTFREE 10 INITRANS 2 MAXTRANS 255
  STORAGE(INITIAL 65536 NEXT 1048576 MINEXTENTS 1 MAXEXTENTS 2147483645
  PCTINCREASE 0 FREELISTS 1 FREELIST GROUPS 1
  BUFFER_POOL DEFAULT FLASH_CACHE DEFAULT CELL_FLASH_CACHE DEFAULT)
  TABLESPACE "HOTEL_DATA"  ENABLE
   ) SEGMENT CREATION IMMEDIATE
  PCTFREE 10 PCTUSED 40 INITRANS 1 MAXTRANS 255
 NOCOMPRESS LOGGING
  STORAGE(INITIAL 65536 NEXT 1048576 MINEXTENTS 1 MAXEXTENTS 2147483645
  PCTINCREASE 0 FREELISTS 1 FREELIST GROUPS 1
  BUFFER_POOL DEFAULT FLASH_CACHE DEFAULT CELL_FLASH_CACHE DEFAULT)
  TABLESPACE "HOTEL_DATA"
```

Un **paquet** (*package*) est une boîte à outils livrée avec Oracle. Celui-ci lit le dictionnaire et réécrit pour nous l'ordre `CREATE TABLE` complet, y compris tout ce que nous n'avions pas précisé et qu'Oracle a choisi à notre place. Ne vous laissez pas impressionner par `PCTFREE` et compagnie : nous en reparlerons au chapitre 10.

::: info
`SET LONG 5000` est indispensable ici. Sans lui, SQL*Plus n'affiche que les 80 premiers caractères des textes très longs, et vous croiriez que la fonction est cassée.
:::

### En résumé

- Le **dictionnaire de données** décrit toute la base ; on l'interroge avec des `SELECT`.
- `USER_` : ce que je possède. `ALL_` : ce à quoi j'ai accès. `DBA_` : tout.
- Les vues `V$` montrent ce qui se passe en ce moment ; beaucoup répondent même si la base n'est pas ouverte.
- `ORA-00942` veut dire « n'existe pas » **ou** « vous n'y avez pas droit ».
- Les noms y sont rangés en majuscules.
- `DICTIONARY` liste toutes les vues ; `DBMS_METADATA.GET_DDL` réécrit l'instruction de création d'un objet.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| une vue dont vous avez oublié le nom | `DICTIONARY` |
| les tables, leurs colonnes, leurs contraintes | `DBA_TABLES`, `DBA_TAB_COLUMNS`, `DBA_CONSTRAINTS` |
| tous les objets d'un schéma | `DBA_OBJECTS` |
| les comptes | `DBA_USERS` |
| les sessions en cours | `V$SESSION` |
