## Percer des portes : le routage entre VLAN

Récapitulons ce que voit Nour depuis ce matin : rien. Elle est dans une pièce sans porte. Les murs tiennent, les couloirs sont prêts ; il est temps de percer.

Mais pas n'importe où. Une porte, dans un réseau, c'est un endroit où l'on *passe*, donc un endroit où l'on peut regarder qui passe. C'est toute la différence avec le réseau à plat.

### Deux façons de faire

Pour aller d'un VLAN à un autre, il faut un équipement qui ait une patte dans chacun. Deux écoles :

- **le routeur au bout d'un trunk** (*router on a stick*). On relie un routeur à un commutateur par un seul trunk, et on découpe son interface en sous-interfaces, une par VLAN. Tout le trafic entre VLAN fait un aller-retour dans ce câble unique ;
- **le commutateur de couche 3**. Certains commutateurs savent router eux-mêmes. Ils le font dans leurs circuits, à pleine vitesse, sans faire ressortir quoi que ce soit.

`SW-COEUR` est de cette seconde espèce. C'est lui qui sera le carrefour du musée, et `R-ORVALLE` ne s'occupera que de l'extérieur.

::: info
La première méthode reste précieuse quand on n'a qu'un petit commutateur et un routeur. La voici, pour le jour où vous en aurez besoin :

```ios
interface GigabitEthernet0/1.10
 encapsulation dot1Q 10
 ip address 10.1.10.1 255.255.255.0
```

Une sous-interface par VLAN, le numéro d'étiquette, une adresse. C'est tout.
:::

### Le serveur d'abord

`SRV-MUSEE` est déjà *branché* dans le VLAN 50, mais il a encore son ancienne adresse. On le déménage, comme votre poste au chapitre 9 :

{{step:ch12-serveur}}

{{step:ch12-avant}}

Injoignable, et on sait pourquoi : votre poste confie ses paquets à `10.1.99.1`, sa passerelle, et celle-ci n'est encore qu'une adresse d'administration. `SW-COEUR` ne route pas.

### Allumer le routage

{{step:ch12-svi}}

- `ip routing` transforme le commutateur en routeur. Sans cette ligne, tout le reste est décoratif, et c'est *l'oubli* classique ;
- chaque `interface vlan` donne à `SW-COEUR` une patte dans une pièce. L'adresse en `.1` y devient la passerelle de tous les habitants.

Vous reconnaissez les SVI du chapitre 5. Une seule servait à *administrer* le commutateur. Plusieurs, avec `ip routing`, en font un carrefour.

{{step:ch12-table}}

Voilà la table de routage d'un commutateur, et elle se lit comme celle d'un routeur. `C`, raccordé : le carrefour connaît d'office toutes les pièces où il a une patte.

{{step:ch12-apres}}

Regardez le `traceroute`, il raconte le voyage : première étape `10.1.99.1`, le carrefour ; deuxième étape, le serveur. Avant, il n'y avait pas d'étape. **C'est là, à l'étape 1, que nous poserons un jour un contrôle.**

::: question
Le premier saut est à `ttl=63` dans le `ping`. C'est grave ?
:::

Au contraire, c'est la signature du passage. Le serveur envoie ses réponses avec un compteur à 64, et chaque routeur traversé en retire un. `63` : un routeur sur le chemin. C'est aussi ce compteur qui empêche un paquet de tourner en rond pour toujours, ce qui manquait tant aux trames du chapitre 10.

### Fermer l'ancienne pièce

La vieille adresse `192.168.1.2` n'a plus de raison d'être, et le VLAN 1 non plus :

{{step:ch12-adieu-vlan1}}

::: warning
Une adresse d'administration qui traîne dans le VLAN 1, c'est une poignée à l'extérieur de la porte. Le VLAN 1 est l'endroit où tombe toute prise oubliée : on ne doit **rien** pouvoir y administrer.
:::

::: error
**`interface Vlan30` reste `down/down` alors que j'ai tapé `no shutdown`.** Une interface de VLAN ne s'allume que si le VLAN **existe** (`vlan 30`) *et* si au moins une prise active le transporte : un poste branché, ou un trunk qui l'admet. Un carrefour ne perce pas de porte vers une pièce sans murs.
:::

### Exercice

Faites le même ménage sur `SW-ACCUEIL` et `SW-ATELIER`. Eux ne routent pas : ils ont donc besoin d'une passerelle, comme de simples postes, et la leur pointe encore vers `192.168.1.1`. Puis prouvez, depuis le serveur, que vous pouvez joindre les deux.

::: info
**Correction.**

{{step:ch12-ex-accueil}}

{{step:ch12-ex-atelier}}

{{step:ch12-ex-verif}}

La réponse des deux commutateurs doit *revenir* dans une autre pièce : c'est la passerelle qui rend ce retour possible. Oubliez-la, et l'aller arriverait quand même, sans que vous receviez jamais rien. Vous avez déjà vu cette histoire, au chapitre 6.
:::

### En résumé

- Passer d'un VLAN à un autre, c'est **router** : il faut une patte dans chacun.
- Sur un commutateur de couche 3 : `ip routing`, puis une `interface vlan` par pièce ; son adresse devient la passerelle.
- `show ip route` sur un commutateur se lit comme sur un routeur.
- Une SVI ne s'allume que si son VLAN existe et qu'une prise active le transporte.
- Un commutateur qui ne route pas a besoin de `ip default-gateway`.
