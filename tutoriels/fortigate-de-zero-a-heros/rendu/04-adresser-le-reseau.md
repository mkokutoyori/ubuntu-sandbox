## Adresser le réseau

Notre FortiGate sait désormais se faire comprendre ; il reste à lui apprendre à **voir** son réseau. Dans ce chapitre, nous allons réaliser les deux premières des trois étapes du fil conducteur : donner une **adresse** à chaque interface, puis dire au pare-feu **où est le reste du monde** grâce à une route par défaut.

### Une adresse par interface

Chaque branchement du FortiGate est une **interface**, et chaque interface appartient à un réseau. Pour qu'il y ait une conversation possible, le FortiGate doit avoir *une adresse sur chaque réseau* : `wan1` dans le réseau de l'opérateur, `port1` dans le LAN, `port2` dans la DMZ. Cette adresse sera aussi la **passerelle** (*gateway*) de toutes les machines de ce réseau, c'est-à-dire la porte qu'elles emprunteront pour en sortir.

Voici notre plan d'adressage :

| Interface | Réseau | Adresse du FortiGate | Rôle |
|-----------|--------|----------------------|------|
| `wan1` | `203.0.113.0/30` | `203.0.113.2` | vers Internet (l'opérateur est en `.1`) |
| `port1` | `192.168.10.0/24` | `192.168.10.1` | passerelle du LAN |
| `port2` | `192.168.20.0/24` | `192.168.20.1` | passerelle de la DMZ |

::: question
C'est quoi ce `/30` ?
:::

C'est la notation **CIDR** du masque : `/30` signifie que les 30 premiers bits sont l'adresse du réseau, il ne reste donc que 2 bits pour les machines, soit quatre adresses dont deux utilisables. C'est exactement ce qu'il nous faut pour relier deux équipements (l'opérateur et nous) : on n'en gâche pas davantage. À l'inverse, `/24` laisse 8 bits pour les machines : 254 adresses utilisables. FortiOS, lui, demande le masque en écriture décimale (`255.255.255.252`, `255.255.255.0`).

### Configurer les interfaces

Nous donnons à chaque interface un alias (un nom parlant), un mode d'adressage statique, son adresse, et la liste des **accès administratifs** autorisés (`allowaccess`) :

```fortios
FGT-01 # config system interface
FGT-01 (interface) # edit wan1
FGT-01 (wan1) # set alias "INTERNET"
FGT-01 (wan1) # set mode static
FGT-01 (wan1) # set ip 203.0.113.2 255.255.255.252
FGT-01 (wan1) # set allowaccess ping
FGT-01 (wan1) # next
FGT-01 (interface) # edit port1
FGT-01 (port1) # set alias "LAN"
FGT-01 (port1) # set mode static
FGT-01 (port1) # set ip 192.168.10.1 255.255.255.0
FGT-01 (port1) # set allowaccess ping https ssh
FGT-01 (port1) # next
FGT-01 (interface) # edit port2
FGT-01 (port2) # set alias "DMZ"
FGT-01 (port2) # set mode static
FGT-01 (port2) # set ip 192.168.20.1 255.255.255.0
FGT-01 (port2) # set allowaccess ping
FGT-01 (port2) # next
FGT-01 (interface) # end
```

Le paramètre `allowaccess` mérite qu'on s'y arrête. Il décide **quels services du FortiGate** répondent sur cette interface :

- `ping` : le FortiGate répond aux pings ;
- `https` et `ssh` : on peut l'administrer par la GUI et en SSH ;
- (`http`, `telnet`, `snmp`, `fgfm`… existent aussi.)

Nous avons volontairement mis `ping https ssh` sur `port1` seulement : on n'administre le pare-feu que depuis le LAN. Et `wan1` n'accepte que le ping : jamais d'administration depuis Internet.

::: warning
`allowaccess` est la première chose que regarde un auditeur. Une administration `https` ou `ssh` ouverte sur l'interface WAN est une faute grave : elle expose l'interface d'administration à toute la planète. Nous y reviendrons dans la partie 8.
:::

Relisons le résultat :

```fortios
FGT-01 # show system interface wan1
config system interface
    edit "wan1"
        set vdom "root"
        set ip 203.0.113.2 255.255.255.252
        set allowaccess ping
        set type physical
        set alias "INTERNET"
        set role wan
        set snmp-index 8
    next
end
```

Notez que FortiOS a ajouté `set role wan`. Le **rôle** est une étiquette (`lan`, `wan`, `dmz`, `undefined`) qui influence certains réglages par défaut dans la GUI ; il ne change rien au filtrage.

### Premier test : le LAN voit son pare-feu

Reprenons le test qui échouait au chapitre 2. `PC-ADMIN` essaie de joindre sa passerelle :

```console
root@pc-admin:~# ping -c 2 192.168.10.1
PING 192.168.10.1 (192.168.10.1) 56(84) bytes of data.
64 bytes from 192.168.10.1: icmp_seq=1 ttl=64 time=0.007 ms
64 bytes from 192.168.10.1: icmp_seq=2 ttl=64 time=0.004 ms

--- 192.168.10.1 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.004/0.005/0.007/0.001 ms
```

Victoire : zéro perte. Le poste atteint le FortiGate, parce que `port1` a maintenant l'adresse `192.168.10.1` **et** autorise le ping. Les deux conditions étaient nécessaires : essayez de retirer `ping` de `allowaccess` pour voir la différence.

Depuis le FortiGate lui-même, on peut aussi pinger l'opérateur, avec `execute ping` :

```fortios
FGT-01 # execute ping 203.0.113.1
PING 203.0.113.1 (203.0.113.1): 56 data bytes
64 bytes from 203.0.113.1: icmp_seq=0 ttl=255 time=0.0 ms
[... 5 lignes omises ...]
--- 203.0.113.1 ping statistics ---
5 packets transmitted, 5 packets received, 0% packet loss
round-trip min/avg/max = 0.0/0.0/0.0 ms
```

Au passage, le FortiGate a *appris* l'adresse matérielle (MAC) de son voisin. On lit ce carnet avec `get system arp` :

```fortios
FGT-01 # get system arp
Address           Age(min)   Hardware Addr      Interface
192.168.10.10     0          02:00:00:00:00:2a port1
192.168.10.11     0          02:00:00:00:00:2e port1
192.168.20.10     0          02:00:00:00:00:32 port2
203.0.113.1       0          02:00:00:00:00:05 wan1
```

On y voit le routeur de l'opérateur sur `wan1`, et notre poste sur `port1`. Voilà le **voisinage direct** : les machines du même réseau local, que le FortiGate joint sans aucun routage.

### Une route par défaut

Le FortiGate sait joindre ses voisins directs. Mais pour un paquet à destination de `198.51.100.10` (Internet), il ne connaît rien : aucune de ses interfaces n'est dans ce réseau. Il faut lui indiquer un **prochain saut** (*next hop*) : le routeur capable de transmettre le paquet plus loin. Comme on ne peut pas lister tout Internet, on écrit **une route par défaut** : « tout ce que tu ne connais pas, envoie-le à l'opérateur ».

On l'écrit sous la forme d'une **route statique** : destination `0.0.0.0/0` (c'est-à-dire « n'importe où »), via la passerelle `203.0.113.1`, en sortant par `wan1` :

```fortios
FGT-01 # config router static
FGT-01 (static) # edit 1
new entry '1' added
FGT-01 (1) # set dst 0.0.0.0 0.0.0.0
FGT-01 (1) # set gateway 203.0.113.1
FGT-01 (1) # set device "wan1"
FGT-01 (1) # next
The destination is set to 0.0.0.0/0 which means all IP addresses.
FGT-01 (static) # end
```

Remarquez `edit 1` : une route statique est identifiée par un **numéro**, que vous choisissez (ici 1). À l'enregistrement, le FortiGate nous rappelle la portée de ce que nous venons d'écrire : une destination `0.0.0.0/0` signifie « toutes les adresses IP ». Ce n'est pas une erreur, c'est exactement ce que nous voulons. Relisons :

```fortios
FGT-01 # show router static
config router static
    edit 1
        set gateway 203.0.113.1
        set device "wan1"
    next
end
```

La ligne `set dst` a disparu ! `0.0.0.0 0.0.0.0` est la destination **par défaut** d'une route statique, et `show` n'affiche que ce qui s'écarte des valeurs par défaut. Pour tout voir, on demande `show full-configuration router static`.

### Lire la table de routage

Pour savoir comment le FortiGate décide réellement, on consulte sa **table de routage** :

```fortios
FGT-01 # get router info routing-table all
Codes: K - kernel, C - connected, S - static, R - RIP, B - BGP

       O - OSPF, IA - OSPF inter area

       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2

       E1 - OSPF external type 1, E2 - OSPF external type 2

       i - IS-IS, L1 - IS-IS level-1, L2 - IS-IS level-2, ia - IS-IS inter area

       V - BGP VPNv4
[... 6 lignes omises ...]

C       192.168.20.0/24 is directly connected, port2

C       203.0.113.0/30 is directly connected, wan1

S*      0.0.0.0/0 [10/0] via 203.0.113.1, wan1, [1/0]
```

Chaque ligne commence par un code qui dit **d'où vient** la route :

- `C` : **connectée** (*connected*), le réseau est directement branché sur une interface ;
- `S` : **statique**, configurée à la main ;
- `S*` : la statique qui sert de **route par défaut** (l'étoile) ;
- les autres (`O` pour OSPF, `B` pour BGP…) apparaîtront dans la partie 5.

Les nombres entre crochets, `[10/0]`, sont la **distance administrative** (10) et la métrique (0) : quand plusieurs routes mènent au même endroit, on préfère celle dont la distance est la plus faible.

Quand un paquet arrive, le FortiGate choisit toujours la route **la plus précise** : celle dont le masque est le plus long. Le réseau `192.168.10.0/24` (24 bits) l'emporte sur `0.0.0.0/0` (0 bit) pour joindre `192.168.10.10`. La route par défaut n'est donc que le dernier recours.

### Et Internet ?

La route est en place. Notre poste atteint-il enfin le serveur « Internet » ?

```console
root@pc-admin:~# ping -c 2 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Non ! Cent pour cent de pertes, alors que tout semble en ordre : adresses, route, passerelle. C'est le **refus implicite** du chapitre 1 qui s'applique. Le FortiGate a bien reçu le paquet de `PC-ADMIN`, il sait où l'envoyer, mais *aucune politique de sécurité ne l'y autorise*. Il le jette sans rien dire.

::: remember
Un FortiGate qui **route** correctement ne fait pas passer le trafic pour autant. Routage et autorisation sont deux étapes distinctes : la route répond à « par où ? », la politique répond à « as-tu le droit ? ». Une panne de connectivité vient presque toujours de l'une des deux.
:::

C'est notre prochain chantier : la partie 2 est entièrement consacrée aux politiques.

### Exercices

1. `PC-ADMIN` a l'adresse `192.168.10.10/24`. Un collègue lui donne pour passerelle `192.168.20.1`, « l'autre adresse du pare-feu ». Le poste aura-t-il Internet ? Pourquoi ?
2. La table contient `S* 0.0.0.0/0 via 203.0.113.1, wan1` et `C 192.168.20.0/24 is directly connected, port2`. Par où part un paquet destiné à `192.168.20.10` ? Et à `192.168.25.10` ?
3. On vous demande d'administrer le pare-feu depuis chez vous et on vous propose d'ajouter `https ssh` à l'`allowaccess` de `wan1`. Que répondez-vous, et que proposez-vous à la place ?

::: summary
- Chaque interface reçoit une **adresse** dans le réseau qu'elle dessert ; c'est aussi la **passerelle** des machines de ce réseau.
- `allowaccess` décide quels services d'administration répondent sur l'interface : on limite à ce qui est nécessaire, jamais d'administration sur le WAN.
- Le FortiGate joint ses voisins directs sans route ; pour le reste, il lui faut une **route**, ici une **route statique par défaut** `0.0.0.0/0` via l'opérateur.
- `get router info routing-table all` affiche la table : `C` connectée, `S` statique, `S*` route par défaut. La route la plus précise l'emporte.
- Sans **politique** autorisant la conversation, le paquet est jeté même si la route existe.
:::
