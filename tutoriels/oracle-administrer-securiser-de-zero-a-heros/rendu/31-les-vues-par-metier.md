# Partie 5 : Protéger les données elles-mêmes {.part}

::: part-intro
Nos portes sont bien gardées. Mais une fois entré, chacun voit encore beaucoup trop de choses : Karim lit les numéros de carte des clients, et n'importe qui peut emporter le fichier de la base sous le bras. Dans cette partie, nous allons protéger non plus l'accès aux tables, mais **les données qu'elles contiennent** : cacher des colonnes, filtrer des lignes, masquer des valeurs, chiffrer des fichiers. Et nous finirons par l'attaque la plus célèbre du monde, l'injection SQL.
:::

## Une vue par métier

Dans la partie précédente, nous avons donné à la réception le droit de lire la table des clients. Karim en a besoin : il doit pouvoir retrouver un nom, envoyer un courriel. Regardons ce qu'il voit :

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT nom, carte FROM hotel.clients WHERE ROWNUM <= 2;

NOM                  CARTE
-------------------- -------------------
Anne Dupin           4970-1012-3456-7890
Paul Roche           4970-2023-4567-8901
```

Le numéro de carte de Mme Dupin, en entier. Karim n'en a pas besoin. S'il n'en a pas besoin, il ne devrait pas le voir. Pas parce que nous nous méfions de Karim, mais parce que Karim peut se faire voler son mot de passe, laisser son écran allumé, ou imprimer la liste des clients et l'oublier dans le train.

Le problème, c'est que `GRANT SELECT` donne la table **entière**. Comment faire pour n'en donner qu'un morceau ?

::: info
**Prenez le train ici.** Le lab de ce chapitre est `labs/chapitre-31.json` : les comptes, les rôles et les profils de la partie 4 y sont déjà en place.
:::

### Une vitrine devant l'entrepôt

Vous connaissez déjà les **vues** : une vue est une requête à laquelle on a donné un nom. On l'interroge comme une table, mais elle ne contient rien. À chaque lecture, Oracle rejoue la requête.

Pensez à une boutique. Derrière, il y a l'entrepôt, avec tout le stock, les factures, le coffre. Devant, il y a la vitrine, où le commerçant a choisi ce qu'il montre. Le client regarde la vitrine ; il n'entre jamais dans l'entrepôt.

Fabriquons la vitrine de la réception :

```sqlplus
SQL> CREATE VIEW hotel.clients_reception AS
  2    SELECT client_id, nom, courriel, '****-****-****-' || SUBSTR(carte, -4) AS carte
  3    FROM hotel.clients;

View created.

SQL> GRANT SELECT, INSERT (client_id, nom, courriel), UPDATE (nom, courriel) ON hotel.clients_reception TO reception;

Grant succeeded.

SQL> REVOKE ALL ON hotel.clients FROM reception;

Revoke succeeded.
```

Trois ordres, trois idées :

- la vue ne garde que les colonnes utiles, et **fabrique** une version abrégée de la carte : douze étoiles, puis les quatre derniers chiffres. C'est ce qu'on lit sur un ticket de caisse, et c'est bien suffisant pour demander « la carte qui finit par 7890 ? » ;
- on donne à la réception des droits sur la vue, colonne par colonne pour l'écriture ;
- on lui **retire** tous ses droits sur la table.

Le troisième ordre est celui que tout le monde oublie. Une vitrine ne protège rien si la porte de l'entrepôt reste ouverte juste à côté !

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT * FROM hotel.clients_reception;

 CLIENT_ID NOM                  COURRIEL                     CARTE
---------- -------------------- ---------------------------- -------------------------------
         1 Anne Dupin           anne.dupin@exemple.fr        ****-****-****-7890
         2 Paul Roche           paul.roche@exemple.fr        ****-****-****-8901
         3 Ines Moreau          ines.moreau@exemple.fr       ****-****-****-9012
         4 Marc Lefort          marc.lefort@exemple.fr       ****-****-****-0123
         5 Sofia Rossi          sofia.rossi@exemple.it       ****-****-****-1234
         6 Jean Petit           jean.petit@exemple.fr        ****-****-****-2345

6 rows selected.

SQL> SELECT carte FROM hotel.clients;
SELECT carte FROM hotel.clients
                        *
ERROR at line 1:
ORA-00942: table or view does not exist
```

Karim voit la vitrine, et la table n'existe plus pour lui.

::: question
**Karim n'a aucun droit sur la table. Comment la vue peut-elle la lire ?**

Pour la même raison que la procédure `encaisser` du chapitre 29 : la vue travaille avec les droits de son **propriétaire**, `HOTEL`, qui possède les deux. Karim a besoin d'un droit sur la vue, et sur elle seule.
:::

### Écrire à travers la vitrine

Une vue simple n'est pas seulement faite pour lire. Karim peut corriger un courriel et inscrire une nouvelle cliente, et tout cela arrive dans la vraie table :

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> UPDATE hotel.clients_reception SET courriel = 'a.dupin@exemple.fr' WHERE client_id = 1;

1 row updated.

SQL> INSERT INTO hotel.clients_reception (client_id, nom, courriel) VALUES (7, 'Lea Simon', 'lea.simon@exemple.fr');

1 row created.

SQL> COMMIT;

Commit complete.

SQL> UPDATE hotel.clients_reception SET carte = 'x' WHERE client_id = 1;
UPDATE hotel.clients_reception SET carte = 'x' WHERE client_id = 1
             *
ERROR at line 1:
ORA-01031: insufficient privileges
```

Le dernier ordre échoue, et heureusement : personne à la réception n'a reçu le droit de modifier la carte. D'ailleurs, quel sens cela aurait-il ? La colonne `CARTE` de la vue est le résultat d'un calcul. Oracle ne saurait pas quoi écrire dans la table à partir de `x`.

Une vue de dictionnaire dit, colonne par colonne, ce qui peut être écrit :

```sqlplus
SQL> COLUMN column_name FORMAT a12
SQL> SELECT column_name, updatable, insertable FROM dba_updatable_columns
  2  WHERE owner = 'HOTEL' AND table_name = 'CLIENTS_RECEPTION' ORDER BY 1;

COLUMN_NAME  UPD INS
------------ --- ---
CARTE        NO  NO
CLIENT_ID    YES YES
COURRIEL     YES YES
NOM          YES YES
```

::: info
Pour qu'une vue accepte l'écriture, chaque ligne de la vue doit correspondre à **une** ligne de la table. Dès qu'elle contient un `GROUP BY`, un `DISTINCT` ou un `SUM`, c'est fini : comment modifier une moyenne ?
:::

### La vitrine qui vérifie

Lucie, à la comptabilité, saisit les factures à payer. Nous lui préparons une vue qui ne montre que celles-là, c'est-à-dire celles dont la colonne `PAYEE` vaut `N`. Mais que se passe-t-il si elle saisit par cette vue une facture **déjà payée** ? Elle entrerait dans la table, et disparaîtrait aussitôt de la vue. Une facture fantôme.

`WITH CHECK OPTION` l'interdit :

```sqlplus
SQL> CREATE VIEW hotel.factures_a_payer AS
  2    SELECT facture_id, reservation_id, montant, payee FROM hotel.factures
  3    WHERE payee = 'N'
  4    WITH CHECK OPTION;

View created.

SQL> GRANT SELECT, INSERT ON hotel.factures_a_payer TO comptabilite;

Grant succeeded.

SQL> REVOKE INSERT ON hotel.factures FROM comptabilite;

Revoke succeeded.

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT * FROM hotel.factures_a_payer;

FACTURE_ID RESERVATION_ID    MONTANT P
---------- -------------- ---------- -
         4              4         68 N
         5              5        392 N

SQL> INSERT INTO hotel.factures_a_payer VALUES (6, 6, 136, 'O');
INSERT INTO hotel.factures_a_payer VALUES (6, 6, 136, 'O')
                  *
ERROR at line 1:
ORA-01402: view WITH CHECK OPTION where-clause violation

SQL> INSERT INTO hotel.factures_a_payer VALUES (6, 6, 136, 'N');

1 row created.

SQL> COMMIT;

Commit complete.
```

En français, `ORA-01402` dit : « tu essaies d'écrire par cette vue une ligne que cette vue ne montrerait pas ». Avec `N`, tout va bien.

Remarquez que nous avons, là encore, retiré à la comptabilité le droit d'écrire directement dans la table. La seule façon d'ajouter une facture est désormais de passer par la vitrine, donc par le contrôle.

### La vitrine sous verre

Enfin, certaines vues ne doivent servir qu'à regarder. L'annuaire du personnel, par exemple : le nom et le service de chacun, mais ni le salaire ni quoi que ce soit d'autre.

```sqlplus
SQL> CREATE VIEW hotel.annuaire AS SELECT nom, service FROM hotel.employes WITH READ ONLY;

View created.

SQL> GRANT SELECT ON hotel.annuaire TO reception, comptabilite;

Grant succeeded.

SQL> CONNECT nadia/"un chamois sur la crete"
Connected.
SQL> SELECT * FROM hotel.annuaire ORDER BY nom;

NOM                  SERVICE
-------------------- ------------
Bruno Faure          CUISINE
Karim Benali         RECEPTION
Lucie Martin         COMPTA
Nadia Costa          RECEPTION
Odile Sapin          DIRECTION
```

`WITH READ ONLY` ferme l'écriture pour tout le monde, même pour le propriétaire de la vue.

### Retrouver ses vitrines

Dans six mois, quelqu'un vous demandera : « qui a créé cette vue, et que lit-elle ? » Le dictionnaire le sait :

```sqlplus
SQL> COLUMN view_name FORMAT a20
SQL> COLUMN read_only FORMAT a9
SQL> SELECT view_name, text_length, read_only FROM dba_views WHERE owner = 'HOTEL' ORDER BY 1;

VIEW_NAME            TEXT_LENGTH READ_ONLY
-------------------- ----------- ---------
ANNUAIRE                      54 Y
CLIENTS_RECEPTION            101 N
FACTURES_A_PAYER             109 N

SQL> COLUMN name FORMAT a20
SQL> COLUMN referenced_name FORMAT a16
SQL> SELECT name, referenced_name, referenced_type FROM dba_dependencies WHERE owner = 'HOTEL' AND type = 'VIEW' ORDER BY 1;

NAME                 REFERENCED_NAME  REFERENCED_TYPE
-------------------- ---------------- -------------------
ANNUAIRE             EMPLOYES         TABLE
CLIENTS_RECEPTION    CLIENTS          TABLE
FACTURES_A_PAYER     FACTURES         TABLE
```

`DBA_DEPENDENCIES` est précieuse. Avant de modifier une table, elle vous dit quelles vues et quelles procédures en dépendent, et risquent de se casser.

### À vous de jouer

La direction voudrait connaître le nombre de factures payées et impayées, et leur total. Mais elle n'a pas besoin d'en voir le détail. Créez la vue `HOTEL.BILAN` et donnez-la au rôle `DIRECTION`.

::: question
**Correction**

```sqlplus
SQL> CREATE VIEW hotel.bilan AS
  2    SELECT payee, COUNT(*) AS nombre, SUM(montant) AS total
  3    FROM hotel.factures GROUP BY payee;

View created.

SQL> GRANT SELECT ON hotel.bilan TO direction;

Grant succeeded.

SQL> CONNECT odile/"trois sapins dans la brume"
Connected.
SQL> SELECT * FROM hotel.bilan ORDER BY payee;

P     NOMBRE      TOTAL
- ---------- ----------
N          3        596
O          3       2179

SQL> CONNECT / as sysdba
Connected.
SQL> UPDATE hotel.bilan SET total = 0;
UPDATE hotel.bilan SET total = 0
             *
ERROR at line 1:
ORA-01732: data manipulation operation not legal on this view
```

Une vue d'addition est un excellent outil de confidentialité : elle répond à la question sans montrer les lignes. Et comme elle contient un `GROUP BY`, personne ne peut écrire à travers elle.
:::

### En résumé

- `GRANT SELECT` sur une table la donne tout entière. Une **vue** permet de n'en montrer qu'une partie.
- La vue travaille avec les droits de son propriétaire : il faut donc retirer aux utilisateurs leurs droits sur la table.
- `WITH CHECK OPTION` refuse d'écrire une ligne que la vue ne montrerait pas.
- `WITH READ ONLY` interdit toute écriture.
- Une vue protège des **colonnes** facilement, et des **lignes** tant que la règle est la même pour tout le monde.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les vues et leur requête | `DBA_VIEWS` (colonne `TEXT`) |
| les colonnes modifiables d'une vue | `DBA_UPDATABLE_COLUMNS` |
| ce dont une vue dépend | `DBA_DEPENDENCIES` |
| les droits donnés sur une vue | `DBA_TAB_PRIVS`, `DBA_COL_PRIVS` |

« Tant que la règle est la même pour tout le monde » : c'est là que les vues s'essoufflent. Si chacun doit voir **sa propre** fiche de paie, faut-il créer une vue par employé ? Il y a beaucoup mieux.
