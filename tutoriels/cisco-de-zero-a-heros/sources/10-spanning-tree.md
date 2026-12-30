## Le triangle : spanning-tree

« Pourquoi avoir mis deux câbles entre les commutateurs ? » demandez-vous à Basile, qui passait par là avec un ressort de pendule.

« Pour que ça aille deux fois plus vite, tiens.

— Et ça va deux fois plus vite ?

— Ah ça, j'ai jamais mesuré. »

Il est temps de lui dire ce que font vraiment ses deux câbles.

### La tempête

Regardez de nouveau le triangle : `SW-COEUR`, `SW-ACCUEIL`, `SW-ATELIER`, tous reliés entre eux. Souvenez-vous de la règle du commutateur : *une diffusion part par toutes les autres prises*. Et maintenant, déroulons.

<figure><img src="figures/tempete.svg" alt="Une diffusion tourne sans fin dans un triangle de commutateurs"/><figcaption>Une question ARP entre dans le triangle, et n'en sort plus jamais</figcaption></figure>

Nour demande « qui est `10.1.10.1` ? ». L'accueil recopie la question vers le cœur et vers l'atelier. Le cœur la recopie vers l'atelier, l'atelier vers le cœur. Chacun la reçoit de l'autre, et la recopie. Elle tourne. Et comme chaque commutateur en envoie une copie de chaque côté à chaque tour, elles **se multiplient**.

Une trame Ethernet, contrairement à un paquet IP, n'a pas de compteur qui la ferait mourir au bout d'un certain nombre de sauts. Elle tournera jusqu'à ce qu'on débranche un câble. En quelques secondes, les liaisons sont pleines, les voyants clignotent tous à l'unisson, et plus personne ne peut travailler. On appelle cela une **tempête de diffusion**, et ceux qui en ont vu une s'en souviennent.

::: question
Mais alors, pourquoi le musée n'est-il pas tombé en panne depuis six ans ?
:::

Parce qu'un protocole veillait, allumé en usine, et que personne ne lui a jamais dit merci.

### Un arbre n'a pas de boucle

**Spanning-tree** (l'« arbre couvrant », IEEE 802.1D) part d'une idée limpide : gardons tous les câbles, mais n'en **utilisons** que ce qu'il faut pour relier tout le monde sans former de boucle. Les autres sont mis en sommeil, et réveillés si un câble actif vient à mourir.

Pour s'accorder sur ceux qui dorment, les commutateurs s'envoient toutes les deux secondes de petits messages, les **BPDU**, et suivent trois règles :

1. on élit un chef, le **pont racine** (*root bridge*) : celui dont l'identifiant est le plus petit ;
2. chaque autre commutateur garde **sa meilleure prise vers la racine**, sa prise *root* ;
3. sur chaque câble, un seul côté a la parole (*designated*). Toute prise qui n'est ni *root* ni *designated* **se tait**.

Voyons qui commande, aujourd'hui :

{{step:ch10-coeur}}

`This bridge is the root` : le chef, c'est `SW-COEUR`.

::: question
Tant mieux, non ? C'est lui qui est au centre.
:::

Tant mieux, mais **par pur hasard**. Regardez les priorités : `32867`, soit 32768 (la valeur d'usine) plus 99 (le numéro du VLAN). Tous les commutateurs du musée ont la même. À égalité, c'est la plus petite adresse MAC qui l'emporte, autrement dit, bien souvent, *le plus vieil appareil*. Le jour où Basile branche une antiquité trouvée au grenier, elle devient le chef de tout le réseau, et tout le trafic du musée passe par elle.

Voyons les deux autres :

{{step:ch10-accueil}}

{{step:ch10-atelier}}

- `Root FWD` : ma meilleure prise vers le chef. Elle travaille ;
- `Desg FWD` : sur ce câble, c'est moi qui parle. Elle travaille ;
- `Altn BLK` : prise de rechange (*alternate*), **bloquée**. Elle écoute, et se tait.

À l'accueil, `Fa0/22` est bloquée : le second câble de Basile n'a **jamais rien transporté**. Quant au côté droit du triangle, il est coupé à l'atelier. L'arbre est là, sans boucle.

« Six ans », murmure Basile.

### Choisir son chef

On ne laisse pas le hasard élire le chef d'un réseau. Et tant que nous y sommes, changeons de moteur : la version d'origine met une trentaine de secondes à réagir ; sa remplaçante, **Rapid Spanning-Tree** (802.1w), le fait en général en moins d'une seconde.

{{step:ch10-racine}}

{{step:ch10-seconde}}

{{step:ch10-accueil-mode}}

`root primary` abaisse la priorité pour être sûr de gagner ; `root secondary` désigne le remplaçant, celui qui commandera si le chef meurt.

{{step:ch10-elu}}

`protocol rstp`, et une priorité de `24675` : 24576 plus 99. Cette fois, ce n'est plus un hasard.

{{step:ch10-bloque}}

À l'accueil, il y a maintenant **deux** prises bloquées. La liaison vers l'atelier s'est retournée : depuis que l'atelier est vice-chef, c'est lui qui a la parole sur ce câble.

### Couper pour voir

Un secours qu'on n'a jamais essayé n'est pas un secours. Coupons la liaison entre le cœur et l'atelier, celle qui vous relie au reste du monde :

{{step:ch10-coupure}}

{{step:ch10-survie}}

Trois réponses sur trois. Par où passe-t-on ?

{{step:ch10-detour}}

Par l'accueil. `Fa0/24`, qui n'était qu'une prise de rechange, est devenue la prise racine, et le coût est passé de 19 à 38 : deux câbles à traverser au lieu d'un. Personne n'a rien configuré, personne n'a été prévenu. C'est à cela que sert le triangle.

::: info
Le **coût** est une distance : plus le câble est rapide, plus il est petit (19 pour 100 Mbit/s, 4 pour 1 Gbit/s). On additionne les coûts jusqu'à la racine, et le plus petit total gagne.
:::

On rétablit :

{{step:ch10-retablir}}

### Portfast, pour les pressés

Même rapide, spanning-tree se méfie de toute prise qui s'allume : et si c'était un commutateur ? Il l'observe donc un moment avant de la laisser parler. Pour un poste de travail, ces secondes sont du temps perdu, et parfois une vraie panne : le poste demande une adresse, n'obtient rien, et abandonne.

`portfast` lève ce délai sur les prises qui mènent à **un poste** :

{{step:ch10-portfast}}

Pour une fois, IOS est bavard, et il a raison. Traduisons : « à n'employer que si *un seul ordinateur* est branché là. Si vous y mettez un commutateur, vous risquez une boucle. »

::: warning
`portfast` sur une prise qui mène à un autre commutateur, c'est couper l'alarme incendie parce qu'elle fait du bruit. Au chapitre 30, nous lui adjoindrons un garde, **BPDU Guard**, qui ferme la prise si un commutateur ose s'y présenter.
:::

### Exercice

Posez `portfast` sur les prises des postes de `SW-ATELIER`, et sur celle du serveur, sur `SW-COEUR`. Puis, en lisant une seule sortie, dites à quoi l'on reconnaît une telle prise.

::: info
**Correction.**

{{step:ch10-ex-portfast}}

{{step:ch10-ex-portfast-coeur}}

{{step:ch10-ex-lire}}

La mention `Edge`, « bordure » : au-delà de cette prise, il n'y a plus de réseau.
:::

### En résumé

- Une boucle entre commutateurs provoque une **tempête de diffusion**, et rien ne l'arrête.
- **Spanning-tree** garde tous les câbles mais endort ceux qui feraient une boucle.
- `Root`, `Desg` : la prise travaille. `Altn BLK` : elle attend son heure.
- On **choisit** la racine (`root primary`) et son remplaçant (`root secondary`) au lieu de s'en remettre à l'âge des appareils.
- `rapid-pvst` partout ; `portfast` seulement vers les postes.
- Un secours s'essaie.
