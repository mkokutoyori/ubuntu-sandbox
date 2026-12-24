## Les rôles

Au chapitre précédent, nous avons accordé à Karim cinq droits bien choisis. Nadia fait le même métier : il faut donc recommencer. Puis viendra le saisonnier de février, et celui de juillet. Et le jour où la réception aura besoin d'une table de plus, il faudra repasser sur chaque compte sans en oublier un.

On ne donne pas des droits à une personne. On les donne à un **métier**, et l'on donne le métier à la personne. Chez Oracle, un métier s'appelle un **rôle**.

### Le premier rôle

Un rôle est un simple trousseau : on y accroche des clés, puis on remet le trousseau.

```sqlplus
SQL> CREATE ROLE reception;

Role created.

SQL> GRANT CREATE SESSION TO reception;

Grant succeeded.

SQL> GRANT SELECT ON hotel.chambres TO reception;

Grant succeeded.

SQL> GRANT SELECT, INSERT, UPDATE ON hotel.reservations TO reception;

Grant succeeded.

SQL> GRANT SELECT, INSERT, UPDATE (nom, courriel) ON hotel.clients TO reception;

Grant succeeded.

SQL> GRANT reception TO karim, nadia;

Grant succeeded.
```

La dernière ligne a servi deux personnes d'un coup. Les anciens droits de Karim font maintenant double emploi, et nous les retirons. Que lui reste-t-il ?

```sqlplus
SQL> REVOKE ALL ON hotel.chambres FROM karim;

Revoke succeeded.

SQL> REVOKE ALL ON hotel.reservations FROM karim;

Revoke succeeded.

SQL> REVOKE ALL ON hotel.clients FROM karim;

Revoke succeeded.

SQL> REVOKE CREATE SESSION FROM karim, nadia;

Revoke succeeded.

SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT * FROM session_roles;

ROLE
--------------------------------------------------------------------------------
RECEPTION

SQL> SELECT COUNT(*) FROM hotel.reservations;

  COUNT(*)
----------
         8
```

Il travaille comme avant. `SESSION_ROLES` montre les rôles actifs de la session : un seul, `RECEPTION`.

::: info
Un rôle ajouté ou retiré n'est pris en compte qu'à la **prochaine connexion** de la personne (ou après un `SET ROLE`). Un droit accroché à un rôle déjà actif, lui, compte tout de suite. C'est pour cela que nous nous sommes reconnectés avant de vérifier.
:::

### Des rôles qui contiennent des rôles

Lucie tient la comptabilité. Et Odile, la directrice, doit pouvoir faire ce que font les deux équipes. Allons-nous tout recopier ? Bien sûr que non : un trousseau peut s'accrocher à un autre.

```sqlplus
SQL> CREATE ROLE comptabilite;

Role created.

SQL> GRANT CREATE SESSION TO comptabilite;

Grant succeeded.

SQL> GRANT SELECT ON hotel.reservations TO comptabilite;

Grant succeeded.

SQL> GRANT SELECT, INSERT, UPDATE ON hotel.factures TO comptabilite;

Grant succeeded.

SQL> GRANT comptabilite TO lucie;

Grant succeeded.

SQL> CREATE ROLE direction;

Role created.

SQL> GRANT reception, comptabilite TO direction;

Grant succeeded.

SQL> GRANT SELECT ON hotel.employes TO direction;

Grant succeeded.

SQL> GRANT direction TO odile;

Grant succeeded.

SQL> REVOKE SELECT ANY TABLE FROM odile;

Revoke succeeded.
```

`DIRECTION` contient `RECEPTION` et `COMPTABILITE`. Odile n'a reçu qu'un rôle, elle en obtient trois :

```sqlplus
SQL> CONNECT odile/sapin
Connected.
SQL> SELECT * FROM session_roles;

ROLE
--------------------------------------------------------------------------------
DIRECTION
RECEPTION
COMPTABILITE

SQL> SELECT SUM(montant) FROM hotel.factures;

SUM(MONTANT)
------------
        2639
```

Et nous en avons profité pour lui retirer `SELECT ANY TABLE`, qui ne lui servait plus à rien. Personne ne perd jamais un droit avec plaisir : il vaut mieux donner le bon rôle **avant** de retirer le mauvais.

### Deux vues pour s'y retrouver

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN grantee FORMAT a14
SQL> COLUMN granted_role FORMAT a14
SQL> SELECT grantee, granted_role, admin_option, default_role FROM dba_role_privs
  2  WHERE granted_role IN ('RECEPTION', 'COMPTABILITE', 'DIRECTION') ORDER BY 2, 1;

GRANTEE        GRANTED_ROLE   ADM DEF
-------------- -------------- --- ---
DIRECTION      COMPTABILITE   NO  YES
LUCIE          COMPTABILITE   NO  YES
SYS            COMPTABILITE   YES YES
ODILE          DIRECTION      NO  YES
SYS            DIRECTION      YES YES
DIRECTION      RECEPTION      NO  YES
KARIM          RECEPTION      NO  YES
NADIA          RECEPTION      NO  YES
SYS            RECEPTION      YES YES

9 rows selected.

SQL> COLUMN role FORMAT a14
SQL> COLUMN table_name FORMAT a14
SQL> COLUMN column_name FORMAT a10
SQL> COLUMN privilege FORMAT a10
SQL> SELECT role, table_name, column_name, privilege FROM role_tab_privs WHERE role = 'RECEPTION' ORDER BY 2, 4, 3;

ROLE           TABLE_NAME     COLUMN_NAM PRIVILEGE
-------------- -------------- ---------- ----------
RECEPTION      CHAMBRES                  SELECT
RECEPTION      CLIENTS                   INSERT
RECEPTION      CLIENTS                   SELECT
RECEPTION      CLIENTS        COURRIEL   UPDATE
RECEPTION      CLIENTS        NOM        UPDATE
RECEPTION      RESERVATIONS              INSERT
RECEPTION      RESERVATIONS              SELECT
RECEPTION      RESERVATIONS              UPDATE

8 rows selected.
```

`DBA_ROLE_PRIVS` répond à « qui a quel rôle ? », et `ROLE_TAB_PRIVS` à « qu'y a-t-il dans ce trousseau ? ». Dans la première, remarquez `SYS` : celui qui crée un rôle le reçoit d'office, avec le droit de le distribuer (`ADMIN_OPTION`).

### Démasquer Tom

Au chapitre 23, la recherche des droits en `ANY` avait oublié `TOM`. Vous savez maintenant pourquoi. Comparez :

```sqlplus
SQL> SET PAGESIZE 50
SQL> COLUMN privilege FORMAT a30
SQL> SELECT privilege FROM dba_sys_privs WHERE grantee = 'TOM';

PRIVILEGE
------------------------------
UNLIMITED TABLESPACE

SQL> SELECT COUNT(DISTINCT privilege) AS pouvoirs FROM dba_sys_privs
  2  WHERE grantee = 'TOM' OR grantee IN (
  3    SELECT granted_role FROM dba_role_privs
  4    START WITH grantee = 'TOM'
  5    CONNECT BY PRIOR granted_role = grantee);

  POUVOIRS
----------
       237
```

Un seul privilège direct… et plus de deux cents en suivant ses rôles ! La seconde requête est un peu plus savante : `CONNECT BY` descend de rôle en rôle, comme on descendrait un arbre généalogique. Gardez-la précieusement. C'est elle, et non la première, qui répond à la question « que peut faire cette personne ? ».

### Un rôle sous clé

Une fois par an, Lucie supprime des factures annulées. Le reste du temps, ce droit ne lui sert à rien, sinon à commettre une erreur. On peut ranger une clé dans un tiroir fermé, avec un rôle **protégé par un mot de passe** :

```sqlplus
SQL> CREATE ROLE cloture IDENTIFIED BY "Bilan-Annuel-26";

Role created.

SQL> GRANT DELETE ON hotel.factures TO cloture;

Grant succeeded.

SQL> GRANT cloture TO lucie;

Grant succeeded.

SQL> ALTER USER lucie DEFAULT ROLE ALL EXCEPT cloture;

User altered.

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> DELETE FROM hotel.factures WHERE facture_id = 5;
DELETE FROM hotel.factures WHERE facture_id = 5
                  *
ERROR at line 1:
ORA-01031: insufficient privileges

SQL> SET ROLE comptabilite, cloture IDENTIFIED BY "Bilan-Annuel-26";

Role set.

SQL> DELETE FROM hotel.factures WHERE facture_id = 5;

1 row deleted.

SQL> ROLLBACK;

Rollback complete.
```

`DEFAULT ROLE ALL EXCEPT cloture` dit : « à la connexion, active tous ses rôles, sauf celui-là ». Le `DELETE` est refusé, jusqu'à ce que Lucie demande elle-même le rôle avec `SET ROLE`.

::: warning
`SET ROLE` **remplace** la liste des rôles actifs, il n'y ajoute rien. Si Lucie n'avait demandé que `cloture`, elle aurait perdu `comptabilite` pour le reste de la session. D'où les deux noms.
:::

### Le piège des procédures

Voici sans doute la question la plus posée sur les forums Oracle. Lucie peut lire les factures. Elle écrit une procédure qui lit les factures. Et…

```sqlplus
SQL> GRANT CREATE PROCEDURE TO lucie;

Grant succeeded.

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT COUNT(*) FROM hotel.factures;

  COUNT(*)
----------
         5

SQL> CREATE OR REPLACE PROCEDURE combien IS
  2    n NUMBER;
  3  BEGIN
  4    SELECT COUNT(*) INTO n FROM hotel.factures;
  5  END;
  6  /

Warning: Procedure created with compilation errors.

SQL> SHOW ERRORS
Errors for PROCEDURE COMBIEN:

LINE/COL ERROR
-------- -----------------------------------------------------------------
4/3      PL/SQL: SQL Statement ignored
4/37     PL/SQL: ORA-00942: table or view does not exist
SQL> DROP PROCEDURE combien;

Procedure dropped.

SQL> CONNECT / as sysdba
Connected.
SQL> REVOKE CREATE PROCEDURE FROM lucie;

Revoke succeeded.
```

« Table ou vue inexistante », alors qu'elle vient de la lire ! L'explication tient en une phrase : **dans une procédure, une fonction, un trigger ou une vue, les droits reçus par un rôle ne comptent pas.**

Est-ce un caprice ? Non. Un rôle peut être actif à dix heures et éteint à onze. Un programme enregistré dans la base doit, lui, marcher toujours. Oracle exige donc un droit solide, donné directement à la personne.

::: remember
Un ordre qui marche dans SQL*Plus et qui répond `ORA-00942` dans une procédure : cherchez un droit reçu par un rôle. Le remède est un `GRANT` direct au propriétaire de la procédure.
:::

### Les rôles livrés avec la base

Oracle arrive avec quelques dizaines de rôles déjà faits. Les trois plus célèbres :

```sqlplus
SQL> SET PAGESIZE 50
SQL> COLUMN grantee FORMAT a10
SQL> COLUMN privilege FORMAT a24
SQL> SELECT grantee, privilege FROM dba_sys_privs WHERE grantee IN ('CONNECT', 'RESOURCE') ORDER BY 1, 2;

GRANTEE    PRIVILEGE
---------- ------------------------
CONNECT    CREATE SESSION
CONNECT    SET CONTAINER
RESOURCE   CREATE CLUSTER
RESOURCE   CREATE INDEXTYPE
RESOURCE   CREATE OPERATOR
RESOURCE   CREATE PROCEDURE
RESOURCE   CREATE SEQUENCE
RESOURCE   CREATE TABLE
RESOURCE   CREATE TRIGGER
RESOURCE   CREATE TYPE

10 rows selected.

SQL> SELECT COUNT(*) FROM dba_sys_privs WHERE grantee = 'DBA';

  COUNT(*)
----------
       235
```

- `CONNECT` ne contient presque plus que `CREATE SESSION` ;
- `RESOURCE` permet de créer des tables, des procédures… : c'est un rôle de **développeur** ;
- `DBA` contient plus de deux cents privilèges. C'était le rôle de Tom, le stagiaire.

::: error
« Donne-lui `DBA`, on verra plus tard » est la phrase la plus chère de l'informatique. Ce rôle ne se donne qu'à un administrateur, nommément, et plus tard n'arrive jamais.
:::

### En résumé

- Un **rôle** regroupe les droits d'un métier ; on donne le rôle, pas les droits.
- Un rôle peut en contenir d'autres.
- `DBA_SYS_PRIVS` et `DBA_TAB_PRIVS` ne montrent que les droits **directs** : il faut aussi descendre les rôles.
- `SET ROLE` remplace la liste des rôles actifs.
- Les droits reçus par un rôle ne valent rien dans une procédure ou une vue.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les rôles qui existent | `DBA_ROLES` |
| qui a reçu quel rôle | `DBA_ROLE_PRIVS` |
| les droits objet d'un rôle | `ROLE_TAB_PRIVS` |
| les privilèges système d'un rôle | `ROLE_SYS_PRIVS` |
| les rôles contenus dans un rôle | `ROLE_ROLE_PRIVS` |
| les rôles actifs maintenant | `SESSION_ROLES` |
