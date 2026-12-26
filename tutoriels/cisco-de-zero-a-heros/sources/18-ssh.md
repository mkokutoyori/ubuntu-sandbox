# Partie 3 : Administrer {.part}

::: part-intro
Le réseau est construit, et il tourne. Mais personne ne sait qui l'a cassé hier, les horloges racontent chacune leur histoire, et pour changer une virgule il faut descendre au local technique. Bâtir demande de l'adresse ; administrer demande de la méthode.
:::

## Administrer sans descendre : SSH

Firmin vous a compté : hier, vous êtes descendu onze fois au local technique. « Vous allez user l'escalier », a-t-il conclu.

Il a raison. Chaque équipement a maintenant une adresse dans le VLAN 99. Il ne lui manque qu'une porte.

### La porte en verre

La porte la plus ancienne s'appelle **Telnet**. Elle s'ouvre en trois lignes, et des milliers d'équipements l'utilisent encore. Montons-la une dernière fois, pour voir. (On vient de rouvrir le laboratoire : `enable` d'abord, comme toujours.)

{{step:ch18-telnet-ouvrir}}

`line vty 0 4` désigne les **lignes virtuelles**, cinq portes numérotées de 0 à 4 par lesquelles on entre par le réseau. Elles sont à la console ce que le téléphone est au guichet.

Avant de nous connecter, posons une oreille sur notre propre câble :

{{step:ch18-ecoute}}

{{step:ch18-telnet}}

C'est magique : nous sommes sur `SW-ACCUEIL` sans avoir quitté notre chaise. Et maintenant, écoutons ce que l'oreille a entendu :

{{step:ch18-lecture}}

::: question
Attendez. C'est… mon mot de passe ? Et celui d'`enable` ?
:::

Les deux, en toutes lettres, avec chaque commande tapée. Telnet ne chiffre **rien**. Quiconque se trouve sur le chemin lit tout, et nous verrons dans la partie 4 à quel point il est facile de se mettre sur le chemin.

::: remember
Telnet est une conversation à voix haute dans un hall de gare. Le seul bon réglage de Telnet, c'est *éteint*.
:::

### SSH : une identité, puis un coffre

**SSH** (*Secure Shell*) fait la même chose, chiffré. Demandons au commutateur où il en est :

{{step:ch18-image}}

Le système sait faire du SSH, mais il lui manque une **paire de clés** : c'est elle qui prouve l'identité de l'équipement et qui sert à fabriquer le coffre où voyagera la conversation. Créons-la.

{{step:ch18-sans-domaine}}

::: error
`% Please define a domain-name first.` : le nom de la clé est fabriqué à partir du nom de la machine et de son domaine. Sans domaine, pas de clé. C'est le grand classique de la première fois. (Et sans `hostname`, il réclamerait le nom.)
:::

{{step:ch18-cles}}

- `modulus 2048` : la longueur de la clé. En dessous de 2048, on ne l'accepte plus nulle part ;
- `ip ssh version 2` : la version 1 est cassée depuis plus de vingt ans, on l'interdit ;
- `time-out` et `authentication-retries` : une minute pour se présenter, trois essais ;
- `username adminreseau …` : **votre** compte, à votre nom de fonction, avec `secret` et non `password`.

On raccorde enfin les lignes à tout cela :

{{step:ch18-lignes}}

`transport input ssh` ferme Telnet ; `login local` demande un nom **et** un mot de passe, pris dans la liste locale des comptes. Et l'on a étendu le réglage aux seize lignes, de 0 à 15 : un commutateur en a plus que cinq, et une porte oubliée est une porte ouverte.

{{step:ch18-verif}}

{{step:ch18-telnet-ferme}}

`Connection refused`. La porte en verre est murée.

### Deux générations qui se parlent

{{step:ch18-ssh-refus}}

::: question
Refusé ? Mais j'ai tout fait comme il faut !
:::

Oui. Lisez la fin du message : `Their offer: diffie-hellman-group1-sha1`. Votre poste est récent, le commutateur ne l'est pas : il ne propose que des méthodes que votre SSH juge trop vieilles pour être honnêtes. Il a raison de se méfier.

La bonne réponse est de mettre à jour le commutateur, ou de le remplacer. En attendant, on accepte ces vieilles méthodes **pour ces machines-là seulement**, dans le fichier de configuration de SSH :

{{step:ch18-ssh-config}}

::: warning
Ne mettez jamais ces lignes pour toutes les destinations (`Host *`). Vous affaibliriez toutes vos connexions pour en arranger cinq. Et notez l'équipement dans la liste de ceux à remplacer : c'est une dette, pas un réglage.
:::

{{step:ch18-ssh}}

Vous voilà dedans, directement en niveau 15, et `show users` vous montre, vous et votre provenance. À la première connexion, SSH a retenu l'empreinte de la clé de l'équipement. Si elle change un jour sans raison, il vous alertera : ce sera peut-être un remplacement, peut-être quelqu'un qui se fait passer pour lui.

Vérifions ce que l'oreille entend, cette fois. SSH sait aussi lancer une seule commande et revenir :

{{step:ch18-ssh-ecoute}}

{{step:ch18-ssh-commande}}

{{step:ch18-ssh-lecture}}

Cinquante-huit paquets, et **zéro** ligne lisible.

### Une porte qui ne s'ouvre pas à tout le monde

La serrure est bonne. Mais pourquoi la montrer à la galerie ? Une liste d'accès, attachée aux lignes virtuelles, ne laisse sonner que le VLAN d'administration :

{{step:ch18-liste}}

Notez le mot `in`, et `access-class` au lieu d'`access-group` : on filtre l'accès **à l'équipement**, pas ce qui le traverse. Essayons depuis le serveur :

{{step:ch18-intrus-dehors}}

{{step:ch18-admin-dedans}}

{{step:ch18-liste-compteurs}}

`log`, à la fin de la seconde règle, a fait écrire le refus dans le journal, avec l'adresse du curieux. Une serrure qui prend des notes.

### Le routeur

La même recette, mot pour mot :

{{step:ch18-routeur}}

{{step:ch18-routeur-ssh}}

Comparez la liste des algorithmes avec celle du commutateur : ce système plus récent sait faire mieux.

### Exercice

Ouvrez SSH et fermez Telnet sur `SW-COEUR`, `SW-ATELIER` et `R-SECOURS`. Puis prouvez, d'une seule commande depuis `PC-RESEAU`, que les cinq équipements répondent sur le port 22 et refusent le port 23.

::: info
**Correction.**

{{step:ch18-ex-coeur}}

{{step:ch18-ex-atelier}}

{{step:ch18-ex-secours}}

{{step:ch18-ex-ronde}}

Cinq `succeeded`, cinq `refused`. Gardez cette boucle : c'est un contrôle que l'on relance après chaque installation, et la preuve que demandera un auditeur.
:::

### En résumé

- Telnet montre tout, mots de passe compris. On le ferme avec `transport input ssh`.
- SSH a besoin d'un nom, d'un domaine, d'une paire de clés, d'un compte, puis de `login local` sur **toutes** les lignes.
- Un équipement trop vieux pour un SSH moderne se note sur la liste des remplacements ; l'exception reste limitée à lui.
- `access-class … in` choisit qui a le droit de sonner à la porte.
- On vérifie les deux faces : ce qui doit s'ouvrir, et ce qui doit rester fermé.
