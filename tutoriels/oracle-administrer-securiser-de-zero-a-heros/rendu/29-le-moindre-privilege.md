## Le moindre privilège

« Donner exactement ce qu'il faut, et rien de plus. » On appelle cela le **principe du moindre privilège**. Tout le monde l'approuve, et presque personne ne l'applique, pour une raison simple : comment savoir ce qu'*il faut* ?

Pour Karim, il suffisait de lui demander. Mais pour l'application de réservation, écrite il y a cinq ans par un prestataire disparu ? On n'ose rien retirer, de peur de tout casser. Alors on ne retire rien.

Il existe une bien meilleure méthode : **observer**.

### Espionner les droits utilisés

Le paquet `DBMS_PRIVILEGE_CAPTURE` note tous les privilèges dont quelqu'un se sert réellement. Demandons-lui de suivre le compte `HOTEL` :

```sqlplus
SQL> BEGIN
  2    DBMS_PRIVILEGE_CAPTURE.CREATE_CAPTURE(
  3      name      => 'APPLI',
  4      type      => DBMS_PRIVILEGE_CAPTURE.G_CONTEXT,
  5      condition => 'SYS_CONTEXT(''USERENV'', ''SESSION_USER'') = ''HOTEL''');
  6  END;
  7  /

PL/SQL procedure successfully completed.

SQL> EXEC DBMS_PRIVILEGE_CAPTURE.ENABLE_CAPTURE('APPLI')

PL/SQL procedure successfully completed.
```

La condition s'écrit comme un petit filtre : « quand l'utilisateur de la session est `HOTEL` ». Laissons maintenant l'application travailler :

```console
root@srv-appli:~# /opt/reservations/arrivees.sh
NOM                  CHAMBRE_ID ARRIVEE        NUITS
-------------------- ---------- --------- ----------
Marc Lefort                 101 28-DEC-26          1
Sofia Rossi                 201 28-DEC-26          4
Jean Petit                  102 29-DEC-26          2
Anne Dupin                  301 13-FEB-27          7
Paul Roche                  104 05-MAR-27          2
```

Dans la vraie vie, on attend. Une semaine au moins, et jusqu'à la clôture du mois s'il existe des traitements mensuels. Puis on arrête la capture, et on demande le rapport :

```sqlplus
SQL> EXEC DBMS_PRIVILEGE_CAPTURE.DISABLE_CAPTURE('APPLI')

PL/SQL procedure successfully completed.

SQL> EXEC DBMS_PRIVILEGE_CAPTURE.GENERATE_RESULT('APPLI')

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN sys_priv FORMAT a24
SQL> COLUMN used_role FORMAT a12
SQL> COLUMN path FORMAT a34
SQL> SELECT sys_priv, used_role FROM dba_used_sysprivs WHERE capture = 'APPLI';

SYS_PRIV                 USED_ROLE
------------------------ ------------
CREATE SESSION           CONNECT

SQL> SELECT sys_priv, path FROM dba_unused_sysprivs_path WHERE capture = 'APPLI' ORDER BY 1;

SYS_PRIV                 PATH
------------------------ ----------------------------------
CREATE CLUSTER           GRANT_PATH('HOTEL', 'RESOURCE')
CREATE INDEXTYPE         GRANT_PATH('HOTEL', 'RESOURCE')
CREATE OPERATOR          GRANT_PATH('HOTEL', 'RESOURCE')
CREATE PROCEDURE         GRANT_PATH('HOTEL', 'RESOURCE')
CREATE SEQUENCE          GRANT_PATH('HOTEL', 'RESOURCE')
CREATE TABLE             GRANT_PATH('HOTEL', 'RESOURCE')
CREATE TRIGGER           GRANT_PATH('HOTEL', 'RESOURCE')
CREATE TYPE              GRANT_PATH('HOTEL', 'RESOURCE')
CREATE VIEW              GRANT_PATH('HOTEL')
SET CONTAINER            GRANT_PATH('HOTEL', 'CONNECT')

10 rows selected.
```

L'application a besoin d'**un** seul privilège système : se connecter. Elle en a dix autres dont elle ne s'est jamais servie. La colonne `PATH` montre le chemin par lequel chacun est arrivé : `GRANT_PATH('HOTEL', 'RESOURCE')` se lit « `HOTEL` l'a reçu par le rôle `RESOURCE` ».

::: warning
« Pas utilisé pendant la capture » ne veut pas dire « inutile ». Si le bilan annuel se fait en janvier, une capture d'octobre ne le verra pas. Retirez, mais gardez sous la main l'ordre `GRANT` qui répare.
:::

### Un compte pour l'application

Il y a plus grave que ces dix privilèges. L'application se connecte avec le compte `HOTEL`, qui est le **propriétaire** des tables. Or un propriétaire n'a besoin d'aucune permission pour vider, modifier ou supprimer ce qui lui appartient. Aucun `REVOKE` n'y peut rien !

C'est l'erreur la plus répandue de toutes. La règle : **le compte qui possède les tables n'est jamais celui qui s'en sert.** Créons un compte pour le programme des arrivées, qui ne fait que lire :

```sqlplus
SQL> CREATE USER appli IDENTIFIED BY "Traineau-Rapide-1224" PROFILE application;

User created.

SQL> GRANT CREATE SESSION TO appli;

Grant succeeded.

SQL> GRANT SELECT ON hotel.reservations TO appli;

Grant succeeded.

SQL> GRANT SELECT ON hotel.clients TO appli;

Grant succeeded.

SQL> CREATE SYNONYM appli.reservations FOR hotel.reservations;

Synonym created.

SQL> CREATE SYNONYM appli.clients FOR hotel.clients;

Synonym created.
```

Les deux **synonymes** évitent de réécrire le programme : quand il demande `reservations`, Oracle comprend `hotel.reservations`. Il ne reste qu'à changer le nom et le mot de passe dans le script :

```console
root@srv-appli:~# sed -i 's/hotel\/hotel@/appli\/Traineau-Rapide-1224@/' /opt/reservations/arrivees.sh
root@srv-appli:~# chown root:root /opt/reservations/arrivees.sh
root@srv-appli:~# chmod 700 /opt/reservations/arrivees.sh
root@srv-appli:~# /opt/reservations/arrivees.sh
NOM                  CHAMBRE_ID ARRIVEE        NUITS
-------------------- ---------- --------- ----------
Marc Lefort                 101 28-DEC-26          1
Sofia Rossi                 201 28-DEC-26          4
Jean Petit                  102 29-DEC-26          2
Anne Dupin                  301 13-FEB-27          7
Paul Roche                  104 05-MAR-27          2
```

Même résultat à l'écran, risque cent fois plus petit. Celui qui volerait ce mot de passe pourrait lire deux tables, et c'est tout.

Nous en avons profité pour fermer le fichier : `chmod 700` signifie que seul `root` peut le lire. Un mot de passe écrit en clair dans un fichier lisible par tous n'est plus un mot de passe. Nous ferons encore mieux avec un portefeuille (*wallet*) dans la partie 6.

### Donner un geste, pas une table

Lucie marque les factures comme payées. Pour cela, elle a `UPDATE` sur `FACTURES`. Mais ce droit lui permet aussi de changer les montants… Ce qu'il faut lui donner, ce n'est pas le droit de *modifier la table*, c'est celui d'*encaisser une facture*. En PL/SQL, cela s'écrit :

```sqlplus
SQL> CREATE OR REPLACE PROCEDURE hotel.encaisser (p_facture NUMBER) IS
  2  BEGIN
  3    UPDATE factures SET payee = 'O' WHERE facture_id = p_facture AND payee = 'N';
  4    IF SQL%ROWCOUNT = 0 THEN
  5      RAISE_APPLICATION_ERROR(-20010, 'Facture inconnue ou deja payee');
  6    END IF;
  7  END;
  8  /

Procedure created.

SQL> GRANT EXECUTE ON hotel.encaisser TO comptabilite;

Grant succeeded.

SQL> REVOKE UPDATE ON hotel.factures FROM comptabilite;

Revoke succeeded.
```

Lucie n'a plus le droit de modifier la table, mais elle peut exécuter la procédure :

```sqlplus
SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> UPDATE hotel.factures SET montant = 1 WHERE facture_id = 3;
UPDATE hotel.factures SET montant = 1 WHERE facture_id = 3
             *
ERROR at line 1:
ORA-01031: insufficient privileges

SQL> EXEC hotel.encaisser(3)

PL/SQL procedure successfully completed.

SQL> EXEC hotel.encaisser(3)
BEGIN hotel.encaisser(3); END;

*
ERROR at line 1:
ORA-20010: Facture inconnue ou deja payee
ORA-06512: at "HOTEL.ENCAISSER", line 5
ORA-06512: at line 1

SQL> SELECT facture_id, montant, payee FROM hotel.factures WHERE facture_id = 3;

FACTURE_ID    MONTANT P
---------- ---------- -
         3        945 O

SQL> COMMIT;

Commit complete.
```

Comment une procédure peut-elle réussir là où Lucie échoue ? Parce qu'elle s'exécute avec les droits de son **propriétaire**, `HOTEL`. C'est le guichet de la banque : vous ne pouvez pas entrer dans le coffre, mais le guichetier y va pour vous, et seulement pour les opérations prévues. Remarquez qu'il refuse même d'encaisser deux fois.

::: remember
Une procédure est le moyen le plus fin de donner un droit : on n'autorise plus un verbe sur une table, mais une action de votre métier, avec ses contrôles.
:::

### L'autre sorte de procédure

Le guichetier a un défaut : il a toutes les clés de la banque. Si l'on peut lui faire faire autre chose que prévu, c'est un désastre. Pour un outil général, on préfère une procédure qui travaille avec les droits de **celui qui l'appelle** :

```sqlplus
SQL> CREATE OR REPLACE PROCEDURE hotel.compter (p_table VARCHAR2) AUTHID CURRENT_USER IS
  2    n NUMBER;
  3  BEGIN
  4    EXECUTE IMMEDIATE 'SELECT COUNT(*) FROM hotel.' || DBMS_ASSERT.SIMPLE_SQL_NAME(p_table) INTO n;
  5    DBMS_OUTPUT.PUT_LINE(p_table || ' : ' || n);
  6  END;
  7  /

Procedure created.

SQL> GRANT EXECUTE ON hotel.compter TO comptabilite;

Grant succeeded.

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SET SERVEROUTPUT ON
SQL> EXEC hotel.compter('factures')
factures : 5

PL/SQL procedure successfully completed.

SQL> EXEC hotel.compter('employes')
BEGIN hotel.compter('employes'); END;

*
ERROR at line 1:
ORA-00942: table or view does not exist
ORA-06512: at "HOTEL.COMPTER", line 4
ORA-06512: at line 1
```

`AUTHID CURRENT_USER` change tout. Lucie compte les factures, car elle a le droit de les lire. Elle ne compte pas les employés, car elle n'a aucun droit sur eux, et la procédure ne lui en prête pas.

| | Droits du propriétaire | Droits de l'appelant |
|---|---|---|
| S'écrit | par défaut (`AUTHID DEFINER`) | `AUTHID CURRENT_USER` |
| Travaille avec les droits | de son propriétaire | de celui qui l'appelle |
| Sert à | offrir une action précise | partager un outil |

Et `DBMS_ASSERT`, au milieu ? Il vérifie que le nom reçu est bien un nom de table, et pas un morceau de SQL malveillant. C'est notre premier contact avec l'**injection**, à laquelle le chapitre 35 est consacré.

### En résumé

- Pour savoir ce dont quelqu'un a besoin, on observe : `DBMS_PRIVILEGE_CAPTURE`.
- Le propriétaire des tables et le compte de l'application sont **deux** comptes.
- Un synonyme évite de réécrire les programmes.
- Une procédure donne une action, au lieu d'un droit sur une table.
- `AUTHID CURRENT_USER` : la procédure ne prête aucun droit.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les captures existantes | `DBA_PRIV_CAPTURES` |
| les privilèges utilisés | `DBA_USED_PRIVS`, `DBA_USED_SYSPRIVS`, `DBA_USED_OBJPRIVS` |
| les privilèges inutiles | `DBA_UNUSED_PRIVS`, `DBA_UNUSED_SYSPRIVS_PATH` |
| si une procédure est « propriétaire » ou « appelant » | colonne `AUTHID` de `DBA_PROCEDURES` |
| les synonymes | `DBA_SYNONYMS` |
