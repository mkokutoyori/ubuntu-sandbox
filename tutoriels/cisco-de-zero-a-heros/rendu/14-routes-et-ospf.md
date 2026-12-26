## Des routes : statiques, puis OSPF

Aux Réserves, on tient l'inventaire sur papier depuis que la fibre de la ville a été posée, *il y a deux ans*, parce que personne n'a jamais su « ce qu'il fallait mettre dedans ». Deux brins de verre, un voyant éteint à chaque bout.

Nous savons ce qu'il faut mettre dedans : des paquets.

### Un couloir entre le cœur et le routeur

D'abord, un détail à régler au musée. `R-ORVALLE` a encore son adresse de `192.168.1.1`, dans une rue où il n'y a plus personne. Et `SW-COEUR` ne sait pas à qui confier ce qui sort du musée.

On construit entre eux un petit réseau qui ne sert qu'à passer, un **réseau de transit**. Il a son propre VLAN, le 100, qui ne sort pas de `SW-COEUR` :

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#vlan 100
SW-COEUR(config-vlan)#name TRANSIT
SW-COEUR(config-vlan)#interface range GigabitEthernet0/1 - 2
SW-COEUR(config-if-range)#switchport mode access
SW-COEUR(config-if-range)#switchport access vlan 100
SW-COEUR(config-if-range)#interface vlan 100
SW-COEUR(config-if)#ip address 10.1.100.1 255.255.255.248
SW-COEUR(config-if)#no shutdown
*Jan  4 07:34:46.411: %LINK-3-UPDOWN: Interface Vlan100, changed state to up
*Jan  4 07:34:46.411: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan100, changed state to up
SW-COEUR(config-if)#exit
SW-COEUR(config)#ip route 0.0.0.0 0.0.0.0 10.1.100.2
SW-COEUR(config)#end
*Jan  4 07:34:46.411: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-ORVALLE>enable
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/1
R-ORVALLE(config-if)#ip address 10.1.100.2 255.255.255.248
R-ORVALLE(config-if)#exit
R-ORVALLE(config)#ip route 10.1.0.0 255.255.0.0 10.1.100.1
R-ORVALLE(config)#end
*Jan  4 07:34:46.411: %SYS-5-CONFIG_I: Configured from console by console
```

Prenez le temps de lire les deux routes, elles se répondent :

- `SW-COEUR` dit : « tout ce que je ne connais pas, je le donne à `10.1.100.2` » ;
- `R-ORVALLE` dit : « tout ce qui commence par `10.1`, je le donne à `10.1.100.1` ». Une seule ligne (`10.1.0.0 255.255.0.0`) couvre d'un coup les pièces 10, 20, 40, 50 et 99, et celles qu'on ajoutera plus tard. On appelle cela un **résumé** de routes, et c'est la récompense d'un plan d'adressage bien rangé.

```console
root@pc-reseau:~# ping -c 3 -q 10.1.100.2
PING 10.1.100.2 (10.1.100.2) 56(84) bytes of data.

--- 10.1.100.2 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.043/0.043/0.043/0.000 ms
root@pc-reseau:~# traceroute -n 10.1.100.2
traceroute to 10.1.100.2 (10.1.100.2), 30 hops max, 60 byte packets
 1  10.1.99.1  0.028 ms  0.028 ms  0.028 ms
 2  10.1.100.2  0.039 ms * *
```

Deux étapes : le carrefour, puis le routeur.

::: info
`2  10.1.100.2  … * *` : un routeur ne répond qu'à un nombre limité de ces questions par seconde, pour ne pas se fatiguer. Deux étoiles après une réponse ne signalent aucune panne.
:::

### Allumer la fibre

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/2
R-ORVALLE(config-if)#description Fibre vers les Reserves
R-ORVALLE(config-if)#ip address 10.0.0.1 255.255.255.252
R-ORVALLE(config-if)#no shutdown
*Jan  4 07:35:53.518: %LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down
R-ORVALLE(config-if)#end
*Jan  4 07:35:53.518: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-RESERVES>enable
R-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-RESERVES(config)#interface GigabitEthernet0/2
R-RESERVES(config-if)#description Fibre vers le musee
R-RESERVES(config-if)#ip address 10.0.0.2 255.255.255.252
R-RESERVES(config-if)#no shutdown
*Jan  4 07:35:53.518: %LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to up
*Jan  4 07:35:53.518: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/2, changed state to up
R-RESERVES(config-if)#end
*Jan  4 07:35:53.518: %SYS-5-CONFIG_I: Configured from console by console
```

Côté musée, l'interface est restée `down` : l'autre bout était encore éteint. Côté Réserves, elle s'allume, et les deux se voient. Le voyant est vert, pour la première fois en deux ans.

```console
root@pc-reserves:~# ping -c 2 -q 10.1.50.20
PING 10.1.50.20 (10.1.50.20) 56(84) bytes of data.

--- 10.1.50.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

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

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#router ospf 1
R-ORVALLE(config-router)#router-id 1.1.1.1
R-ORVALLE(config-router)#passive-interface default
R-ORVALLE(config-router)#no passive-interface GigabitEthernet0/1
R-ORVALLE(config-router)#no passive-interface GigabitEthernet0/2
R-ORVALLE(config-router)#network 10.1.100.0 0.0.0.7 area 0
R-ORVALLE(config-router)#network 10.0.0.0 0.0.0.3 area 0
R-ORVALLE(config-router)#end
*Jan  4 07:35:55.019: %SYS-5-CONFIG_I: Configured from console by console
```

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

```ios
R-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-RESERVES(config)#router ospf 1
R-RESERVES(config-router)#router-id 3.3.3.3
R-RESERVES(config-router)#passive-interface GigabitEthernet0/1
R-RESERVES(config-router)#network 10.0.0.0 0.0.0.3 area 0
*Jan  4 07:35:55.019: %OSPF-5-ADJCHG: Process 1, Nbr 1.1.1.1 on GigabitEthernet0/2 from LOADING to FULL, Loading Done
R-RESERVES(config-router)#network 10.2.0.0 0.0.0.255 area 0
R-RESERVES(config-router)#end
*Jan  4 07:35:55.019: %SYS-5-CONFIG_I: Configured from console by console
```

`from LOADING to FULL` : les deux routeurs ont fini d'échanger leurs descriptions. Ils ont désormais la **même carte**.

```ios
R-ORVALLE#show ip ospf neighbor
Neighbor ID     Pri   State           Dead Time   Address         Interface
3.3.3.3           1   FULL/BDR        00:00:40    10.0.0.2        GigabitEthernet0/2
```

`FULL`, et un compte à rebours de quarante secondes qui repart à chaque bonjour. C'est l'état que l'on veut voir. (`BDR` désigne le remplaçant du porte-parole élu sur cette liaison ; à deux, cela n'a guère d'importance.)

### Que savent-ils ?

```ios
R-ORVALLE#show ip route ospf
Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP
       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area
       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2
       E1 - OSPF external type 1, E2 - OSPF external type 2
       i - IS-IS, su - IS-IS summary, L1 - IS-IS level-1, L2 - IS-IS level-2
       ia - IS-IS inter area, * - candidate default, U - per-user static route
       o - ODR, P - periodic downloaded static route, H - NHRP, l - LISP
       a - application route
       + - replicated route, % - next hop override, p - overrides from PfR

Gateway of last resort is 203.0.113.1 to network 0.0.0.0

      10.0.0.0/8 is variably subnetted, 6 subnets, 5 masks
O        10.2.0.0/24 [110/2] via 10.0.0.2, 00:00:00, GigabitEthernet0/2
```

`O`, pour OSPF : `R-ORVALLE` a **appris** l'existence de `10.2.0.0/24`. Personne ne lui a écrit cette ligne. Entre crochets, `[110/2]` : 110 est la confiance accordée à OSPF, 2 est la distance.

::: info
La **distance administrative** départage deux sources qui annoncent le même réseau : 0 pour un réseau raccordé, 1 pour une route statique, 110 pour OSPF. Le plus petit nombre gagne. Une route écrite à la main l'emporte donc sur une route apprise.
:::

Et en face ?

```ios
R-RESERVES#show ip route ospf
Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP
       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area
       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2
       E1 - OSPF external type 1, E2 - OSPF external type 2
       i - IS-IS, su - IS-IS summary, L1 - IS-IS level-1, L2 - IS-IS level-2
       ia - IS-IS inter area, * - candidate default, U - per-user static route
       o - ODR, P - periodic downloaded static route, H - NHRP, l - LISP
       a - application route
       + - replicated route, % - next hop override, p - overrides from PfR

Gateway of last resort is 203.0.113.17 to network 0.0.0.0

      10.0.0.0/8 is variably subnetted, 5 subnets, 4 masks
O        10.1.100.0/29 [110/2] via 10.0.0.1, 00:00:00, GigabitEthernet0/2
```

Il connaît le réseau de transit, mais pas la caisse ! C'est normal : `R-ORVALLE` ne raconte que ses **propres** liaisons. Les pièces du musée, lui-même ne les connaît que par une route statique. Demandons-lui de partager aussi celle-là :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#router ospf 1
R-ORVALLE(config-router)#redistribute static subnets
R-ORVALLE(config-router)#end
*Jan  4 07:35:55.019: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-RESERVES#show ip route ospf
Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP
       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area
       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2
       E1 - OSPF external type 1, E2 - OSPF external type 2
       i - IS-IS, su - IS-IS summary, L1 - IS-IS level-1, L2 - IS-IS level-2
       ia - IS-IS inter area, * - candidate default, U - per-user static route
       o - ODR, P - periodic downloaded static route, H - NHRP, l - LISP
       a - application route
       + - replicated route, % - next hop override, p - overrides from PfR

Gateway of last resort is 203.0.113.17 to network 0.0.0.0

      10.0.0.0/8 is variably subnetted, 6 subnets, 5 masks
O E2     10.1.0.0/16 [110/20] via 10.0.0.1, 00:00:00, GigabitEthernet0/2
O        10.1.100.0/29 [110/2] via 10.0.0.1, 00:00:00, GigabitEthernet0/2
```

`O E2` : une route *externe*, venue d'un autre monde (ici, une route statique) et **redistribuée** dans OSPF.

```console
root@pc-reserves:~# curl -s http://10.1.50.20/
<html><body><h1>Musee des Automates - caisse et reservations</h1></body></html>
root@pc-reserves:~# traceroute -n 10.1.50.20
traceroute to 10.1.50.20 (10.1.50.20), 30 hops max, 60 byte packets
 1  10.2.0.1  0.015 ms  0.015 ms  0.015 ms
 2  10.0.0.1  0.016 ms  0.016 ms  0.016 ms
 3  10.1.100.1  0.018 ms  0.018 ms  0.018 ms
 4  10.1.50.20  0.037 ms  0.037 ms  0.037 ms
```

Quatre étapes, et l'inventaire des Réserves est en ligne. Au téléphone, on vous demande si vous êtes *vraiment* sûr que ça va durer.

### Débrancher, pour voir

```ios
R-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-RESERVES(config)#interface GigabitEthernet0/2
R-RESERVES(config-if)#shutdown
*Jan  4 07:35:55.019: %OSPF-5-ADJCHG: Process 1, Nbr 1.1.1.1 on GigabitEthernet0/2 from FULL to DOWN, Neighbor Down: Interface down or detached
*Jan  4 07:35:55.019: %LINK-5-CHANGED: Interface GigabitEthernet0/2, changed state to administratively down
*Jan  4 07:35:55.019: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/2, changed state to down
R-RESERVES(config-if)#end
*Jan  4 07:35:55.019: %SYS-5-CONFIG_I: Configured from console by console
```

`from FULL to DOWN`. Et au musée, à l'instant même :

```ios
R-ORVALLE#show ip route 10.2.0.0
% Subnet not in table
```

La route a **disparu**. Une route statique, elle, aurait pu continuer d'indiquer un chemin qui ne mène nulle part. Voilà ce qu'on achète avec un protocole de routage : la carte se corrige toute seule.

On rebranche, et tout revient, sans une seule commande de routage :

```ios
R-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-RESERVES(config)#interface GigabitEthernet0/2
R-RESERVES(config-if)#no shutdown
*Jan  4 07:35:55.019: %LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to up
*Jan  4 07:35:55.019: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/2, changed state to up
*Jan  4 07:35:55.019: %OSPF-5-ADJCHG: Process 1, Nbr 1.1.1.1 on GigabitEthernet0/2 from LOADING to FULL, Loading Done
R-RESERVES(config-if)#end
*Jan  4 07:35:55.019: %SYS-5-CONFIG_I: Configured from console by console
```

::: error
**Les voisins restent en `INIT`, `2WAY` ou `EXSTART`, ou ne se voient pas du tout.** Les deux bouts doivent être d'accord sur : le réseau et le masque de la liaison, la zone, les délais Hello et Dead, et la taille maximale des paquets (MTU). `EXSTART` qui s'éternise désigne presque toujours la dernière. Et s'il n'y a rien du tout, vérifiez que l'interface n'est pas `passive`.
:::

### Exercice

Depuis `SRV-MUSEE`, tracez le chemin jusqu'à `PC-RESERVES`. Pour chaque étape, dites quel équipement répond, et par quelle sorte de route (`C`, `S` ou `O`) il a su où envoyer la suite.

::: info
**Correction.**

```console
root@srv-musee:~# ping -c 3 -q 10.2.0.10
PING 10.2.0.10 (10.2.0.10) 56(84) bytes of data.

--- 10.2.0.10 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.043/0.043/0.043/0.000 ms
root@srv-musee:~# traceroute -n 10.2.0.10
traceroute to 10.2.0.10 (10.2.0.10), 30 hops max, 60 byte packets
 1  10.1.50.1  0.013 ms  0.013 ms  0.013 ms
 2  10.1.100.2  0.020 ms  0.020 ms  0.020 ms
 3  10.0.0.2  0.021 ms  0.021 ms  0.021 ms
 4  10.2.0.10  0.039 ms  0.039 ms  0.039 ms
```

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
