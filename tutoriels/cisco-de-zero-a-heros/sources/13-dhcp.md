## Le standard : DHCP

Il reste deux postes sans adresse valable, celui de Nour et celui d'Adèle, plus tous les visiteurs présents et à venir. Vous pourriez les faire un par un. Puis recommencer au prochain ordinateur. Puis chercher qui a pris l'adresse de qui, un vendredi.

### Demander son adresse

**DHCP** (*Dynamic Host Configuration Protocol*) est le standard téléphonique du réseau. Un poste qui s'allume ne sait rien : ni qui il est, ni où il est, ni à qui parler. Alors il crie, et la conversation tient en quatre répliques :

<figure><img src="figures/dora.svg" alt="Découverte, offre, demande, accusé : les quatre messages de DHCP"/><figcaption>Quatre messages, et le poste a une adresse, un masque, une passerelle</figcaption></figure>

Les Anglais retiennent l'initiale de chaque message, *Discover, Offer, Request, Acknowledge* : **DORA**.

::: question
Pourquoi redemander (*Request*), puisqu'on vient de lui offrir une adresse ?
:::

Parce qu'il peut y avoir plusieurs standards, donc plusieurs offres. Le poste annonce à tout le monde laquelle il prend, et les autres remballent la leur. Gardez cette phrase dans un coin de votre tête : *le poste accepte l'offre de n'importe qui*. Quelqu'un s'en servira, au chapitre 29.

### Installer le standard

Le premier message est une diffusion : elle ne sort donc pas du VLAN. Cela tombe bien, `SW-COEUR` a une patte dans chacun. C'est lui qui tiendra le standard.

D'abord, ce qu'il ne faut **pas** distribuer :

{{step:ch13-exclure}}

Les dix premières adresses de chaque réseau sont réservées : la passerelle, et de la marge pour une imprimante ou une borne à adresse fixe. Puis un carnet d'adresses par pièce :

{{step:ch13-pools}}

- `ip dhcp pool` ouvre un carnet, dont le nom n'est là que pour vous ;
- `network` dit quelles adresses il contient. **Et c'est aussi ce qui relie le carnet à la pièce** : le standard choisit le carnet dont le réseau correspond à l'interface par laquelle la demande est arrivée ;
- `default-router` est la passerelle à annoncer.

::: warning
Excluez **avant** de créer le carnet. Entre les deux commandes, le standard est déjà ouvert, et il pourrait donner l'adresse d'une imprimante au premier venu.
:::

### Nour décroche

Sur `PC-BILLETTERIE`, dans un PowerShell lancé en administrateur, on renonce à l'adresse fixe :

{{step:ch13-nour}}

`10.1.10.11` : la première adresse libre après les dix réservées. Et la passerelle est arrivée avec.

Sur `PC-VISITEUR`, sous Linux, demandons la version bavarde :

{{step:ch13-visiteur}}

Les quatre répliques de DORA, en direct. Le visiteur est dans la même prise que toujours, mais il a obtenu une adresse en `10.1.40.x` : c'est le numéro de sa prise, et lui seul, qui en a décidé. **Il n'a pas choisi sa pièce.**

{{step:ch13-baux}}

Le registre du standard : quelle adresse, à quelle carte réseau, jusqu'à quand. En cas d'incident, c'est ici qu'on répond à « qui avait `10.1.40.11` mardi à onze heures ? ». (L'identifiant commence par `01`, qui veut dire « Ethernet », suivi de l'adresse MAC.)

### La bonne et la mauvaise nouvelle

La bonne :

{{step:ch13-nour-caisse}}

Nour a retrouvé sa caisse. La mauvaise, vous l'avez peut-être vue venir :

{{step:ch13-visiteur-caisse}}

« Mais… il la voit *toujours* ! » s'étrangle Adèle.

::: question
Alors tout ça pour rien ?
:::

Au contraire. Hier, le visiteur était **dans la pièce** de la caisse, et rien au monde ne pouvait l'empêcher de lui parler. Aujourd'hui, il est dans la sienne, et pour atteindre la caisse il doit passer par une porte : `SW-COEUR`. Cette porte est grande ouverte, parce que nous venons de la percer et que nous n'y avons pas encore mis de serrure. Mais elle existe, et il n'y en a qu'une.

« Quand, la serrure ?

— Quand tout marchera. On ne verrouille pas une maison dont on n'a pas fini les couloirs, on y resterait enfermés. C'est la partie 4. En attendant, la galerie reste fermée. »

Elle griffonne sur le tableau blanc, en rouge : **SERRURE GALERIE**.

### Un standard pour plusieurs étages

Et si le standard se trouvait ailleurs, sur un serveur dans une autre pièce ? La diffusion n'y arriverait pas. On charge alors la passerelle de **relayer** la demande, avec une ligne sur l'interface du VLAN concerné :

```ios
interface vlan 10
 ip helper-address 10.1.50.20
```

C'est l'organisation habituelle des grands réseaux : un serveur DHCP central, et un relais dans chaque VLAN. Nous n'en avons pas besoin ici.

::: error
**Le poste a une adresse en `169.254.x.x`.** Il a crié, et personne n'a répondu : c'est l'adresse qu'il se donne à lui-même, faute de mieux. Vérifiez dans l'ordre : le VLAN de la prise, l'interface `vlan` du standard (`up/up` ?), le réseau du carnet, puis s'il reste des adresses libres (`show ip dhcp pool`).
:::

### Exercice

Adèle n'a pas encore d'adresse. Donnez-lui-en une. Puis réfléchissez aux visiteurs : ils passent une heure au musée, et leur adresse leur est réservée pour une journée entière. Un jour d'affluence, le carnet pourrait être vide. Réduisez leur **bail** à deux heures. (Indice : `lease` prend des jours, puis des heures.)

::: info
**Correction.**

{{step:ch13-ex-adele}}

{{step:ch13-ex-bail}}

{{step:ch13-ex-verif}}

`lease 0 2` : zéro jour, deux heures. Les postes déjà servis gardent leur ancien bail jusqu'à ce qu'ils le renouvellent, à la moitié de sa durée.
:::

### En résumé

- DHCP distribue adresse, masque et passerelle en quatre messages : **DORA**.
- On exclut d'abord les adresses fixes, puis on crée un `ip dhcp pool` par réseau.
- C'est le VLAN de la prise qui décide de l'adresse, pas le poste.
- `show ip dhcp binding` dit qui a quoi, et depuis quand : un registre précieux après un incident.
- `ip helper-address` relaie les demandes vers un serveur situé ailleurs.
- Router entre les pièces rétablit le passage pour **tout le monde** : il faudra filtrer.
