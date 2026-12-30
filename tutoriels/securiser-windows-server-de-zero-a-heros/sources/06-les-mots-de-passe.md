## Les mots de passe

Le mot de passe est la serrure de chaque compte. Une serrure solide sur une porte en carton ne sert à rien, mais une porte blindée avec une serrure en plastique non plus. Dans ce chapitre, nous allons comprendre comment Windows garde les mots de passe, pourquoi les mots de passe faibles tombent en quelques secondes, et comment **imposer** de vrais mots de passe à tout le monde, y compris à ceux qui n'en ont pas envie.

### Où Windows range-t-il les mots de passe ?

Nulle part ! Du moins, pas en clair. Quand vous choisissez un mot de passe, Windows en calcule une **empreinte** (un *hash*), une sorte de résumé mathématique impossible à « remonter » : à partir de l'empreinte, on ne peut pas retrouver le mot de passe. C'est cette empreinte, appelée **hash NT**, qui est rangée dans la base SAM. Quand vous vous connectez, Windows calcule l'empreinte de ce que vous tapez et la compare à celle qu'il a gardée.

::: question
Si l'empreinte ne permet pas de retrouver le mot de passe, où est le problème ?
:::

Le problème, c'est qu'un attaquant n'a pas besoin de « remonter » l'empreinte : il lui suffit d'**essayer**. Il prend une liste de mots de passe probables (`123456`, `azerty`, `Soleil2024`, le nom de l'entreprise suivi d'une année…), calcule leur empreinte et compare. Un ordinateur ordinaire teste des **milliards** de mots de passe par seconde de cette manière, si l'attaquant a pu voler la base SAM. Et même sans la voler, il peut essayer, tout simplement, de se connecter.

### Une attaque en direct

Mettons-nous à la place du robot. Depuis `PC-PIRATE`, essayons quelques mots de passe très répandus sur le compte `paul` du partage de fichiers. Une petite boucle `bash` essaie chaque mot de passe de la liste et affiche celui qui fonctionne :

{{step:ch06-essais}}

Trois essais ont suffi. Un vrai robot en essaie des milliers, et rien, aujourd'hui, ne l'en empêche.

### La politique de mots de passe

Windows sait imposer des règles. Elles forment la **stratégie de comptes**, que l'on lit avec `net accounts` :

{{step:ch06-politique-avant}}

Chaque ligne est un réglage :

| Réglage | Valeur actuelle | Ce qu'il signifie |
|---------|-----------------|-------------------|
| `Minimum password age` | 0 jour | délai avant de pouvoir changer à nouveau son mot de passe |
| `Maximum password age` | 42 jours | au-delà, le mot de passe expire et doit être changé |
| `Minimum password length` | 0 | longueur minimale : **zéro**, donc un mot de passe vide est accepté |
| `Length of password history` | aucun | combien d'anciens mots de passe sont interdits de réutilisation |
| `Lockout threshold` | jamais | nombre d'échecs avant de **verrouiller** le compte |
| `Lockout duration` | 30 minutes | durée du verrouillage |
| `Lockout observation window` | 30 minutes | délai au bout duquel le compteur d'échecs revient à zéro |

Il manque une ligne, et pas la moindre : la **complexité**. Pour la voir, il faut un autre outil, `secedit`, qui exporte toute la **stratégie de sécurité locale** dans un fichier texte :

{{step:ch06-secedit-export}}

Le fichier est organisé en sections entre crochets. La section `[System Access]` reprend la stratégie de comptes de `net accounts`, plus quelques réglages : `PasswordComplexity = 0`. La complexité, activée par défaut sur un Windows Server, a été **désactivée**. Sans doute par l'administrateur précédent, agacé que Windows refuse `azerty` pour le compte de Paul…

### Ce qu'est un bon mot de passe

Ce qui rend un mot de passe difficile à trouver, c'est d'abord sa **longueur**. Chaque caractère ajouté multiplie le travail de l'attaquant. Un mot de passe de 8 caractères, même tordu (`P@ss1234`), tombe en quelques heures ; une **phrase de passe** de 20 caractères (`Le-chat-de-Marie-dort!`) résiste des siècles, et elle est bien plus facile à retenir.

La **complexité**, telle que Windows la définit, exige :

- au moins trois catégories de caractères parmi : majuscules, minuscules, chiffres, caractères spéciaux (`!`, `-`, `#`…) ;
- que le mot de passe ne contienne ni le **nom du compte**, ni un morceau de trois lettres ou plus du **nom complet** de la personne.

::: remember
La longueur protège plus que la complexité. La recommandation actuelle de l'ANSSI, l'agence française chargée de la sécurité informatique, comme du NIST, l'organisme américain qui publie les normes : des mots de passe **longs** (12 caractères au minimum, 14 et plus pour les administrateurs), **uniques** (jamais réutilisés ailleurs), et des **phrases de passe** plutôt que des mots tordus.
:::

### Imposer les règles

Réglons la stratégie de comptes. `net accounts` accepte chaque réglage sous la forme `/réglage:valeur` :

{{step:ch06-politique}}

Nous exigeons désormais 12 caractères au minimum, interdisons la réutilisation des 24 derniers mots de passe, et verrouillons un compte pendant 15 minutes après 5 échecs. La durée de vie maximale passe à 365 jours : changer de mot de passe tous les 42 jours pousse les utilisateurs à ajouter un chiffre au bout du précédent, ce qui n'apporte rien. Un mot de passe long, changé en cas de doute, vaut mieux.

Pour réactiver la complexité, on écrit un petit **modèle de sécurité** (un fichier `.inf` ne contenant que ce que l'on veut changer) et on l'applique avec `secedit /configure` :

{{step:ch06-complexite}}

Le paramètre `/db` désigne une base de travail de `secedit` (elle est créée si elle n'existe pas), `/cfg` le modèle à appliquer, et `/areas SECURITYPOLICY` limite l'application à la stratégie de sécurité.

### Vérifions que ça marche

Essayons de redonner à Paul un mot de passe faible :

{{step:ch06-refus}}

Refusé : dix caractères, c'est trop court. Même un mot de passe long contenant le nom de la personne est refusé, puisqu'il contient `Paul`. Une vraie phrase de passe, en revanche, passe sans difficulté. Profitons-en pour changer **tous** les mots de passe du serveur, à commencer par celui qui a causé la perte du cabinet :

{{step:ch06-changer}}

::: warning
Les mots de passe existants ne sont **pas** vérifiés quand on durcit la politique : Windows ne les connaît pas (il n'a que leur empreinte). C'est pour cela qu'il faut, après chaque durcissement, **changer** les mots de passe en place, ou obliger les utilisateurs à le faire à leur prochaine connexion.
:::

### Le verrouillage, en action

Retournons sur `PC-PIRATE` et rejouons le robot, cette fois sur le compte de Marie, avec cinq mauvais mots de passe… puis le bon :

{{step:ch06-verrouillage}}

Même avec le **bon** mot de passe, la sixième tentative échoue : le compte est verrouillé. Côté serveur, `net user` le montre, et le journal de sécurité a enregistré l'événement **4740**, « un compte a été verrouillé » :

{{step:ch06-verrouille}}

Le journal nous en dit même beaucoup sur l'attaquant. L'événement **4740** donne, dans *Caller Computer Name*, le nom de la machine d'où venaient les essais. L'événement **4625** (« échec d'ouverture de session ») est plus bavard encore. Sa partie *Subject* est vide (`S-1-0-0`, des tirets), car la demande vient du réseau et d'aucun compte du serveur. Mais *Failure Reason* explique pourquoi la porte est restée fermée (ici, `Account locked out.`, avec le code d'état `0xC0000234`), *Workstation Name* répète le nom de la machine et *Source Network Address* donne son adresse, `203.0.113.66`.

::: info
Le nom de machine est **déclaré** par le client : un attaquant peut appeler son PC `PC-COMPTA` pour brouiller les pistes. L'adresse source, elle, est celle d'où viennent réellement les paquets. En cas d'enquête, c'est elle qui compte.
:::

Nous apprendrons à exploiter ces événements dans la partie 6.

::: question
Mais alors, un attaquant peut bloquer tous mes comptes, juste en se trompant exprès ?
:::

Exactement. C'est pour cela que le verrouillage est **temporaire** (15 minutes ici) : il ralentit énormément l'attaquant (5 essais par quart d'heure, au lieu de milliers par seconde) sans transformer chaque erreur en appel au support. Au bout de 15 minutes, le compte se déverrouille tout seul :

{{step:ch06-deverrouille}}

En cas d'urgence, un administrateur peut aussi déverrouiller un compte immédiatement avec `net user marie /active:yes`. Mais la vraie solution contre l'attaquant est ailleurs : ne pas exposer le partage de fichiers à Internet. C'est le travail du pare-feu, au chapitre 16.

### À vous de jouer

**1. Le casting.** Cinq mots de passe se présentent pour un compte `cobaye`, dont le nom complet est « Paul Garnier ». La politique est celle que nous venons de poser : 12 caractères au moins, et la complexité.

- `Soleil-2024`
- `garnier-au-balcon-7`
- `vive-les-vacances`
- `12345678901234`
- `Trois-velos-dans-la-cour`

Un seul sera engagé. Lequel, et pourquoi les autres sont-ils recalés ? Répondez sur papier, puis faites passer l'audition à Windows. Un indice pour la frappe : `net user cobaye <mot de passe> /add /fullname:"Paul Garnier"` crée le compte d'un coup.

**2. « Je n'ai rien touché ! »** Marie appelle, un peu fâchée. Son compte est bloqué, et elle jure qu'elle n'a pas tapé une seule fois son mot de passe ce matin. Sur `SRV-SAUVEGARDE`, une petite copie nocturne écrite l'an passé vient justement de tourner :

{{step:ch06-exo-marie-bloquee}}

Marie dit-elle vrai ? Que s'est-il passé ? Prouvez-le avec le journal du serveur, puis rendez-lui son compte. Et réfléchissez : que faut-il réparer pour qu'elle ne rappelle pas demain ?

### Correction

**1. Le casting.** Voici le verdict, dans l'ordre :

{{step:ch06-exo-candidats}}

- `Soleil-2024` compte onze caractères. Un de moins que la barre, dommage ;
- `garnier-au-balcon-7` est long, mais contient `garnier`, un morceau du nom complet. Majuscule ou minuscule, Windows ne fait pas la différence ;
- `vive-les-vacances` n'a que deux catégories : des minuscules et un caractère spécial, le tiret. Il en faut trois ;
- `12345678901234` n'en a qu'une, et c'est l'un des premiers mots de passe qu'essaie un robot ;
- `Trois-velos-dans-la-cour` a une majuscule, des minuscules et des tirets : trois catégories, vingt-quatre caractères. Engagé !

Le piège était `vive-les-vacances`. Il est long, il a l'air sérieux, et il est refusé. Windows compte les catégories sans chercher à savoir si le mot de passe est bon. La dernière commande supprime le cobaye : un compte d'essai oublié est un compte `stagiaire` qui s'ignore.

**2. « Je n'ai rien touché ! »** Marie dit vrai. La copie nocturne se connecte avec `Compta2020`, l'**ancien** mot de passe, celui que nous avons changé dans ce chapitre. Elle insiste cinq fois, le compte se verrouille, et c'est Marie qui paie. Le journal du serveur désigne le coupable :

{{step:ch06-exo-enquete}}

`192.168.20.20`, c'est `SRV-SAUVEGARDE`. L'événement 4625 dit toujours **d'où** vient l'essai, et c'est la première chose à lire quand un compte se bloque « tout seul ».

L'erreur serait de s'arrêter au `net user marie /active:yes`. Marie travaillerait jusqu'à la prochaine nuit, et rappellerait. Le vrai remède est de corriger la copie nocturne ; mieux encore, de ne pas lui confier le mot de passe d'une personne. Nous ferons les choses proprement au chapitre 35, avec un compte réservé aux sauvegardes. Ici, l'essai n'a été lancé qu'une fois, à la main : il ne reste rien à réparer sur `SRV-SAUVEGARDE`.

::: summary
- Windows ne garde pas les mots de passe, mais leur **empreinte** (hash NT) ; un attaquant procède par **essais**, en ligne ou hors ligne.
- `net accounts` lit et règle la **stratégie de comptes** : longueur minimale, durée de vie, historique, **verrouillage**.
- `secedit /export` exporte la **stratégie de sécurité locale** dans un modèle `.inf` ; `secedit /configure` applique un modèle.
- La **complexité** (`PasswordComplexity`) exige trois catégories de caractères, et interdit le nom du compte et les morceaux du nom complet.
- La **longueur** protège plus que la complexité : on préfère les **phrases de passe** de 12 caractères ou plus.
- Durcir la politique ne vérifie pas les mots de passe existants : il faut les **changer**.
- Le **verrouillage** temporaire (5 échecs, 15 minutes) ralentit les attaques par essais ; il laisse une trace dans le journal (4625, 4740).
:::
