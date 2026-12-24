## Perdre la mémoire : le fichier de contrôle et le SPFILE

Depuis le début de cette partie, nous cassons des fichiers de données. Et chaque fois, RMAN les répare sans hésiter, parce qu'il sait où sont les sauvegardes. D'où le sait-il ? Du fichier de contrôle. Aujourd'hui, c'est lui que nous allons perdre.

C'est un peu comme perdre ses clés alors que le double est dans la maison. Rassurez-vous : nous avons laissé une fenêtre ouverte, au chapitre 7. Elle s'appelle `CONTROLFILE AUTOBACKUP`.

### Le fichier qui sait tout

Commençons par regarder ce que nous avons à perdre. Où est-il, ce fichier de contrôle ?

{{step:ch20-ou}}

Il y en a deux, et ce sont des **jumeaux** : Oracle écrit la même chose dans les deux, au même moment. Et que contiennent-ils ? Une vue en donne la table des matières :

{{step:ch20-sections}}

Chaque ligne est un tiroir du fichier de contrôle. `RECORDS_TOTAL` est le nombre de fiches que le tiroir peut contenir, `RECORDS_USED` le nombre de fiches remplies. Vous reconnaissez tout le monde :

- les huit fichiers de données et les trois groupes de journaux : c'est la **carte** de la base ;
- les journaux archivés, les jeux et les pièces de sauvegarde : c'est la **mémoire** de RMAN, celle que lisent `LIST` et toutes les vues `V$BACKUP_…` ;
- les six réglages que nous avons faits avec `CONFIGURE`.

::: info
Les tiroirs de RMAN finissent par se remplir. Oracle y recycle alors les fiches les plus anciennes, à condition qu'elles aient plus de `CONTROL_FILE_RECORD_KEEP_TIME` jours (7 par défaut). Si vos sauvegardes doivent rester connues plus longtemps que cela, augmentez ce paramètre.
:::

### Perdre un jumeau

Bernard cherche de la place sur le disque. Il tombe sur deux fichiers de même taille, dont les noms se ressemblent beaucoup. Un doublon, pense-t-il :

{{step:ch20-menage}}

Et la base ?

{{step:ch20-rien}}

Rien. Pas la moindre plainte. Souvenez-vous du chapitre 17 : sous Linux, un programme qui tient déjà un fichier ouvert continue de s'en servir, même après un `rm`. Oracle ne découvre l'absence qu'au moment où il doit **rouvrir** le fichier. Par exemple en s'arrêtant :

{{step:ch20-arret-refuse}}

Lisez cette pile de haut en bas : je n'arrive pas à ouvrir un fichier de contrôle (`ORA-00210`), c'est celui-ci (`ORA-00202`), et voici pourquoi, d'après Linux (`No such file or directory`). La base a refusé de s'arrêter proprement. Il ne reste que la manière forte :

{{step:ch20-abort}}

Et maintenant, que restaurer, et depuis quelle sauvegarde ?

::: question
Aucune ! Il nous reste l'autre jumeau, non ?
:::

Exactement. Les deux copies étaient identiques à l'octet près, et celle qui a survécu est parfaitement à jour, bien plus que n'importe quelle sauvegarde. Un simple `cp`, base arrêtée, suffit :

{{step:ch20-copie}}

{{step:ch20-reparti}}

::: remember
Il reste **un** fichier de contrôle ? On ne restaure rien. On arrête la base, on copie le survivant à la place du disparu, on redémarre. Aucune perte, aucun `RESETLOGS`.
:::

### Le mauvais jumeau

Bernard veut se faire pardonner. « La prochaine fois, je serai prêt ! » Et il met une copie du jumeau de côté, dans un coin, au cas où :

{{step:ch20-vieux-jumeau}}

L'intention est bonne. Mais la base, elle, continue de vivre. Un changement de journal, puis un arrêt :

{{step:ch20-arret-propre}}

Bernard profite de l'arrêt pour « réparer » `control02.ctl` avec sa copie toute neuve. Enfin, toute neuve… elle a déjà un peu vieilli.

{{step:ch20-mauvais-jumeau}}

{{step:ch20-00214}}

Les deux fichiers sont là, lisibles, et pourtant la base refuse de se monter. Chaque fichier de contrôle porte un **numéro de version**, qui augmente à chaque écriture. Oracle les compare au montage : s'ils diffèrent, les jumeaux n'en sont plus, et il ne sait pas à qui faire confiance. Regardez la phrase : le fichier nommé **en premier** est toujours le plus récent.

::: question
Donc c'est lui qu'il faut garder ?
:::

Oui. On copie le plus récent par-dessus le plus vieux, jamais l'inverse :

{{step:ch20-bon-jumeau}}

L'instance était restée démarrée. Il suffit de reprendre l'escalier là où elle s'était arrêtée :

{{step:ch20-remontee}}

La colonne `CONTROLFILE_SEQUENCE#` de `V$DATABASE` donne ce fameux numéro de version.

::: warning
La copie d'un fichier de contrôle faite avec `cp` se périme en quelques minutes. Pour en garder une, on passe par RMAN, dont c'est le métier.
:::

### Séparer les jumeaux

Nous avons eu de la chance. Deux copies dans le **même répertoire**, cela protège de Bernard, pas d'un disque mort. Profitons-en pour installer la seconde sur l'autre disque.

L'adresse des fichiers de contrôle est notée dans un paramètre, `control_files`. On le change dans le SPFILE, puis on arrête la base :

{{step:ch20-control-files}}

On déplace le fichier, à l'arrêt, pour que la réalité corresponde à la nouvelle adresse :

{{step:ch20-deplacer}}

Et on redémarre :

{{step:ch20-deux-disques}}

Un sur `/u01`, un sur `/u02`. Il faudrait maintenant un sacré manque de chance pour perdre les deux.

### Perdre les deux

Le sacré manque de chance arrive le jour même, juste après un nouveau don :

{{step:ch20-don}}

{{step:ch20-tout}}

Notez bien ce don de 75 euros : il n'est dans aucune sauvegarde. Nous lui demanderons des nouvelles à la fin.

{{step:ch20-00205}}

L'instance démarre, puis se cogne à la deuxième marche. Rappelez-vous l'escalier du chapitre 3 : `NOMOUNT` lit le SPFILE, `MOUNT` lit le fichier de contrôle, `OPEN` ouvre les fichiers de données. Nous sommes bloqués entre la première et la deuxième :

{{step:ch20-nomount}}

`V$INSTANCE` répond, parce qu'elle parle de la mémoire. `V$DATABASE` ne peut pas : ce qu'elle raconte est écrit dans le fichier qui manque. Et RMAN est dans la même situation. `LIST BACKUP` ? Impossible, la liste a disparu avec le reste. Allons-y quand même :

{{step:ch20-sans-dbid}}

RMAN a cherché, honnêtement. D'abord dans la zone de récupération rapide : rien, puisque nous envoyons nos sauvegardes automatiques ailleurs. Puis il s'est arrêté sur une phrase capitale : `not attempted because DBID was not set`.

#### Ce que RMAN ne sait plus

Il lui manque deux informations, toutes les deux perdues avec le fichier de contrôle :

1. le **DBID**, le numéro d'identité de la base ;
2. le **format** des sauvegardes automatiques, que nous avions réglé avec `CONFIGURE`. RMAN est revenu au réglage d'usine, `%F` tout court.

Le DBID, vous l'aviez noté au chapitre 5, en dehors du serveur, n'est-ce pas ? Si le post-it s'est décollé, il reste une ruse : nos sauvegardes automatiques portent le DBID **dans leur nom**.

{{step:ch20-dbid}}

`c-`, puis le DBID, puis la date, puis un numéro qui augmente à chaque sauvegarde automatique du jour. C'était tout l'intérêt de `%F`. On donne les deux informations à RMAN (chez vous, tapez le DBID que **vous** lisez), et cette fois :

{{step:ch20-restore}}

Lisez-le calmement, c'est un beau moment. RMAN ne connaît aucune sauvegarde. Il a pris la date du jour, **fabriqué** le nom que devrait porter une sauvegarde automatique, et regardé si un tel fichier existait. S'il n'avait rien trouvé, il aurait essayé la veille, puis l'avant-veille, jusqu'à sept jours en arrière. Puis il a extrait le fichier de contrôle et l'a écrit aux **deux** endroits indiqués par `control_files`.

::: warning
`SET DBID` se tape **avant** le bloc `RUN`, `SET CONTROLFILE AUTOBACKUP FORMAT` **dedans**. Et un `SET` ne vaut que pour la session en cours : si vous quittez RMAN, il faudra le refaire.
:::

#### Un souvenir n'est pas le présent

On monte la base :

{{step:ch20-monter}}

`BACKUP` : Oracle sait que ce fichier de contrôle est un **souvenir**. Il date de la dernière sauvegarde, et depuis, la vie a continué. D'où ce refus :

{{step:ch20-ouvrir}}

Il faut d'abord le remettre à l'heure, avec la commande que vous connaissez :

{{step:ch20-recover}}

La sortie est plus bavarde que d'habitude, et chaque ligne a sa raison :

- **`implicit crosscheck`** : RMAN vient de recevoir une vieille liste de sauvegardes. Avant de lui faire confiance, il va vérifier lui-même que les fichiers existent. C'est le `CROSSCHECK` du chapitre 13, sans qu'on le demande ;
- **`searching for all files in the recovery area`** : il regarde s'il n'y aurait pas, dans la zone de récupération rapide, des sauvegardes faites **depuis** et que son souvenir ignore ;
- **`already on disk as file …/redo…log`** : voilà la plus importante. RMAN lit un journal **en ligne**, comme s'il était archivé. C'est là que se trouve le don de 75 euros.

::: question
Je n'ai pas fait de `RESTORE DATABASE`. J'ai oublié quelque chose ?
:::

Non. Les fichiers de données, eux, vont très bien : personne n'y a touché. On ne restaure que ce qu'on a perdu. `RECOVER`, en revanche, est obligatoire, parce que le fichier de contrôle restauré ne sait plus jusqu'où la base était allée.

Dernière étape :

{{step:ch20-resetlogs}}

Le don du club de lecture est là. Nous n'avons **rien** perdu, et le fichier de contrôle est redevenu `CURRENT`.

::: question
Mais `RESETLOGS`, ce n'était pas pour les récupérations incomplètes ?
:::

Pas seulement. Après un `RESTORE CONTROLFILE`, on ouvre **toujours** avec `RESETLOGS`, même quand la récupération est complète. Vous entrez donc dans une nouvelle incarnation, et vous connaissez la suite :

{{step:ch20-sauvegarde}}

### Perdre le SPFILE

Il reste un fichier, tout petit, dont dépend la toute première marche de l'escalier. Bernard, dans un dernier élan :

{{step:ch20-spfile-perdu}}

La base tourne toujours : elle a lu ce fichier au démarrage, elle n'en a plus besoin… sauf pour y **écrire** :

{{step:ch20-01565}}

Bonne nouvelle si vous vous en apercevez à ce moment-là : l'instance a encore tous les réglages en mémoire, et `CREATE PFILE = '…' FROM MEMORY` les recopie dans un fichier texte. Mais supposons que personne n'ait rien vu, et qu'on redémarre le serveur :

{{step:ch20-01078}}

Pas de SPFILE, alors Oracle cherche son ancêtre, `initORCL.ora`. Il n'existe pas non plus. L'instance ne démarre pas du tout.

::: question
Mais pour lancer RMAN et restaurer le SPFILE, il faut une instance. Et pour avoir une instance, il faut le SPFILE. On tourne en rond !
:::

RMAN a prévu le coup :

{{step:ch20-dummy}}

`starting Oracle instance without parameter file for retrieval of spfile` : il a démarré une instance **factice**, avec des réglages inventés, dans le seul but de pouvoir travailler. À la connexion suivante, regardez comment elle s'appelle :

{{step:ch20-spfile-restore}}

`DUMMY`, le mannequin. Le reste est la même recette que pour le fichier de contrôle : le DBID, le format, puis `FROM AUTOBACKUP`. Quant au `STARTUP FORCE` final, il renvoie le mannequin au placard (`FORCE` arrête l'instance brutalement avant de la redémarrer) et relance la vraie base avec le SPFILE retrouvé.

{{step:ch20-spfile-verif}}

`V$BACKUP_SPFILE` donne la liste des sauvegardes du SPFILE, une par sauvegarde automatique. Pas de `RESETLOGS` cette fois : le SPFILE ne contient aucune donnée, seulement des réglages.

### Un kit de secours

Deux commandes, à lancer après chaque changement important, produisent des fichiers **lisibles par un humain** :

{{step:ch20-kit}}

Le premier est le SPFILE en clair. N'importe quel éditeur l'ouvre, et l'on peut démarrer dessus avec `STARTUP PFILE='/sauvegardes/initORCL.ora'` :

{{step:ch20-pfile}}

Le second est plus étonnant. Ce n'est pas une copie du fichier de contrôle, c'est la **commande SQL qui permet d'en fabriquer un neuf** :

{{step:ch20-trace}}

C'est la roue de secours de la roue de secours : si toutes les sauvegardes automatiques ont disparu, ce script reconstruit la carte de la base. Mais il ne reconstruit pas la mémoire de RMAN. Il faudrait ensuite lui faire relire tout le répertoire des sauvegardes, avec `CATALOG START WITH '/sauvegardes/';` : RMAN ouvre chaque pièce qu'il y trouve et la réinscrit dans sa liste.

::: remember
Le kit de secours du Refuge, à garder **hors du serveur** : le DBID, le format des sauvegardes automatiques, une copie texte du SPFILE et le script du fichier de contrôle.
:::

### Exercice

Le grand classique : tout a disparu en même temps. Les deux fichiers de contrôle **et** le SPFILE :

{{step:ch20-ex-accident}}

{{step:ch20-ex-abort}}

1. Par lequel des deux faut-il commencer ? Pourquoi ?
2. Trouvez le nom de la sauvegarde automatique la plus récente.
3. Remettez la base en route. Contrainte : pas de `SET CONTROLFILE AUTOBACKUP FORMAT` cette fois. Indice : `FROM` accepte aussi le nom d'une pièce, entre apostrophes.
4. Vérifiez qu'il ne manque aucun don. Dans quelle incarnation êtes-vous ?

#### Correction

**L'ordre** est celui de l'escalier : d'abord le SPFILE, puis le fichier de contrôle. C'est le SPFILE qui contient `control_files` : sans lui, RMAN ne saurait même pas **où** écrire le fichier de contrôle.

**La pièce la plus récente** est la dernière de la liste :

{{step:ch20-ex-piece}}

::: info
Le numéro de fin est en hexadécimal : après `09` vient `0a`, et après `0f` vient `10`. L'ordre alphabétique reste donc le bon.
:::

**Le SPFILE**, depuis le mannequin. On connaît le nom exact de la pièce, donc plus besoin de format ni de recherche ; le DBID, lui, reste demandé tant que l'instance est factice :

{{step:ch20-ex-spfile}}

Remarquez le `STARTUP FORCE NOMOUNT` : la vraie instance démarre, mais on l'arrête à la première marche, puisque le fichier de contrôle manque toujours.

**Le fichier de contrôle**, puis la même fin que tout à l'heure :

{{step:ch20-ex-controle}}

**La vérification** :

{{step:ch20-ex-verif}}

3309 dons, comme avant l'accident. Et nous voici dans la **cinquième** incarnation : deux au chapitre précédent en plus de l'originale, deux dans celui-ci. On termine, comme toujours, par une sauvegarde :

{{step:ch20-ex-sauvegarde}}

Fichiers de données, journaux, fichier de contrôle, SPFILE : vous savez maintenant tout reconstruire. Il reste une panne plus sournoise que toutes les autres, celle où aucun fichier ne manque. Tout est là, à sa place, à la bonne taille… et à l'intérieur, un petit morceau est illisible.

::: summary
- Le **fichier de contrôle** contient la carte de la base et la mémoire de RMAN. **`V$CONTROLFILE`** dit où il est, **`V$CONTROLFILE_RECORD_SECTION`** ce qu'il contient.
- **Une copie perdue** : on arrête, on copie le survivant, on redémarre. Gardez les copies sur des **disques différents** (paramètre `control_files`).
- **Deux copies d'âge différent** (`ORA-00214`) : on copie la plus récente, celle que le message nomme en premier, par-dessus l'autre.
- **Toutes les copies perdues** (`ORA-00205`) : `STARTUP NOMOUNT`, **`SET DBID`**, **`RESTORE CONTROLFILE FROM AUTOBACKUP`**, `ALTER DATABASE MOUNT`, **`RECOVER DATABASE`**, **`ALTER DATABASE OPEN RESETLOGS`**. Rien n'est perdu si les journaux sont là.
- Sans fichier de contrôle, RMAN a oublié ses réglages : on lui redonne le format avec **`SET CONTROLFILE AUTOBACKUP FORMAT`**, ou le nom de la pièce avec **`FROM '…'`**.
- **`V$DATABASE.CONTROLFILE_TYPE`** vaut `BACKUP` tant que la base n'est pas rouverte avec `RESETLOGS`.
- **SPFILE perdu** (`ORA-01078`, `LRM-00109`) : dans RMAN, `STARTUP NOMOUNT` lance une instance factice, **`RESTORE SPFILE FROM AUTOBACKUP`**, puis `STARTUP FORCE`. **`V$BACKUP_SPFILE`** liste ses sauvegardes.
- Les deux perdus ? Le **SPFILE d'abord**.
- Kit de secours : le DBID, `CREATE PFILE … FROM SPFILE`, `ALTER DATABASE BACKUP CONTROLFILE TO TRACE AS '…'`.
:::
