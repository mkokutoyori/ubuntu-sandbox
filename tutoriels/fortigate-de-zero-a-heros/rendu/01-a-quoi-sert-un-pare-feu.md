# Partie 1 : Les fondations {.part}

::: part-intro
Avant de taper la moindre commande de configuration, il faut savoir *ce que* l'on protège et *comment* un pare-feu décide. Dans cette première partie, nous allons comprendre à quoi sert un pare-feu, rencontrer le FortiGate, apprendre à lui parler dans sa langue, et lui donner sa toute première connectivité réseau.
:::

## À quoi sert un pare-feu ?

Imaginez l'agence de la Caisse locale de Brumevent un lundi matin. Les guichetiers arrivent, le directeur prépare son café, les clients font la queue. Au milieu de tout ce monde, il y a une porte, et un agent d'accueil qui décide qui entre, qui sort, et vers quel bureau on oriente chacun. Sans lui, n'importe qui pourrait pousser la porte du coffre.

Votre réseau d'entreprise fonctionne exactement ainsi : d'un côté, vos machines et vos données, de l'autre, **Internet**, où se trouvent aussi bien des clients que des curieux, des robots et des gens franchement mal intentionnés. Le **pare-feu** (*firewall*) est cet agent d'accueil : il se place **entre** les deux, regarde passer chaque conversation, et applique une règle du jeu.

Dans ce premier chapitre, nous allons voir ce que regarde exactement un pare-feu, comment il décide, et pourquoi on en trouve de plusieurs générations.

### Une conversation, des couches

Pour parler de pare-feu, il faut dire un mot du **modèle TCP/IP**, celui sur lequel repose tout Internet. Vous n'avez pas besoin de le connaître par cœur : retenez que chaque message qui circule est comme une **lettre emballée dans plusieurs enveloppes**.

- L'enveloppe la plus extérieure est celle du **réseau local** : elle contient les adresses *matérielles* (les adresses MAC) de deux machines voisines. C'est la **couche 2**.
- À l'intérieur, une enveloppe porte l'**adresse IP** de l'expéditeur et du destinataire final. C'est la **couche 3**, celle du routage : c'est elle qui permet de traverser plusieurs réseaux.
- Plus profond, l'enveloppe de **transport** (TCP ou UDP) dit à quel **service** on s'adresse, grâce à un numéro de **port** : 80 pour le web, 22 pour SSH, 53 pour le DNS. C'est la **couche 4**.
- Enfin, au cœur, le **message lui-même** : la requête web, le courrier, le fichier. C'est la **couche 7**, celle de l'application.

<figure><img src="figures/couches.svg" alt="Une conversation est emballée dans plusieurs enveloppes ; le pare-feu choisit jusqu'où il les ouvre"/><figcaption>Une conversation est emballée dans plusieurs enveloppes ; le pare-feu choisit jusqu'où il les ouvre</figcaption></figure>

Un pare-feu est, avant tout, un équipement qui **ouvre ces enveloppes** pour décider du sort de la lettre. La grande question est : jusqu'à quelle enveloppe regarde-t-il ?

::: info
Si ces notions vous paraissent encore floues, pas de panique : un excellent cours sur le sujet existe, « Apprenez le fonctionnement des réseaux TCP/IP ». Mais vous n'en avez pas besoin pour la suite : chaque fois qu'une notion servira, je la rappellerai.
:::

### Première génération : le filtre de paquets

Le pare-feu le plus simple regarde seulement les enveloppes 3 et 4 : « de quelle adresse vers quelle adresse, et vers quel port ? ». Il possède une liste de règles, lue de haut en bas, et la première qui correspond décide : **autoriser** ou **refuser**.

Par exemple : « tout ce qui vient d'Internet vers le port 443 du serveur web est autorisé ; le reste est refusé ».

C'est rapide et simple, mais cela cache un piège. Quand vous demandez une page web, votre navigateur envoie sa requête depuis un port quelconque (disons 51234) vers le port 443 du serveur. **La réponse, elle, revient de 443 vers 51234.** Un filtre qui ne se souvient de rien ne peut pas savoir que ce paquet-là est la réponse attendue : il faudrait ouvrir en grand tous les ports élevés en entrée, ce qui est exactement ce qu'on voulait éviter.

### Deuxième génération : le pare-feu à états

La solution est de **se souvenir**. Un pare-feu **à états** (*stateful*) tient un carnet : à chaque nouvelle conversation autorisée, il note « 192.168.10.10:51234 parle à 198.51.100.10:443, en TCP ». On appelle cette ligne une **session**. Quand un paquet arrive, le pare-feu regarde d'abord le carnet : si le paquet appartient à une session connue, il passe sans autre forme de procès, y compris dans le sens du retour. Sinon, il consulte la liste de règles.

C'est le cœur de tout ce cours : **les règles décident d'ouvrir une conversation, le carnet de sessions fait passer les paquets qui la composent.**

::: remember
Un pare-feu à états autorise une **conversation** et non des paquets isolés. La règle s'applique au **premier paquet** ; tous les suivants, dans les deux sens, suivent la session.
:::

### Troisième génération : le pare-feu nouvelle génération

Reste un problème. Le port 443 laisse passer du web chiffré… mais aussi un malware qui se cache derrière, un outil de contournement, ou l'envoi discret d'un fichier confidentiel. Regarder seulement les enveloppes 3 et 4 ne suffit plus : il faut **lire le contenu**.

Les pare-feu dits **de nouvelle génération** (NGFW, *Next-Generation Firewall*) ajoutent donc de l'inspection de couche 7 :

| Fonction | Ce qu'elle fait |
|----------|-----------------|
| **Filtrage web** | bloque les sites selon leur catégorie (jeux d'argent, hameçonnage…) |
| **Antivirus** | analyse les fichiers qui traversent |
| **Contrôle des applications** | reconnaît une application (messagerie, partage de fichiers) quel que soit son port |
| **Prévention d'intrusion (IPS)** | détecte les attaques connues par leur signature |
| **Inspection SSL** | déchiffre le trafic chiffré pour pouvoir l'analyser |

Le **FortiGate** est un pare-feu de cette catégorie. Nous construirons ses fonctions de base dans les parties 1 et 2, puis l'inspection du contenu dans les parties 3 et 6.

### Zones de confiance : LAN, DMZ, Internet

Un pare-feu n'est pas seulement un videur à l'entrée : c'est aussi un **cloisonneur**. On répartit les machines dans des **zones** selon leur niveau de confiance :

- le **LAN** (réseau interne) : les postes des employés, les données sensibles ;
- la **DMZ** (zone démilitarisée) : les serveurs qu'on doit exposer à Internet, comme notre site web. On les isole parce que s'ils sont piratés, l'attaquant ne doit pas pour autant avoir la main sur le LAN ;
- **Internet** : tout le reste, hostile par défaut.

La règle d'or : **plus on est exposé, moins on est privilégié.** Internet peut parler au serveur web de la DMZ, mais pas au LAN. La DMZ ne peut pas initier de conversation vers le LAN. Le LAN, lui, peut sortir vers Internet et consulter le serveur web.

<figure><img src="figures/zones.svg" alt="Trois zones de confiance, et les conversations que le pare-feu autorise entre elles"/><figcaption>Trois zones de confiance, et les conversations que le pare-feu autorise entre elles</figcaption></figure>

C'est précisément le réseau que nous allons construire.

::: question
Pourquoi ne pas simplement mettre le serveur web dans le LAN, avec une règle qui l'expose ?
:::

Parce qu'un serveur exposé finit toujours par être attaqué, et parfois compromis. S'il est dans le LAN, l'attaquant qui le contrôle est *déjà à l'intérieur*, à un pas de vos postes et de vos bases de données. Dans une DMZ, il reste enfermé dans une pièce aux murs épais. C'est aussi ce que demandent la plupart des référentiels d'audit : une segmentation entre l'exposé et l'interne.

### La règle du refus implicite

Une dernière idée, la plus importante : **par défaut, un pare-feu refuse tout.** Aucune règle ne vous autorise ? Le paquet est jeté, sans bruit. C'est ce qu'on appelle le **refus implicite** (*implicit deny*). On part de « rien ne passe » et on ouvre, une à une, les conversations dont on a besoin. L'inverse (tout autoriser puis interdire au cas par cas) est la meilleure façon de se faire piéger : on n'a jamais pensé à tout interdire.

Nous le vérifierons nous-mêmes dans le chapitre 4 : à la fin, notre poste de travail ne pourra *pas* joindre Internet, simplement parce que nous n'avons encore rien autorisé.

::: summary
- Un pare-feu se place entre des réseaux de confiance différente et décide du sort de chaque conversation.
- Le filtre de paquets regarde les adresses IP et les ports ; le pare-feu **à états** mémorise des **sessions** et fait passer les retours ; le pare-feu **nouvelle génération** inspecte aussi le contenu (couche 7).
- On cloisonne le réseau en **zones** : LAN, DMZ, Internet. Plus une zone est exposée, moins elle est privilégiée.
- Par défaut, **tout est refusé** : on n'ouvre que ce qui est nécessaire.
:::
