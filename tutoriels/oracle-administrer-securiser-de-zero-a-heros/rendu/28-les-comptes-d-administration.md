## Les comptes d'administration

Depuis le début du livre, nous entrons dans la base en tapant `/ as sysdba`. Une barre oblique, trois mots, et pas de mot de passe. Cela ne vous a jamais troublé ?

Il est temps d'expliquer ce qui se passe, car cette porte-là mène **au-dessus** de toutes les règles que nous venons d'écrire.

### Entrer quand la base est fermée

Les comptes, les mots de passe, les rôles sont rangés dans le dictionnaire, et le dictionnaire est dans la base. Mais pour démarrer une base arrêtée, il faut bien se connecter… à une base arrêtée. Le dictionnaire est fermé, personne ne peut vérifier quoi que ce soit !

Oracle a donc deux contrôles qui n'ont pas besoin du dictionnaire : le **système d'exploitation**, et un **fichier de mots de passe**.

### Le badge du système

```console
oracle@srv-ora:~$ id
uid=54321(oracle) gid=54321(oinstall) groups=54321(oinstall),54322(dba)
oracle@srv-ora:~$ sqlplus -s / as sysdba <<'FIN'
SHOW USER
FIN
USER is "SYS"
```

L'utilisateur Linux `oracle` appartient au groupe `dba`. Quand il tape `/ as sysdba`, Oracle demande à Linux : « cette personne est-elle du groupe `dba` ? ». Si oui, elle devient `SYS`. La barre oblique signifie « regarde qui je suis dans le système, et n'en demande pas plus ».

Essayons avec un utilisateur Linux qui n'est pas du groupe :

```console
root@srv-ora:~# useradd -m paul
root@srv-ora:~# su - paul -c "/u01/app/oracle/product/19c/dbhome_1/bin/sqlplus -s -L / as sysdba" <<'FIN'
SHOW USER
FIN
ERROR:
ORA-01017: invalid username/password; logon denied

SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus
```

Refusé. Vous voyez la conséquence : **quiconque appartient au groupe `dba` sur le serveur possède la base entière.** Et `root` aussi, puisqu'il peut devenir `oracle` quand il veut. On peut écrire les plus beaux profils du monde : si le serveur est mal gardé, ils ne servent à rien. Nous y consacrerons un chapitre de la partie 6.

### Le fichier de mots de passe

Le badge ne marche que sur le serveur lui-même. Et depuis le poste du DBA ? Il faut un mot de passe, rangé hors de la base, dans un petit fichier :

```console
oracle@srv-ora:~$ ls -l $ORACLE_HOME/dbs/orapwORCL
-rw-r----- 1 oracle oinstall 6144 Dec 28 08:05 /u01/app/oracle/product/19c/dbhome_1/dbs/orapwORCL
oracle@srv-ora:~$ sqlplus -s / as sysdba <<'FIN'
SHOW PARAMETER remote_login_passwordfile
COLUMN username FORMAT a12
SELECT username, sysdba, sysoper, sysbackup FROM v$pwfile_users;
FIN
NAME                                 TYPE        VALUE
------------------------------------ ----------- ------------------------------
remote_login_passwordfile            string      EXCLUSIVE

USERNAME     SYSDB SYSOP SYSBA
------------ ----- ----- -----
SYS          TRUE  TRUE  FALSE
```

Ce fichier s'appelle `orapw` suivi du nom de l'instance. `V$PWFILE_USERS` montre ce qu'il contient : pour l'instant, seulement `SYS`. Avec lui, on entre à distance :

```sqlplus
user@pc-admin:~$ sqlplus sys/oracle@srv-ora/ORCL as sysdba

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> SHOW USER
USER is "SYS"
```

::: info
Si le fichier est perdu, on le recrée avec l'outil `orapwd`, par exemple `orapwd file=$ORACLE_HOME/dbs/orapwORCL`. Le paramètre `REMOTE_LOGIN_PASSWORDFILE` permet de l'ignorer complètement : avec la valeur `NONE`, plus personne ne peut administrer la base à distance.
:::

### Des superpouvoirs à la carte

`SYSDBA` peut absolument tout. Or la personne qui lance les sauvegardes n'a pas besoin de lire les factures. Oracle propose des privilèges d'administration plus étroits :

| Privilège | Pour qui ? | Vous devenez |
|-----------|-----------|--------------|
| `SYSDBA` | l'administrateur : tout, y compris lire toutes les données | `SYS` |
| `SYSOPER` | l'astreinte : démarrer, arrêter, changer les journaux | `PUBLIC` |
| `SYSBACKUP` | les sauvegardes, avec RMAN | `SYSBACKUP` |
| `SYSDG` | la base de secours, avec Data Guard | `SYSDG` |
| `SYSKM` | les clés de chiffrement | `SYSKM` |

Créons un compte pour les sauvegardes, et un autre pour l'astreinte de nuit :

```sqlplus
SQL> CREATE USER c_sauvegarde IDENTIFIED BY "Coffre-Fort-26";

User created.

SQL> GRANT SYSBACKUP TO c_sauvegarde;

Grant succeeded.

SQL> CREATE USER c_astreinte IDENTIFIED BY "Nuit-Blanche-26";

User created.

SQL> GRANT SYSOPER TO c_astreinte;

Grant succeeded.

SQL> COLUMN username FORMAT a14
SQL> SELECT username, sysdba, sysoper, sysbackup FROM v$pwfile_users;

USERNAME       SYSDB SYSOP SYSBA
-------------- ----- ----- -----
SYS            TRUE  TRUE  FALSE
C_SAUVEGARDE   FALSE FALSE TRUE
C_ASTREINTE    FALSE TRUE  FALSE
```

Ils sont entrés dans le fichier de mots de passe **tout seuls**, au moment du `GRANT`. Que peut faire le premier ?

```sqlplus
user@pc-admin:~$ sqlplus c_sauvegarde/Coffre-Fort-26@srv-ora/ORCL as sysbackup

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> SHOW USER
USER is "SYSBACKUP"
SQL> SELECT name, log_mode FROM v$database;

NAME      LOG_MODE
--------- ------------
ORCL      NOARCHIVELOG

SQL> SELECT carte FROM hotel.clients;
SELECT carte FROM hotel.clients
                        *
ERROR at line 1:
ORA-01031: insufficient privileges
```

Il voit l'état de la base, il peut la sauvegarder, mais les cartes de crédit lui restent invisibles. Et le second ?

```sqlplus
user@pc-admin:~$ sqlplus c_astreinte/Nuit-Blanche-26@srv-ora/ORCL as sysoper

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> SHOW USER
USER is "PUBLIC"
SQL> SELECT status FROM v$instance;
SELECT status FROM v$instance
                   *
ERROR at line 1:
ORA-00942: table or view does not exist

SQL> SELECT carte FROM hotel.clients;
SELECT carte FROM hotel.clients
                        *
ERROR at line 1:
ORA-00942: table or view does not exist
```

`USER is "PUBLIC"` : pour la base, il n'est personne. Il ne peut pas lire une table, ni même une vue d'administration. En revanche, il peut l'arrêter et la redémarrer à trois heures du matin, et c'est tout ce qu'on lui demande.

::: question
Si je donne `SYSBACKUP` à quelqu'un, il pourra emporter une sauvegarde complète chez lui, non ? Et tout lire tranquillement ?
:::

Excellente objection. Oui : une sauvegarde contient toutes les données. Ne pas les voir à l'écran n'est qu'un premier pas. Le second consiste à **chiffrer** les fichiers et les sauvegardes. Ce sera l'objet du chapitre 34.

### SYS a droit à un coffre à part

Même un compte qui possède `SELECT ANY TABLE` ne peut pas lire les tables de `SYS`. Prêtons ce privilège à Nadia, le temps d'un essai :

```sqlplus
SQL> GRANT SELECT ANY TABLE TO nadia;

Grant succeeded.

SQL> CONNECT nadia/"un chamois sur la crete"
Connected.
SQL> SELECT COUNT(*) FROM hotel.factures;

  COUNT(*)
----------
         5

SQL> SELECT COUNT(*) FROM dba_users;
SELECT COUNT(*) FROM dba_users
                     *
ERROR at line 1:
ORA-00942: table or view does not exist

SQL> CONNECT / as sysdba
Connected.
SQL> REVOKE SELECT ANY TABLE FROM nadia;

Revoke succeeded.
```

Toutes les tables, oui, sauf celles du dictionnaire. Oracle les met à l'écart pour qu'un droit en `ANY` ne permette pas de lire les empreintes des mots de passe. Pour consulter le dictionnaire, il faut `SELECT ANY DICTIONARY`, ou le rôle `SELECT_CATALOG_ROLE`, que l'on réserve aux outils de surveillance.

### En résumé

- `/ as sysdba` : c'est le **système** qui vous reconnaît, grâce au groupe `dba`.
- `sys/… as sysdba` à distance : c'est le **fichier de mots de passe** `orapwORCL`.
- `SYSOPER`, `SYSBACKUP`, `SYSDG`, `SYSKM` découpent les superpouvoirs.
- Au quotidien, un administrateur travaille avec son compte à lui, et ne devient `SYSDBA` que lorsqu'il le faut.
- Le meilleur mot de passe de `SYS` ne protège rien si le serveur est ouvert.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| qui a un privilège d'administration | `V$PWFILE_USERS` |
| si l'accès distant est permis | le paramètre `REMOTE_LOGIN_PASSWORDFILE` |
| qui est du groupe `dba` sur le serveur | `/etc/group` |
