# Partie 5 : Faire parler les journaux {.part}

::: part-intro
Le placard est plein, bien rangé, fermé à clé, et l'inspectrice est repartie contente. Il ne manque qu'une chose : quelqu'un qui le lise. Dans cette dernière partie, nous allons poser des questions à nos journaux. Chercher une ligne parmi des milliers, compter pour comprendre, être prévenu quand il faut l'être, puis mener une enquête du premier indice jusqu'au coupable.
:::

## Chercher et compter

Le téléphone sonne à la Brûlerie. C'est M. Fabre, un bon client : « J'ai payé la commande 1206 l'autre soir, et je n'ai toujours pas mon café ! »

Le patron se tourne vers vous. A-t-elle été payée, oui ou non ? Hier encore, on aurait fouillé la boîte à tickets. Aujourd'hui, la réponse dort dans un fichier de `SRV-LOGS`. Il reste à savoir lequel, et à quelle ligne.

### Chercher un mot

Vous connaissez `grep` depuis le chapitre 3. L'option `-r` (*recursive*) lui fait visiter tous les dossiers :

{{step:ch23-cherche}}

Rien du tout.

::: question
La commande n'a donc jamais été payée ?
:::

Doucement ! Souvenez-vous du chapitre 21 : chaque nuit, logrotate tourne la page et **compresse** les anciennes. Or `grep` cherche des lettres, et un fichier compressé n'en contient plus aucune de lisible. Il a pourtant un frère jumeau, `zgrep`, qui décompresse à la volée :

{{step:ch23-zcherche}}

La voilà, avec son jour, son heure et sa machine. M. Fabre a raison, et son café part ce matin.

L'étoile finale de `messages.log*` compte autant que le `z` : elle ramasse le journal du jour **et** tous les anciens. `zgrep` lit les deux sortes de fichiers, compressés ou non. Prenez l'habitude de l'utiliser à chaque fois.

::: warning
« Je n'ai rien trouvé » ne veut pas dire « il ne s'est rien passé ». Avant de conclure, demandez-vous toujours **où** vous avez cherché.
:::

La preuve : quelque chose manque ici, l'avez-vous remarqué ? La boutique numérote ses commandes une par une, et notre motif `120` devrait aussi ramasser la 1205. Où est-elle ? Interrogeons la boutique :

{{step:ch23-temoin}}

Elle y est bien. C'est elle que notre collecteur avait perdue, le soir du disque plein. Un trou dans le collecteur se comble avec le journal de la machine : raison de plus pour garder les deux.

### Chercher un moment

La matinée commence bien. Trois commandes passent :

{{step:ch23-matinee}}

Puis, quarante minutes plus tard, cela se gâte :

{{step:ch23-panne}}

Le patron passe la tête par la porte : « Ça ne marche plus ! » Quoi donc ? « Je ne sais pas, *ça*. Depuis dix minutes. »

Impossible de chercher un mot : nous n'en avons pas. En revanche, nous avons une **heure**. Et c'est là que notre format de date va nous récompenser. Écrite de l'année à la seconde, une date ISO a une propriété merveilleuse : ranger les textes par ordre alphabétique, c'est les ranger par ordre chronologique. Il suffit donc de comparer des lettres.

`date` sait fabriquer la borne qu'il nous faut, `%F` pour la date et `%R` pour l'heure et les minutes :

{{step:ch23-date}}

Il reste à demander les lignes dont le premier mot est plus grand que cette borne. Ce travail revient à `awk`.

::: info
`awk` lit un fichier ligne par ligne et découpe chacune en mots. `$1` est le premier mot, `$2` le deuxième, et ainsi de suite. On lui écrit `condition { action }` : si la condition est vraie, il fait l'action. Sans action, il affiche la ligne. Et `-v` lui transmet une valeur venue du shell.
:::

{{step:ch23-moment}}

Toutes les machines sont là, mélangées et dans l'ordre. « Ça », c'était la banque.

### Chercher autour

Trouver l'erreur, c'est bien. Savoir ce qui l'a précédée, c'est mieux, car la cause est rarement sur la même ligne. `-B` (*before*) et `-A` (*after*) montrent les lignes voisines :

{{step:ch23-autour}}

L'histoire se lit d'elle-même : la banque ralentit, une commande est refusée, la suivante passe. Une panne brève, et qui ne vient pas de chez nous.

### Compter

Une ligne raconte un événement. Mille lignes racontent autre chose, à condition de les compter. Combien de messages de chaque gravité avons-nous reçus ? La gravité est le troisième mot de nos lignes :

{{step:ch23-colonnes}}

Le petit programme d'`awk` mérite une explication. `n` est un carnet de comptes : à chaque ligne, on ajoute 1 à la page qui porte le nom de la gravité. `END` désigne ce qu'il faut faire une fois tout lu, ici afficher chaque page. Quant à `zcat -f`, il affiche les fichiers, compressés ou non. Enfin, `sort -rn` classe les nombres, du plus grand au plus petit.

::: question
Très bien, mais depuis quand une gravité s'appelle-t-elle `{{var:ODDHOUR}}` ?
:::

Bien vu. Ces lignes-là viennent du **tout début**, avant le chapitre 15, quand nos dates commençaient encore par le nom du mois. Dans ce vieux format, le troisième mot est une heure ! `awk` ne sait pas ce qu'il compte. Il compte ce qu'on lui montre.

Ne gardons que les lignes qui commencent par une année :

{{step:ch23-gravites}}

::: remember
Un compte n'est juste que si toutes les lignes ont la même forme. Regardez toujours le résultat avec méfiance : un intrus dans la liste trahit des lignes que vous aviez oubliées.
:::

### Dessiner l'activité

Un nombre, c'est froid. Un dessin se lit d'un coup d'œil. Les treize premiers caractères d'une ligne donnent la date et l'heure, sans les minutes : `cut -c1-13` les découpe, `uniq -c` compte les répétitions, et `awk` trace un dièse pour cinq messages :

{{step:ch23-heures}}

Pas besoin d'un logiciel hors de prix pour voir à quoi ressemble la nuit d'une brûlerie. Pour une période plus longue, on ne lit plus les dièses un par un : demandons à la machine quelle heure bat tous les records, et qui parlait à ce moment-là :

{{step:ch23-pointe}}

La question « que s'est-il passé ? » vient de devenir « pourquoi ce programme-là, à cette heure-là ? ». Elle est bien plus facile.

::: info
`uniq` ne remarque les répétitions que si elles se **suivent**. C'est pour cela qu'on trie d'abord, avec `sort`. Le trio `sort | uniq -c | sort -rn` répond à presque toutes les questions qui commencent par « qui, le plus souvent ? ».
:::

### Le patron veut des chiffres

« Et la boutique en ligne, elle a du succès ? » Rappelez-vous le chapitre 16 : `boutique.log` reçoit toutes les visites. Promenons-nous un peu sur le site depuis `PC-ADMIN` :

{{step:ch23-visiteurs}}

Et au même moment, à la comptabilité, on regarde quatre fois la page d'accueil :

{{step:ch23-comptable}}

Sept visites d'un côté, quatre de l'autre. Comptons par adresse :

{{step:ch23-visites}}

La comptabilité n'a droit qu'à **une** visite. Où sont passées les trois autres ?

Cherchons du côté de l'expéditeur. Le fichier `/etc/rsyslog.conf` de `SRV-WEB` contient, depuis toujours, une ligne à laquelle nous n'avions pas prêté attention. Regardons-la, puis changeons-la :

{{step:ch23-sans-resume}}

`$RepeatedMsgReduction on` signifie : « si le même message arrive plusieurs fois de suite, n'écris que le premier, et dis-moi combien il y en a eu ». Où est ce « combien » ? rsyslog l'écrit dès que la série se termine. Notre redémarrage vient justement de la terminer :

{{step:ch23-resume}}

Les voilà, les trois visites, sur une seule ligne. Pour un programme qui rabâche une plainte, c'est une excellente idée. Pour compter des visiteurs, c'est une catastrophe : une ligne n'est plus une visite. Vérifions que, désormais, chacune a la sienne :

{{step:ch23-comptable-bis}}

{{step:ch23-visites-bis}}

Quatre sur quatre. Le patron peut avoir ses chiffres. D'abord, les pages demandées qui n'existent pas. Dans le journal de nginx, le neuvième mot est la réponse du serveur, et le septième la page. La réponse **404** signifie « introuvable » :

{{step:ch23-perdues}}

Trois visiteurs voulaient connaître les prix, et ils sont tombés sur une porte fermée ! Voilà une information qui vaut de l'argent. Et en proportion ? `NR` contient le nombre de lignes lues. Nous écartons la ligne `message repeated`, qui n'a pas la même forme que les autres :

{{step:ch23-parts}}

Une visite sur trois finit dans le mur. Le patron note : « page des prix, *cette semaine* ».

### Laisser compter le tableur

`awk` compte les mots selon leur place. C'est commode, mais fragile : nous venons de le voir deux fois. Au chapitre 15, nous avions préparé un modèle nommé `EnJson`, où chaque valeur porte son nom, en promettant qu'il servirait un jour. Ce jour est arrivé. Ajoutons aux machines une copie en JSON :

{{step:ch23-json}}

Un nouveau fichier qui grossit… vous savez ce qui l'attend. Inscrivons-le tout de suite chez logrotate :

{{step:ch23-json-rotation}}

Un peu d'animation, pour avoir de quoi lire :

{{step:ch23-json-web}}

{{step:ch23-json-admin}}

Le patron et la comptable travaillent sous Windows. Envoyons-leur le fichier :

{{step:ch23-json-envoi}}

::: info
Vous voyez passer quelques lignes `librelp error` ? Ce sont les machines qui racontent la petite coupure provoquée par notre redémarrage du collecteur. Elles ont attendu, puis renvoyé leurs messages : c'est exactement ce que nous leur avons appris au chapitre 19.
:::

::: error
Le mot de passe écrit dans la commande, c'est bon pour un laboratoire. Au travail, on utilise une clé SSH : une commande tapée reste dans l'historique, et cet historique est un fichier comme un autre.
:::

Sur `SRV-FICHIERS`, dans un PowerShell ouvert en administrateur, `ConvertFrom-Json` transforme chaque ligne en un objet dont on peut citer les champs :

{{step:ch23-ps-lire}}

Plus de « troisième mot ». Une gravité s'appelle `gravite`. PowerShell a même reconnu une date, qu'il affiche à l'américaine. Compter devient presque une phrase :

{{step:ch23-ps-compter}}

Et chercher aussi. Quels soucis sérieux notre programme a-t-il signalés ?

{{step:ch23-ps-filtrer}}

Il ne reste plus qu'à en faire un fichier que le tableur de la comptable saura ouvrir :

{{step:ch23-ps-csv}}

::: summary
- `zgrep mot */messages.log*` cherche partout, y compris dans les pages compressées. `grep` tout seul les ignore en silence.
- Des dates ISO se comparent comme des mots : `awk '$1 >= "2026-12-28T08"'` suffit à choisir un moment.
- `-B` et `-A` montrent ce qui s'est passé juste avant et juste après.
- `sort | uniq -c | sort -rn` classe les plus fréquents ; `awk '{ n[$3]++ } END { … }'` tient les comptes.
- `$RepeatedMsgReduction on` résume les répétitions. À couper là où l'on veut compter.
- En JSON, chaque valeur a un nom : PowerShell la lit sans se tromper de colonne.
- Un résultat étrange n'est pas un détail à cacher, c'est une question à poser.
:::

Nous savons maintenant interroger nos journaux. Encore faut-il y penser ! La fumée dans l'atelier de tout à l'heure, par exemple : le message est bien arrivé, il est classé `crit`, il est même dans un joli tableau. Pendant ce temps, dans l'atelier, personne n'est au courant. Et si, pour une fois, c'était le journal qui venait nous chercher ?
