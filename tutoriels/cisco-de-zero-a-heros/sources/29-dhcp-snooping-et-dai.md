## Les imposteurs : DHCP snooping et DAI

Au chapitre 13, un poste criait : « Y a-t-il quelqu'un pour me donner une adresse ? » Et il croyait **le premier** qui répondait. Vous voyez venir le problème.

### Le faux standard

`PC-INTRUS` a gardé son vrai visage : port-security n'a rien à lui reprocher. Il installe un serveur DHCP, le même logiciel que n'importe quel administrateur, et annonce une passerelle de son invention, `10.1.40.66` :

{{step:ch29-paquet}}

{{step:ch29-faux-serveur}}

À côté, un visiteur ouvre son ordinateur :

{{step:ch29-victime}}

Il a cru l'imposteur. Son adresse vient de l'intrus, et surtout **sa route par défaut** passe par l'intrus. Tout ce qu'il enverra vers Internet traversera la machine d'un inconnu, qui n'aura qu'à lire, puis à faire suivre pour ne pas éveiller de soupçons. On appelle cela l'**homme du milieu**.

Chez vous, personne n'a rien vu. Aucune alarme. La page s'affiche.

### Des prises de confiance

Une remarque toute simple règle l'affaire : le vrai standard habite dans `SW-COEUR`. Une réponse DHCP ne peut donc arriver que par un câble **entre commutateurs**. Si elle entre par une prise de la galerie, elle ment.

C'est tout le **DHCP snooping** : il y a des prises de confiance, et il y a les autres.

{{step:ch29-coeur}}

{{step:ch29-accueil}}

{{step:ch29-atelier}}

- `ip dhcp snooping`, puis la liste des VLAN : il faut **les deux** ;
- `ip dhcp snooping trust` sur les câbles entre commutateurs, et sur **l'agrégat** `Port-channel1`, pas sur ses deux brins ;
- `limit rate 15` : quinze messages DHCP par seconde suffisent largement à un humain ;
- `no … information option` : le commutateur aime ajouter une note au message (l'option 82), que beaucoup de serveurs refusent. On s'en passe ;
- la ligne `arp inspection`, nous y venons.

::: error
La faute classique : activer le snooping et oublier un `trust`. Le vrai standard devient alors un imposteur, et tout le monde perd son adresse, non pas tout de suite, mais au prochain renouvellement. On ne fait jamais ce changement un vendredi.
:::

{{step:ch29-etat}}

Le faux serveur tourne toujours. Le visiteur redemande une adresse :

{{step:ch29-bail}}

{{step:ch29-journal}}

`drop message on untrusted port, message type: DHCPOFFER`. L'offre de l'imposteur est morte dans la prise même où elle est entrée.

### Le registre des locataires

En surveillant les échanges, le commutateur tient un petit carnet. Mais il n'a pas vu ceux d'**avant** son activation : Nour et Adèle ont reçu leur adresse ce matin, il ne les connaît pas. On leur demande de la renouveler :

{{step:ch29-nour}}

{{step:ch29-adele}}

{{step:ch29-liaison}}

::: info
Dans un vrai musée, on ne fait pas le tour des bureaux. On active DHCP snooping le lundi, on laisse les baux se renouveler tout seuls, et on n'active la suite de ce chapitre que le mercredi, quand le carnet est plein.
:::

Telle machine, telle adresse, telle prise, telle pièce. C'est précieux, car il existe un second mensonge.

### Le voleur de nom

Au chapitre 5, un poste criait : « Qui a `10.1.40.1` ? » et n'importe qui pouvait répondre « moi ! ». Il existe même une façon de l'annoncer **sans qu'on vous ait rien demandé**. Un ordinateur poli s'en sert quand il change de carte réseau. Un intrus s'en sert pour voler la place de la passerelle.

**DAI**, *Dynamic ARP Inspection*, compare chaque annonce au carnet. Si l'annonce prétend « `10.1.40.1`, c'est moi » et que le carnet dit autre chose, elle est jetée.

{{step:ch29-dai}}

Essayons :

{{step:ch29-arp-menteur}}

L'intrus a crié deux fois « je suis la passerelle ». Que croit le visiteur ?

{{step:ch29-cache-sain}}

L'adresse qui finit par `:26` est bien celle de `SW-COEUR`. Le mensonge n'est jamais arrivé jusqu'à lui.

{{step:ch29-stats}}

{{step:ch29-journal-dai}}

Entre crochets, le commutateur a noté les quatre éléments du délit : le visage du menteur, l'adresse qu'il a prétendu avoir, et à qui il le disait.

::: remember
DAI s'appuie sur le carnet du DHCP snooping. Une machine à **adresse fixe** n'y figure pas : si vous activez DAI dans sa pièce, elle devient muette. C'est pour cela que nous avons choisi les VLAN `10,20,40`, et pas `50` ni `99`, où tout est fixe.
:::

### Exercice

Nour branche une imprimante réseau à la billetterie, en VLAN 10, et lui donne une adresse fixe. L'imprimante ne répond à personne. Pourquoi ? Proposez deux remèdes, et dites lequel vous préférez.

::: info
**Correction.** Elle n'a rien demandé au standard, elle n'est donc pas dans le carnet, et DAI jette ses réponses ARP. Premier remède : lui faire prendre son adresse par DHCP, avec une **réservation**, pour qu'elle garde toujours la même. Second remède : l'inscrire à la main, avec une liste `arp access-list`. Le premier est meilleur : tout reste écrit à un seul endroit.
:::

### En résumé

- Sans protection, le premier qui répond a raison : au DHCP comme à l'ARP.
- DHCP snooping n'accepte de standard que sur les prises de confiance, et tient un registre.
- DAI compare chaque annonce ARP à ce registre.
- `trust` se pose sur les liens entre commutateurs, et sur l'agrégat, jamais vers un poste.
- Les machines à adresse fixe demandent un traitement à part.
