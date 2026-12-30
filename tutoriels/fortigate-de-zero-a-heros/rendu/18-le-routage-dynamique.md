# Partie 5 : Continuité et routage avancé {.part}

::: part-intro
Jusqu'ici, nous avons écrit chaque route à la main. Ça marche tant que le réseau reste petit et ne change pas. Dans cette partie, nous allons laisser les équipements **s'échanger leurs routes** eux-mêmes avec le routage dynamique, puis nous construirons la **continuité de service** : plusieurs liens Internet avec SD-WAN, et un second pare-feu qui prend le relais en cas de panne.
:::

## Le routage dynamique : OSPF

Notre pare-feu possède une route par défaut, écrite à la main : « tout ce que je ne connais pas, envoie-le à l'opérateur ». Si l'opérateur change de passerelle, il faut modifier cette route. Et si un autre routeur doit joindre l'un de nos réseaux, quelqu'un doit y écrire une route à la main, puis recommencer à chaque réseau ajouté. C'est la vie d'un administrateur… jusqu'à ce que les routeurs se parlent entre eux.

### Statique ou dynamique ?

| | Routes statiques | Routage dynamique |
|---|------------------|-------------------|
| Qui décide | l'administrateur | les routeurs, par échange de messages |
| Panne d'un lien | la route reste, elle mène au vide | la route disparaît, une autre est choisie |
| Nouveau réseau | à déclarer partout | annoncé automatiquement |
| Complexité | très simple | il faut comprendre le protocole |
| Usage typique | petit réseau, route par défaut | réseau moyen ou grand, plusieurs chemins |

Un **protocole de routage dynamique** est un langage que parlent les routeurs pour se dire : « voici les réseaux que je sais joindre ». FortiOS en connaît plusieurs : **RIP** (très simple, vieillissant), **OSPF** (le standard des réseaux d'entreprise), **BGP** (le protocole d'Internet, entre opérateurs), **IS-IS**. Nous allons faire de l'OSPF.

::: info
Dans la réalité, un opérateur ne parle pas OSPF à ses clients : on utilise **BGP**, ou simplement une route statique. Nous utilisons OSPF avec notre `R-ISP` pour une raison pédagogique : c'est le protocole le plus répandu *à l'intérieur* d'une entreprise (entre un pare-feu, des routeurs de cœur de réseau, des sites), et le mécanisme est le même.
:::

### Comment fonctionne OSPF

OSPF fait trois choses :

1. **Il découvre ses voisins.** Chaque routeur envoie des messages « Hello » sur ses interfaces. Deux routeurs qui s'entendent et sont d'accord sur les paramètres deviennent **voisins**, puis **adjacents** (état `Full` : ils ont échangé toute leur connaissance).
2. **Il échange la carte du réseau.** Chaque routeur décrit ses liens ; tous les routeurs d'une même **aire** obtiennent la même carte. (OSPF est un protocole « à état de liens ».)
3. **Il calcule les meilleurs chemins.** Chaque routeur calcule, à partir de la carte, le chemin de coût le plus faible vers chaque réseau.

Un réseau OSPF est découpé en **aires**. La plus importante est l'**aire 0** (`0.0.0.0`), le cœur : toutes les autres s'y raccordent. Pour notre petit réseau, une seule aire, la 0, suffit.

Chaque routeur s'identifie par un **router-id**, qui ressemble à une adresse IP mais n'en est pas forcément une : c'est son nom dans le protocole. On le fixe toujours à la main pour qu'il ne change pas au gré des adresses.

::: info
Reprenez le point de contrôle `04-vpn-ipsec.json` : la parenthèse du SSL-VPN est refermée, et l'opérateur ne filtre plus Marie.
:::

### Côté opérateur

Commençons par `R-ISP`. Il active OSPF sur le lien qui le relie à nous (`203.0.113.0/30`), et annonce une route par défaut (`default-information originate always`) : « moi, je sais joindre tout le reste ».

```ios
R-ISP>enable
R-ISP#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ISP(config)#router ospf 1
R-ISP(config-router)#router-id 10.255.255.254
R-ISP(config-router)#network 203.0.113.0 0.0.0.3 area 0
R-ISP(config-router)#default-information originate always
R-ISP(config-router)#end
*Dec 22 07:30:30.001: %SYS-5-CONFIG_I: Configured from console by console
```

### Côté FortiGate

Sur `FGT-01`, nous créons d'abord une **interface de bouclage** (*loopback*) : une interface virtuelle toujours « up », qui sert à porter une adresse stable. Puis nous déclarons le processus OSPF :

```fortios
FGT-01 # config system interface
FGT-01 (interface) # edit "lo-ospf"
new entry 'lo-ospf' added
FGT-01 (lo-ospf) # set vdom "root"
FGT-01 (lo-ospf) # set type loopback
FGT-01 (lo-ospf) # set ip 10.255.255.1 255.255.255.255
FGT-01 (lo-ospf) # next
FGT-01 (interface) # end
FGT-01 # config router ospf
FGT-01 (ospf) # set router-id 10.255.255.1
FGT-01 (ospf) # config area
FGT-01 (area) # edit 0.0.0.0
new entry '0.0.0.0' added
FGT-01 (0.0.0.0) # next
FGT-01 (area) # end
FGT-01 (ospf) # config network
FGT-01 (network) # edit 1
new entry '1' added
FGT-01 (1) # set prefix 203.0.113.0 255.255.255.252
FGT-01 (1) # set area 0.0.0.0
FGT-01 (1) # next
FGT-01 (network) # edit 2
new entry '2' added
FGT-01 (2) # set prefix 192.168.10.0 255.255.255.0
FGT-01 (2) # set area 0.0.0.0
FGT-01 (2) # next
FGT-01 (network) # edit 3
new entry '3' added
FGT-01 (3) # set prefix 192.168.20.0 255.255.255.0
FGT-01 (3) # set area 0.0.0.0
FGT-01 (3) # next
FGT-01 (network) # end
FGT-01 (ospf) # set passive-interface "port1" "port2"
FGT-01 (ospf) # end
FGT-01 # show router ospf
config router ospf
    set router-id 10.255.255.1
    config area
        edit 0.0.0.0
        next
    end
    config network
        edit 1
            set prefix 203.0.113.0 255.255.255.252
        next
        edit 2
            set prefix 192.168.10.0 255.255.255.0
        next
        edit 3
            set prefix 192.168.20.0 255.255.255.0
        next
    end
    set passive-interface "port1" "port2"
    config redistribute "connected"
    end
    config redistribute "static"
    end
    config redistribute "rip"
    end
    config redistribute "bgp"
    end
    config redistribute "isis"
    end
end
```

Trois choses à comprendre :

- `config area` : l'aire `0.0.0.0` ;
- `config network` : les réseaux **sur lesquels OSPF s'active**. Une interface dont l'adresse est incluse dans un de ces préfixes parle OSPF et annonce son réseau. Nous annonçons le lien vers l'opérateur et nos deux réseaux privés ;
- `passive-interface "port1" "port2"` : sur ces interfaces, OSPF **annonce** le réseau mais n'envoie **aucun Hello**. C'est un réflexe de sécurité : sur le LAN, aucun routeur n'a de raison de se déclarer voisin, et un pirate qui brancherait un faux routeur ne pourrait pas s'y inviter.

Les blocs `config redistribute`, vides, sont écrits d'office : c'est là qu'on demanderait au FortiGate d'annoncer *aussi* des routes venues d'ailleurs, statiques ou connectées (`set status enable`). Nous n'en avons pas besoin.

::: warning
Une interface passive ne forme jamais d'adjacence. N'y mettez donc jamais l'interface qui mène à votre voisin OSPF (ici `wan1`) : c'est un des grands classiques de « mon voisin n'apparaît pas ».
:::

### L'adjacence

Après quelques secondes (le simulateur avance l'horloge pour nous), les deux routeurs doivent être voisins. Côté FortiGate :

```fortios
FGT-01 # get router info ospf neighbor
OSPF process 0, VRF 0:
Neighbor ID     Pri   State           Dead Time   Address         Interface
10.255.255.254    1   Full/DR         00:00:40    203.0.113.1     wan1
```

`Full` : l'adjacence est complète. Le voisin se présente par son router-id (`10.255.255.254`), joint par `203.0.113.1` sur `wan1`. Même constat côté opérateur :

```ios
R-ISP#show ip ospf neighbor
Neighbor ID     Pri   State           Dead Time   Address         Interface
10.255.255.1      1   FULL/BDR        00:00:40    203.0.113.2     GigabitEthernet0/0
```

Et `R-ISP` a **appris nos réseaux sans que personne ne lui ait écrit de route** :

```ios
R-ISP#show ip route ospf
Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP
       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area
       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2
       E1 - OSPF external type 1, E2 - OSPF external type 2
       i - IS-IS, su - IS-IS summary, L1 - IS-IS level-1, L2 - IS-IS level-2
       ia - IS-IS inter area, * - candidate default, U - per-user static route
       o - ODR, P - periodic downloaded static route, H - NHRP, l - LISP
       a - application route
       + - replicated route, % - next hop override, p - overrides from PfR

Gateway of last resort is not set

O     192.168.10.0/24 [110/2] via 203.0.113.2, 00:00:49, GigabitEthernet0/0
O     192.168.20.0/24 [110/2] via 203.0.113.2, 00:00:49, GigabitEthernet0/0
```

Le code `O` désigne OSPF ; `[110/2]` est la distance administrative (110) et le coût (2). Les deux réseaux `192.168.10.0/24` et `192.168.20.0/24` sont arrivés tout seuls.

### La route par défaut apprise

Que gagne-t-on côté FortiGate ? La route par défaut vient maintenant de l'opérateur. Mais notre route statique, de distance 10, est préférée à l'OSPF, de distance 110. Pour laisser OSPF faire son travail, supprimons la route statique :

```fortios
FGT-01 # config router static
FGT-01 (static) # delete 1
FGT-01 (static) # end
FGT-01 # get router info routing-table all
Codes: K - kernel, C - connected, S - static, R - RIP, B - BGP

       O - OSPF, IA - OSPF inter area

       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2
[... 16 lignes omises ...]

C       203.0.113.0/30 is directly connected, wan1

C       10.255.255.1/32 is directly connected, lo-ospf

S       10.50.0.0/24 [10/0] is directly connected, VPN-Valmont

O*E2    0.0.0.0/0 [110/10] via 203.0.113.1, wan1, 00:00:40, [1/0]
```

La route `O*E2 0.0.0.0/0` est apparue : `O` pour OSPF, `*` pour route par défaut, `E2` pour *external type 2* (une route d'origine extérieure à OSPF, injectée par `default-information originate`). Vue limitée à OSPF :

```fortios
FGT-01 # get router info routing-table ospf
Routing table for VRF=0

O*E2    0.0.0.0/0 [110/10] via 203.0.113.1, wan1, 00:00:40, [1/0]
```

Et la connectivité est intacte :

```console
root@pc-admin:~# ping -c 2 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.
64 bytes from 198.51.100.10: icmp_seq=1 ttl=62 time=0.007 ms
64 bytes from 198.51.100.10: icmp_seq=2 ttl=62 time=0.007 ms

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.007/0.007/0.007/0.000 ms
```

::: remember
Quand deux protocoles connaissent la même destination, c'est la **distance administrative** la plus faible qui l'emporte : connecté (0), statique (10), eBGP (20), OSPF (110), RIP (120), iBGP (200). C'est pourquoi une vieille route statique « oubliée » peut masquer ce que le routage dynamique annonce.
:::

### Pourquoi c'est un sujet d'audit

Le routage dynamique est un point d'entrée discret pour un attaquant : qui parle OSPF sur votre réseau peut détourner votre trafic. Un auditeur vérifie donc trois choses : les interfaces **passives** partout où aucun voisin n'est attendu, l'**authentification** entre voisins quand le protocole la permet, et la liste exacte des **réseaux annoncés** (rien de plus que nécessaire).

À ce stade, le laboratoire est dans l'état du point de contrôle `05-routage-dynamique.json`. Gardez-le : nous le retrouverons au chapitre 33.

### Exercices

1. `get router info ospf neighbor` ne montre aucun voisin, alors que le ping passe entre les deux équipements. Citez trois causes.
2. La table contient une route statique et une route OSPF vers le même réseau. Laquelle sert ? Comment vous servir de cette règle pour garder une route de secours ?
3. Pourquoi déclarer `port1`, l'interface des postes, en `passive-interface` ?

::: summary
- Le **routage dynamique** laisse les routeurs échanger leurs routes ; on s'en sert dès que le réseau grandit ou offre plusieurs chemins.
- **OSPF** découvre des voisins (Hello), échange la carte du réseau (par **aires**, l'aire 0 est le cœur) et calcule les chemins de moindre coût.
- On déclare un **router-id**, les **réseaux** sur lesquels OSPF s'active, et on met en **passive** les interfaces sans voisin.
- `get router info ospf neighbor` doit afficher `Full` ; `get router info routing-table ospf` montre les routes apprises (`O`).
- La route de **distance administrative** la plus faible l'emporte : une route statique masque OSPF.
:::
