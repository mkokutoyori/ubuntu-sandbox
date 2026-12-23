## Oracle sous le capot

Vous savez maintenant vous connecter à la base du Refuge et l'interroger. Mais pour la sauvegarder correctement, il faut savoir *ce que* l'on sauvegarde. Et pour la restaurer, il faut savoir comment elle redémarre. Bref, il est temps d'ouvrir le capot.

Pas de panique : nous n'allons pas démonter le moteur pièce par pièce. Nous allons juste repérer les organes vitaux, ceux que RMAN manipule et que vous retrouverez dans tous les messages d'erreur de la partie 3.

### Une base, une instance : deux choses différentes

Quand on parle d'« une base Oracle », on mélange en réalité deux choses bien distinctes :

- la **base de données** (*database*) : ce sont des **fichiers** posés sur le disque. Ils contiennent les données, mais ils ne font rien tout seuls ;
- l'**instance** : c'est la partie **vivante**, une zone de **mémoire** et une poignée de **processus** qui tournent sur le serveur. C'est elle qui lit et écrit les fichiers pour le compte des utilisateurs.

Prenons une image. La base de données, c'est une bibliothèque : des rayonnages remplis de livres. L'instance, ce sont les bibliothécaires et la salle de lecture. Le soir, la bibliothèque ferme : les bibliothécaires rentrent chez eux, la salle de lecture est vide… mais les livres sont toujours là, sur leurs étagères. Le lendemain matin, les bibliothécaires reviennent, ouvrent les portes, et les lecteurs peuvent de nouveau consulter les livres.

C'est exactement ce qui se passe avec Oracle : quand on **arrête** la base, l'instance disparaît (la mémoire est libérée, les processus s'arrêtent), mais les fichiers restent sur le disque. Quand on la **démarre**, l'instance est recréée et rouvre les fichiers.

::: remember
**Instance** = mémoire + processus (ce qui tourne). **Base de données** = fichiers (ce qui reste). RMAN sauvegarde les fichiers de la base ; l'instance, elle, n'a pas besoin d'être sauvegardée : elle se recrée à chaque démarrage.
:::

#### Les processus de l'instance

Les processus de l'instance sont visibles comme n'importe quel programme Linux. Demandons à `ps` de nous montrer les plus importants :

```console
oracle@srv-ora:~$ ps -ef | grep -E "ora_(pmon|smon|dbw0|lgwr|ckpt)" | grep -v grep
oracle        58       1  0 17:08 ?        00:00:00 ora_pmon_ORCL
oracle        59       1  0 17:08 ?        00:00:00 ora_smon_ORCL
oracle        60       1  0 17:08 ?        00:00:00 ora_dbw0_ORCL
oracle        61       1  0 17:08 ?        00:00:00 ora_lgwr_ORCL
oracle        62       1  0 17:08 ?        00:00:00 ora_ckpt_ORCL
```

Leur nom suit toujours la même règle : `ora_`, puis le nom du processus, puis le nom de l'instance (`ORCL`, notre fameux `ORACLE_SID`). Voici le rôle de chacun :

| Processus | Nom complet | Son rôle |
|-----------|-------------|----------|
| PMON | *Process Monitor* | surveille les autres processus et fait le ménage quand une session se termine mal |
| SMON | *System Monitor* | répare l'instance au démarrage si elle s'était arrêtée brutalement |
| DBW0 | *Database Writer* | écrit sur le disque les blocs de données modifiés en mémoire |
| LGWR | *Log Writer* | écrit le journal des modifications (nous en reparlons au prochain chapitre) |
| CKPT | *Checkpoint* | note régulièrement dans les fichiers jusqu'où les écritures sont à jour |

Une vraie instance en compte bien d'autres (plusieurs dizaines sur un serveur en production), mais ces cinq-là sont indispensables : si l'un d'eux meurt, l'instance s'arrête.

#### La mémoire de l'instance : la SGA

La zone de mémoire partagée de l'instance s'appelle la **SGA** (*System Global Area*). C'est là qu'Oracle garde en cache les blocs de données qu'il vient de lire, les requêtes déjà analysées, et le journal des modifications en attente d'écriture. Demandons à l'instance qui elle est, puis combien de mémoire elle occupe :

```sqlplus
SQL> COLUMN host_name FORMAT a20
SQL> SELECT instance_name, status, host_name FROM v$instance;

INSTANCE_NAME    STATUS       HOST_NAME
---------------- ------------ --------------------
ORCL             OPEN         srv-ora

SQL> SHOW SGA

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
```

La vue `V$INSTANCE` nous confirme que l'instance `ORCL` tourne sur `srv-ora` et qu'elle est ouverte (`OPEN`). La commande `SHOW SGA` détaille la mémoire : un peu moins de 512 Mo, la taille que lui fixe le paramètre `sga_target`, dont plus de la moitié sert de cache pour les blocs de données (*Database Buffers*).

::: info
La ligne `COLUMN host_name FORMAT a20` demande à SQL*Plus d'afficher la colonne `HOST_NAME` sur 20 caractères seulement. Sans elle, SQL*Plus réserverait 64 caractères à cette colonne (sa taille maximale), et le résultat déborderait de l'écran. Nous utiliserons souvent cette astuce.
:::

### Les fichiers de la base

Passons maintenant à ce qui nous intéresse vraiment : les fichiers, puisque ce sont eux que RMAN va sauvegarder. Une base Oracle repose sur trois sortes de fichiers indispensables, plus quelques fichiers annexes.

#### Les fichiers de données

Les **fichiers de données** (*datafiles*) contiennent… les données. Les tables du Refuge, mais aussi le dictionnaire de données d'Oracle (la liste des tables, des utilisateurs, des droits, etc.).

Oracle ne range pas directement une table dans un fichier : il passe par un intermédiaire, le **tablespace**. Un tablespace est une sorte de grand tiroir logique, qui s'appuie sur un ou plusieurs fichiers de données. Quand on crée une table, on la range dans un tablespace, et Oracle se débrouille pour la stocker dans les fichiers de ce tablespace.

La vue `DBA_DATA_FILES` fait le lien entre les deux :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN tablespace_name FORMAT a15
SQL> COLUMN file_name FORMAT a45
SQL> SELECT file_id, tablespace_name, file_name, bytes/1024/1024 AS mo FROM dba_data_files ORDER BY file_id;

   FILE_ID TABLESPACE_NAME FILE_NAME                                             MO
---------- --------------- --------------------------------------------- ----------
         1 SYSTEM          /u01/app/oracle/oradata/ORCL/system01.dbf            800
         2 SYSAUX          /u01/app/oracle/oradata/ORCL/sysaux01.dbf            550
         3 UNDOTBS1        /u01/app/oracle/oradata/ORCL/undotbs01.dbf           200
         4 USERS           /u01/app/oracle/oradata/ORCL/users01.dbf             100
         5 REFUGE_DATA     /u01/app/oracle/oradata/ORCL/refuge01.dbf             50
```

Notre base compte cinq fichiers de données, numérotés de 1 à 5. Retenez bien ces numéros : RMAN les utilise partout, et vous écrirez souvent « restaure le fichier 5 » plutôt que de taper son chemin complet. Chaque fichier appartient à un tablespace :

- `SYSTEM` contient le dictionnaire de données. C'est le cœur de la base : sans lui, impossible de l'ouvrir ;
- `SYSAUX` contient des données techniques annexes, utilisées par les outils d'Oracle ;
- `UNDOTBS1` est le tablespace d'**annulation** (*undo*). Il garde l'ancienne version des données modifiées, ce qui permet d'annuler une transaction avec `ROLLBACK` ;
- `USERS` est le tablespace par défaut des utilisateurs ;
- `REFUGE_DATA` est celui du Refuge : c'est là que vivent nos animaux.

Et un sixième tablespace se cache dans la liste complète :

```sqlplus
SQL> SELECT tablespace_name, contents FROM dba_tablespaces;

TABLESPACE_NAME                CONTENTS
------------------------------ ---------------------
SYSTEM                         PERMANENT
SYSAUX                         PERMANENT
UNDOTBS1                       UNDO
TEMP                           TEMPORARY
USERS                          PERMANENT
REFUGE_DATA                    PERMANENT

6 rows selected.

SQL> COLUMN name FORMAT a45
SQL> SELECT name FROM v$tempfile;

NAME
---------------------------------------------
/u01/app/oracle/oradata/ORCL/temp01.dbf
```

`TEMP` est un tablespace **temporaire** : Oracle s'en sert comme brouillon, par exemple pour trier de gros volumes de données. Son fichier, `temp01.dbf`, n'est pas un fichier de données ordinaire mais un **fichier temporaire** (*tempfile*). Il ne contient rien qui mérite d'être conservé, et RMAN ne le sauvegarde pas : il est recréé automatiquement quand on en a besoin.

#### Les fichiers de contrôle

Le **fichier de contrôle** (*control file*) est le carnet de bord de la base. C'est un petit fichier, mais il est absolument vital. Il contient :

- le nom de la base et sa date de création ;
- la liste et l'emplacement de tous les fichiers de données et de journalisation ;
- l'état de chaque fichier : jusqu'où il est à jour ;
- et, ce qui nous intéresse au plus haut point, **l'historique des sauvegardes RMAN** : quelles sauvegardes ont été faites, quand, et où elles sont rangées.

Sans fichier de contrôle, Oracle ne sait même plus quels fichiers composent la base. C'est pourquoi on en garde toujours plusieurs copies identiques, qu'Oracle met à jour en même temps. On dit que le fichier de contrôle est **multiplexé** :

```sqlplus
SQL> COLUMN name FORMAT a45
SQL> SELECT name FROM v$controlfile;

NAME
---------------------------------------------
/u01/app/oracle/oradata/ORCL/control01.ctl
/u01/app/oracle/oradata/ORCL/control02.ctl
```

Deux copies, donc. Si l'une est perdue, l'autre permet de redémarrer. Et si les deux sont perdues ? Nous verrons au chapitre 19 comment RMAN nous sort de ce mauvais pas.

#### Les fichiers de journalisation

Les **fichiers de journalisation** (*redo log files*) gardent la trace de toutes les modifications faites dans la base. Ils sont organisés en **groupes** :

```sqlplus
SQL> COLUMN member FORMAT a45
SQL> SELECT group#, member FROM v$logfile ORDER BY group#;

    GROUP# MEMBER
---------- ---------------------------------------------
         1 /u01/app/oracle/oradata/ORCL/redo01.log
         2 /u01/app/oracle/oradata/ORCL/redo02.log
         3 /u01/app/oracle/oradata/ORCL/redo03.log
```

Ces fichiers sont si importants pour la sauvegarde que je leur consacre tout le chapitre suivant. Pour l'instant, retenez simplement qu'ils existent et qu'ils sont trois.

#### Le fichier de paramètres et le fichier de mots de passe

Il reste deux fichiers annexes, que l'on trouve dans le dossier `dbs` de l'Oracle Home :

```console
oracle@srv-ora:~$ ls $ORACLE_HOME/dbs
orapwORCL  spfileORCL.ora
```

- `spfileORCL.ora` est le **fichier de paramètres serveur** (*server parameter file*, ou *spfile*). C'est le tout premier fichier qu'Oracle lit au démarrage : il contient la taille de la mémoire, l'emplacement des fichiers de contrôle, le nom de la base… L'instance peut vous dire lequel elle a utilisé :

```sqlplus
SQL> SHOW PARAMETER spfile

NAME                                 TYPE        VALUE
------------------------------------ ----------- ------------------------------
spfile                               string      /u01/app/oracle/product/19c/db
                                                 home_1/dbs/spfileORCL.ora
```

  (La valeur est trop longue pour la colonne `VALUE`, qui ne fait que 30 caractères : SQL*Plus la coupe et continue sur la ligne suivante.)

  Le spfile a un ancêtre, le **pfile** (`initORCL.ora`) : un fichier de paramètres au format texte, que l'on peut lire et modifier avec n'importe quel éditeur. Oracle ne s'en sert que s'il ne trouve pas de spfile, et l'installation n'en laisse pas dans ce dossier : voilà pourquoi vous ne le voyez pas ;

- `orapwORCL` est le **fichier de mots de passe**. Il permet aux administrateurs de se connecter avec le privilège SYSDBA *à distance*, à travers le réseau, là où l'authentification par le système d'exploitation ne fonctionne plus.

#### Ce que RMAN sauvegarde

Faisons le bilan. Voici, pour chaque sorte de fichier, ce qu'en fait RMAN :

| Fichier | Sauvegardé par RMAN ? | Pourquoi |
|---------|----------------------|----------|
| fichiers de données | oui | ce sont les données ! |
| fichier de contrôle | oui | il décrit la base et contient l'historique des sauvegardes |
| spfile | oui | sans lui, l'instance ne sait pas démarrer |
| journaux archivés | oui | nous verrons au prochain chapitre de quoi il s'agit |
| fichiers de journalisation en ligne | **non** | on ne les sauvegarde jamais, on les protège en les multiplexant |
| fichiers temporaires | **non** | ils ne contiennent rien d'utile et se recréent tout seuls |
| fichier de mots de passe | **non** | il se recrée avec la commande `orapwd` |

::: warning
Ne copiez **jamais** les fichiers de journalisation en ligne pour les « sauvegarder », et surtout ne les restaurez jamais par-dessus ceux d'une base en service : c'est l'un des moyens les plus sûrs de perdre des données. RMAN refuse d'ailleurs de les sauvegarder.
:::

### Démarrer une base, en trois temps

Maintenant que nous connaissons les fichiers, regardons comment l'instance s'en sert au démarrage. C'est un point essentiel pour la suite : selon ce que vous aurez perdu, il faudra parfois démarrer la base *à moitié* pour pouvoir la réparer.

Une base Oracle démarre en trois étapes, et l'on peut s'arrêter à chacune d'elles :

1. **NOMOUNT** : Oracle lit le spfile, réserve la mémoire (la SGA) et lance les processus. L'instance existe, mais elle n'a encore ouvert aucun fichier de la base ;
2. **MOUNT** : l'instance lit le fichier de contrôle. Elle sait maintenant quels fichiers composent la base et où ils se trouvent, mais elle ne les a pas encore ouverts ;
3. **OPEN** : l'instance ouvre les fichiers de données et de journalisation. Les utilisateurs peuvent se connecter et travailler.

Reprenons notre bibliothèque : en NOMOUNT, les bibliothécaires sont arrivés et ont allumé la lumière ; en MOUNT, ils ont sorti le registre qui indique où se trouve chaque livre ; en OPEN, ils ouvrent les portes au public.

Essayons ! Nous allons arrêter la base, puis la redémarrer étape par étape en vérifiant à chaque fois l'état de l'instance :

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP NOMOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
SQL> SELECT status FROM v$instance;

STATUS
------------
STARTED

SQL> ALTER DATABASE MOUNT;

Database altered.

SQL> SELECT status FROM v$instance;

STATUS
------------
MOUNTED

SQL> ALTER DATABASE OPEN;

Database altered.

SQL> SELECT status FROM v$instance;

STATUS
------------
OPEN
```

Regardez bien les messages :

- `SHUTDOWN IMMEDIATE` ferme la base (*Database closed*), la démonte (*Database dismounted*), puis arrête l'instance (*ORACLE instance shut down*) : les trois étapes du démarrage, dans l'ordre inverse ;
- `STARTUP NOMOUNT` démarre l'instance et affiche la taille de la SGA. L'instance est dans l'état `STARTED` ;
- `ALTER DATABASE MOUNT` lit le fichier de contrôle : l'état passe à `MOUNTED` ;
- `ALTER DATABASE OPEN` ouvre les fichiers : la base est `OPEN`, prête à servir.

::: info
Au quotidien, on tape simplement `STARTUP`, qui enchaîne les trois étapes d'un coup. Mais retenez bien qu'elles existent : RMAN vous demandera souvent de démarrer la base en NOMOUNT ou en MOUNT avant de restaurer quelque chose. Pour restaurer un fichier de contrôle, par exemple, l'instance ne peut pas être montée, puisque monter consiste justement à lire le fichier de contrôle !
:::

#### Les quatre façons d'arrêter une base

Il existe quatre manières d'arrêter une base Oracle, de la plus polie à la plus brutale :

| Commande | Ce qu'elle fait |
|----------|-----------------|
| `SHUTDOWN NORMAL` | attend que tous les utilisateurs se soient déconnectés d'eux-mêmes (ce qui peut prendre… très longtemps) |
| `SHUTDOWN TRANSACTIONAL` | attend que les transactions en cours se terminent, puis déconnecte tout le monde |
| `SHUTDOWN IMMEDIATE` | annule les transactions en cours, déconnecte tout le monde et ferme proprement la base |
| `SHUTDOWN ABORT` | arrête l'instance sur-le-champ, sans rien fermer, comme si on débranchait le serveur |

Les trois premières laissent la base dans un état **cohérent** : tous les fichiers sont à jour et parfaitement synchronisés. `SHUTDOWN ABORT`, lui, laisse les fichiers dans l'état où ils étaient à l'instant de l'arrêt, avec des modifications à moitié écrites. Ce n'est pas grave : au démarrage suivant, le processus SMON s'aperçoit que la base n'a pas été fermée proprement et la remet d'aplomb tout seul, grâce aux fichiers de journalisation. On appelle cela la **récupération d'instance** (*instance recovery*).

::: question
Si SMON répare tout seul, pourquoi ne pas toujours utiliser SHUTDOWN ABORT ? C'est plus rapide !
:::

Parce que « réparer tout seul » suppose que les fichiers de journalisation soient intacts. En temps normal, c'est le cas, et `SHUTDOWN ABORT` est sans danger. Mais une base arrêtée par `ABORT` n'est pas cohérente : si vous comptiez en profiter pour copier ses fichiers, cette copie serait inutilisable seule. Prenez l'habitude d'utiliser `SHUTDOWN IMMEDIATE`, et gardez `ABORT` pour les cas où la base ne veut plus s'arrêter autrement.

::: summary
- Une **instance** (mémoire + processus) ouvre une **base de données** (fichiers). L'instance disparaît à l'arrêt ; les fichiers restent.
- Les processus PMON, SMON, DBW0, LGWR et CKPT sont indispensables. Leur nom est de la forme `ora_<processus>_<SID>`.
- Les **fichiers de données** appartiennent à des **tablespaces** et portent un numéro que RMAN utilise partout.
- Le **fichier de contrôle** décrit la structure de la base et garde l'historique des sauvegardes RMAN. Il est multiplexé.
- Le **spfile** est le premier fichier lu au démarrage.
- RMAN sauvegarde les fichiers de données, le fichier de contrôle, le spfile et les journaux archivés, jamais les fichiers de journalisation en ligne ni les fichiers temporaires.
- Une base démarre en trois temps : **NOMOUNT** (spfile), **MOUNT** (fichier de contrôle), **OPEN** (fichiers de données et de journalisation).
- `SHUTDOWN IMMEDIATE` est la façon normale d'arrêter une base ; `SHUTDOWN ABORT` est un arrêt brutal, suivi d'une récupération d'instance au démarrage.
:::
