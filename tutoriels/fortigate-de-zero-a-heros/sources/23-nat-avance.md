## Le NAT avancé : plusieurs adresses, plusieurs services

Au chapitre 8, nous avons découvert le NAT avec une seule adresse publique et un seul serveur. L'agence de Clairval est mieux dotée : l'opérateur lui a attribué un petit **bloc** d'adresses, `192.0.2.8/29`, soit six adresses utilisables, de `192.0.2.9` à `192.0.2.14`, qu'il achemine vers notre FortiGate.

Et elle a trois envies : faire sortir ses agents avec une adresse reconnaissable, publier **deux** serveurs web, et permettre aux agents d'utiliser le site public de l'agence depuis leur bureau. Cette dernière demande a l'air anodine. Vous verrez, c'est la plus piégeuse.

### Sortir avec une adresse choisie

Pour l'instant, tous nos agents sortent avec l'adresse de `wan1`. Allons le vérifier là où cela compte, dans le journal du serveur visité :

{{step:ch22-avant}}

Imaginons maintenant un partenaire, une chambre de compensation par exemple, qui n'accepte que les connexions venant d'adresses déclarées à l'avance. Si nous lui donnons `203.0.113.18`, nous lui donnons aussi les visiteurs de la borne, qui sortent par la même adresse !

La solution est une **réserve d'adresses** (*IP pool*) :

{{step:ch22-pool}}

On crée une réserve de deux adresses, puis on dit à la politique 1, celle des agents, de s'en servir (`ippool enable` et `poolname`). La politique 2, celle des visiteurs, ne change pas.

{{step:ch22-sortie}}

{{step:ch22-apres}}

Les agents sortent en `192.0.2.10`. Le partenaire peut autoriser la réserve des agents sans ouvrir sa porte à la salle d'attente.

::: question
La réserve contient deux adresses. Pourquoi `192.0.2.10`, et pas `.11` ?
:::

Ce n'est pas un tirage au sort. En mode `overload`, FortiOS convertit l'adresse du poste en nombre, la divise par le nombre d'adresses de la réserve, et prend le **reste**. `10.60.10.10` donne un nombre pair, le reste de la division par 2 est 0 : ce sera la première adresse. Un poste en `.11` aurait la seconde. Un même poste garde ainsi toujours la même adresse de sortie, ce que les sites à identification apprécient.

Il existe d'autres types de réserves :

| Type | Principe | Usage |
|------|----------|-------|
| `overload` | tous partagent les adresses, les ports distinguent les conversations | le cas général |
| `one-to-one` | une adresse publique par poste, ports inchangés | une application qui supporte mal la traduction de port |
| `fixed-port-range` | chaque poste a sa plage de ports, calculable à l'avance | retrouver qui était derrière une adresse **sans** journal |
| `port-block-allocation` | un bloc de ports est prêté à chaque poste | les opérateurs, pour réduire les journaux |

### Deux serveurs, une adresse

Passons à la publication. `SRV-RDV` propose la prise de rendez-vous, `SRV-DOC` un espace documentaire. Tous deux écoutent sur le port 80. Nous pourrions leur donner une adresse publique chacun, mais les adresses IPv4 sont rares et chères ; partageons-en une, en distinguant les services par leur **port** :

{{step:ch22-vips}}

`192.0.2.9:80` mène au serveur de rendez-vous, `192.0.2.9:8080` au serveur documentaire. Notez que `mappedport` vaut 80 dans les deux cas : le visiteur frappe au port 8080, le serveur, lui, n'en sait rien.

Un **groupe de VIP** les réunit ensuite, pour n'écrire qu'une politique :

{{step:ch22-politique}}

::: question
La politique n'autorise que `HTTP`, donc le port 80. Comment le service du port 8080 peut-il passer ?
:::

Souvenez-vous de l'ordre des opérations du chapitre 8 : la traduction de destination a lieu **avant** la recherche de politique. Quand la politique est consultée, le port 8080 est déjà devenu 80. C'est déroutant la première fois, et cela explique bien des « ma règle est pourtant bonne ! ».

{{step:ch22-publie}}

Les deux sites répondent.

### L'épingle à cheveux

Un conseiller veut montrer à une cliente comment prendre rendez-vous. Il tape, depuis son bureau, l'adresse publique du site, celle qui est imprimée sur la brochure :

{{step:ch22-epingle-refus}}

Rien. Pourtant le site fonctionne : toute la ville y accède… sauf l'agence. Ce scénario est si courant qu'il a un nom, le **hairpin NAT**, ou « NAT en épingle à cheveux », parce que le trafic fait demi-tour dans le pare-feu, comme une voiture dans un virage de montagne.

Que s'est-il passé ? La politique 10 dit : « ce qui vient de `wan1` à destination de la VIP est autorisé ». Notre conseiller ne vient pas de `wan1`, il vient de la zone `AGENTS`. Aucune politique ne le concerne : refus implicite. La VIP, elle, a fait son travail, car elle écoute sur toutes les interfaces (`extintf "any"`). Il manque donc seulement l'autorisation :

{{step:ch22-epingle}}

{{step:ch22-epingle-passe}}

La session montre le demi-tour :

{{step:ch22-session}}

`act=dnat` : le poste s'adresse à `192.0.2.9`, le pare-feu renvoie vers `172.16.60.10`, sans que rien ne soit jamais sorti sur Internet.

::: warning
Deux pièges guettent l'épingle à cheveux. Le premier : une VIP dont `extintf` vaut `wan1` n'écoute **que** sur `wan1` ; depuis l'intérieur, elle n'existe pas. Le second survient quand le serveur est dans le **même réseau** que le client : le serveur répond alors directement à son voisin, sans repasser par le pare-feu, et le client reçoit une réponse d'une adresse qu'il n'a jamais contactée. Dans ce cas, il faut aussi `set nat enable` dans la politique, pour forcer la réponse à revenir par le même chemin. C'est une raison de plus de mettre les serveurs dans une DMZ.
:::

::: audit
Chaque VIP est une porte sur Internet. Le contrôle tient en trois questions : quel service sert-elle, qui en est responsable, et la politique associée est-elle limitée au strict nécessaire ? Une VIP **sans** redirection de port expose **tous** les ports du serveur, sous réserve de la politique : à regarder de près.
:::

À ce stade, le laboratoire est dans l'état du point de contrôle `14-clairval-identites.json`.

### Exercices

1. Calculez l'adresse de sortie de `PC-CONSEIL` (`10.60.40.10`) avec notre réserve de deux adresses.
2. On veut publier le serveur documentaire sur `https://192.0.2.12`, sans changer de port. Écrivez la VIP.
3. Un visiteur de la borne se plaint : le site de l'agence ne s'affiche pas. Est-ce une panne ? Que proposez-vous ?

::: summary
- Une **réserve d'adresses** (`config firewall ippool`) choisit l'adresse de sortie d'une politique ; en `overload`, un poste garde toujours la même adresse.
- Plusieurs serveurs peuvent partager **une adresse publique** : les VIP avec redirection de **port** les distinguent, un **groupe de VIP** les réunit dans une politique.
- La politique est cherchée **après** la traduction de destination : elle voit le port réel du serveur.
- L'**épingle à cheveux** permet d'utiliser l'adresse publique depuis l'intérieur : il faut une VIP qui écoute à l'intérieur (`extintf "any"`) **et** une politique depuis la zone interne.
:::
