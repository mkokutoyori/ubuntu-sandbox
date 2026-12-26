## Les privilèges système et objet

Un badge d'hôtel peut ouvrir la porte 104. Il peut aussi ouvrir toutes les portes. Les droits d'Oracle, les **privilèges**, se divisent exactement de la même manière :

- un **privilège objet** porte sur une chose précise : lire la table `HOTEL.CHAMBRES` ;
- un **privilège système** porte sur une capacité générale : se connecter, créer des tables, lire *n'importe quelle* table.

On les donne avec `GRANT`, on les retire avec `REVOKE`. Deux mots, et tout le reste du chapitre n'est qu'une question de dosage.

### Ce que je peux faire

La vue `SESSION_PRIVS` donne les privilèges système de la session en cours. Regardons ceux d'Odile :

```sqlplus
SQL> CONNECT odile/sapin
Connected.
SQL> SELECT * FROM session_privs;

PRIVILEGE
----------------------------------------
CREATE SESSION
SELECT ANY TABLE
```

Deux privilèges, dont un de trop. La base en connaît plus de deux cents en tout ; la plupart des employés n'ont besoin que d'un seul : `CREATE SESSION`.

### Retirer les passe-partout

Commençons par reprendre les badges qui ouvrent tout :

```sqlplus
SQL> REVOKE SELECT ANY TABLE, UPDATE ANY TABLE FROM karim;

Revoke succeeded.

SQL> REVOKE SELECT ANY TABLE FROM lucie;

Revoke succeeded.

SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT nom FROM hotel.clients;
SELECT nom FROM hotel.clients
                      *
ERROR at line 1:
ORA-00942: table or view does not exist
```

L'effet est immédiat, sans même attendre que Karim se reconnecte. Et l'on retrouve notre vieil ami `ORA-00942`, qui ne dit pas « interdit », mais « je ne vois pas de quoi vous parlez ».

### Donner la bonne clé

Que fait vraiment un réceptionniste ? Il consulte les chambres, il enregistre et modifie des réservations, il inscrit des clients et corrige leur nom ou leur courriel. Il ne supprime rien, et il n'a pas à modifier un numéro de carte. Écrivons cela, presque mot pour mot :

```sqlplus
SQL> GRANT SELECT ON hotel.chambres TO karim;

Grant succeeded.

SQL> GRANT SELECT, INSERT, UPDATE ON hotel.reservations TO karim;

Grant succeeded.

SQL> GRANT SELECT, INSERT, UPDATE (nom, courriel) ON hotel.clients TO karim;

Grant succeeded.
```

Regardez la troisième ligne : `UPDATE (nom, courriel)`. On peut accorder la modification **colonne par colonne**. Vérifions que la clé tourne, et qu'elle ne tourne que là où il faut :

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> UPDATE hotel.clients SET courriel = 'a.dupin@exemple.fr' WHERE client_id = 1;

1 row updated.

SQL> ROLLBACK;

Rollback complete.

SQL> UPDATE hotel.clients SET carte = 'xxxx' WHERE client_id = 1;
UPDATE hotel.clients SET carte = 'xxxx' WHERE client_id = 1
             *
ERROR at line 1:
ORA-01031: insufficient privileges

SQL> DELETE FROM hotel.reservations;
DELETE FROM hotel.reservations
                  *
ERROR at line 1:
ORA-01031: insufficient privileges

SQL> SELECT * FROM hotel.factures;
SELECT * FROM hotel.factures
                    *
ERROR at line 1:
ORA-00942: table or view does not exist
```

Exactement ce que nous voulions. Et observez les deux messages, ils sont instructifs :

- `ORA-01031: insufficient privileges` : Karim a *un* droit sur cette table, donc Oracle peut reconnaître qu'elle existe, mais pas celui-là ;
- `ORA-00942` : il n'a *aucun* droit sur `FACTURES`, donc Oracle fait semblant de ne pas la connaître.

::: warning
Le `SELECT` sur `CLIENTS` porte sur la table entière : Karim **voit** toujours les numéros de carte. Oracle ne sait pas accorder un `SELECT` sur certaines colonnes seulement. Il nous faudra une vue, ou un masque, et c'est toute l'affaire de la partie 5.
:::

### Où sont notés les droits

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN table_name FORMAT a14
SQL> COLUMN privilege FORMAT a10
SQL> COLUMN column_name FORMAT a10
SQL> COLUMN grantor FORMAT a8
SQL> SELECT table_name, privilege, grantor, grantable FROM dba_tab_privs WHERE grantee = 'KARIM' ORDER BY 1, 2;

TABLE_NAME     PRIVILEGE  GRANTOR  GRA
-------------- ---------- -------- ---
CHAMBRES       SELECT     HOTEL    NO
CLIENTS        INSERT     HOTEL    NO
CLIENTS        SELECT     HOTEL    NO
RESERVATIONS   INSERT     HOTEL    NO
RESERVATIONS   SELECT     HOTEL    NO
RESERVATIONS   UPDATE     HOTEL    NO

6 rows selected.

SQL> SELECT table_name, column_name, privilege FROM dba_col_privs WHERE grantee = 'KARIM' ORDER BY 1, 2;

TABLE_NAME     COLUMN_NAM PRIVILEGE
-------------- ---------- ----------
CLIENTS        COURRIEL   UPDATE
CLIENTS        NOM        UPDATE
```

Les droits sur une table entière sont dans `DBA_TAB_PRIVS`, les droits par colonne dans `DBA_COL_PRIVS`. Ne cherchez pas `UPDATE` sur `CLIENTS` dans la première : il est dans la seconde. `GRANTOR` indique qui a donné le droit, et l'on voit que même si c'est `SYS` qui a tapé l'ordre, il a été enregistré au nom du propriétaire, `HOTEL`.

::: info
Malgré son nom, `DBA_TAB_PRIVS` ne parle pas que des tables : on y trouve aussi les droits sur les vues, les procédures, les séquences et les répertoires.
:::

### Le droit de donner

Lucie, à la comptabilité, doit pouvoir montrer les factures à qui en a besoin. On peut lui accorder le droit **avec la permission de le transmettre** :

```sqlplus
SQL> ALTER USER lucie IDENTIFIED BY "Renne-Rouge-26";

User altered.

SQL> GRANT SELECT ON hotel.factures TO lucie WITH GRANT OPTION;

Grant succeeded.

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> GRANT SELECT ON hotel.factures TO nadia;

Grant succeeded.

SQL> CONNECT / as sysdba
Connected.
SQL> COLUMN grantee FORMAT a10
SQL> COLUMN grantor FORMAT a10
SQL> COLUMN privilege FORMAT a10
SQL> SELECT grantee, grantor, privilege, grantable FROM dba_tab_privs WHERE table_name = 'FACTURES';

GRANTEE    GRANTOR    PRIVILEGE  GRA
---------- ---------- ---------- ---
LUCIE      HOTEL      SELECT     YES
NADIA      LUCIE      SELECT     NO

SQL> REVOKE SELECT ON hotel.factures FROM lucie;

Revoke succeeded.

SQL> SELECT grantee, grantor, privilege, grantable FROM dba_tab_privs WHERE table_name = 'FACTURES';

no rows selected
```

Lucie a prêté son droit à Nadia, et le dictionnaire garde la trace de la chaîne : `HOTEL` a donné à `LUCIE`, qui a donné à `NADIA`. Puis nous avons retiré le droit à Lucie… et celui de Nadia a disparu avec lui. Logique : on ne peut pas prêter ce que l'on n'a plus.

Il existe la même chose pour les privilèges système, avec d'autres mots. Et une différence de taille :

```sqlplus
SQL> GRANT CREATE VIEW TO lucie WITH ADMIN OPTION;

Grant succeeded.

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> GRANT CREATE VIEW TO nadia;

Grant succeeded.

SQL> CONNECT / as sysdba
Connected.
SQL> REVOKE CREATE VIEW FROM lucie;

Revoke succeeded.

SQL> COLUMN grantee FORMAT a10
SQL> SELECT grantee, privilege, admin_option FROM dba_sys_privs WHERE grantee IN ('LUCIE', 'NADIA') ORDER BY 1, 2;

GRANTEE    PRIVILEGE                                ADM
---------- ---------------------------------------- ---
LUCIE      CREATE SESSION                           NO
NADIA      CREATE SESSION                           NO
NADIA      CREATE TABLE                             NO
NADIA      CREATE VIEW                              NO

SQL> REVOKE CREATE VIEW, CREATE TABLE FROM nadia;

Revoke succeeded.
```

Lucie a perdu `CREATE VIEW`, mais Nadia l'a **gardé** !

| | Privilège objet | Privilège système |
|---|-----------------|-------------------|
| La formule | `WITH GRANT OPTION` | `WITH ADMIN OPTION` |
| Quand on retire à celui qui a transmis | tout le monde le perd | les autres le gardent |

::: remember
Un droit système transmis survit à celui qui l'a transmis. Quand quelqu'un quitte l'entreprise, il ne suffit pas de fermer son compte : il faut chercher ce qu'il a distribué.
:::

### PUBLIC, le panneau d'affichage

Il reste à réparer la fuite des salaires. Qu'est-ce qui, chez nous, a été offert à tout le monde ?

```sqlplus
SQL> COLUMN owner FORMAT a10
SQL> COLUMN table_name FORMAT a14
SQL> COLUMN privilege FORMAT a10
SQL> SELECT owner, table_name, privilege FROM dba_tab_privs WHERE grantee = 'PUBLIC' AND owner IN (SELECT username FROM dba_users WHERE oracle_maintained = 'N') AND privilege <> 'INHERIT PRIVILEGES';

OWNER      TABLE_NAME     PRIVILEGE
---------- -------------- ----------
HOTEL      EMPLOYES       SELECT

SQL> REVOKE SELECT ON hotel.employes FROM PUBLIC;

Revoke succeeded.
```

Oracle accorde lui-même beaucoup de choses à `PUBLIC`, et c'est voulu : tout le monde a besoin de `DUAL`. Notre requête ne montre donc que ce qui vient de **nos** schémas. Sur une base saine, elle ne devrait rien renvoyer.

### En résumé

- Privilège **objet** : une chose précise. Privilège **système** : une capacité générale.
- On retire d'abord les droits en `ANY`, puis on donne ce qu'exige le métier, verbe par verbe.
- `INSERT` et `UPDATE` s'accordent colonne par colonne ; `SELECT`, non.
- Retirer un droit objet le retire en cascade ; un droit système transmis survit.
- Rien de personnel ne se donne à `PUBLIC`.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les privilèges système de chacun | `DBA_SYS_PRIVS` |
| les droits sur les tables, vues, procédures | `DBA_TAB_PRIVS` |
| les droits par colonne | `DBA_COL_PRIVS` |
| ce que *je* peux faire maintenant | `SESSION_PRIVS` |
| la liste de tous les privilèges système | `SYSTEM_PRIVILEGE_MAP` |
