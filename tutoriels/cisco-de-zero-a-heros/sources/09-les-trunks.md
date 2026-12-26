## Les trunks : plusieurs VLAN dans un seul câble

Voici un problème de géographie. Votre poste est dans le VLAN 99, au premier étage, sur `SW-ATELIER`. Vous voulez administrer `SW-COEUR` et `SW-ACCUEIL`, qui sont en bas. Le VLAN 99 doit donc exister dans les trois commutateurs, et circuler de l'un à l'autre.

Or les câbles entre les commutateurs sont branchés sur des prises comme les autres. Des prises du VLAN 1.

### Une étiquette sur chaque trame

On pourrait tirer un câble par VLAN. Six VLAN, trois liaisons : dix-huit câbles, et autant de prises perdues. Il y a mieux.

L'idée du **trunk** est de laisser passer tous les VLAN dans le même câble, en collant sur chaque trame une petite **étiquette** qui porte son numéro. Le commutateur de départ colle l'étiquette, celui d'arrivée la lit, la décolle, et sait dans quelle pièce remettre la trame. Cette étiquette mesure quatre octets et son format est une norme, **IEEE 802.1Q** : un trunk marche donc aussi entre deux marques différentes.

<figure><img src="figures/etiquette.svg" alt="Une trame reçoit l'étiquette 99 en entrant dans le trunk et la perd en sortant"/><figcaption>L'étiquette n'existe que dans le trunk ; les postes ne la voient jamais</figcaption></figure>

Il y a donc deux sortes de prises, et deux seulement :

| Mode | Mène à… | Transporte | Étiquette |
|---|---|---|---|
| `access` | un poste, un serveur, une imprimante | un seul VLAN | non |
| `trunk` | un autre commutateur, un routeur | plusieurs VLAN | oui |

### Les mêmes pièces partout

Première condition : un commutateur ne transporte que les VLAN **qu'il connaît**. Créons donc la même liste dans les trois. Sur le cœur, par la même occasion, le serveur rejoint sa pièce :

{{step:ch09-coeur-vlans}}

{{step:ch09-accueil-vlans}}

{{step:ch09-atelier-vlans}}

::: info
Avec cinquante commutateurs, cela deviendrait fastidieux. Cisco propose **VTP**, un protocole qui recopie la liste des VLAN d'un commutateur à tous les autres. Il est aussi célèbre pour une catastrophe : un vieux commutateur sorti d'un placard, branché avec une liste vide mais un numéro de révision plus élevé, et *tous les VLAN de l'entreprise disparaissent en deux secondes*. Beaucoup d'administrateurs préfèrent le copier-coller. Nous aussi.
:::

### Une adresse d'administration

Donnons à chaque commutateur une adresse dans le VLAN 99, sur une interface virtuelle, comme au chapitre 5 :

{{step:ch09-svi-coeur}}

{{step:ch09-svi-accueil}}

{{step:ch09-svi-atelier}}

Et déménageons votre poste. Sur `PC-RESEAU`, l'adresse est écrite dans un fichier ; on y remplace l'ancienne par la nouvelle, puis on l'applique :

{{step:ch09-poste}}

Le moment de vérité, première manche :

{{step:ch09-avant}}

`SW-ATELIER` répond : il est au bout de votre câble, dans la même pièce. `SW-COEUR` ne répond pas : la liaison entre les deux ne transporte toujours que le VLAN 1. Votre voix s'arrête au plancher.

### Ouvrir les trunks

{{step:ch09-trunk-coeur}}

Quatre lignes, dans un ordre qui a son importance :

- `switchport trunk encapsulation dot1q` choisit le format d'étiquette. Les vieux modèles en connaissaient un second, propre à Cisco, et refusent le mode trunk tant qu'on n'a pas choisi. Les récents n'ont plus cette commande, puisqu'ils n'en connaissent qu'un ;
- `switchport trunk native vlan 999` : une minute, on y vient ;
- `switchport trunk allowed vlan …` donne la liste des VLAN admis dans ce câble ;
- `switchport mode trunk` met la prise en mode trunk, pour de bon.

La même chose aux deux autres bouts. **Un trunk se configure des deux côtés, et à l'identique :**

{{step:ch09-trunk-accueil}}

{{step:ch09-trunk-atelier}}

Deuxième manche :

{{step:ch09-apres}}

::: question
J'ai essayé tout de suite, et ça ne répondait pas !
:::

Attendez une trentaine de secondes. Quand une liaison entre commutateurs vient de changer, ils prennent le temps de vérifier qu'elle ne crée pas un piège, avant d'y laisser passer quoi que ce soit. C'est le sujet du prochain chapitre, et nous y raccourcirons cette attente.

### Lire un trunk

{{step:ch09-lire}}

Quatre tableaux, et une seule question à la fois :

1. la prise est-elle bien un trunk ? (`trunking`)
2. quels VLAN ai-je **autorisés** ?
3. parmi eux, lesquels **existent** sur ce commutateur ?
4. et parmi ceux-là, lesquels **passent** vraiment en ce moment ?

::: remember
Quand un VLAN ne traverse pas un trunk, lisez ces tableaux de haut en bas et cherchez le premier où son numéro manque. Absent du deuxième : la liste `allowed`. Présent au deuxième, absent du troisième : le VLAN n'a pas été créé. Absent du seul quatrième : une boucle a été bloquée, et c'est normal.
:::

### Le VLAN natif, ou l'étiquette manquante

Reste cette histoire de `native`. Que fait un trunk d'une trame qui arrive **sans étiquette** ? Il ne la jette pas : il la range dans un VLAN convenu d'avance, le **VLAN natif**. Par défaut, c'est le VLAN 1.

C'est une vieille politesse envers des équipements d'un autre âge, et c'est une mauvaise surprise en puissance :

- si les deux bouts n'ont pas le même VLAN natif, une trame qui part d'une pièce arrive dans une autre. Les murs fuient ;
- un attaquant peut fabriquer une trame à deux étiquettes, et compter sur le trunk pour retirer la première et livrer la seconde là où il n'a pas le droit d'aller. Nous le ferons nous-mêmes au chapitre 30.

La parade tient en un mot : `PARKING`. Le VLAN natif est le 999, où il n'y a **personne**. Une trame sans étiquette arrive dans une pièce vide, et y meurt d'ennui.

### Exercice

Sans regarder la configuration, retrouvez sur `SW-COEUR` le mode, le VLAN natif et les VLAN admis de la prise qui mène à l'atelier. (Indice : `show interfaces … switchport`.)

::: info
**Correction.**

{{step:ch09-ex}}

Remarquez la différence entre `Administrative Mode`, ce que vous avez demandé, et `Operational Mode`, ce que la prise fait réellement. Quand les deux divergent, l'explication est presque toujours à l'autre bout du câble.
:::

### En résumé

- Un **trunk** transporte plusieurs VLAN dans un câble, grâce à une étiquette 802.1Q sur chaque trame.
- Une prise `access` mène à un poste, une prise `trunk` à un autre équipement réseau.
- Un trunk se configure à l'identique des deux côtés : encapsulation, VLAN natif, liste admise.
- Un VLAN doit exister sur **chaque** commutateur qu'il traverse.
- Le VLAN natif reçoit les trames sans étiquette ; on lui donne un numéro où il n'y a personne.
