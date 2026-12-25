## TP : Gaspard fait le ménage

Quatre moulins, quatre passerelles de quatre familles, quatre tunnels. Vous avez de quoi être fier. Avant d'aller chercher Yannick à l'hôtel, un TP pour vérifier que tout cela tient dans vos mains, et pas seulement dans ce livre.

### Première mission : ouvrir le silo

*Difficulté : moyenne. Temps accordé : 25 minutes.*

La directrice veut voir l'automate du silo, `10.21.0.1`, depuis son poste. Ancelin y accède déjà. Tréval, non :

```powershell
PS C:\Users\User> ping -n 1 10.21.0.1
Pinging 10.21.0.1 with 32 bytes of data:
Request timed out.

Ping statistics for 10.21.0.1:
    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),
```

**Votre mission :** depuis `PC-DIRECTION`, un `ping` vers `10.21.0.1` doit répondre, sans rien casser de ce qui marche.

**Ce que je vous demande :**

- à Kermaric, étendre ce qui existe, sans créer de nouvelle ligne de crypto map ;
- à Tréval, une seconde phase 2 nommée `VPN-SILO-P2`, attachée à la même phase 1 ;
- ne donner que le sens dont on a besoin : le siège regarde l'automate, l'automate n'a aucune raison d'appeler le siège.

Un conseil : comptez les pièces **avant** de taper. À Tréval, il y en a quatre.

### Seconde mission : le grand ménage

*Difficulté : élevée. Temps accordé : 40 minutes.*

Vendredi, dix-huit heures. Gaspard a décidé de « nettoyer les vieux trucs qui traînent ». Tapez ses commandes en regardant ailleurs. À Tréval :

```fortios
FGT-TREVAL # config router static
FGT-TREVAL (static) # delete 11
FGT-TREVAL (static) # end
```

À Kermaric :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended SORTIE-INTERNET
R-KERMARIC(config-ext-nacl)#no deny ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#end
*Dec 28 10:22:37.969: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

Lundi, huit heures. Ancelin ne peut plus commander de farine :

```console
root@pc-ancelin:~# curl -s -m 5 http://10.10.0.20/ || echo 'rien'
rien
```

Et Kermaric n'atteint plus Ancelin :

```powershell
PS C:\Users\User> ping -n 2 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 203.0.113.9: Destination net unreachable.
Reply from 203.0.113.9: Destination net unreachable.

Ping statistics for 10.30.0.10:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

**Votre mission :** deux pannes, deux causes différentes. Pour chacune, notez **avant de réparer** : le symptôme, la commande qui désigne le coupable, la cause. Puis réparez, et terminez par une ronde : Tréval, Kermaric et Ancelin doivent se joindre deux à deux, silo compris.

::: info
**Indice 1.** Pour Ancelin – Tréval : lisez les compteurs des **deux** côtés, et cherchez celui qui n'avance pas.

**Indice 2.** Pour Kermaric – Ancelin : *qui* répond `Destination net unreachable` ? Aurait-il dû voir ce paquet ?
:::

### Correction

#### Ouvrir le silo

À Kermaric, la crypto map a déjà une ligne pour Tréval. Il suffit d'ajouter le réseau à sa liste :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended KERMARIC-TREVAL
R-KERMARIC(config-ext-nacl)#permit ip 10.21.0.0 0.0.0.255 10.10.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#end
*Dec 28 10:20:57.919: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
```

À Tréval, les quatre pièces : la phase 2, l'adresse et la route, la politique.

```fortios
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-SILO-P2"
new entry 'VPN-SILO-P2' added
FGT-TREVAL (VPN-SILO-P2) # set phase1name "VPN-KERMARIC"
FGT-TREVAL (VPN-SILO-P2) # set proposal aes256gcm
FGT-TREVAL (VPN-SILO-P2) # set pfs enable
FGT-TREVAL (VPN-SILO-P2) # set dhgrp 19
FGT-TREVAL (VPN-SILO-P2) # set src-subnet 10.10.0.0 255.255.255.0
FGT-TREVAL (VPN-SILO-P2) # set dst-subnet 10.21.0.0 255.255.255.0
FGT-TREVAL (VPN-SILO-P2) # next
FGT-TREVAL (phase2-interface) # end
FGT-TREVAL # config firewall address
FGT-TREVAL (address) # edit "NET-SILO"
new entry 'NET-SILO' added
FGT-TREVAL (NET-SILO) # set subnet 10.21.0.0 255.255.255.0
FGT-TREVAL (NET-SILO) # next
FGT-TREVAL (address) # end
FGT-TREVAL # config router static
FGT-TREVAL (static) # edit 12
new entry '12' added
FGT-TREVAL (12) # set dst 10.21.0.0 255.255.255.0
FGT-TREVAL (12) # set device "VPN-KERMARIC"
FGT-TREVAL (12) # next
FGT-TREVAL (static) # end
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 12
new entry '12' added
FGT-TREVAL (12) # set name "Treval-vers-Silo"
FGT-TREVAL (12) # set srcintf "port1"
FGT-TREVAL (12) # set dstintf "VPN-KERMARIC"
FGT-TREVAL (12) # set srcaddr "NET-TREVAL"
FGT-TREVAL (12) # set dstaddr "NET-SILO"
FGT-TREVAL (12) # set action accept
FGT-TREVAL (12) # set schedule "always"
FGT-TREVAL (12) # set service "ALL"
FGT-TREVAL (12) # next
FGT-TREVAL (policy) # end
```

La phase 1 n'a pas bougé : même correspondant, même bureau. Et une **seule** politique, puisqu'un seul sens est demandé ; les réponses, elles, passent toujours, le pare-feu se souvenant de qui a posé la question.

```powershell
PS C:\Users\User> ping -n 2 10.21.0.1
Pinging 10.21.0.1 with 32 bytes of data:
Reply from 10.21.0.1: bytes=32 time<1ms TTL=254
Reply from 10.21.0.1: bytes=32 time<1ms TTL=254

Ping statistics for 10.21.0.1:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\User> ping -n 1 10.20.0.10
Pinging 10.20.0.10 with 32 bytes of data:
Reply from 10.20.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.20.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary
'VPN-KERMARIC' 203.0.113.10:0  selectors(total,up): 2/2  rx(pkt,err): 62/0  tx(pkt,err): 69/0
'VPN-BREZAC' 203.0.113.18:0  selectors(total,up): 1/1  rx(pkt,err): 16/0  tx(pkt,err): 15/0
'VPN-ANCELIN' 203.0.113.14:0  selectors(total,up): 1/1  rx(pkt,err): 18/0  tx(pkt,err): 14/0
```

`selectors(total,up): 2/2`. Deux phases 2 sous une même phase 1.

::: info
Avez-vous pensé à l'exemption de NAT à Kermaric ? Elle n'était pas nécessaire ici, car l'automate n'est pas derrière une interface `ip nat inside`. Mais si vous vous êtes posé la question, vous avez gagné votre journée.
:::

#### Ancelin ne commande plus

Côté Ancelin d'abord :

```vrp
<R-ANCELIN>display ike sa
IKE SA information :
    Conn-ID       Peer            VPN   Flag(s)   Phase   RemoteType  RemoteID
  ----------------------------------------------------------------------------------
    1             203.0.113.2:500       RD|ST|A   v2:2    IP          203.0.113.2
    1001          203.0.113.2:500       RD|ST|A   v2:1    IP          203.0.113.2

   Number of IKE SA : 2
  ----------------------------------------------------------------------------------

  Flag Description:
  RD--READY   ST--STAYALIVE   RL--REPLACED   FD--FADING   TO--TIMEOUT
  HRT--HEARTBEAT   LKG--LAST KNOWN GOOD SEQ NO.   BCK--BACKED UP
  M--ACTIVE   S--STANDBY   A--ALONE  NEG--NEGOTIATING
<R-ANCELIN>display ipsec sa remote 203.0.113.2 | include packet
      Outpacket count       : 21
      Outpacket encap count : 21
      Outpacket drop count  : 0
      Inpacket count        : 14
      Inpacket decap count  : 14
      Inpacket drop count   : 0
```

La phase 1 est là, la phase 2 aussi. Ancelin **envoie** : `Outpacket` a monté. Mais rien ne revient. On téléphone donc à Tréval, c'est-à-dire que l'on change de fenêtre :

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary
'VPN-KERMARIC' 203.0.113.10:0  selectors(total,up): 2/0  rx(pkt,err): 62/0  tx(pkt,err): 69/0
'VPN-BREZAC' 203.0.113.18:0  selectors(total,up): 1/1  rx(pkt,err): 16/0  tx(pkt,err): 15/0
'VPN-ANCELIN' 203.0.113.14:0  selectors(total,up): 1/1  rx(pkt,err): 21/0  tx(pkt,err): 14/0
FGT-TREVAL # get router info routing-table static
Routing table for VRF=0

S*      0.0.0.0/0 [10/0] via 203.0.113.1, wan1, [1/0]

S       10.20.0.0/24 [10/0] is directly connected, VPN-KERMARIC

S       10.40.0.0/24 [10/0] is directly connected, VPN-BREZAC

S       10.21.0.0/24 [10/0] is directly connected, VPN-KERMARIC
```

`rx` a monté, `tx` non : Tréval **reçoit** et ne répond pas. Et la table de routage le confirme par une absence : `10.20`, `10.21`, `10.40`… et pas de `10.30`. La route numéro 11 a disparu. Les réponses vers Ancelin suivaient donc la route par défaut, vers Internet, où personne ne les attendait.

- **Symptôme** : tunnel monté, trafic à sens unique.
- **Commande** : `get router info routing-table static`.
- **Cause** : la route du tunnel a été supprimée.

```fortios
FGT-TREVAL # config router static
FGT-TREVAL (static) # edit 11
new entry '11' added
FGT-TREVAL (11) # set dst 10.30.0.0 255.255.255.0
FGT-TREVAL (11) # set device "VPN-ANCELIN"
FGT-TREVAL (11) # next
FGT-TREVAL (static) # end
```

```console
root@pc-ancelin:~# curl -s -m 5 http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

#### Kermaric ne joint plus Ancelin

C'est l'**opérateur** (`203.0.113.9`) qui répond *unreachable*. Or il n'aurait jamais dû voir une adresse en `10.` : le paquet est parti en clair. Kermaric n'a pas chiffré.

```ios
R-KERMARIC#show crypto session
Crypto session current status

Interface: GigabitEthernet0/0
Session status: DOWN
Peer: 203.0.113.14 port 500
  IPSEC FLOW: permit ip 10.20.0.0/255.255.255.0 10.30.0.0/255.255.255.0
        Active SAs: 0, origin: crypto map
  IPSEC FLOW: permit ip 10.21.0.0/255.255.255.0 10.30.0.0/255.255.255.0
        Active SAs: 0, origin: crypto map

Interface: GigabitEthernet0/0
Session status: DOWN
Peer: 203.0.113.2 port 500
  IPSEC FLOW: permit ip 10.20.0.0/255.255.255.0 10.10.0.0/255.255.255.0
        Active SAs: 0, origin: crypto map
  IPSEC FLOW: permit ip 10.21.0.0/255.255.255.0 10.10.0.0/255.255.255.0
        Active SAs: 0, origin: crypto map
R-KERMARIC#show access-lists SORTIE-INTERNET
Extended IP access list SORTIE-INTERNET
    10 deny ip 10.20.0.0 0.0.0.255 10.10.0.0 0.0.0.255 (42 matches)
    30 permit ip 10.20.0.0 0.0.0.255 any (3 matches)
```

Les deux sessions sont `DOWN`. Pour Tréval, c'est normal, personne n'appelle. Pour Ancelin, nous venons d'appeler, et la demande n'est jamais partie. Et la liste du NAT a perdu un `deny` : il reste Tréval, il manque `10.30.0.0`. Le trafic vers Ancelin est traduit, donc il ne ressemble plus à ce que la crypto ACL attend.

- **Symptôme** : l'opérateur répond, aucune négociation ne part.
- **Commande** : `show access-lists SORTIE-INTERNET`.
- **Cause** : l'exemption de NAT a été supprimée.

L'ordre compte : le `deny` doit être **avant** le `permit`. On lui donne donc un numéro, 15, pour le glisser entre 10 et 30 :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended SORTIE-INTERNET
R-KERMARIC(config-ext-nacl)#15 deny ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#end
*Dec 28 10:25:23.970: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear ip nat translation *
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#show access-lists SORTIE-INTERNET
Extended IP access list SORTIE-INTERNET
    10 deny ip 10.20.0.0 0.0.0.255 10.10.0.0 0.0.0.255 (42 matches)
    15 deny ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255
    30 permit ip 10.20.0.0 0.0.0.255 any (3 matches)
```

```powershell
PS C:\Users\User> ping -n 2 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62

Ping statistics for 10.30.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

::: warning
Taper le `deny` sans numéro l'aurait placé **après** le `permit`, où il n'aurait servi à rien. La liste aurait eu l'air complète, et la panne serait restée. C'est l'un des pièges préférés des listes d'accès.
:::

#### La ronde

On ne quitte jamais une panne sans avoir tout revérifié, y compris ce qui n'était pas cassé. D'Ancelin :

```console
root@pc-ancelin:~# for ip in 10.20.0.10 10.21.0.1 10.10.0.20; do ping -c 2 -q $ip | grep packets; done
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
```

De Tréval :

```console
root@srv-erp:~# for ip in 10.20.0.10 10.21.0.1 10.30.0.10; do ping -c 2 -q $ip | grep packets; done
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
```

Et la vue d'ensemble, à Kermaric :

```ios
R-KERMARIC#show crypto session
Crypto session current status

Interface: GigabitEthernet0/0
Session status: UP-ACTIVE
Peer: 203.0.113.14 port 500
  IKE SA: local 203.0.113.10/500 remote 203.0.113.14/500 Active
  IPSEC FLOW: permit ip 10.20.0.0/255.255.255.0 10.30.0.0/255.255.255.0
        Active SAs: 2, origin: crypto map
  IPSEC FLOW: permit ip 10.21.0.0/255.255.255.0 10.30.0.0/255.255.255.0
        Active SAs: 2, origin: crypto map

Interface: GigabitEthernet0/0
Session status: UP-ACTIVE
Peer: 203.0.113.2 port 500
  IKE SA: local 203.0.113.10/500 remote 203.0.113.2/500 Active
  IPSEC FLOW: permit ip 10.20.0.0/255.255.255.0 10.10.0.0/255.255.255.0
        Active SAs: 2, origin: crypto map
  IPSEC FLOW: permit ip 10.21.0.0/255.255.255.0 10.10.0.0/255.255.255.0
        Active SAs: 2, origin: crypto map
```

Deux correspondants, deux phases 1, quatre flux. Prenez une photo : c'est à cela que doit ressembler votre réseau quand tout va bien, et c'est ce que vous voudrez comparer le jour où il ira mal.

Votre laboratoire est maintenant dans l'état du fichier `02-fin-partie-2.json`.

::: summary
- Ouvrir un réseau de plus : crypto ACL d'un côté ; phase 2, adresse, route et politique de l'autre.
- Trafic à **sens unique**, tunnel monté : cherchez la route ou la politique du côté qui reçoit sans répondre.
- L'opérateur répond *unreachable* : le paquet est parti **en clair**. Crypto ACL, ou exemption de NAT.
- Dans une liste d'accès, l'**ordre** décide. On numérote pour insérer au bon endroit.
- Symptôme, commande, cause, réparation, **ronde**.
:::
