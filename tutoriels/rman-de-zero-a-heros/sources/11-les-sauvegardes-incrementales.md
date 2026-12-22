## Les sauvegardes incrémentales

Chaque soir, depuis le chapitre 5, nous sauvegardons la base entière. Pourtant, d'un soir à l'autre, il ne s'est pas passé grand-chose au Refuge : trois adoptions, un don, un chat qui change de statut. Recopier tous les blocs pour si peu, c'est un peu comme rephotocopier tout un classeur parce qu'on y a ajouté une page.

RMAN sait faire mieux : une **sauvegarde incrémentale** ne contient que les blocs qui ont changé depuis une sauvegarde précédente. Elle est petite, elle se range vite, et c'est la base de presque toutes les stratégies de sauvegarde en entreprise. Ce chapitre vous montre comment elle fonctionne, comment choisir entre ses deux variantes, et comment éviter qu'elle relise toute la base pour trouver les quelques blocs qui ont bougé.

### Le principe : des niveaux

Souvenez-vous du chapitre 3 : chaque modification de la base porte un numéro, le SCN, qui ne fait que grandir. Chaque bloc d'un fichier de données garde dans son en-tête le SCN de sa **dernière** modification. C'est tout ce dont RMAN a besoin.

Une sauvegarde incrémentale a un **niveau** :

- le **niveau 0** contient tous les blocs qui portent des données, exactement comme une sauvegarde complète. C'est la base, le point de départ ;
- le **niveau 1** ne contient que les blocs modifiés depuis une sauvegarde précédente, qu'on appelle son **parent**. RMAN regarde le SCN du point de reprise du parent, puis garde chaque bloc dont le SCN est supérieur ou égal : ce sont les blocs qui ont changé depuis.

Un niveau 1 n'a de sens qu'avec son niveau 0 : pour restaurer, il faudra d'abord remettre le niveau 0, puis appliquer par-dessus les niveaux 1. C'est pourquoi on parle de *stratégie* incrémentale : un niveau 0 de temps en temps, des niveaux 1 entre les deux.

### Un niveau 1 sans parent

Que se passe-t-il si l'on demande tout de suite un niveau 1 ? Essayons sur `refuge_data` :

{{step:ch11-sans-parent}}

Lisez bien les premières lignes : `no parent backup or copy of datafile 5 found`. RMAN cherche un parent, n'en trouve pas, et fait à la place un niveau 0 : `starting incremental level 0 datafile backup set`.

::: question
Mais nous avons déjà sauvegardé `refuge_data` une bonne dizaine de fois ! Pourquoi RMAN ne trouve-t-il pas de parent ?
:::

Parce que toutes ces sauvegardes étaient **complètes** (*full*), et qu'une sauvegarde complète ne peut pas servir de parent. Elle contient pourtant les mêmes blocs qu'un niveau 0, mais RMAN ne l'a pas enregistrée comme le premier maillon d'une chaîne incrémentale. Seul un niveau 0 peut l'être. Retenez-le : une stratégie incrémentale commence toujours par un vrai niveau 0.

`LIST BACKUP … SUMMARY` fait la différence dans sa colonne `LV` (*level*) :

{{step:ch11-liste-niveaux}}

Les jeux complets des chapitres précédents portent `F`, notre nouveau jeu porte `0`.

### Le niveau 1 : seulement ce qui a changé

Maintenant que le parent existe, relançons un niveau 1. Rien n'a changé dans `refuge_data` depuis une minute :

{{step:ch11-niveau1-vide}}

Cette fois, le canal annonce bien `starting incremental level 1 datafile backup set`. Allons voir sur `srv-sauv` ce que pèse ce jeu, à côté de son niveau 0 :

{{step:ch11-tailles-vide}}

8 192 octets : un seul bloc, l'en-tête du fichier, que RMAN écrit toujours. Le niveau 0, juste en dessous, pèse 1 703 936 octets, soit 208 blocs de 8 Ko : tous les blocs qui portent des données, comme une sauvegarde complète. Rien n'a changé, rien n'est sauvegardé.

Faisons vivre la base. Le Refuge organise une kermesse, et les dons affluent : trois cents d'un coup.

{{step:ch11-kermesse}}

Puis un nouveau niveau 1 :

{{step:ch11-niveau1}}

{{step:ch11-tailles}}

Le dernier jeu pèse 24 576 octets, trois blocs : l'en-tête, plus les deux blocs où les trois cents dons ont été rangés. C'est soixante-dix fois moins que le niveau 0.

La vue `V$BACKUP_DATAFILE` dit ce que RMAN a fait, fichier par fichier :

{{step:ch11-vue}}

Prenez les lignes une par une :

- `INCREMENTAL_LEVEL` vaut 0 ou 1, le niveau du jeu ;
- `INCREMENTAL_CHANGE#` est le SCN de départ : 0 pour un niveau 0, qui prend tout, et pour un niveau 1, le SCN du point de reprise de son parent (`CHECKPOINT_CHANGE#` du niveau 0) ;
- `BLOCKS` est le nombre de blocs écrits dans le jeu ;
- `BLOCKS_READ` est le nombre de blocs que RMAN a **lus** pour les trouver.

Et c'est là que le bât blesse : les niveaux 1 ont écrit une poignée de blocs, mais ils en ont lu autant que le niveau 0. Pour savoir quels blocs ont changé, RMAN n'a pas d'autre moyen que de les lire tous et de regarder leur SCN. Le niveau 1 est petit, mais il n'est pas rapide. Nous réglerons ce problème plus loin.

### Différentielle ou cumulative ?

Il y a deux façons de choisir le parent d'un niveau 1.

Par défaut, un niveau 1 est **différentiel** : son parent est la sauvegarde incrémentale la plus récente, qu'elle soit de niveau 0 ou de niveau 1. Chaque niveau 1 contient donc ce qui a changé depuis la veille.

Un niveau 1 **cumulatif** prend toujours pour parent le dernier **niveau 0**. Il contient tout ce qui a changé depuis le niveau 0, quel que soit le nombre de niveaux 1 qui l'ont précédé.

Imaginons une semaine au Refuge, avec un niveau 0 le dimanche :

| Jour | Différentiel : contient | Cumulatif : contient |
|------|-------------------------|----------------------|
| Lundi | lundi | lundi |
| Mardi | mardi | lundi + mardi |
| Mercredi | mercredi | lundi + mardi + mercredi |

Les différentiels restent petits, mais pour restaurer le mercredi, il faut le niveau 0 **et** les trois différentiels. Les cumulatifs grossissent au fil de la semaine, mais pour restaurer, le niveau 0 et le **dernier** cumulatif suffisent. On échange de la place contre de la simplicité au moment de la panne, et vous savez maintenant que c'est toujours le même marchandage.

Vérifions sur `srv-ora`. Lundi, le Refuge reçoit mille dons :

{{step:ch11-lundi}}

{{step:ch11-diff-lundi}}

Mardi, deux mille de plus :

{{step:ch11-mardi}}

{{step:ch11-diff-mardi}}

Et maintenant un cumulatif, avec le mot `CUMULATIVE` :

{{step:ch11-cumulatif}}

Le canal annonce toujours `incremental level 1` : un cumulatif est un niveau 1, seul son parent change. Comparons les trois jeux :

{{step:ch11-tailles-cumul}}

Lisez de bas en haut. Le différentiel de lundi pèse 65 536 octets (8 blocs) et celui de mardi 106 496 (13 blocs) : chacun ne contient que sa journée. Le cumulatif, en haut, pèse 163 840 octets (20 blocs) : il contient tout ce qui a changé depuis le niveau 0, c'est-à-dire lundi, mardi… et la kermesse, qui datait déjà d'après ce niveau 0.

Il n'est pourtant pas la somme des trois jeux, qui ferait 3 + 8 + 13 = 24 blocs. Chaque jeu a son bloc d'en-tête, que le cumulatif n'écrit qu'une fois ; et là où les dons d'un jour s'arrêtent, ceux du lendemain commencent dans le même bloc, qui n'est sauvegardé qu'une fois lui aussi.

### Lire moins : le suivi des blocs modifiés

Revenons au problème de `BLOCKS_READ`. Sur une base de quelques giga-octets, relire tous les blocs pour en sauvegarder une centaine prend presque aussi longtemps qu'un niveau 0. Oracle propose une solution : le **suivi des blocs modifiés** (*block change tracking*). Un processus d'arrière-plan note, au fil de l'eau, quels blocs changent, dans un petit fichier à part. RMAN n'a plus qu'à lire ce fichier pour savoir où aller.

Le suivi est désactivé par défaut. La vue `V$BLOCK_CHANGE_TRACKING` le confirme :

{{step:ch11-suivi-etat}}

On l'active avec `ALTER DATABASE`, en donnant le nom du fichier de suivi :

{{step:ch11-suivi-activer}}

{{step:ch11-suivi-vue}}

Le fichier fait 10 Mo. C'est sa taille minimale : Oracle compte environ un trente-millième de la taille des données, au moins 320 Ko par fichier de données, et l'agrandit par tranches de 10 Mo. Le Refuge est loin d'avoir besoin de plus. Côté système, le fichier est bien là, et un nouveau processus tourne :

{{step:ch11-suivi-fichier}}

`ora_ctwr_ORCL` est le *Change Tracking Writer*, le processus qui tient le fichier à jour.

::: info
Si l'on n'indique pas de nom, Oracle crée le fichier de suivi lui-même, comme un fichier géré (*Oracle Managed File*), dans le répertoire du paramètre `DB_CREATE_FILE_DEST`. Si ce paramètre est vide, la commande est refusée avec `ORA-19773: must specify change tracking file name`. Et `ALTER DATABASE DISABLE BLOCK CHANGE TRACKING` arrête le suivi et supprime le fichier.
:::

Le suivi ne sait pas ce qui s'est passé avant qu'on l'allume. Notre niveau 0 de `refuge_data` date d'avant : un niveau 1 pris sur lui devrait encore tout relire. Repartons donc d'un niveau 0 tout neuf, puis d'un peu d'activité, et d'un niveau 1 :

{{step:ch11-suivi-niveau0}}

{{step:ch11-suivi-adoption}}

{{step:ch11-suivi-niveau1}}

Et regardons ce que RMAN a lu :

{{step:ch11-suivi-lecture}}

La colonne `USED_CHANGE_TRACKING` passe à `YES` pour le dernier niveau 1, et son `BLOCKS_READ` est égal à son `BLOCKS` : RMAN n'a lu que les blocs qu'il fallait sauvegarder.

::: warning
Le fichier de suivi ne garde la trace que des **huit** dernières sauvegardes : avant chaque sauvegarde, Oracle commence une nouvelle page de suivi (un *bitmap*), et au-delà de huit, la plus ancienne est écrasée. Un niveau 1 ne profite du suivi que si son parent est plus récent que la plus vieille page. Avec un niveau 0 le dimanche, puis un différentiel chaque jour, le cumulatif du dimanche suivant arrive après sept différentiels : la page du niveau 0 vient d'être écrasée, et ce cumulatif relira tout. Pensez-y en choisissant votre rythme.
:::

### Exercice

Le Refuge adopte une stratégie pour toute la base :

1. un niveau 0 de toute la base le dimanche, avec le tag `DIMANCHE` ;
2. un niveau 1 cumulatif de toute la base le mercredi, avec le tag `MERCREDI`.

Entre les deux, Tornade, le chien soigné depuis mars, est enfin adopté par Julie Lambert. Enregistrez l'adoption, faites les deux sauvegardes, puis vérifiez avec `LIST BACKUP … SUMMARY` que les niveaux et les tags sont les bons.

#### Correction

Le dimanche, le niveau 0 :

{{step:ch11-tp-dimanche}}

Le fichier 6, celui du tablespace d'archives en lecture seule, est sauté : l'optimisation du chapitre 9 sait qu'il est déjà sauvegardé, et qu'un fichier en lecture seule ne change pas. Tous les autres partent dans un jeu `incremental level 0`.

Dans la semaine, l'adoption :

{{step:ch11-tp-adoption}}

Le mercredi, le cumulatif :

{{step:ch11-tp-mercredi}}

Et la vérification :

{{step:ch11-tp-liste}}

Les deux jeux portent nos tags, avec `0` puis `1` dans la colonne `LV`. Comparez aussi les temps écoulés : 27 secondes pour le niveau 0, une seule pour le cumulatif. Le suivi des blocs était actif avant le niveau 0 du dimanche, donc le cumulatif du mercredi n'a lu que ce qui avait changé : c'est le rythme que le Refuge gardera.

::: summary
- Un **niveau 0** contient tous les blocs utilisés ; c'est le seul parent possible d'une chaîne incrémentale. Une sauvegarde complète (`F`) ne compte pas : sans niveau 0, un niveau 1 annonce `no parent backup` et devient un niveau 0.
- Un **niveau 1** ne contient que les blocs dont le SCN est supérieur ou égal au point de reprise de son parent.
- Un niveau 1 est **différentiel** par défaut (parent : la dernière incrémentale, de niveau 0 ou 1) ; **`CUMULATIVE`** le fait partir du dernier niveau 0.
- **`V$BACKUP_DATAFILE`** montre le niveau, le SCN de départ (`INCREMENTAL_CHANGE#`), les blocs écrits (`BLOCKS`) et les blocs lus (`BLOCKS_READ`).
- Sans suivi, un niveau 1 relit tous les blocs. **`ALTER DATABASE ENABLE BLOCK CHANGE TRACKING`** crée le fichier de suivi, tenu par le processus **CTWR** et visible dans **`V$BLOCK_CHANGE_TRACKING`** ; il ne sert qu'à partir du niveau 0 suivant, et ne couvre que les huit dernières sauvegardes.
:::
