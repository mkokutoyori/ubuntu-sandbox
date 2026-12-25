## Des routes : statiques, puis OSPF

Aux Réserves, on tient l'inventaire sur papier depuis que la fibre de la ville a été posée, *il y a deux ans*, parce que personne n'a jamais su « ce qu'il fallait mettre dedans ». Deux brins de verre, un voyant éteint à chaque bout.

Nous savons ce qu'il faut mettre dedans : des paquets.

### Un couloir entre le cœur et le routeur

D'abord, un détail à régler au musée. `R-ORVALLE` a encore son adresse de `192.168.1.1`, dans une rue où il n'y a plus personne. Et `SW-COEUR` ne sait pas à qui confier ce qui sort du musée.

On construit entre eux un petit réseau qui ne sert qu'à passer, un **réseau de transit**. Il a son propre VLAN, le 100, qui ne sort pas de `SW-COEUR` :

{{step:ch14-transit-coeur}}

{{step:ch14-transit-orvalle}}

Prenez le temps de lire les deux routes, elles se répondent :

- `SW-COEUR` dit : « tout ce que je ne connais pas, je le donne à `10.1.100.2` » ;
- `R-ORVALLE` dit : « tout ce qui commence par `10.1`, je le donne à `10.1.100.1` ». Une seule ligne (`10.1.0.0 255.255.0.0`) couvre d'un coup les pièces 10, 20, 40, 50 et 99, et celles qu'on ajoutera plus tard. On appelle cela un **résumé** de routes, et c'est la récompense d'un plan d'adressage bien rangé.

{{step:ch14-poste}}

Deux étapes : le carrefour, puis le routeur.

::: info
`2  10.1.100.2  … * *` : un routeur ne répond qu'à un nombre limité de ces questions par seconde, pour ne pas se fatiguer. Deux étoiles après une réponse ne signalent aucune panne.
:::

### Allumer la fibre

{{step:ch14-fibre-orvalle}}

{{step:ch14-fibre-reserves}}

Côté musée, l'interface est restée `down` : l'autre bout était encore éteint. Côté Réserves, elle s'allume, et les deux se voient. Le voyant est vert, pour la première fois en deux ans.

{{step:ch14-sans-route}}

Toujours rien pour `PC-RESERVES`. La fibre est un câble, pas une carte routière : aucun des deux routeurs ne sait ce qu'il y a **derrière** l'autre.

### Écrire les routes, ou les laisser s'écrire

Nous pourrions ajouter une route statique de chaque côté : `ip route 10.1.0.0 255.255.0.0 10.0.0.1` aux Réserves, `ip route 10.2.0.0 255.255.255.0 10.0.0.2` au musée. Deux lignes, et ça marche.

::: question
Alors pourquoi chercher plus loin ?
:::

Parce qu'une route statique est une phrase gravée dans la pierre. Elle ne sait pas que la fibre est coupée derrière un autre équipement ; elle ne sait pas qu'un nouveau réseau vient d'apparaître ; et le jour où vous aurez dix sites, chaque changement demandera d'aller graver dix pierres. À deux routeurs, c'est confortable. À quatre, c'est pénible. À dix, c'est là que naissent les pannes.

L'autre approche : laisser les routeurs **se parler**. Chacun raconte à ses voisins les réseaux qu'il connaît, et tous en déduisent la carte. C'est le rôle d'un **protocole de routage**, et le plus répandu à l'intérieur d'une entreprise est une norme ouverte, **OSPF** (*Open Shortest Path First*, RFC 2328).

Trois idées suffisent pour commencer :

1. les routeurs voisins se disent bonjour toutes les dix secondes (**Hello**). Pas de bonjour pendant quarante secondes, et le voisin est déclaré mort ;
2. chacun décrit ses liaisons, et **tous reçoivent la même description**. Chacun a donc la carte complète, pas seulement un avis ;
3. chacun calcule sur cette carte le chemin le plus court vers chaque réseau.

### Présenter les deux routeurs

{{step:ch14-ospf-orvalle}}

- `router ospf 1` : le `1` est un numéro local, il n'a pas à être le même en face ;
- `router-id 1.1.1.1` est le **nom** du routeur dans la carte. Il ressemble à une adresse, ce n'en est pas une. Choisissez-le vous-même : sinon, OSPF en prend une au hasard de vos interfaces ;
- `network 10.0.0.0 0.0.0.3 area 0` : « active OSPF sur mes interfaces dont l'adresse est dans ce réseau ». La **zone 0** est la zone centrale ; un petit réseau n'a besoin que d'elle ;
- `passive-interface default` puis deux `no passive-interface` : « ne dis bonjour nulle part, sauf ici et là ».

::: question
`0.0.0.3` ? On dirait un masque à l'envers.
:::

C'en est un. OSPF et les listes d'accès emploient un **masque générique** (*wildcard*) : `0` signifie « ce nombre doit correspondre », `255` « peu importe ». Pour le calculer, soustrayez le masque ordinaire de `255.255.255.255` : 255 − 252 = 3. Pour un `/24`, cela donne `0.0.0.255`.

::: warning
`passive-interface default` est un réflexe à prendre tout de suite. Sans lui, votre routeur dit bonjour sur **toutes** ses interfaces, y compris du côté de l'opérateur, et quiconque répond poliment peut lui apprendre de fausses routes. Nous jouerons ce mauvais tour au chapitre 34.
:::

De l'autre côté :

{{step:ch14-ospf-reserves}}

`from LOADING to FULL` : les deux routeurs ont fini d'échanger leurs descriptions. Ils ont désormais la **même carte**.

{{step:ch14-voisin}}

`FULL`, et un compte à rebours de quarante secondes qui repart à chaque bonjour. C'est l'état que l'on veut voir. (`BDR` désigne le remplaçant du porte-parole élu sur cette liaison ; à deux, cela n'a guère d'importance.)

### Que savent-ils ?

{{step:ch14-appris-orvalle}}

`O`, pour OSPF : `R-ORVALLE` a **appris** l'existence de `10.2.0.0/24`. Personne ne lui a écrit cette ligne. Entre crochets, `[110/2]` : 110 est la confiance accordée à OSPF, 2 est la distance.

::: info
La **distance administrative** départage deux sources qui annoncent le même réseau : 0 pour un réseau raccordé, 1 pour une route statique, 110 pour OSPF. Le plus petit nombre gagne. Une route écrite à la main l'emporte donc sur une route apprise.
:::

Et en face ?

{{step:ch14-appris-reserves}}

Il connaît le réseau de transit, mais pas la caisse ! C'est normal : `R-ORVALLE` ne raconte que ses **propres** liaisons. Les pièces du musée, lui-même ne les connaît que par une route statique. Demandons-lui de partager aussi celle-là :

{{step:ch14-redistribuer}}

{{step:ch14-appris-musee}}

`O E2` : une route *externe*, venue d'un autre monde (ici, une route statique) et **redistribuée** dans OSPF.

{{step:ch14-inventaire}}

Quatre étapes, et l'inventaire des Réserves est en ligne. Au téléphone, on vous demande si vous êtes *vraiment* sûr que ça va durer.

### Débrancher, pour voir

{{step:ch14-coupure}}

`from FULL to DOWN`. Et au musée, à l'instant même :

{{step:ch14-oubliee}}

La route a **disparu**. Une route statique, elle, aurait pu continuer d'indiquer un chemin qui ne mène nulle part. Voilà ce qu'on achète avec un protocole de routage : la carte se corrige toute seule.

On rebranche, et tout revient, sans une seule commande de routage :

{{step:ch14-retablir}}

::: error
**Les voisins restent en `INIT`, `2WAY` ou `EXSTART`, ou ne se voient pas du tout.** Les deux bouts doivent être d'accord sur : le réseau et le masque de la liaison, la zone, les délais Hello et Dead, et la taille maximale des paquets (MTU). `EXSTART` qui s'éternise désigne presque toujours la dernière. Et s'il n'y a rien du tout, vérifiez que l'interface n'est pas `passive`.
:::

### Exercice

Depuis `SRV-MUSEE`, tracez le chemin jusqu'à `PC-RESERVES`. Pour chaque étape, dites quel équipement répond, et par quelle sorte de route (`C`, `S` ou `O`) il a su où envoyer la suite.

::: info
**Correction.**

{{step:ch14-ex}}

1. `10.1.50.1`, `SW-COEUR` : la destination lui est inconnue, il suit sa route par défaut (`S*`) ;
2. `10.1.100.2`, `R-ORVALLE` : il connaît `10.2.0.0/24` par OSPF (`O`) ;
3. `10.0.0.2`, `R-RESERVES` : ce réseau est à lui (`C`) ;
4. `PC-RESERVES`.
:::

### En résumé

- Une route **statique** est simple et immobile ; un protocole de routage s'adapte.
- OSPF : des voisins qui se disent bonjour, une carte commune, le plus court chemin.
- `router-id` choisi à la main, `network … area 0`, et `passive-interface default` par principe.
- `show ip ospf neighbor` doit dire `FULL` ; `show ip route ospf` montre ce qui a été appris.
- `redistribute static subnets` partage dans OSPF les routes écrites à la main.
