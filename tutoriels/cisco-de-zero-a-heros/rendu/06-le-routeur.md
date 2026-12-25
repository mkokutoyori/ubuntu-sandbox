## Le routeur, ce passeur

« Et Internet, c'est pour quand ? » demande Nour. Les réservations en ligne arrivent par courriel, elle les relève sur son téléphone depuis deux semaines, et elle les recopie à la main.

C'est pour maintenant. Enfin, presque.

### Une patte dans chaque monde

Un commutateur relie les habitants d'une même rue. Pour passer d'une rue à une autre, il faut un **routeur** : une machine qui a une interface dans chaque réseau, et qui fait passer les paquets de l'une à l'autre.

`R-ORVALLE` aura donc deux pattes. La première dans le musée. Et quelle adresse lui donner ? Celle que tous les postes attendent depuis le premier jour, `192.168.1.1` :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/1
R-ORVALLE(config-if)#description Reseau du musee
R-ORVALLE(config-if)#ip address 192.168.1.1 255.255.255.0
R-ORVALLE(config-if)#no shutdown
*Jan  4 07:30:06.316: %LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to up
*Jan  4 07:30:06.316: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to up
R-ORVALLE(config-if)#end
*Jan  4 07:30:06.316: %SYS-5-CONFIG_I: Configured from console by console
```

Quatre lignes que vous retaperez toute votre vie :

- `interface GigabitEthernet0/1` : on ouvre le tiroir de la prise ;
- `description` : on colle l'étiquette ;
- `ip address 192.168.1.1 255.255.255.0` : l'adresse, et le masque écrit en toutes lettres ;
- `no shutdown` : on ouvre le volet.

Le journal confirme en deux temps. `%LINK-3-UPDOWN` : le courant passe, le câble est là. `%LINEPROTO-5-UPDOWN` : et on parle la même langue au bout. Ces deux étages reviennent partout, retenez-les.

La seconde patte va chez l'opérateur, qui nous a attribué l'adresse `203.0.113.2` :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/0
R-ORVALLE(config-if)#description Operateur
R-ORVALLE(config-if)#ip address 203.0.113.2 255.255.255.248
R-ORVALLE(config-if)#no shutdown
*Jan  4 07:30:06.316: %LINK-3-UPDOWN: Interface GigabitEthernet0/0, changed state to up
*Jan  4 07:30:06.316: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/0, changed state to up
R-ORVALLE(config-if)#end
*Jan  4 07:30:06.316: %SYS-5-CONFIG_I: Configured from console by console
```

::: question
`255.255.255.248` ? C'est quoi, ce masque ?
:::

Un `/29`. Il coupe l'adresse beaucoup plus loin que `/24` : il ne reste que huit numéros dans la rue, dont six utilisables, de `203.0.113.1` à `203.0.113.6`. Les adresses publiques sont rares et chères ; l'opérateur n'en donne pas plus qu'il ne faut. La `.1` est à lui, la `.2` à nous, et il nous en reste quatre en réserve.

::: info
Comment compte-t-on ? `255.255.255.248` : le dernier nombre laisse 256 − 248 = 8 numéros. Le premier (`.0`) désigne la rue elle-même, le dernier (`.7`) désigne « tout le monde dans la rue ». Il reste donc 8 − 2 = 6 adresses pour des machines. Même calcul avec un `/24` : 256 − 0 = 256, moins 2, soit 254.
:::

Vérifions, avec *la* commande du chapitre :

```ios
R-ORVALLE#show ip interface brief
Interface                  IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0         203.0.113.2     YES manual up                    up
GigabitEthernet0/1         192.168.1.1     YES manual up                    up
GigabitEthernet0/2         unassigned      YES unset  administratively down down
```

| `Status` | `Protocol` | Ce que cela veut dire |
|---|---|---|
| `up` | `up` | tout va bien |
| `administratively down` | `down` | vous avez oublié `no shutdown` |
| `down` | `down` | pas de câble, ou l'équipement d'en face est éteint |
| `up` | `down` | le câble est là, mais les deux bouts ne se comprennent pas |

### Toc toc

```ios
R-ORVALLE#ping 203.0.113.1
Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 203.0.113.1, timeout is 2 seconds:
.!!!!
Success rate is 80 percent (4/5), round-trip min/avg/max = 0/0/0 ms
```

`ping` avec la concision légendaire de Cisco : un `!` par réponse reçue, un `.` par silence.

::: question
Quatre sur cinq ? Le premier s'est perdu ?
:::

Oui, et vous savez déjà pourquoi. Avant d'écrire à `203.0.113.1`, le routeur a dû demander son visage avec ARP. Le temps de la question et de la réponse, le premier paquet a été abandonné. Relancez : cinq sur cinq.

### Le panneau indicateur

Le routeur décide où envoyer chaque paquet en lisant sa **table de routage** :

```ios
R-ORVALLE#show ip route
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

      192.168.1.0/24 is variably subnetted, 2 subnets, 2 masks
C        192.168.1.0/24 is directly connected, GigabitEthernet0/1
L        192.168.1.1/32 is directly connected, GigabitEthernet0/1
      203.0.113.0/24 is variably subnetted, 2 subnets, 2 masks
C        203.0.113.0/29 is directly connected, GigabitEthernet0/0
L        203.0.113.2/32 is directly connected, GigabitEthernet0/0
```

Le haut est une légende ; ce qui compte est en bas. `C`, pour *connected* : « cette rue est au bout de ma prise ». `L`, pour *local* : « cette adresse-là, c'est moi ». Le routeur a donc appris tout seul les deux réseaux où il a une patte. Et rien d'autre :

```ios
R-ORVALLE#ping 198.51.100.10
Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 198.51.100.10, timeout is 2 seconds:
.....
Success rate is 0 percent (0/5)
```

`198.51.100.10` n'est ni dans une rue ni dans l'autre. Aucune ligne de la table ne correspond, et un routeur qui ne trouve pas de ligne **jette le paquet**. Il ne cherche pas, il n'improvise pas, il ne transmet pas « au cas où ». La table le dit d'ailleurs elle-même : `Gateway of last resort is not set`, « aucun dernier recours ».

On ne va pas écrire une ligne pour chaque réseau d'Internet : il y en a près d'un million. On en écrit une seule, qui les couvre tous :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#ip route 0.0.0.0 0.0.0.0 203.0.113.1
R-ORVALLE(config)#end
*Jan  4 07:30:06.316: %SYS-5-CONFIG_I: Configured from console by console
```

`ip route` *réseau* *masque* *voisin* : « pour aller vers ce réseau, donne à ce voisin ». Et `0.0.0.0 0.0.0.0` se lit « n'importe quelle adresse, avec n'importe quel masque ». C'est la **route par défaut** :

```ios
R-ORVALLE#show ip route static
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

S*    0.0.0.0/0 [1/0] via 203.0.113.1
R-ORVALLE#ping 198.51.100.10
Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 198.51.100.10, timeout is 2 seconds:
!!!!!
Success rate is 100 percent (5/5), round-trip min/avg/max = 0/0/0 ms
```

`S` pour *statique*, une route écrite à la main ; `*` pour *candidate au rôle de route par défaut*. Et cette fois, Internet répond.

::: remember
Un routeur choisit toujours la ligne **la plus précise** qui correspond à la destination. La route par défaut est la moins précise de toutes : elle ne sert que lorsque rien d'autre ne convient. C'est exactement ce qu'on attend d'un dernier recours.
:::

### Et depuis un poste ?

Retournez sur `PC-RESEAU`. Le moment de vérité :

```console
root@pc-reseau:~# ping -c 2 192.168.1.1
PING 192.168.1.1 (192.168.1.1) 56(84) bytes of data.
64 bytes from 192.168.1.1: icmp_seq=1 ttl=255 time=0.061 ms
64 bytes from 192.168.1.1: icmp_seq=2 ttl=255 time=0.037 ms

--- 192.168.1.1 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.037/0.049/0.061/0.012 ms
root@pc-reseau:~# ping -c 2 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

La passerelle répond. Internet, non. Nour attend derrière vous.

::: question
Mais… le routeur y arrive, lui ! Et le poste joint le routeur !
:::

C'est la situation la plus instructive de tout le chapitre, et la plus fréquente dans la vraie vie. Ne devinons pas : **regardons**. Le laboratoire nous offre un luxe rare, celui de pouvoir nous asseoir de l'autre côté. Sur `SRV-INTERNET`, on lance une capture :

```console
root@srv-internet:~# tcpdump -i eth0 -n icmp -w visite.pcap &
[1] 71
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

Depuis votre poste, un seul `ping` :

```console
root@pc-reseau:~# ping -c 1 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.

--- 198.51.100.10 ping statistics ---
1 packets transmitted, 0 received, 100% packet loss, time 0ms
```

Et on relit la capture :

```console
root@srv-internet:~# kill %1
root@srv-internet:~# 3 packets captured
3 packets received by filter
0 packets dropped by kernel
tcpdump -n -r visite.pcap
reading from file visite.pcap, link-type EN10MB (Ethernet), snapshot length 262144
07:30:08.816960 IP 192.168.1.10 > 198.51.100.10: ICMP echo request, id 7, seq 1, length 64
07:30:08.816960 IP 198.51.100.10 > 192.168.1.10: ICMP echo reply, id 7, seq 1, length 64
07:30:08.816962 IP 198.51.100.1 > 198.51.100.10: ICMP net 192.168.1.10 unreachable, length 36
[1]+  Done                    tcpdump -i eth0 -n icmp -w visite.pcap
```

Prenez le temps de lire ces trois lignes, elles contiennent toute l'histoire.

1. La question de `192.168.1.10` **est arrivée**. L'aller fonctionne parfaitement.
2. Le serveur **a répondu**, à `192.168.1.10`.
3. Et `198.51.100.1`, le routeur de l'opérateur, lui a dit : `net 192.168.1.10 unreachable`. « Je ne sais pas où c'est. »

Évidemment ! `192.168.1.0/24` est un réseau **privé**. Des millions de maisons et de bureaux portent la même adresse que votre poste. L'opérateur n'a aucune idée de la rue dont vous parlez, et il a raison. L'aller marche, **le retour n'a pas de chemin**.

::: remember
Un `ping` est un **aller-retour**. « Ça ne répond pas » veut dire « l'aller *ou* le retour a échoué ». Quand vous ne savez pas lequel des deux, écoutez à l'arrivée.
:::

Le remède consiste à remplacer, à la sortie du musée, l'adresse privée de l'expéditeur par notre adresse publique. Cela s'appelle le NAT, et c'est l'affaire du chapitre 15. Nous pourrions le faire tout de suite. Mais ce serait offrir Internet à la prise de la galerie en même temps qu'à la billetterie. D'abord les murs, ensuite la porte.

« Encore quelques jours, Nour.

— Je garde mon téléphone », répond Nour.

En attendant, sa passerelle lui répond déjà, et c'est nouveau :

```powershell
PS C:\Users\User> ping -n 1 192.168.1.1
Pinging 192.168.1.1 with 32 bytes of data:
Reply from 192.168.1.1: bytes=32 time<1ms TTL=255

Ping statistics for 192.168.1.1:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\User> ping -n 1 198.51.100.10
Pinging 198.51.100.10 with 32 bytes of data:
Request timed out.

Ping statistics for 198.51.100.10:
    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),
```

### Exercice

Aux Réserves, `R-RESERVES` est lui aussi neuf. Son opérateur lui a donné l'adresse `203.0.113.18`, masque `255.255.255.252`, et se trouve lui-même en `203.0.113.17`. Côté filature, le réseau est `10.2.0.0/24`, et `PC-RESERVES` attend sa passerelle en `10.2.0.1`. Mettez ce routeur en service. Puis, depuis lui, joignez `R-ORVALLE`.

::: info
**Correction.**

```ios
R-RESERVES>enable
R-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-RESERVES(config)#interface GigabitEthernet0/0
R-RESERVES(config-if)#description Operateur
R-RESERVES(config-if)#ip address 203.0.113.18 255.255.255.252
R-RESERVES(config-if)#no shutdown
*Jan  4 07:30:13.317: %LINK-3-UPDOWN: Interface GigabitEthernet0/0, changed state to up
*Jan  4 07:30:13.317: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/0, changed state to up
R-RESERVES(config-if)#interface GigabitEthernet0/1
R-RESERVES(config-if)#description Reseau des Reserves
R-RESERVES(config-if)#ip address 10.2.0.1 255.255.255.0
R-RESERVES(config-if)#no shutdown
*Jan  4 07:30:13.317: %LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to up
*Jan  4 07:30:13.317: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to up
R-RESERVES(config-if)#exit
R-RESERVES(config)#ip route 0.0.0.0 0.0.0.0 203.0.113.17
R-RESERVES(config)#end
*Jan  4 07:30:13.317: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-RESERVES#ping 203.0.113.2
Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 203.0.113.2, timeout is 2 seconds:
.!!!!
Success rate is 80 percent (4/5), round-trip min/avg/max = 0/0/0 ms
```

```console
root@pc-reserves:~# ping -c 2 10.2.0.1
PING 10.2.0.1 (10.2.0.1) 56(84) bytes of data.
64 bytes from 10.2.0.1: icmp_seq=1 ttl=255 time=0.032 ms
64 bytes from 10.2.0.1: icmp_seq=2 ttl=255 time=0.019 ms

--- 10.2.0.1 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.019/0.025/0.032/0.006 ms
```

Les deux routeurs se joignent à travers l'opérateur : il connaît nos deux adresses **publiques**, puisque c'est lui qui les a données. `PC-RESERVES` joint sa passerelle. Mais si vous essayez d'aller de `PC-RESERVES` à la billetterie, vous n'obtiendrez rien, et vous savez maintenant expliquer pourquoi sans même écouter.
:::

### En résumé

- Un routeur a une interface dans chaque réseau qu'il relie, et sa table de routage dit où envoyer chaque paquet.
- `ip address`, puis `no shutdown`, puis `show ip interface brief`.
- Le routeur connaît tout seul ses réseaux raccordés (`C`) ; les autres, il faut les lui dire (`S`), ou les lui faire apprendre (chapitre 14).
- Sans ligne qui corresponde, le paquet est jeté. La **route par défaut** `0.0.0.0 0.0.0.0` est le dernier recours.
- Une communication est un aller-retour, et les adresses privées n'ont pas de chemin de retour sur Internet.
