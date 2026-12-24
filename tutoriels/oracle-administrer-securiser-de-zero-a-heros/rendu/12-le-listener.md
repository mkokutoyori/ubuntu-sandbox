## Le listener et Oracle Net

Jusqu'ici, nous avons presque toujours parlé à la base depuis le serveur lui-même. La réception, elle, est au rez-de-chaussée, et le serveur est à la cave. Entre les deux : un réseau, et une question toute bête. Quand Karim tape son mot de passe à l'accueil, **qui** décroche au sous-sol ?

Ce chapitre répond à cette question, puis à celle qui la suit toujours : « Ça ne marche pas, il y a marqué ORA-12514. » Vous allez voir que ces erreurs, réputées obscures, sont en fait très bavardes.

### Un standard téléphonique

L'instance ne surveille pas le réseau elle-même. Elle délègue ce travail à un petit programme, le **listener** (« celui qui écoute »). C'est le standardiste de l'hôtel : il attend les appels sur un numéro connu, demande « vous désirez ? », met le client en relation avec le bon service, puis se retire. Une fois la conversation engagée, il n'y participe plus.

- Son numéro : le **port** 1521, la valeur habituelle d'Oracle ;
- ce qu'il demande : un **nom de service**, c'est-à-dire « à quelle base voulez-vous parler ? ».

Son outil s'appelle `lsnrctl`, pour *listener control*. Demandons-lui comment il va :

```console
oracle@srv-ora:~$ lsnrctl status
LSNRCTL for Linux: Version 19.0.0.0.0 - Production on 28-DEC-2026 08:17:06

Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=0.0.0.0)(PORT=1521)))
STATUS of the LISTENER
------------------------
Alias                     LISTENER
Version                   TNSLSNR for Linux: Version 19.0.0.0.0 - Production
Start Date                28-DEC-2026 08:05:00
Uptime                    0 days 0 hr. 12 min. 6 sec
Trace Level               off
Security                  ON: Local OS Authentication
SNMP                      OFF
Listener Parameter File   /u01/app/oracle/product/19c/dbhome_1/network/admin/listener.ora
Listener Log File         /u01/app/oracle/diag/tnslsnr/srv-ora/listener/alert/log.xml
Listening Endpoints Summary...
  (DESCRIPTION=(ADDRESS=(PROTOCOL=tcp)(HOST=0.0.0.0)(PORT=1521)))
Services Summary...
Service "ORCL" has 2 instance(s).
  Instance "ORCL", status UNKNOWN, has 1 handler(s) for this service...
  Instance "ORCL", status READY, has 1 handler(s) for this service...
Service "ORCLPDB1" has 1 instance(s).
  Instance "ORCL", status READY, has 1 handler(s) for this service...
The command completed successfully
```

Il y a beaucoup de lignes, mais trois endroits suffisent :

- `Start Date` et `Uptime` : il tourne, et depuis quand ;
- `Listening Endpoints Summary` : où il écoute. `HOST=0.0.0.0` signifie « sur toutes les cartes réseau du serveur », et `PORT=1521`, nous l'avons vu ;
- `Services Summary` : **les services qu'il connaît**. C'est la partie la plus utile du monde le jour où quelqu'un n'arrive pas à se connecter.

Nous y lisons `ORCL`, notre base, et `ORCLPDB1`, une base enfichable livrée avec le système et dont l'hôtel ne se sert pas.

::: question
Pourquoi `ORCL` apparaît-il deux fois, une fois `UNKNOWN` et une fois `READY` ?
:::

Parce qu'on lui en a parlé deux fois. Un listener apprend l'existence d'un service de deux façons :

- **statique** : c'est écrit dans son fichier de configuration. Il y croit sur parole, sans savoir si la base tourne vraiment. D'où `UNKNOWN`, « je ne sais pas » ;
- **dynamique** : l'instance vient se présenter elle-même. « Bonjour, je suis `ORCL`, je suis prête. » D'où `READY`.

Le fichier de configuration est ici :

```console
oracle@srv-ora:~$ cat $ORACLE_HOME/network/admin/listener.ora
LISTENER =
  (DESCRIPTION_LIST =
    (DESCRIPTION =
      (ADDRESS = (PROTOCOL = TCP)(HOST = 0.0.0.0)(PORT = 1521))
    )
  )

SID_LIST_LISTENER =
  (SID_LIST =
    (SID_DESC =
      (GLOBAL_DBNAME = ORCL)
      (ORACLE_HOME = /u01/app/oracle/product/19c/dbhome_1)
      (SID_NAME = ORCL)
    )
  )

ADR_BASE_LISTENER = /u01/app/oracle
```

On y retrouve l'adresse d'écoute, puis, dans `SID_LIST_LISTENER`, l'inscription statique de notre base.

::: remember
`READY` : l'instance s'est présentée elle-même, elle est là. `UNKNOWN` : c'est écrit dans un fichier, sans garantie.
:::

### Appeler depuis une autre machine

Passons sur `PC-ADMIN` et connectons Karim, à distance cette fois :

```sqlplus
user@pc-admin:~$ sqlplus karim/karim@srv-ora/ORCL
Last Successful login time: Mon Dec 28 2026 08:05:53 +00:00

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN qui FORMAT a8
SQL> COLUMN depuis FORMAT a10
SQL> COLUMN adresse FORMAT a16
SQL> COLUMN service FORMAT a10
SQL> SELECT USER AS qui,
  2         SYS_CONTEXT('USERENV', 'HOST') AS depuis,
  3         SYS_CONTEXT('USERENV', 'IP_ADDRESS') AS adresse,
  4         SYS_CONTEXT('USERENV', 'SERVICE_NAME') AS service
  5  FROM dual;

QUI      DEPUIS     ADRESSE          SERVICE
-------- ---------- ---------------- ----------
KARIM    pc-admin   192.168.60.100   ORCL
```

Regardez l'adresse, après le `@` : `srv-ora/ORCL`. C'est la forme la plus simple, appelée **EZConnect** :

> utilisateur/mot_de_passe@**machine**:**port**/**service**

Le port est facultatif quand c'est 1521. Et `SYS_CONTEXT` nous confirme que la base sait à qui elle parle : le nom de la machine, son adresse, et le service demandé. Nous nous en servirons beaucoup pour l'audit, au chapitre 27.

::: warning
Taper le mot de passe dans la commande est pratique pour apprendre, et dangereux dans la vraie vie : il peut se lire dans l'historique du terminal et dans la liste des processus. Tapez plutôt `sqlplus karim@srv-ora/ORCL` et attendez qu'on vous le demande.
:::

### Le carnet d'adresses

`srv-ora/ORCL`, cela va encore. Mais le jour où la base déménage sur un autre serveur, il faudra corriger tous les programmes. On préfère leur donner un **alias**, un nom court, et tenir un carnet d'adresses. C'est le fichier `tnsnames.ora`, et il se trouve **du côté de celui qui appelle** :

```console
oracle@srv-ora:~$ cat $ORACLE_HOME/network/admin/tnsnames.ora
ORCL =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = localhost)(PORT = 1521))
    (CONNECT_DATA =
      (SERVER = DEDICATED)
      (SERVICE_NAME = ORCL)
    )
  )

ORCLPDB =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = localhost)(PORT = 1521))
    (CONNECT_DATA =
      (SERVER = DEDICATED)
      (SERVICE_NAME = ORCLPDB)
    )
  )
```

Chaque entrée dit la même chose qu'EZConnect, en plus bavard : une adresse (protocole, machine, port) et un nom de service. Ajoutons la nôtre. Et pour vérifier qu'elle est lisible, un petit outil, `tnsping` :

```console
oracle@srv-ora:~$ cat >> $ORACLE_HOME/network/admin/tnsnames.ora <<'EOF'
HOTEL =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = srv-ora)(PORT = 1521))
    (CONNECT_DATA =
      (SERVER = DEDICATED)
      (SERVICE_NAME = ORCL)
    )
  )
EOF
oracle@srv-ora:~$ tnsping hotel
TNS Ping Utility for Linux: Version 19.0.0.0.0 - Production on 28-DEC-2026 08:17:06

Used parameter files:
/u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora

Used TNSNAMES adapter to resolve the alias
Attempting to contact (DESCRIPTION = (ADDRESS = (PROTOCOL = TCP)(HOST = srv-ora)(PORT = 1521)) (CONNECT_DATA = (SERVER = DEDICATED) (SERVICE_NAME = ORCL)))
OK (0 msec)
```

`OK`. `tnsping` a trouvé l'alias dans le carnet, il a appelé, et quelqu'un a décroché.

::: warning
`tnsping` teste seulement le standard, pas la chambre ! Il vérifie que le **listener** répond à cette adresse. Il ne se connecte pas à la base, et il dira `OK` même si le nom du service est faux ou si l'instance est arrêtée.
:::

L'alias s'utilise à la place de l'adresse :

```sqlplus
oracle@srv-ora:~$ sqlplus karim/karim@hotel
Last Successful login time: Mon Dec 28 2026 08:17:06 +00:00

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> SELECT COUNT(*) AS chambres FROM hotel.chambres;

  CHAMBRES
----------
         8
```

### Trois pannes, trois messages

Voici maintenant la partie que vous relirez un lundi matin. Provoquons les trois erreurs les plus courantes, en commençant par une faute de frappe dans l'alias, un `l` de trop :

```console
oracle@srv-ora:~$ sqlplus -L -s karim/karim@hotell
ERROR:
ORA-12154: TNS:could not resolve the connect identifier specified

SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus
```

`ORA-12154` : *impossible de résoudre l'identifiant*. L'appel n'est même pas parti. L'alias n'est pas dans le carnet, ou bien le carnet n'est pas celui que vous croyez. Le problème est **chez vous**, inutile de déranger le serveur.

Même faute de frappe, mais dans le nom du service :

```console
oracle@srv-ora:~$ sqlplus -L -s karim/karim@srv-ora/hotell
ERROR:
ORA-12514: TNS:listener does not currently know of service requested in connect
descriptor

SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus
```

`ORA-12514` : *le listener ne connaît pas ce service*. Cette fois l'appel a abouti, le standardiste a décroché, et il a répondu : « Personne de ce nom ici. » Soit le nom est faux, soit l'instance ne s'est pas présentée, soit elle est arrêtée. Comparez avec la liste de `lsnrctl status`.

Et avec un mauvais numéro de port :

```console
oracle@srv-ora:~$ sqlplus -L -s karim/karim@srv-ora:1522/ORCL
ERROR:
ORA-12541: TNS:no listener

SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus
```

`ORA-12541` : *pas de listener*. Ça sonne dans le vide. Mauvais port, mauvaise machine, ou listener arrêté.

| Message | Jusqu'où l'appel est allé | Où chercher |
|---------|---------------------------|-------------|
| `ORA-12154` | nulle part | l'alias, le fichier `tnsnames.ora` du client |
| `ORA-12541` | jusqu'à la machine | le port, le listener arrêté |
| `ORA-12514` | jusqu'au listener | le nom du service, l'instance |
| `ORA-01017` | jusqu'à la base | le nom d'utilisateur, le mot de passe |

::: remember
Ces messages ne disent pas seulement que l'appel a échoué, ils disent **où** il s'est arrêté. Plus on descend dans le tableau, plus on était près du but.
:::

### Le listener peut mourir, la base ne le saura pas

Arrêtons le standard :

```console
oracle@srv-ora:~$ lsnrctl stop
LSNRCTL for Linux: Version 19.0.0.0.0 - Production on 28-DEC-2026 08:17:06

Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=0.0.0.0)(PORT=1521)))
The command completed successfully
oracle@srv-ora:~$ sqlplus -L -s karim/karim@srv-ora/ORCL
ERROR:
ORA-12541: TNS:no listener

SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus
```

Plus personne ne peut entrer par le réseau. Et la base ?

```sqlplus
SQL> SELECT 'la base va tres bien' AS message FROM dual;

MESSAGE
--------------------
la base va tres bien
```

Elle ne s'est aperçue de rien. Depuis le serveur, sans `@`, on s'adresse directement à l'instance, sans passer par le standard. De même, les conversations déjà engagées continuent : le standardiste est parti, mais les lignes sont ouvertes.

C'est donc un diagnostic en deux coups de cuillère à pot : si ça marche sur le serveur et pas à distance, le coupable est le listener ou le réseau. Rallumons-le :

```console
oracle@srv-ora:~$ lsnrctl start
LSNRCTL for Linux: Version 19.0.0.0.0 - Production on 28-DEC-2026 08:17:06

Starting /u01/app/oracle/product/19c/dbhome_1/bin/tnslsnr: please wait...

TNSLSNR for Linux: Version 19.0.0.0.0 - Production
System parameter file is /u01/app/oracle/product/19c/dbhome_1/network/admin/listener.ora
Log messages written to /u01/app/oracle/diag/tnslsnr/srv-ora/listener/alert/log.xml
Listening on: (DESCRIPTION=(ADDRESS=(PROTOCOL=tcp)(HOST=0.0.0.0)(PORT=1521)))

Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=0.0.0.0)(PORT=1521)))
STATUS of the LISTENER
------------------------
Alias                     LISTENER
Version                   TNSLSNR for Linux: Version 19.0.0.0.0 - Production
Start Date                28-DEC-2026 08:17:06
Uptime                    0 days 0 hr. 0 min. 0 sec
Trace Level               off
Security                  ON: Local OS Authentication
SNMP                      OFF
Listener Parameter File   /u01/app/oracle/product/19c/dbhome_1/network/admin/listener.ora
Listener Log File         /u01/app/oracle/diag/tnslsnr/srv-ora/listener/alert/log.xml
Listening Endpoints Summary...
  (DESCRIPTION=(ADDRESS=(PROTOCOL=tcp)(HOST=0.0.0.0)(PORT=1521)))
Services Summary...
Service "ORCL" has 2 instance(s).
  Instance "ORCL", status UNKNOWN, has 1 handler(s) for this service...
  Instance "ORCL", status READY, has 1 handler(s) for this service...
Service "ORCLPDB1" has 1 instance(s).
  Instance "ORCL", status READY, has 1 handler(s) for this service...
The command completed successfully
```

L'instance se représente à lui d'elle-même, au bout d'une minute au plus. Si vous êtes pressé, faites-lui signe :

```sqlplus
SQL> ALTER SYSTEM REGISTER;

System altered.
```

::: info
Notez-le quelque part, vous en aurez besoin : après un redémarrage du listener, un `ORA-12514` pendant quelques secondes est normal. Un `ALTER SYSTEM REGISTER` et il disparaît.
:::

### Un service par usage

Une même base peut porter plusieurs noms de service. Voici ceux qui sont actifs :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN name FORMAT a18
SQL> COLUMN network_name FORMAT a18
SQL> SELECT name, network_name FROM v$active_services ORDER BY name;

NAME               NETWORK_NAME
------------------ ------------------
ORCL               ORCL
ORCLPDB1           ORCLPDB1
SYS$BACKGROUND
SYS$USERS
```

Les deux derniers sont internes : `SYS$USERS` est celui des connexions locales, `SYS$BACKGROUND` celui des processus d'arrière-plan.

Pourquoi en créer d'autres, puisqu'ils mènent tous à la même base ? Pour savoir **qui fait quoi**. Si la réception passe par `reception` et la comptabilité par `compta`, vous pourrez mesurer, limiter ou couper l'un sans toucher à l'autre. À l'hôtel aussi, le room service et la conciergerie ont deux numéros, même si c'est le même téléphone.

Le paquet `DBMS_SERVICE` s'en charge :

```sqlplus
SQL> BEGIN
  2    DBMS_SERVICE.CREATE_SERVICE(service_name => 'reception', network_name => 'reception');
  3    DBMS_SERVICE.START_SERVICE('reception');
  4  END;
  5  /

PL/SQL procedure successfully completed.
```

```sqlplus
user@pc-admin:~$ sqlplus karim/karim@srv-ora/reception
Last Successful login time: Mon Dec 28 2026 08:17:06 +00:00

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> SELECT SYS_CONTEXT('USERENV', 'SERVICE_NAME') AS service FROM dual;

SERVICE
--------------------------------------------------------------------------------
reception
```

Aucun fichier de configuration à modifier : l'instance a annoncé le nouveau service au listener toute seule. C'est tout l'intérêt de l'enregistrement dynamique.

### Le registre des appels

Le listener note tout ce qui passe. Son journal est rangé à côté de celui de la base :

```console
oracle@srv-ora:~$ grep establish /u01/app/oracle/diag/tnslsnr/srv-ora/listener/trace/listener.log | tail -n 3
28-DEC-2026 08:17:06 * (CONNECT_DATA=(SERVICE_NAME=ORCL)(CID=(PROGRAM=sqlplus)(HOST=srv-ora)(USER=oracle))) * (ADDRESS=(PROTOCOL=tcp)(HOST=127.0.0.1)(PORT=43316)) * establish * ORCL * 0
28-DEC-2026 08:17:06 * (CONNECT_DATA=(SERVICE_NAME=hotell)(CID=(PROGRAM=sqlplus)(HOST=srv-ora)(USER=oracle))) * (ADDRESS=(PROTOCOL=tcp)(HOST=127.0.0.1)(PORT=43326)) * establish * hotell * 12514
28-DEC-2026 08:17:06 * (CONNECT_DATA=(SERVICE_NAME=reception)(CID=(PROGRAM=sqlplus)(HOST=pc-admin)(USER=user))) * (ADDRESS=(PROTOCOL=tcp)(HOST=192.168.60.100)(PORT=59726)) * establish * reception * 0
```

Pour chaque appel : la date, le service demandé, le programme et l'utilisateur, l'adresse d'origine, puis un code. `0` veut dire que tout s'est bien passé. Au milieu, vous reconnaissez notre faute de frappe : le service `hotell`, et le code `12514` au bout de la ligne. Un appel refusé laisse donc une trace, avec le nom de celui qui a essayé. Pour retrouver le vieux poste du bar qui cherche encore une base disparue depuis trois ans, il n'y a pas mieux.

### À vous de jouer

Lucie veut son propre numéro.

1. Créez et démarrez un service `compta`.
2. Ajoutez un alias `COMPTA` au carnet d'adresses du serveur, et testez-le.
3. Connectez Lucie par cet alias, et prouvez qu'elle est bien passée par le service `compta`. (Son mot de passe est `compta`, lui aussi. Oui, il faudra en parler.)

#### Correction

```sqlplus
SQL> BEGIN
  2    DBMS_SERVICE.CREATE_SERVICE(service_name => 'compta', network_name => 'compta');
  3    DBMS_SERVICE.START_SERVICE('compta');
  4  END;
  5  /

PL/SQL procedure successfully completed.
```

```console
oracle@srv-ora:~$ cat >> $ORACLE_HOME/network/admin/tnsnames.ora <<'EOF'
COMPTA =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = srv-ora)(PORT = 1521))
    (CONNECT_DATA = (SERVICE_NAME = compta))
  )
EOF
oracle@srv-ora:~$ tnsping compta
TNS Ping Utility for Linux: Version 19.0.0.0.0 - Production on 28-DEC-2026 08:17:06

Used parameter files:
/u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora

Used TNSNAMES adapter to resolve the alias
Attempting to contact (DESCRIPTION = (ADDRESS = (PROTOCOL = TCP)(HOST = srv-ora)(PORT = 1521)) (CONNECT_DATA = (SERVICE_NAME = compta)))
OK (0 msec)
```

```sqlplus
oracle@srv-ora:~$ sqlplus lucie/compta@compta

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> COLUMN qui FORMAT a10
SQL> COLUMN service FORMAT a10
SQL> SELECT USER AS qui, SYS_CONTEXT('USERENV', 'SERVICE_NAME') AS service FROM dual;

QUI        SERVICE
---------- ----------
LUCIE      compta
```

### En résumé

- Le **listener** écoute sur le port 1521 et met les clients en relation avec l'instance, puis il se retire.
- `lsnrctl status` montre surtout la liste des **services** qu'il connaît : `READY` s'ils se sont présentés eux-mêmes, `UNKNOWN` s'ils viennent d'un fichier.
- **EZConnect** : `utilisateur@machine:port/service`. Un **alias** se déclare dans `tnsnames.ora`, côté client.
- `tnsping` teste le listener, pas la base.
- `ORA-12154` : alias inconnu. `ORA-12541` : personne n'écoute. `ORA-12514` : service inconnu du listener.
- Ça marche sur le serveur mais pas à distance ? Regardez du côté du listener.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| l'état du listener, les services connus | `lsnrctl status`, `lsnrctl services` |
| les services actifs de l'instance | `V$ACTIVE_SERVICES`, `DBA_SERVICES` |
| par quel service une session est arrivée | `V$SESSION`, colonne `SERVICE_NAME` |
| la configuration du listener | `listener.ora` |
| les alias d'un client | `tnsnames.ora` |
| les appels reçus | `listener.log` |
