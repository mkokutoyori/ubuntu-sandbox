## La phase 1 ne monte pas

Vous avez posé les deux premières questions. Les passerelles se joignent, quelqu'un demande bien le tunnel, et la réponse à la troisième est « non ». Bonne nouvelle : le champ des possibles vient de se réduire à six familles de pannes. Six, pas soixante.

Dans ce chapitre, Gaspard va les provoquer une par une. Je vous montre chaque fois ce que l'on voit **avant** de savoir, comme dans la vraie vie, et vous essayez de nommer le coupable avant moi. Les commandes de la rubrique « Dans les coulisses » sont à taper les yeux mi-clos.

### Jusqu'où est-on allé ?

Rappelez-vous l'exercice du chapitre 11 : la même erreur n'a pas le même sens selon **l'endroit** où elle apparaît. Une phase 1 se déroule en trois temps, et chacun a ses maladies.

| Le temps | Ce qui s'y passe | Ce qui peut casser |
|---|---|---|
| 1. On s'appelle | le premier message part, une réponse revient | un filtre, une mauvaise adresse, la **version** d'IKE, le **mode** |
| 2. On s'accorde | les algorithmes, puis Diffie-Hellman | la **proposition** |
| 3. On se reconnaît | les identités et les preuves, chiffrées | la **clé**, l'**identité**, le **certificat** |

Avant de chercher *quoi*, on cherche *quel temps*. Pour cela, il faut deux choses : l'état affiché par les passerelles, et la capture.

### Première panne : le grand silence

**Dans les coulisses.** Gaspard a trouvé sur un forum « la liste d'accès qui protège votre routeur d'Internet ». Il l'a posée à Kermaric.

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended FILTRE-INTERNET
R-KERMARIC(config-ext-nacl)#permit icmp any any
R-KERMARIC(config-ext-nacl)#permit tcp any any established
R-KERMARIC(config-ext-nacl)#deny ip any any
R-KERMARIC(config-ext-nacl)#exit
R-KERMARIC(config)#interface GigabitEthernet0/0
R-KERMARIC(config-if)#ip access-group FILTRE-INTERNET in
R-KERMARIC(config-if)#end
*Dec 28 14:36:19.668: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
*Dec 28 14:36:19.668: %CRYPTO-5-SESSION_STATUS: Crypto tunnel is DOWN.  Peer 203.0.113.14:500       Id: 203.0.113.14
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w silence.pcap "host 203.0.113.14 and host 203.0.113.10 and udp port 500" &
[1] 64
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

**Le symptôme.** Kermaric ne joint plus Ancelin :

```powershell
PS C:\Users\User> ping -n 2 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Request timed out.
Request timed out.

Ping statistics for 10.30.0.10:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

**L'enquête.** Question 1 :

```ios
R-KERMARIC#ping 203.0.113.14
Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 203.0.113.14, timeout is 2 seconds:
!!!!!
Success rate is 100 percent (5/5), round-trip min/avg/max = 0/0/0 ms
```

Cinq sur cinq. L'opérateur est innocent. Question 2 :

```ios
R-KERMARIC#show crypto session | include status|Peer|IKE
Crypto session current status
Session status: DOWN-NEGOTIATING
Peer: 203.0.113.14 port 500
  IKE SA: local 203.0.113.10/500 remote 203.0.113.14/500 Inactive
Session status: DOWN
Peer: 203.0.113.2 port 500
```

`DOWN-NEGOTIATING` : le routeur appelle bel et bien. Question 3 :

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.14    203.0.113.10    MM_NO_STATE    1002    ACTIVE

IPv6 Crypto ISAKMP SA
```

`MM_NO_STATE` : on est resté au premier temps. Deux explications possibles, disait le chapitre 7 : personne ne répond, ou la réponse est un refus. La capture départage :

```console
root@ecoute:~# kill %1
root@ecoute:~# 4 packets captured
4 packets received by filter
0 packets dropped by kernel
tcpdump -n -r silence.pcap | head -n 5
reading from file silence.pcap, link-type EN10MB (Ethernet), snapshot length 262144
14:36:59.669003 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
14:36:59.669009 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident
14:37:03.669018 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
14:37:03.669024 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 R ident
[1]+  Done                    tcpdump -i eth0 -n -w silence.pcap "host 203.0.113.14 and host 203.0.113.10 and udp port 500"
```

Lisez lentement, car il y a un piège. Ancelin **a répondu** : `phase 1 R ident`, quelques millionièmes de seconde après la question. Et pourtant Kermaric repose exactement la même question quatre secondes plus tard, comme si de rien n'était.

::: remember
**Question, réponse, même question.** Celui qui demande n'entend pas la réponse. La panne n'est ni dans l'accord, ni chez l'autre : quelque chose jette ce qui **revient**, entre l'endroit de la capture et celui qui a posé la question.
:::

Entre `ECOUTE` et le cerveau du routeur, il ne reste que l'opérateur, qui n'a rien changé, et l'interface du routeur :

```ios
R-KERMARIC#show running-config interface GigabitEthernet0/0
Building configuration...

Current configuration : 178 bytes
!
interface GigabitEthernet0/0
 description Vers l'operateur
 ip address 203.0.113.10 255.255.255.252
 ip access-group FILTRE-INTERNET in
 ip nat outside
 crypto map MOULINS
end
R-KERMARIC#show ip access-lists FILTRE-INTERNET
Extended IP access list FILTRE-INTERNET
    10 permit icmp any any (5 matches)
    20 permit tcp any any established
    30 deny ip any any (2 matches)
```

`ip access-group FILTRE-INTERNET in`, et une liste qui avoue. Elle laisse entrer les `ping` et les réponses aux connexions TCP, et jette tout le reste : `deny ip any any`, avec un compteur qui monte. Or IKE voyage en **UDP**. Les questions sortent, car la liste ne regarde que ce qui entre. Les réponses se cassent le nez sur la porte.

Voyez comme le `ping` était trompeur. L'auteur de la liste l'avait autorisé, justement pour pouvoir dépanner. Il prouve que l'ICMP passe, et rien de plus.

**La réparation**, provisoire, est de retirer la liste :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#interface GigabitEthernet0/0
R-KERMARIC(config-if)#no ip access-group FILTRE-INTERNET in
R-KERMARIC(config-if)#end
*Dec 28 14:39:07.669: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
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

::: info
Filtrer l'interface qui regarde Internet reste une excellente idée. C'est la liste qui est mauvaise, pas l'intention. Nous en écrirons une bonne au chapitre 25. En attendant, Gaspard range son forum.
:::

### Deuxième panne : le dialogue de sourds

**Dans les coulisses**, à Tréval :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-ANCELIN"
FGT-TREVAL (VPN-ANCELIN) # set proposal aes256-sha512
FGT-TREVAL (VPN-ANCELIN) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-ANCELIN
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w refus.pcap "host 203.0.113.14 and host 203.0.113.2 and udp port 500" &
[1] 65
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

**Le symptôme.** Ancelin ne peut plus commander :

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

**L'enquête.** Du côté qui appelle :

```vrp
<R-ANCELIN>display ike sa
IKE SA information :
    Conn-ID       Peer            VPN   Flag(s)   Phase   RemoteType  RemoteID
  ----------------------------------------------------------------------------------
    5             203.0.113.10:500      RD|A      v1:2    IP          203.0.113.10
    1003          203.0.113.10:500      RD|A      v1:1    IP          203.0.113.10
    1004          203.0.113.2:500                 v2:1

   Number of IKE SA : 3
  ----------------------------------------------------------------------------------

  Flag Description:
  RD--READY   ST--STAYALIVE   RL--REPLACED   FD--FADING   TO--TIMEOUT
  HRT--HEARTBEAT   LKG--LAST KNOWN GOOD SEQ NO.   BCK--BACKED UP
  M--ACTIVE   S--STANDBY   A--ALONE  NEG--NEGOTIATING
<R-ANCELIN>display ike error-info
 current info Num :1
 ike error information:
  current ike Error-info number 1
  -----------------------------------------------------------------------------
  peer      port      error-reason                version     error-time
  -----------------------------------------------------------------------------
  203.0.113.2 500       phase1 proposal mismatch   v2          2026-12-28 14:40:28
```

La ligne `v2:1` de Tréval n'a pas son `RD`. Et le motif est écrit noir sur blanc : `phase1 proposal mismatch`. Sur le fil :

```console
root@ecoute:~# kill %1
root@ecoute:~# 4 packets captured
4 packets received by filter
0 packets dropped by kernel
tcpdump -n -v -r refus.pcap | grep -E 'ikev2_|type=(encr|integ|dh|14)'
reading from file refus.pcap, link-type EN10MB (Ethernet), snapshot length 262144
    203.0.113.14.500 > 203.0.113.2.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[I]:
            (t: #1 type=encr id=aes (type=keylen value=0100))
            (t: #3 type=integ id=#12 )
            (t: #4 type=dh id=#19 )))
    203.0.113.2.500 > 203.0.113.14.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[R]:
    (n: prot_id=#0 type=14(no_protocol_chosen))
    203.0.113.14.500 > 203.0.113.2.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[I]:
            (t: #1 type=encr id=aes (type=keylen value=0100))
            (t: #3 type=integ id=#12 )
            (t: #4 type=dh id=#19 )))
    203.0.113.2.500 > 203.0.113.14.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[R]:
    (n: prot_id=#0 type=14(no_protocol_chosen))
[1]+  Done                    tcpdump -i eth0 -n -w refus.pcap "host 203.0.113.14 and host 203.0.113.2 and udp port 500"
```

Deuxième temps. Ancelin énumère ce qu'il sait faire (`encr`, `integ`, `dh`), et Tréval répond `no_protocol_chosen` : rien de tout cela ne me convient. Si vous avez la main sur celui qui refuse, son journal dit la même chose avec ses mots :

```fortios
FGT-TREVAL # execute log filter reset
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter field level error
FGT-TREVAL # execute log filter view-lines 100
FGT-TREVAL # execute log display
[... 30 lignes omises ...]
27: date=2026-12-28 time=15:40:28 eventtime=1798468828719689000 logid="0101037124" type="event" subtype="vpn" level="error" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec phase 1 error" msg="IPsec phase 1 error" action="negotiate" remip=203.0.113.14 locip=203.0.113.2 remport=500 locport=500 outintf="wan1" cookies="f63d765f597c1265/0d87b13977004e22" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-ANCELIN" status="negotiate_error" reason="peer SA proposal not match local policy"
```

`level error` n'a gardé que les erreurs, et j'ai coupé tout ce qui précède la dernière. `reason="peer SA proposal not match local policy"` : ce que propose l'autre ne correspond pas à mon règlement.

::: question
D'accord, mais *lequel* des algorithmes ?
:::

Personne ne vous le dira. Ni l'un ni l'autre ne sait lequel des deux a raison. Il faut donc mettre les deux recettes côte à côte :

```fortios
FGT-TREVAL # show vpn ipsec phase1-interface VPN-ANCELIN | grep proposal
        set proposal aes256-sha512
```

```vrp
<R-ANCELIN>display ike proposal number 20
Number of IKE Proposals: 1

-------------------------------------------
 IKE Proposal: 20
  Authentication method      : pre-shared
  Authentication algorithm   : SHA2-256
  Encryption algorithm       : AES-CBC-256
  DH group                   : ECP-256
  SA duration                : 86400
  PRF                        : PRF-HMAC-SHA2-256
-------------------------------------------
```

SHA-512 à gauche, SHA2-256 à droite. Sortez la feuille du chapitre 12 : elle dit SHA-256. C'est donc Tréval qui a dévié.

::: remember
Quand deux configurations diffèrent, **aucune des deux n'est « la bonne »**. C'est la feuille qui tranche. Pas de feuille ? Vous venez de découvrir pourquoi il en faut une.
:::

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-ANCELIN"
FGT-TREVAL (VPN-ANCELIN) # set proposal aes256-sha256
FGT-TREVAL (VPN-ANCELIN) # next
FGT-TREVAL (phase1-interface) # end
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.054 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.035/0.054/0.018 ms
```

### Troisième panne : la clé

**Dans les coulisses**, à Ancelin, on a retapé la clé de Tréval :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike peer TREVAL
[R-ANCELIN-ike-peer-TREVAL]pre-shared-key cipher Epeautre-Gris-3135
[R-ANCELIN-ike-peer-TREVAL]quit
[R-ANCELIN]quit
<R-ANCELIN>reset ike sa
```

```fortios
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-ANCELIN
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w cle.pcap "host 203.0.113.14 and host 203.0.113.2" &
[1] 66
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

**Le symptôme** est toujours le même, c'est bien le problème :

```console
root@pc-ancelin:~# ping -c 1 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
1 packets transmitted, 0 received, 100% packet loss, time 0ms
```

**L'enquête** commence cette fois par la capture, pour changer :

```console
root@ecoute:~# kill %1
root@ecoute:~# 4 packets captured
4 packets received by filter
0 packets dropped by kernel
tcpdump -n -r cle.pcap
reading from file cle.pcap, link-type EN10MB (Ethernet), snapshot length 262144
14:44:10.220281 IP 203.0.113.14.500 > 203.0.113.2.500: isakmp: parent_sa ikev2_init[I]
14:44:10.220290 IP 203.0.113.2.500 > 203.0.113.14.500: isakmp: parent_sa ikev2_init[R]
14:44:10.220299 IP 203.0.113.14.500 > 203.0.113.2.500: isakmp: child_sa  ikev2_auth[I]
14:44:10.220305 IP 203.0.113.2.500 > 203.0.113.14.500: isakmp: child_sa  ikev2_auth[R]
[1]+  Done                    tcpdump -i eth0 -n -w cle.pcap "host 203.0.113.14 and host 203.0.113.2"
```

Quatre messages, comme pour une réussite. L'accord sur les algorithmes a eu lieu (`ikev2_init`), l'échange chiffré aussi (`ikev2_auth`). Et derrière, **rien** : pas un seul paquet ESP. On est tombé au troisième temps. Le refus est à l'intérieur du dernier message, sous enveloppe, et l'espion ne le lira pas. Nous, si :

```vrp
<R-ANCELIN>display ike error-info
 current info Num :1
 ike error information:
  current ike Error-info number 1
  -----------------------------------------------------------------------------
  peer      port      error-reason                version     error-time
  -----------------------------------------------------------------------------
  203.0.113.2 500       authentication fail        v2          2026-12-28 14:44:10
```

```fortios
FGT-TREVAL # execute log filter reset
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter field level error
FGT-TREVAL # execute log filter view-lines 100
FGT-TREVAL # execute log display
[... 32 lignes omises ...]
29: date=2026-12-28 time=15:44:10 eventtime=1798469050220305400 logid="0101037124" type="event" subtype="vpn" level="error" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec phase 1 error" msg="IPsec phase 1 error" action="negotiate" remip=203.0.113.14 locip=203.0.113.2 remport=500 locport=500 outintf="wan1" cookies="609a0ff5ab924739/7625b7a74fbea0ef" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-ANCELIN" status="negotiate_error" reason="probable preshared key mismatch"
```

`authentication fail` d'un côté, `probable preshared key mismatch` de l'autre. Remarquez le mot *probable*. Le FortiGate ne peut pas en être sûr : il a reçu une preuve fausse, il ne sait pas pourquoi elle est fausse. Dans l'immense majorité des cas, c'est la clé.

Comparons donc les clés :

```vrp
<R-ANCELIN>display ike peer brief
Current ike peer number: 2
---------------------------------------------------------------------------
Peer name        Version  Exchange-mode   Proposal   Id-type   RemoteAddr
---------------------------------------------------------------------------
KERMARIC         v1       main            10         IP        203.0.113.10
TREVAL           v2       main            20         IP        203.0.113.2
<R-ANCELIN>display current-configuration | include shared
 pre-shared-key cipher /2KrXn0jPvzKUvSXfK3huA
 pre-shared-key cipher Phiyq4ybLUUArDtBbbR6D3qxEjJcWQ4Vhblaowmlntk
```

::: error
Et là, l'impasse. Les clés sont affichées **chiffrées**, chaque marque à sa façon. Deux chaînes différentes ne prouvent pas que les clés diffèrent, et rien ne vous permet de les comparer entre un Huawei et un FortiGate.
:::

On ne compare pas une clé : on la **retape**, des deux côtés, depuis la source, c'est-à-dire le coffre où elle est rangée. Au clavier, méfiez-vous des jumeaux (`O` et `0`, `l` et `1`), et des copier-coller qui emportent une espace à la fin.

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike peer TREVAL
[R-ANCELIN-ike-peer-TREVAL]pre-shared-key cipher Epeautre-Gris-3315
[R-ANCELIN-ike-peer-TREVAL]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.055 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.036/0.055/0.019 ms
```

(Pour la petite histoire : `3135` au lieu de `3315`. Deux chiffres intervertis, la faute la plus humaine qui soit.)

### Quatrième panne : une langue morte

**Dans les coulisses**, à Brézac :

```console
root@gw-brezac:~# sed -i 's/keyexchange=ikev2/keyexchange=ikev1/' /etc/ipsec.conf
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
```

**Le symptôme**, et la première question :

```console
root@srv-labo:~# ping -c 2 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.

--- 10.10.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

```console
root@gw-brezac:~# ping -c 1 203.0.113.2
PING 203.0.113.2 (203.0.113.2) 56(84) bytes of data.
64 bytes from 203.0.113.2: icmp_seq=1 ttl=62 time=0.007 ms

--- 203.0.113.2 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.007/0.007/0.007/0.000 ms
```

Tréval répond. Écoutons ce qui se passe quand Brézac appelle :

```console
root@ecoute:~# tcpdump -i eth0 -n -w version.pcap "host 203.0.113.18 and udp port 500" &
[1] 67
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@gw-brezac:~# ipsec up treval
initiating Main Mode IKE_SA treval[2] to 203.0.113.2
sending retransmit 1 of request message ID 0, seq 1
sending retransmit 2 of request message ID 0, seq 1
sending retransmit 3 of request message ID 0, seq 1
[... 18 lignes omises ...]
giving up after 5 retransmits
establishing IKE_SA failed, peer not responding
establishing connection 'treval' failed
```

strongSwan insiste, patiente, réessaie, et finit par renoncer : `peer not responding`. Un grand silence, comme dans la première panne ? Regardons :

```console
root@ecoute:~# kill %1
root@ecoute:~# 18 packets captured
18 packets received by filter
0 packets dropped by kernel
tcpdump -n -v -r version.pcap | grep isakmp | sort | uniq -c
reading from file version.pcap, link-type EN10MB (Ethernet), snapshot length 262144
     18         (p: #1 protoid=isakmp transform=1
     18     203.0.113.18.500 > 203.0.113.2.500: isakmp 1.0 msgid 00000000: phase 1 I ident:
[1]+  Done                    tcpdump -i eth0 -n -w version.pcap "host 203.0.113.18 and udp port 500"
```

Pas tout à fait. Dans la première panne, la réponse existait, et se perdait. Ici, **il n'y en a pas**. La même question, encore et encore, dans un seul sens. Alors, un filtre à Tréval ?

Possible. Mais regardez le premier mot de la ligne : `isakmp 1.0`. Brézac parle **IKEv1**. Et Tréval ?

```fortios
FGT-TREVAL # show vpn ipsec phase1-interface VPN-BREZAC | grep ike-version
        set ike-version 2
```

Voilà. Une passerelle qui n'attend que de l'IKEv2 ne répond pas « je ne parle pas cette langue » à un message IKEv1. Elle l'ignore. Vu de l'autre bout, c'est exactement comme si elle était éteinte.

::: warning
Un silence a donc au moins **trois** causes : un filtre, une adresse de correspondant inconnue chez l'autre (il ne répond pas aux inconnus), et une version d'IKE qu'il n'attend pas. Avant d'écrire à l'opérateur, lisez la version dans votre propre capture. Cela prend cinq secondes, et l'opérateur vous en saura gré.
:::

```console
root@gw-brezac:~# sed -i 's/keyexchange=ikev1/keyexchange=ikev2/' /etc/ipsec.conf
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
```

```console
root@srv-labo:~# ping -c 3 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.
64 bytes from 10.10.0.10: icmp_seq=2 ttl=126 time=0.019 ms
64 bytes from 10.10.0.10: icmp_seq=3 ttl=126 time=0.017 ms

--- 10.10.0.10 ping statistics ---
3 packets transmitted, 2 received, 33.3333% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.017/0.018/0.019/0.001 ms
```

### Cinquième panne : la porte refusée

**Dans les coulisses.** Vous avez lu le chapitre 7, et vous avez bien fait : à Kermaric, vous interdisez le mode agressif, une fois pour toutes.

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto isakmp aggressive-mode disable
R-KERMARIC(config)#end
*Dec 28 14:49:35.220: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#clear crypto session
```

À Ancelin, Gaspard avait gardé une vieille note :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike peer KERMARIC
[R-ANCELIN-ike-peer-KERMARIC]exchange-mode aggressive
[R-ANCELIN-ike-peer-KERMARIC]quit
[R-ANCELIN]quit
<R-ANCELIN>reset ike sa
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w agressif.pcap "host 203.0.113.10 and udp port 500" &
[1] 68
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

**Le symptôme**, dans les deux sens :

```console
root@pc-ancelin:~# ping -c 2 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.

--- 10.20.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

```powershell
PS C:\Users\User> ping -n 1 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Request timed out.

Ping statistics for 10.30.0.10:
    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),
```

**L'enquête** :

```console
root@ecoute:~# kill %1
root@ecoute:~# 3 packets captured
3 packets received by filter
0 packets dropped by kernel
tcpdump -n -r agressif.pcap | head -n 4
reading from file agressif.pcap, link-type EN10MB (Ethernet), snapshot length 262144
14:50:35.221021 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 I agg
14:50:36.221037 IP 203.0.113.14.500 > 203.0.113.10.500: isakmp: phase 1 I agg
14:50:56.721085 IP 203.0.113.10.500 > 203.0.113.14.500: isakmp: phase 1 I ident
[1]+  Done                    tcpdump -i eth0 -n -w agressif.pcap "host 203.0.113.10 and udp port 500"
```

`phase 1 I agg` : Ancelin propose le mode agressif, et personne ne lui répond. Dernière ligne, c'est Kermaric qui essaie à son tour, en mode principal (`ident`), et c'est Ancelin qui se tait. Deux personnes devant deux portes différentes, chacune attendant l'autre.

Celui qui refuse a pris la peine de l'écrire dans son journal :

```ios
R-KERMARIC#show logging | include MODE_FAILURE
*Dec 28 14:50:35.221: %CRYPTO-6-IKMP_MODE_FAILURE: Processing of Aggressive mode failed with peer at 203.0.113.14
*Dec 28 14:50:36.221: %CRYPTO-6-IKMP_MODE_FAILURE: Processing of Aggressive mode failed with peer at 203.0.113.14
```

C'est ici que la règle du chapitre 22 prend tout son sens : quand la réponse est « non », on va voir **les deux** côtés. Ancelin ne sait rien. Kermaric sait tout. Un coup d'œil à la liste des correspondants suffit pour finir :

```vrp
<R-ANCELIN>display ike peer brief
Current ike peer number: 2
---------------------------------------------------------------------------
Peer name        Version  Exchange-mode   Proposal   Id-type   RemoteAddr
---------------------------------------------------------------------------
KERMARIC         v1       aggressive      10         IP        203.0.113.10
TREVAL           v2       main            20         IP        203.0.113.2
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike peer KERMARIC
[R-ANCELIN-ike-peer-KERMARIC]exchange-mode main
[R-ANCELIN-ike-peer-KERMARIC]quit
[R-ANCELIN]quit
<R-ANCELIN>reset ike sa
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

```ios
R-KERMARIC#clear crypto session
```

```console
root@pc-ancelin:~# ping -c 2 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.098 ms
64 bytes from 10.20.0.10: icmp_seq=2 ttl=126 time=0.015 ms

--- 10.20.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.015/0.056/0.098/0.041 ms
```

On répare du côté d'Ancelin, bien sûr. Rouvrir le mode agressif à Kermaric aurait fait marcher le tunnel, et reculer la sécurité de vingt ans. Un dépannage n'est pas un prétexte pour démonter la serrure.

### Sixième panne : l'erreur sur la personne

**Dans les coulisses**, à Tréval :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-BREZAC"
FGT-TREVAL (VPN-BREZAC) # set peertype one
FGT-TREVAL (VPN-BREZAC) # set peerid "labo.brezac.example"
FGT-TREVAL (VPN-BREZAC) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-BREZAC
```

**Le symptôme**, vu de Brézac :

```console
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:~# ipsec up treval
initiating IKE_SA treval[1] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
authentication of 'C=FR, O=Les Moulins de Treval, CN=203.0.113.18' (myself) with RSA signature successful
establishing CHILD_SA treval{2} reqid 1
received AUTHENTICATION_FAILED notify error
establishing connection 'treval' failed
```

`AUTHENTICATION_FAILED`. Troisième temps, et le même message que pour une mauvaise clé. Seulement, entre Tréval et Brézac, il n'y a plus de clé partagée depuis le chapitre 18 : il y a des certificats. Vous vérifiez les dates, l'autorité, la liste de révocation. Rien à redire, et pour cause : le certificat est bon.

Car à ce troisième temps, on présente **deux** choses : une preuve, et une **identité**. « Je suis untel, et voici la preuve. » Tréval vérifie la preuve, mais il vérifie aussi que cet *untel* est bien celui qu'il attend.

```fortios
FGT-TREVAL # show vpn ipsec phase1-interface VPN-BREZAC | grep peer
        set peertype one
        set peerid "labo.brezac.example"
```

```console
root@gw-brezac:~# ipsec statusall | grep -E 'local|remote'
      treval:   local:  [C=FR, O=Les Moulins de Treval, CN=203.0.113.18] uses public key authentication
      treval:   remote: [C=FR, ST=*, L=*, O=Les Moulins de Treval, OU=*, CN=203.0.113.2] uses public key authentication
```

Tréval attend quelqu'un qui se présente sous le nom de `labo.brezac.example`. Brézac, lui, se présente sous le nom inscrit dans son certificat, `C=FR, O=Les Moulins de Treval, CN=203.0.113.18`. Ce n'est pas le nom attendu, et la meilleure preuve du monde n'y changera rien. Avec une clé partagée, la panne serait exactement la même : une passerelle à qui l'on n'a rien dit se présente alors par son adresse.

::: info
Vérifier l'identité est une **bonne** pratique, et presque une obligation avec des certificats : c'est ce qui empêche le moulin voisin, dont le certificat est parfaitement valable, de se faire passer pour Brézac. Mais elle se décide à deux. L'identité est une ligne de la feuille, comme le reste. Chez strongSwan, c'est `leftid` ; chez Cisco, `match identity remote` ; chez Huawei, `local-id` et `remote-id` ; chez FortiGate, `peertype` et `peerid`.
:::

Cette panne arrive aussi toute seule, le jour où une passerelle passe derrière un NAT. Son adresse visible change, mais elle continue à se présenter sous son adresse **intérieure**, que l'autre n'a jamais vue.

Le changement n'était écrit sur aucune feuille : on revient en arrière.

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-BREZAC"
FGT-TREVAL (VPN-BREZAC) # set peertype any
FGT-TREVAL (VPN-BREZAC) # next
FGT-TREVAL (phase1-interface) # end
```

```console
root@srv-labo:~# ping -c 3 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.
64 bytes from 10.10.0.10: icmp_seq=2 ttl=126 time=0.017 ms
64 bytes from 10.10.0.10: icmp_seq=3 ttl=126 time=0.017 ms

--- 10.10.0.10 ping statistics ---
3 packets transmitted, 2 received, 33.3333% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

### Et les certificats ?

Quand on se reconnaît par certificat, comme aux chapitres 17 et 18, le troisième temps gagne quatre occasions de rater :

| Ce qui ne va pas | Comment on le reconnaît | Où regarder |
|---|---|---|
| le certificat a **expiré** | tout marchait hier, rien n'a été touché, et ça tombe à une heure ronde | la date de fin |
| il n'est **pas encore valable** | la passerelle vient de redémarrer | l'**horloge** de la passerelle |
| l'autorité est **inconnue** | le tunnel n'a jamais marché | le certificat de l'autorité, chez celui qui vérifie |
| le **nom** ne correspond pas | la preuve est bonne, l'identité non | le nom inscrit dans le certificat, comme ci-dessus |

::: warning
Pensez à l'**horloge**. Un équipement qui a perdu l'heure pendant une coupure croit vivre des années en arrière : tous les certificats du monde lui paraissent « pas encore valables ». La panne ressemble à de la cryptographie, le remède est un serveur de temps.
:::

### Le tableau des signatures

Voici tout le chapitre sur une page. C'est le tableau que j'aurais aimé avoir le premier vendredi.

| Ce que montre la capture | Cisco (IKEv1) | Huawei | FortiGate | strongSwan | Le coupable |
|---|---|---|---|---|---|
| question, réponse, même question | `MM_NO_STATE` | rien | rien | `retransmit` | un filtre au **retour** |
| la question seule, sans fin | `MM_NO_STATE` | rien | rien | `peer not responding` | filtre, version d'IKE, mode, correspondant inconnu |
| un refus au premier échange | `MM_NO_STATE` | `phase1 proposal mismatch` | `peer SA proposal not match local policy` | `NO_PROPOSAL_CHOSEN` avant `IKE_SA established` | les algorithmes, le groupe |
| tout l'échange, puis plus rien | `MM_KEY_EXCH` | `authentication fail` | `probable preshared key mismatch` | `AUTHENTICATION_FAILED` | la clé, l'identité, le certificat |

### Exercice : une panne peut en cacher une autre

Lundi matin, à Ancelin. Tapez ceci sans regarder l'écran :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike proposal 20
[R-ANCELIN-ike-proposal-20]authentication-algorithm sha2-512
[R-ANCELIN-ike-proposal-20]integrity-algorithm hmac-sha2-512
[R-ANCELIN-ike-proposal-20]quit
[R-ANCELIN]ike peer TREVAL
[R-ANCELIN-ike-peer-TREVAL]pre-shared-key cipher Epeautre-Gris-3351
[R-ANCELIN-ike-peer-TREVAL]quit
[R-ANCELIN]quit
<R-ANCELIN>reset ike sa
```

```fortios
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-ANCELIN
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

1. Quel temps, et quelle famille ? Trouvez la preuve à Tréval.
2. Réparez. Et si cela ne marche toujours pas, ne revenez surtout pas en arrière sans avoir relu le journal.
3. Combien de pannes y avait-il ? Aurait-on pu les voir toutes les deux du premier coup ?

#### Correction

**1.** Le journal de Tréval :

```fortios
FGT-TREVAL # execute log filter reset
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter field level error
FGT-TREVAL # execute log filter view-lines 100
FGT-TREVAL # execute log display
[... 36 lignes omises ...]
33: date=2026-12-28 time=15:55:44 eventtime=1798469744722015000 logid="0101037124" type="event" subtype="vpn" level="error" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec phase 1 error" msg="IPsec phase 1 error" action="negotiate" remip=203.0.113.14 locip=203.0.113.2 remport=500 locport=500 outintf="wan1" cookies="c865eab730d99f8e/35c19c2086028707" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-ANCELIN" status="negotiate_error" reason="peer SA proposal not match local policy"
```

Deuxième temps, donc les algorithmes. La recette d'Ancelin :

```vrp
<R-ANCELIN>display ike proposal number 20
Number of IKE Proposals: 1

-------------------------------------------
 IKE Proposal: 20
  Authentication method      : pre-shared
  Authentication algorithm   : SHA2-512
  Encryption algorithm       : AES-CBC-256
  DH group                   : ECP-256
  SA duration                : 86400
  PRF                        : PRF-HMAC-SHA2-512
-------------------------------------------
```

SHA2-512, alors que la feuille dit SHA-256. On corrige :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike proposal 20
[R-ANCELIN-ike-proposal-20]authentication-algorithm sha2-256
[R-ANCELIN-ike-proposal-20]integrity-algorithm hmac-sha2-256
[R-ANCELIN-ike-proposal-20]quit
[R-ANCELIN]quit
```

**2.** Et l'on réessaie :

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Toujours rien ! C'est le moment où l'on est tenté de remettre SHA2-512, « puisque ça n'a rien changé ». Relisons d'abord le journal :

```fortios
FGT-TREVAL # execute log filter reset
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter field level error
FGT-TREVAL # execute log filter view-lines 100
FGT-TREVAL # execute log display
[... 38 lignes omises ...]
35: date=2026-12-28 time=15:57:06 eventtime=1798469826222191600 logid="0101037124" type="event" subtype="vpn" level="error" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec phase 1 error" msg="IPsec phase 1 error" action="negotiate" remip=203.0.113.14 locip=203.0.113.2 remport=500 locport=500 outintf="wan1" cookies="a4c871e62cf10732/50f8dec4f752584a" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-ANCELIN" status="negotiate_error" reason="probable preshared key mismatch"
```

Si, cela a changé quelque chose : **l'erreur n'est plus la même**. Nous étions au deuxième temps, nous voilà au troisième. La première réparation était juste ; elle a simplement découvert une seconde panne, la clé.

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike peer TREVAL
[R-ANCELIN-ike-peer-TREVAL]pre-shared-key cipher Epeautre-Gris-3315
[R-ANCELIN-ike-peer-TREVAL]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.054 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.035/0.054/0.018 ms
```

```console
root@srv-erp:~# ping -c 2 10.30.0.10
PING 10.30.0.10 (10.30.0.10) 56(84) bytes of data.
64 bytes from 10.30.0.10: icmp_seq=1 ttl=62 time=0.017 ms
64 bytes from 10.30.0.10: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.30.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

**3.** Deux pannes. Et non, impossible de les voir ensemble : on ne se présente pas à quelqu'un avec qui l'on n'a pas réussi à parler. Chaque temps cache le suivant.

::: remember
Après une réparation, ne demandez pas seulement « est-ce que ça marche ? ». Demandez : « est-ce que l'on est allé **plus loin** ? » Un message d'erreur qui change est un progrès.
:::

::: summary
- Une phase 1 a **trois temps** : on s'appelle, on s'accorde, on se reconnaît. On cherche d'abord à quel temps on est tombé.
- **Question, réponse, même question** : la réponse est jetée au retour. Cherchez un filtre du côté de celui qui demande.
- **La question seule** : filtre, version d'IKE, mode agressif refusé, ou correspondant inconnu. Lisez `isakmp 1.0` ou `2.0` dans la capture.
- **Un refus immédiat** : les algorithmes. On compare les deux recettes à la **feuille**, pas l'une à l'autre.
- **Tout l'échange, et pas d'ESP** : la clé, l'identité, ou le certificat. Une clé ne se compare pas, elle se retape.
- Celui qui refuse sait pourquoi : `show logging`, `display ike error-info`, `execute log display`, `/var/log/syslog`.
- Une panne en cache une autre : si l'erreur **change**, vous avancez.
:::
