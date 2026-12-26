## L'audit fin

Le bijoutier de la grande rue a deux alarmes. Celle de la porte sonne dès qu'on entre. Avec trente clients par jour, plus personne ne l'écoute. Celle de la vitrine aux diamants, elle, est muette toute l'année. Le jour où elle sonne, tout le monde court.

La politique du chapitre précédent est une alarme de porte : elle réagit à *toute* lecture de la table des clients. Or ce qui nous inquiète, c'est une seule colonne, `CARTE`. Il nous faut l'alarme de la vitrine.

Elle s'appelle l'**audit fin** (en anglais *fine-grained auditing*, ou FGA), et se règle avec le paquet `DBMS_FGA`.

### Surveiller une colonne

```sqlplus
SQL> BEGIN
  2    DBMS_FGA.ADD_POLICY(
  3      object_schema => 'HOTEL',
  4      object_name   => 'CLIENTS',
  5      policy_name   => 'CARTE_REGARDEE',
  6      audit_column  => 'CARTE');
  7  END;
  8  /

PL/SQL procedure successfully completed.
```

Une table, un nom de politique, une colonne. Pas besoin de l'activer : elle l'est dès sa création. Testons avec quatre requêtes, deux innocentes et deux qui touchent à la carte. Saurez-vous dire lesquelles ?

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT nom, courriel FROM hotel.clients_reception WHERE nom LIKE 'A%';

NOM                  COURRIEL
-------------------- ----------------------------
Anne Dupin           a.dupin@exemple.fr

SQL> SELECT nom, carte FROM hotel.clients_reception WHERE nom LIKE 'A%';

NOM                  CARTE
-------------------- -------------------
Anne Dupin           ****-****-****-7890

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT COUNT(*) FROM hotel.clients;

  COUNT(*)
----------
         7

SQL> SELECT nom FROM hotel.clients WHERE carte LIKE '4970%';

NOM
--------------------
Anne Dupin
Paul Roche
Ines Moreau
Marc Lefort
Sofia Rossi
Jean Petit

6 rows selected.
```

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 60
SQL> COLUMN heure FORMAT a5
SQL> COLUMN db_user FORMAT a8
SQL> COLUMN sql_text FORMAT a50 WORD_WRAPPED
SQL> SELECT TO_CHAR(timestamp, 'HH24:MI') AS heure, db_user, sql_text
  2  FROM dba_fga_audit_trail ORDER BY extended_timestamp;

HEURE DB_USER  SQL_TEXT
----- -------- --------------------------------------------------
08:05 KARIM    SELECT nom, carte FROM hotel.clients_reception
               WHERE nom LIKE 'A%'

08:05 LUCIE    SELECT nom FROM hotel.clients WHERE carte LIKE
               '4970%'
```

Deux lignes seulement.

- Karim, quand il demande un courriel : rien. Quand il demande la carte : noté. Il n'a pourtant vu que des étoiles, grâce au chapitre 33. La demande suffit.
- Lucie, quand elle compte les clients : rien. Mais sa seconde requête est notée, alors que la carte n'est **pas affichée** : elle sert dans le `WHERE`. Et c'est très bien ainsi. En essayant `LIKE '4970-1%'`, puis `LIKE '4970-10%'`, on devine un numéro chiffre par chiffre sans jamais l'afficher !

::: info
Notez l'adresse : `DBA_FGA_AUDIT_TRAIL`. En mode mixte, l'audit fin a sa propre vue. Dans une base passée en mode *pur*, ces lignes rejoindraient `UNIFIED_AUDIT_TRAIL`.
:::

### Le piège de la piste trop bavarde

Voici comment travaille une vraie application : elle ne colle pas la valeur dans la requête, elle la passe à côté, dans une **variable liée**.

```sqlplus
user@srv-appli:~$ sqlplus appli/"Traineau-Rapide-1224"@//192.168.60.10:1521/ORCL
Last Successful login time: Mon Dec 28 2026 08:05:15 +00:00

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> VARIABLE c VARCHAR2(19)
SQL> EXEC :c := '4970-1012-3456-7890'

PL/SQL procedure successfully completed.

SQL> SELECT nom FROM hotel.clients WHERE carte = :c;

NOM
--------------------
Anne Dupin
```

Le texte de la requête ne contient que `:c`. On pourrait croire que le numéro échappe à la piste…

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 60
SQL> COLUMN heure FORMAT a5
SQL> COLUMN db_user FORMAT a8
SQL> COLUMN sql_text FORMAT a50 WORD_WRAPPED
SQL> COLUMN sql_bind FORMAT a28
SQL> SELECT db_user, sql_text, sql_bind
  2  FROM dba_fga_audit_trail WHERE db_user = 'APPLI';

DB_USER  SQL_TEXT                                           SQL_BIND
-------- -------------------------------------------------- ----------------------------
APPLI    SELECT nom FROM hotel.clients WHERE carte = :c      #1(19):4970-1012-3456-7890
```

La colonne `SQL_BIND` se lit ainsi : variable n° 1, longueur 19, puis la valeur. C'est précieux pour une enquête : on sait *quel* client a été cherché. Et c'est ennuyeux, car notre piste contient maintenant un numéro de carte entier, en clair, dans une table que nous n'avions pas prévu de protéger.

À vous de choisir. Le paramètre `audit_trail` propose :

- `DBMS_FGA.DB + DBMS_FGA.EXTENDED` : avec le texte et les valeurs. C'est le réglage par défaut ;
- `DBMS_FGA.DB` : qui, quand, quelle politique, mais ni texte ni valeurs.

Pour des numéros de carte, le second est plus sage.

### Faire sonner l'alarme

Une trace que l'on lit le vendredi, c'est bien. Être prévenu tout de suite, c'est mieux. L'audit fin sait appeler une procédure de votre choix, le **gestionnaire** (*handler*). Écrivons-en une toute simple, qui remplit un registre :

```sqlplus
SQL> CREATE TABLE hotel.alertes (quand DATE, qui VARCHAR2(30), politique VARCHAR2(30));

Table created.

SQL> CREATE OR REPLACE PROCEDURE hotel.sonner(
  2    proprietaire VARCHAR2, objet VARCHAR2, politique VARCHAR2) AS
  3    PRAGMA AUTONOMOUS_TRANSACTION;
  4  BEGIN
  5    INSERT INTO hotel.alertes
  6    VALUES (SYSDATE, SYS_CONTEXT('USERENV', 'SESSION_USER'), politique);
  7    COMMIT;
  8  END;
  9  /

Procedure created.
```

Trois paramètres, toujours les mêmes, qu'Oracle remplira : le propriétaire, l'objet, la politique. Quant à `PRAGMA AUTONOMOUS_TRANSACTION`, il permet à la procédure de valider son propre travail sans valider celui de l'utilisateur. Sans lui, un `ROLLBACK` du voleur effacerait aussi l'alerte !

Dans la vraie vie, vous enverriez plutôt un courriel ou un message à l'astreinte. L'idée est la même.

On ne modifie pas une politique fine : on la supprime, puis on la recrée.

```sqlplus
SQL> EXEC DBMS_FGA.DROP_POLICY('HOTEL', 'CLIENTS', 'CARTE_REGARDEE')

PL/SQL procedure successfully completed.

SQL> BEGIN
  2    DBMS_FGA.ADD_POLICY(
  3      object_schema   => 'HOTEL',
  4      object_name     => 'CLIENTS',
  5      policy_name     => 'CARTE_REGARDEE',
  6      audit_column    => 'CARTE',
  7      audit_condition => 'SYS_CONTEXT(''USERENV'', ''SESSION_USER'') <> ''APPLI''',
  8      audit_trail     => DBMS_FGA.DB,
  9      handler_schema  => 'HOTEL',
 10      handler_module  => 'SONNER');
 11  END;
 12  /

PL/SQL procedure successfully completed.
```

Au passage, nous avons ajouté une **condition** : l'application, qui consulte cette table toute la journée, ne fera pas sonner. (Rassurez-vous, `APPLI_AILLEURS` la surveille toujours si elle se promène.)

```sqlplus
SQL> CONNECT appli/"Traineau-Rapide-1224"
Connected.
SQL> SELECT carte FROM hotel.clients WHERE nom LIKE 'A%';

CARTE
-------------------
****-****-****-7890

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT carte FROM hotel.clients WHERE nom LIKE 'A%';

CARTE
-------------------
****-****-****-7890

SQL> CONNECT / AS SYSDBA
Connected.
SQL> COLUMN qui FORMAT a10
SQL> SELECT TO_CHAR(quand, 'HH24:MI') AS heure, qui, politique FROM hotel.alertes;

HEURE QUI        POLITIQUE
----- ---------- ------------------------------
08:05 LUCIE      CARTE_REGARDEE
```

L'application est passée en silence. Lucie a fait sonner.

### Une alarme en panne ferme la boutique

Que se passe-t-il si la procédure elle-même échoue ? Cassons son registre, pour voir :

```sqlplus
SQL> ALTER TABLE hotel.alertes RENAME TO vieilles_alertes;

Table altered.

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT nom, carte FROM hotel.clients;
SELECT nom, carte FROM hotel.clients
*
ERROR at line 1:
ORA-28144: Failed to execute fine-grained audit handler
ORA-06550: line 1, column 13:
PLS-00905: object HOTEL.SONNER is invalid
ORA-06550: line 1, column 7:
PL/SQL: Statement ignored

SQL> SELECT nom FROM hotel.clients WHERE nom LIKE 'A%';

NOM
--------------------
Anne Dupin
```

::: error
**ORA-28144: Failed to execute fine-grained audit handler.** La lecture de la carte est **refusée**, parce que l'alarme n'a pas pu sonner. La seconde requête, elle, ne touche pas à la carte, et passe sans encombre.
:::

C'est logique : mieux vaut fermer la vitrine que la laisser sans surveillance. Mais imaginez la scène avec un gestionnaire qui envoie un courriel, le jour où le serveur de messagerie est arrêté. Plus personne ne peut payer. Et l'erreur, vue du guichet, est incompréhensible.

D'où trois conseils : un gestionnaire doit être **court**, il doit **attraper ses propres erreurs** (`EXCEPTION WHEN OTHERS`) si l'activité passe avant l'alarme, et il ne doit jamais **attendre** un autre serveur. Il écrit dans une table, et un job du chapitre 15 se charge d'envoyer les courriels.

Réparons :

```sqlplus
SQL> ALTER TABLE hotel.vieilles_alertes RENAME TO alertes;

Table altered.

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT nom, carte FROM hotel.clients WHERE nom LIKE 'A%';

NOM                  CARTE
-------------------- -------------------
Anne Dupin           ****-****-****-7890
```

### Laquelle choisir ?

| | Audit unifié | Audit fin |
|---|---|---|
| Surveille | des actions, des droits, des objets | des lignes et des colonnes précises |
| Voit `SYS` | oui | **non** |
| Peut agir | non, il note | oui, il appelle votre procédure |
| Risque | trop de lignes | un gestionnaire en panne |
| Pour quoi | l'ordinaire, partout | un ou deux trésors |

La ligne « Voit `SYS` » a son importance : l'audit fin ignore l'administrateur. Voilà pourquoi la politique `GESTES_SYS` du chapitre 41 reste indispensable. L'un ne remplace pas l'autre.

### À vous de jouer

Un bruit court à l'hôtel : quelqu'un baisserait le prix d'une chambre, réserverait pour un ami, puis remettrait le prix d'origine. Écrivez une politique qui note les **modifications** de `PRIX_NUIT` dans `HOTEL.CHAMBRES`, mais pas les lectures. Indice : le paramètre `statement_types` vaut `SELECT` si l'on ne dit rien.

::: question
**Correction**

```sqlplus
SQL> BEGIN
  2    DBMS_FGA.ADD_POLICY(
  3      object_schema   => 'HOTEL',
  4      object_name     => 'CHAMBRES',
  5      policy_name     => 'PRIX_TOUCHE',
  6      audit_column    => 'PRIX_NUIT',
  7      statement_types => 'UPDATE');
  8  END;
  9  /

PL/SQL procedure successfully completed.
```

Pour l'essai, prêtons deux droits à Lucie, le temps d'une fausse manœuvre :

```sqlplus
SQL> GRANT UPDATE ON hotel.chambres TO lucie;

Grant succeeded.

SQL> GRANT SELECT ON hotel.chambres TO lucie;

Grant succeeded.

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT prix_nuit FROM hotel.chambres WHERE chambre_id = 101;

 PRIX_NUIT
----------
        68

SQL> UPDATE hotel.chambres SET prix_nuit = 5 WHERE chambre_id = 101;

1 row updated.

SQL> ROLLBACK;

Rollback complete.

SQL> CONNECT / AS SYSDBA
Connected.
SQL> REVOKE UPDATE, SELECT ON hotel.chambres FROM lucie;

Revoke succeeded.
```

Vérifions, et profitons-en pour lister nos politiques :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 60
SQL> COLUMN heure FORMAT a5
SQL> COLUMN db_user FORMAT a8
SQL> COLUMN sql_text FORMAT a50 WORD_WRAPPED
SQL> COLUMN statement_type HEADING 'TYPE'
SQL> SELECT db_user, statement_type, sql_text FROM dba_fga_audit_trail
  2  WHERE policy_name = 'PRIX_TOUCHE';

DB_USER  TYPE    SQL_TEXT
-------- ------- --------------------------------------------------
LUCIE    UPDATE  UPDATE hotel.chambres SET prix_nuit = 5 WHERE
                 chambre_id = 101

SQL> COLUMN object_name FORMAT a10
SQL> COLUMN policy_name FORMAT a16
SQL> COLUMN policy_column FORMAT a14
SQL> SELECT object_name, policy_name, enabled, policy_column, sel, upd
  2  FROM dba_audit_policies ORDER BY 1;

OBJECT_NAM POLICY_NAME      ENA POLICY_COLUMN  SEL UPD
---------- ---------------- --- -------------- --- ---
CHAMBRES   PRIX_TOUCHE      YES PRIX_NUIT      NO  YES
CLIENTS    CARTE_REGARDEE   YES CARTE          YES NO
```

Remarquez que la modification a été annulée par `ROLLBACK`, et que la trace est toujours là. Le bruit qui court va s'arrêter tout seul.
:::

::: remember
**L'audit fin se garde pour les trésors.** Une colonne, une condition, une alarme courte. Et n'oubliez pas que la piste peut contenir elle-même ce que vous cherchez à protéger.
:::

### En résumé

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les politiques fines et ce qu'elles visent | `DBA_AUDIT_POLICIES` |
| leurs colonnes, une par ligne | `DBA_AUDIT_POLICY_COLUMNS` |
| ce qu'elles ont noté | `DBA_FGA_AUDIT_TRAIL` |
| les valeurs passées à la requête | colonne `SQL_BIND` de la piste |

Nos caméras tournent, et les bandes s'accumulent. Où sont-elles rangées ? Pour combien de temps ? Et si l'intrus emporte le magnétoscope ? C'est le sujet du chapitre 43.
