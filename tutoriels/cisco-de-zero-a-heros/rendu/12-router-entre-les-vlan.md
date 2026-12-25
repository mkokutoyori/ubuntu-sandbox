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

```console
root@srv-musee:~# sed -i 's/192\.168\.1\.20/10.1.50.20/; s/192\.168\.1\.1$/10.1.50.1/' /etc/netplan/01-netcfg.yaml
root@srv-musee:~# netplan apply
root@srv-musee:~# ip -br address show eth0
eth0             UP             10.1.50.20/24 fe80::ff:fe00:88/64
```

```console
root@pc-reseau:~# ping -c 2 -q 10.1.50.20
PING 10.1.50.20 (10.1.50.20) 56(84) bytes of data.

--- 10.1.50.20 ping statistics ---
2 packets transmitted, 0 received, +2 errors, 100% packet loss, time 1000ms
```

Injoignable, et on sait pourquoi : votre poste confie ses paquets à `10.1.99.1`, sa passerelle, et celle-ci n'est encore qu'une adresse d'administration. `SW-COEUR` ne route pas.

### Allumer le routage

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#ip routing
SW-COEUR(config)#interface vlan 10
SW-COEUR(config-if)#ip address 10.1.10.1 255.255.255.0
SW-COEUR(config-if)#no shutdown
*Jan  4 07:34:43.208: %LINK-3-UPDOWN: Interface Vlan10, changed state to up
*Jan  4 07:34:43.208: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan10, changed state to up
SW-COEUR(config-if)#interface vlan 20
SW-COEUR(config-if)#ip address 10.1.20.1 255.255.255.0
SW-COEUR(config-if)#no shutdown
*Jan  4 07:34:43.208: %LINK-3-UPDOWN: Interface Vlan20, changed state to up
*Jan  4 07:34:43.208: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan20, changed state to up
SW-COEUR(config-if)#interface vlan 40
SW-COEUR(config-if)#ip address 10.1.40.1 255.255.255.0
SW-COEUR(config-if)#no shutdown
*Jan  4 07:34:43.208: %LINK-3-UPDOWN: Interface Vlan40, changed state to up
*Jan  4 07:34:43.208: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan40, changed state to up
SW-COEUR(config-if)#interface vlan 50
SW-COEUR(config-if)#ip address 10.1.50.1 255.255.255.0
SW-COEUR(config-if)#no shutdown
*Jan  4 07:34:43.209: %LINK-3-UPDOWN: Interface Vlan50, changed state to up
*Jan  4 07:34:43.209: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan50, changed state to up
SW-COEUR(config-if)#end
*Jan  4 07:34:43.209: %SYS-5-CONFIG_I: Configured from console by console
```

- `ip routing` transforme le commutateur en routeur. Sans cette ligne, tout le reste est décoratif, et c'est *l'oubli* classique ;
- chaque `interface vlan` donne à `SW-COEUR` une patte dans une pièce. L'adresse en `.1` y devient la passerelle de tous les habitants.

Vous reconnaissez les SVI du chapitre 5. Une seule servait à *administrer* le commutateur. Plusieurs, avec `ip routing`, en font un carrefour.

```ios
SW-COEUR#show ip route connected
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

      10.0.0.0/8 is variably subnetted, 10 subnets, 2 masks
C        10.1.10.0/24 is directly connected, Vlan10
C        10.1.20.0/24 is directly connected, Vlan20
C        10.1.40.0/24 is directly connected, Vlan40
C        10.1.50.0/24 is directly connected, Vlan50
C        10.1.99.0/24 is directly connected, Vlan99
      192.168.1.0/24 is variably subnetted, 2 subnets, 2 masks
C        192.168.1.0/24 is directly connected, Vlan1
```

Voilà la table de routage d'un commutateur, et elle se lit comme celle d'un routeur. `C`, raccordé : le carrefour connaît d'office toutes les pièces où il a une patte.

```console
root@pc-reseau:~# ping -c 2 10.1.50.20
PING 10.1.50.20 (10.1.50.20) 56(84) bytes of data.
64 bytes from 10.1.50.20: icmp_seq=1 ttl=63 time=0.059 ms
64 bytes from 10.1.50.20: icmp_seq=2 ttl=63 time=0.059 ms

--- 10.1.50.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.059/0.059/0.059/0.000 ms
root@pc-reseau:~# traceroute -n 10.1.50.20
traceroute to 10.1.50.20 (10.1.50.20), 30 hops max, 60 byte packets
 1  10.1.99.1  0.028 ms  0.028 ms  0.028 ms
 2  10.1.50.20  0.053 ms  0.053 ms  0.053 ms
```

Regardez le `traceroute`, il raconte le voyage : première étape `10.1.99.1`, le carrefour ; deuxième étape, le serveur. Avant, il n'y avait pas d'étape. **C'est là, à l'étape 1, que nous poserons un jour un contrôle.**

::: question
Le premier saut est à `ttl=63` dans le `ping`. C'est grave ?
:::

Au contraire, c'est la signature du passage. Le serveur envoie ses réponses avec un compteur à 64, et chaque routeur traversé en retire un. `63` : un routeur sur le chemin. C'est aussi ce compteur qui empêche un paquet de tourner en rond pour toujours, ce qui manquait tant aux trames du chapitre 10.

### Fermer l'ancienne pièce

La vieille adresse `192.168.1.2` n'a plus de raison d'être, et le VLAN 1 non plus :

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#interface vlan 1
SW-COEUR(config-if)#no ip address
SW-COEUR(config-if)#shutdown
*Jan  4 07:34:44.209: %LINK-5-CHANGED: Interface Vlan1, changed state to administratively down
*Jan  4 07:34:44.209: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan1, changed state to down
SW-COEUR(config-if)#end
*Jan  4 07:34:44.209: %SYS-5-CONFIG_I: Configured from console by console
```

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

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface vlan 1
SW-ACCUEIL(config-if)#no ip address
SW-ACCUEIL(config-if)#shutdown
*Jan  4 07:34:44.209: %LINK-5-CHANGED: Interface Vlan1, changed state to administratively down
*Jan  4 07:34:44.209: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan1, changed state to down
SW-ACCUEIL(config-if)#exit
SW-ACCUEIL(config)#no ip default-gateway
SW-ACCUEIL(config)#ip default-gateway 10.1.99.1
SW-ACCUEIL(config)#end
*Jan  4 07:34:44.209: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#interface vlan 1
SW-ATELIER(config-if)#no ip address
SW-ATELIER(config-if)#shutdown
*Jan  4 07:34:44.209: %LINK-5-CHANGED: Interface Vlan1, changed state to administratively down
*Jan  4 07:34:44.209: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan1, changed state to down
SW-ATELIER(config-if)#exit
SW-ATELIER(config)#no ip default-gateway
SW-ATELIER(config)#ip default-gateway 10.1.99.1
SW-ATELIER(config)#end
*Jan  4 07:34:44.209: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@srv-musee:~# ping -c 2 -q 10.1.99.3
PING 10.1.99.3 (10.1.99.3) 56(84) bytes of data.

--- 10.1.99.3 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.039/0.039/0.039/0.000 ms
root@srv-musee:~# ping -c 2 -q 10.1.99.4
PING 10.1.99.4 (10.1.99.4) 56(84) bytes of data.

--- 10.1.99.4 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.039/0.039/0.039/0.000 ms
```

La réponse des deux commutateurs doit *revenir* dans une autre pièce : c'est la passerelle qui rend ce retour possible. Oubliez-la, et l'aller arriverait quand même, sans que vous receviez jamais rien. Vous avez déjà vu cette histoire, au chapitre 6.
:::

### En résumé

- Passer d'un VLAN à un autre, c'est **router** : il faut une patte dans chacun.
- Sur un commutateur de couche 3 : `ip routing`, puis une `interface vlan` par pièce ; son adresse devient la passerelle.
- `show ip route` sur un commutateur se lit comme sur un routeur.
- Une SVI ne s'allume que si son VLAN existe et qu'une prise active le transporte.
- Un commutateur qui ne route pas a besoin de `ip default-gateway`.
