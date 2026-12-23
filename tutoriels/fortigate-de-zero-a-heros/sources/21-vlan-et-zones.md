# Partie 6 : Au plus près des usages {.part}

::: part-intro
Jusqu'ici, notre pare-feu raisonnait en câbles et en adresses. Mais la direction, elle, parle de **personnes** (« les conseillers peuvent… »), de **populations** (« les visiteurs ne doivent pas… ») et de **contenus** (« personne ne télécharge de virus »). Dans cette partie, nous allons apprendre au FortiGate à parler cette langue : découper un réseau sans tirer un câble de plus, reconnaître *qui* est derrière un poste, publier plusieurs services sur une seule adresse, et regarder dans le trafic chiffré sans franchir la ligne rouge.
:::

## VLAN et zones : découper sans recâbler

La Caisse vient d'ouvrir une agence à **Clairval**. Les locaux sont jolis, mais l'électricien n'a prévu qu'**un seul câble** entre le local technique, où trône le FortiGate, et le commutateur de l'étage. Or sur ce commutateur vont se brancher quatre populations qui n'ont rien à faire ensemble : les guichets, les conseillers, les visiteurs venus utiliser la borne en libre-service, et le serveur d'annuaire de l'agence.

Faut-il quatre câbles, quatre commutateurs, et quatre ports du pare-feu ? Non : il existe une façon élégante de faire passer quatre réseaux dans un seul câble. Ce sont les **VLAN**.

### Un nouveau laboratoire

Importez le fichier `12-clairval-depart.json`. Nous y resterons pendant toute cette partie.

<figure><img src="figures/clairval.svg" alt="Le laboratoire de l'agence de Clairval"/><figcaption>Le laboratoire de l'agence de Clairval</figcaption></figure>

| Machine | Rôle | Adresse |
|---------|------|---------|
| `FGT-CLV` | le FortiGate de l'agence, neuf | à configurer |
| `SW-CLV` | un commutateur Cisco, neuf lui aussi | |
| `PC-GUICHET` | un poste de guichet | `10.60.10.10` |
| `PC-CONSEIL` | un poste de conseiller | `10.60.40.10` |
| `PC-VISITEUR` | la borne en libre-service | `10.60.20.10` |
| `SRV-AD` | l'annuaire Windows de l'agence (domaine `clairval.lan`) | `10.60.30.10` |
| `SRV-RDV`, `SRV-DOC` | deux serveurs web, dans la DMZ | `172.16.60.10` et `.20` |
| `R-OPC` | le routeur de l'opérateur | `203.0.113.17` |
| `SITES` | « Internet » : un journal, `actualites.example.com`, et une banque, `banque.example.net` | `198.51.100.20` et `.30` |

Ces machines ont déjà leur adresse et leur passerelle. Ce qui manque, c'est tout ce qui les relie.

### Un VLAN, c'est quoi ?

Un commutateur ordinaire est une grande salle : tous ceux qui y sont branchés s'entendent. Un **VLAN** (*Virtual Local Area Network*, réseau local virtuel) monte des **cloisons** dans cette salle. Deux postes branchés sur le même commutateur, mais placés dans deux VLAN différents, ne s'entendent plus du tout : pour se parler, ils doivent passer par un routeur… ou, mieux, par un pare-feu.

Chaque VLAN porte un numéro, de 1 à 4094. Les ports du commutateur se rangent alors en deux familles :

- un port **d'accès** (*access*) appartient à **un seul** VLAN. C'est là qu'on branche un poste, qui ignore tout de l'affaire ;
- un port **trunk** transporte **plusieurs** VLAN. C'est là qu'on branche un autre commutateur, ou notre pare-feu.

::: question
Si quatre VLAN voyagent dans le même câble, comment le pare-feu sait-il à qui appartient chaque trame ?
:::

Grâce à une **étiquette**. Sur un trunk, chaque trame Ethernet est marquée de quatre octets supplémentaires qui portent, entre autres, le numéro du VLAN. Cette norme s'appelle **802.1Q** (on dit « dot1q »). Pensez aux bagages dans un aéroport : tous prennent le même tapis roulant, mais chacun porte une étiquette qui dit pour quel vol il est.

### Côté commutateur

Voyons d'abord l'état du commutateur neuf :

{{step:ch20-switch-avant}}

Un seul VLAN, le numéro 1, et tous les ports dedans : la grande salle sans cloisons. Créons nos quatre VLAN :

{{step:ch20-switch-vlans}}

Puis rangeons chaque poste dans le sien. Nous retrouvons la CLI de Cisco, avec son mode de configuration et ses `exit` ; elle ressemble beaucoup à celle de FortiOS, à ceci près que les réglages s'appliquent ligne à ligne, sans attendre un `end` :

{{step:ch20-switch-acces}}

Reste le port qui monte vers le pare-feu, à passer en trunk :

{{step:ch20-switch-trunk}}

La ligne `switchport trunk allowed vlan 10,20,30,40` mérite qu'on s'y arrête. Sans elle, le trunk transporte **tous** les VLAN, y compris ceux qu'on créera dans trois ans en ayant oublié ce câble. On n'autorise que ce qui sert : c'est la même règle d'or que pour les politiques du pare-feu.

Contrôlons :

{{step:ch20-switch-verif}}

Chaque port est dans son VLAN, et `Fa0/1` est un trunk étiqueté `802.1q`. Le commutateur est prêt.

### Côté FortiGate : des sous-interfaces

D'abord la base, que vous savez faire les yeux fermés depuis le chapitre 4 : un nom, l'interface vers l'opérateur, la DMZ, la route par défaut.

{{step:ch20-base}}

Deux lignes méritent un mot. Un FortiGate sort d'usine avec l'adresse `192.168.1.99` sur `port1` et l'administration ouverte dessus. Ici, `port1` ne sera qu'un porteur de VLAN : on lui **retire** son adresse et ses accès. Une adresse d'usine oubliée, c'est une porte que personne ne surveille.

Et maintenant, la nouveauté. Sur `port1`, nous créons quatre **sous-interfaces**, une par VLAN :

{{step:ch20-vlans}}

Une sous-interface est une interface comme les autres : elle a un nom, une adresse, un `allowaccess`. Deux lignes seulement la distinguent : `interface "port1"`, le port physique qui la porte, et `vlanid`, le numéro de l'étiquette qu'elle reconnaît. Une trame marquée `10` arrive sur `port1` ? Elle entre dans le pare-feu par `VLAN-GUICHET`. Une réponse sort par `VLAN-GUICHET` ? Elle reçoit l'étiquette `10` avant de quitter `port1`.

::: warning
Les numéros doivent être **les mêmes des deux côtés**. Un `vlanid 11` là où le commutateur dit `10`, et le poste ne joint plus sa passerelle, sans le moindre message d'erreur : le pare-feu jette une trame dont il ne connaît pas l'étiquette. Quand un VLAN « ne marche pas », c'est la première chose à comparer.
:::

La table de routage a gagné quatre réseaux :

{{step:ch20-routes}}

Et le guichet joint enfin sa passerelle, à travers le commutateur, le trunk et la sous-interface :

{{step:ch20-ping-passerelle}}

Peut-il joindre son collègue conseiller, branché sur le port d'à côté du même commutateur ?

{{step:ch20-ping-refuse}}

Non, et c'est une excellente nouvelle. Les deux postes sont voisins de câble, mais le seul chemin entre leurs VLAN passe par le pare-feu, et le pare-feu n'a aucune politique qui l'autorise. En cloisonnant, nous avons **obligé** le trafic interne à passer devant le gardien.

::: remember
Un VLAN n'est pas une mesure de sécurité à lui seul : c'est une cloison. Ce qui protège, c'est qu'il n'y ait **qu'une porte** dans cette cloison, et que cette porte soit tenue par un pare-feu.
:::

### Le problème du nombre

Pour donner Internet aux agents, il faudrait une politique depuis `VLAN-GUICHET` et une autre depuis `VLAN-CONSEIL`, identiques. Demain, avec un VLAN pour les gestionnaires et un autre pour l'accueil, il en faudra quatre. Puis on modifiera l'une en oubliant les autres : c'est ainsi que naissent les écarts que les auditeurs adorent.

La réponse de FortiOS est la **zone** : un groupe d'interfaces qui porte un nom, et qu'on utilise dans les politiques à la place des interfaces elles-mêmes.

{{step:ch20-zone}}

Les guichets et les conseillers forment la zone `AGENTS`. Les visiteurs et l'annuaire restent en dehors : ils n'auront pas les mêmes droits, les réunir n'aurait aucun sens.

Deux politiques suffisent maintenant :

{{step:ch20-politiques}}

La première part de la zone. La seconde part directement de l'interface des visiteurs, et ne leur laisse que le web (`HTTP` et `HTTPS`).

{{step:ch20-guichet-sort}}

{{step:ch20-conseil-sort}}

Une politique, deux populations servies. Quant à la borne des visiteurs :

{{step:ch20-visiteur-sort}}

Elle lit le journal, mais l'annuaire de l'agence ne lui répond pas.

::: info
Une interface ne peut entrer dans une zone que si **aucune politique ne la nomme déjà**. C'est la même contrainte que pour le SD-WAN du chapitre 18, et la même morale : on décide des zones **avant** d'écrire les politiques, pas après.
:::

### Et à l'intérieur de la zone ?

Les guichets et les conseillers sont dans la même zone. Peuvent-ils se parler pour autant ?

{{step:ch20-intrazone-refuse}}

Non. Relisez la définition de la zone : `set intrazone deny`. Ce réglage décide du trafic **entre deux interfaces d'une même zone**. Avec `deny`, la valeur par défaut, il faut une politique, comme partout ailleurs. Avec `allow`, tout passe. Essayons :

{{step:ch20-intrazone-allow}}

{{step:ch20-intrazone-passe}}

Le ping passe. Mais au nom de quelle règle ? Regardons la session :

{{step:ch20-intrazone-session}}

`policy_id=0` : **aucune politique**. Le trafic est passé sans qu'on ait écrit la moindre règle, donc sans restriction de service, sans inspection, et sans journal. Un ver qui attaque un poste du guichet se promènerait chez les conseillers sans croiser personne.

::: audit
Une zone en `intrazone allow` est une ouverture qui **ne figure pas dans la liste des politiques**. Un auditeur qui ne lit que `show firewall policy` passe à côté. Demandez toujours aussi `show system zone`, et faites justifier chaque `allow`.
:::

Refermons, et vidons les sessions ouvertes entre-temps, car une session en cours survit au changement de règle :

{{step:ch20-intrazone-deny}}

{{step:ch20-intrazone-referme}}

### Quelques règles de bonne hygiène

- **Un VLAN par population**, et non par étage ou par bâtiment : c'est le niveau de confiance qui compte, pas la géographie.
- **On n'utilise pas le VLAN 1** pour des postes. C'est celui où tombent tous les ports qu'on a oublié de configurer.
- **On ferme les ports inutilisés** du commutateur (`shutdown`), ou on les range dans un VLAN sans issue. Une prise murale active dans une salle d'attente est une porte ouverte.
- **On note la correspondance** VLAN, réseau, population dans un document tenu à jour. Le jour où tout tombe, ce tableau vaut de l'or.

À ce stade, le laboratoire est dans l'état du point de contrôle `13-clairval-vlan.json`.

### Exercices

1. Le commutateur et le pare-feu sont d'accord sur le VLAN 20, mais la borne des visiteurs ne joint plus sa passerelle depuis qu'un collègue a « fait un peu de ménage » sur le trunk. Quelle commande tapez-vous en premier, et que cherchez-vous ?
2. La direction veut que les conseillers puissent imprimer sur une imprimante du VLAN des guichets (`10.60.10.50`, port TCP 9100), et rien d'autre. Faut-il passer la zone en `intrazone allow` ? Écrivez la politique.
3. Pourquoi avoir laissé `SRV-AD` hors de la zone `AGENTS` ?

::: summary
- Un **VLAN** cloisonne un commutateur ; un port **d'accès** appartient à un VLAN, un **trunk** en transporte plusieurs, étiquetés selon la norme **802.1Q**.
- Sur le FortiGate, chaque VLAN devient une **sous-interface** (`set interface` + `set vlanid`), avec sa propre adresse et ses propres politiques.
- Cloisonner **oblige** le trafic interne à passer par le pare-feu.
- Une **zone** regroupe des interfaces qui ont les mêmes droits : moins de politiques, moins d'écarts.
- `intrazone allow` laisse tout passer à l'intérieur d'une zone, **sans politique et sans journal** : à justifier, toujours.
:::
