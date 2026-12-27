## Le tunnel est monté, mais rien ne passe

C'est la phrase la plus frustrante du métier. Tous les voyants sont au vert. La phase 1 est debout, la phase 2 aussi, les clés sont neuves, la console affiche `UP-ACTIVE`. Et à l'autre bout du fil, quelqu'un répète, de moins en moins aimablement : « Ça ne marche toujours pas. »

Bonne nouvelle : la cryptographie est hors de cause. Tout ce que vous avez appris de compliqué fonctionne. La panne est dans ce que vous saviez déjà faire avant d'ouvrir ce livre : des routes, des filtres, des traductions d'adresses. Et vous avez un guide infaillible, la question 5 : **qui compte quoi, dans quel sens ?**

### Suivre le paquet, pas l'intuition

Un `ping` à travers un tunnel, c'est un aller **et** un retour, soit une dizaine d'endroits où il peut se perdre :

<figure><img src="figures/dix-etapes.svg" alt="L'aller et le retour d'un ping, et les compteurs qui les trahissent"/><figcaption>L'aller et le retour d'un ping, et les compteurs qui les trahissent</figcaption></figure>

Quatre compteurs, deux de chaque côté, découpent ce voyage en cinq tronçons. Reprenez le tableau du chapitre 22. Il suffit de lire les quatre chiffres pour savoir **quel tronçon** est coupé, avant même de réfléchir à la raison.

Huit pannes nous attendent. Pour chacune : ce que Gaspard a fait, ce que disent les compteurs, le coupable, et la réparation.

### Première panne : l'ESP jeté à la porte

Souvenez-vous du filtre de Kermaric, au chapitre précédent. Gaspard l'a « corrigé » : il a compris qu'il fallait laisser passer IKE.

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended FILTRE-INTERNET
R-KERMARIC(config-ext-nacl)#no deny ip any any
R-KERMARIC(config-ext-nacl)#permit udp any any eq isakmp
R-KERMARIC(config-ext-nacl)#permit udp any any eq non500-isakmp
R-KERMARIC(config-ext-nacl)#deny ip any any
R-KERMARIC(config-ext-nacl)#exit
R-KERMARIC(config)#interface GigabitEthernet0/0
R-KERMARIC(config-if)#ip access-group FILTRE-INTERNET in
R-KERMARIC(config-if)#end
*Dec 28 14:58:43.664: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w muet.pcap "host 203.0.113.14 and host 203.0.113.10" &
[1] 77
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> ping -n 3 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Request timed out.
Request timed out.
Request timed out.

Ping statistics for 10.30.0.10:
    Packets: Sent = 3, Received = 0, Lost = 3 (100% loss),
```

Et cette fois, la phase 1 monte :

```ios
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status
203.0.113.14    203.0.113.10    QM_IDLE        1003    ACTIVE

IPv6 Crypto ISAKMP SA
R-KERMARIC#show crypto ipsec sa peer 203.0.113.14 | include caps
    #pkts encaps: 3, #pkts encrypt: 3, #pkts digest: 3
    #pkts decaps: 0, #pkts decrypt: 0, #pkts verify: 0
```

`encaps: 3`, `decaps: 0`. Kermaric parle, personne ne lui répond. Du moins le croit-il. Téléphonons à Ancelin :

```vrp
<R-ANCELIN>display ipsec sa remote 203.0.113.10 | include packet
      Outpacket count       : 3
      Outpacket encap count : 3
      Outpacket drop count  : 0
      Inpacket count        : 3
      Inpacket decap count  : 3
      Inpacket drop count   : 0
```

Trois reçus, trois renvoyés. Ancelin a fait son travail. Ligne quatre du tableau : **entre nous, au retour**. Et la capture confirme que les réponses ont bien traversé Internet :

```console
root@ecoute:~# kill %1
root@ecoute:~# 32 packets captured
32 packets received by filter
0 packets dropped by kernel
tcpdump -n -r muet.pcap esp | head -n 4
reading from file muet.pcap, link-type EN10MB (Ethernet), snapshot length 262144
14:59:23.664194 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0xb32a0f14,seq=0x1), length 104
14:59:23.664200 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0x45520ce3,seq=0x1), length 104
14:59:27.664217 IP 203.0.113.10 > 203.0.113.14: ESP(spi=0xb32a0f14,seq=0x2), length 104
14:59:27.664223 IP 203.0.113.14 > 203.0.113.10: ESP(spi=0x45520ce3,seq=0x2), length 104
[1]+  Done                    tcpdump -i eth0 -n -w muet.pcap "host 203.0.113.14 and host 203.0.113.10"
```

```ios
R-KERMARIC#show ip access-lists FILTRE-INTERNET
Extended IP access list FILTRE-INTERNET
    10 permit icmp any any (5 matches)
    20 permit tcp any any established
    30 permit udp any any eq isakmp (13 matches)
    40 permit udp any any eq non500-isakmp
    50 deny ip any any (3 matches)
```

`permit udp … eq isakmp`, avec des paquets au compteur. Le routeur a remplacé les numéros par leurs noms : `isakmp`, c'est le port 500, et `non500-isakmp` le port 4500. `deny ip any any`, trois paquets : nos trois réponses. IKE passe, ESP non.

::: remember
ESP n'est ni de l'UDP, ni du TCP. C'est le **protocole 50**, et il lui faut sa propre autorisation. Ouvrir « les ports du VPN » donne exactement ceci : un tunnel superbe, dans lequel rien ne circule.
:::

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended FILTRE-INTERNET
R-KERMARIC(config-ext-nacl)#25 permit esp any any
R-KERMARIC(config-ext-nacl)#end
*Dec 28 15:01:15.664: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#clear crypto session
*Dec 28 15:01:15.664: %CRYPTO-5-SESSION_STATUS: Crypto tunnel is DOWN.  Peer 203.0.113.14:500       Id: 203.0.113.14
```

Le numéro 25 glisse la ligne au-dessus du `deny`, vous connaissez la chanson. On vérifie :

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

```ios
R-KERMARIC#show ip access-lists FILTRE-INTERNET
Extended IP access list FILTRE-INTERNET
    10 permit icmp any any (5 matches)
    20 permit tcp any any established
    25 permit esp any any (2 matches)
    30 permit udp any any eq isakmp (20 matches)
    40 permit udp any any eq non500-isakmp
    50 deny ip any any (3 matches)
R-KERMARIC#show crypto ipsec sa peer 203.0.113.14 | include caps
    #pkts encaps: 2, #pkts encrypt: 2, #pkts digest: 2
    #pkts decaps: 2, #pkts decrypt: 2, #pkts verify: 2
```

::: info
Il existe une version plus vicieuse : c'est l'**opérateur** qui jette le protocole 50. Cela arrive sur certains accès mobiles ou d'hôtel. Vous n'avez pas la main sur son filtre, mais vous avez un détour : forcer l'emballage dans UDP 4500, comme s'il y avait un NAT. Chez FortiGate, c'est `set nattraversal forced` ; chez strongSwan, `forceencaps=yes`.
:::

### Deuxième panne : le serveur qui répond ailleurs

```console
root@srv-erp:~# ip route add 10.30.0.0/24 via 10.10.0.254
```

Ancelin ne joint plus le serveur de commandes. Mais regardez bien :

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
root@pc-ancelin:~# ping -c 2 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.
64 bytes from 10.10.0.10: icmp_seq=1 ttl=126 time=0.017 ms
64 bytes from 10.10.0.10: icmp_seq=2 ttl=126 time=0.017 ms

--- 10.10.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

`10.10.0.20` se tait, `10.10.0.10` répond. Le **même** tunnel, le même réseau, et deux machines qui ne sont pas d'accord. Le tunnel ne fait pas de différence entre elles : il est donc innocent. Insistons un peu sur le serveur, et comptons :

```console
root@pc-ancelin:~# ping -c 4 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
4 packets transmitted, 0 received, 100% packet loss, time 3000ms
```

```vrp
<R-ANCELIN>display ipsec sa remote 203.0.113.2 | include packet
      Outpacket count       : 8
      Outpacket encap count : 8
      Outpacket drop count  : 0
      Inpacket count        : 2
      Inpacket decap count  : 2
      Inpacket drop count   : 0
```

Huit paquets sortis, deux revenus : ceux du poste de la direction. Les six autres ont bien quitté Ancelin. Sont-ils arrivés jusqu'au serveur ? Écoutons la patte **intérieure** du FortiGate. Le `4` demande le nom de l'interface, le `0` « sans limite », et le `l` l'heure exacte de chaque paquet :

```fortios
FGT-TREVAL # diagnose sniffer packet port1 "host 10.30.0.10 and host 10.10.0.20" 4 0 l
[... 20 lignes omises ...]
2026-12-28 15:02:58.214938 port1 -- 10.30.0.10 -> 10.10.0.20: icmp: echo request
2026-12-28 15:02:59.214948 port1 -- 10.30.0.10 -> 10.10.0.20: icmp: echo request
2026-12-28 15:03:00.214958 port1 -- 10.30.0.10 -> 10.10.0.20: icmp: echo request
2026-12-28 15:03:01.214968 port1 -- 10.30.0.10 -> 10.10.0.20: icmp: echo request

22 packets received by filter
0 packets dropped by kernel
```

Regardez les quatre dernières lignes : des questions, `echo request`, et aucune réponse. Le pare-feu les a livrées au serveur. La réponse n'est jamais repassée par lui. Il ne reste qu'à demander au serveur ce qu'il en a fait :

```console
root@srv-erp:~# ip route
default via 10.10.0.1 dev eth0 proto static
10.10.0.0/24 dev eth0 proto kernel scope link src 10.10.0.20
10.30.0.0/24 via 10.10.0.254 dev eth0
root@srv-erp:~# ip route get 10.30.0.10
10.30.0.10 via 10.10.0.254 dev eth0 src 10.10.0.20 uid 0
    cache
```

`10.30.0.0/24 via 10.10.0.254`. Une route plus précise que la route par défaut, vers une passerelle qui n'existe pas. Le serveur répond bien, poliment, à un fantôme.

```console
root@srv-erp:~# ip route del 10.30.0.0/24 via 10.10.0.254
root@srv-erp:~# ip route get 10.30.0.10
10.30.0.10 via 10.10.0.1 dev eth0 src 10.10.0.20 uid 0
    cache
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
La **route de retour** est la panne préférée des réseaux qui ont une histoire. Un ancien routeur, une deuxième carte réseau, une passerelle par défaut oubliée sur une imprimante. Quand *certaines* machines répondent à travers le tunnel et pas d'autres, ne regardez pas le tunnel, regardez la table de routage de celles qui se taisent.
:::

### Troisième panne : la politique éteinte

```fortios
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 41
FGT-TREVAL (41) # set status disable
FGT-TREVAL (41) # next
FGT-TREVAL (policy) # end
FGT-TREVAL # diagnose debug reset
```

(`diagnose debug reset` vide l'ardoise du pare-feu : nous allons bientôt lui demander de raconter un paquet, autant qu'il ne nous raconte pas ceux d'hier.)

```console
root@srv-labo:~# ping -c 3 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
3 packets transmitted, 0 received, 100% packet loss, time 2000ms
```

Brézac ne joint plus Tréval. Et dans l'autre sens ?

```console
root@srv-erp:~# ping -c 2 10.40.0.10
PING 10.40.0.10 (10.40.0.10) 56(84) bytes of data.
64 bytes from 10.40.0.10: icmp_seq=1 ttl=62 time=0.017 ms
64 bytes from 10.40.0.10: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.40.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

Tout va bien. Un sens marche, l'autre non.

::: question
Mais un `ping`, c'est un aller et un retour ! Si le retour marche, comment l'aller peut-il échouer ?
:::

Parce qu'un pare-feu ne juge pas des paquets, il juge des **conversations**, et il retient **qui a parlé le premier**. Quand Tréval appelle, la politique 40 l'autorise, et les réponses de Brézac passent avec elle. Quand c'est Brézac qui appelle, c'est une autre conversation, et il lui faut sa propre politique : la 41.

Un FortiGate sait vous montrer le raisonnement qu'il tient sur un paquet. Provoquons-en un, puis demandons-lui son avis :

```console
root@srv-labo:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

```fortios
FGT-TREVAL # diagnose debug flow filter addr 10.40.0.10
FGT-TREVAL # diagnose debug flow trace start 1
FGT-TREVAL # diagnose debug enable
id=20085 trace_id=1 func=print_pkt_detail line=5590 msg="vd-root:0 received a packet(proto=1, 10.40.0.10->10.10.0.20) tun_id=0.0.0.0 from VPN-BREZAC."
id=20085 trace_id=1 func=vf_ip_route_input_common line=2611 msg="find a route: flag=04000000 gw-10.10.0.20 via port1"
id=20085 trace_id=1 func=fw_forward_handler line=749 msg="Denied by forward policy check (policy 0)"
FGT-TREVAL # diagnose debug disable
FGT-TREVAL # diagnose debug reset
```

`diagnose debug flow` déroule le film. Un paquet `received … from VPN-BREZAC`, donc sorti du tunnel sans encombre. `find a route` : je sais où le livrer. Et `Denied by forward policy check (policy 0)`. La politique 0, c'est la dernière de la liste, celle que personne n'a écrite et qui dit « tout le reste, non ». Autrement dit : **aucune** politique n'a voulu de ce paquet.

```fortios
FGT-TREVAL # show firewall policy 41
config firewall policy
    edit 41
        set status disable
        set name "Brezac-vers-Treval"
        set uuid d7a7edf2-e30e-9b21-1491-516de32a9576
        set srcintf "VPN-BREZAC"
        set dstintf "port1"
        set action accept
        set srcaddr "NET-BREZAC"
        set dstaddr "NET-TREVAL"
        set schedule "always"
        set service "ALL"
    next
end
```

`set status disable`. La politique existe, elle est relue, elle est belle, elle est éteinte.

```fortios
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 41
FGT-TREVAL (41) # set status enable
FGT-TREVAL (41) # next
FGT-TREVAL (policy) # end
```

```console
root@srv-labo:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.017 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

::: info
Pensez à `diagnose debug disable` et `diagnose debug reset` en sortant. Un débogage oublié est comme une lumière laissée allumée dans la cave : cela ne se voit pas, et cela coûte.
:::

### Quatrième panne : le facteur démissionne

Au chapitre 2, je vous avais conseillé de coller un mot sur votre écran. Le voici.

```console
root@gw-brezac:~# sysctl -w net.ipv4.ip_forward=0
net.ipv4.ip_forward = 0
```

```console
root@srv-labo:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Le laboratoire est muet. Et la passerelle, elle ?

```console
root@gw-brezac:~# ping -c 2 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.
64 bytes from 10.10.0.10: icmp_seq=1 ttl=127 time=0.015 ms
64 bytes from 10.10.0.10: icmp_seq=2 ttl=127 time=0.015 ms

--- 10.10.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.015/0.015/0.015/0.000 ms
root@gw-brezac:~# ipsec status | tail -n 3
   treval[2]: ESTABLISHED 13 minutes ago, 203.0.113.18[C=FR, O=Les Moulins de Treval, CN=203.0.113.18]...203.0.113.2[C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2]
   treval{2}:  INSTALLED, TUNNEL, reqid 1, ESP SPIs: 54bdaed7_i 7bb2313b_o
   treval{2}:   10.40.0.0/24 === 10.10.0.0/24
```

La passerelle joint Tréval sans difficulté, à travers le tunnel, qui est `INSTALLED`. Le laboratoire, juste derrière elle, n'y arrive pas. C'est la signature d'une machine qui parle pour elle-même, mais ne **relaie** plus pour les autres :

```console
root@gw-brezac:~# sysctl net.ipv4.ip_forward
net.ipv4.ip_forward = 0
root@gw-brezac:~# cat /etc/sysctl.d/90-passerelle.conf
net.ipv4.ip_forward = 1
root@gw-brezac:~# sysctl -p /etc/sysctl.d/90-passerelle.conf
net.ipv4.ip_forward = 1
```

`ip_forward = 0`. Le fichier de configuration disait pourtant `1` : quelqu'un a changé la valeur **en mémoire**, sans toucher au fichier. Au prochain redémarrage, la panne aurait disparu toute seule, emportant l'explication avec elle.

```console
root@srv-labo:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.017 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

::: remember
Ne testez jamais un tunnel seulement depuis la passerelle. Ce qu'elle réussit pour elle-même ne prouve rien pour ceux qu'elle sert.
:::

### Cinquième panne : le NAT, avec l'accent

Ancelin veut naviguer sur le Web. Quoi de plus légitime ? Gaspard s'en charge :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]acl number 2000
[R-ANCELIN-acl-basic-2000]rule 5 permit source 10.30.0.0 0.0.0.255
[R-ANCELIN-acl-basic-2000]quit
[R-ANCELIN]interface GigabitEthernet0/0/0
[R-ANCELIN-GigabitEthernet0/0/0]nat outbound 2000
[R-ANCELIN-GigabitEthernet0/0/0]quit
[R-ANCELIN]quit
```

```console
root@pc-ancelin:~# ping -c 2 203.0.113.22
PING 203.0.113.22 (203.0.113.22) 56(84) bytes of data.
64 bytes from 203.0.113.22: icmp_seq=1 ttl=61 time=0.010 ms
64 bytes from 203.0.113.22: icmp_seq=2 ttl=61 time=0.009 ms

--- 203.0.113.22 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.009/0.009/0.010/0.000 ms
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
From 203.0.113.13 icmp_seq=1 Destination Net Unreachable
From 203.0.113.13 icmp_seq=2 Destination Net Unreachable

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, +2 errors, 100% packet loss, time 1000ms
```

Internet marche, Tréval ne marche plus, et c'est l'opérateur (`203.0.113.13`) qui répond *unreachable*. Vous l'avez reconnu avant même la fin de la phrase : c'est la panne du chapitre 13, traduite en huawei.

```vrp
<R-ANCELIN>display nat session all
NAT Session Table Information:
 Total sessions: 2

 Proto  Inside Local           Inside Global          Outside Global
 ---------------------------------------------------------------------------
 icmp   10.30.0.10:17          203.0.113.14:17        203.0.113.22:17
 icmp   10.30.0.10:18          203.0.113.14:18        10.10.0.20:18
<R-ANCELIN>display ipsec sa remote 203.0.113.2 | include packet
      Outpacket count       : 10
      Outpacket encap count : 10
      Outpacket drop count  : 0
      Inpacket count        : 4
      Inpacket decap count  : 4
      Inpacket drop count   : 0
```

La seconde ligne montre un paquet pour `10.10.0.20` déguisé en `203.0.113.14`. Et les compteurs du tunnel ne bougent pas : ligne un du tableau, **chez moi, avant le tunnel**. Le remède porte un autre nom, mais c'est le même : une liste qui commence par une exemption.

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]acl number 3999
[R-ANCELIN-acl-adv-3999]rule 5 deny ip source 10.30.0.0 0.0.0.255 destination 10.0.0.0 0.255.255.255
[R-ANCELIN-acl-adv-3999]rule 10 permit ip source 10.30.0.0 0.0.0.255
[R-ANCELIN-acl-adv-3999]quit
[R-ANCELIN]interface GigabitEthernet0/0/0
[R-ANCELIN-GigabitEthernet0/0/0]undo nat outbound 2000
[R-ANCELIN-GigabitEthernet0/0/0]nat outbound 3999
[R-ANCELIN-GigabitEthernet0/0/0]quit
[R-ANCELIN]undo acl number 2000
[R-ANCELIN]quit
<R-ANCELIN>reset nat session all
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

`rule 5 deny … destination 10.0.0.0 0.255.255.255` : ne traduis rien de ce qui va vers un `10.`, quel que soit le moulin. Une seule ligne pour tous les tunnels présents et à venir. Voilà ce que l'on gagne à avoir un plan d'adressage bien rangé.

```console
root@pc-ancelin:~# ping -c 2 203.0.113.22
PING 203.0.113.22 (203.0.113.22) 56(84) bytes of data.
64 bytes from 203.0.113.22: icmp_seq=1 ttl=61 time=0.009 ms
64 bytes from 203.0.113.22: icmp_seq=2 ttl=61 time=0.009 ms

--- 203.0.113.22 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.009/0.009/0.009/0.000 ms
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.017 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
root@pc-ancelin:~# ping -c 2 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.015 ms
64 bytes from 10.20.0.10: icmp_seq=2 ttl=126 time=0.015 ms

--- 10.20.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.015/0.015/0.015/0.000 ms
```

Internet, Tréval, Kermaric. Les trois.

### Sixième panne : le miroir ébréché

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]acl number 3001
[R-ANCELIN-acl-adv-3001]undo rule 5
[R-ANCELIN-acl-adv-3001]rule 5 permit ip source 10.30.0.0 0.0.0.255 destination 10.10.0.0 0.0.0.15
[R-ANCELIN-acl-adv-3001]quit
[R-ANCELIN]quit
<R-ANCELIN>reset ike sa
```

```fortios
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-ANCELIN
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.
64 bytes from 10.10.0.10: icmp_seq=1 ttl=126 time=0.017 ms
64 bytes from 10.10.0.10: icmp_seq=2 ttl=126 time=0.017 ms

--- 10.10.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Le poste de la direction répond, le serveur non. Cela ressemble à la deuxième panne, à s'y méprendre. Faut-il aller voir les routes du serveur ? Avant de changer de site, posons la question 4 jusqu'au bout : phase 2 debout, **pour quel réseau** ?

```vrp
<R-ANCELIN>display ipsec sa remote 203.0.113.2 | include Flow
    Flow source       : 10.30.0.0/255.255.255.0 0/0
    Flow destination  : 10.10.0.0/255.255.255.240 0/0
```

`255.255.255.240`. Le tunnel ne couvre que seize adresses, de `10.10.0.0` à `10.10.0.15`. Le poste (`.10`) est dedans, le serveur (`.20`) est dehors. En IKEv2, deux listes différentes ne donnent pas un refus : elles donnent la partie **commune**, le rétrécissement du chapitre 8. Personne ne s'est plaint, et tout a l'air de marcher.

::: warning
« Ça marche pour certains » a donc deux grandes causes : la route de retour de ceux qui se taisent, ou un sélecteur trop étroit. Pour les départager, regardez les compteurs. Si les paquets **entrent** dans le tunnel, c'est une route. S'ils n'y entrent pas, c'est le sélecteur.
:::

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]acl number 3001
[R-ANCELIN-acl-adv-3001]undo rule 5
[R-ANCELIN-acl-adv-3001]rule 5 permit ip source 10.30.0.0 0.0.0.255 destination 10.10.0.0 0.0.0.255
[R-ANCELIN-acl-adv-3001]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
<R-ANCELIN>reset ike sa
```

```fortios
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-ANCELIN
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

### Septième panne : trop gros

Celle-ci, vous la connaissez par cœur, alors allons vite. Gaspard a de nouveau « protégé » le serveur contre l'ICMP :

```console
root@srv-erp:~# iptables -A INPUT -p icmp --icmp-type fragmentation-needed -j DROP
root@srv-erp:~# ip route flush cache
```

```console
root@srv-labo:~# curl -s -m 5 http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
root@srv-labo:~# curl -s -m 5 -o /dev/null -w "%{http_code} %{size_download} octets\n" http://10.10.0.20/catalogue.txt
000 0 octets
```

La petite page oui, le gros catalogue non. Deux `ping` suffisent pour confirmer :

```console
root@srv-labo:~# ping -c 1 -M do -s 1000 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 1000(1028) bytes of data.
1008 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.123 ms

--- 10.10.0.20 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.123/0.123/0.123/0.000 ms
root@srv-labo:~# ping -c 1 -M do -s 1420 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 1420(1448) bytes of data.
From 10.40.0.1 icmp_seq=1 Frag needed and DF set (mtu = 1438)

--- 10.10.0.20 ping statistics ---
1 packets transmitted, 0 received, +1 errors, 100% packet loss, time 0ms
```

Mille octets passent, 1 420 non. À Kermaric et à Ancelin, nous avions posé la parade du MSS. À Brézac, personne n'y avait pensé. Je vous avais promis la version FortiGate, qui se règle **politique par politique** :

```fortios
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 40
FGT-TREVAL (40) # set tcp-mss-sender 1360
FGT-TREVAL (40) # set tcp-mss-receiver 1360
FGT-TREVAL (40) # next
FGT-TREVAL (policy) # edit 41
FGT-TREVAL (41) # set tcp-mss-sender 1360
FGT-TREVAL (41) # set tcp-mss-receiver 1360
FGT-TREVAL (41) # next
FGT-TREVAL (policy) # end
```

`tcp-mss-sender` corrige ce qu'annonce celui qui appelle, `tcp-mss-receiver` ce qu'annonce celui qui répond. Toujours 1 360, toujours pour les mêmes raisons.

```console
root@srv-labo:~# curl -s -m 5 -o /dev/null -w "%{http_code} %{size_download} octets\n" http://10.10.0.20/catalogue.txt
200 20000 octets
```

Vingt mille octets. Et l'on retire tout de même le filtre de Gaspard, parce qu'une parade n'excuse pas une bêtise :

```console
root@srv-erp:~# iptables -D INPUT -p icmp --icmp-type fragmentation-needed -j DROP
```

### Huitième panne, qui n'en est pas une : le rejeu

Un compteur vous fera peut-être peur un jour. Faisons-le monter exprès, en jouant les espions. `ECOUTE` enregistre trois enveloppes, puis les remet sur le fil :

```console
root@ecoute:~# apt install -y tcpreplay | tail -n 1
Setting up tcpreplay (4.4.4-1) ...
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w camion.pcap "esp and dst host 203.0.113.14" &
[1] 79
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> ping -n 3 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62

Ping statistics for 10.30.0.10:
    Packets: Sent = 3, Received = 3, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 3 packets captured
3 packets received by filter
0 packets dropped by kernel
tcpreplay -i eth0 camion.pcap | head -n 1
Actual: 3 packets (414 bytes) sent in 0.000032 seconds
[1]+  Done                    tcpdump -i eth0 -n -w camion.pcap "esp and dst host 203.0.113.14"
```

`tcpreplay` renvoie à l'identique ce que `tcpdump` a capturé. Trois enveloppes parfaitement authentiques, scellées par Kermaric en personne. Et Ancelin ?

```vrp
<R-ANCELIN>display ipsec sa remote 203.0.113.10 | include Inpacket|Failure:
      Slice Failure: 0
      Inpacket count        : 6
      Inpacket decap count  : 3
      Inpacket drop count   : 3
      Authentication Failure: 0
      Replay Failure: 3
      Decrypt Check Failure: 0
```

`Replay Failure: 3`. Trois jetées, sans être ouvertes : la fenêtre anti-rejeu du chapitre 10 a fait son travail. Le tunnel, lui, n'a rien senti :

```console
root@pc-ancelin:~# ping -c 2 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.015 ms
64 bytes from 10.20.0.10: icmp_seq=2 ttl=126 time=0.015 ms

--- 10.20.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.015/0.015/0.015/0.000 ms
```

::: question
Alors, si ce compteur monte en production, je suis attaqué ?
:::

Presque jamais. La cause habituelle est bien plus banale : un équipement en chemin **réordonne** les paquets, en faisant passer la voix avant les fichiers par exemple. Un paquet retardé arrive derrière la fenêtre, et on le prend pour un vieux. Voici comment trancher :

| Ce que vous voyez | Ce que c'est |
|---|---|
| quelques rejets par heure, proportionnels au trafic | du désordre. Élargissez la fenêtre, s'il gêne |
| des rejets seulement aux heures de pointe | la qualité de service qui réordonne |
| des rejets **sans** trafic correspondant | là, oui, posez-vous des questions |

Sur un Cisco, la fenêtre s'élargit avec `crypto ipsec security-association replay window-size 1024`. On l'élargit. On ne la supprime pas.

### Le tableau des coupables

| Compteurs, vus de chez moi | Où | Coupables fréquents |
|---|---|---|
| sortie = 0 | avant mon tunnel | exemption de NAT, liste ou sélecteur, route, relais IP éteint |
| sortie monte, rien n'arrive en face | sur le trajet aller | protocole 50 filtré |
| tout arrive en face, rien ne repart | derrière l'autre passerelle | route de retour, politique, pare-feu du poste |
| tout repart, rien ne me revient | sur le trajet retour | protocole 50 filtré chez moi |
| tout monte, et pourtant… | pas dans le tunnel | taille des paquets, serveur, nom de domaine |

### Exercice : le tunnel accusé à tort

À Kermaric, on a « renforcé » le poste Windows. En PowerShell, ouvert en administrateur :

```powershell
PS C:\Users\Administrator> Set-NetFirewallProfile -Profile Public,Private,Domain -DefaultInboundAction Block
```

Le téléphone sonne à Tréval. Le serveur, qui surveille le poste de Kermaric par un `ping`, a déclenché une alerte :

```console
root@srv-erp:~# ping -c 4 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.

--- 10.20.0.10 ping statistics ---
4 packets transmitted, 0 received, 100% packet loss, time 3000ms
```

Pourtant, à Kermaric, personne ne se plaint :

```powershell
PS C:\Users\Administrator> ping -n 2 10.10.0.20
Pinging 10.10.0.20 with 32 bytes of data:
Reply from 10.10.0.20: bytes=32 time<1ms TTL=62
Reply from 10.10.0.20: bytes=32 time<1ms TTL=62

Ping statistics for 10.10.0.20:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Voici deux lectures des compteurs du routeur de Kermaric, séparées par quatre `ping` de Tréval :

```ios
R-KERMARIC#show crypto ipsec sa peer 203.0.113.2 | include ident|caps
   local  ident (addr/mask/prot/port): (10.20.0.0/255.255.255.0/0/0)
   remote ident (addr/mask/prot/port): (10.10.0.0/255.255.255.0/0/0)
    #pkts encaps: 2, #pkts encrypt: 2, #pkts digest: 2
    #pkts decaps: 6, #pkts decrypt: 6, #pkts verify: 6
```

```console
root@srv-erp:~# ping -c 4 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.

--- 10.20.0.10 ping statistics ---
4 packets transmitted, 0 received, 100% packet loss, time 3000ms
```

```ios
R-KERMARIC#show crypto ipsec sa peer 203.0.113.2 | include caps
    #pkts encaps: 2, #pkts encrypt: 2, #pkts digest: 2
    #pkts decaps: 10, #pkts decrypt: 10, #pkts verify: 10
```

1. Dans quel tronçon les paquets se perdent-ils ? Quelle ligne du tableau est-ce ?
2. Proposez **un** test, depuis Tréval, qui innocente définitivement le tunnel.
3. Trouvez le coupable, et réparez sans annuler le renforcement.

#### Correction

**1.** `decaps` passe de 6 à 10 : les quatre `ping` sont arrivés, ont été déchiffrés, et sont entrés dans le moulin. `encaps` reste à 2 : aucune réponse n'est repartie. Troisième ligne : **derrière la passerelle**. Le tunnel a livré, c'est le destinataire qui se tait.

**2.** Interroger une autre machine du même réseau, à travers le même tunnel. La plus proche est le routeur lui-même, par sa patte intérieure :

```console
root@srv-erp:~# ping -c 2 10.20.0.1
PING 10.20.0.1 (10.20.0.1) 56(84) bytes of data.
64 bytes from 10.20.0.1: icmp_seq=1 ttl=254 time=0.014 ms
64 bytes from 10.20.0.1: icmp_seq=2 ttl=254 time=0.014 ms

--- 10.20.0.1 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.014/0.014/0.014/0.000 ms
```

Même tunnel, même sélecteur, et une réponse. L'affaire est entendue : c'est le poste.

**3.** Le poste a un pare-feu :

```powershell
PS C:\Users\Administrator> Get-NetFirewallProfile | Format-Table Name, Enabled, DefaultInboundAction
Name    Enabled DefaultInboundAction
----    ------- --------------------
Domain  True    Block
Private True    Block
Public  True    Block
```

`DefaultInboundAction : Block`. Il refuse toute conversation qu'il n'a pas commencée. Voilà pourquoi *ses* appels à lui aboutissent : c'est la même histoire que la politique 40 et la politique 41. Fallait-il bloquer ? Oui, c'est même un excellent réglage pour un poste. Il manquait seulement une exception :

```powershell
PS C:\Users\Administrator> New-NetFirewallRule -DisplayName "Ping depuis les moulins" -Direction Inbound -Protocol ICMPv4 -IcmpType 8 -RemoteAddress 10.0.0.0/8 -Action Allow | Format-Table DisplayName, Enabled, Action
DisplayName             Enabled Action
-----------             ------- ------
Ping depuis les moulins    True Allow
```

```console
root@srv-erp:~# ping -c 2 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.016 ms
64 bytes from 10.20.0.10: icmp_seq=2 ttl=126 time=0.016 ms

--- 10.20.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.016/0.016/0.016/0.000 ms
```

Un seul protocole, un seul type de message, et seulement depuis les réseaux des moulins. Le renforcement reste, l'alerte s'éteint, et le tunnel est réhabilité.

::: summary
- Tunnel monté : la cryptographie est **innocente**. Cherchez une route, un filtre, un NAT.
- Quatre compteurs désignent le **tronçon** coupé. On les lit avant de réfléchir.
- **ESP est le protocole 50**, pas un port : il lui faut sa propre autorisation.
- « Ça marche pour certains » : route de **retour** de la machine muette (les paquets sortent), ou sélecteur trop **étroit** (ils ne sortent pas).
- « Ça marche dans un sens » : une **politique** manque ou dort. `diagnose debug flow` la dénonce.
- La passerelle Linux passe, pas ceux qui sont derrière : `ip_forward`.
- L'opérateur répond *unreachable* : le paquet est parti en clair. Exemption de NAT.
- Petit oui, gros non : la taille. `Replay Failure` : presque toujours du désordre, presque jamais un espion.
- Avant d'accuser le tunnel, interrogez une **autre machine** derrière la même passerelle.
:::
