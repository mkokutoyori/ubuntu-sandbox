## Les profils et les mots de passe

« Choisissez un bon mot de passe » : tout le monde l'a déjà lu, personne ne le fait. Ce n'est pas de la mauvaise volonté, c'est humain. Il faut donc que la base l'**exige**.

Chez Oracle, les règles sur les mots de passe sont rangées dans un **profil** (*profile*), une petite fiche de règles que l'on attache à chaque compte.

### Le profil que tout le monde a déjà

Tout compte possède un profil. Si vous n'en dites rien, c'est `DEFAULT` :

```sqlplus
SQL> SET PAGESIZE 50
SQL> COLUMN limit FORMAT a24
SQL> SELECT resource_name, limit FROM dba_profiles WHERE profile = 'DEFAULT' AND resource_type = 'PASSWORD' ORDER BY 1;

RESOURCE_NAME                    LIMIT
-------------------------------- ------------------------
FAILED_LOGIN_ATTEMPTS            10
INACTIVE_ACCOUNT_TIME            UNLIMITED
PASSWORD_GRACE_TIME              7
PASSWORD_LIFE_TIME               180
PASSWORD_LOCK_TIME               1
PASSWORD_REUSE_MAX               UNLIMITED
PASSWORD_REUSE_TIME              UNLIMITED
PASSWORD_VERIFY_FUNCTION         NULL

8 rows selected.
```

Traduisons :

| Limite | Ce qu'elle décide |
|--------|-------------------|
| `FAILED_LOGIN_ATTEMPTS` | combien d'erreurs avant de verrouiller le compte |
| `PASSWORD_LOCK_TIME` | combien de **jours** dure ce verrouillage |
| `PASSWORD_LIFE_TIME` | combien de jours vit un mot de passe |
| `PASSWORD_GRACE_TIME` | le sursis, pendant lequel on entre encore, avec un avertissement |
| `PASSWORD_REUSE_TIME`, `PASSWORD_REUSE_MAX` | quand a-t-on le droit de reprendre un ancien mot de passe |
| `PASSWORD_VERIFY_FUNCTION` | la fonction qui juge les nouveaux mots de passe |
| `INACTIVE_ACCOUNT_TIME` | après combien de jours sans connexion le compte se verrouille tout seul |

Regardez la dernière ligne affichée par Oracle : la fonction de vérification vaut `NULL`. Personne ne juge rien. Voilà pourquoi `tom/tom` a été accepté sans un murmure.

### Un videur à l'entrée

Oracle livre des fonctions de vérification toutes prêtes, et un script qui installe la principale dans le profil `DEFAULT` :

```sqlplus
SQL> @?/rdbms/admin/utlpwdmg.sql

Profile altered.

SQL> SET PAGESIZE 50
SQL> COLUMN limit FORMAT a24
SQL> SELECT resource_name, limit FROM dba_profiles WHERE profile = 'DEFAULT' AND resource_name IN ('PASSWORD_LIFE_TIME', 'PASSWORD_VERIFY_FUNCTION');

RESOURCE_NAME                    LIMIT
-------------------------------- ------------------------
PASSWORD_LIFE_TIME               180
PASSWORD_VERIFY_FUNCTION         ORA12C_VERIFY_FUNCTION
```

Le `?` au début du chemin est un raccourci de SQL*Plus pour `$ORACLE_HOME`. Essayons maintenant de choisir de mauvais mots de passe pour Karim :

```sqlplus
SQL> ALTER USER karim IDENTIFIED BY karim;
ALTER USER karim IDENTIFIED BY karim
*
ERROR at line 1:
ORA-28003: password verification for the specified password failed
ORA-20000: password length less than 8 bytes

SQL> ALTER USER karim IDENTIFIED BY "karim-2026";
ALTER USER karim IDENTIFIED BY "karim-2026"
*
ERROR at line 1:
ORA-28003: password verification for the specified password failed
ORA-20000: password contains the user name

SQL> ALTER USER karim IDENTIFIED BY "Montagne";
ALTER USER karim IDENTIFIED BY "Montagne"
*
ERROR at line 1:
ORA-28003: password verification for the specified password failed
ORA-20000: password must contain 1 or more digits

SQL> ALTER USER karim IDENTIFIED BY "Neige-Bleue-26";

User altered.
```

Trop court ; contient le nom du compte ; pas de chiffre. La fonction `ORA12C_VERIFY_FUNCTION` demande au moins huit caractères, une lettre, un chiffre et un caractère spécial. Elle refuse aussi le nom de la base et le mot `oracle`. Le quatrième essai est le bon.

::: info
Oracle livre aussi `ORA12C_STRONG_VERIFY_FUNCTION`, plus sévère, et `ORA12C_STIG_VERIFY_FUNCTION`, qui suit les règles de l'armée américaine : quinze caractères au moins. Le script `utlpwdmg.sql` ne vérifie que les mots de passe **à venir** : ceux qui existent déjà ne sont pas jugés. Lucie a donc toujours le mot de passe `compta`.
:::

### Un profil pour le personnel

Modifier `DEFAULT` touche tout le monde, y compris les comptes techniques. Il vaut mieux créer un profil par type d'utilisateur. Voici celui du personnel de l'hôtel :

```sqlplus
SQL> CREATE PROFILE personnel LIMIT
  2    FAILED_LOGIN_ATTEMPTS 3
  3    PASSWORD_LOCK_TIME 1/24
  4    PASSWORD_LIFE_TIME 180
  5    PASSWORD_GRACE_TIME 7
  6    PASSWORD_REUSE_MAX 5
  7    PASSWORD_REUSE_TIME 365
  8    PASSWORD_VERIFY_FUNCTION ora12c_verify_function
  9    SESSIONS_PER_USER 3
  10    IDLE_TIME 30;

Profile created.

SQL> ALTER USER odile PROFILE personnel;

User altered.

SQL> ALTER USER karim PROFILE personnel;

User altered.

SQL> ALTER USER lucie PROFILE personnel;

User altered.

SQL> ALTER USER nadia PROFILE personnel;

User altered.
```

`1/24` ? La durée se compte en jours, et une heure, c'est un vingt-quatrième de jour. Les deux dernières lignes ne concernent plus les mots de passe, mais les **ressources** : pas plus de trois connexions à la fois par personne, et une session qui ne fait rien pendant trente minutes est coupée.

::: info
Les limites de ressources ne comptent que si le paramètre `RESOURCE_LIMIT` vaut `TRUE`. C'est le cas par défaut depuis la version 12c. Les limites de mots de passe, elles, s'appliquent toujours.
:::

### Trois erreurs, et c'est la porte

Mettons-nous à la place de notre visiteur, qui essaie de deviner le mot de passe de Karim :

```sqlplus
SQL> CONNECT karim/essai1
ERROR:
ORA-01017: invalid username/password; logon denied

Warning: You are no longer connected to ORACLE.
SQL> CONNECT karim/essai2
ERROR:
ORA-01017: invalid username/password; logon denied

SQL> CONNECT karim/essai3
ERROR:
ORA-01017: invalid username/password; logon denied

SQL> CONNECT karim/"Neige-Bleue-26"
ERROR:
ORA-28000: The account is locked.

SQL> CONNECT / as sysdba
Connected.
SQL> COLUMN username FORMAT a10
SQL> COLUMN account_status FORMAT a16
SQL> SELECT username, account_status, TO_CHAR(lock_date, 'DD/MM HH24:MI') AS depuis FROM dba_users WHERE username = 'KARIM';

USERNAME   ACCOUNT_STATUS   DEPUIS
---------- ---------------- -----------
KARIM      LOCKED(TIMED)    28/12 08:05
```

Au troisième échec, le compte se verrouille. Et la quatrième tentative échoue **alors que le mot de passe est bon** : c'est tout l'intérêt. Deviner un mot de passe demande des milliers d'essais ; à trois par heure, l'attaquant a le temps de prendre sa retraite.

L'état `LOCKED(TIMED)` signifie que le verrou s'ouvrira tout seul au bout d'une heure. Si Karim est pressé :

```sqlplus
SQL> ALTER USER karim ACCOUNT UNLOCK;

User altered.

SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SHOW USER
USER is "KARIM"
```

::: question
Alors, n'importe qui peut bloquer Karim en se trompant exprès trois fois ?
:::

Vous avez l'esprit mal tourné, et c'est une qualité dans ce métier. Oui ! C'est même une attaque connue : empêcher les gens de travailler. D'où le verrou d'une heure seulement, et d'où l'idée de **ne pas** appliquer une limite trop basse au compte de l'application : il suffirait de trois essais pour fermer l'hôtel.

### Le mot de passe provisoire

Lucie a oublié son mot de passe. Vous lui en donnez un nouveau au téléphone… et vous le connaissez donc tous les deux. Ce n'est pas bon. La parade est de le faire expirer dès sa naissance :

```sqlplus
SQL> ALTER USER lucie IDENTIFIED BY "Provisoire-26" PASSWORD EXPIRE;

User altered.

SQL> COLUMN username FORMAT a10
SQL> COLUMN account_status FORMAT a16
SQL> SELECT username, account_status, expiry_date FROM dba_users WHERE username IN ('KARIM', 'LUCIE') ORDER BY 1;

USERNAME   ACCOUNT_STATUS   EXPIRY_DA
---------- ---------------- ---------
KARIM      OPEN             26-JUN-27
LUCIE      EXPIRED          28-DEC-26
```

`EXPIRED` : à sa prochaine connexion, Lucie devra en choisir un autre avant de pouvoir faire quoi que ce soit. Et ce mot de passe-là, vous ne le connaîtrez pas.

Remarquez la date d'expiration de Karim, dans 180 jours : c'est la `PASSWORD_LIFE_TIME` de son profil qui l'a fixée.

### Écrire sa propre règle

Les longues phrases sont plus faciles à retenir, et bien plus difficiles à deviner, que `P@ssw0rd1`. C'est d'ailleurs ce que recommandent aujourd'hui les agences de sécurité : de la longueur plutôt que des acrobaties. Écrivons donc notre propre juge :

```sqlplus
SQL> CREATE OR REPLACE FUNCTION verif_hotel (username VARCHAR2, password VARCHAR2, old_password VARCHAR2)
  2  RETURN BOOLEAN IS
  3  BEGIN
  4    IF LENGTH(password) < 12 THEN
  5      RAISE_APPLICATION_ERROR(-20001, 'Douze caracteres au minimum');
  6    END IF;
  7    IF INSTR(LOWER(password), 'hotel') > 0 OR INSTR(LOWER(password), LOWER(username)) > 0 THEN
  8      RAISE_APPLICATION_ERROR(-20002, 'Ni le nom de l''hotel, ni le votre');
  9    END IF;
  10    RETURN TRUE;
  11  END;
  12  /

Function created.

SQL> ALTER PROFILE personnel LIMIT PASSWORD_VERIFY_FUNCTION verif_hotel;

Profile altered.

SQL> ALTER USER nadia IDENTIFIED BY court;
ALTER USER nadia IDENTIFIED BY court
*
ERROR at line 1:
ORA-28003: password verification for the specified password failed
ORA-20001: Douze caracteres au minimum

SQL> ALTER USER nadia IDENTIFIED BY "hotel-des-trois-sapins";
ALTER USER nadia IDENTIFIED BY "hotel-des-trois-sapins"
*
ERROR at line 1:
ORA-28003: password verification for the specified password failed
ORA-20002: Ni le nom de l'hotel, ni le votre

SQL> ALTER USER nadia IDENTIFIED BY "une marmotte sous la neige";

User altered.
```

La fonction doit appartenir à `SYS`, recevoir trois textes (le nom, le nouveau mot de passe, l'ancien) et répondre `TRUE` ou `FALSE`. Avec `RAISE_APPLICATION_ERROR`, on peut en plus **expliquer** le refus. Un message clair épargne bien des appels au support !

Avec ce genre de profil, un utilisateur qui change son propre mot de passe doit prouver qu'il connaît l'ancien :

```sqlplus
SQL> CONNECT nadia/"une marmotte sous la neige"
Connected.
SQL> ALTER USER nadia IDENTIFIED BY "un chamois sur la crete";
ALTER USER nadia IDENTIFIED BY "un chamois sur la crete"
*
ERROR at line 1:
ORA-28221: REPLACE not specified

SQL> ALTER USER nadia IDENTIFIED BY "un chamois sur la crete" REPLACE "une marmotte sous la neige";

User altered.
```

Sans cette précaution, il suffirait de passer derrière un poste resté ouvert pour voler le compte. Dans un terminal, la commande `PASSWORD` de SQL*Plus pose les trois questions sans rien afficher à l'écran : préférez-la toujours à `ALTER USER`, qui laisse le mot de passe lisible par-dessus votre épaule.

### Et l'application ?

Un piège attend tous les débutants. Vous mettez en place une belle règle, tous les mots de passe expirent au bout de 180 jours, et six mois plus tard, un dimanche matin, l'application s'arrête. Le mot de passe du compte `HOTEL` vient d'expirer, et une application ne sait pas en choisir un autre.

Les comptes techniques ont donc leur propre profil :

```sqlplus
SQL> CREATE PROFILE application LIMIT
  2    FAILED_LOGIN_ATTEMPTS 10
  3    PASSWORD_LIFE_TIME UNLIMITED
  4    PASSWORD_VERIFY_FUNCTION ora12c_verify_function;

Profile created.

SQL> ALTER USER hotel PROFILE application;

User altered.

SQL> COLUMN username FORMAT a10
SQL> COLUMN profile FORMAT a12
SQL> SELECT username, profile, expiry_date FROM dba_users WHERE oracle_maintained = 'N' ORDER BY 1;

USERNAME   PROFILE      EXPIRY_DA
---------- ------------ ---------
ARCHIVES   DEFAULT
HOTEL      APPLICATION
KARIM      PERSONNEL    26-JUN-27
LUCIE      PERSONNEL    28-DEC-26
NADIA      PERSONNEL    26-JUN-27
ODILE      PERSONNEL    26-JUN-27
TOM        DEFAULT      26-JUN-27

7 rows selected.
```

La colonne `EXPIRY_DATE` de `HOTEL` est vide : il n'expirera pas. En échange, on lui donnera un mot de passe très long, et on surveillera d'où il se connecte.

### En résumé

- Un **profil** est une fiche de règles attachée à un compte. Sans précision, c'est `DEFAULT`.
- `@?/rdbms/admin/utlpwdmg.sql` arme la vérification livrée par Oracle.
- `FAILED_LOGIN_ATTEMPTS` et `PASSWORD_LOCK_TIME` découragent les devinettes.
- `PASSWORD EXPIRE` oblige à changer un mot de passe provisoire.
- Les comptes des applications ont un profil à part, sans expiration.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les règles de chaque profil | `DBA_PROFILES` |
| le profil d'un compte, sa date d'expiration | `DBA_USERS` |
| les règles qui s'appliquent à vous | `USER_PASSWORD_LIMITS`, `USER_RESOURCE_LIMITS` |
