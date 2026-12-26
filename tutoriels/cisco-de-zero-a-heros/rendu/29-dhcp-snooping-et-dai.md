## Les imposteurs : DHCP snooping et DAI

Au chapitre 13, un poste criait : « Y a-t-il quelqu'un pour me donner une adresse ? » Et il croyait **le premier** qui répondait. Vous voyez venir le problème.

### Le faux standard

`PC-INTRUS` a gardé son vrai visage : port-security n'a rien à lui reprocher. Il installe un serveur DHCP, le même logiciel que n'importe quel administrateur, et annonce une passerelle de son invention, `10.1.40.66` :

```console
root@pc-intrus:~# dhclient eth0 2>/dev/null
root@pc-intrus:~# apt install -y isc-dhcp-server | tail -1
Setting up isc-dhcp-server (4.4.1-2.3ubuntu2.4) ...
```

```console
root@pc-intrus:~# cat > /etc/dhcp/dhcpd.conf <<'FIN'
authoritative;
subnet 10.1.40.0 netmask 255.255.255.0 {
  range 10.1.40.100 10.1.40.150;
  option routers 10.1.40.66;
}
FIN
root@pc-intrus:~# systemctl restart isc-dhcp-server; systemctl is-active isc-dhcp-server
active
```

À côté, un visiteur ouvre son ordinateur :

```console
root@pc-visiteur:~# dhclient -r eth0 2>/dev/null; dhclient -v eth0 2>&1 | tail -4
DHCPOFFER of 10.1.40.100 from 10.1.40.13
DHCPREQUEST for 10.1.40.100 on eth0 to 255.255.255.255 port 67 (xid=0xef224151)
DHCPACK of 10.1.40.100 from 10.1.40.13 (xid=0xef224151)
bound to 10.1.40.100 -- renewal in 43200 seconds.
root@pc-visiteur:~# ip route | head -1
default via 10.1.40.66 dev eth0 proto dhcp
```

Il a cru l'imposteur. Son adresse vient de l'intrus, et surtout **sa route par défaut** passe par l'intrus. Tout ce qu'il enverra vers Internet traversera la machine d'un inconnu, qui n'aura qu'à lire, puis à faire suivre pour ne pas éveiller de soupçons. On appelle cela l'**homme du milieu**.

Chez vous, personne n'a rien vu. Aucune alarme. La page s'affiche.

### Des prises de confiance

Une remarque toute simple règle l'affaire : le vrai standard habite dans `SW-COEUR`. Une réponse DHCP ne peut donc arriver que par un câble **entre commutateurs**. Si elle entre par une prise de la galerie, elle ment.

C'est tout le **DHCP snooping** : il y a des prises de confiance, et il y a les autres.

```ios
SW-COEUR>enable
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#ip dhcp snooping
SW-COEUR(config)#ip dhcp snooping vlan 10,20,40
SW-COEUR(config)#no ip dhcp snooping information option
SW-COEUR(config)#ip arp inspection vlan 10,20,40
SW-COEUR(config)#interface Port-channel1
SW-COEUR(config-if)#ip dhcp snooping trust
SW-COEUR(config-if)#ip arp inspection trust
SW-COEUR(config-if)#exit
SW-COEUR(config)#interface FastEthernet0/23
SW-COEUR(config-if)#ip dhcp snooping trust
SW-COEUR(config-if)#ip arp inspection trust
SW-COEUR(config-if)#exit
SW-COEUR(config)#interface range GigabitEthernet0/1 - 2
SW-COEUR(config-if-range)#ip dhcp snooping trust
SW-COEUR(config-if-range)#ip arp inspection trust
SW-COEUR(config-if-range)#exit
SW-COEUR(config)#end
```

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#ip dhcp snooping
SW-ACCUEIL(config)#ip dhcp snooping vlan 10,20,40
SW-ACCUEIL(config)#no ip dhcp snooping information option
SW-ACCUEIL(config)#ip arp inspection vlan 10,20,40
SW-ACCUEIL(config)#interface Port-channel1
SW-ACCUEIL(config-if)#ip dhcp snooping trust
SW-ACCUEIL(config-if)#ip arp inspection trust
SW-ACCUEIL(config-if)#exit
SW-ACCUEIL(config)#interface FastEthernet0/24
SW-ACCUEIL(config-if)#ip dhcp snooping trust
SW-ACCUEIL(config-if)#ip arp inspection trust
SW-ACCUEIL(config-if)#exit
SW-ACCUEIL(config)#interface range FastEthernet0/1 - 3
SW-ACCUEIL(config-if-range)#ip dhcp snooping limit rate 15
SW-ACCUEIL(config-if-range)#end
```

```ios
SW-ATELIER>enable
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#ip dhcp snooping
SW-ATELIER(config)#ip dhcp snooping vlan 10,20,40
SW-ATELIER(config)#no ip dhcp snooping information option
SW-ATELIER(config)#ip arp inspection vlan 10,20,40
SW-ATELIER(config)#interface range FastEthernet0/23 - 24
SW-ATELIER(config-if-range)#ip dhcp snooping trust
SW-ATELIER(config-if-range)#ip arp inspection trust
SW-ATELIER(config-if-range)#exit
SW-ATELIER(config)#end
```

- `ip dhcp snooping`, puis la liste des VLAN : il faut **les deux** ;
- `ip dhcp snooping trust` sur les câbles entre commutateurs, et sur **l'agrégat** `Port-channel1`, pas sur ses deux brins ;
- `limit rate 15` : quinze messages DHCP par seconde suffisent largement à un humain ;
- `no … information option` : le commutateur aime ajouter une note au message (l'option 82), que beaucoup de serveurs refusent. On s'en passe ;
- la ligne `arp inspection`, nous y venons.

::: error
La faute classique : activer le snooping et oublier un `trust`. Le vrai standard devient alors un imposteur, et tout le monde perd son adresse, non pas tout de suite, mais au prochain renouvellement. On ne fait jamais ce changement un vendredi.
:::

```ios
SW-ACCUEIL#show ip dhcp snooping
Switch DHCP snooping is enabled
DHCP snooping is configured on following VLANs:
10,20,40
DHCP snooping is operational on following VLANs:
10,20,40
Insertion of option 82 is disabled
Verification of hwaddr field is enabled
Verification of giaddr field is enabled
DHCP snooping trust/rate is configured on the following Interfaces:

Interface         Trusted  Allow option  Rate limit (pps)
----------------  -------  ------------  ----------------
FastEthernet0/1   no       no            15
FastEthernet0/2   no       no            15
FastEthernet0/3   no       no            15
FastEthernet0/24  yes      yes           unlimited
Port-channel1     yes      yes           unlimited
```

Le faux serveur tourne toujours. Le visiteur redemande une adresse :

```console
root@pc-visiteur:~# dhclient -r eth0 2>/dev/null; dhclient -v eth0 2>&1 | tail -4
DHCPOFFER of 10.1.40.14 from 10.1.40.1
DHCPREQUEST for 10.1.40.14 on eth0 to 255.255.255.255 port 67 (xid=0x5c08a3ed)
DHCPACK of 10.1.40.14 from 10.1.40.1 (xid=0x5c08a3ed)
bound to 10.1.40.14 -- renewal in 3594 seconds.
root@pc-visiteur:~# ip route | head -1
default via 10.1.40.1 dev eth0 proto dhcp
```

```ios
SW-ACCUEIL#show logging | include DHCP_SNOOPING
*Jan  4 10:04:50.001 CET: %SW_DAI-4-DHCP_SNOOPING_DENY: 1 Invalid ARPs (Req) on Fa0/3, vlan 40.([0200.0000.0128/10.1.40.13/ffff.ffff.ffff/10.1.40.100])
*Jan  4 10:04:50.001 CET: %DHCP_SNOOPING-5-DHCP_SNOOPING_UNTRUSTED_PORT: DHCP_SNOOPING drop message on untrusted port, message type: DHCPOFFER, MAC sa: 0200.0000.0128
```

`drop message on untrusted port, message type: DHCPOFFER`. L'offre de l'imposteur est morte dans la prise même où elle est entrée.

### Le registre des locataires

En surveillant les échanges, le commutateur tient un petit carnet. Mais il n'a pas vu ceux d'**avant** son activation : Nour et Adèle ont reçu leur adresse ce matin, il ne les connaît pas. On leur demande de la renouveler :

```powershell
PS C:\Users\User> ipconfig /renew | findstr IPv4
   IPv4 Address. . . . . . . . . . . : 10.1.10.11
```

```powershell
PS C:\Users\User> ipconfig /renew | findstr IPv4
   IPv4 Address. . . . . . . . . . . : 10.1.20.11
```

```ios
SW-ACCUEIL#show ip dhcp snooping binding
MacAddress          IpAddress         Lease(sec)  Type           VLAN  Interface
------------------  ----------------  ----------  -------------  ----  --------------------
02:00:00:00:00:78   10.1.40.14        7200        dynamic        40    FastEthernet0/2
02:00:00:00:00:74   10.1.10.11        86400       dynamic        10    FastEthernet0/1
Total number of bindings: 2
```

::: info
Dans un vrai musée, on ne fait pas le tour des bureaux. On active DHCP snooping le lundi, on laisse les baux se renouveler tout seuls, et on n'active la suite de ce chapitre que le mercredi, quand le carnet est plein.
:::

Telle machine, telle adresse, telle prise, telle pièce. C'est précieux, car il existe un second mensonge.

### Le voleur de nom

Au chapitre 5, un poste criait : « Qui a `10.1.40.1` ? » et n'importe qui pouvait répondre « moi ! ». Il existe même une façon de l'annoncer **sans qu'on vous ait rien demandé**. Un ordinateur poli s'en sert quand il change de carte réseau. Un intrus s'en sert pour voler la place de la passerelle.

**DAI**, *Dynamic ARP Inspection*, compare chaque annonce au carnet. Si l'annonce prétend « `10.1.40.1`, c'est moi » et que le carnet dit autre chose, elle est jetée.

```ios
SW-ACCUEIL#show ip arp inspection interfaces | include Fa0/1 |Po1 
 Fa0/1              Untrusted       None          1                  No
```

Essayons :

```console
root@pc-intrus:~# systemctl stop isc-dhcp-server
root@pc-intrus:~# ip addr add 10.1.40.1/24 dev eth0
root@pc-intrus:~# arping -c 2 -U -I eth0 10.1.40.1
ARPING 10.1.40.1 from 10.1.40.1 eth0
Sent 2 probes (2 broadcast(s))
Received 0 response(s)
root@pc-intrus:~# ip addr del 10.1.40.1/24 dev eth0
```

L'intrus a crié deux fois « je suis la passerelle ». Que croit le visiteur ?

```console
root@pc-visiteur:~# dhclient -v eth0 2>&1 | tail -1
bound to 10.1.40.14 -- renewal in 3600 seconds.
root@pc-visiteur:~# ping -c 1 10.1.40.1
PING 10.1.40.1 (10.1.40.1) 56(84) bytes of data.
64 bytes from 10.1.40.1: icmp_seq=1 ttl=255 time=0.036 ms

--- 10.1.40.1 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.036/0.036/0.036/0.000 ms
root@pc-visiteur:~# ip neigh show 10.1.40.1
10.1.40.1 dev eth0 lladdr 02:00:00:00:00:26 REACHABLE
```

L'adresse qui finit par `:26` est bien celle de `SW-COEUR`. Le mensonge n'est jamais arrivé jusqu'à lui.

```ios
SW-ACCUEIL#show ip arp inspection statistics | include Vlan|40 
 Vlan  Forwarded     Dropped       DHCP-Drops    ACL-Drops
 40    299           3             3             0
```

```ios
SW-ACCUEIL#show logging | include SW_DAI
[... 3 lignes omises ...]
*Jan  4 10:04:50.102 CET: %SW_DAI-4-DHCP_SNOOPING_DENY: 1 Invalid ARPs (Req) on Fa0/3, vlan 40.([0200.0000.0128/10.1.40.1/ffff.ffff.ffff/10.1.40.1])
```

Entre crochets, le commutateur a noté les quatre éléments du délit : le visage du menteur, l'adresse qu'il a prétendu avoir, et à qui il le disait.

::: remember
DAI s'appuie sur le carnet du DHCP snooping. Une machine à **adresse fixe** n'y figure pas : si vous activez DAI dans sa pièce, elle devient muette. C'est pour cela que nous avons choisi les VLAN `10,20,40`, et pas `50` ni `99`, où tout est fixe.
:::

### Exercice

Nour branche une imprimante réseau à la billetterie, en VLAN 10, et lui donne une adresse fixe. L'imprimante ne répond à personne. Pourquoi ? Proposez deux remèdes, et dites lequel vous préférez.

::: info
**Correction.** Elle n'a rien demandé au standard, elle n'est donc pas dans le carnet, et DAI jette ses réponses ARP. Premier remède : lui faire prendre son adresse par DHCP, avec une **réservation**, pour qu'elle garde toujours la même. Second remède : l'inscrire à la main, avec une liste `arp access-list`. Le premier est meilleur : tout reste écrit à un seul endroit.
:::

### En résumé

- Sans protection, le premier qui répond a raison : au DHCP comme à l'ARP.
- DHCP snooping n'accepte de standard que sur les prises de confiance, et tient un registre.
- DAI compare chaque annonce ARP à ce registre.
- `trust` se pose sur les liens entre commutateurs, et sur l'agrégat, jamais vers un poste.
- Les machines à adresse fixe demandent un traitement à part.
