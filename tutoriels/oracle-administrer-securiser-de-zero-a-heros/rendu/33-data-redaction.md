## Les cartes bancaires masquées : Data Redaction

Lucie, à la comptabilité, rapproche les paiements de la banque avec les factures. Sur le relevé, la banque écrit : « carte finissant par 7890, 1 050 € ». Lucie a donc besoin de voir à quel client appartient la carte qui finit par 7890. Donnons-lui la table des clients :

```sqlplus
SQL> GRANT SELECT ON hotel.clients TO comptabilite;

Grant succeeded.

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT nom, carte FROM hotel.clients WHERE client_id <= 3;

NOM                  CARTE
-------------------- -------------------
Anne Dupin           4970-1012-3456-7890
Paul Roche           4970-2023-4567-8901
Ines Moreau          4970-3034-5678-9012
```

Elle avait besoin de quatre chiffres. Nous lui en avons donné seize. Et pas seulement à l'écran : dans ses exports Excel, dans ses impressions, dans la mémoire de son ordinateur.

Une vue, comme au chapitre 31 ? Ce serait une solution. Mais les cartes sont lues par la réception, la comptabilité, l'application web, et demain par un outil dont personne ne nous a encore parlé. Il faudrait une vue par usage, et convaincre chaque programme de lire la bonne. Cette fois encore, mieux vaut une règle posée **sur la table**.

### Le marqueur noir

Vous avez déjà vu ces documents officiels où des phrases entières sont barrées au marqueur noir ? L'original existe toujours, intact, dans une armoire. C'est la **photocopie** qu'on vous donne qui est barrée, et barrée au moment où on la fait.

**Data Redaction** (*to redact* : caviarder) fait exactement cela. La carte reste entière dans la table. Oracle passe le marqueur au tout dernier moment, quand la valeur part vers l'utilisateur.

::: info
**Quelle différence avec VPD ?**

VPD décide **quelles lignes** vous recevez, ou vide une colonne. Data Redaction laisse la ligne et la colonne, mais **déforme la valeur** : `****-****-****-7890`. Avec VPD, Lucie n'aurait rien eu du tout, et elle a besoin de la fin du numéro.
:::

### Poser le masque

Comme pour VPD, on pose une politique sur la table. Le paquet s'appelle `DBMS_REDACT` :

```sqlplus
SQL> BEGIN
  2    DBMS_REDACT.ADD_POLICY(
  3      object_schema       => 'HOTEL',
  4      object_name         => 'CLIENTS',
  5      policy_name         => 'CARTES_MASQUEES',
  6      column_name         => 'CARTE',
  7      function_type       => DBMS_REDACT.PARTIAL,
  8      function_parameters => 'VVVVFVVVVFVVVVFVVVV,VVVV-VVVV-VVVV-VVVV,*,1,12',
  9      expression          => 'SYS_CONTEXT(''SYS_SESSION_ROLES'', ''DIRECTION'') = ''FALSE''');
 10  END;
 11  /

PL/SQL procedure successfully completed.
```

Les quatre premières lignes disent où : la colonne `CARTE` de `HOTEL.CLIENTS`. Les trois suivantes méritent une loupe.

**`function_type`** choisit la sorte de masque :

| Type | Ce que voit l'utilisateur |
|------|---------------------------|
| `FULL` | rien : une espace pour un texte, `0` pour un nombre, une date fixe pour une date |
| `PARTIAL` | une partie de la valeur |
| `REGEXP` | la valeur transformée par une expression régulière |
| `RANDOM` | une valeur au hasard, différente à chaque lecture |
| `NULLIFY` | `NULL` |

**`function_parameters`** décrit le masque partiel, en cinq morceaux séparés par des virgules :

1. `VVVVFVVVVFVVVVFVVVV` : la forme de la valeur. `V` est un caractère qui compte, `F` un caractère de décoration (nos tirets) ;
2. `VVVV-VVVV-VVVV-VVVV` : la forme de l'affichage ;
3. `*` : le marqueur ;
4. `1` et `12` : du premier au douzième `V`. Les quatre derniers restent lisibles.

**`expression`** dit **quand** masquer. Ici : quand le rôle `DIRECTION` n'est pas actif dans la session. Contrairement à VPD, pas besoin d'écrire une fonction, une simple condition suffit.

```sqlplus
SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT nom, carte FROM hotel.clients WHERE client_id <= 3;

NOM                  CARTE
-------------------- -------------------
Anne Dupin           ****-****-****-7890
Paul Roche           ****-****-****-8901
Ines Moreau          ****-****-****-9012

SQL> CONNECT odile/"trois sapins dans la brume"
Connected.
SQL> SELECT nom, carte FROM hotel.clients WHERE client_id <= 3;

NOM                  CARTE
-------------------- -------------------
Anne Dupin           4970-1012-3456-7890
Paul Roche           4970-2023-4567-8901
Ines Moreau          4970-3034-5678-9012
```

La même table, la même requête : Lucie reçoit la photocopie barrée, Odile l'original. Lucie peut faire ses rapprochements, et si son écran reste allumé pendant la pause, personne n'emporte de numéro de carte.

### Oh non, la vitrine est cassée !

Il est 14 heures, tout va bien, et le téléphone sonne. C'est la réception.

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT * FROM hotel.clients_reception;
SELECT * FROM hotel.clients_reception
                    *
ERROR at line 1:
ORA-28094: SQL construct not supported by data redaction
```

`ORA-28094`. Rappelez-vous la vue du chapitre 31 : elle calculait elle-même le masque, avec `'****-****-****-' || SUBSTR(carte, -4)`. Or Oracle refuse de sortir d'une vue une colonne **calculée** à partir d'une colonne caviardée. Il ne sait pas s'il doit masquer avant ou après le calcul, alors il refuse. Même Odile, qui n'est pas masquée, reçoit cette erreur.

La solution est agréable : la vue n'a plus besoin de faire le travail. Qu'elle donne la colonne telle quelle, et la politique s'en occupera :

```sqlplus
SQL> CREATE OR REPLACE VIEW hotel.clients_reception AS
  2    SELECT client_id, nom, courriel, carte FROM hotel.clients;

View created.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT * FROM hotel.clients_reception WHERE client_id <= 3;

 CLIENT_ID NOM                  COURRIEL                     CARTE
---------- -------------------- ---------------------------- -------------------
         1 Anne Dupin           a.dupin@exemple.fr           ****-****-****-7890
         2 Paul Roche           paul.roche@exemple.fr        ****-****-****-8901
         3 Ines Moreau          ines.moreau@exemple.fr       ****-****-****-9012
```

`CREATE OR REPLACE VIEW` remplace la vue en gardant les droits déjà donnés, et Karim retrouve sa vitrine sans que nous ayons à refaire un seul `GRANT`.

::: warning
**Avant de poser une politique, cherchez les vues.**

`DBA_DEPENDENCIES` vous dit quelles vues lisent la table (chapitre 31). Relisez chacune d'elles : toute colonne calculée à partir de la colonne masquée cessera de fonctionner. Le bon moment pour le découvrir est la veille, pas à 14 heures.
:::

### Un deuxième masque, avec une exception

Lucie n'a pas besoin non plus des adresses de courriel : elle n'écrit pas aux clients. On ne peut poser qu'**une** politique par table, mais elle peut masquer plusieurs colonnes. On l'agrandit avec `ALTER_POLICY`. Pour un courriel, le type `REGEXP` convient bien, et Oracle fournit des modèles tout prêts :

```sqlplus
SQL> BEGIN
  2    DBMS_REDACT.ALTER_POLICY(
  3      object_schema         => 'HOTEL',
  4      object_name           => 'CLIENTS',
  5      policy_name           => 'CARTES_MASQUEES',
  6      action                => DBMS_REDACT.ADD_COLUMN,
  7      column_name           => 'COURRIEL',
  8      function_type         => DBMS_REDACT.REGEXP,
  9      regexp_pattern        => DBMS_REDACT.RE_PATTERN_EMAIL_ADDRESS,
 10      regexp_replace_string => DBMS_REDACT.RE_REDACT_EMAIL_NAME,
 11      regexp_position       => DBMS_REDACT.RE_BEGINNING,
 12      regexp_occurrence     => DBMS_REDACT.RE_FIRST);
 13  END;
 14  /

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN courriel FORMAT a28
SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT nom, courriel, carte FROM hotel.clients WHERE client_id <= 3;

NOM                  COURRIEL                     CARTE
-------------------- ---------------------------- -------------------
Anne Dupin           xxxx@exemple.fr              ****-****-****-7890
Paul Roche           xxxx@exemple.fr              ****-****-****-8901
Ines Moreau          xxxx@exemple.fr              ****-****-****-9012
```

Parfait pour Lucie. Mais Karim ? Lui, il écrit aux clients, et la politique masque tout le monde sauf la direction ! Il faut une condition différente pour cette seule colonne. Depuis la version 12.2, on peut lui donner un nom et l'attacher à la colonne :

```sqlplus
SQL> BEGIN
  2    DBMS_REDACT.CREATE_POLICY_EXPRESSION(
  3      policy_expression_name => 'SAUF_RECEPTION',
  4      expression             => 'SYS_CONTEXT(''SYS_SESSION_ROLES'', ''RECEPTION'') = ''FALSE''');
  5    DBMS_REDACT.APPLY_POLICY_EXPR_TO_COL(
  6      object_schema          => 'HOTEL',
  7      object_name            => 'CLIENTS',
  8      column_name            => 'COURRIEL',
  9      policy_expression_name => 'SAUF_RECEPTION');
 10  END;
 11  /

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN courriel FORMAT a28
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT nom, courriel, carte FROM hotel.clients_reception WHERE client_id <= 3;

NOM                  COURRIEL                     CARTE
-------------------- ---------------------------- -------------------
Anne Dupin           a.dupin@exemple.fr           ****-****-****-7890
Paul Roche           paul.roche@exemple.fr        ****-****-****-8901
Ines Moreau          ines.moreau@exemple.fr       ****-****-****-9012

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT nom, courriel, carte FROM hotel.clients WHERE client_id <= 3;

NOM                  COURRIEL                     CARTE
-------------------- ---------------------------- -------------------
Anne Dupin           xxxx@exemple.fr              ****-****-****-7890
Paul Roche           xxxx@exemple.fr              ****-****-****-8901
Ines Moreau          xxxx@exemple.fr              ****-****-****-9012
```

La carte suit toujours la condition de la politique ; le courriel suit la sienne. Karim lit les courriels et pas les cartes, Lucie ne lit ni les uns ni les autres. Et Odile ? Elle lit tout : souvenez-vous, au chapitre 27, le rôle `DIRECTION` a **reçu** le rôle `RECEPTION`, donc il est actif chez elle aussi.

### Ce que le marqueur ne cache pas

Data Redaction est un excellent outil, à condition de ne pas lui demander ce qu'il ne fait pas. Voici Lucie, un peu curieuse :

```sqlplus
SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT nom, carte FROM hotel.clients WHERE carte LIKE '4970-2023%';

NOM                  CARTE
-------------------- -------------------
Paul Roche           ****-****-****-8901
```

Regardez bien. La carte affichée est masquée… mais la condition `WHERE` a travaillé sur la **vraie** valeur ! En posant des questions l'une après l'autre (« commence-t-elle par 4970-20 ? par 4970-21 ? »), on peut reconstituer un numéro entier, chiffre par chiffre. C'est le jeu du « plus grand, plus petit ».

::: error
**Data Redaction n'arrête pas quelqu'un qui peut écrire ses propres requêtes SQL et qui est décidé à tricher.**

C'est un masque pour les écrans, les rapports et les applications, là où l'utilisateur ne choisit pas la requête. Pour quelqu'un qui tape du SQL librement, retirez la colonne (une vue sans la carte, ou un droit par colonne) ou utilisez VPD.
:::

Une autre ruse consisterait à copier la table, pour regarder la copie tranquillement :

```sqlplus
SQL> GRANT CREATE TABLE TO lucie;

Grant succeeded.

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> CREATE TABLE copie AS SELECT nom, carte FROM hotel.clients;
CREATE TABLE copie AS SELECT nom, carte FROM hotel.clients
                                                   *
ERROR at line 1:
ORA-28081: Insufficient privileges - the command references a redacted object.

SQL> CONNECT / as sysdba
Connected.
SQL> REVOKE CREATE TABLE FROM lucie;

Revoke succeeded.
```

Là, Oracle a vu venir le coup. Une copie contiendrait des étoiles à la place des cartes, et tout le monde croirait que ce sont les vraies données. Il refuse donc d'écrire une valeur caviardée où que ce soit. (Nous avons repris à Lucie le droit de créer des tables : il ne servait qu'à l'essai.)

::: question
**Et mes sauvegardes ? Et Data Pump ?**

RMAN copie des blocs, pas des lignes : il ne voit pas les masques, et vos sauvegardes sont complètes. Data Pump, lui, lit les tables. S'il est lancé par un compte masqué, il échoue avec `ORA-28081`. Le privilège `EXEMPT REDACTION POLICY` sert à cela, et le rôle `DATAPUMP_EXP_FULL_DATABASE` le contient. Vérifiez donc qui possède ce rôle.
:::

### Voir les masques en place

```sqlplus
SQL> SET LINESIZE 100
SQL> COLUMN object_name FORMAT a10
SQL> COLUMN policy_name FORMAT a16
SQL> COLUMN enable FORMAT a7
SQL> SELECT object_name, policy_name, enable FROM redaction_policies;

OBJECT_NAM POLICY_NAME      ENABLE
---------- ---------------- -------
CLIENTS    CARTES_MASQUEES  YES

SQL> COLUMN column_name FORMAT a10
SQL> COLUMN function_type FORMAT a18
SQL> COLUMN function_parameters FORMAT a52
SQL> SELECT column_name, function_type, function_parameters FROM redaction_columns ORDER BY 1;

COLUMN_NAM FUNCTION_TYPE      FUNCTION_PARAMETERS
---------- ------------------ ----------------------------------------------------
CARTE      PARTIAL REDACTION  VVVVFVVVVFVVVVFVVVV,VVVV-VVVV-VVVV-VVVV,*,1,12
COURRIEL   REGEXP REDACTION

SQL> COLUMN policy_expression_name FORMAT a22
SQL> COLUMN expression FORMAT a56
SQL> SELECT policy_expression_name, column_name, expression FROM redaction_expressions;

POLICY_EXPRESSION_NAME COLUMN_NAM EXPRESSION
---------------------- ---------- --------------------------------------------------------
SAUF_RECEPTION         COURRIEL   SYS_CONTEXT('SYS_SESSION_ROLES', 'RECEPTION') = 'FALSE'
```

Trois vues, trois niveaux : la politique, ses colonnes, et les conditions nommées. Et comme pour VPD, `SYS` voit toujours les vraies valeurs.

### À vous de jouer

Odile voudrait que les montants des factures ne soient lisibles que pendant la clôture des comptes. Au chapitre 27, nous avons créé un rôle protégé par un mot de passe, `CLOTURE`, que Lucie n'active qu'à ce moment-là. Posez sur `HOTEL.FACTURES` une politique `MONTANTS`, qui masque **entièrement** la colonne `MONTANT` tant que ce rôle n'est pas actif. Vérifiez avec Lucie, avant et après avoir activé le rôle. Puis supprimez la politique avec `DROP_POLICY` : Odile a changé d'avis, comme souvent.

::: question
**Correction**

```sqlplus
SQL> BEGIN
  2    DBMS_REDACT.ADD_POLICY(
  3      object_schema => 'HOTEL',
  4      object_name   => 'FACTURES',
  5      policy_name   => 'MONTANTS',
  6      column_name   => 'MONTANT',
  7      function_type => DBMS_REDACT.FULL,
  8      expression    => 'SYS_CONTEXT(''SYS_SESSION_ROLES'', ''CLOTURE'') = ''FALSE''');
  9  END;
 10  /

PL/SQL procedure successfully completed.

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT facture_id, montant FROM hotel.factures WHERE facture_id <= 3;

FACTURE_ID    MONTANT
---------- ----------
         1          0
         2          0
         3          0

SQL> SELECT SUM(montant) FROM hotel.factures;

SUM(MONTANT)
------------
           0

SQL> SET ROLE comptabilite, cloture IDENTIFIED BY "Bilan-Annuel-26";

Role set.

SQL> SELECT facture_id, montant FROM hotel.factures WHERE facture_id <= 3;

FACTURE_ID    MONTANT
---------- ----------
         1       1050
         2        184
         3        945

SQL> SELECT SUM(montant) FROM hotel.factures;

SUM(MONTANT)
------------
        2775

SQL> CONNECT / as sysdba
Connected.
SQL> EXEC DBMS_REDACT.DROP_POLICY('HOTEL', 'FACTURES', 'MONTANTS')

PL/SQL procedure successfully completed.
```

Avant la clôture, tous les montants valent `0`, et leur somme aussi : dans la liste du `SELECT`, les calculs se font sur la valeur masquée. Ensuite, Lucie tape le mot de passe du rôle, et les vrais chiffres apparaissent, sans qu'elle ait eu à se reconnecter. Notez qu'elle doit nommer aussi `COMPTABILITE` : `SET ROLE` **remplace** la liste des rôles actifs, il n'y ajoute rien.
:::

### En résumé

- Data Redaction masque la valeur au moment où elle part vers l'utilisateur ; la table n'est pas modifiée.
- Une seule politique par table, plusieurs colonnes par politique, et une condition par défaut. Une expression nommée donne à une colonne sa propre condition.
- Une vue ou une sous-requête ne peut pas rendre une colonne **calculée** à partir d'une colonne masquée : `ORA-28094`.
- `WHERE` travaille sur la vraie valeur : ce n'est pas une protection contre quelqu'un qui écrit ses propres requêtes.
- `SYS` et les titulaires de `EXEMPT REDACTION POLICY` voient tout.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les politiques, et si elles sont actives | `REDACTION_POLICIES` |
| les colonnes masquées et leur masque | `REDACTION_COLUMNS` |
| les conditions nommées | `REDACTION_EXPRESSIONS` |
| ce que rend un masque `FULL` | `REDACTION_VALUES_FOR_TYPE_FULL` |
| qui échappe aux masques | `DBA_SYS_PRIVS`, privilège `EXEMPT REDACTION POLICY` |
