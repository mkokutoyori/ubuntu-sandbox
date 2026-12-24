# Partie 4 : Vers l'héroïsme {.part}

::: part-intro
Vous savez sauvegarder, et vous savez restaurer. Franchement, beaucoup de gens dont c'est le métier s'arrêtent là. Il reste pourtant une marche, celle qui sépare « je sais réparer » de « il n'y a presque rien à réparer ». Dans cette dernière partie, RMAN va se doter d'une mémoire à l'épreuve des catastrophes, la base va apprendre à remonter le temps sans restaurer quoi que ce soit, nous allons la cloner, et `srv-secours` va enfin quitter son coin de rack pour devenir la doublure de `srv-ora`.

Nous quittons aussi le confort d'une seule machine : à partir de maintenant, plusieurs bases se parlent à travers le réseau. Gardez toujours un œil sur le nom du serveur affiché dans l'invite.
:::

## Une mémoire de rechange : le catalogue

Au chapitre 20, nous avons perdu le fichier de contrôle, et RMAN avec lui a tout oublié : la liste des sauvegardes, les réglages, jusqu'au nom de la base. Nous nous en sommes sortis avec un DBID noté sur un post-it et un nom de fichier bien choisi. Avouez que pour un refuge entier, c'est un peu léger.

Et si RMAN tenait un **deuxième carnet**, rangé dans une autre maison ?

### Trois trous de mémoire

Le fichier de contrôle est un bon carnet, mais il a trois défauts. Le premier se lit ici :

{{step:ch23-tiroirs}}

280 emplacements pour les journaux archivés, pas un de plus. Quand le tiroir est plein, Oracle réutilise la fiche la plus ancienne dès qu'elle a dépassé 7 jours, ou il agrandit le tiroir si elles sont toutes plus jeunes. Une sauvegarde d'il y a un an ? Le fichier existe peut-être encore sur `/sauvegardes`, mais plus personne ne sait ce qu'il contient.

Le deuxième, nous l'avons payé : ce carnet est **dans la maison qui brûle**. Le troisième ne se voit pas encore au Refuge : il ne connaît **qu'une seule base**. L'administrateur qui en a quarante doit consulter quarante carnets.

Oracle a prévu une solution, le **catalogue de restauration** (*recovery catalog*). C'est un ensemble de tables, tout ce qu'il y a de plus ordinaire, rangées dans une **autre base Oracle**. RMAN y recopie ce que dit le fichier de contrôle. Rien ne s'y recycle, rien n'y brûle en même temps que la base, et on peut y inscrire autant de bases que l'on veut.

::: question
Alors le fichier de contrôle ne sert plus à rien ?
:::

Si ! C'est toujours lui l'original. RMAN continue d'y écrire, avec ou sans catalogue. Le catalogue n'en est qu'une **copie**, qui a une bien meilleure mémoire.

### Où le mettre ?

Réfléchissez une seconde à la seule règle qui compte ici, vous l'avez déjà appliquée aux sauvegardes au chapitre 6.

Tout juste : **pas sur `srv-ora`**. Un catalogue rangé dans la base qu'il protège disparaît avec elle. Nous allons l'installer sur `srv-sauv`, où une instance Oracle attend sans rien faire.

Une formalité d'abord. Au chapitre 12, nous avons avancé l'horloge de `srv-ora` de quinze jours, puis de huit. `srv-sauv`, lui, n'a pas suivi. Deux machines qui se racontent des histoires de dates doivent être d'accord sur la date, alors on le recale, en `root` **sur `srv-sauv`** :

{{step:ch23-horloge}}

::: info
Dans la vraie vie, on ne règle pas les horloges à la main : un service comme `chrony` les tient synchronisées. Une base et son catalogue qui vivent à des heures différentes donnent des `REPORT` et des `SET UNTIL TIME` incompréhensibles.
:::

Regardons l'instance de `srv-sauv` :

{{step:ch23-deuxieme-base}}

Attention au piège : elle s'appelle **`ORCL`, elle aussi**. Comment les distinguer ? Par le DBID, évidemment. Celui du Refuge est 1603570525, celui-ci n'a rien à voir. Vous comprenez maintenant pourquoi RMAN préfère ce numéro au nom.

### Le construire, en trois temps

#### Un propriétaire

Le catalogue appartient à un utilisateur. On lui donne un tablespace à lui, un quota, et un rôle fait exprès, `RECOVERY_CATALOG_OWNER`. Toujours sur `srv-sauv` :

{{step:ch23-proprietaire}}

::: warning
N'installez jamais le catalogue chez `SYS`, ni dans le tablespace `SYSTEM`. Il a besoin d'un propriétaire bien à lui, qu'on puisse sauvegarder, déplacer ou supprimer sans toucher au reste.
:::

#### Une adresse

Retour sur `srv-ora`. Pour joindre une base à travers le réseau, on lui donne un petit nom dans le fichier `tnsnames.ora`, et `tnsping` vérifie que quelqu'un répond à cette adresse :

{{step:ch23-tnsnames}}

`HOST` est la machine, `PORT` celui de l'écouteur (*listener*), `SERVICE_NAME` la base que l'on veut derrière cet écouteur. Dorénavant, `catalogue` désigne tout cela d'un seul mot.

#### Les tables

RMAN sait se connecter à deux bases en même temps : la **cible**, celle que l'on protège, et le **catalogue**. Essayons :

{{step:ch23-pas-installe}}

La connexion réussit, mais l'étagère est vide : `recovery catalog is not installed`. On la remplit d'un mot, `CREATE CATALOG` :

{{step:ch23-create}}

::: info
On peut aussi donner les deux connexions au lancement : `rman target / catalog rcat/…@catalogue`. C'est pratique dans un script, mais le mot de passe apparaît alors dans la liste des processus (`ps`), que tout le monde peut lire. Au clavier, préférez `CONNECT CATALOG`.
:::

### Présenter la base

Le catalogue existe. Que sait-il ?

{{step:ch23-inconnue}}

`target database not found in recovery catalog`. C'est poli, mais ferme : « nous n'avons pas été présentés ». Et tant que ce n'est pas fait, RMAN refuse de travailler. Même un `BACKUP` échouerait. Faisons les présentations :

{{step:ch23-register}}

`REGISTER DATABASE` ne se tape **qu'une fois** par base. La ligne importante est la suivante : `starting full resync`. RMAN vient de lire tout le fichier de contrôle et de le recopier. Est-ce qu'il a tout pris ? Allons vérifier de nos yeux, avec un simple SQL*Plus, directement dans le catalogue :

{{step:ch23-regarder}}

Et du côté de l'original :

{{step:ch23-comparer}}

Le compte est bon. Vous remarquez les noms ? `V$BACKUP_SET` d'un côté, `RC_BACKUP_SET` de l'autre. Presque toutes les vues que nous avons croisées depuis le chapitre 5 ont leur jumelle dans le catalogue, il suffit de changer le préfixe :

| Dans la cible | Dans le catalogue | On y trouve |
|---|---|---|
| `V$DATABASE` | `RC_DATABASE` | les bases inscrites |
| `V$DATABASE_INCARNATION` | `RC_DATABASE_INCARNATION` | leurs incarnations |
| `V$DATAFILE`, `V$TABLESPACE` | `RC_DATAFILE`, `RC_TABLESPACE` | leur carte, **avec son passé** |
| `V$BACKUP_SET`, `V$BACKUP_PIECE` | `RC_BACKUP_SET`, `RC_BACKUP_PIECE` | les jeux et les pièces |
| `V$BACKUP_DATAFILE` | `RC_BACKUP_DATAFILE` | quel fichier dans quel jeu |
| `V$DATAFILE_COPY` | `RC_DATAFILE_COPY` | les copies image |
| `V$ARCHIVED_LOG`, `V$BACKUP_REDOLOG` | `RC_ARCHIVED_LOG`, `RC_BACKUP_REDOLOG` | les journaux archivés et leurs sauvegardes |
| `V$RMAN_CONFIGURATION` | `RC_RMAN_CONFIGURATION` | les réglages de `CONFIGURE` |
| `V$RMAN_STATUS`, `V$RMAN_BACKUP_JOB_DETAILS` | `RC_RMAN_STATUS`, `RC_RMAN_BACKUP_JOB_DETAILS` | l'histoire des travaux |
| *(rien)* | `RC_RESYNC` | les recopies du fichier de contrôle |
| *(rien)* | `RC_STORED_SCRIPT`, `RC_STORED_SCRIPT_LINE` | les scripts, nous y arrivons |

::: remember
Une vue `V$` parle de **sa** base, et se tait quand la base n'est pas montée. Une vue `RC_` parle de **toutes** les bases inscrites, et répond même quand elles sont en cendres. Pensez à filtrer sur `DB_NAME` ou `DB_KEY` quand il y en a plusieurs.
:::

### Garder les deux carnets d'accord

Le Refuge manque de place pour ses fiches. Ajoutons un fichier à son tablespace, depuis RMAN, catalogue ouvert :

{{step:ch23-ajout}}

RMAN a remarqué que la **structure** de la base venait de changer, et il a recopié la nouvelle carte sans qu'on le lui demande. Et l'ancienne carte, est-elle perdue ? C'est là que le catalogue commence à épater :

{{step:ch23-schema-avant}}

Voilà la base **telle qu'elle était il y a une heure**, sans `refuge02.dbf`. Le fichier de contrôle ne connaît que le présent ; il serait bien incapable de répondre. Le jour où vous devrez restaurer la base d'avant une migration, cette commande vous dira quels fichiers elle avait.

Mais que se passe-t-il si on oublie de se connecter au catalogue ?

{{step:ch23-sans-temoin}}

Relisez la phrase que RMAN nous répète depuis le chapitre 5 : `using target database control file instead of recovery catalog`. Vous en comprenez enfin chaque mot. La sauvegarde est parfaitement valable, seulement le catalogue n'en a pas été témoin :

{{step:ch23-absent}}

Pas de panique : l'original, lui, a tout noté. On demande une recopie, une **resynchronisation** :

{{step:ch23-resync}}

{{step:ch23-present}}

::: remember
- `BACKUP`, `DELETE`, `CROSSCHECK`… **avec** le catalogue le mettent à jour tout seuls.
- Ce qui s'est fait **sans** lui le rejoint au prochain passage de RMAN avec catalogue, ou tout de suite avec `RESYNC CATALOG`.
- Il faut resynchroniser **avant** que le fichier de contrôle ne recycle ses fiches. Une fois par jour, c'est très bien.
:::

### Ce que l'on gagne

#### Des scripts rangés avec les sauvegardes

Au chapitre 14, nous avons écrit `nuit.rman`, un fichier sur le disque de `srv-ora`. Vous voyez venir le problème : si le serveur brûle, le script brûle aussi. Le catalogue peut le garder :

{{step:ch23-script}}

Et n'importe quelle session connectée au catalogue peut le lancer :

{{step:ch23-executer}}

`PRINT SCRIPT nuit` le relit, `REPLACE SCRIPT` le remplace, `DELETE SCRIPT` l'efface. Un script créé avec `CREATE GLOBAL SCRIPT` est commun à toutes les bases du catalogue.

#### Des sauvegardes éternelles

Au chapitre 12, RMAN avait refusé notre `KEEP FOREVER`. Le notaire du Refuge, lui, insiste : il veut la base telle qu'elle est le jour de la donation Lavande, **pour toujours**. Maintenant, c'est possible, puisqu'il existe un carnet dont les pages ne se recyclent jamais :

{{step:ch23-notaire}}

`backup will never be obsolete` : voilà une phrase qu'on n'avait pas encore lue. Et le catalogue les connaît toutes, avec leur date de fin quand il y en a une :

{{step:ch23-gardees}}

#### Perdre la mémoire, et s'en moquer

Rejouons la catastrophe du chapitre 20. Un don arrive :

{{step:ch23-don}}

Et Bernard, qui avait juré qu'on ne l'y reprendrait plus, fait un peu de place :

{{step:ch23-bernard}}

{{step:ch23-abort}}

Sans catalogue, c'est l'amnésie, exactement comme la dernière fois :

{{step:ch23-amnesie}}

Avec, tenez-vous bien :

{{step:ch23-memoire}}

Pas de `SET DBID`. Pas de `SET CONTROLFILE AUTOBACKUP FORMAT`. Pas même de `FROM AUTOBACKUP`. Comparez avec le chapitre 20 : RMAN n'a rien **deviné**, il n'a fabriqué aucun nom de fichier. Il a cherché dans son carnet la dernière sauvegarde du fichier de contrôle, et il est allé la prendre. La suite, vous pourriez l'écrire les yeux fermés :

{{step:ch23-rouvrir}}

{{step:ch23-compte}}

Le don des Tilleuls est là. Et relisez la fin de la sortie précédente : `new incarnation of database registered in recovery catalog`. Même le changement d'incarnation est noté. Comme après chaque `RESETLOGS`, on repart sur une sauvegarde fraîche :

{{step:ch23-apres}}

### Et quand c'est le catalogue qui tombe ?

Tout service supplémentaire peut tomber en panne à son tour. Arrêtons l'écouteur de `srv-sauv`, et lançons le script de la nuit comme le ferait `cron` :

{{step:ch23-eteindre}}

{{step:ch23-panne}}

Code de retour 1, et **aucune sauvegarde**. Relisez cette phrase, elle fait froid dans le dos : le carnet de rechange était indisponible, alors on n'a pas protégé la maison. L'outil qui devait nous rendre plus forts vient d'ajouter une façon d'échouer.

Rallumons avant d'aller plus loin :

{{step:ch23-rallumer}}

::: remember
La sauvegarde de nuit ne doit **pas** dépendre du catalogue. On sauvegarde sans lui, puis on resynchronise à part. Si le catalogue est absent ce soir-là, il rattrapera demain.
:::

::: question
Et si le catalogue est perdu pour de bon ?
:::

Rien de grave, tant que la base va bien : on recrée un catalogue vide et on refait `REGISTER DATABASE`. Il récupère tout ce que le fichier de contrôle sait encore. Ce qu'on perd, c'est la mémoire longue : les sauvegardes recyclées, les scripts, les cartes du passé. Raison de plus pour… mais je vous laisse finir la phrase dans l'exercice.

### Exercice

1. Le catalogue est une base comme les autres. Faites-en une **sauvegarde complète à chaud**, avec son fichier de contrôle.
2. Gardez la crontab de `srv-ora` telle qu'elle est, sans catalogue, et ajoutez-lui une resynchronisation quotidienne à 3 h 15. Si le catalogue ne répond pas, il faut une ligne dans le journal du système, comme au chapitre 14.
3. Le lendemain matin, prouvez **depuis le catalogue** que la sauvegarde de la nuit a réussi.

#### Correction

Sur `srv-sauv`, première tentative :

{{step:ch23-ex-noarchivelog}}

`NOARCHIVELOG`, comme le Refuge au début du chapitre 4. Même cause, même remède :

{{step:ch23-ex-archivelog}}

{{step:ch23-ex-sauver}}

Ces pièces sont dans la zone de récupération rapide de `srv-sauv`, à côté de la base qu'elles protègent. Vous connaissez la suite : il leur faudrait une copie ailleurs, et `srv-ora` ferait un bon voisin. Chacun garde les clés de l'autre.

Passons à la resynchronisation, sur `srv-ora` :

{{step:ch23-ex-synchro}}

`chmod 700`, parce que ce fichier contient un mot de passe : seul `oracle` doit pouvoir le lire. (Oracle propose mieux, un coffre appelé *wallet*, mais c'est une autre histoire.) La nuit passe. À huit heures, on interroge le catalogue, et lui seul :

{{step:ch23-ex-preuve}}

La sauvegarde de 2 h 30 s'est faite sans le catalogue, et la recopie de 3 h 15 le lui a raconté. Si `srv-ora` avait brûlé à 4 heures, nous saurions quand même, au réveil, exactement ce qu'il y a sur `/sauvegardes`.

::: summary
- Le **catalogue de restauration** est un schéma dans une **autre base**, sur une **autre machine**. RMAN y recopie le contenu du fichier de contrôle, qui reste l'original.
- Mise en place : un utilisateur avec le rôle `RECOVERY_CATALOG_OWNER`, puis `CREATE CATALOG`, puis `REGISTER DATABASE` (une seule fois par base).
- Les vues **`RC_…`** sont les jumelles des vues `V$…`, pour toutes les bases inscrites, même éteintes.
- `RESYNC CATALOG` rattrape ce qui s'est fait sans lui.
- On y gagne : une mémoire qui ne se recycle pas, `REPORT SCHEMA AT TIME`, les scripts stockés, `KEEP FOREVER`, et un `RESTORE CONTROLFILE` sans DBID ni devinettes.
- La sauvegarde de nuit ne doit **jamais dépendre** du catalogue. Et le catalogue se sauvegarde, lui aussi.
:::
