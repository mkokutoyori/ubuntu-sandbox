## Un gardien qui a de la mémoire : le pare-feu à zones

Firmin n'a pas de liste. Quand quelqu'un sort fumer une cigarette, il retient son visage, et le laisse rentrer. Si un inconnu affirme « je ressors juste cinq minutes », il répond : « Je ne vous ai jamais vu sortir. »

C'est exactement la différence entre une liste d'accès et un pare-feu **à états** : le second se **souvient** des conversations.

### Des zones plutôt que des interfaces

Le pare-feu d'IOS, le *Zone-Based Firewall*, raisonne par **zones**. On range chaque interface dans une zone, puis on dit ce qui peut aller de l'une à l'autre. Tout ce qu'on n'a pas dit est interdit.

<figure><img src="figures/zones.svg" alt="La zone INTERNE parle à la zone INTERNET ; seules les réponses reviennent"/><figcaption>On écrit une seule règle, l'aller ; le retour se mérite</figcaption></figure>

Quatre étages, à lire de haut en bas :

1. les **zones** : `INTERNE`, `INTERNET` ;
2. une **classe** : *quel trafic ?* (`class-map`) ;
3. une **politique** : *qu'en fait-on ?* `inspect` veut dire « laisse passer, et souviens-toi » (`policy-map`) ;
4. une **paire** : *dans quel sens ?* (`zone-pair`).

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#zone security INTERNE
R-ORVALLE(config-sec-zone)#zone security INTERNET
R-ORVALLE(config-sec-zone)#class-map type inspect match-any TRAFIC-SORTANT
R-ORVALLE(config-cmap)#match protocol tcp
R-ORVALLE(config-cmap)#match protocol udp
R-ORVALLE(config-cmap)#match protocol icmp
R-ORVALLE(config-cmap)#exit
R-ORVALLE(config)#policy-map type inspect DEDANS-VERS-DEHORS
R-ORVALLE(config-pmap)#class type inspect TRAFIC-SORTANT
R-ORVALLE(config-pmap-c)#inspect
R-ORVALLE(config-pmap-c)#exit
R-ORVALLE(config-pmap)#class class-default
R-ORVALLE(config-pmap-c)#drop
R-ORVALLE(config-pmap-c)#exit
R-ORVALLE(config-pmap)#exit
R-ORVALLE(config)#zone-pair security SORTIE source INTERNE destination INTERNET
R-ORVALLE(config-sec-zone-pair)#service-policy type inspect DEDANS-VERS-DEHORS
R-ORVALLE(config-sec-zone-pair)#exit
R-ORVALLE(config)#interface GigabitEthernet0/1
R-ORVALLE(config-if)#zone-member security INTERNE
R-ORVALLE(config-if)#exit
R-ORVALLE(config)#interface GigabitEthernet0/0
R-ORVALLE(config-if)#zone-member security INTERNET
R-ORVALLE(config-if)#exit
R-ORVALLE(config)#interface GigabitEthernet0/2
R-ORVALLE(config-if)#zone-member security INTERNE
R-ORVALLE(config-if)#end
```

::: error
Dès qu'une interface entre dans une zone, elle cesse de parler aux interfaces qui n'en ont pas. Si vous oubliez `Gi0/2`, la fibre des Réserves se coupe à l'instant où vous rangez `Gi0/1`. On prépare **toute** la configuration, puis on range les interfaces en dernier.
:::

```ios
R-ORVALLE#show zone-pair security
Zone-pair name SORTIE
    Source-Zone INTERNE  Destination-Zone INTERNET
    service-policy DEDANS-VERS-DEHORS
```

Une seule paire. Il n'y a pas de paire `INTERNET` vers `INTERNE`, et c'est voulu.

### Le gardien à l'œuvre

```console
root@pc-reseau:~# curl -s -m 3 http://198.51.100.10/ | head -1
<html><body><h1>Gazette des Musees - edition du jour</h1></body></html>
root@pc-reseau:~# ping -c 2 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.
64 bytes from 198.51.100.10: icmp_seq=1 ttl=61 time=0.048 ms
64 bytes from 198.51.100.10: icmp_seq=2 ttl=61 time=0.048 ms

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.048/0.048/0.048/0.000 ms
```

```ios
R-ORVALLE#show policy-map type inspect zone-pair sessions | include Established Sessions|Session [0-9]
        Number of Established Sessions = 2
        Established Sessions
        Session 0000001 (10.1.99.10:55076)=>(198.51.100.10:80) tcp SIS_CLOSING
        Session 0000002 (10.1.99.10:2)=>(198.51.100.10:2) icmp SIS_OPEN
```

Voilà sa mémoire : qui a parlé à qui, sur quel port, et où en est la conversation. La page de la Gazette est revenue **parce que** la demande figure dans ce carnet, et non parce qu'un drapeau était levé.

Et depuis Internet, à froid ?

```console
root@srv-internet:~# nmap -Pn -p 22,23,80 203.0.113.2
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-04 09:06 UTC
Nmap scan report for 203.0.113.2
Host is up (0.000019s latency).
PORT   STATE    SERVICE
22/tcp filtered ssh
23/tcp filtered telnet
80/tcp filtered http

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
```

`filtered` : pas même un refus. Le silence.

```ios
R-ORVALLE#show policy-map type inspect zone-pair | include Drop|class-default
    Class-map: class-default (match-any)
      Drop
```

`class-default … Drop` : la règle invisible des listes d'accès, écrite cette fois en toutes lettres.

::: question
On garde aussi la liste du chapitre 31 ?
:::

Oui. La liste jette tout de suite, et à peu de frais, ce qui est manifestement faux. Le pare-feu réfléchit au reste. On appelle cela la **défense en profondeur** : deux serrures différentes, parce qu'une seule finira bien par céder.

### Exercice

Vous avez deux routeurs. Que se passe-t-il le jour où `R-ORVALLE` tombe ? Tirez-en les conséquences.

::: info
**Correction.** HSRP fait son travail, `R-SECOURS` entre en scène… et le musée se retrouve sur Internet **sans pare-feu**, un jour de panne, quand personne ne regarde. Une doublure doit porter les mêmes serrures que le titulaire :

```ios
R-SECOURS>enable
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#ip access-list extended ENTREE-INTERNET
R-SECOURS(config-ext-nacl)#permit icmp any any echo-reply
R-SECOURS(config-ext-nacl)#permit icmp any any unreachable
R-SECOURS(config-ext-nacl)#permit udp any eq domain any
R-SECOURS(config-ext-nacl)#permit tcp any any established
R-SECOURS(config-ext-nacl)#deny ip 10.0.0.0 0.255.255.255 any
R-SECOURS(config-ext-nacl)#deny ip any any log
R-SECOURS(config-ext-nacl)#exit
R-SECOURS(config)#interface GigabitEthernet0/0
R-SECOURS(config-if)#ip access-group ENTREE-INTERNET in
R-SECOURS(config-if)#exit
R-SECOURS(config)#zone security INTERNE
R-SECOURS(config-sec-zone)#zone security INTERNET
R-SECOURS(config-sec-zone)#class-map type inspect match-any TRAFIC-SORTANT
R-SECOURS(config-cmap)#match protocol tcp
R-SECOURS(config-cmap)#match protocol udp
R-SECOURS(config-cmap)#match protocol icmp
R-SECOURS(config-cmap)#exit
R-SECOURS(config)#policy-map type inspect DEDANS-VERS-DEHORS
R-SECOURS(config-pmap)#class type inspect TRAFIC-SORTANT
R-SECOURS(config-pmap-c)#inspect
R-SECOURS(config-pmap-c)#exit
R-SECOURS(config-pmap)#class class-default
R-SECOURS(config-pmap-c)#drop
R-SECOURS(config-pmap-c)#exit
R-SECOURS(config-pmap)#exit
R-SECOURS(config)#zone-pair security SORTIE source INTERNE destination INTERNET
R-SECOURS(config-sec-zone-pair)#service-policy type inspect DEDANS-VERS-DEHORS
R-SECOURS(config-sec-zone-pair)#exit
R-SECOURS(config)#interface GigabitEthernet0/1
R-SECOURS(config-if)#zone-member security INTERNE
R-SECOURS(config-if)#exit
R-SECOURS(config)#interface GigabitEthernet0/0
R-SECOURS(config-if)#zone-member security INTERNET
R-SECOURS(config-if)#end
```

```ios
R-SECOURS#show zone-pair security
Zone-pair name SORTIE
    Source-Zone INTERNE  Destination-Zone INTERNET
    service-policy DEDANS-VERS-DEHORS
R-SECOURS#show ip interface GigabitEthernet0/0 | include access list
  Outgoing access list is not set
  Inbound  access list is ENTREE-INTERNET
```
:::

### En résumé

- Une liste d'accès regarde chaque paquet ; un pare-feu à états se souvient des conversations.
- Zones, classe, politique, paire : *entre qui, quoi, que faire, dans quel sens*.
- `inspect` ouvre l'aller et se charge du retour.
- Une interface hors zone ne parle plus à une interface dans une zone.
- Le routeur de secours reçoit les mêmes protections que le premier.
