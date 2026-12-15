## Le laboratoire du Refuge

Assez de théorie pour le moment : il est temps de mettre les mains dans le cambouis ! Dans ce chapitre, nous allons installer le laboratoire qui nous accompagnera pendant tout le cours, faire le tour du propriétaire, et dire bonjour à la base de données du Refuge.

Rassurez-vous, « installer » est un bien grand mot : il n'y a rien à télécharger ni à configurer. Tout se passe dans votre navigateur.

### Ubuntu Sandbox en deux mots

**Ubuntu Sandbox** est un simulateur de réseau. Sur une grande feuille blanche, le **canevas**, on pose des équipements (ordinateurs, serveurs, commutateurs, routeurs…), on les relie avec des câbles, et chaque équipement se comporte comme une vraie machine : on peut ouvrir son terminal, taper des commandes, et les machines communiquent entre elles à travers le réseau simulé.

Les serveurs Linux du simulateur peuvent héberger une base Oracle 19c, avec les outils que l'on trouve sur un vrai serveur : SQL*Plus pour parler SQL à la base, et bien sûr RMAN.

::: info
Tout ce qui se passe dans le simulateur reste dans votre navigateur. Rien n'est envoyé nulle part, et vous ne risquez absolument rien à tout casser. D'ailleurs, nous allons beaucoup casser.
:::

### Importer le laboratoire

Le laboratoire du Refuge est livré sous la forme d'un fichier : `refuge.json`. Vous le trouverez dans le dossier `labs` de ce cours, à côté du PDF que vous êtes en train de lire. Ce fichier décrit tout le laboratoire : les machines, leurs câbles, leur configuration, et la base de données du Refuge avec toutes ses données.

Pour le charger :

1. ouvrez Ubuntu Sandbox dans votre navigateur ;
2. dans la barre d'outils, cliquez sur le bouton **Importer** ;
3. choisissez le fichier `refuge.json`.

Et voilà ! Cinq équipements apparaissent sur le canevas, reliés entre eux par des câbles.

### Le tour du propriétaire

Voici ce que contient notre laboratoire :

| Équipement | Adresse IP | Rôle |
|------------|------------|------|
| `SRV-ORA` | 192.168.50.10 | le serveur de base de données : c'est là que vit la base Oracle du Refuge |
| `SRV-SAUV` | 192.168.50.20 | le serveur de sauvegarde, qui recevra une copie de nos sauvegardes |
| `SRV-SECOURS` | 192.168.50.30 | un serveur de secours, encore vide, qui nous servira dans la partie 4 |
| `PC-ADMIN` | 192.168.50.100 | le poste de travail de l'administrateur, c'est-à-dire le vôtre |
| `SW-REFUGE` | | le commutateur (*switch*) qui relie tout ce petit monde |

Toutes les machines sont sur le même réseau, `192.168.50.0/24`, et peuvent donc se parler directement. Chacune connaît le nom des autres : vous pourrez écrire `srv-sauv` plutôt que `192.168.50.20`.

::: question
Pourquoi trois serveurs ? On ne pourrait pas tout mettre sur le même ?
:::

On pourrait, mais souvenez-vous de la règle du 3-2-1 du chapitre précédent : une sauvegarde rangée sur le même serveur que la base disparaît avec lui. C'est pourquoi le Refuge dispose d'un serveur dédié aux sauvegardes. Quant au serveur de secours, il nous servira le jour où `srv-ora` aura (volontairement) brûlé.

### Premier pas sur srv-ora

Double-cliquez sur `SRV-ORA` : son terminal s'ouvre. Vous êtes connecté en tant que `root`, l'administrateur de la machine, ce que confirme le `#` à la fin de l'invite. Faisons connaissance :

```console
[root@srv-ora ~]# whoami
root
[root@srv-ora ~]# hostname
srv-ora
```

La commande `whoami` (« qui suis-je ? ») affiche le nom de l'utilisateur connecté, et `hostname` le nom de la machine. Jusqu'ici, tout va bien.

#### Root, oracle, et les autres

Sur un serveur Oracle, on ne travaille presque jamais en `root`. Le logiciel Oracle et tous les fichiers de la base appartiennent à un utilisateur dédié, qui s'appelle traditionnellement `oracle`. Il y a deux bonnes raisons à cela :

- **la sécurité** : `root` a tous les droits sur la machine. Si un programme lancé par `root` fait une bêtise, il peut tout détruire. Un programme lancé par `oracle` ne peut toucher qu'aux fichiers d'Oracle ;
- **la cohérence** : si vous créez un fichier de la base en étant `root`, il appartiendra à `root`, et Oracle ne pourra plus le lire. Croyez-moi, c'est une erreur classique, et elle se paie cher.

Pour devenir `oracle`, tapez :

```console
su - oracle
```

L'invite change : elle se termine maintenant par un `$`, signe que vous n'êtes plus `root`. Vérifions :

```console
[oracle@srv-ora ~]$ hostname
srv-ora
[oracle@srv-ora ~]$ id
uid=54321(oracle) gid=54321(oinstall) groups=54321(oinstall),54322(dba)
```

La commande `id` nous en dit plus que `whoami`. L'utilisateur `oracle` porte le numéro 54321 (son `uid`), et il appartient à deux groupes :

- `oinstall`, le groupe propriétaire du logiciel Oracle ;
- `dba`, le groupe des administrateurs de bases de données.

Retenez bien ce groupe `dba`, il va jouer un rôle essentiel dans quelques minutes.

::: warning
N'oubliez pas le tiret dans `su - oracle` ! Sans lui, vous devenez bien `oracle`, mais sans charger son environnement : les variables que nous allons voir tout de suite ne seraient pas définies, et ni SQL*Plus ni RMAN ne sauraient à quelle base parler.
:::

#### Les variables d'environnement d'Oracle

Justement, parlons de cet environnement. Quand `oracle` se connecte, le fichier `/etc/profile.d/oracle.sh` est lu et définit quelques **variables d'environnement**. Affichons les deux plus importantes :

```console
[oracle@srv-ora ~]$ echo $ORACLE_SID
ORCL
[oracle@srv-ora ~]$ echo $ORACLE_HOME
/u01/app/oracle/product/19c/dbhome_1
[oracle@srv-ora ~]$ which sqlplus rman
/u01/app/oracle/product/19c/dbhome_1/bin/sqlplus
/u01/app/oracle/product/19c/dbhome_1/bin/rman
```

- `ORACLE_HOME` est le dossier où le logiciel Oracle est installé. On l'appelle simplement « l'Oracle Home ». C'est là que se trouvent les programmes, dans le sous-dossier `bin` : `sqlplus`, `rman`, et bien d'autres.
- `ORACLE_SID` est le nom de l'**instance** à laquelle les outils vont se connecter. Ici, `ORCL`. Nous verrons au prochain chapitre ce qu'est exactement une instance ; pour l'instant, retenez que c'est grâce à cette variable que SQL*Plus et RMAN savent à quelle base parler.

La commande `which` confirme que `sqlplus` et `rman` sont bien trouvés, dans le dossier `bin` de l'Oracle Home.

::: remember
Avant toute manipulation sur un serveur Oracle, vérifiez **où** vous êtes (`hostname`), **qui** vous êtes (`whoami`) et **à quelle base** vous allez parler (`echo $ORACLE_SID`). Trois secondes qui peuvent vous éviter de sauvegarder (ou pire, de restaurer !) la mauvaise base.
:::

#### Le réseau

Vérifions enfin que `srv-ora` voit bien le serveur de sauvegarde :

```console
[oracle@srv-ora ~]$ ping -c 2 srv-sauv
PING srv-sauv (192.168.50.20) 56(84) bytes of data.
64 bytes from srv-sauv (192.168.50.20): icmp_seq=1 ttl=64 time=0.006 ms
64 bytes from srv-sauv (192.168.50.20): icmp_seq=2 ttl=64 time=0.004 ms

--- srv-sauv ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.004/0.005/0.006/0.001 ms
```

La commande `ping` envoie de petits messages à `srv-sauv`, qui répond à chacun. Deux messages envoyés, deux réponses reçues : le réseau fonctionne.

### Dire bonjour à la base

Il est temps de rencontrer la base du Refuge ! Pour lui parler, nous allons utiliser **SQL*Plus**, l'outil en ligne de commande livré avec Oracle. Toujours en tant qu'`oracle`, tapez :

```console
sqlplus / as sysdba
```

Décortiquons cette commande, car vous allez la taper des centaines de fois :

- `sqlplus` lance SQL*Plus ;
- `/` signifie « pas de nom d'utilisateur ni de mot de passe : c'est le système d'exploitation qui se porte garant de moi ». C'est ce qu'on appelle l'**authentification par le système d'exploitation** ;
- `as sysdba` demande à se connecter avec le privilège **SYSDBA**, le privilège suprême d'une base Oracle : celui qui permet de la démarrer, de l'arrêter, de la sauvegarder et de la restaurer.

::: question
Attendez, on se connecte avec tous les pouvoirs, sans mot de passe ? Ce n'est pas dangereux ?
:::

Bonne remarque ! Oracle n'accepte cette connexion que parce que l'utilisateur `oracle` appartient au groupe `dba` du système. Vous vous souvenez ? Je vous avais dit que ce groupe allait jouer un rôle. Tout utilisateur Linux membre de `dba` peut se connecter `/ as sysdba` sans mot de passe ; les autres reçoivent un refus poli. La sécurité de la base repose donc sur celle du système : qui contrôle le groupe `dba` contrôle la base.

SQL*Plus affiche alors une bannière qui indique sa version et celle de la base, puis l'invite `SQL>` : la base vous écoute. Posons-lui une première question : comment s'appelle-t-elle, et est-elle ouverte ?

```sqlplus
SQL> SELECT name, open_mode FROM v$database;

NAME      OPEN_MODE
--------- --------------------
ORCL      READ WRITE
```

`V$DATABASE` est une **vue dynamique** : une sorte de table spéciale, tenue à jour par Oracle lui-même, qui décrit l'état de la base. Il en existe des centaines, et leur nom commence toujours par `V$`. Celle-ci nous apprend que la base s'appelle `ORCL` et qu'elle est ouverte en lecture et en écriture (`READ WRITE`).

Et maintenant, le moment que vous attendiez tous : les pensionnaires du Refuge !

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> SELECT a.nom, e.nom AS espece, a.statut FROM refuge.animaux a JOIN refuge.especes e ON e.espece_id = a.espece_id ORDER BY a.animal_id;

NOM             ESPECE          STATUT
--------------- --------------- ----------
Rex             Chien           ADOPTE
Minouche        Chat            ADOPTE
Caramel         Lapin           PRESENT
Filou           Furet           PRESENT
Coco            Perroquet       PRESENT
Pirate          Chat            ADOPTE
Bella           Chien           PRESENT
Gribouille      Chat            SOINS
Noisette        Lapin           PRESENT
Oscar           Chien           ADOPTE
Plume           Chat            PRESENT
Tornade         Chien           SOINS

12 rows selected.
```

Les voici, nos douze protégés, avec leur espèce et leur statut. Rex et Minouche ont déjà trouvé une famille, Gribouille et Tornade sont en soins, les autres attendent toujours qu'on les adopte. Ce sont ces données-là que nous allons apprendre à protéger.

::: info
La première ligne, `SET LINESIZE 100 PAGESIZE 50`, ne s'adresse pas à la base mais à SQL*Plus lui-même. Elle lui indique qu'une ligne d'écran fait 100 caractères de large et qu'une page en fait 50 de haut. Par défaut, SQL*Plus considère qu'une page ne fait que 14 lignes, et il répète les en-têtes de colonnes à chaque nouvelle page : ce n'est pas très lisible.
:::

Pour quitter SQL*Plus, tapez `EXIT` (ou `exit`, SQL*Plus ne fait pas de différence entre majuscules et minuscules). Vous revenez au terminal de `srv-ora`.

### Sauvegarder… le laboratoire

Avant d'aller plus loin, un petit mot sur le laboratoire lui-même.

Le bouton **Enregistrer** de la barre d'outils garde une copie de votre laboratoire dans votre navigateur, et le bouton **Ouvrir** permet de la retrouver plus tard. Vous pouvez donc faire une pause entre deux chapitres et reprendre exactement où vous en étiez : les machines, leurs fichiers et le contenu de la base sont conservés. Les terminaux ouverts, en revanche, se referment : il faudra refaire `su - oracle` en reprenant.

Et si vous avez tout cassé au point de ne plus vous en sortir ? Aucun problème : importez de nouveau `refuge.json`, et vous repartez d'un laboratoire tout neuf. Quand un chapitre a besoin que le laboratoire soit dans un état particulier (par exemple, une base déjà sauvegardée), il commence par un encadré qui vous indique comment y arriver.

::: summary
- Le laboratoire du Refuge se charge dans Ubuntu Sandbox avec le bouton **Importer**, à partir du fichier `refuge.json`.
- Il comprend quatre machines : `srv-ora` (la base), `srv-sauv` (les sauvegardes), `srv-secours` (le serveur de secours) et `pc-admin` (votre poste).
- Sur un serveur Oracle, on travaille en tant qu'utilisateur `oracle`, que l'on devient avec `su - oracle` (sans oublier le tiret).
- `ORACLE_HOME` indique où est installé le logiciel, et `ORACLE_SID` à quelle instance les outils se connectent.
- `sqlplus / as sysdba` ouvre une session avec le privilège SYSDBA, sans mot de passe, parce que l'utilisateur appartient au groupe `dba`.
- Les vues dont le nom commence par `V$` décrivent l'état de la base.
:::
