## Politiques ou routes ?

Vous avez dû le sentir en configurant Tréval : le FortiGate et le Cisco ne *pensent* pas un tunnel de la même façon. L'un parle de route et d'interface, l'autre de liste d'accès. Ce n'est pas une affaire de goût. Ce sont deux familles, et le jour où un tunnel « est monté mais rien ne passe », savoir à laquelle appartient votre équipement vous fait gagner une heure.

### Deux façons de décider

Un paquet arrive sur la passerelle, à destination de `10.30.0.10`. Doit-il entrer dans le tunnel ?

**Le VPN par politique** (*policy-based*). La passerelle consulte une **liste** : « ce qui va de tel réseau vers tel réseau, je le chiffre ». Le paquet part vers Internet par le chemin normal, et se fait attraper au passage, à la porte de sortie. C'est la crypto map de Cisco, et l'`ipsec policy` de Huawei.

**Le VPN par route** (*route-based*). Le tunnel est une **interface**, et une route y mène. Tout ce que la table de routage envoie dans cette interface est chiffré. C'est le FortiGate :

```fortios
FGT-TREVAL # get router info routing-table static
Routing table for VRF=0

S*      0.0.0.0/0 [10/0] via 203.0.113.1, wan1, [1/0]

S       10.20.0.0/24 [10/0] is directly connected, VPN-KERMARIC

S       10.40.0.0/24 [10/0] is directly connected, VPN-BREZAC

S       10.30.0.0/24 [10/0] is directly connected, VPN-ANCELIN
```

`10.20.0.0/24 … VPN-KERMARIC`. Un tunnel dans une table de routage, entre deux routes ordinaires.

<figure><img src="figures/politique-ou-route.svg" alt="Le même paquet, deux façons de le conduire au tunnel."/><figcaption>Le même paquet, deux façons de le conduire au tunnel.</figcaption></figure>

::: question
Alors, lequel est le meilleur ?
:::

Sur le papier, le second. Une interface, cela se surveille, cela se filtre, cela se met dans un protocole de routage, cela se double d'une deuxième interface de secours. Avec une liste, il faut tout réécrire à chaque nouveau réseau. Mais la liste est plus ancienne, elle est partout, et elle suffit largement pour relier deux sites tranquilles.

::: info
Cisco et Huawei savent aussi faire du VPN par route, avec une **interface de tunnel virtuelle** (*VTI*, *Virtual Tunnel Interface*, chez Cisco). C'est même ce que l'on recommande aujourd'hui pour les nouvelles installations. Nous restons ici sur la crypto map, qui est ce que vous trouverez chez la plupart des gens.
:::

Les deux familles s'entendent parfaitement : Tréval, par route, parle à Kermaric, par politique, depuis le chapitre 8. Il suffit que les **sélecteurs** concordent.

### Un réseau de plus

À Kermaric, le silo a un nouvel automate, sur son propre réseau : `10.21.0.0/24`. Pour le laboratoire, une interface virtuelle du routeur en tiendra lieu :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#interface Loopback10
R-KERMARIC(config-if)#description Automate du silo
R-KERMARIC(config-if)#ip address 10.21.0.1 255.255.255.0
R-KERMARIC(config-if)#end
*Dec 28 12:44:21.433: %SYS-5-CONFIG_I: Configured from console by console
```

Ancelin veut le superviser. Le tunnel existe, il marche, essayons :

```console
root@pc-ancelin:~# ping -c 2 10.21.0.1
PING 10.21.0.1 (10.21.0.1) 56(84) bytes of data.

--- 10.21.0.1 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Rien. Le tunnel ne transporte pas « Kermaric » : il transporte **`10.20.0.0/24`**, et rien d'autre. Dans un VPN par politique, chaque réseau s'ajoute à la liste. Des deux côtés, et en miroir :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended KERMARIC-ANCELIN
R-KERMARIC(config-ext-nacl)#permit ip 10.21.0.0 0.0.0.255 10.30.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#end
*Dec 28 12:45:02.933: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#show access-lists KERMARIC-ANCELIN
Extended IP access list KERMARIC-ANCELIN
    10 permit ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255 (38 matches)
    20 permit ip 10.21.0.0 0.0.0.255 10.30.0.0 0.0.0.255
```

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]acl number 3000
[R-ANCELIN-acl-adv-3000]rule 10 permit ip source 10.30.0.0 0.0.0.255 destination 10.21.0.0 0.0.0.255
[R-ANCELIN-acl-adv-3000]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

```console
root@pc-ancelin:~# ping -c 2 10.21.0.1
PING 10.21.0.1 (10.21.0.1) 56(84) bytes of data.
64 bytes from 10.21.0.1: icmp_seq=1 ttl=254 time=0.100 ms
64 bytes from 10.21.0.1: icmp_seq=2 ttl=254 time=0.013 ms

--- 10.21.0.1 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.013/0.056/0.100/0.043 ms
root@pc-ancelin:~# ping -c 2 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.052 ms
64 bytes from 10.20.0.10: icmp_seq=2 ttl=126 time=0.015 ms

--- 10.20.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.015/0.033/0.052/0.018 ms
```

Les deux passent. Regardez maintenant ce qui s'est construit :

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.10    203.0.113.14    QM_IDLE        1015    ACTIVE

IPv6 Crypto ISAKMP SA
R-KERMARIC#show crypto session
Crypto session current status

Interface: GigabitEthernet0/0
Session status: UP-ACTIVE
Peer: 203.0.113.14 port 500
  IKE SA: local 203.0.113.10/500 remote 203.0.113.14/500 Active
  IPSEC FLOW: permit ip 10.21.0.0/255.255.255.0 10.30.0.0/255.255.255.0
        Active SAs: 2, origin: crypto map
  IPSEC FLOW: permit ip 10.20.0.0/255.255.255.0 10.30.0.0/255.255.255.0
        Active SAs: 2, origin: crypto map

Interface: GigabitEthernet0/0
Session status: UP-IDLE
Peer: 203.0.113.2 port 500
  IKE SA: local 203.0.113.10/500 remote 203.0.113.2/500 Active
  IPSEC FLOW: permit ip 10.20.0.0/255.255.255.0 10.10.0.0/255.255.255.0
        Active SAs: 0, origin: crypto map
```

Avec Ancelin, **une** seule phase 1, et **deux** flux (`IPSEC FLOW`). À chaque ligne de la liste sa propre négociation de phase 2, ses propres clés, ses propres SPI :

```vrp
<R-ANCELIN>display ipsec sa brief
IPSec SA information:
  Src address      Dst address      SPI         VPN  Protocol  Algorithm
  ----------------------------------------------------------------------------------
  203.0.113.2      203.0.113.14     3127735286       ESP       E:AES-256 A:SHA2_256_128
  203.0.113.14     203.0.113.2      945160880        ESP       E:AES-256 A:SHA2_256_128
  203.0.113.10     203.0.113.14     366578968        ESP       E:AES-256 A:SHA2_256_128
  203.0.113.14     203.0.113.10     782828734        ESP       E:AES-256 A:SHA2_256_128
  203.0.113.10     203.0.113.14     2468999447       ESP       E:AES-256 A:SHA2_256_128
  203.0.113.14     203.0.113.10     3361238988       ESP       E:AES-256 A:SHA2_256_128

  Number of IPSec SA: 6
  ----------------------------------------------------------------------------------
```

Six SA, vues d'Ancelin : deux pour Tréval, et quatre pour Kermaric.

::: remember
**Une ligne de crypto ACL = une paire de SA.** Trois réseaux d'un côté et quatre de l'autre, cela fait douze lignes, et vingt-quatre SA. Si vous pouvez, prévoyez un plan d'adressage qui se résume : un seul `10.20.0.0/16` par site, et une seule ligne suffit pour toujours.
:::

Voilà aussi une panne classique expliquée : « le tunnel marche pour les bureaux mais pas pour l'atelier ». Une paire de SA est montée, l'autre non. Chaque ligne vit sa vie.

### Deux réseaux dans la même enveloppe

« Une ligne, une paire de SA » est la règle d'IKEv1, où chaque négociation de phase 2 ne sait nommer qu'**un** réseau de chaque côté. IKEv2 est plus généreux : ses charges utiles `TSi` et `TSr` (*Traffic Selector*, initiateur et répondeur) sont des **listes**. Une seule CHILD_SA peut donc transporter plusieurs réseaux. Sur le papier, c'est un progrès. Entre deux marques, c'est un piège, et nous allons tomber dedans.

Brezac ouvre un entrepôt, `10.41.0.0/24`. Pour le laboratoire, une interface fictive en tiendra lieu. Chez strongSwan, on ajoute le réseau derrière une virgule :

```console
root@gw-brezac:~# ip link add entrepot type dummy
root@gw-brezac:~# ip addr add 10.41.0.1/24 dev entrepot
root@gw-brezac:~# ip link set entrepot up
root@gw-brezac:~# sed -i 's|leftsubnet=.*|leftsubnet=10.40.0.0/24,10.41.0.0/24|' /etc/ipsec.conf
root@gw-brezac:~# grep subnet /etc/ipsec.conf
    leftsubnet=10.40.0.0/24,10.41.0.0/24
    rightsubnet=10.10.0.0/24
```

Sur le FortiGate, pas de virgule : un réseau, une **phase 2**. On en crée donc une deuxième dans la même phase 1, avec sa route, et l'on allonge les deux politiques. Notez `append`, qui **ajoute** à une liste, quand `set` la remplacerait :

```fortios
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-BREZAC-P3"
new entry 'VPN-BREZAC-P3' added
FGT-TREVAL (VPN-BREZAC-P3) # set phase1name "VPN-BREZAC"
FGT-TREVAL (VPN-BREZAC-P3) # set proposal aes256-sha256
FGT-TREVAL (VPN-BREZAC-P3) # set pfs enable
FGT-TREVAL (VPN-BREZAC-P3) # set dhgrp 14
FGT-TREVAL (VPN-BREZAC-P3) # set src-subnet 10.10.0.0 255.255.255.0
FGT-TREVAL (VPN-BREZAC-P3) # set dst-subnet 10.41.0.0 255.255.255.0
FGT-TREVAL (VPN-BREZAC-P3) # next
FGT-TREVAL (phase2-interface) # end
FGT-TREVAL # config router static
FGT-TREVAL (static) # edit 41
new entry '41' added
FGT-TREVAL (41) # set dst 10.41.0.0 255.255.255.0
FGT-TREVAL (41) # set device "VPN-BREZAC"
FGT-TREVAL (41) # next
FGT-TREVAL (static) # end
FGT-TREVAL # config firewall address
FGT-TREVAL (address) # edit "NET-ENTREPOT"
new entry 'NET-ENTREPOT' added
FGT-TREVAL (NET-ENTREPOT) # set subnet 10.41.0.0 255.255.255.0
FGT-TREVAL (NET-ENTREPOT) # next
FGT-TREVAL (address) # end
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 40
FGT-TREVAL (40) # append dstaddr "NET-ENTREPOT"
FGT-TREVAL (40) # next
FGT-TREVAL (policy) # edit 41
FGT-TREVAL (41) # append srcaddr "NET-ENTREPOT"
FGT-TREVAL (41) # next
FGT-TREVAL (policy) # end
```

```console
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:~# ipsec up treval | tail -n 2
CHILD_SA treval{2} established with SPIs 1fe4f692_i f7e08a81_o and TS 10.40.0.0/24 === 10.10.0.0/24
connection 'treval' established successfully
```

`established successfully`. Tout va bien ? Relisez la ligne du dessus. Brezac a proposé deux réseaux, et la SA n'en porte **qu'un** : `TS 10.40.0.0/24 === 10.10.0.0/24`. L'entrepôt a disparu en route, sans un mot. Le FortiGate, lui, le compte :

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary | grep BREZAC
'VPN-BREZAC' 203.0.113.18:0  selectors(total,up): 2/1  rx(pkt,err): 16/0  tx(pkt,err): 15/0
```

`selectors(total,up): 2/1` : deux sélecteurs configurés, un seul debout. Voilà pourquoi cette ligne donne deux nombres. Un tunnel n'est pas « monté » ou « tombé » : **chaque sélecteur** l'est, pour son propre compte.

::: question
Mais pourquoi le FortiGate n'a-t-il pas simplement refusé ?
:::

Parce qu'IKEv2 autorise le répondeur à **rétrécir** (*narrowing*) ce qu'on lui propose. Brezac demande « `10.40` et `10.41` » ; le FortiGate cherche la première phase 2 qui convient, trouve celle qui dit `10.40`, et répond : « d'accord, pour celui-là ». L'initiateur accepte ce qu'on lui laisse. C'est courtois, c'est conforme à la norme, et c'est silencieux. Depuis l'entrepôt :

```console
root@gw-brezac:~# ping -c 2 -I 10.41.0.1 10.10.0.10
PING 10.10.0.10 (10.10.0.10) from 10.41.0.1 : 56(84) bytes of data.

--- 10.10.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Rien. Maintenant, le même chemin, mais commencé par Tréval :

```console
root@srv-erp:~# ping -c 2 10.41.0.1
PING 10.41.0.1 (10.41.0.1) 56(84) bytes of data.
64 bytes from 10.41.0.1: icmp_seq=1 ttl=63 time=0.048 ms
64 bytes from 10.41.0.1: icmp_seq=2 ttl=63 time=0.015 ms

--- 10.41.0.1 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.015/0.031/0.048/0.016 ms
```

Cela passe ! Et l'entrepôt, à présent ?

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary | grep BREZAC
'VPN-BREZAC' 203.0.113.18:0  selectors(total,up): 2/2  rx(pkt,err): 18/0  tx(pkt,err): 17/0
FGT-TREVAL # diagnose vpn tunnel list name VPN-BREZAC | grep -A 3 proxyid=
proxyid=VPN-BREZAC-P2 proto=0 sa=1 ref=1 serial=1
  src: 0:10.10.0.0/255.255.255.0:0
  dst: 0:10.40.0.0/255.255.255.0:0
  SA: life=43200 pfs=enabled dh=14 enc=aes256-sha256
proxyid=VPN-BREZAC-P3 proto=0 sa=1 ref=1 serial=1
  src: 0:10.10.0.0/255.255.255.0:0
  dst: 0:10.41.0.0/255.255.255.0:0
  SA: life=43200 pfs=enabled dh=14 enc=aes256-sha256
```

`2/2`. Le FortiGate, quand c'est **lui** qui commence, sait très bien quelle phase 2 correspond à la destination ; il propose un seul réseau, que Brezac accepte puisqu'il figure dans sa liste. Le détail montre les deux `proxyid`, chacun avec son propre `sa=1`. Et vu de Brezac :

```console
root@gw-brezac:~# ipsec status
Routed Connections:
   treval{1}:  ROUTED, TUNNEL, reqid 1
   treval{1}:   10.40.0.0/24 10.41.0.0/24 === 10.10.0.0/24
Security Associations (1 up, 0 connecting):
   treval[1]: ESTABLISHED 102 seconds ago, 203.0.113.18[203.0.113.18]...203.0.113.2[203.0.113.2]
   treval{2}:  INSTALLED, TUNNEL, reqid 2, ESP SPIs: 1fe4f692_i f7e08a81_o
   treval{2}:   10.40.0.0/24 === 10.10.0.0/24
   treval{3}:  INSTALLED, TUNNEL, reqid 2, ESP SPIs: b3f58388_i 8ebd8a1d_o
   treval{3}:   10.40.0.0/24 === 10.10.0.0/24
   treval{4}:  INSTALLED, TUNNEL, reqid 3, ESP SPIs: c808cd43_i 4f738cdc_o
   treval{4}:   10.41.0.0/24 === 10.10.0.0/24
```

Deux lignes à comparer. `ROUTED` : ce que Brezac **voudrait**, deux réseaux dans une enveloppe. `INSTALLED` : ce qu'il **a**, une enveloppe par réseau. Le `10.40` y figure même deux fois : c'est la trace de notre `ping` sourd, qui a redemandé les deux réseaux, et reçu une seconde fois le premier. Chaque essai manqué fabrique une SA inutile.

::: warning
« Le tunnel vers l'entrepôt marche, mais seulement si le siège s'en sert le premier. » Cette phrase absurde a une explication, et vous la tenez. Quand strongSwan parle à un FortiGate, à un Cisco en crypto map ou à toute machine qui range un réseau par SA, ne mettez **jamais** deux réseaux derrière une virgule : écrivez une `conn` par réseau.
:::

Il existe mieux encore : n'avoir qu'un seul réseau à nommer. `10.40.0.0/24` et `10.41.0.0/24` tiennent ensemble dans `10.40.0.0/15`, qui va de `10.40.0.0` à `10.41.255.255`. Supprimons la seconde phase 2, et élargissons la première :

```fortios
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # delete "VPN-BREZAC-P3"
FGT-TREVAL (phase2-interface) # edit "VPN-BREZAC-P2"
FGT-TREVAL (VPN-BREZAC-P2) # set dst-subnet 10.40.0.0 255.254.0.0
FGT-TREVAL (VPN-BREZAC-P2) # next
FGT-TREVAL (phase2-interface) # end
```

```console
root@gw-brezac:~# sed -i 's|leftsubnet=.*|leftsubnet=10.40.0.0/15|' /etc/ipsec.conf
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:~# ipsec up treval | tail -n 2
CHILD_SA treval{2} established with SPIs a5bd47ad_i f79c7804_o and TS 10.40.0.0/15 === 10.10.0.0/24
connection 'treval' established successfully
root@gw-brezac:~# ping -c 2 -I 10.41.0.1 10.10.0.10
PING 10.10.0.10 (10.10.0.10) from 10.41.0.1 : 56(84) bytes of data.
64 bytes from 10.10.0.10: icmp_seq=1 ttl=127 time=0.015 ms
64 bytes from 10.10.0.10: icmp_seq=2 ttl=127 time=0.015 ms

--- 10.10.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.015/0.015/0.015/0.000 ms
```

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary | grep BREZAC
'VPN-BREZAC' 203.0.113.18:0  selectors(total,up): 1/1  rx(pkt,err): 20/0  tx(pkt,err): 19/0
```

Un sélecteur, debout, et l'entrepôt parle en premier sans difficulté. Une ligne au lieu de deux, et rien à toucher le jour où Brezac ouvrira un troisième bâtiment dans la même plage. Ce sont les **politiques** du FortiGate qui disent, réseau par réseau, qui a le droit de passer : le sélecteur décrit le tuyau, la politique décrit la circulation.

::: info
Certains poussent l'idée jusqu'au bout, avec `0.0.0.0/0` des deux côtés : un tuyau pour tout, et des routes pour choisir ce qu'on y met. C'est la manière habituelle entre deux équipements « par route ». Avec un équipement « par politique » en face, en revanche, cela revient à lui demander de chiffrer **tout** son trafic, y compris celui d'Internet. Il le fera.
:::

L'entrepôt de Brezac n'ouvrira qu'au printemps ; remettons les choses en place :

```fortios
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-BREZAC-P2"
FGT-TREVAL (VPN-BREZAC-P2) # set dst-subnet 10.40.0.0 255.255.255.0
FGT-TREVAL (VPN-BREZAC-P2) # next
FGT-TREVAL (phase2-interface) # end
FGT-TREVAL # config router static
FGT-TREVAL (static) # delete 41
FGT-TREVAL (static) # end
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 40
FGT-TREVAL (40) # set dstaddr "NET-BREZAC"
FGT-TREVAL (40) # next
FGT-TREVAL (policy) # edit 41
FGT-TREVAL (41) # set srcaddr "NET-BREZAC"
FGT-TREVAL (41) # next
FGT-TREVAL (policy) # end
FGT-TREVAL # config firewall address
FGT-TREVAL (address) # delete "NET-ENTREPOT"
FGT-TREVAL (address) # end
```

```console
root@gw-brezac:~# ip link delete entrepot
root@gw-brezac:~# sed -i 's|leftsubnet=.*|leftsubnet=10.40.0.0/24|' /etc/ipsec.conf
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:~# ipsec up treval | tail -n 1
connection 'treval' established successfully
```

### Le tunnel n'est pas une passoire

Autre différence. Sur le Cisco, ce qui sort du tunnel entre dans le réseau sans autre formalité. Sur le FortiGate, cela arrive par une interface, donc une **politique** le juge. Le moulin d'Ancelin a-t-il besoin de *tout* faire sur le serveur de Tréval ? Non : commander de la farine, c'est tout.

```fortios
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 21
FGT-TREVAL (21) # set service "HTTP"
FGT-TREVAL (21) # next
FGT-TREVAL (policy) # end
```

```console
root@pc-ancelin:~# curl -s http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Le site répond, le `ping` non. Le tunnel est en pleine santé ; c'est le pare-feu qui trie. Comme nous aimons bien nos `ping` pour dépanner, rendons-le :

```fortios
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 21
FGT-TREVAL (21) # set service "HTTP" "PING"
FGT-TREVAL (21) # next
FGT-TREVAL (policy) # end
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.017 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

::: warning
Chiffrer n'est pas filtrer. Un tunnel garantit que personne n'écoute **sur le chemin** ; il ne dit rien de ce qu'il transporte. Un poste infecté à Ancelin attaquera Tréval par un tunnel impeccablement chiffré. N'ouvrez que ce qui est nécessaire.
:::

### Le NAT, ce faux frère

Voici la panne la plus fréquente du chapitre, peut-être du livre. Kermaric veut accéder à Internet. On fait donc ce que l'on fait partout : on traduit les adresses privées en l'adresse publique du routeur.

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#access-list 100 permit ip 10.20.0.0 0.0.0.255 any
R-KERMARIC(config)#ip nat inside source list 100 interface GigabitEthernet0/0 overload
R-KERMARIC(config)#interface GigabitEthernet0/0
R-KERMARIC(config-if)#ip nat outside
R-KERMARIC(config-if)#exit
R-KERMARIC(config)#interface GigabitEthernet0/1
R-KERMARIC(config-if)#ip nat inside
R-KERMARIC(config-if)#end
*Dec 28 12:52:50.935: %SYS-5-CONFIG_I: Configured from console by console
```

```powershell
PS C:\Users\User> ping -n 1 203.0.113.22
Pinging 203.0.113.22 with 32 bytes of data:
Reply from 203.0.113.22: bytes=32 time<1ms TTL=61

Ping statistics for 203.0.113.22:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\User> ping -n 2 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 203.0.113.9: Destination net unreachable.
Reply from 203.0.113.9: Destination net unreachable.

Ping statistics for 10.30.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
```

Internet marche ! Et le tunnel ne marche plus. `Destination net unreachable`, répond… l'opérateur, qui n'aurait jamais dû voir passer ce paquet. (Quant au « 0 % de perte », ne lui faites pas confiance : Windows compte aussi les réponses qui disent non.) Que s'est-il produit ?

```ios
R-KERMARIC#show ip nat translations
Pro  Inside global          Inside local           Outside local          Outside global
icmp 203.0.113.10:26        10.20.0.10:26          203.0.113.22:26        203.0.113.22:26
icmp 203.0.113.10:27        10.20.0.10:27          10.30.0.10:27          10.30.0.10:27
```

La seconde ligne avoue tout. Notre `ping` vers `10.30.0.10` a été **traduit** : son expéditeur n'est plus `10.20.0.10`, mais `203.0.113.10`. Et sur un routeur Cisco, le NAT passe **avant** la crypto map. Quand la liste demande « ce paquet vient-il de `10.20.0.0/24` ? », la réponse est devenue non. Il part en clair, vers une adresse privée, et l'opérateur le renvoie dans ses buts.

::: question
Il faut donc choisir entre Internet et le tunnel ?
:::

Non : il faut dire au NAT de ne pas toucher à ce qui est destiné au tunnel. C'est l'**exemption de NAT** (*NAT exemption*). La liste du NAT commence par des refus :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended SORTIE-INTERNET
R-KERMARIC(config-ext-nacl)#deny ip 10.20.0.0 0.0.0.255 10.10.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#deny ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#permit ip 10.20.0.0 0.0.0.255 any
R-KERMARIC(config-ext-nacl)#exit
R-KERMARIC(config)#no ip nat inside source list 100 interface GigabitEthernet0/0 overload
R-KERMARIC(config)#no access-list 100
R-KERMARIC(config)#ip nat inside source list SORTIE-INTERNET interface GigabitEthernet0/0 overload
R-KERMARIC(config)#end
*Dec 28 12:53:51.935: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear ip nat translation *
R-KERMARIC#write memory
Building configuration...
[OK]
```

`deny` signifie ici « ne traduis **pas** ». Dans l'ordre : pas vers Tréval, pas vers Ancelin, et le reste, si.

```powershell
PS C:\Users\User> ping -n 1 203.0.113.22
Pinging 203.0.113.22 with 32 bytes of data:
Reply from 203.0.113.22: bytes=32 time<1ms TTL=61

Ping statistics for 203.0.113.22:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\User> ping -n 1 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62

Ping statistics for 10.30.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\User> ping -n 1 10.10.0.10
Pinging 10.10.0.10 with 32 bytes of data:
Reply from 10.10.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.10.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Internet, Ancelin, Tréval : les trois.

::: remember
Tout nouveau tunnel sur un routeur qui fait du NAT demande **deux** listes : la crypto ACL (« protège ceci ») et l'exemption (« ne traduis pas ceci »). La seconde s'oublie. Le symptôme : `encaps` reste à zéro, et l'opérateur répond *unreachable*.
:::

### Quand les deux côtés ont la même adresse

Dernier cas, que l'on rencontre au premier rachat d'entreprise venu. Votre réseau est `192.168.1.0/24`. Celui d'en face aussi. Un poste qui cherche `192.168.1.50` pense qu'il est dans la même pièce : il ne demandera **jamais** à la passerelle. Aucun tunnel n'y peut rien.

Deux issues :

- **changer l'adressage** d'un des deux sites. C'est long, c'est propre, c'est définitif ;
- **traduire exprès** : chaque côté montre à l'autre un réseau d'emprunt, `172.16.1.0/24` pour l'un, `172.16.2.0/24` pour l'autre, avec une correspondance une à une. Cela marche, et cela embrouillera tous ceux qui passeront après vous.

::: info
La vraie solution est la prévention. En choisissant `10.10`, `10.20`, `10.30`, `10.40` pour les Moulins, on n'a pas fait preuve d'imagination, et c'est tant mieux. Évitez surtout `192.168.0.0/24` et `192.168.1.0/24` : ce sont les réseaux de toutes les box du monde, et de tous les hôtels où vos commerciaux dormiront.
:::

### Exercice : dites-moi pourquoi

*Sans terminal.* Un routeur Cisco relie deux sites. Pour chaque symptôme, donnez la cause la plus probable et la vérification.

1. Le tunnel est monté, `encaps` et `decaps` montent, mais le nouveau réseau « atelier » ne passe pas.
2. Le matin où l'on a mis en place l'accès à Internet, `encaps` a cessé d'augmenter.
3. En face, un FortiGate. Son `rx` monte, son `tx` reste à zéro.
4. Un FortiGate affiche `selectors(total,up): 4/3` depuis ce matin. Les utilisateurs de trois sites sur quatre sont contents.
5. Un strongSwan porte `leftsubnet=10.50.0.0/24,10.51.0.0/24`. Le premier réseau marche toujours ; le second, un jour sur deux.

#### Correction

1. L'atelier n'est pas dans la crypto ACL (d'un côté, ou des deux). `show crypto session` : combien de lignes `IPSEC FLOW` ?
2. L'exemption de NAT manque. `show ip nat translations` montrera des destinations privées qui n'ont rien à faire là.
3. Le FortiGate **reçoit** et ne répond pas dans le tunnel. Soit une politique refuse, soit la **route** du retour manque. `get router info routing-table static`, puis les politiques.
4. Rien n'est « presque monté » : trois sélecteurs vont bien, le quatrième est mort. `diagnose vpn tunnel list name …`, et l'on cherche le `proxyid` dont `sa=0`. Son réseau vous dit quel site appeler, et le journal pourquoi il a échoué.
5. L'autre côté rétrécit la proposition au premier réseau. Le second ne marche que les jours où c'est l'autre qui commence. Une `conn` par réseau, ou un seul réseau qui résume les deux : `10.50.0.0/15`.

::: summary
- **Par politique** : une liste décide de ce qui est chiffré (crypto map, `ipsec policy`). **Par route** : le tunnel est une interface (FortiGate, VTI).
- Une ligne de crypto ACL donne **une paire de SA**. Chaque réseau ajouté l'est des deux côtés.
- En IKEv2, une CHILD_SA peut porter **plusieurs** sélecteurs, mais le répondeur a le droit de **rétrécir** la liste, sans prévenir. Une phase 2 par réseau, ou un réseau qui les résume.
- `selectors(total,up)` compte sélecteur par sélecteur : `2/1` est une panne.
- Sur un FortiGate, des **politiques** filtrent ce qui circule dans le tunnel. Ailleurs, pensez-y.
- Le **NAT passe avant** la crypto map : il faut une **exemption** pour chaque réseau distant.
- Deux sites au même adressage : changer, ou traduire. Mieux : prévoir.
:::
