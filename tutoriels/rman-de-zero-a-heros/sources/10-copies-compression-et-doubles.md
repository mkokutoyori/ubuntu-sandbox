## Copies, compression et doubles exemplaires

Depuis le chapitre 5, toutes nos sauvegardes ont pris la même forme : des **jeux de sauvegarde** (*backup sets*), des fichiers au format propre à RMAN, que lui seul sait relire. C'est la forme par défaut, mais ce n'est pas la seule. RMAN sait aussi faire des **copies image**, des répliques exactes des fichiers de données. Il sait compresser ses jeux, et il sait en écrire deux exemplaires d'un coup.

Ce chapitre vous présente ces trois outils. Vous verrez qu'ils ne coûtent pas la même chose : l'un prend de la place, l'autre du processeur, le troisième les deux. Choisir, c'est mesurer, et c'est ce que nous allons faire, fichiers en main, sur `srv-sauv`.

### La copie image

Une copie image, c'est la photocopie d'un fichier de données : même taille, mêmes blocs, dans le même ordre. On la demande avec `BACKUP AS COPY` :

{{step:ch10-copie}}

La sortie est un peu différente de celle d'un jeu de sauvegarde. Le canal annonce `starting datafile copy`, une ligne `input datafile` nomme le fichier copié, et `output file name` donne le nom de la copie. Il n'y a ni « piece », ni « backup set » : une copie image n'est rangée dans aucun jeu, c'est un fichier, point.

Regardez son nom. Le format du canal est toujours `/sauvegardes/%d_%T_%U.bkp`, mais `%U` ne donne pas la même chose que pour un jeu : pour une copie image, il devient `data_D-ORCL_I-…_TS-REFUGE_DATA_FNO-5_…`, c'est-à-dire la base, son DBID, le tablespace et le numéro du fichier. RMAN fait en sorte qu'on reconnaisse une copie à son seul nom.

Les copies ne s'affichent pas avec `LIST BACKUP`, qui ne liste que les jeux. Elles ont leur propre commande :

{{step:ch10-list-copy}}

Chaque copie a une clé (`Key`), le numéro du fichier copié (`File`), son statut (`S`, `A` pour *available*), sa date et le SCN de son point de reprise (`Ckp SCN`) : la copie est le fichier tel qu'il était à ce SCN. La colonne `Sparse` ne concerne que certaines bases particulières, que nous ne croiserons pas. Les deux dernières lignes donnent le nom de la copie et son tag.

### Copie contre jeu : la pesée

Pour comparer, faisons un jeu de sauvegarde du même tablespace, à l'ancienne :

{{step:ch10-jeu}}

Puis allons voir, sur `srv-sauv`, ce que pèsent les deux fichiers. La commande `grep -v` cache les sauvegardes automatiques du fichier de contrôle, dont les noms commencent par `c-` :

{{step:ch10-tailles}}

La copie pèse 52 428 800 octets, exactement 50 Mo, la taille du fichier `refuge01.dbf`. Le jeu de sauvegarde, lui, tient en 1 703 936 octets, à peine plus d'1,6 Mo. Trente fois moins ! Pourquoi une telle différence ?

Parce qu'un fichier de données n'est presque jamais plein. Quand on le crée, Oracle réserve toute la place d'un coup, mais il ne la remplit qu'au fur et à mesure que les tables grandissent. La vue `DBA_FREE_SPACE` dit combien de place il reste libre :

{{step:ch10-libre}}

Plus de 48 Mo libres sur 50. Ces blocs-là ne contiennent rien, et RMAN le sait : quand il écrit un jeu de sauvegarde sur disque, il **saute les blocs qui n'appartiennent à aucun objet**. Oracle appelle cela la *compression des blocs inutilisés* (*unused block compression*), même s'il ne s'agit pas de compression au sens habituel : RMAN ne lit tout simplement pas ce qui est vide. La copie image, elle, est une photocopie fidèle : elle recopie tout, le vide compris.

::: question
Mais alors, à quoi sert une copie image, si elle prend autant de place ?
:::

À restaurer vite, très vite. Un jeu de sauvegarde doit être relu et décodé par RMAN, bloc par bloc, pour reconstruire le fichier. Une copie image *est* déjà le fichier : en cas de panne, on peut dire à la base de l'utiliser telle quelle, à l'endroit où elle se trouve, sans rien recopier. Nous verrons cette manœuvre dans la troisième partie. Retenez pour l'instant que la copie image échange de la place contre du temps de restauration.

### Compresser les jeux de sauvegarde

On peut aller plus loin que le saut des blocs vides et compresser pour de bon le contenu des blocs, comme le ferait `gzip`. Il suffit d'ajouter un mot :

{{step:ch10-compresse}}

Le canal annonce cette fois `starting compressed full datafile backup set`. Le reste ne change pas, et `LIST BACKUP` garde la trace de la compression dans sa colonne `Compressed` :

{{step:ch10-list-compresse}}

Le dernier jeu, tout en bas, est le seul marqué `YES`. Et sur `srv-sauv` :

{{step:ch10-tailles-2}}

Trois sauvegardes du même tablespace, trois tailles : 50 Mo pour la copie, 1,6 Mo pour le jeu, et à peine plus de 300 Ko pour le jeu compressé, cinq fois moins que le jeu ordinaire. Le rapport dépend entièrement des données : du texte répétitif se compresse très bien, des photos déjà compressées pas du tout. Oracle prend d'ailleurs soin de ne promettre aucun chiffre.

La compression a un prix : le processeur de `srv-ora` travaille pour compresser chaque bloc, et il travaillera de nouveau pour décompresser le jour de la restauration. Sur une base chargée, en pleine journée, ce n'est pas anodin.

::: info
RMAN propose plusieurs algorithmes. `SHOW COMPRESSION ALGORITHM` donne celui qui est configuré :

{{step:ch10-algo}}

`BASIC` est l'algorithme par défaut, le seul qui soit compris dans la licence de base d'Oracle Database. Les trois autres, `LOW`, `MEDIUM` et `HIGH`, demandent l'option payante *Advanced Compression* : `LOW` compresse peu mais vite, `HIGH` compresse beaucoup mais lentement, et `MEDIUM` est le compromis qu'Oracle recommande. `BASIC` compresse à peu près comme `MEDIUM`, en consommant un peu plus de processeur.
:::

### Changer le type par défaut

Écrire `AS COMPRESSED BACKUPSET` à chaque commande, c'est vite fastidieux. Comme le format au chapitre 7, le type de sauvegarde se règle une fois pour toutes, pour chaque type de périphérique :

{{step:ch10-type}}

Désormais, une sauvegarde sur disque produit un jeu compressé sans qu'on le demande :

{{step:ch10-type-essai}}

On aurait pu, de la même façon, choisir `BACKUP TYPE TO COPY` pour que toutes les sauvegardes soient des copies image. Et une commande peut toujours imposer sa forme : `BACKUP AS BACKUPSET` ou `BACKUP AS COPY` passent outre le réglage.

Faut-il garder la compression au Refuge ? `srv-sauv` a de la place, et `srv-ora` est une petite machine dont le processeur sert d'abord aux bénévoles qui saisissent les adoptions. Le Refuge choisit donc de ne pas compresser, et nous revenons au type par défaut :

{{step:ch10-type-defaut}}

RMAN rappelle l'ancien réglage (`old RMAN configuration parameters`) avant de confirmer le retour à la valeur par défaut. `CLEAR` marche ainsi pour tous les paramètres de `CONFIGURE`.

### Deux exemplaires valent mieux qu'un

Une sauvegarde, c'est un fichier, et un fichier peut se perdre : un disque qui lâche, un administrateur qui fait le ménage un peu trop vite. RMAN sait écrire **plusieurs exemplaires** d'un même jeu de sauvegarde en une seule passe, ce qu'on appelle le *multiplexage* ou *duplexage*. On le demande avec `COPIES`, placé **avant** ce qu'on sauvegarde (écrit après `TABLESPACE refuge_data`, RMAN le refuse par une erreur de syntaxe) :

{{step:ch10-copies}}

Regardez la fin : `finished piece 1 … with 2 copies`, suivi de deux lignes `piece handle`. Les deux exemplaires ne diffèrent que par le dernier chiffre de leur nom, `_1_1` et `_1_2`. Souvenez-vous de `%U` : c'est `%u_%p_%c`, et `%c` est justement le numéro de l'exemplaire.

Seulement voilà, les deux exemplaires sont au même endroit, sur `srv-sauv`. Si ce serveur tombe, ils tombent ensemble. Un double n'a de sens que s'il est rangé **ailleurs**. Préparons un second emplacement, sur le disque de `srv-ora` :

{{step:ch10-double}}

Puis donnons à la commande deux formats, un par exemplaire, séparés par une virgule :

{{step:ch10-copies-2}}

Le premier exemplaire part sur `srv-sauv`, le second reste sur `srv-ora`. Si le réseau ou `srv-sauv` fait défaut, l'exemplaire local est là ; si `srv-ora` brûle, celui de `srv-sauv` survit. Vous reconnaissez la règle du 3-2-1 du chapitre 1 : plusieurs copies, à plusieurs endroits.

::: warning
Le duplexage ne vaut que pour les jeux de sauvegarde, et il est limité à quatre exemplaires. Il est refusé avec `AS COPY` : pour avoir deux copies image, il faut lancer deux `BACKUP AS COPY`. Il ne fonctionne pas non plus dans la zone de récupération rapide, où Oracle choisit seul les noms ; c'est une raison de plus d'avoir donné un `FORMAT` à notre canal.
:::

Comme le reste, le nombre d'exemplaires se règle une fois pour toutes, séparément pour les fichiers de données et pour les journaux archivés :

{{step:ch10-config-copies}}

Avec ce réglage, chaque sauvegarde de fichiers de données sur disque produit deux exemplaires, sans qu'on écrive `COPIES` :

{{step:ch10-config-essai}}

Le paramètre jumeau, `CONFIGURE ARCHIVELOG BACKUP COPIES`, fait de même pour les journaux archivés. Mais regardez où sont partis les deux exemplaires : tous les deux dans `/sauvegardes`, puisqu'ils suivent le seul format connu, celui du canal. Ils protègent contre un morceau abîmé, pas contre la perte de `srv-sauv`. Le Refuge préfère placer ses doubles à la main, quand ils en valent la peine, et revient au réglage par défaut :

{{step:ch10-config-copies-defaut}}

### Exercice

Les archives de 2025, dans `refuge_archives`, ne changeront plus, et le trésorier y tient comme à la prunelle de ses yeux. Il vous demande une sauvegarde spéciale :

1. compressée, puisqu'elle sera gardée longtemps ;
2. en deux exemplaires, l'un dans `/sauvegardes`, l'autre dans `/home/oracle/double` ;
3. avec le tag `ARCHIVES_2025`, pour la retrouver facilement.

Vérifiez ensuite avec `LIST BACKUP` que le jeu est bien compressé et en deux exemplaires.

#### Correction

Tout tient dans une seule commande, qui combine ce que nous avons vu :

{{step:ch10-tp-sauvegarde}}

Le canal annonce un jeu compressé, puis deux morceaux, un dans chaque répertoire. Et `LIST BACKUP` le confirme :

{{step:ch10-tp-liste}}

La dernière ligne porte notre tag, `2` dans la colonne `#Copies` et `YES` dans la colonne `Compressed`.

::: summary
- **`BACKUP AS COPY`** fait une copie image : une réplique exacte du fichier, de la même taille, listée par **`LIST COPY`**.
- Un **jeu de sauvegarde** sur disque saute les blocs qui n'appartiennent à aucun objet : il est bien plus petit que le fichier, comme le montre `DBA_FREE_SPACE`.
- **`BACKUP AS COMPRESSED BACKUPSET`** compresse en plus le contenu des blocs, au prix de temps processeur ; `BASIC` est le seul algorithme sans licence supplémentaire.
- **`CONFIGURE DEVICE TYPE DISK BACKUP TYPE TO …`** choisit la forme par défaut : `BACKUPSET`, `COMPRESSED BACKUPSET` ou `COPY`.
- **`COPIES n`** écrit jusqu'à quatre exemplaires d'un jeu ; avec un format par exemplaire, on les range à des endroits différents.
- **`CONFIGURE DATAFILE BACKUP COPIES`** et **`CONFIGURE ARCHIVELOG BACKUP COPIES`** règlent le nombre d'exemplaires par défaut ; **`CLEAR`** remet un réglage à sa valeur d'origine.
:::
