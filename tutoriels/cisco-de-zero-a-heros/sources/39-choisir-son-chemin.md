## Choisir son chemin

« J'ai une question bête, dit Basile. Si nous sommes branchés aux deux opérateurs, est-ce que *eux* peuvent passer par chez nous ? »

Ce n'est pas une question bête. C'est **la** question.

### Le musée, autoroute malgré lui

Allons voir chez le second opérateur comment il compte joindre le premier :

{{step:ch39-fuite}}

Trois chemins. Lisez le dernier : `64500 64501`. En français : « pour aller chez le premier opérateur, on peut **traverser le musée** ».

Ce n'est pas le chemin préféré, parce que l'autre est plus court. Mais que le point d'échange tombe en panne, et tout le trafic entre deux opérateurs s'engouffrerait dans la ligne de la billetterie. Qui a proposé cela ? Nous :

{{step:ch39-annoncees}}

La seconde ligne n'a rien à faire là. Un routeur BGP répète à ses voisins **tout ce qu'il a appris**. C'est son métier, et c'est ce que l'on attend d'un opérateur. D'un client, certainement pas.

::: warning
Cette erreur a un nom, la **fuite de routes** (*route leak*), et elle n'est pas théorique. Plusieurs fois par an, une petite entreprise ou un petit opérateur annonce par mégarde des routes qui ne sont pas les siennes, et des morceaux entiers d'Internet se mettent à passer par lui. Ses lignes saturent, et des sites connus deviennent injoignables à l'autre bout du monde.
:::

### Ne dire que ce qui est à nous

Une **liste de préfixes** (`ip prefix-list`) ressemble à une liste d'accès, mais elle juge des *annonces*, pas des paquets. Elle se lit de haut en bas, et tout ce qui n'est pas permis est refusé :

{{step:ch39-dehors-orvalle}}

{{step:ch39-dehors-secours}}

`permit 192.0.2.0/24`, rien d'autre, et le mot `out` : voilà ce que nous disons au dehors.

Un filtre ne s'applique pas aux annonces déjà parties. On demande à BGP de les relire, en douceur, sans couper les sessions :

{{step:ch39-relire-orvalle}}

{{step:ch39-relire-secours}}

{{step:ch39-annoncees-apres}}

Une seule ligne, la nôtre.

::: remember
Un client n'annonce **que ses propres adresses**. La liste de préfixes en sortie se pose avant même de monter la session avec un second opérateur, pas après.
:::

::: error
**`clear ip bgp *`, sans le mot `soft`.** Il coupe toutes les sessions et les remonte : plusieurs minutes sans Internet. Le mot qui sauve s'écrit en quatre lettres.
:::

### N'écouter que ce qui est raisonnable

La réciproque vaut aussi : nous n'avons aucune raison de croire tout ce que l'on nous raconte. Personne au-dehors ne peut nous apprendre où se trouvent *nos* adresses, ni des adresses privées :

{{step:ch39-dedans-orvalle}}

{{step:ch39-dedans-secours}}

- `deny 192.0.2.0/24 le 32` : ce bloc et tout morceau de ce bloc. `le` signifie « jusqu'à cette longueur » (*less or equal*) ;
- `permit 0.0.0.0/0 le 24` : tout le reste, pourvu que ce ne soit pas plus petit qu'un `/24`. C'est l'usage sur Internet ;
- `maximum-prefix 1000` : au-delà de mille annonces, la session est coupée. Nous en attendons trois. Un opérateur qui nous en envoie mille a fait une erreur, et notre routeur n'a pas à en mourir.

::: info
**Et si un opérateur ment ?** BGP croit ses voisins, et un AS malveillant peut annoncer le bloc d'un autre : c'est un **détournement** (*hijack*). La parade est collective et s'appelle la **RPKI**. Le propriétaire d'un bloc publie une attestation signée : « `192.0.2.0/24` n'est annoncé que par l'AS 64500 ». Les opérateurs sérieux jettent ce qui la contredit. Le jour où vous aurez un vrai bloc, créez cette attestation : cela prend dix minutes sur le site du registre.
:::

### Choisir par où l'on sort

Les deux opérateurs savent joindre la *Gazette*. Le premier est plus rapide, c'est lui que nous voulons. Or `R-SECOURS` ne voit pas les choses ainsi :

{{step:ch39-avant}}

Il sort par *son* opérateur. C'est logique : à longueur égale, BGP préfère un chemin appris du dehors à un chemin appris d'un collègue.

Le réglage s'appelle la **préférence locale** (*local preference*). C'est une note, 100 par défaut, que tous les routeurs de **notre** AS se partagent, et la plus haute gagne, avant même que l'on compte les AS. Une `route-map` pose cette note sur ce qui arrive :

{{step:ch39-preference}}

{{step:ch39-relire-preference}}

{{step:ch39-preference-vue}}

Colonne `LocPrf` : 200 contre rien, c'est-à-dire 100. Le `>` est passé du côté de `10.1.100.2`. Pour décider par où le musée **sort**, une seule ligne sur un seul routeur a suffi.

### Influencer par où l'on entre

Et le chemin inverse, celui des réponses ? Là, nous ne décidons pas : chaque AS choisit selon ses propres notes. Mais on peut rendre un chemin moins séduisant. Puisque le monde préfère les chemins courts, allongeons celui dont nous ne voulons pas, en y répétant notre propre numéro :

{{step:ch39-detour}}

{{step:ch39-relire-detour}}

{{step:ch39-detour-vu}}

L'un des deux chemins passait par le second opérateur, avec `64502 64500`. Il a disparu. Le second opérateur a lu `64500 64500 64500`, l'a trouvé long, et a préféré nous joindre **par l'intermédiaire du premier** : `64502 64501 64500`. Le monde entre donc par `R-ORVALLE`, et ce n'est plus un hasard.

::: question
Et pourquoi tenir à ce que l'aller et le retour passent par la même porte ?
:::

À cause du carnet du NAT et de celui du pare-feu. Chaque routeur ne connaît que **ses** conversations. Une réponse qui reviendrait par l'autre porte y trouverait un gardien qui n'a jamais entendu parler de la question. Il la jetterait, avec raison.

| Je veux… | L'outil | Qui décide ? |
|---|---|---|
| choisir ma sortie | `local-preference`, sur ce qui **entre** comme annonces | moi |
| peser sur mon entrée | `as-path prepend`, sur ce qui **sort** comme annonces | les autres |

Remarquez le croisement, qui piège tout le monde la première fois. Les paquets vont à contresens des annonces : pour sortir vers un réseau, il faut d'abord que son annonce soit entrée.

### Exercice

Le second opérateur héberge, dans `198.18.2.0/24`, la sauvegarde des photos du musée. Pour **ce seul réseau**, il est absurde de passer par le premier. Faites sortir ce trafic par `R-SECOURS`, sans rien changer au reste.

::: info
**Correction.** Une note encore plus haute, 300, mais seulement pour ce préfixe :

{{step:ch39-ex}}

La `route-map` a deux étages. Le 10 ne concerne que le réseau désigné par la liste. Le 20, vide, laisse passer tous les autres sans y toucher. Oubliez-le, et tout ce qui n'est pas cité est **refusé** : le musée perdrait d'un coup les autres routes du second opérateur.

{{step:ch39-ex-verif}}

`198.18.2.0` sort par `10.1.100.3` avec la note 300, la *Gazette* continue par le premier opérateur avec la note 200.
:::

### En résumé

- Sans filtre, un routeur BGP répète tout : un client à deux opérateurs devient un lieu de passage.
- `prefix-list … out` : n'annoncer que son bloc. `prefix-list … in` et `maximum-prefix` : ne pas tout croire.
- Après un changement de filtre, `clear ip bgp * soft`. Avec `soft`.
- `local-preference` choisit la sortie ; `as-path prepend` influence l'entrée, sans rien garantir.
- L'aller et le retour par la même porte, tant qu'il y a du NAT ou un pare-feu.
