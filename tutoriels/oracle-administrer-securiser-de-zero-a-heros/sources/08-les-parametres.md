## Les paramètres d'initialisation

Bienvenue dans la deuxième partie ! Vous savez maintenant ce qu'est une base, comment lui parler et comment la réveiller le matin. Il est temps d'en prendre soin tous les jours : régler, agrandir, surveiller, réparer, automatiser.

::: info
Cette partie repart d'une base neuve. Dans le simulateur, importez `labs/chapitre-08.json` avant de commencer : vous retrouverez l'hôtel tel qu'il était au premier jour, avec ses défauts. Les parties 1 et 2 ne dépendent pas l'une de l'autre, et vous pouvez donc suivre celle-ci même si vous avez tout cassé dans la précédente. (Bravo, d'ailleurs. C'est comme ça qu'on apprend.)
:::

Commençons par les réglages. Mme Sapin a acheté un nouveau logiciel de caisse. L'installateur, un monsieur pressé avec une mallette, a laissé un mot sur le comptoir : « Pour que ça marche, il faut mettre `open_cursors` à 500 et `processes` à 400. » Puis il est parti. À vous de jouer !

### Le tableau électrique de l'hôtel

Au fond du couloir, derrière la porte « Privé », l'hôtel a un tableau électrique : des dizaines d'interrupteurs et de molettes, chacun avec une petite étiquette. Le chauffage du deuxième étage, l'éclairage du hall, la puissance maximale de l'ascenseur…

Oracle a le sien. Chaque molette s'appelle un **paramètre d'initialisation** : un nom, une valeur, et un effet sur toute l'instance. « Combien de mémoire ai-je le droit de prendre ? », « Combien de personnes peuvent se connecter en même temps ? », « Où sont rangés mes fichiers de contrôle ? » : autant de questions auxquelles l'instance doit savoir répondre avant même de se lever.

SQL\*Plus a une commande pour lire les étiquettes :

{{step:ch8-show}}

Nous voulions `processes`, et nous en avons eu sept ! C'est normal : `SHOW PARAMETER` ne cherche pas un nom exact, il montre tous les paramètres dont le nom **contient** ce que vous avez tapé. Celui qui nous intéresse est le dernier : 300. C'est le nombre maximal de processus qui peuvent travailler pour la base en même temps. Comme chaque utilisateur connecté en consomme un, on peut le lire comme « le nombre de places assises dans la salle ».

Cette recherche approximative est bien pratique quand on ne se souvient que d'un morceau du nom :

{{step:ch8-show-morceau}}

Tout ce qui touche à la SGA, notre plan de travail du chapitre 3. La colonne `TYPE` dit ce que le paramètre accepte : un nombre entier, un texte, un vrai/faux (`boolean`), ou une taille (`big integer`), que l'on peut écrire avec une unité, comme `512M`.

### Tout ce que la vue raconte en plus

`SHOW PARAMETER` est un raccourci. Derrière, il y a une vue, `V$PARAMETER`, et elle en sait beaucoup plus :

{{step:ch8-vparameter}}

Deux colonnes nouvelles :

- `DESCRIPTION` : la petite étiquette sous la molette. Prenez le réflexe de la lire avant de tourner quoi que ce soit ;
- `ISDEFAULT` : `TRUE` si personne n'a jamais touché au réglage, `FALSE` si quelqu'un a écrit une valeur.

Cette seconde colonne est une mine d'or quand vous arrivez dans une base que vous ne connaissez pas. Il existe des centaines de paramètres, mais seuls quelques-uns ont été réglés à la main. Autant ne regarder que ceux-là :

{{step:ch8-ecrits}}

En une requête, vous avez la personnalité de cette base : son nom, sa taille de bloc, sa mémoire, l'emplacement de ses fichiers. Tout le reste est à sa valeur d'usine.

::: remember
Devant une base inconnue, `SELECT name, value FROM v$parameter WHERE isdefault = 'FALSE'` est l'une des premières questions à poser.
:::

### Où sont rangés ces réglages ?

Si les paramètres vivaient seulement en mémoire, ils disparaîtraient à chaque arrêt. Il leur faut donc un fichier, et Oracle le lit au tout début du démarrage, à l'étape `NOMOUNT`, avant même de savoir où sont les données. Voici son nom :

{{step:ch8-spfile}}

Le chemin est coupé en deux par SQL\*Plus parce qu'il est trop long, mais on reconnaît le répertoire `dbs` d'`ORACLE_HOME`. Allons voir :

{{step:ch8-dbs}}

`spfileORCL.ora` : *server parameter file*, « fichier de paramètres du serveur ». On l'appelle le **SPFILE**. (Son voisin, `orapwORCL`, contient les mots de passe d'administration. Nous nous occuperons de lui au chapitre 28.)

::: warning
Le SPFILE est un fichier **binaire**. Il a l'air presque lisible quand on l'ouvre, et la tentation est grande de corriger une valeur avec un éditeur de texte. Ne le faites jamais : vous abîmeriez son format, et la base refuserait de démarrer. Il se modifie uniquement depuis la base, avec `ALTER SYSTEM`.
:::

::: question
Alors comment je fais si je veux le lire tranquillement, ou en garder une copie ?
:::

On demande à Oracle d'en écrire une version en texte. Elle porte un nom elle aussi : le **PFILE** (*parameter file*), l'ancêtre du SPFILE.

{{step:ch8-creer-pfile}}

{{step:ch8-lire-pfile}}

Et là, tout s'éclaire. Une ligne par paramètre, `nom=valeur`. L'étoile devant le point signifie « pour toutes les instances » : une même base peut être servie par plusieurs instances à la fois, chacune avec ses réglages. La nôtre n'en a qu'une, l'étoile suffit.

Et les lignes du haut, celles qui commencent par `ORCL.__` avec deux tirets bas ? Ce sont des notes qu'Oracle s'écrit à lui-même : la répartition de la mémoire qu'il a trouvée la plus confortable, pour repartir du même pied au prochain démarrage. On n'y touche pas.

| | SPFILE | PFILE |
|---|--------|-------|
| Format | binaire | texte |
| Se modifie | depuis la base, avec `ALTER SYSTEM` | avec un éditeur de texte |
| Utilisé au démarrage | oui, automatiquement | seulement si on le demande, ou s'il n'y a pas de SPFILE |
| Sert surtout à | la vie de tous les jours | lire, garder une copie, réparer |

Gardez ce tableau dans un coin de votre tête. À la fin du chapitre, le PFILE va nous sauver la mise.

### Des molettes de deux sortes

Certains réglages se changent en plein service. D'autres exigent de couper le courant : on n'agrandit pas la cage d'ascenseur pendant que les clients sont dedans. Oracle fait la même distinction :

- un paramètre **dynamique** se modifie pendant que la base tourne ;
- un paramètre **statique** ne sera pris en compte qu'au prochain démarrage.

La colonne `ISSYS_MODIFIABLE` dit dans quelle famille on se trouve :

{{step:ch8-modifiable}}

`IMMEDIATE` : dynamique, le changement s'applique tout de suite. `FALSE` : pas modifiable à chaud au niveau du système. C'est le cas de `processes`, et l'installateur pressé ne l'avait pas précisé.

L'autre colonne, `ISSES_MODIFIABLE`, répond à une question différente : une session peut-elle changer ce réglage **pour elle seule** ? Oui pour `nls_date_format`, le format des dates. Nous y reviendrons.

### ALTER SYSTEM et ses trois portées

Commençons par le plus facile, `open_cursors`. Il est dynamique :

{{step:ch8-both}}

C'est fait. `ALTER SYSTEM SET` suivi du nom et de la valeur, et deux compléments :

- `COMMENT` laisse un mot pour celui qui passera après vous. Dans six mois, ce sera vous, et vous aurez oublié ;
- `SCOPE` (« la portée ») dit **où** écrire la nouvelle valeur.

Il y a en effet deux endroits possibles : la mémoire de l'instance, et le SPFILE sur le disque. D'où trois portées :

| `SCOPE =` | En mémoire, tout de suite | Dans le SPFILE, pour les prochains démarrages |
|-----------|:---:|:---:|
| `MEMORY` | oui | non |
| `SPFILE` | non | oui |
| `BOTH` | oui | oui |

Si vous ne précisez rien, et que la base a démarré avec un SPFILE, c'est `BOTH`.

`MEMORY`, c'est l'essai : on tourne la molette, on observe, et si le résultat est mauvais, un redémarrage efface tout. Essayons avec `job_queue_processes`, qui limite le nombre de travaux programmés pouvant tourner en même temps (nous en ferons au chapitre 15) :

{{step:ch8-memory}}

La base a donc maintenant deux versions de la vérité : celle de la mémoire et celle du fichier. Pour voir la seconde, il existe une vue jumelle, `V$SPPARAMETER`, avec un `SP` comme « SPFILE ». Mettons-les côte à côte :

{{step:ch8-deux-verites}}

`open_cursors` vaut 500 des deux côtés : c'était `BOTH`. `job_queue_processes` vaut 20 en mémoire, mais la case du fichier est vide. Personne n'y a rien écrit, et au prochain démarrage il reprendra sa valeur d'usine.

::: remember
`V$PARAMETER` montre ce qui est vrai **maintenant**. `V$SPPARAMETER` montre ce qui est écrit pour **le prochain démarrage**. Quand les deux diffèrent, il y a soit un essai en cours, soit un redémarrage en attente, soit une mauvaise surprise qui se prépare.
:::

### Le cas des paramètres statiques

Passons à la seconde demande du mot :

{{step:ch8-statique-refus}}

`ORA-02095` : ce paramètre ne peut pas être modifié. Sous-entendu : pas à chaud. Oracle réserve de la place en mémoire pour ses processus au démarrage, et ne sait pas pousser les murs en cours de route.

La solution est d'écrire seulement dans le fichier :

{{step:ch8-statique-spfile}}

`System altered.`, mais `processes` vaut toujours 300 ! Ce n'est pas un bogue : nous avons modifié le futur, pas le présent. Il faut redémarrer. Prévenez la réception, attendez une heure creuse, puis :

{{step:ch8-redemarrer}}

Regardez bien les trois valeurs qui nous intéressent :

- `processes` est passé à 400 : le SPFILE a été relu ;
- `open_cursors` est resté à 500 : `BOTH` l'avait écrit dans le fichier ;
- `job_queue_processes`, affiché au passage avec les autres `processes`, a oublié notre 20 : `MEMORY` ne survit pas à un arrêt.

L'installateur peut revenir, sa caisse marchera.

### Régler seulement chez soi

Tout ce que fait `ALTER SYSTEM` concerne l'hôtel entier. Mais certains goûts sont personnels : à la réception, Karim aime les dates à la française, alors que le reste du monde s'accommode de `28-DEC-26`. Pour ne changer que **sa** session, on utilise `ALTER SESSION` :

{{step:ch8-session}}

La même instruction, `SELECT SYSDATE`, s'affiche maintenant avec le jour, le mois, l'année et l'heure. Ouvrons une autre session :

{{step:ch8-session-suivante}}

Retour au format d'origine. `ALTER SESSION`, c'est la lampe de chevet : elle n'éclaire que votre chambre, et elle s'éteint quand vous partez.

### Oracle surveille vos doigts

Que se passe-t-il si l'on tape n'importe quoi ? Prenons `cursor_sharing`, qui n'accepte que quelques mots précis :

{{step:ch8-valeur-interdite}}

Refusé, et le message donne gentiment la liste des valeurs admises. Cette liste se consulte aussi à froid, dans `V$PARAMETER_VALID_VALUES` :

{{step:ch8-valeurs-permises}}

La valeur par défaut est celle dont `ISDEFAULT` vaut `TRUE`, ici `EXACT`. Laissons-la où elle est.

Et pour annuler un réglage ? Il ne s'agit pas de remettre l'ancienne valeur, mais d'**effacer la ligne** du fichier, pour que la valeur d'usine reprenne ses droits. C'est `RESET` :

{{step:ch8-reset}}

`ISSPECIFIED` vaut `FALSE` : plus rien n'est écrit pour `open_cursors` dans le SPFILE. La mémoire, elle, garde 500 jusqu'au prochain arrêt.

### Le jour où la base refuse de démarrer

Il est temps de faire une grosse bêtise. Elle arrive à tout le monde une fois, autant que ce soit ici.

Vous avez lu sur un forum que « plus de mémoire, c'est plus rapide ». Vous fixez donc un plafond d'un gigaoctet (`sga_max_size`), puis, distrait, vous en demandez huit (`sga_target`) :

{{step:ch8-gaffe}}

Oracle a dit `System altered.` deux fois sans broncher, car `SCOPE = SPFILE` se contente d'écrire. C'est au démarrage qu'il relit tout, et qu'il s'étrangle : `ORA-00823`, la cible demandée dépasse le maximum autorisé. Puis `ORA-01078`, « échec du traitement des paramètres système ».

::: question
Mais… pour corriger, il me faut `ALTER SYSTEM`. Et pour `ALTER SYSTEM`, il me faut une base qui tourne. Et elle ne tourne pas ! Je suis coincé ?
:::

C'est exactement la situation où l'on a envie d'aller prendre l'air. Et c'est là que le PFILE entre en scène. Car `CREATE PFILE` a un super-pouvoir : il fonctionne **même quand l'instance est arrêtée**. Il lui suffit que vous soyez connecté en tant que `SYSDBA`.

Première étape, transformer le SPFILE fautif en texte :

{{step:ch8-reparer-pfile}}

Deuxième étape, corriger le texte. Un éditeur ferait l'affaire ; nous utilisons `sed`, qui supprime la ligne du maximum et remet la cible à 512 Mo :

{{step:ch8-corriger}}

Troisième étape, refaire un SPFILE propre à partir du texte corrigé, et démarrer :

{{step:ch8-remonter-spfile}}

`Database opened.` Vous pouvez recommencer à respirer.

::: remember
La réparation tient en trois mots : **PFILE, corriger, SPFILE**. `CREATE PFILE FROM SPFILE`, on modifie le texte, `CREATE SPFILE FROM PFILE`. Prenez aussi l'habitude de créer un PFILE **avant** toute modification risquée : c'est la photo du tableau électrique avant de toucher aux fils.
:::

### À vous de jouer

La réception fait parfois des erreurs de saisie et s'en aperçoit une heure plus tard. Vous avez entendu dire qu'Oracle pouvait montrer les données telles qu'elles étaient « il y a un moment », à condition de conserver assez longtemps les anciennes versions. La durée visée se règle avec le paramètre `undo_retention`, en secondes. (Nous verrons comment cela fonctionne au chapitre 11.)

1. Quelle est la valeur actuelle ? Peut-on la changer sans redémarrer ?
2. Portez-la à une heure, dès maintenant et pour toujours, en laissant un commentaire.
3. Prouvez que le changement et son commentaire sont bien dans le SPFILE.

#### Correction

Une seule vue répond à la première question :

{{step:ch8-tp-lire}}

900 secondes, soit un quart d'heure, et `IMMEDIATE` : c'est un paramètre dynamique. Une heure fait 3600 secondes, et « maintenant et pour toujours » se traduit par `BOTH` :

{{step:ch8-tp-changer}}

Le fichier se vérifie dans `V$SPPARAMETER`, dont la colonne `UPDATE_COMMENT` garde votre mot :

{{step:ch8-tp-verifier}}

### En résumé

- Les **paramètres d'initialisation** règlent le comportement de toute l'instance. `SHOW PARAMETER morceau_du_nom` les affiche.
- Ils sont rangés dans le **SPFILE**, un fichier binaire que l'on ne modifie jamais à la main. Le **PFILE** est sa version texte.
- `ALTER SYSTEM SET nom = valeur SCOPE = MEMORY | SPFILE | BOTH` : pour l'instant, pour plus tard, ou les deux.
- Un paramètre **statique** (`ORA-02095`) s'écrit avec `SCOPE = SPFILE`, puis on redémarre.
- `ALTER SESSION SET` ne change que votre session ; `ALTER SYSTEM RESET` efface un réglage du SPFILE.
- La base ne démarre plus à cause d'un mauvais réglage ? PFILE, corriger, SPFILE.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| la valeur en vigueur, sa description, si elle est modifiable à chaud | `V$PARAMETER` |
| ce qui est écrit pour le prochain démarrage | `V$SPPARAMETER` |
| les valeurs acceptées par un paramètre à choix | `V$PARAMETER_VALID_VALUES` |
