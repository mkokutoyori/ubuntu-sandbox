## Le tunnel est monté, mais rien ne passe

C'est la phrase la plus frustrante du métier. Tous les voyants sont au vert. La phase 1 est debout, la phase 2 aussi, les clés sont neuves, la console affiche `UP-ACTIVE`. Et à l'autre bout du fil, quelqu'un répète, de moins en moins aimablement : « Ça ne marche toujours pas. »

Bonne nouvelle : la cryptographie est hors de cause. Tout ce que vous avez appris de compliqué fonctionne. La panne est dans ce que vous saviez déjà faire avant d'ouvrir ce livre : des routes, des filtres, des traductions d'adresses. Et vous avez un guide infaillible, la question 5 : **qui compte quoi, dans quel sens ?**

### Suivre le paquet, pas l'intuition

Un `ping` à travers un tunnel, c'est un aller **et** un retour, soit une dizaine d'endroits où il peut se perdre :

<figure><img src="figures/dix-etapes.svg" alt="L'aller et le retour d'un ping, et les compteurs qui les trahissent"/><figcaption>L'aller et le retour d'un ping, et les compteurs qui les trahissent</figcaption></figure>

Quatre compteurs, deux de chaque côté, découpent ce voyage en cinq tronçons. Reprenez le tableau du chapitre 22. Il suffit de lire les quatre chiffres pour savoir **quel tronçon** est coupé, avant même de réfléchir à la raison.

Huit pannes nous attendent. Pour chacune : ce que Gaspard a fait, ce que disent les compteurs, le coupable, et la réparation.

### Première panne : l'ESP jeté à la porte

Souvenez-vous du filtre de Kermaric, au chapitre précédent. Gaspard l'a « corrigé » : il a compris qu'il fallait laisser passer IKE.

{{step:ch24-esp-coulisses}}

{{step:ch24-esp-ecoute}}

{{step:ch24-esp-panne}}

Et cette fois, la phase 1 monte :

{{step:ch24-esp-phases}}

`encaps: 3`, `decaps: 0`. Kermaric parle, personne ne lui répond. Du moins le croit-il. Téléphonons à Ancelin :

{{step:ch24-esp-huawei}}

Trois reçus, trois renvoyés. Ancelin a fait son travail. Ligne quatre du tableau : **entre nous, au retour**. Et la capture confirme que les réponses ont bien traversé Internet :

{{step:ch24-esp-capture}}

{{step:ch24-esp-liste}}

`permit udp … eq isakmp`, avec des paquets au compteur. Le routeur a remplacé les numéros par leurs noms : `isakmp`, c'est le port 500, et `non500-isakmp` le port 4500. `deny ip any any`, trois paquets : nos trois réponses. IKE passe, ESP non.

::: remember
ESP n'est ni de l'UDP, ni du TCP. C'est le **protocole 50**, et il lui faut sa propre autorisation. Ouvrir « les ports du VPN » donne exactement ceci : un tunnel superbe, dans lequel rien ne circule.
:::

{{step:ch24-esp-reparer}}

Le numéro 25 glisse la ligne au-dessus du `deny`, vous connaissez la chanson. On vérifie :

{{step:ch24-esp-verifier}}

{{step:ch24-esp-verifier-liste}}

::: info
Il existe une version plus vicieuse : c'est l'**opérateur** qui jette le protocole 50. Cela arrive sur certains accès mobiles ou d'hôtel. Vous n'avez pas la main sur son filtre, mais vous avez un détour : forcer l'emballage dans UDP 4500, comme s'il y avait un NAT. Chez FortiGate, c'est `set nattraversal forced` ; chez strongSwan, `forceencaps=yes`.
:::

### Deuxième panne : le serveur qui répond ailleurs

{{step:ch24-retour-coulisses}}

Ancelin ne joint plus le serveur de commandes. Mais regardez bien :

{{step:ch24-retour-panne}}

`10.10.0.20` se tait, `10.10.0.10` répond. Le **même** tunnel, le même réseau, et deux machines qui ne sont pas d'accord. Le tunnel ne fait pas de différence entre elles : il est donc innocent. Insistons un peu sur le serveur, et comptons :

{{step:ch24-retour-seul}}

{{step:ch24-retour-huawei}}

Huit paquets sortis, deux revenus : ceux du poste de la direction. Les six autres ont bien quitté Ancelin. Sont-ils arrivés jusqu'au serveur ? Écoutons la patte **intérieure** du FortiGate. Le `4` demande le nom de l'interface, le `0` « sans limite », et le `l` l'heure exacte de chaque paquet :

{{step:ch24-retour-sniffer}}

Regardez les quatre dernières lignes : des questions, `echo request`, et aucune réponse. Le pare-feu les a livrées au serveur. La réponse n'est jamais repassée par lui. Il ne reste qu'à demander au serveur ce qu'il en a fait :

{{step:ch24-retour-serveur}}

`10.30.0.0/24 via 10.10.0.254`. Une route plus précise que la route par défaut, vers une passerelle qui n'existe pas. Le serveur répond bien, poliment, à un fantôme.

{{step:ch24-retour-reparer}}

{{step:ch24-retour-verifier}}

::: warning
La **route de retour** est la panne préférée des réseaux qui ont une histoire. Un ancien routeur, une deuxième carte réseau, une passerelle par défaut oubliée sur une imprimante. Quand *certaines* machines répondent à travers le tunnel et pas d'autres, ne regardez pas le tunnel, regardez la table de routage de celles qui se taisent.
:::

### Troisième panne : la politique éteinte

{{step:ch24-politique-coulisses}}

(`diagnose debug reset` vide l'ardoise du pare-feu : nous allons bientôt lui demander de raconter un paquet, autant qu'il ne nous raconte pas ceux d'hier.)

{{step:ch24-politique-panne}}

Brézac ne joint plus Tréval. Et dans l'autre sens ?

{{step:ch24-politique-autre-sens}}

Tout va bien. Un sens marche, l'autre non.

::: question
Mais un `ping`, c'est un aller et un retour ! Si le retour marche, comment l'aller peut-il échouer ?
:::

Parce qu'un pare-feu ne juge pas des paquets, il juge des **conversations**, et il retient **qui a parlé le premier**. Quand Tréval appelle, la politique 40 l'autorise, et les réponses de Brézac passent avec elle. Quand c'est Brézac qui appelle, c'est une autre conversation, et il lui faut sa propre politique : la 41.

Un FortiGate sait vous montrer le raisonnement qu'il tient sur un paquet. Provoquons-en un, puis demandons-lui son avis :

{{step:ch24-politique-encore}}

{{step:ch24-politique-flux}}

`diagnose debug flow` déroule le film. Un paquet `received … from VPN-BREZAC`, donc sorti du tunnel sans encombre. `find a route` : je sais où le livrer. Et `Denied by forward policy check (policy 0)`. La politique 0, c'est la dernière de la liste, celle que personne n'a écrite et qui dit « tout le reste, non ». Autrement dit : **aucune** politique n'a voulu de ce paquet.

{{step:ch24-politique-lire}}

`set status disable`. La politique existe, elle est relue, elle est belle, elle est éteinte.

{{step:ch24-politique-reparer}}

{{step:ch24-politique-verifier}}

::: info
Pensez à `diagnose debug disable` et `diagnose debug reset` en sortant. Un débogage oublié est comme une lumière laissée allumée dans la cave : cela ne se voit pas, et cela coûte.
:::

### Quatrième panne : le facteur démissionne

Au chapitre 2, je vous avais conseillé de coller un mot sur votre écran. Le voici.

{{step:ch24-relais-coulisses}}

{{step:ch24-relais-panne}}

Le laboratoire est muet. Et la passerelle, elle ?

{{step:ch24-relais-gateway}}

La passerelle joint Tréval sans difficulté, à travers le tunnel, qui est `INSTALLED`. Le laboratoire, juste derrière elle, n'y arrive pas. C'est la signature d'une machine qui parle pour elle-même, mais ne **relaie** plus pour les autres :

{{step:ch24-relais-coupable}}

`ip_forward = 0`. Le fichier de configuration disait pourtant `1` : quelqu'un a changé la valeur **en mémoire**, sans toucher au fichier. Au prochain redémarrage, la panne aurait disparu toute seule, emportant l'explication avec elle.

{{step:ch24-relais-verifier}}

::: remember
Ne testez jamais un tunnel seulement depuis la passerelle. Ce qu'elle réussit pour elle-même ne prouve rien pour ceux qu'elle sert.
:::

### Cinquième panne : le NAT, avec l'accent

Ancelin veut naviguer sur le Web. Quoi de plus légitime ? Gaspard s'en charge :

{{step:ch24-nat-coulisses}}

{{step:ch24-nat-panne}}

Internet marche, Tréval ne marche plus, et c'est l'opérateur (`203.0.113.13`) qui répond *unreachable*. Vous l'avez reconnu avant même la fin de la phrase : c'est la panne du chapitre 13, traduite en huawei.

{{step:ch24-nat-session}}

La seconde ligne montre un paquet pour `10.10.0.20` déguisé en `203.0.113.14`. Et les compteurs du tunnel ne bougent pas : ligne un du tableau, **chez moi, avant le tunnel**. Le remède porte un autre nom, mais c'est le même : une liste qui commence par une exemption.

{{step:ch24-nat-reparer}}

`rule 5 deny … destination 10.0.0.0 0.255.255.255` : ne traduis rien de ce qui va vers un `10.`, quel que soit le moulin. Une seule ligne pour tous les tunnels présents et à venir. Voilà ce que l'on gagne à avoir un plan d'adressage bien rangé.

{{step:ch24-nat-verifier}}

Internet, Tréval, Kermaric. Les trois.

### Sixième panne : le miroir ébréché

{{step:ch24-miroir-coulisses}}

{{step:ch24-miroir-raz}}

{{step:ch24-miroir-panne}}

Le poste de la direction répond, le serveur non. Cela ressemble à la deuxième panne, à s'y méprendre. Faut-il aller voir les routes du serveur ? Avant de changer de site, posons la question 4 jusqu'au bout : phase 2 debout, **pour quel réseau** ?

{{step:ch24-miroir-flux}}

`255.255.255.240`. Le tunnel ne couvre que seize adresses, de `10.10.0.0` à `10.10.0.15`. Le poste (`.10`) est dedans, le serveur (`.20`) est dehors. En IKEv2, deux listes différentes ne donnent pas un refus : elles donnent la partie **commune**, le rétrécissement du chapitre 8. Personne ne s'est plaint, et tout a l'air de marcher.

::: warning
« Ça marche pour certains » a donc deux grandes causes : la route de retour de ceux qui se taisent, ou un sélecteur trop étroit. Pour les départager, regardez les compteurs. Si les paquets **entrent** dans le tunnel, c'est une route. S'ils n'y entrent pas, c'est le sélecteur.
:::

{{step:ch24-miroir-reparer}}

{{step:ch24-miroir-raz-2}}

{{step:ch24-miroir-verifier}}

### Septième panne : trop gros

Celle-ci, vous la connaissez par cœur, alors allons vite. Gaspard a de nouveau « protégé » le serveur contre l'ICMP :

{{step:ch24-taille-coulisses}}

{{step:ch24-taille-panne}}

La petite page oui, le gros catalogue non. Deux `ping` suffisent pour confirmer :

{{step:ch24-taille-preuve}}

Mille octets passent, 1 420 non. À Kermaric et à Ancelin, nous avions posé la parade du MSS. À Brézac, personne n'y avait pensé. Je vous avais promis la version FortiGate, qui se règle **politique par politique** :

{{step:ch24-taille-reparer}}

`tcp-mss-sender` corrige ce qu'annonce celui qui appelle, `tcp-mss-receiver` ce qu'annonce celui qui répond. Toujours 1 360, toujours pour les mêmes raisons.

{{step:ch24-taille-verifier}}

Vingt mille octets. Et l'on retire tout de même le filtre de Gaspard, parce qu'une parade n'excuse pas une bêtise :

{{step:ch24-taille-filtre}}

### Huitième panne, qui n'en est pas une : le rejeu

Un compteur vous fera peut-être peur un jour. Faisons-le monter exprès, en jouant les espions. `ECOUTE` enregistre trois enveloppes, puis les remet sur le fil :

{{step:ch24-rejeu-outil}}

{{step:ch24-rejeu-ecoute}}

{{step:ch24-rejeu-ping}}

{{step:ch24-rejeu-rejouer}}

`tcpreplay` renvoie à l'identique ce que `tcpdump` a capturé. Trois enveloppes parfaitement authentiques, scellées par Kermaric en personne. Et Ancelin ?

{{step:ch24-rejeu-huawei}}

`Replay Failure: 3`. Trois jetées, sans être ouvertes : la fenêtre anti-rejeu du chapitre 10 a fait son travail. Le tunnel, lui, n'a rien senti :

{{step:ch24-rejeu-sain}}

::: question
Alors, si ce compteur monte en production, je suis attaqué ?
:::

Presque jamais. La cause habituelle est bien plus banale : un équipement en chemin **réordonne** les paquets, en faisant passer la voix avant les fichiers par exemple. Un paquet retardé arrive derrière la fenêtre, et on le prend pour un vieux. Voici comment trancher :

| Ce que vous voyez | Ce que c'est |
|---|---|
| quelques rejets par heure, proportionnels au trafic | du désordre. Élargissez la fenêtre, s'il gêne |
| des rejets seulement aux heures de pointe | la qualité de service qui réordonne |
| des rejets **sans** trafic correspondant | là, oui, posez-vous des questions |

Sur un Cisco, la fenêtre s'élargit avec `crypto ipsec security-association replay window-size 1024`. On l'élargit. On ne la supprime pas.

### Le tableau des coupables

| Compteurs, vus de chez moi | Où | Coupables fréquents |
|---|---|---|
| sortie = 0 | avant mon tunnel | exemption de NAT, liste ou sélecteur, route, relais IP éteint |
| sortie monte, rien n'arrive en face | sur le trajet aller | protocole 50 filtré |
| tout arrive en face, rien ne repart | derrière l'autre passerelle | route de retour, politique, pare-feu du poste |
| tout repart, rien ne me revient | sur le trajet retour | protocole 50 filtré chez moi |
| tout monte, et pourtant… | pas dans le tunnel | taille des paquets, serveur, nom de domaine |

### Exercice : le tunnel accusé à tort

À Kermaric, on a « renforcé » le poste Windows. En PowerShell, ouvert en administrateur :

{{step:ch24-exo-coulisses}}

Le téléphone sonne à Tréval. Le serveur, qui surveille le poste de Kermaric par un `ping`, a déclenché une alerte :

{{step:ch24-exo-panne}}

Pourtant, à Kermaric, personne ne se plaint :

{{step:ch24-exo-autre-sens}}

Voici deux lectures des compteurs du routeur de Kermaric, séparées par quatre `ping` de Tréval :

{{step:ch24-exo-compteurs-1}}

{{step:ch24-exo-panne-2}}

{{step:ch24-exo-compteurs-2}}

1. Dans quel tronçon les paquets se perdent-ils ? Quelle ligne du tableau est-ce ?
2. Proposez **un** test, depuis Tréval, qui innocente définitivement le tunnel.
3. Trouvez le coupable, et réparez sans annuler le renforcement.

#### Correction

**1.** `decaps` passe de 6 à 10 : les quatre `ping` sont arrivés, ont été déchiffrés, et sont entrés dans le moulin. `encaps` reste à 2 : aucune réponse n'est repartie. Troisième ligne : **derrière la passerelle**. Le tunnel a livré, c'est le destinataire qui se tait.

**2.** Interroger une autre machine du même réseau, à travers le même tunnel. La plus proche est le routeur lui-même, par sa patte intérieure :

{{step:ch24-exo-routeur}}

Même tunnel, même sélecteur, et une réponse. L'affaire est entendue : c'est le poste.

**3.** Le poste a un pare-feu :

{{step:ch24-exo-coupable}}

`DefaultInboundAction : Block`. Il refuse toute conversation qu'il n'a pas commencée. Voilà pourquoi *ses* appels à lui aboutissent : c'est la même histoire que la politique 40 et la politique 41. Fallait-il bloquer ? Oui, c'est même un excellent réglage pour un poste. Il manquait seulement une exception :

{{step:ch24-exo-reparer}}

{{step:ch24-exo-verifier}}

Un seul protocole, un seul type de message, et seulement depuis les réseaux des moulins. Le renforcement reste, l'alerte s'éteint, et le tunnel est réhabilité.

::: summary
- Tunnel monté : la cryptographie est **innocente**. Cherchez une route, un filtre, un NAT.
- Quatre compteurs désignent le **tronçon** coupé. On les lit avant de réfléchir.
- **ESP est le protocole 50**, pas un port : il lui faut sa propre autorisation.
- « Ça marche pour certains » : route de **retour** de la machine muette (les paquets sortent), ou sélecteur trop **étroit** (ils ne sortent pas).
- « Ça marche dans un sens » : une **politique** manque ou dort. `diagnose debug flow` la dénonce.
- La passerelle Linux passe, pas ceux qui sont derrière : `ip_forward`.
- L'opérateur répond *unreachable* : le paquet est parti en clair. Exemption de NAT.
- Petit oui, gros non : la taille. `Replay Failure` : presque toujours du désordre, presque jamais un espion.
- Avant d'accuser le tunnel, interrogez une **autre machine** derrière la même passerelle.
:::
