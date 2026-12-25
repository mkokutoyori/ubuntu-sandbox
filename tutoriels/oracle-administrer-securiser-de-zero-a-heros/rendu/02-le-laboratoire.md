## Le laboratoire de l'hôtel

Il est temps de mettre les mains dans le cambouis. Dans ce chapitre, nous allons installer le laboratoire, faire le tour des machines, et dire bonjour à la base de l'Hôtel des Trois Sapins.

« Installer » est d'ailleurs un bien grand mot : il n'y a rien à télécharger ni à configurer. Tout se passe dans votre navigateur.

### Ubuntu Sandbox en deux mots

**Ubuntu Sandbox** est un simulateur de réseau. Sur une grande feuille blanche, le **canevas**, on pose des équipements (ordinateurs, serveurs, commutateurs…), on les relie avec des câbles, et chaque équipement se comporte comme une vraie machine : on ouvre son terminal, on tape des commandes, et les machines se parlent à travers le réseau simulé.

Les serveurs Linux du simulateur peuvent héberger une base Oracle 19c, avec les outils que l'on trouve sur un vrai serveur.

::: info
Tout ce qui se passe dans le simulateur reste dans votre navigateur. Rien n'est envoyé nulle part, et vous ne risquez absolument rien à tout casser. D'ailleurs, il nous arrivera de le faire exprès.
:::

### Importer le laboratoire

Le laboratoire est livré sous la forme d'un fichier : `00-hotel.json`. Vous le trouverez dans le dossier `labs` de ce cours, à côté du PDF que vous êtes en train de lire. Pour le charger :

1. ouvrez Ubuntu Sandbox dans votre navigateur ;
2. dans la barre d'outils, cliquez sur le bouton **Importer** ;
3. choisissez le fichier `00-hotel.json`.

Et voilà ! Six équipements apparaissent sur le canevas, reliés par des câbles.

::: info
**Un lab par chapitre.** À côté de `00-hotel.json`, vous verrez toute une série : `chapitre-02.json`, `chapitre-03.json`, et ainsi de suite. Chacun contient l'hôtel **tel qu'il doit être au début du chapitre**. Vous suivez le livre dans l'ordre ? Vous n'en avez pas besoin : votre laboratoire évolue tout seul. Mais si vous avez tout cassé, ou si vous voulez aller droit au chapitre 27, importez `chapitre-27.json` : tout ce que les chapitres précédents ont mis en place y est déjà.
:::

### Le tour du propriétaire

| Équipement | Adresse IP | Rôle |
|------------|------------|------|
| `SRV-ORA` | 192.168.60.10 | le serveur de base de données : c'est là que vit la base Oracle de l'hôtel |
| `SRV-APPLI` | 192.168.60.20 | le serveur de l'application de réservation, qui interroge la base |
| `SRV-COFFRE` | 192.168.60.30 | un serveur à part, où nous mettrons des choses à l'abri |
| `PC-ADMIN` | 192.168.60.100 | votre poste de travail |
| `PC-VISITEUR` | 192.168.60.66 | l'ordinateur portable d'un « client », branché sur le réseau de l'hôtel |
| `SW-HOTEL` | | le commutateur (*switch*) qui relie tout ce petit monde |

Toutes les machines sont sur le même réseau, `192.168.60.0/24`.

::: question
Un client de l'hôtel, sur le même réseau que la base de données ? C'est bien prudent ?
:::

Pas du tout ! C'est même une très mauvaise idée, et hélas une situation assez courante : on branche tout sur la même prise, « ça marche », et on n'y pense plus. Nous réglerons ce problème dans la partie 6. En attendant, gardez un œil sur ce portable : il sera notre visiteur trop curieux.

### Premier pas sur srv-ora

Double-cliquez sur `SRV-ORA` : son terminal s'ouvre. Vous êtes connecté en tant que `root`, l'administrateur de la machine, ce que confirme le `#` à la fin de l'invite.

```console
root@srv-ora:~# whoami
root
root@srv-ora:~# hostname
srv-ora
```

La commande `whoami` (« qui suis-je ? ») affiche le nom de l'utilisateur connecté, et `hostname` le nom de la machine.

#### Devenir oracle

Sur un serveur Oracle, on ne travaille presque jamais en `root`. Le logiciel et tous les fichiers de la base appartiennent à un utilisateur Linux dédié, qui s'appelle traditionnellement `oracle`. Pour devenir cet utilisateur, tapez :

```console
su - oracle
```

L'invite se termine maintenant par un `$` : vous n'êtes plus `root`. Regardons qui nous sommes devenus :

```console
oracle@srv-ora:~$ id
uid=54321(oracle) gid=54321(oinstall) groups=54321(oinstall),54322(dba)
```

L'utilisateur `oracle` appartient à deux groupes Linux : `oinstall`, le groupe propriétaire du logiciel, et surtout `dba`, le groupe des administrateurs de la base. Retenez bien ce groupe `dba` : il va jouer un rôle essentiel dans une minute.

::: warning
N'oubliez pas le tiret dans `su - oracle` ! Sans lui, vous devenez bien `oracle`, mais sans charger son environnement, et les commandes d'Oracle ne seraient pas trouvées.
:::

#### Les variables d'environnement

Cet environnement, justement, parlons-en. Il tient en quelques variables, dont voici les plus importantes :

```console
oracle@srv-ora:~$ echo $ORACLE_SID
ORCL
oracle@srv-ora:~$ echo $ORACLE_HOME
/u01/app/oracle/product/19c/dbhome_1
oracle@srv-ora:~$ which sqlplus lsnrctl
/u01/app/oracle/product/19c/dbhome_1/bin/sqlplus
/u01/app/oracle/product/19c/dbhome_1/bin/lsnrctl
```

- `ORACLE_SID` est le nom de l'instance à laquelle les outils vont parler. Ici, `ORCL`. Un même serveur peut en héberger plusieurs : c'est cette variable qui les départage.
- `ORACLE_HOME` est le dossier où le logiciel Oracle est installé. Les programmes sont dans son sous-dossier `bin`.

La commande `which` nous montre que `sqlplus` et `lsnrctl`, deux outils que nous utiliserons souvent, viennent bien de là.

::: remember
Avant toute manipulation sur un serveur Oracle, vérifiez **où** vous êtes (`hostname`), **qui** vous êtes (`whoami`) et **à quelle base** vous allez parler (`echo $ORACLE_SID`). Trois secondes qui peuvent vous éviter d'arrêter la mauvaise base.
:::

### Dire bonjour à la base

Pour parler à la base, nous allons utiliser **SQL*Plus**, l'outil en ligne de commande livré avec Oracle. Toujours en tant qu'`oracle`, tapez :

```console
sqlplus / as sysdba
```

Décortiquons cette commande, car vous allez la taper des centaines de fois :

- `sqlplus` lance l'outil ;
- `/` signifie « pas de nom ni de mot de passe : c'est le système d'exploitation qui se porte garant de moi » ;
- `as sysdba` demande le privilège **SYSDBA**, le pouvoir suprême sur une base Oracle.

::: question
Tous les pouvoirs, sans mot de passe ? Ça commence bien, pour un cours sur la sécurité !
:::

Remarque très juste. Oracle n'accepte cette connexion que parce que votre utilisateur Linux appartient au groupe `dba`. Un autre utilisateur du serveur serait refusé. Autrement dit, **la sécurité de la base commence par celle du système** : quiconque devient `oracle` sur cette machine devient le maître de la base. Nous y reviendrons au chapitre 28.

SQL*Plus affiche une bannière, puis l'invite `SQL>`. La base vous écoute. Première question : qui es-tu, et es-tu ouverte ?

```sqlplus
SQL> SELECT name, open_mode FROM v$database;

NAME      OPEN_MODE
--------- --------------------
ORCL      READ WRITE
```

La base s'appelle `ORCL`, et elle est ouverte en lecture et en écriture (`READ WRITE`). `V$DATABASE` est une **vue dynamique** : une sorte de table spéciale, tenue à jour par Oracle lui-même, qui décrit l'état de la base. Il en existe des centaines, et nous leur consacrerons un chapitre entier.

### Les tables de l'hôtel

Demandons maintenant à Oracle la liste des tables qui appartiennent à l'hôtel :

```sqlplus
SQL> SELECT table_name FROM dba_tables WHERE owner = 'HOTEL' ORDER BY table_name;

TABLE_NAME
--------------------------------------------------------------------------------
CHAMBRES
CLIENTS
EMPLOYES
FACTURES
RESERVATIONS
```

Cinq tables. Voici comment elles s'articulent :

| Table | Ce qu'elle contient |
|-------|---------------------|
| `CHAMBRES` | les huit chambres, leur catégorie et le prix de la nuit |
| `CLIENTS` | les clients, leur courriel et… leur numéro de carte |
| `RESERVATIONS` | qui dort où, à partir de quand, et pour combien de nuits |
| `FACTURES` | ce que chaque réservation a coûté, et si c'est payé |
| `EMPLOYES` | le personnel, son service et son salaire |

Et voici les réservations, avec le nom des clients :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> SELECT c.nom, r.chambre_id, r.arrivee, r.nuits FROM hotel.reservations r JOIN hotel.clients c ON c.client_id = r.client_id ORDER BY r.arrivee;

NOM                  CHAMBRE_ID ARRIVEE        NUITS
-------------------- ---------- --------- ----------
Anne Dupin                  301 24-DEC-26          5
Paul Roche                  103 26-DEC-26          2
Ines Moreau                 203 27-DEC-26          7
Marc Lefort                 101 28-DEC-26          1
Sofia Rossi                 201 28-DEC-26          4
Jean Petit                  102 29-DEC-26          2
Anne Dupin                  301 13-FEB-27          7
Paul Roche                  104 05-MAR-27          2

8 rows selected.
```

Nous sommes le 28 décembre 2026, en pleines vacances de Noël. Anne Dupin occupe la suite 301 depuis le réveillon, et elle a tellement aimé qu'elle l'a déjà réservée pour la Saint-Valentin.

::: info
Je vous présente les numéros de carte et les salaires comme de simples colonnes, parce que c'est ainsi que la base les range aujourd'hui : en clair, à la vue de quiconque arrive à lire la table. Notez-le dans un coin de votre tête. À la fin du cours, ce ne sera plus vrai.
:::

### L'application de réservation

Les clients ne tapent pas de SQL, et Karim non plus. Ils passent par une application, installée sur `SRV-APPLI`. La nôtre est toute petite : un script qui affiche la liste des arrivées pour l'écran de la réception. Ouvrez le terminal de `SRV-APPLI`, et lancez-la :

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

Le script s'est connecté à la base **à travers le réseau**, a posé sa question, et a affiché la réponse. C'est ainsi que fonctionnent presque toutes les applications : un serveur d'application d'un côté, un serveur de base de données de l'autre, et un câble entre les deux.

### Se connecter depuis son poste

Vous aussi, vous pouvez parler à la base sans vous lever. Ouvrez le terminal de `PC-ADMIN`, et connectez-vous avec le compte d'Odile, la directrice. Elle vous a donné son mot de passe sur un papier (ne soupirez pas trop fort, nous arrangerons cela aussi) :

```sqlplus
user@pc-admin:~$ sqlplus odile/sapin@srv-ora/ORCL

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> SHOW USER
USER is "ODILE"
SQL> SELECT COUNT(*) FROM hotel.reservations;

  COUNT(*)
----------
         8
```

La forme change un peu : `odile/sapin@srv-ora/ORCL` se lit « le compte `odile`, avec le mot de passe `sapin`, sur la machine `srv-ora`, au service `ORCL` ». `SHOW USER` confirme sous quelle identité nous travaillons.

Vous avez maintenant deux portes d'entrée :

- **la porte de service**, `sqlplus / as sysdba`, sur le serveur lui-même : tous les pouvoirs ;
- **la porte principale**, `sqlplus compte/motdepasse@machine/service`, depuis n'importe où sur le réseau : les pouvoirs du compte, et rien de plus.

Pour quitter SQL*Plus, tapez `EXIT`.

::: warning
En écrivant le mot de passe sur la ligne de commande, vous le laissez dans l'historique du terminal, et parfois à la vue des autres utilisateurs de la machine. Pour apprendre, c'est commode. Dans la vraie vie, tapez `sqlplus odile@srv-ora/ORCL` : SQL*Plus vous demandera le mot de passe sans l'afficher.
:::

### En résumé

- Le laboratoire s'importe d'un clic : `labs/00-hotel.json`, ou `labs/chapitre-NN.json` pour sauter directement à un chapitre.
- Sur le serveur, on travaille avec l'utilisateur Linux `oracle` (`su - oracle`, avec le tiret).
- `ORACLE_SID` dit à quelle instance on parle, `ORACLE_HOME` où est installé le logiciel.
- `sqlplus / as sysdba` donne tous les pouvoirs, sans mot de passe, aux membres du groupe Linux `dba`.
- `sqlplus compte/motdepasse@machine/service` se connecte à travers le réseau, avec les droits du compte.
- Les données de l'hôtel sont dans cinq tables, qui appartiennent au schéma `HOTEL`.

Vous savez entrer. Voyons maintenant ce qu'il y a derrière la porte.
