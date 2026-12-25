## IKEv2, la nouvelle génération

IKEv1 date de 1998. Il a été écrit par un comité, et cela se voit : deux phases, des modes, des variantes, neuf messages, et des options que chaque constructeur a comprises à sa façon. En 2005, l'IETF a tout repris au propre. Le résultat s'appelle **IKEv2**, il tient aujourd'hui dans la RFC 7296, et il fait la même chose en **quatre messages**.

Le deuxième tunnel des Moulins sera donc moderne. Il part du siège, où trône le pare-feu FortiGate de Tréval, et rejoint le Cisco de Kermaric. À la clé, une petite révolution : Kermaric va enfin pouvoir ouvrir l'application de commandes de Maëlle.

### La feuille, d'abord

| | Tréval | Kermaric |
|---|---|---|
| Passerelle | `203.0.113.2` | `203.0.113.10` |
| Réseau à protéger | `10.10.0.0/24` | `10.20.0.0/24` |
| Version | IKEv2 | *idem* |
| Chiffrement, intégrité | AES-256, SHA-256 | *idem* |
| Diffie-Hellman | groupe 14 | *idem* |
| Clé pré-partagée | `Froment-Dore-2406` | *idem* |
| ESP | AES-256, SHA-256 | *idem* |

::: warning
Une **clé différente par tunnel**. Si celle de Kermaric fuit, Ancelin n'a rien à craindre. Une clé unique pour toute l'entreprise, c'est un passe-partout que l'on photocopie à chaque nouveau site.
:::

### Tréval : un tunnel est une interface

Le FortiGate a une vision du tunnel très différente de celle du Cisco. Pour lui, un tunnel est une **interface réseau**, comme un port, sauf qu'aucun câble n'y est branché. On la crée avec la phase 1 :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-KERMARIC"
new entry 'VPN-KERMARIC' added
FGT-TREVAL (VPN-KERMARIC) # set interface "wan1"
FGT-TREVAL (VPN-KERMARIC) # set ike-version 2
FGT-TREVAL (VPN-KERMARIC) # set peertype any
FGT-TREVAL (VPN-KERMARIC) # set proposal aes256-sha256
FGT-TREVAL (VPN-KERMARIC) # set dhgrp 14
FGT-TREVAL (VPN-KERMARIC) # set remote-gw 203.0.113.10
FGT-TREVAL (VPN-KERMARIC) # set psksecret "Froment-Dore-2406"
FGT-TREVAL (VPN-KERMARIC) # next
FGT-TREVAL (phase1-interface) # end
```

Vous lisez déjà cela couramment. `proposal aes256-sha256` réunit le chiffrement et l'intégrité en un mot, `peertype any` signifie que l'on ne vérifie pas d'identité particulière au-delà de l'adresse et de la clé, et `psksecret` porte bien son nom.

La phase 2 se range à part, et désigne sa phase 1 par son nom :

```fortios
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-KERMARIC-P2"
new entry 'VPN-KERMARIC-P2' added
FGT-TREVAL (VPN-KERMARIC-P2) # set phase1name "VPN-KERMARIC"
FGT-TREVAL (VPN-KERMARIC-P2) # set proposal aes256-sha256
FGT-TREVAL (VPN-KERMARIC-P2) # set pfs disable
FGT-TREVAL (VPN-KERMARIC-P2) # set src-subnet 10.10.0.0 255.255.255.0
FGT-TREVAL (VPN-KERMARIC-P2) # set dst-subnet 10.20.0.0 255.255.255.0
FGT-TREVAL (VPN-KERMARIC-P2) # next
FGT-TREVAL (phase2-interface) # end
```

`src-subnet` et `dst-subnet` : les sélecteurs, sans masque à l'envers cette fois.

Sur un Cisco, nous aurions presque fini. Ici, il manque deux choses. D'abord, une **route** : puisque le tunnel est une interface, il faut dire quel trafic y envoyer.

```fortios
FGT-TREVAL # config router static
FGT-TREVAL (static) # edit 10
new entry '10' added
FGT-TREVAL (10) # set dst 10.20.0.0 255.255.255.0
FGT-TREVAL (10) # set device "VPN-KERMARIC"
FGT-TREVAL (10) # next
FGT-TREVAL (static) # end
```

Ensuite, des **politiques** (*policies*) : c'est un pare-feu, et un pare-feu refuse tout ce qui n'est pas explicitement autorisé. Il en faut **deux**, une par sens, car l'un comme l'autre peut prendre la parole le premier.

```fortios
FGT-TREVAL # config firewall address
FGT-TREVAL (address) # edit "NET-TREVAL"
new entry 'NET-TREVAL' added
FGT-TREVAL (NET-TREVAL) # set subnet 10.10.0.0 255.255.255.0
FGT-TREVAL (NET-TREVAL) # next
FGT-TREVAL (address) # edit "NET-KERMARIC"
new entry 'NET-KERMARIC' added
FGT-TREVAL (NET-KERMARIC) # set subnet 10.20.0.0 255.255.255.0
FGT-TREVAL (NET-KERMARIC) # next
FGT-TREVAL (address) # end
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 10
new entry '10' added
FGT-TREVAL (10) # set name "Treval-vers-Kermaric"
FGT-TREVAL (10) # set srcintf "port1"
FGT-TREVAL (10) # set dstintf "VPN-KERMARIC"
FGT-TREVAL (10) # set srcaddr "NET-TREVAL"
FGT-TREVAL (10) # set dstaddr "NET-KERMARIC"
FGT-TREVAL (10) # set action accept
FGT-TREVAL (10) # set schedule "always"
FGT-TREVAL (10) # set service "ALL"
FGT-TREVAL (10) # next
FGT-TREVAL (policy) # edit 11
new entry '11' added
FGT-TREVAL (11) # set name "Kermaric-vers-Treval"
FGT-TREVAL (11) # set srcintf "VPN-KERMARIC"
FGT-TREVAL (11) # set dstintf "port1"
FGT-TREVAL (11) # set srcaddr "NET-KERMARIC"
FGT-TREVAL (11) # set dstaddr "NET-TREVAL"
FGT-TREVAL (11) # set action accept
FGT-TREVAL (11) # set schedule "always"
FGT-TREVAL (11) # set service "ALL"
FGT-TREVAL (11) # next
FGT-TREVAL (policy) # end
```

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary
'VPN-KERMARIC' 203.0.113.10:0  selectors(total,up): 1/0  rx(pkt,err): 0/0  tx(pkt,err): 0/0
```

`selectors(total,up): 1/0` : un sélecteur configuré, zéro debout. Normal, l'autre côté n'existe pas encore.

::: remember
Sur un FortiGate, un tunnel, c'est **quatre** pièces : phase 1, phase 2, route, politiques. Quand « le tunnel est monté mais rien ne passe », il manque l'une des deux dernières neuf fois sur dix.
:::

### Kermaric : les poupées russes

IOS a, pour IKEv2, un vocabulaire tout neuf. Il emboîte des boîtes dans des boîtes ; ne vous laissez pas impressionner. D'abord les algorithmes :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto ikev2 proposal PROP-MOULINS
R-KERMARIC(config-ikev2-proposal)#encryption aes-cbc-256
R-KERMARIC(config-ikev2-proposal)#integrity sha256
R-KERMARIC(config-ikev2-proposal)#group 14
R-KERMARIC(config-ikev2-proposal)#exit
R-KERMARIC(config)#crypto ikev2 policy POL-MOULINS
R-KERMARIC(config-ikev2-policy)#proposal PROP-MOULINS
R-KERMARIC(config-ikev2-policy)#exit
```

La **proposition** (*proposal*) contient les algorithmes, et la **politique** (*policy*) dit quelles propositions utiliser. Remarquez que l'on ne parle plus de clé pré-partagée ici : en IKEv2, la façon de se reconnaître n'est pas un sujet de négociation.

Puis le correspondant :

```ios
R-KERMARIC(config)#crypto ikev2 keyring CLES
R-KERMARIC(config-ikev2-keyring)#peer TREVAL
R-KERMARIC(config-ikev2-keyring-peer)#address 203.0.113.2
R-KERMARIC(config-ikev2-keyring-peer)#pre-shared-key Froment-Dore-2406
R-KERMARIC(config-ikev2-keyring-peer)#exit
R-KERMARIC(config-ikev2-keyring)#exit
R-KERMARIC(config)#crypto ikev2 profile PROFIL-TREVAL
R-KERMARIC(config-ikev2-profile)#match identity remote address 203.0.113.2 255.255.255.255
R-KERMARIC(config-ikev2-profile)#authentication remote pre-share
R-KERMARIC(config-ikev2-profile)#authentication local pre-share
R-KERMARIC(config-ikev2-profile)#keyring local CLES
R-KERMARIC(config-ikev2-profile)#exit
```

Le **trousseau** (*keyring*) contient les clés, une par correspondant. Le **profil** (*profile*) dit : « quand celui qui se présente est `203.0.113.2`, authentifie-le par clé pré-partagée, fais de même, et prends la clé dans le trousseau `CLES` ».

Et enfin l'assemblage. La crypto map `MOULINS` a déjà une ligne 10, pour Ancelin. On ajoute une ligne 20 :

```ios
R-KERMARIC(config)#ip access-list extended KERMARIC-TREVAL
R-KERMARIC(config-ext-nacl)#permit ip 10.20.0.0 0.0.0.255 10.10.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#exit
R-KERMARIC(config)#crypto map MOULINS 20 ipsec-isakmp
R-KERMARIC(config-crypto-map)#set peer 203.0.113.2
R-KERMARIC(config-crypto-map)#set transform-set AES256-SHA256
R-KERMARIC(config-crypto-map)#set ikev2-profile PROFIL-TREVAL
R-KERMARIC(config-crypto-map)#match address KERMARIC-TREVAL
R-KERMARIC(config-crypto-map)#end
*Dec 28 08:30:43.807: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
```

Une seule carte par interface, mais autant de **lignes** que de correspondants : voilà pourquoi elles sont numérotées. La recette ESP `AES256-SHA256` est réutilisée telle quelle ; IKEv2 ne change **rien** à ESP. La seule nouveauté est `set ikev2-profile`, qui dit à cette ligne-là de négocier à la nouvelle mode.

### Quatre messages

```console
root@ecoute:~# tcpdump -i eth0 -n -w ikev2.pcap ip &
[1] 70
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> curl.exe -s http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

*Moulins de Tréval, commandes de farine*. L'application du siège, dans un navigateur de Kermaric. Si vous saviez depuis combien de temps on attendait cela là-bas !

```console
root@ecoute:~# kill %1
root@ecoute:~# 15 packets captured
15 packets received by filter
0 packets dropped by kernel
tcpdump -n -r ikev2.pcap -c 8
reading from file ikev2.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:31:05.807686 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: parent_sa ikev2_init[I]
08:31:05.807703 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: parent_sa ikev2_init[R]
08:31:05.807714 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: child_sa  ikev2_auth[I]
08:31:05.807723 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: child_sa  ikev2_auth[R]
08:31:05.807729 IP 203.0.113.10 > 203.0.113.2: ESP(spi=0x2e0f6071,seq=0x1), length 104
08:31:05.807736 IP 203.0.113.2 > 203.0.113.10: ESP(spi=0xb4540015,seq=0x1), length 104
08:31:05.807742 IP 203.0.113.10 > 203.0.113.2: ESP(spi=0x2e0f6071,seq=0x2), length 104
08:31:05.807751 IP 203.0.113.10 > 203.0.113.2: ESP(spi=0x2e0f6071,seq=0x3), length 168
[1]+  Done                    tcpdump -i eth0 -n -w ikev2.pcap ip
```

Comptez : `ikev2_init`, deux messages ; `ikev2_auth`, deux messages ; et ESP démarre. Dépliez-les :

```console
root@ecoute:~# tcpdump -n -v -c 4 -r ikev2.pcap udp port 500
reading from file ikev2.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:31:05.807686 IP (tos 0x0, ttl 63, id 43121, offset 0, flags [DF], proto UDP (17), length 460)
    203.0.113.10.500 > 203.0.113.2.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[I]:
    (sa: len=44
        (p: #1 protoid=isakmp transform=4 len=44
            (t: #1 type=encr id=aes (type=keylen value=0100))
            (t: #2 type=prf id=#5 )
            (t: #3 type=integ id=#12 )
            (t: #4 type=dh id=modp2048 )))
    (v2ke: len=256 group=modp2048)
    (nonce: len=32 data=(ad4fc14ece787a64e8c7...c56fb287813bdb8bcf4a3ef1de36634465d0cad1))
    (n: prot_id=#0 type=16388(nat_detection_source_ip))
    (n: prot_id=#0 type=16389(nat_detection_destination_ip))
08:31:05.807703 IP (tos 0x0, ttl 63, id 30912, offset 0, flags [DF], proto UDP (17), length 460)
    203.0.113.2.500 > 203.0.113.10.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[R]:
    (sa: len=44
        (p: #1 protoid=isakmp transform=4 len=44
            (t: #1 type=encr id=aes (type=keylen value=0100))
            (t: #2 type=prf id=#5 )
            (t: #3 type=integ id=#12 )
            (t: #4 type=dh id=modp2048 )))
    (v2ke: len=256 group=modp2048)
    (nonce: len=32 data=(42850b6f4ec3f9060423...4bab62973c4ed8c59b02d8cbe7924b1abee98015))
    (n: prot_id=#0 type=16388(nat_detection_source_ip))
    (n: prot_id=#0 type=16389(nat_detection_destination_ip))
08:31:05.807714 IP (tos 0x0, ttl 63, id 43122, offset 0, flags [DF], proto UDP (17), length 252)
    203.0.113.10.500 > 203.0.113.2.500: isakmp 2.0 msgid 00000001: child_sa  ikev2_auth[I]:
    (v2e: len=192)
08:31:05.807723 IP (tos 0x0, ttl 63, id 30913, offset 0, flags [DF], proto UDP (17), length 252)
    203.0.113.2.500 > 203.0.113.10.500: isakmp 2.0 msgid 00000001: child_sa  ikev2_auth[R]:
    (v2e: len=192)
```

**`IKE_SA_INIT`** fait d'un coup ce qui prenait quatre messages : la proposition (`encr`, `prf`, `integ`, `dh`) **et** la valeur Diffie-Hellman (`v2ke`) partent ensemble. `tcpdump` affiche certains algorithmes par leur numéro officiel : `prf #5` est HMAC-SHA-256, `integ #12` est HMAC-SHA-256 tronqué à 128 bits. Suivent les deux notifications qui détectent un NAT, avec leur nom cette fois.

**`IKE_AUTH`** est un bloc scellé (`v2e`, chiffré, 192 octets) qui contient les identités, les preuves… et la négociation du premier tunnel. Oui, la phase 2 est dedans !

L'en-tête, lui, n'a presque pas bougé. Reprenons nos lunettes du chapitre 7 et regardons les premières lignes du premier message :

```console
root@ecoute:~# tcpdump -n -X -c 1 -r ikev2.pcap udp port 500 | head -n 6
reading from file ikev2.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:31:05.807686 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: parent_sa ikev2_init[I]
	0x0000:  4500 01cc a871 4000 3f11 19a2 cb00 710a  E....q@.?.....q.
	0x0010:  cb00 7102 01f4 01f4 01b8 0000 0a64 99bf  ..q..........d..
	0x0020:  5763 a0c8 0000 0000 0000 0000 2120 2208  Wc..........!.".
	0x0030:  0000 0000 0000 01b0 2200 0030 0000 002c  ........"..0...,
	0x0040:  0101 0004 0300 000c 0100 000c 800e 0100  ................
```

Toujours 28 octets, à partir de `0x001c` : deux numéros de huit octets, le second à zéro, puis `21`, `20`, `22`, `08`. Le type de la première charge utile (`21`, soit 33, une SA), la version (**2**.0), le type d'échange (`22`, soit 34, `IKE_SA_INIT`), et un drapeau, `08`, qui dit « je suis l'initiateur ». Après quoi viennent le numéro de message, zéro, et la longueur, `01b0` : 432 octets. Les auteurs d'IKEv2 ont changé tout l'intérieur, mais gardé l'enveloppe, pour qu'un vieil équipement sache au moins lire « version 2 » et répondre poliment qu'il ne connaît pas.

::: question
Donc, plus de phase 1 et de phase 2 ?
:::

Elles existent toujours, mais elles ont changé de nom. L'ancienne phase 1 s'appelle l'**IKE SA**, l'ancienne phase 2 une **Child SA** (« SA enfant »). La première naît avec un enfant ; si l'on a besoin d'un second tunnel entre les deux mêmes passerelles, un échange de deux messages, `CREATE_CHILD_SA`, suffit. Dans les couloirs, tout le monde continue de dire « phase 1 » et « phase 2 ». Faites de même.

<figure><img src="figures/ikev1-ikev2.svg" alt="Neuf messages d'un côté, quatre de l'autre. Le bleu est chiffré."/><figcaption>Neuf messages d'un côté, quatre de l'autre. Le bleu est chiffré.</figcaption></figure>

### Les vues

```ios
R-KERMARIC#show crypto ikev2 sa
 IPv4 Crypto IKEv2  SA

Tunnel-id Local                 Remote                fvrf/ivrf            Status
1         203.0.113.10/500      203.0.113.2/500       none/none            READY
      Encr: AES-CBC, keysize: 256, PRF: SHA256, Hash: SHA256, DH Grp:14, Auth sign: PSK, Auth verify: PSK
      Life/Active Time: 86400/80 sec

 IPv6 Crypto IKEv2  SA
R-KERMARIC#show crypto ikev2 session
 IPv4 Crypto IKEv2 Session

Session-id:1, Status:UP-ACTIVE, IKE count:1, CHILD count:1

Tunnel-id Local                 Remote                fvrf/ivrf            Status
1         203.0.113.10/500      203.0.113.2/500       none/none            READY
      Encr: AES-CBC, keysize: 256, PRF: SHA256, Hash: SHA256, DH Grp:14, Auth sign: PSK, Auth verify: PSK
      Life/Active Time: 86400/80 sec
Child sa: local selector  10.20.0.0/0 - 10.20.0.255/65535
          remote selector 10.10.0.0/0 - 10.10.0.255/65535
          ESP spi in/out: 0xB4540015/0x2E0F6071

 IPv6 Crypto IKEv2 Session
```

`READY`. Et, plus bas, les sélecteurs, écrits comme des **plages** : de `10.20.0.0` à `10.20.0.255`. C'est ainsi qu'IKEv2 les transporte.

::: warning
Cherchez ce tunnel dans `show crypto isakmp sa` : il n'y est pas.

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.14    203.0.113.10    QM_IDLE        1008    ACTIVE

IPv6 Crypto ISAKMP SA
```

Cette commande ne parle que d'IKEv1. Plus d'une personne a déclaré mort un tunnel IKEv2 en pleine forme, faute de regarder dans la bonne liste. `show crypto ipsec sa`, elle, montre tous les tunnels, quelle que soit la version.
:::

Côté Tréval :

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary
'VPN-KERMARIC' 203.0.113.10:0  selectors(total,up): 1/1  rx(pkt,err): 6/0  tx(pkt,err): 5/0
FGT-TREVAL # diagnose vpn ike gateway list name VPN-KERMARIC
vd: root/0
name: VPN-KERMARIC
version: 2
interface: wan1 8
addr: 203.0.113.2:500 -> 203.0.113.10:500
created: 120s ago
IKE SA: created 1/1
IPsec SA: created 1/1
```

`1/1`, et des compteurs `rx` et `tx` qui montent. Dans l'autre sens, depuis le poste de la direction :

```powershell
PS C:\Users\User> ping -n 2 10.20.0.10
Pinging 10.20.0.10 with 32 bytes of data:
Reply from 10.20.0.10: bytes=32 time<1ms TTL=126
Reply from 10.20.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.20.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

### Le routeur raconte

IKEv2 a son propre débogage. Mêmes précautions qu'au chapitre 7 : on allume, on provoque **une** négociation, on éteint.

```ios
R-KERMARIC#clear logging
R-KERMARIC#debug crypto ikev2
IKEv2 default debugging is on
R-KERMARIC#clear crypto session
```

```powershell
PS C:\Users\User> ping -n 1 10.10.0.10
Pinging 10.10.0.10 with 32 bytes of data:
Reply from 10.10.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.10.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

```ios
R-KERMARIC#undebug all
All possible debugging has been turned off
R-KERMARIC#show logging | begin IKEv2:
*Dec 28 08:34:05.807: IKEv2:Sending Packet [To 203.0.113.2:500/From 203.0.113.10:500/VRF i0:f0]
*Dec 28 08:34:05.807: Initiator SPI : 28BCF278DADBCF64 - Responder SPI : 0000000000000000 Message id: 0
*Dec 28 08:34:05.807: IKEv2 IKE_SA_INIT Exchange REQUEST
*Dec 28 08:34:05.807: Payload contents:
*Dec 28 08:34:05.807:  SA KE N NOTIFY(NAT_DETECTION_SOURCE_IP) NOTIFY(NAT_DETECTION_DESTINATION_IP)
*Dec 28 08:34:05.807: IKEv2:Received Packet [From 203.0.113.2:500/To 203.0.113.10:500/VRF i0:f0]
*Dec 28 08:34:05.807: Initiator SPI : 28BCF278DADBCF64 - Responder SPI : A9F75BA63E8C6359 Message id: 0
*Dec 28 08:34:05.807: IKEv2 IKE_SA_INIT Exchange RESPONSE
*Dec 28 08:34:05.807: Payload contents:
*Dec 28 08:34:05.807:  SA KE N NOTIFY(NAT_DETECTION_SOURCE_IP) NOTIFY(NAT_DETECTION_DESTINATION_IP)
*Dec 28 08:34:05.807: IKEv2:Sending Packet [To 203.0.113.2:500/From 203.0.113.10:500/VRF i0:f0]
*Dec 28 08:34:05.807: Initiator SPI : 28BCF278DADBCF64 - Responder SPI : A9F75BA63E8C6359 Message id: 1
*Dec 28 08:34:05.807: IKEv2 IKE_AUTH Exchange REQUEST
*Dec 28 08:34:05.807: Payload contents:
*Dec 28 08:34:05.807:  ENCR
*Dec 28 08:34:05.807: IKEv2:Received Packet [From 203.0.113.2:500/To 203.0.113.10:500/VRF i0:f0]
*Dec 28 08:34:05.807: Initiator SPI : 28BCF278DADBCF64 - Responder SPI : A9F75BA63E8C6359 Message id: 1
*Dec 28 08:34:05.807: IKEv2 IKE_AUTH Exchange RESPONSE
*Dec 28 08:34:05.807: Payload contents:
*Dec 28 08:34:05.807:  ENCR
```

C'est beaucoup plus sobre qu'en IKEv1, et beaucoup plus régulier. Chaque message donne quatre renseignements, toujours dans le même ordre.

**Dans quel sens.** `Sending` ou `Received`, avec les deux adresses et les deux ports.

**De qui l'on parle.** Les cookies d'IKEv1 ont changé de nom : ce sont les **SPI** de l'IKE SA, `Initiator SPI` et `Responder SPI`. Ne les confondez pas avec les SPI d'ESP, qui sont deux fois plus courts et vivent leur vie de leur côté. Dans le premier message, celui du répondeur est tout à zéro ; dès le deuxième, le couple est complet, et il ne changera plus. Pour isoler une négociation dans un journal bavard, filtrez sur ce nombre.

**Quel numéro.** `Message id: 0` pour la question d'`IKE_SA_INIT`, et 0 aussi pour sa réponse. Puis 1 et 1 pour `IKE_AUTH`. C'est la grande simplification d'IKEv2 : **toute question a une réponse, et la réponse porte le même numéro que la question**. Si la réponse manque, on répète la question. Plus jamais de « troisième message » dont personne ne sait s'il est bien arrivé.

**Quoi dedans.** `Payload contents` énumère les wagons : `SA KE N` et les deux notifications de NAT. Ensuite, un seul mot, `ENCR` : un wagon fermé à clé.

La même association, vue à froid, avec tous ses détails :

```ios
R-KERMARIC#show crypto ikev2 sa detailed
 IPv4 Crypto IKEv2  SA

Tunnel-id Local                 Remote                fvrf/ivrf            Status
1         203.0.113.10/500      203.0.113.2/500       none/none            READY
      Encr: AES-CBC, keysize: 256, PRF: SHA256, Hash: SHA256, DH Grp:14, Auth sign: PSK, Auth verify: PSK
      Life/Active Time: 86400/40 sec
      CE id: 1009, Session-id: 1
      Status Description: Negotiation done
      Local spi: 28BCF278DADBCF64       Remote spi: A9F75BA63E8C6359
      Local id: 203.0.113.10
      Remote id: 203.0.113.2
      Local req msg id:  2              Remote req msg id:  0
      Local next msg id: 2              Remote next msg id: 0
      Local req queued:  2              Remote req queued:  0
      Local window:      5              Remote window:      5
      DPD configured for 0 seconds, retry 0
      Fragmentation not  configured.
      Dynamic Route Update: enabled
      Extended Authentication not configured.
      NAT-T is not detected
      Cisco Trust Security SGT is disabled
      Initiator of SA : Yes

 IPv6 Crypto IKEv2  SA
```

Prenez l'habitude de lire trois lignes. `Initiator of SA : Yes` : c'est nous qui avons appelé. `Local id` et `Remote id` : les **identités** présentées, qui sont ici de simples adresses, et qui deviendront intéressantes avec les certificats. `Local req msg id: 2` : le numéro de notre prochaine question. S'il grimpe pendant que celui d'en face ne bouge pas, nous posons des questions à un sourd.

### Quand les groupes ne sont pas d'accord

Un détail vous a peut-être gratté. Dans `IKE_SA_INIT`, on envoie sa valeur Diffie-Hellman **avant** de savoir quel groupe l'autre accepte. Et si l'on se trompe ? Faisons préférer le groupe 19 à Tréval, en gardant le 14 en second choix :

```console
root@ecoute:~# tcpdump -i eth0 -n -w groupes.pcap udp port 500 &
[1] 80
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-KERMARIC"
FGT-TREVAL (VPN-KERMARIC) # set dhgrp 19 14
FGT-TREVAL (VPN-KERMARIC) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-KERMARIC
```

```powershell
PS C:\Users\User> ping -n 1 10.20.0.10
Pinging 10.20.0.10 with 32 bytes of data:
Reply from 10.20.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.20.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Aucune coupure. Pourtant, il s'est passé quelque chose :

```console
root@ecoute:~# kill %1
root@ecoute:~# 8 packets captured
8 packets received by filter
0 packets dropped by kernel
tcpdump -n -v -r groupes.pcap | grep -E 'ikev2_|v2ke|type=17'
reading from file groupes.pcap, link-type EN10MB (Ethernet), snapshot length 262144
    203.0.113.2.500 > 203.0.113.10.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[I]:
    (v2ke: len=65 group=#19)
    203.0.113.10.500 > 203.0.113.2.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[R]:
    (n: prot_id=#0 type=17(invalid_ke_payload))
    203.0.113.2.500 > 203.0.113.10.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[I]:
    (v2ke: len=256 group=modp2048)
    203.0.113.10.500 > 203.0.113.2.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[R]:
    (v2ke: len=256 group=modp2048)
    203.0.113.2.500 > 203.0.113.10.500: isakmp 2.0 msgid 00000001: child_sa  ikev2_auth[I]:
    203.0.113.10.500 > 203.0.113.2.500: isakmp 2.0 msgid 00000001: child_sa  ikev2_auth[R]:
[1]+  Done                    tcpdump -i eth0 -n -w groupes.pcap udp port 500
```

C'est un vrai dialogue. « J'ai pris le groupe 19, voici ma valeur. — *Invalid KE payload* : pas celui-là, je veux du 14. — Très bien, je recommence : voici ma valeur en 14. — Parfait. » Un aller-retour de plus, et tout rentre dans l'ordre.

::: info
`INVALID_KE_PAYLOAD` n'est donc **pas** une erreur : c'est une correction. Si vous le voyez une fois au début d'une négociation qui aboutit, passez votre chemin.
:::

Mais retirons le second choix :

```console
root@ecoute:~# tcpdump -i eth0 -n -w refus.pcap udp port 500 &
[1] 81
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-KERMARIC"
FGT-TREVAL (VPN-KERMARIC) # set dhgrp 19
FGT-TREVAL (VPN-KERMARIC) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-KERMARIC
```

```powershell
PS C:\Users\User> ping -n 1 10.20.0.10
Pinging 10.20.0.10 with 32 bytes of data:
Request timed out.

Ping statistics for 10.20.0.10:
    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 6 packets captured
6 packets received by filter
0 packets dropped by kernel
tcpdump -n -v -r refus.pcap | grep -E 'ikev2_|v2ke|type=14'
reading from file refus.pcap, link-type EN10MB (Ethernet), snapshot length 262144
    203.0.113.2.500 > 203.0.113.10.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[I]:
    (v2ke: len=65 group=#19)
    203.0.113.10.500 > 203.0.113.2.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[R]:
    (n: prot_id=#0 type=14(no_protocol_chosen))
    203.0.113.2.500 > 203.0.113.10.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[I]:
    (v2ke: len=65 group=#19)
    203.0.113.10.500 > 203.0.113.2.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[R]:
    (n: prot_id=#0 type=14(no_protocol_chosen))
[1]+  Done                    tcpdump -i eth0 -n -w refus.pcap udp port 500
```

`no_protocol_chosen` : **rien** de ce que vous proposez ne me va. Celle-là est une vraie panne, et c'est la cousine du `MM_NO_STATE` du chapitre précédent. Quel progrès, tout de même : IKEv2 *dit* pourquoi il refuse.

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-KERMARIC"
FGT-TREVAL (VPN-KERMARIC) # set dhgrp 14
FGT-TREVAL (VPN-KERMARIC) # next
FGT-TREVAL (phase1-interface) # end
```

### Le rétrécissement

Souvenez-vous de l'énigme du matin : en IKEv1, des sélecteurs différents donnaient un tunnel qui ne montait que d'un côté. IKEv2 a une réponse plus élégante, le **rétrécissement** (*narrowing*). Restreignons Kermaric au seul serveur de commandes :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended KERMARIC-TREVAL
R-KERMARIC(config-ext-nacl)#no permit ip 10.20.0.0 0.0.0.255 10.10.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#permit ip 10.20.0.0 0.0.0.255 host 10.10.0.20
R-KERMARIC(config-ext-nacl)#end
*Dec 28 08:36:53.808: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

```powershell
PS C:\Users\User> ping -n 1 10.10.0.20
Pinging 10.10.0.20 with 32 bytes of data:
Reply from 10.10.0.20: bytes=32 time<1ms TTL=62

Ping statistics for 10.10.0.20:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\User> ping -n 1 10.10.0.10
Pinging 10.10.0.10 with 32 bytes of data:
Request timed out.

Ping statistics for 10.10.0.10:
    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),
```

Le serveur répond, le poste de la direction non. Que s'est-il négocié ?

```ios
R-KERMARIC#show crypto ikev2 session | include selector
Child sa: local selector  10.20.0.0/0 - 10.20.0.255/65535
          remote selector 10.10.0.20/0 - 10.10.0.20/65535
```

Tréval proposait `10.10.0.0` à `10.10.0.255`. Le tunnel ne couvre que `10.10.0.20` : la **partie commune** des deux règlements. Personne n'a refusé, tout le monde s'est accordé sur l'intersection.

::: warning
C'est pratique, et c'est un piège : le tunnel est debout, tous les voyants sont au vert, et la moitié des postes ne passent pas. Quand « ça marche pour certains », lisez les sélecteurs **négociés**, pas ceux que vous avez configurés.
:::

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended KERMARIC-TREVAL
R-KERMARIC(config-ext-nacl)#no permit ip 10.20.0.0 0.0.0.255 host 10.10.0.20
R-KERMARIC(config-ext-nacl)#permit ip 10.20.0.0 0.0.0.255 10.10.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#end
*Dec 28 08:37:57.808: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
R-KERMARIC#write memory
Building configuration...
[OK]
```

```fortios
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-KERMARIC
```

### Le bureau ouvert, la salle vide

Au chapitre 7, un transform-set différent laissait la phase 1 debout et la phase 2 par terre. Et ici, où la première phase 2 voyage *dans* `IKE_AUTH` ? Essayons, avec une vieille recette :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto ipsec transform-set VIEUX esp-aes 128 esp-sha-hmac
R-KERMARIC(cfg-crypto-trans)#crypto map MOULINS 20 ipsec-isakmp
R-KERMARIC(config-crypto-map)#set transform-set VIEUX
R-KERMARIC(config-crypto-map)#end
*Dec 28 08:38:57.808: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w enfant.pcap udp port 500 &
[1] 83
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> ping -n 2 10.10.0.10
Pinging 10.10.0.10 with 32 bytes of data:
Request timed out.
Request timed out.

Ping statistics for 10.10.0.10:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

```ios
R-KERMARIC#show crypto ikev2 sa
 IPv4 Crypto IKEv2  SA

Tunnel-id Local                 Remote                fvrf/ivrf            Status
1         203.0.113.10/500      203.0.113.2/500       none/none            READY
      Encr: AES-CBC, keysize: 256, PRF: SHA256, Hash: SHA256, DH Grp:14, Auth sign: PSK, Auth verify: PSK
      Life/Active Time: 86400/28 sec

 IPv6 Crypto IKEv2  SA
R-KERMARIC#show crypto session
Crypto session current status

Interface: GigabitEthernet0/0
Session status: UP-IDLE
Peer: 203.0.113.2 port 500
  IKE SA: local 203.0.113.10/500 remote 203.0.113.2/500 Active
  IPSEC FLOW: permit ip 10.20.0.0/255.255.255.0 10.10.0.0/255.255.255.0
        Active SAs: 0, origin: crypto map

Interface: GigabitEthernet0/0
Session status: DOWN
Peer: 203.0.113.14 port 500
  IPSEC FLOW: permit ip 10.20.0.0/255.255.255.0 10.30.0.0/255.255.255.0
        Active SAs: 0, origin: crypto map
```

`READY` en haut, et pourtant rien ne passe. Le mot important est dans la seconde commande : **`UP-IDLE`**. La session est debout (*up*), mais désœuvrée (*idle*) : une IKE SA sans aucun enfant. Quand tout va bien, on lit `UP-ACTIVE`, et des lignes `IPSEC FLOW` en dessous.

Le FortiGate dit exactement la même chose avec des chiffres :

```fortios
FGT-TREVAL # diagnose vpn ike gateway list name VPN-KERMARIC
vd: root/0
name: VPN-KERMARIC
version: 2
interface: wan1 8
addr: 203.0.113.2:500 -> 203.0.113.10:500
created: 0s ago
IKE SA: created 1/1
IPsec SA: created 0/1
```

`IKE SA: created 1/1`, `IPsec SA: created 0/1`. Un bureau, zéro contrat.

```console
root@ecoute:~# kill %1
root@ecoute:~# 6 packets captured
6 packets received by filter
0 packets dropped by kernel
tcpdump -n -r enfant.pcap
reading from file enfant.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:39:37.808368 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: parent_sa ikev2_init[I]
08:39:37.808383 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: parent_sa ikev2_init[R]
08:39:37.808394 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: child_sa  ikev2_auth[I]
08:39:37.808402 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: child_sa  ikev2_auth[R]
08:39:41.808430 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: child_sa  child_sa[I]
08:39:41.808435 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: child_sa  child_sa[R]
[1]+  Done                    tcpdump -i eth0 -n -w enfant.pcap udp port 500
```

Et voici comment le lire sur le fil. Les quatre messages habituels, puis, au `ping` suivant, un échange nouveau : `child_sa`. Kermaric n'a pas refait toute la cérémonie. Il a gardé l'IKE SA, qui est bonne, et n'a redemandé que l'enfant, avec un `CREATE_CHILD_SA`. Deux messages. Refusés à nouveau, puisque rien n'a changé.

::: remember
En IKEv2, un désaccord sur la **phase 2** ne détruit pas la phase 1. `READY` et `UP-IDLE`, ou `created 1/1` et `0/1` : ne touchez ni à la clé, ni au groupe. Relisez le transform-set et les sélecteurs.
:::

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto map MOULINS 20 ipsec-isakmp
R-KERMARIC(config-crypto-map)#set transform-set AES256-SHA256
R-KERMARIC(config-crypto-map)#exit
R-KERMARIC(config)#no crypto ipsec transform-set VIEUX
R-KERMARIC(config)#end
*Dec 28 08:41:05.808: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
R-KERMARIC#write memory
Building configuration...
[OK]
```

### IKEv1 ou IKEv2 ?

Avant de juger, mesurons. `ECOUTE` a gardé la capture du chapitre 7 et celle de ce matin. Un petit calcul fait le total des paquets IKE de chacune :

```console
root@ecoute:~# for f in ikev1 ikev2; do tcpdump -n -v -r $f.pcap udp port 500 2>/dev/null | awk -v f=$f '/length [0-9]+\)$/ { gsub(/\)/, ""); n++; o += $NF } END { print f " : " n " messages, " o " octets" }'; done
ikev1 : 9 messages, 1848 octets
ikev2 : 4 messages, 1424 octets
```

Moins de la moitié des messages, et près d'un quart d'octets en moins. Sur une ligne terrestre, la différence ne se sent pas. Mais ce qui coûte, dans une négociation, ce n'est pas la taille : c'est l'**attente**. IKEv1 demande quatre allers-retours et demi avant de laisser partir le premier paquet utile, IKEv2 en demande deux. Sur une liaison satellite, où un aller-retour prend six dixièmes de seconde, cela fait près de trois secondes contre un peu plus d'une. Et sur un réseau mobile qui perd un paquet sur vingt, neuf occasions de trébucher au lieu de quatre.

| | IKEv1 | IKEv2 |
|---|---|---|
| Messages avant le premier paquet | 9 | 4 |
| Octets sur le fil, mesurés chez nous | 1 848 | 1 424 |
| Allers-retours | 4 et demi | 2 |
| Un tunnel de plus entre les mêmes passerelles | 3 messages | 2 messages |
| Mode agressif | possible, dangereux | n'existe pas |
| Refus expliqués | rarement | oui |
| Sélecteurs différents | échec ou demi-panne | rétrécissement |
| Traversée de NAT, détection de pair mort | ajoutées après coup | d'origine |
| Statut | déclaré obsolète par la RFC 9395 (2023) | à utiliser |

La question est vite réglée. Pour tout tunnel **nouveau**, IKEv2. Celui de Kermaric à Ancelin restera en IKEv1 quelque temps encore, parce que vous en rencontrerez longtemps, et qu'il faut bien s'entraîner sur quelque chose.

### Exercez-vous

À Kermaric, quelqu'un a retapé la clé de Tréval de mémoire :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto ikev2 keyring CLES
R-KERMARIC(config-ikev2-keyring)#peer TREVAL
R-KERMARIC(config-ikev2-keyring-peer)#pre-shared-key Froment-Dore-2460
R-KERMARIC(config-ikev2-keyring-peer)#end
*Dec 28 08:41:25.808: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

### Exercice : une clé retapée de mémoire

1. Prévoyez, sans rien taper : combien de messages `isakmp` verra-t-on dans la capture ? Et que dira `show crypto session` : `UP-IDLE`, ou rien du tout ?
2. Vérifiez avec `ECOUTE` et un `ping` depuis `PC-KERMARIC` vers `10.10.0.10`.
3. Que dit `show crypto ikev2 sa` ? Comparez avec ce que disait IKEv1 dans la même situation, au chapitre 7. Réparez.

#### Correction

**1.** La clé ne sert qu'à prouver son identité, donc dans `IKE_AUTH`. `IKE_SA_INIT` va réussir : on attend **quatre** messages, comme pour un succès. C'est l'absence d'ESP derrière qui trahit la panne.

```console
root@ecoute:~# tcpdump -i eth0 -n -w exercice.pcap udp port 500 &
[1] 84
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> ping -n 1 10.10.0.10
Pinging 10.10.0.10 with 32 bytes of data:
Request timed out.

Ping statistics for 10.10.0.10:
    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 4 packets captured
4 packets received by filter
0 packets dropped by kernel
tcpdump -n -r exercice.pcap
reading from file exercice.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:42:05.808495 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: parent_sa ikev2_init[I]
08:42:05.808511 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: parent_sa ikev2_init[R]
08:42:05.808522 IP 203.0.113.10.500 > 203.0.113.2.500: isakmp: child_sa  ikev2_auth[I]
08:42:05.808527 IP 203.0.113.2.500 > 203.0.113.10.500: isakmp: child_sa  ikev2_auth[R]
[1]+  Done                    tcpdump -i eth0 -n -w exercice.pcap udp port 500
```

Quatre messages, et le silence. L'espion, lui, ne sait même pas que cela a échoué : le refus est à l'intérieur du dernier message, chiffré.

**3.** La liste est vide : IKEv2 ne garde pas d'association à moitié construite.

```ios
R-KERMARIC#show crypto ikev2 sa
There are no IKEv2 SAs.
```

En IKEv1, la même faute laissait derrière elle un `MM_KEY_EXCH` fort éloquent. Ici, l'absence est le symptôme. Ne la confondez pas avec l'`UP-IDLE` de tout à l'heure : là, les deux passerelles s'étaient reconnues ; ici, non. Retenez l'ordre des questions : *y a-t-il une IKE SA ?* Si non, regardez les algorithmes et la clé. *A-t-elle un enfant ?* Si non, regardez la phase 2.

Pour trancher entre les algorithmes et la clé, la capture suffit. Deux messages : on a échoué sur les algorithmes. Quatre : sur la clé.

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto ikev2 keyring CLES
R-KERMARIC(config-ikev2-keyring)#peer TREVAL
R-KERMARIC(config-ikev2-keyring-peer)#pre-shared-key Froment-Dore-2406
R-KERMARIC(config-ikev2-keyring-peer)#end
*Dec 28 08:43:09.808: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
R-KERMARIC#write memory
Building configuration...
[OK]
```

```powershell
PS C:\Users\User> ping -n 2 10.10.0.10
Pinging 10.10.0.10 with 32 bytes of data:
Reply from 10.10.0.10: bytes=32 time<1ms TTL=126
Reply from 10.10.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.10.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

::: summary
- IKEv2 monte un tunnel en **quatre messages** : `IKE_SA_INIT` (algorithmes et Diffie-Hellman), puis `IKE_AUTH` (identités et premier tunnel).
- Phase 1 devient **IKE SA**, phase 2 devient **Child SA**. ESP ne change pas.
- **FortiGate** : phase1-interface, phase2-interface, route, politiques (deux).
- **Cisco** : proposal et policy pour les algorithmes, keyring et profile pour le correspondant, `set ikev2-profile` dans la crypto map.
- `show crypto ikev2 sa` pour IKEv2 ; `show crypto isakmp sa` ne montre qu'IKEv1.
- `debug crypto ikev2` donne pour chaque message son sens, ses deux **SPI**, son **numéro** et ses charges utiles. Une réponse porte le numéro de sa question.
- `UP-IDLE`, ou `IPsec SA: created 0/1` : la phase 1 est bonne, la phase 2 est refusée.
- `INVALID_KE_PAYLOAD` : « reprends avec ce groupe-là ». `NO_PROPOSAL_CHOSEN` : « rien ne me va ».
- **Rétrécissement** : le tunnel couvre l'intersection des sélecteurs. Lisez ceux qui sont négociés.
- Une clé pré-partagée par tunnel, et IKEv2 pour tout ce qui est neuf.
:::
