## La méthode du dépanneur

Jeudi, 10 h 20. « Ça ne marche pas. »

Nour est debout devant votre bureau. Vous sentez votre main glisser vers le clavier et taper la première commande qui vous vient. *Arrêtez cette main.*

Ce chapitre ne contient presque aucune commande nouvelle. Il contient quelque chose de plus utile : un **ordre**.

### Cinq questions avant de toucher

1. **Qu'est-ce qui ne marche pas, exactement ?** « La caisse ne s'ouvre pas » n'est pas « Internet est coupé ».
2. **Pour qui ?** Une personne, une pièce, tout le monde ?
3. **Depuis quand ?** Et qu'est-ce qui a changé à ce moment-là ?
4. **Qu'est-ce qui marche encore ?** C'est la question la plus rentable : elle innocente d'un coup la moitié du réseau.
5. **Peut-on le reproduire ?**

### Monter l'escalier

Ensuite, on suit le paquet, du câble vers l'application, et l'on s'arrête à la première marche qui cède :

<figure><img src="figures/escalier.svg" alt="Les étages du dépannage : câble, VLAN, adresse, passerelle, route, filtre, application"/><figcaption>On monte, et on s'arrête à la première marche cassée</figcaption></figure>

::: remember
**Une seule modification à la fois.** Si elle ne répare rien, on la **défait** avant d'essayer autre chose. Sinon, au bout d'une heure, on a la panne d'origine plus quatre pannes à soi.
:::

### Premier cas : la caisse de Nour

Pour jouer le jeu, collez cette ligne sans la lire :

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface FastEthernet0/1
SW-ACCUEIL(config-if)#switchport access vlan 40
SW-ACCUEIL(config-if)#end
```

```powershell
PS C:\Users\User> ping -n 2 10.1.50.20
Pinging 10.1.50.20 with 32 bytes of data:
Request timed out.
Request timed out.

Ping statistics for 10.1.50.20:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

*Pour qui ?* Nour seulement. *Qu'est-ce qui marche ?* Tout le reste du musée. Le problème est donc tout près d'elle. Première marche, la prise :

```ios
SW-ACCUEIL#show interfaces FastEthernet0/1 switchport
Name: Fa0/1
Switchport: Enabled
Administrative Mode: static access
Operational Mode: static access
Administrative Trunking Encapsulation: dot1q
Negotiation of Trunking: Off
Access Mode VLAN: 40 (VISITEURS)
Trunking Native Mode VLAN: 1 (default)
Protected: false
```

`Access Mode VLAN: 40 (VISITEURS)`. Trente secondes, deux marches, et c'est trouvé.

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface FastEthernet0/1
SW-ACCUEIL(config-if)#switchport access vlan 10
SW-ACCUEIL(config-if)#end
```

```powershell
PS C:\Users\User> ipconfig /release
[... 6 lignes omises ...]
Ethernet adapter Ethernet 0:

   Connection-specific DNS Suffix  . :
   Default Gateway . . . . . . . . . :
PS C:\Users\User> ipconfig /renew
[... 4 lignes omises ...]
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:74%2
   IPv4 Address. . . . . . . . . . . : 10.1.10.11
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 10.1.10.1
PS C:\Users\User> ping -n 2 10.1.50.20
[... 4 lignes omises ...]
Ping statistics for 10.1.50.20:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

### Deuxième cas : les Réserves ont disparu

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/2
R-ORVALLE(config-if)#ip ospf hello-interval 5
R-ORVALLE(config-if)#end
```

```console
root@pc-reseau:~# ping -c 2 10.2.0.10
PING 10.2.0.10 (10.2.0.10) 56(84) bytes of data.
From 203.0.113.1 icmp_seq=1 Destination Net Unreachable
From 203.0.113.1 icmp_seq=2 Destination Net Unreachable

--- 10.2.0.10 ping statistics ---
2 packets transmitted, 0 received, +2 errors, 100% packet loss, time 1000ms
root@pc-reseau:~# traceroute -n -m 4 10.2.0.10
traceroute to 10.2.0.10 (10.2.0.10), 4 hops max, 60 byte packets
 1  10.1.99.1  0.028 ms  0.028 ms  0.028 ms
 2  10.1.100.2  0.039 ms  0.039 ms  0.039 ms
 3  203.0.113.1  0.041 ms  0.041 ms  0.041 ms
 4  * * *
```

Le `traceroute` est très bavard, si on sait l'écouter. Étape 2, `R-ORVALLE` : normal. Étape 3 : `203.0.113.1`, **l'opérateur** ! Le trafic des Réserves devrait prendre la fibre, et il part sur Internet. C'est donc que `R-ORVALLE` **ne connaît plus** le chemin, et qu'il se rabat sur sa route par défaut.

La fibre est-elle coupée ?

```ios
R-ORVALLE#show ip interface brief
Interface                  IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0         203.0.113.2     YES manual up                    up
GigabitEthernet0/1         10.1.100.2      YES manual up                    up
GigabitEthernet0/2         10.0.0.1        YES manual up                    up
R-ORVALLE#ping 10.0.0.2
Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 10.0.0.2, timeout is 2 seconds:
.!!!!
Success rate is 80 percent (4/5), round-trip min/avg/max = 0/0/0 ms
```

Non : elle est `up/up`, et l'autre bout répond. Les marches du bas sont bonnes. On monte : le routage.

```ios
R-ORVALLE#show ip ospf neighbor
Neighbor ID     Pri   State           Dead Time   Address         Interface
2.2.2.2           1   FULL/DR         00:00:37    10.1.100.3      GigabitEthernet0/1
R-ORVALLE#show ip route ospf
Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP
       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area
[... 7 lignes omises ...]

Gateway of last resort is 203.0.113.1 to network 0.0.0.0
```

Il manque un voisin. `R-RESERVES` n'est plus là, alors que le câble fonctionne. Au chapitre 14, nous avions dressé la liste de ce qui doit être **identique** des deux côtés. Comparons :

```ios
R-ORVALLE#show ip ospf interface GigabitEthernet0/2 | include Timer
  Timer intervals configured, Hello 5, Dead 20, Wait 20, Retransmit 5
```

```ios
R-RESERVES>enable
R-RESERVES#show ip ospf interface GigabitEthernet0/2 | include Timer
  Timer intervals configured, Hello 10, Dead 40, Wait 40, Retransmit 5
```

`Hello 5` d'un côté, `Hello 10` de l'autre. Ils se disent bonjour à des rythmes différents, et OSPF refuse poliment de faire connaissance.

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/2
R-ORVALLE(config-if)#no ip ospf hello-interval
R-ORVALLE(config-if)#end
```

```console
root@pc-reseau:~# ping -c 2 10.2.0.10
PING 10.2.0.10 (10.2.0.10) 56(84) bytes of data.
64 bytes from 10.2.0.10: icmp_seq=1 ttl=61 time=0.077 ms
64 bytes from 10.2.0.10: icmp_seq=2 ttl=61 time=0.064 ms

--- 10.2.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.064/0.070/0.077/0.006 ms
```

::: question
Et comment savoir lequel des deux avait tort ?
:::

Le journal des commandes du chapitre 22, ou `show archive config differences` du chapitre 24. *Voilà* pourquoi nous les avons installés avant d'en avoir besoin.

### Troisième cas : « c'est le réseau »

Adèle ne parvient pas à ouvrir un nouveau logiciel. L'éditeur, au téléphone, est formel : « c'est votre réseau ». Rien dans vos commandes `show` ne l'indique. Il faut **voir** les paquets.

On ne peut pas lancer une capture sur le poste d'Adèle pendant qu'elle travaille. Mais on peut demander au commutateur de recopier sa prise vers la vôtre. C'est la **recopie de port**, ou SPAN :

```ios
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#monitor session 1 source interface FastEthernet0/1
SW-ATELIER(config)#monitor session 1 destination interface FastEthernet0/2
SW-ATELIER(config)#end
```

```ios
SW-ATELIER#show monitor session 1
Session 1
---------
Type                   : Local Session
Source Ports           :
    RX Only            : None
    TX Only            : None
    Both               : Fa0/1
Destination Ports      : Fa0/2
Ingress                : Disabled
```

```console
root@pc-reseau:~# tcpdump -i eth0 -w direction.pcap &
[1] 84
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> Test-NetConnection 10.1.50.21 -Port 80
WARNING: TCP connect to (10.1.50.21 : 80) failed
WARNING: Ping to 10.1.50.21 failed with status: TimedOut

ComputerName           : 10.1.50.21
RemoteAddress          : 10.1.50.21
RemotePort             : 80
InterfaceAlias         : Ethernet 0
SourceAddress          : 10.1.20.11
PingSucceeded          : False
PingReplyDetails (RTT) : 0 ms
TcpTestSucceeded       : False
```

```console
root@pc-reseau:~# kill %1; sleep 1
6 packets captured
6 packets received by filter
0 packets dropped by kernel
[1]+  Done                    tcpdump -i eth0 -w direction.pcap
root@pc-reseau:~# tcpdump -n -r direction.pcap host 10.1.50.21
reading from file direction.pcap, link-type EN10MB (Ethernet), snapshot length 262144
08:46:09.810714 IP 10.1.20.11 > 10.1.50.21: ICMP echo request, id 1, seq 1, length 64
08:46:09.810742 IP 10.1.20.11.49152 > 10.1.50.21.80: Flags [S], seq 3504634694, win 65535, options [mss 1460,sackOK,TS val 4557700 ecr 0,nop,wscale 7], length 0
```

Le poste d'Adèle appelle `10.1.50.21`, et personne ne répond : le serveur du musée est en **`.20`**. L'éditeur a mal rempli sa configuration. Vous lui envoyez la capture, sans commentaire. Il rappelle dans l'heure, moins formel.

```ios
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#no monitor session 1
SW-ATELIER(config)#end
```

::: warning
Cette recopie est un outil d'écoute. On ne s'en sert que pour dépanner, en prévenant la personne, le temps nécessaire, et **on l'arrête**. Une recopie de port oubliée fait partie des constats d'audit classiques.
:::

### Exercice

Collez cette panne, puis trouvez-la seul, marche par marche :

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#interface Port-channel1
SW-COEUR(config-if)#switchport trunk allowed vlan remove 10
SW-COEUR(config-if)#end
```

```powershell
PS C:\Users\User> ping -n 2 10.1.50.20
Pinging 10.1.50.20 with 32 bytes of data:
Request timed out.
Request timed out.

Ping statistics for 10.1.50.20:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

::: info
**Correction.** Seule la billetterie est touchée, la prise est dans le bon VLAN, le poste a son adresse. On monte d'une marche : son VLAN traverse-t-il jusqu'au carrefour ?

```ios
SW-COEUR#show interfaces trunk
Port        Mode             Encapsulation  Status        Native vlan
Po1         on               802.1q         trunking      999
Fa0/23      on               802.1q         trunking      999

Port        Vlans allowed on trunk
Po1         20,40,50,99
Fa0/23      10,20,40,50,99

Port        Vlans allowed and active in management domain
Po1         20,40,50,99
Fa0/23      10,20,40,50,99

Port        Vlans in spanning tree forwarding state and not pruned
Po1         20,40,50,99
Fa0/23      10,20,40,50,99
```

Le `10` manque sur `Po1`, et on s'arrête au deuxième tableau, celui de la liste autorisée.

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#interface Port-channel1
SW-COEUR(config-if)#switchport trunk allowed vlan add 10
SW-COEUR(config-if)#end
```

```powershell
PS C:\Users\User> ping -n 2 10.1.50.20
Pinging 10.1.50.20 with 32 bytes of data:
Reply from 10.1.50.20: bytes=32 time<1ms TTL=63
Reply from 10.1.50.20: bytes=32 time<1ms TTL=63

Ping statistics for 10.1.50.20:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```
:::

### En résumé

- Cinq questions avant de toucher au clavier, dont « qu'est-ce qui marche encore ? ».
- On monte du câble vers l'application, et on s'arrête à la première marche cassée.
- Une modification à la fois, défaite si elle ne sert à rien.
- Quand deux équipements refusent de se parler, on les **compare**.
- Quand on ne trouve pas, on regarde passer les paquets. Et on range l'outil après.
