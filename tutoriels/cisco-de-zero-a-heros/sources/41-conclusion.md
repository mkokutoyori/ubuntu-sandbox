## Et maintenant ?

Au premier chapitre, un garçon de treize ans branchait un câble sous une vitrine et regardait votre caisse. Vous vous êtes assis à sa place, et vous l'avez vue aussi.

Regardez le chemin parcouru. Vous savez ce qui se passe dans un commutateur entre deux clignotements. Vous avez bâti des pièces, percé des portes, relié un second bâtiment, et fait mourir un routeur, puis un opérateur, sans que Nour lève la tête. Vous savez qui a changé quoi, et à quelle heure. Vous avez attaqué votre propre réseau, prise par prise, puis refermé derrière vous. Et quand quelqu'un dit « ça ne marche pas », vous ne tapez plus au hasard : vous suivez le paquet.

Beaucoup de réseaux tiennent debout parce que personne n'ose y toucher. Le vôtre tient debout parce que vous savez pourquoi.

### Les dix règles à garder

S'il ne devait rester qu'une feuille de ce livre, collez celle-ci à l'intérieur de la porte de l'armoire.

1. **Regarder avant de toucher.** `show` ne casse jamais rien.
2. **Une chose à la fois**, et une corde de rappel (`reload in`) quand on travaille à distance.
3. **Pas de `[OK]`, pas de souvenir.** On enregistre, et on garde une copie ailleurs.
4. **Un nom par personne.** Un mot de passe partagé, c'est un coupable introuvable.
5. **Rien dans le VLAN 1**, et les prises inutilisées sont éteintes.
6. **Un trunk se dit des deux côtés**, avec une liste de VLAN et un VLAN natif vide.
7. **La racine de spanning-tree se choisit.** Sinon, c'est le plus vieil appareil qui commande.
8. **Un secours qu'on n'a pas essayé n'est pas un secours.**
9. **On n'ouvre que ce qui sert**, et on le prouve en montrant que le reste ne passe pas.
10. **La même heure partout, et les journaux ailleurs.** C'est ce qui reste quand tout le reste a brûlé.

### Ce que le laboratoire ne vous a pas montré

Il faut être honnête avec vous. Un simulateur est un excellent professeur et un piètre menteur. Voici où la réalité vous attend.

**Le matériel.** Dans la vraie vie, les pannes ont un corps : un câble pincé dans une porte, un module optique sale, une alimentation qui siffle, un commutateur posé sur un radiateur. Avant de soupçonner OSPF, regardez les voyants. Et prévoyez deux alimentations, sur deux prises, dont l'une secourue.

**Les versions.** Une commande apparaît, disparaît ou change de nom d'un modèle à l'autre. Ce livre vous donne l'idée ; la documentation de **votre** version donne la lettre. Le `?`, lui, ne ment jamais sur la machine que vous avez devant vous.

**Le temps.** Ici, tout répond en quelques microsecondes et converge en un clin d'œil. En vrai, un commutateur met plusieurs minutes à démarrer, et ces minutes-là sont très longues.

**Les mises à jour.** Nous n'avons jamais changé la version d'un équipement. C'est pourtant l'un des gestes de sécurité les plus importants : lisez les avis de sécurité du constructeur, et planifiez. Un pare-feu parfait sur un système troué est un trou parfaitement filtré.

**Les gens.** Vous passerez plus de temps à expliquer qu'à configurer. C'est normal, et c'est la partie du métier qui ne s'automatise pas.

### Pour aller plus loin

Il reste de grands territoires que nous n'avons pas traversés. En voici la carte.

| Le sujet | En un mot | Quand y penser |
|---|---|---|
| **IPv6** | des adresses pour tout le monde, et plus besoin de NAT | tout de suite : vos postes le parlent déjà entre eux |
| **802.1X** | la prise demande qui vous êtes avant de s'ouvrir | quand on ne peut pas surveiller toutes les prises |
| **MPLS** | un réseau d'opérateur loué pour relier ses propres sites | quand les sites se comptent par dizaines |
| **La qualité de service** | faire passer la voix avant les sauvegardes | dès qu'il y a des téléphones sur le réseau |
| **Le Wi-Fi d'entreprise** | des bornes pilotées ensemble, un réseau par usage | le jour où Adèle demandera « et sans fil ? » |
| **L'automatisation** | des programmes qui configurent cent équipements à l'identique | dès que vous faites la même chose trois fois |
| **Les VRF** | plusieurs tables de routage dans un seul routeur | quand un VLAN ne suffit plus à séparer deux mondes |

Dans la même collection, le livre sur **IPsec** prend la suite du chapitre 35, et celui sur le **syslog** la suite du chapitre 22.

### Entretenir ses réflexes

Ce que l'on ne pratique pas s'efface. Trois habitudes suffisent :

- **cassez**. Reprenez `06-fin-partie-5.json`, demandez à un collègue de modifier une ligne, une seule, n'importe où. Chronomètre en main. Puis échangez les rôles ;
- **lisez les journaux d'un réseau qui va bien**, une fois par semaine. Le jour de la panne, vous reconnaîtrez ce qui n'y était pas ;
- **tenez votre plan à jour.** Un plan faux est pire que pas de plan du tout. `show cdp neighbors` est là pour vous rappeler à l'ordre.

::: question
Et le musée, que devient-il ?
:::

Il a rouvert sa galerie. Sous la vitrine de l'écrivain à plume, la prise est toujours là. Elle donne une adresse en `10.1.40`, elle mène à Internet, et à rien d'autre. Adèle a tenu à ce qu'on n'y mette pas de ruban adhésif.

Nour a changé la vitre de son téléphone et ne s'en sert plus pour les réservations. Firmin dit que l'armoire clignote « plus calmement », et personne n'a osé le contredire. Basile a son propre compte, avec les droits de regarder. Il regarde beaucoup. L'autre jour, il a trouvé avant vous une prise dont le compteur d'erreurs montait : c'était un câble, pincé derrière un orgue de Barbarie.

Un dimanche, en fin d'après-midi, un message est arrivé sur l'adresse de contact : « Bonjour madame, je suis revenu. J'ai rebranché mon ordinateur au même endroit. Je ne vois plus rien du tout. Bravo ! Est-ce que vous prenez des stagiaires ? »

Adèle a imprimé le message, l'a épinglé dans le local technique, juste au-dessus du tableau blanc, et vous a regardé.

« Il commence quand ? »

Bonne route, et que vos réseaux soient ennuyeux.
