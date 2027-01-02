## TP : le samedi noir

« Un secours qu'on n'a pas essayé n'est pas un secours. » Vous l'avez écrit vous-même sur le tableau blanc, et Adèle l'a lu.

Mardi, jour de fermeture. Le musée est vide, et vous avez la permission de tout débrancher. Trois pannes, l'une après l'autre. Pour chacune, avant de taper, **écrivez ce que vous attendez**.

Le point de départ :

{{step:ch40-avant}}

La deuxième étape, `10.1.100.2`, nous dit que le musée sort par `R-ORVALLE`. (La liste `ENTREE-INTERNET` rend muettes les étapes suivantes, c'est pourquoi nous nous arrêtons là.)

### Première panne : elle est chez l'opérateur

C'est la plus sournoise. Notre câble est intact, c'est *derrière* le premier opérateur que tout s'effondre. Sur son routeur :

{{step:ch40-loin}}

Chez nous, cinq secondes plus tard :

{{step:ch40-loin-etat}}

Tout est vert. L'interface est `up`, HSRP ne bronche pas, et le `track` du chapitre 16 ne voit rien : il ne surveille que **notre** bout de câble. Avec la route par défaut d'autrefois, le musée serait en train d'envoyer ses paquets dans un trou. Mais aujourd'hui :

{{step:ch40-loin-route}}

L'opérateur nous a dit « je ne sais plus aller là », et `R-ORVALLE` a aussitôt pris l'autre chemin, `internal`, par son collègue. Ce que HSRP ne pouvait pas voir, BGP l'a raconté.

Alors, c'est gagné ?

{{step:ch40-loin-trop-tot}}

Non ! L'aller part bien. Et le retour ? Demandons au monde :

{{step:ch40-loin-monde}}

`R-MONDE` compte toujours le premier opérateur parmi ses voisins, et lui envoie nos réponses. Entre eux, il y a un commutateur, dont le voyant est resté vert. Il ne peut constater la mort de son voisin que par le **silence**. BGP laisse, par défaut, **180 secondes** de silence avant de conclure.

Comptez trois minutes, le temps d'un café.

{{step:ch40-loin-verif}}

Étape 2, `R-ORVALLE` ; étape 3, `R-SECOURS` ; et la *Gazette* répond. Personne n'a touché à rien.

{{step:ch40-loin-repare}}

::: remember
Une bascule a **deux** sens. L'aller dépend de nous, le retour dépend des autres. On mesure toujours avec une vraie conversation, jamais avec une table de routage.
:::

### Réduire le silence

Les 180 secondes entre les deux opérateurs ne sont pas à nous. Celles entre **nous** et eux, si. Notre câble traverse lui aussi un commutateur, `SW-OPERATEUR` : si la pelleteuse revient, l'opérateur mettra trois minutes à s'apercevoir de notre absence. On raccourcit : un bonjour toutes les 10 secondes, et 30 secondes de silence au plus.

{{step:ch40-minuteries-orvalle}}

{{step:ch40-minuteries-secours}}

Les deux voisins retiennent la plus petite des deux valeurs, et ils la négocient en ouvrant la session. Il faut donc, cette fois, la rouvrir pour de bon. C'est mardi, profitons-en :

{{step:ch40-relancer-orvalle}}

{{step:ch40-relancer-secours}}

Quelques minutes plus tard, deux nombres dans la dernière colonne, les deux voisins sont revenus :

{{step:ch40-relance}}

::: info
On peut descendre bien en dessous de la seconde avec **BFD**, un protocole dont c'est le seul métier : se dire bonjour très vite. Beaucoup d'opérateurs le proposent. Demandez-le à la signature du contrat.
:::

### Deuxième panne : la pelleteuse

{{step:ch40-pelleteuse}}

{{step:ch40-pelleteuse-verif}}

Quarante-cinq secondes, et cela répond. Deux mécanismes ont travaillé ensemble. À l'intérieur, le `track` a fait entrer la doublure en scène : l'étape 2 est `10.1.100.3`. À l'extérieur, le monde a changé de chemin :

{{step:ch40-pelleteuse-monde}}

Voilà `64502 64500 64500 64500`, le chemin que nous avions rallongé exprès. Il est long, il n'est pas beau, et il est le seul. C'est exactement ce que l'on demande à un secours.

{{step:ch40-pelleteuse-repare}}

### Troisième panne : à vous

Cette fois, c'est `R-ORVALLE` qui perd son câble **intérieur**, celui qui va vers `SW-COEUR`.

{{step:ch40-cable}}

On attend quarante-cinq secondes, sûr de soi :

{{step:ch40-cable-verif}}

Attendez une heure si vous voulez : cela ne reviendra pas.

Votre mission : trouver pourquoi, réparer **sans rebrancher le câble**, et prouver. Posez-vous les questions dans l'ordre. Qui est en scène ? Le paquet sort-il ? Sous quelle adresse ? Et par où revient la réponse ?

À vous. La correction commence juste en dessous.

### Correction

{{step:ch40-piste-secours}}

La doublure est en scène, elle a une route vers la *Gazette* par son opérateur, et son carnet de NAT montre bien notre demande, sortie sous le nom de `192.0.2.2`. L'aller est parfait. Suivons la réponse :

{{step:ch40-piste-monde}}

Le monde l'envoie à `198.18.0.1`, le **premier** opérateur, qui la remet à `R-ORVALLE`. Et `R-ORVALLE`, qu'en fait-il ?

{{step:ch40-piste-orvalle}}

`directly connected, via Null0`. À la poubelle.

Tout s'explique. `R-ORVALLE` a perdu le musée, mais pas son opérateur. Il continue donc de proclamer au monde « `192.0.2.0/24`, c'est chez moi ! », parce que nous lui avons écrit une route vers `Null0` qui, elle, ne tombe jamais en panne. Il attire tout notre courrier, et il le brûle.

C'est l'angle mort du chapitre 16, mais retourné : là-bas, le titulaire gardait la scène alors qu'il avait perdu le dehors. Ici, il garde l'adresse alors qu'il a perdu le dedans.

Le remède est du même bois : n'affirmer « c'est chez moi » que **tant que c'est vrai**. On accroche la route à l'état du câble intérieur, sur les deux routeurs, car la panne peut frapper l'un comme l'autre :

{{step:ch40-remede-orvalle}}

{{step:ch40-remede-secours}}

Câble coupé, l'objet 2 est `down`, la route vers `Null0` disparaît, BGP n'a plus rien à annoncer et retire son annonce. Le monde n'a plus qu'un seul chemin :

{{step:ch40-cable-apres}}

On rebranche, on laisse quatre minutes aux routeurs pour se retrouver (un voisin perdu n'est rappelé que toutes les deux minutes), et on vérifie que tout reprend sa place :

{{step:ch40-cable-repare}}

{{step:ch40-retour}}

::: remember
Une annonce est une **promesse** : « envoyez-moi ces paquets, je m'en occupe ». Un routeur qui ne peut plus la tenir doit se taire.
:::

### On relit et on enregistre

{{step:ch40-config}}

Vingt lignes, et chacune a une raison que vous savez dire à voix haute. Le mot de passe n'apparaît pas en clair : c'est `service password-encryption`, du chapitre 4. (Le type 7 se défait en une seconde, souvenez-vous. Il protège d'un regard par-dessus l'épaule, pas d'un fichier volé.)

{{step:ch40-sauver-r-orvalle}}

{{step:ch40-sauver-r-secours}}

### Point de contrôle

Votre laboratoire est maintenant dans l'état de `labs/06-fin-partie-5.json`.

Le samedi suivant, à onze heures, une équipe de la voirie a rouvert le trottoir pour finir le travail. Nour a vendu deux cent douze billets. Elle a appris la coupure le lundi, dans la *Gazette*.

### En résumé

- HSRP voit notre câble ; BGP voit ce qu'il y a derrière. Il faut les deux.
- Une panne franche bascule vite ; un **silence** attend la minuterie, 180 secondes par défaut. `neighbor … timers 10 30` la raccourcit.
- Tester l'aller **et** le retour, avec une vraie conversation.
- Une route vers `Null0` ne meurt jamais : on l'accroche à un `track` pour cesser d'annoncer ce que l'on ne sait plus servir.
