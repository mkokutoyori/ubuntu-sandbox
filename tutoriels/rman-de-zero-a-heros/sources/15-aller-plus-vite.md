## Aller plus vite : plusieurs canaux

La sauvegarde complète du Refuge dure moins d'une demi-minute. Autant dire rien. Mais le Refuge est une toute petite base. Une base d'entreprise pèse facilement mille fois plus lourd, et à ce régime, la demi-minute devient sept ou huit heures. Lancée à 2 h 30, la sauvegarde tourne encore quand les utilisateurs arrivent.

Imaginez un déménagement. Un seul déménageur porte les cartons un par un : il y arrivera, mais il y passera la journée. Que faites-vous ? Vous en appelez deux autres.

C'est exactement ce que nous allons faire. Au programme de ce chapitre :

- ouvrir plusieurs **canaux** à la fois, avec le réglage `PARALLELISM` ;
- comprendre pourquoi trois canaux ne vont **pas** trois fois plus vite ;
- découper les gros fichiers en **sections**, avec `SECTION SIZE` ;
- suivre tout cela dans les vues : `V$BACKUP_SET`, `V$BACKUP_DATAFILE`, `V$BACKUP_PIECE` et **`V$SESSION_LONGOPS`** ;
- et, pour fermer la partie 2, un exercice qui rassemble tout ce que vous savez faire.

### Un seul déménageur

Pour savoir si l'on va plus vite, il faut d'abord savoir à quelle vitesse on allait. Prenons une sauvegarde complète avec nos réglages actuels :

{{step:ch15-un-canal}}

Souvenez-vous du chapitre 5 : un canal, c'est un processus serveur qui lit les fichiers de données et écrit la sauvegarde. Ici, il n'y en a qu'un, `ORA_DISK_1`. Il a mis tous les fichiers dans un seul jeu, et il les a traités les uns après les autres. Bilan : 27 secondes.

Et le fichier 6 ? RMAN l'a sauté : c'est le tablespace `REFUGE_ARCHIVES`, en lecture seule et déjà sauvegardé deux fois. C'est l'optimisation du chapitre 9.

### Trois déménageurs

Le nombre de canaux que RMAN ouvre de lui-même est un réglage. Nous l'avions croisé dans le `SHOW ALL` du chapitre 7 :

{{step:ch15-parallelism}}

C'est tout. Il n'y a **rien à changer** dans les commandes de sauvegarde. Relançons la même :

{{step:ch15-trois-canaux}}

La sortie est plus longue, et surtout, elle ne se lit plus de la même façon. Prenons-la dans l'ordre.

D'abord, trois canaux sont alloués au lieu d'un. Chacun a son propre `SID` : ce sont bien trois sessions distinctes dans la base.

Ensuite, RMAN **répartit** les fichiers. Il les prend du plus gros au plus petit, et donne chacun au canal le moins chargé. Le résultat :

| Canal | Fichiers | Taille des fichiers |
|---|---|---|
| `ORA_DISK_1` | `system01.dbf`, `photos01.dbf` | 830 Mo |
| `ORA_DISK_2` | `sysaux01.dbf`, `refuge01.dbf` | 600 Mo |
| `ORA_DISK_3` | `undotbs01.dbf`, `users01.dbf` | 300 Mo |

Chaque canal fabrique **son** jeu de sauvegarde : il y en a donc trois, avec trois fichiers sur le disque, au lieu d'un seul.

Enfin, regardez l'ordre des lignes. Les trois canaux annoncent leur départ (`starting piece 1`), et ce n'est qu'après qu'arrivent les `finished piece`, **dans l'ordre où chacun termine** : le 3, puis le 2, puis le 1. Les messages des canaux s'entremêlent parce que les canaux travaillent en même temps.

::: remember
Quand plusieurs canaux travaillent, ne lisez pas la sortie de RMAN de haut en bas comme une histoire. Suivez **un canal à la fois**, grâce à son nom en début de ligne.
:::

### Trois fois plus vite ?

Le tableau de bord du chapitre 14 va nous départager :

{{step:ch15-comparer}}

La première ligne est la sauvegarde à un canal, la seconde celle à trois canaux. (Les durées comptent aussi la sauvegarde automatique du fichier de contrôle, d'où la seconde de plus.) La condition `command_id LIKE '20%'` écarte les travaux de nuit, qui portent un nom.

28 secondes contre 17. C'est mieux, mais nous avons triplé les canaux, et nous n'avons même pas doublé la vitesse. Où est passé le reste ?

La réponse est dans la sortie précédente. Le canal 3 a fini au bout d'**une** seconde : ses fichiers sont grands, mais presque vides, et RMAN n'écrit que les blocs utilisés. Le canal 2 a fini en 11 secondes. Et tous les deux ont ensuite attendu, les bras croisés, que le canal 1 en termine avec `system01.dbf`, qui en demande 16 à lui seul.

::: remember
Une sauvegarde dure aussi longtemps que son canal **le plus chargé**. Ajouter des canaux ne sert à rien si l'un d'eux porte un fichier énorme.
:::

::: question
Et si on faisait des jeux plus petits ? Avec `FILESPERSET 1`, il y aurait un fichier par jeu, et les canaux libres pourraient en prendre d'autres.
:::

L'idée est bonne. Essayons :

{{step:ch15-un-par-jeu}}

Je ne montre que la fin. Vous voyez le canal 3 enchaîner : dès qu'il a fini un jeu, il prend le suivant dans la file d'attente. Il ne reste plus les bras croisés, il fait le travail de tous les petits fichiers. Mais regardez la dernière durée : toujours 16 secondes. `system01.dbf` est un seul fichier, il tient dans un seul jeu, et un jeu n'a qu'un canal. Nos trois déménageurs sont devant un piano, et un seul a le droit de le porter.

### Couper le piano en morceaux : `SECTION SIZE`

Un piano, ça ne se coupe pas. Un fichier de données, si. Avec **`SECTION SIZE`**, RMAN découpe les gros fichiers en **sections**, et plusieurs canaux peuvent travailler sur le même fichier :

{{step:ch15-tranches}}

La nouveauté, c'est la ligne `backing up blocks 1 through 38400`. Un bloc fait 8 Ko, et 38 400 blocs de 8 Ko font bien 300 Mo. Le fichier `system01.dbf`, avec ses 800 Mo, est donc coupé en trois : du bloc 1 au bloc 38 400, du bloc 38 401 au bloc 76 800, et du bloc 76 801 au bloc 102 400. La troisième section est plus petite : elle prend ce qui reste.

Suivez le canal 3. Il commence par `undotbs01.dbf`, l'expédie en une seconde, puis vient prêter main-forte sur `system01.dbf` en prenant la deuxième section. Les fichiers qui tiennent en une section, eux, sont sauvegardés comme d'habitude, sans ligne `backing up blocks`.

Et le chronomètre ?

{{step:ch15-comparer-tranches}}

Quatre lignes, dans l'ordre : un canal, trois canaux, un fichier par jeu, et enfin les sections. 12 secondes contre 28, avec le même volume écrit. Cette fois, les trois canaux ont fini presque ensemble.

::: warning
Ne rêvez pas trop : dans le simulateur, chaque canal dispose de sa propre vitesse, sans gêner les autres. Dans la vraie vie, les canaux **se partagent** les disques, le processeur et le réseau. Si votre serveur de sauvegarde est au bout d'un câble déjà saturé par un seul canal, en ouvrir trois ne changera rien. La bonne méthode est celle que nous venons de suivre : ajouter un canal, **mesurer**, et s'arrêter quand la durée ne baisse plus.
:::

::: info
Le parallélisme et `SECTION SIZE` sont réservés à l'édition **Enterprise** d'Oracle. Dans les autres éditions, une sauvegarde n'utilise qu'un seul canal.
:::

### Un fichier, trois morceaux

Que donne un fichier coupé en trois du côté de l'inventaire ? Demandons à `LIST` :

{{step:ch15-list-tranches}}

Un seul jeu, donc une seule clé, mais **trois pièces**, numérotées dans la colonne `Pc#`. C'est la première fois que nous croisons un jeu de plusieurs pièces, et RMAN change de présentation : d'abord les fichiers contenus dans le jeu, puis la liste des pièces.

::: warning
Les trois pièces sont inséparables. S'il en manque une, le fichier `system01.dbf` ne peut pas être restauré à partir de ce jeu. Si vous copiez une sauvegarde ailleurs, prenez **toutes** ses pièces.
:::

Les vues racontent la même chose. `V$BACKUP_SET` a une colonne faite pour cela, `MULTI_SECTION` :

{{step:ch15-vue-jeux}}

Deux jeux sont en plusieurs sections : celui de `system01.dbf` (3 pièces) et celui de `sysaux01.dbf` (2 pièces). Le dernier de la liste est la sauvegarde automatique.

Comparez aussi les deux premières colonnes. `RECID`, la clé que `LIST` appelle `BS Key`, est attribué quand le jeu est **terminé**. `SET_COUNT` est attribué quand il **commence**. Avec un seul canal, les deux avancent du même pas. Avec plusieurs, ils se décalent : le jeu de `system01.dbf` a été commencé le premier, et terminé bien après les petits.

La taille des sections est dans `V$BACKUP_DATAFILE`, comptée en blocs :

{{step:ch15-vue-tranches}}

Les fichiers sauvegardés d'un seul tenant y ont un `SECTION_SIZE` à `0`. Quant aux pièces, `V$BACKUP_PIECE`, que nous connaissons depuis le chapitre 13, donne leur numéro dans la colonne `PIECE#`.

### Où en est ma sauvegarde ?

Sur une base de plusieurs téraoctets, une question revient toutes les dix minutes : « Il en reste pour longtemps ? » RMAN, lui, ne dit rien tant qu'une pièce n'est pas terminée. C'est la base qui a la réponse, dans **`V$SESSION_LONGOPS`**, la vue des opérations longues :

{{step:ch15-longops}}

Chaque travail y a sa ligne `RMAN: aggregate input`, le total de ce qui a été lu, compté en blocs. Ici, tout est fini : autant de blocs lus que de blocs à lire.

Pendant une vraie sauvegarde, cette vue est bien plus intéressante. Chaque canal y tient aussi sa propre ligne, `RMAN: full datafile backup`, et les chiffres montent sous vos yeux. Les colonnes à connaître :

| Colonne | Ce qu'elle dit |
|---|---|
| `SOFAR` | le nombre de blocs déjà traités |
| `TOTALWORK` | le nombre de blocs à traiter |
| `TIME_REMAINING` | l'estimation du temps restant, en secondes |
| `ELAPSED_SECONDS` | le temps écoulé |

La requête classique, à garder dans votre boîte à outils et à lancer **depuis une autre session** pendant que RMAN travaille :

```sql
SELECT sid, opname, sofar, totalwork,
       ROUND(sofar / totalwork * 100, 1) AS pourcent,
       time_remaining
  FROM v$session_longops
 WHERE opname LIKE 'RMAN%'
   AND totalwork > 0
   AND sofar <> totalwork;
```

Dans le simulateur, elle ne renverra jamais rien : une sauvegarde s'y termine dès que vous appuyez sur Entrée, on ne peut pas la surprendre en plein vol. La condition `totalwork > 0` n'est pas une coquetterie : certaines lignes n'ont pas de total connu, et sans elle, la division par zéro ferait échouer la requête.

::: info
Deux autres vues vous serviront pendant une vraie sauvegarde. `V$SESSION`, d'abord : la colonne `CLIENT_INFO` y contient `rman channel=ORA_DISK_1`, ce qui permet de savoir quelle session est quel canal. Et `V$BACKUP_ASYNC_IO`, qui détaille les lectures et les écritures fichier par fichier : c'est elle que l'on interroge pour savoir si c'est la lecture ou l'écriture qui freine.
:::

### Quand un déménageur se casse la jambe

Jusqu'ici, les canaux étaient ouverts par RMAN, tous identiques. On peut aussi les ouvrir soi-même dans un bloc `RUN`, comme au chapitre 6, et donner à chacun **son propre format**. On répartit ainsi une sauvegarde sur deux disques.

Faisons-le, avec un piège : le répertoire `/secours` n'existe pas.

{{step:ch15-panne-canal}}

Lisez bien, c'est l'un des comportements les plus rassurants de RMAN. Le canal `secours` ne peut pas créer son fichier : `ORA-19504`. RMAN affiche l'erreur, met le canal hors service (`channel secours disabled`), et annonce que son travail **sera refait par un autre canal**. Et en effet, dès que `nfs` a fini son jeu, il reprend celui de `secours`.

La sauvegarde est complète, et la commande a **réussi** : on lit `Finished backup`, et aucun cadre `ERROR MESSAGE STACK FOLLOWS`. Avec un seul canal, la même erreur aurait tout arrêté.

::: warning
Le revers de la médaille : un script qui ne regarde que le code de retour ne verra pas qu'un disque a lâché. Cherchez aussi le mot `disabled` dans vos journaux.
:::

### Aller moins vite, exprès

Voilà une drôle d'idée, après tout ce chapitre. Pourtant, une sauvegarde qui avale les disques aussi vite que possible, c'est une base qui rame pour tous les autres. En pleine journée, on préfère parfois une sauvegarde lente et discrète. L'option **`RATE`** limite la vitesse de lecture d'un canal :

{{step:ch15-rate}}

`RATE 25M` : ce canal ne doit pas lire plus de 25 Mo par seconde. Sans limite, `sysaux01.dbf` prenait 11 secondes ; il en prend maintenant 33. La ligne `throttle time` indique combien de temps le canal a **attendu volontairement** : 22 secondes.

Notez aussi où la pièce est arrivée : dans la zone de récupération, et non dans `/sauvegardes`. C'est normal, et nous l'avions vu au chapitre 7 : un canal ouvert à la main ignore le `FORMAT` configuré pour les canaux automatiques.

### Exercice : fermer la partie 2

Vous savez maintenant ranger, régler, alléger, nettoyer, vérifier, automatiser et accélérer des sauvegardes. Il est temps de laisser le Refuge dans un état dont vous seriez fier. Votre cahier des charges :

1. Le serveur de sauvegarde est au bout d'un seul câble réseau. Réglez RMAN sur **deux** canaux, pas plus.
2. Modifiez `dimanche.rman` : la sauvegarde de niveau 0 doit découper les fichiers en sections de 300 Mo. Vérifiez la grammaire du script sans l'exécuter.
3. Lancez-le tout de suite, par son enveloppe. Combien de sections a-t-il écrites ? A-t-il été plus rapide que celui de dimanche dernier ?
4. Quelles sauvegardes RMAN prendrait-il pour restaurer la base maintenant ? Le résultat contient une surprise : saurez-vous l'expliquer ?
5. Terminez par un état des lieux : aucune sauvegarde expirée, aucune obsolète, aucun fichier en attente de sauvegarde.

Tout ce qu'il vous faut est dans les chapitres 7 à 15. Prenez votre temps, la correction ne bougera pas.

#### Correction

**Le réglage.** Une ligne, et RMAN rappelle l'ancienne valeur :

{{step:ch15-tp-parallelism}}

**Le script.** Une seule option à ajouter, et `checksyntax` pour se relire :

{{step:ch15-tp-script}}

**Le lancement.** Rien à changer dans l'enveloppe ni dans la crontab, c'est tout l'intérêt de les avoir séparées du fichier de commandes. Pour compter les sections, il suffit de compter les lignes `backing up blocks` du journal :

{{step:ch15-tp-lancer}}

Cinq sections : trois pour `system01.dbf`, deux pour `sysaux01.dbf`. Et l'enveloppe n'a rien envoyé à `syslog`, puisque RMAN n'a pas échoué. Le tableau de bord le confirme, et donne la durée :

{{step:ch15-tp-jobs}}

29 secondes dimanche dernier, 17 aujourd'hui, pour le même volume. Avec deux canaux au lieu d'un, on est presque deux fois plus rapide : les sections ont bien équilibré le travail.

**La restauration.** `PREVIEW` fait la liste de courses, et `SUMMARY` la rend lisible :

{{step:ch15-tp-preview}}

On reconnaît les quatre jeux de niveau 0 que nous venons de prendre, dont un de trois pièces et un de deux : ce sont les fichiers coupés en sections. Viennent ensuite les jeux de journaux archivés (`A` dans la colonne `LV`).

La surprise, c'est la première ligne : le jeu 93, étiqueté `BILAN_2026`. Que vient faire là une sauvegarde du 5 janvier ? Elle contient le fichier 6, celui du tablespace en lecture seule. Nos sauvegardes récentes l'ont toutes sauté, puisqu'il n'a pas changé. RMAN sait où trouver le dernier exemplaire, et va le chercher là où il est.

::: remember
Effacer « les vieilles sauvegardes » à la main, avec `rm`, aurait détruit le seul exemplaire utile de ce fichier. C'est pour cela qu'on laisse RMAN faire le ménage.
:::

**L'état des lieux.** Trois commandes :

{{step:ch15-tp-etat}}

Rien d'expiré, rien d'obsolète, et la liste des fichiers à sauvegarder est vide. Le Refuge peut dormir tranquille.

### Et maintenant ?

Prenez une seconde pour regarder le chemin parcouru. Au début de cette partie, une sauvegarde du Refuge, c'était une commande tapée à la main, dont le résultat restait sur le même disque que la base. Aujourd'hui :

| Ce qui est en place | Chapitre |
|---|---|
| Les sauvegardes sont rangées sur une autre machine | 6, 7 |
| Les journaux archivés sont sauvegardés, puis effacés | 8 |
| Ce qui n'a pas changé n'est pas sauvegardé deux fois | 9 |
| Un niveau 0 le dimanche, un niveau 1 les autres nuits | 11, 14 |
| Sept jours de retour en arrière garantis, le ménage fait seul | 12 |
| Les sauvegardes sont vérifiées | 13 |
| Tout tourne sans vous, et laisse une trace | 14 |
| Le niveau 0 est découpé et réparti sur deux canaux | 15 |

Il ne manque qu'une chose, et c'est la plus importante. Toutes ces sauvegardes, nous ne nous en sommes **jamais servis**. Dans la partie 3, nous allons casser la base du Refuge. Exprès, de toutes les façons possibles. Et la réparer à chaque fois.

::: summary
- Un **canal** est une session qui lit et écrit. **`CONFIGURE DEVICE TYPE DISK PARALLELISM n`** fixe le nombre de canaux que RMAN ouvre de lui-même.
- RMAN répartit les fichiers entre les canaux, du plus gros au plus petit. Chaque canal écrit ses propres jeux, et prend le suivant dès qu'il est libre.
- Une sauvegarde dure aussi longtemps que son canal le plus chargé : un seul gros fichier annule le bénéfice du parallélisme.
- **`SECTION SIZE`** coupe les gros fichiers en sections, que plusieurs canaux se partagent. Un fichier coupé donne **un jeu de plusieurs pièces**, inséparables.
- Dans les vues : `MULTI_SECTION` et `PIECES` dans **`V$BACKUP_SET`**, `SECTION_SIZE` (en blocs) dans **`V$BACKUP_DATAFILE`**, `PIECE#` dans **`V$BACKUP_PIECE`**.
- `RECID` suit l'ordre de **fin** des jeux, `SET_COUNT` l'ordre de **début**.
- **`V$SESSION_LONGOPS`** montre l'avancement d'une sauvegarde (`SOFAR`, `TOTALWORK`, `TIME_REMAINING`), et `V$SESSION.CLIENT_INFO` relie une session à son canal.
- Un canal qui ne peut pas écrire est désactivé, et son travail est repris par un autre : cherchez `disabled` dans les journaux.
- **`RATE`** ralentit volontairement un canal, pour laisser respirer la base.
- Plus de canaux ne veut pas dire plus vite : on ajoute, on **mesure**, on s'arrête quand la durée ne baisse plus.
:::
