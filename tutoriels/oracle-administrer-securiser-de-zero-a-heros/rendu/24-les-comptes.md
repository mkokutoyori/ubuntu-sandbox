## Les comptes utilisateurs

Nadia Costa, la collègue de Karim à la réception, travaille à l'hôtel depuis trois ans. Elle n'a jamais eu de compte : elle utilise celui de Karim. Et cela explique une phrase que vous entendrez dans toutes les entreprises : « ce n'est pas moi, c'est quelqu'un qui s'est servi de mon compte ».

**Une personne, un compte.** C'est la première règle, car sans elle toutes les autres sont inutiles : on ne peut ni retirer un droit à quelqu'un, ni savoir qui a fait quoi. Créons donc celui de Nadia.

### Créer un compte

```sqlplus
SQL> CREATE USER nadia IDENTIFIED BY "Sapin-Bleu-26" DEFAULT TABLESPACE users;

User created.

SQL> CONNECT nadia/"Sapin-Bleu-26"
ERROR:
ORA-01045: user NADIA lacks CREATE SESSION privilege; logon denied

Warning: You are no longer connected to ORACLE.
```

Le compte existe, le mot de passe est bon, et Nadia reste à la porte. Oracle part d'un principe très sain : un nouveau compte n'a **aucun** droit, pas même celui d'entrer. Ce droit s'appelle `CREATE SESSION` :

```sqlplus
SQL> GRANT CREATE SESSION TO nadia;

Grant succeeded.

SQL> CONNECT nadia/"Sapin-Bleu-26"
Connected.
SQL> SHOW USER
USER is "NADIA"
SQL> CREATE TABLE notes (texte VARCHAR2(50));
CREATE TABLE notes (texte VARCHAR2(50))
*
ERROR at line 1:
ORA-01031: insufficient privileges
```

Cette fois elle entre, et c'est tout. Pas question de créer une table.

::: info
Le mot de passe est entre guillemets, car il contient des tirets. Il distingue les majuscules et les minuscules. Le nom du compte, lui, ne les distingue pas : `nadia` et `NADIA`, c'est pareil.
:::

### Le quota : le droit à un peu de place

Supposons que Nadia ait besoin d'une petite table pour ses notes. Donnons-lui le droit de créer des tables :

```sqlplus
SQL> GRANT CREATE TABLE TO nadia;

Grant succeeded.

SQL> CONNECT nadia/"Sapin-Bleu-26"
Connected.
SQL> CREATE TABLE notes (texte VARCHAR2(50));

Table created.

SQL> INSERT INTO notes VALUES ('Rappeler Mme Dupin');
INSERT INTO notes VALUES ('Rappeler Mme Dupin')
            *
ERROR at line 1:
ORA-01950: no privileges on tablespace 'USERS'
```

Surprise : la table est créée, mais on ne peut rien y mettre ! Dans Oracle, le droit de *faire* et le droit d'*occuper de la place* sont deux choses différentes. C'est comme avoir l'autorisation de garer sa voiture, sans qu'on vous ait attribué de place. Le nombre de mégaoctets accordés à un compte dans un tablespace s'appelle un **quota** :

```sqlplus
SQL> ALTER USER nadia QUOTA 1M ON users;

User altered.

SQL> CONNECT nadia/"Sapin-Bleu-26"
Connected.
SQL> INSERT INTO notes VALUES ('Rappeler Mme Dupin');

1 row created.

SQL> COMMIT;

Commit complete.

SQL> CONNECT / as sysdba
Connected.
SQL> COLUMN username FORMAT a10
SQL> COLUMN tablespace_name FORMAT a12
SQL> SELECT username, tablespace_name, bytes, max_bytes FROM dba_ts_quotas;

USERNAME   TABLESPACE_N      BYTES  MAX_BYTES
---------- ------------ ---------- ----------
NADIA      USERS             65536    1048576
HOTEL      HOTEL_DATA       655360         -1
```

Dans `DBA_TS_QUOTAS`, `BYTES` est ce qui est occupé, `MAX_BYTES` ce qui est permis. Et `-1` ? C'est la manière d'Oracle d'écrire « illimité ».

Un quota n'est pas de la radinerie. Sans lui, une seule personne maladroite peut remplir le disque de tout le monde.

### Qui sont ces gens ?

La vue à connaître est `DBA_USERS`. Sa colonne `ORACLE_MAINTAINED` permet d'écarter les comptes internes d'Oracle, et `LAST_LOGIN` donne la date de la dernière connexion :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN username FORMAT a10
SQL> COLUMN account_status FORMAT a16
SQL> COLUMN default_tablespace FORMAT a12
SQL> COLUMN derniere FORMAT a16
SQL> SELECT username, account_status, default_tablespace, created, TO_CHAR(last_login, 'DD/MM/YYYY HH24:MI') AS derniere
  2  FROM dba_users WHERE oracle_maintained = 'N' ORDER BY username;

USERNAME   ACCOUNT_STATUS   DEFAULT_TABL CREATED   DERNIERE
---------- ---------------- ------------ --------- ----------------
HOTEL      OPEN             HOTEL_DATA   28-DEC-26 28/12/2026 08:05
KARIM      OPEN             USERS        28-DEC-26 28/12/2026 08:05
LUCIE      OPEN             USERS        28-DEC-26
NADIA      OPEN             USERS        28-DEC-26 28/12/2026 08:05
ODILE      OPEN             USERS        28-DEC-26
SCOTT      OPEN             USERS        28-DEC-26 28/12/2026 08:05
TOM        OPEN             USERS        28-DEC-26 28/12/2026 08:05

7 rows selected.
```

`LAST_LOGIN` est une mine d'or. Un compte qui ne s'est pas connecté depuis six mois ne sert probablement plus à personne.

::: question
Tom s'est connecté aujourd'hui ? Mais il est parti en août !
:::

C'est exactement la bonne réaction, et dans la vraie vie il faudrait tout arrêter pour enquêter. Rassurez-vous : ici, c'était nous, au chapitre précédent, depuis la machine du visiteur. Mais notez le réflexe. Une dernière connexion inattendue, c'est de la boue sur le tapis.

### Verrouiller avant de supprimer

Nous l'avions promis dans le premier TP : on ne supprime pas un compte suspect, on le **verrouille**.

```sqlplus
SQL> ALTER USER tom ACCOUNT LOCK;

User altered.

SQL> CONNECT tom/tom
ERROR:
ORA-28000: The account is locked.

Warning: You are no longer connected to ORACLE.
SQL> CONNECT / as sysdba
Connected.
SQL> COLUMN username FORMAT a10
SQL> COLUMN account_status FORMAT a16
SQL> SELECT username, account_status, lock_date FROM dba_users WHERE username = 'TOM';

USERNAME   ACCOUNT_STATUS   LOCK_DATE
---------- ---------------- ---------
TOM        LOCKED           28-DEC-26
```

La porte est fermée, mais tout ce que possède Tom est intact. Si demain matin un programme tombe en panne parce qu'il utilisait son compte en cachette, un `ALTER USER tom ACCOUNT UNLOCK` répare tout en une seconde. Attendez quelques semaines. Si personne n'a crié, vous pourrez supprimer.

### Supprimer pour de bon

`SCOTT`, lui, est un compte de démonstration : personne ne le regrettera.

```sqlplus
SQL> DROP USER scott;
DROP USER scott
*
ERROR at line 1:
ORA-01922: CASCADE must be specified to drop 'SCOTT'

SQL> DROP USER scott CASCADE;

User dropped.

SQL> CONNECT scott/tiger
ERROR:
ORA-01017: invalid username/password; logon denied

Warning: You are no longer connected to ORACLE.
```

Oracle refuse d'abord, car `SCOTT` possède des tables. Il faut ajouter `CASCADE`, qui signifie « et tout ce qui lui appartient ».

::: warning
`DROP USER … CASCADE` détruit les tables du compte, **sans passer par la corbeille**. Faites une sauvegarde logique avant (nous avons vu `expdp`), et relisez le nom deux fois. Ce n'est pas une instruction que l'on tape à dix-huit heures un vendredi.
:::

### Un compte sans porte

Beaucoup de schémas ne sont pas des personnes : ils ne servent qu'à ranger des tables. Personne n'a besoin de s'y connecter. Pourquoi leur donner un mot de passe, que quelqu'un finira par deviner ?

Depuis Oracle 18c, on peut créer un compte **sans aucun moyen d'authentification** :

```sqlplus
SQL> CREATE USER archives NO AUTHENTICATION DEFAULT TABLESPACE users QUOTA 10M ON users;

User created.

SQL> COLUMN username FORMAT a10
SQL> COLUMN authentication_type FORMAT a20
SQL> COLUMN account_status FORMAT a16
SQL> SELECT username, authentication_type, account_status FROM dba_users WHERE username IN ('ARCHIVES', 'NADIA');

USERNAME   AUTHENTICATION_TYPE  ACCOUNT_STATUS
---------- -------------------- ----------------
NADIA      PASSWORD             OPEN
ARCHIVES   NONE                 OPEN
```

Le mot de passe d'`ARCHIVES` ne risque pas de fuiter : il n'existe pas. L'administrateur y crée les tables, donne à chacun les droits nécessaires, et c'est tout.

### Entrer au nom d'un autre

Il arrive tout de même que l'on ait besoin de travailler *en tant que* `HOTEL`, par exemple pour une mise à jour de l'application. La mauvaise solution consiste à donner le mot de passe de `HOTEL` à toute l'équipe. La bonne s'appelle le **compte mandataire** (*proxy*) :

```sqlplus
SQL> ALTER USER hotel GRANT CONNECT THROUGH odile;

User altered.

SQL> CONNECT odile[hotel]/sapin
Connected.
SQL> SHOW USER
USER is "HOTEL"
SQL> SELECT SYS_CONTEXT('USERENV', 'PROXY_USER') AS qui FROM dual;

QUI
--------------------------------------------------------------------------------
ODILE

SQL> CONNECT / as sysdba
Connected.
SQL> COLUMN proxy FORMAT a10
SQL> COLUMN client FORMAT a10
SQL> SELECT proxy, client FROM proxy_users;

PROXY      CLIENT
---------- ----------
ODILE      HOTEL

SQL> ALTER USER hotel REVOKE CONNECT THROUGH odile;

User altered.
```

Odile s'est connectée avec **son** mot de passe, et elle se retrouve dans la peau de `HOTEL`. La syntaxe `odile[hotel]` se lit « Odile, au nom de HOTEL ». Et Oracle garde les deux noms : on sait toujours qui se cachait derrière. L'autorisation se retire en une ligne, sans changer aucun mot de passe.

### Les comptes d'Oracle

Combien de comptes Oracle a-t-il créés pour ses propres besoins ?

```sqlplus
SQL> SET PAGESIZE 50
SQL> COLUMN account_status FORMAT a20
SQL> SELECT account_status, COUNT(*) FROM dba_users WHERE oracle_maintained = 'Y' GROUP BY account_status ORDER BY 2 DESC;

ACCOUNT_STATUS         COUNT(*)
-------------------- ----------
LOCKED                       31
EXPIRED & LOCKED              3
OPEN                          2
```

Plus de trente, presque tous verrouillés d'office. Les deux qui restent ouverts sont `SYS` et `SYSTEM`.

::: error
Ne supprimez **jamais** un compte dont `ORACLE_MAINTAINED` vaut `Y`, même si son nom ne vous dit rien. Des morceaux de la base cesseraient de fonctionner. Verrouillé, il ne gêne personne.
:::

### En résumé

- Une personne, un compte. Jamais de compte partagé.
- Un compte neuf n'a aucun droit : il faut `CREATE SESSION` pour entrer, et un **quota** pour occuper de la place.
- On verrouille (`ACCOUNT LOCK`) d'abord, on supprime (`DROP USER … CASCADE`) plus tard.
- `NO AUTHENTICATION` : un schéma que personne ne peut ouvrir.
- `odile[hotel]` : travailler au nom d'un autre sans connaître son mot de passe.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les comptes, leur état, leur dernière connexion | `DBA_USERS` |
| les quotas | `DBA_TS_QUOTAS` (ou `USER_TS_QUOTAS` pour les vôtres) |
| qui peut se connecter au nom de qui | `PROXY_USERS` |
| les mots de passe d'usine | `DBA_USERS_WITH_DEFPWD` |
