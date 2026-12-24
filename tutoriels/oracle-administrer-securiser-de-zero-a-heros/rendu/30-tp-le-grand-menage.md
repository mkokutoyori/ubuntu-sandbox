## TP : le grand ménage

Le directeur financier vous écrit : « L'assurance nous demande qui a accès à quoi. Pouvez-vous me répondre avant midi ? » Il y a une semaine, cette question vous aurait donné des sueurs froides. Aujourd'hui, il ne reste que quelques poussières.

### Le sujet

À vous de jouer. Il reste cinq choses à faire :

1. Tom est verrouillé depuis assez longtemps. Vérifiez qu'il ne possède rien, puis supprimez-le.
2. Plus personne ne doit pouvoir se connecter avec le compte `HOTEL`, et il ne doit plus avoir de privilège inutile. L'application doit continuer de marcher.
3. Changez les derniers mauvais mots de passe : celui d'Odile, et celui de `SYSTEM`, qui est encore celui d'usine.
4. Produisez les deux listes demandées par l'assurance : les comptes, et les privilèges de chacun.
5. Reprenez l'ordinateur du visiteur, et refaites l'attaque du chapitre 23.

Prenez votre temps, essayez vraiment, et ne regardez la suite qu'après.

### Correction

**Tom.** On vérifie d'abord ce qu'il possède, y compris ses tâches planifiées, que l'on oublie toujours :

```sqlplus
SQL> SELECT COUNT(*) AS objets FROM dba_objects WHERE owner = 'TOM';

    OBJETS
----------
         0

SQL> SELECT COUNT(*) AS taches FROM dba_scheduler_jobs WHERE owner = 'TOM';

    TACHES
----------
         0

SQL> DROP USER tom;

User dropped.
```

Rien : le `DROP USER` passe sans `CASCADE`. C'est d'ailleurs une bonne sécurité de l'écrire **sans** `CASCADE` : si nous nous étions trompés, Oracle aurait refusé.

**HOTEL et les mots de passe.** Le propriétaire des tables n'a plus besoin d'entrer, puisque l'application a son propre compte :

```sqlplus
SQL> ALTER USER hotel NO AUTHENTICATION;

User altered.

SQL> REVOKE CONNECT, RESOURCE, CREATE VIEW FROM hotel;

Revoke succeeded.

SQL> ALTER USER odile IDENTIFIED BY "trois sapins dans la brume";

User altered.

SQL> ALTER USER system IDENTIFIED BY "Refuge-Altitude-2450";

User altered.
```

Et ses tables ? Elles ne bougent pas. Posséder ne demande aucun privilège système.

**La liste des comptes :**

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN username FORMAT a14
SQL> COLUMN account_status FORMAT a14
SQL> COLUMN profile FORMAT a12
SQL> COLUMN authentication_type FORMAT a10 HEADING AUTH
SQL> SELECT username, account_status, profile, authentication_type FROM dba_users WHERE oracle_maintained = 'N' ORDER BY 1;

USERNAME       ACCOUNT_STATUS PROFILE      AUTH
-------------- -------------- ------------ ----------
APPLI          OPEN           APPLICATION  PASSWORD
ARCHIVES       OPEN           DEFAULT      NONE
C_ASTREINTE    OPEN           DEFAULT      PASSWORD
C_SAUVEGARDE   OPEN           DEFAULT      PASSWORD
HOTEL          OPEN           APPLICATION  NONE
KARIM          OPEN           PERSONNEL    PASSWORD
LUCIE          OPEN           PERSONNEL    PASSWORD
NADIA          OPEN           PERSONNEL    PASSWORD
ODILE          OPEN           PERSONNEL    PASSWORD

9 rows selected.
```

Chaque ligne a un visage ou une fonction. C'est cela, une base bien tenue : pas une base sans comptes, mais une base où l'on sait répondre à « et celui-là, c'est qui ? ».

**La liste des privilèges :**

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN grantee FORMAT a14
SQL> COLUMN privilege FORMAT a24
SQL> COLUMN granted_role FORMAT a14
SQL> SELECT grantee, privilege FROM dba_sys_privs
  2  WHERE grantee IN (SELECT username FROM dba_users WHERE oracle_maintained = 'N' UNION SELECT role FROM dba_roles WHERE oracle_maintained = 'N')
  3  ORDER BY 1, 2;

GRANTEE        PRIVILEGE
-------------- ------------------------
APPLI          CREATE SESSION
COMPTABILITE   CREATE SESSION
LUCIE          CREATE SESSION
ODILE          CREATE SESSION
RECEPTION      CREATE SESSION

SQL> SELECT grantee, granted_role FROM dba_role_privs WHERE granted_role = 'DBA' OR grantee IN (SELECT username FROM dba_users WHERE oracle_maintained = 'N') ORDER BY 1, 2;

GRANTEE        GRANTED_ROLE
-------------- --------------
KARIM          RECEPTION
LUCIE          CLOTURE
LUCIE          COMPTABILITE
NADIA          RECEPTION
ODILE          DIRECTION
SYS            DBA
SYSTEM         DBA

7 rows selected.
```

La première liste ne contient que `CREATE SESSION`. Comparez avec celle du chapitre 23 ! Et le rôle `DBA` n'appartient plus qu'aux deux comptes d'Oracle.

**Le visiteur.** Le moment de vérité :

```console
user@pc-visiteur:~$ for essai in system/manager scott/tiger hotel/hotel karim/karim tom/tom odile/sapin lucie/compta; do
  echo "--- $essai"
  echo 'SHOW USER' | sqlplus -s -L $essai@//192.168.60.10:1521/ORCL | grep --color=never -E "USER|ORA-"
done
--- system/manager
ORA-01017: invalid username/password; logon denied
--- scott/tiger
ORA-01017: invalid username/password; logon denied
--- hotel/hotel
ORA-01017: invalid username/password; logon denied
--- karim/karim
ORA-01017: invalid username/password; logon denied
--- tom/tom
ORA-01017: invalid username/password; logon denied
--- odile/sapin
ORA-01017: invalid username/password; logon denied
--- lucie/compta
ORA-01017: invalid username/password; logon denied
```

Sept essais, sept portes closes. Et l'hôtel, lui, continue de tourner :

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

### Pour aller plus loin

- `C_SAUVEGARDE` et `C_ASTREINTE` sont encore dans le profil `DEFAULT`. Lequel leur conviendrait ?
- Écrivez un script `revue.sql` avec les deux requêtes de contrôle. Lancez-le tous les mois et comparez avec le mois précédent. Une ligne nouvelle est une question à poser.
- Un saisonnier arrive en février. Combien d'instructions vous faut-il pour l'accueillir ? Et pour son départ ?

::: remember
Le ménage des droits n'est pas un grand soir, c'est une habitude. Les droits s'accumulent d'eux-mêmes, un par un, toujours pour une bonne raison.
:::

Le lab `labs/04-comptes-en-ordre.json` contient la base dans l'état où nous la laissons. Les portes sont bien gardées. Mais que se passe-t-il si quelqu'un, qui a le droit d'entrer, regarde ce qu'il ne devrait pas voir ? Karim voit toujours les numéros de carte… C'est le sujet de la partie suivante.
