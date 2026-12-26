## La doublure : HSRP

Au théâtre, le comédien principal a une doublure. Elle connaît le texte, elle porte le même costume, elle attend en coulisses. Si le titulaire se tord la cheville au deuxième acte, elle entre par l'autre côté, et la moitié du public ne remarque rien.

`R-SECOURS` attend en coulisses depuis le début du livre. Il est temps de lui apprendre le texte.

### Le problème d'une seule passerelle

`SW-COEUR` confie tout ce qui sort à `10.1.100.2`, `R-ORVALLE`. Si celui-ci meurt, il faut changer cette route. À la main. En courant.

Deux routeurs ne servent à rien si tout le monde n'en connaît qu'un. L'astuce de **HSRP** (*Hot Standby Router Protocol*, un protocole de Cisco) consiste à inventer un **troisième routeur, qui n'existe pas**. Il a une adresse IP, `10.1.100.6`, et même une adresse MAC. Tout le monde s'adresse à lui. Et les deux vrais routeurs se mettent d'accord : *à tout moment, l'un de nous deux joue ce rôle*.

<figure><img src="figures/hsrp.svg" alt="Deux routeurs réels se partagent l'adresse d'un routeur virtuel"/><figcaption>Le cœur ne connaît que le personnage, jamais l'acteur</figcaption></figure>

::: info
HSRP est propre à Cisco. Son équivalent normalisé s'appelle **VRRP** (RFC 5798) et fonctionne entre marques différentes ; un troisième, GLBP, fait travailler les deux routeurs à la fois. Les idées sont les mêmes, les commandes se ressemblent (`standby`, `vrrp`, `glbp`).
:::

### Apprendre le texte

Une doublure doit savoir faire **tout** ce que fait le titulaire : la sortie vers l'opérateur, la route vers les pièces du musée, le NAT.

```ios
R-SECOURS>enable
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#interface GigabitEthernet0/0
R-SECOURS(config-if)#description Operateur
R-SECOURS(config-if)#ip address 203.0.113.3 255.255.255.248
R-SECOURS(config-if)#ip nat outside
R-SECOURS(config-if)#no shutdown
*Jan  4 07:36:58.025: %LINK-3-UPDOWN: Interface GigabitEthernet0/0, changed state to up
*Jan  4 07:36:58.025: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/0, changed state to up
R-SECOURS(config-if)#interface GigabitEthernet0/1
R-SECOURS(config-if)#description Transit vers SW-COEUR
R-SECOURS(config-if)#ip address 10.1.100.3 255.255.255.248
R-SECOURS(config-if)#ip nat inside
R-SECOURS(config-if)#no shutdown
*Jan  4 07:36:58.025: %LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to up
*Jan  4 07:36:58.025: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to up
R-SECOURS(config-if)#exit
R-SECOURS(config)#ip route 0.0.0.0 0.0.0.0 203.0.113.1
R-SECOURS(config)#ip route 10.1.0.0 255.255.0.0 10.1.100.1
R-SECOURS(config)#access-list 1 permit 10.1.0.0 0.0.255.255
R-SECOURS(config)#ip nat inside source list 1 interface GigabitEthernet0/0 overload
R-SECOURS(config)#router ospf 1
R-SECOURS(config-router)#router-id 2.2.2.2
R-SECOURS(config-router)#passive-interface GigabitEthernet0/0
R-SECOURS(config-router)#network 10.1.100.0 0.0.0.7 area 0
*Jan  4 07:36:58.025: %OSPF-5-ADJCHG: Process 1, Nbr 1.1.1.1 on GigabitEthernet0/1 from LOADING to FULL, Loading Done
R-SECOURS(config-router)#end
*Jan  4 07:36:58.025: %SYS-5-CONFIG_I: Configured from console by console
```

Aucune commande nouvelle, et c'est voulu : c'est la récapitulation des chapitres 6, 14 et 15. Notez que l'opérateur nous avait donné six adresses ; `R-SECOURS` a pris la `.3`.

### Entrer en scène

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/1
R-ORVALLE(config-if)#standby 1 ip 10.1.100.6
*Jan  4 07:36:58.025: %HSRP-5-STATECHANGE: GigabitEthernet0/1 Grp 1 state Init -> Speak
*Jan  4 07:36:58.025: %HSRP-5-STATECHANGE: GigabitEthernet0/1 Grp 1 state Speak -> Active
R-ORVALLE(config-if)#standby 1 priority 110
R-ORVALLE(config-if)#standby 1 preempt
R-ORVALLE(config-if)#end
*Jan  4 07:36:58.025: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#interface GigabitEthernet0/1
R-SECOURS(config-if)#standby 1 ip 10.1.100.6
*Jan  4 07:36:58.025: %HSRP-5-STATECHANGE: GigabitEthernet0/1 Grp 1 state Init -> Speak
*Jan  4 07:36:58.025: %HSRP-5-STATECHANGE: GigabitEthernet0/1 Grp 1 state Speak -> Standby
R-SECOURS(config-if)#standby 1 preempt
R-SECOURS(config-if)#end
*Jan  4 07:36:58.025: %SYS-5-CONFIG_I: Configured from console by console
```

- `standby 1 ip 10.1.100.6` crée le personnage : le groupe 1, et son adresse ;
- `standby 1 priority 110` : la priorité est de 100 par défaut, la plus haute joue. `R-ORVALLE` est le titulaire ;
- `standby 1 preempt` : « si je reviens et que j'ai la plus haute priorité, je reprends ma place ». Sans ce mot, la doublure garderait le rôle.

Le journal montre l'audition : `Init`, `Speak` (« je me présente »), puis `Active` pour l'un et `Standby` pour l'autre.

```ios
R-ORVALLE#show standby
GigabitEthernet0/1 - Group 1
  State is Active
    2 state changes, last state change 00:01:00
  Virtual IP address is 10.1.100.6
  Active virtual MAC address is 0000.0c07.ac01
    Local virtual MAC address is 0000.0c07.ac01 (v1 default)
  Hello time 3 sec, hold time 10 sec
  Preemption enabled
  Active router is local
  Standby router is 10.1.100.3, priority 100 (expires in 9.300 sec)
  Priority 110 (configured 110)
  Group name is "hsrp-Gi0/1-1" (default)
```

```ios
R-SECOURS#show standby brief
                     P indicates configured to preempt.
                     |
Interface   Grp  Pri P State    Active          Standby         Virtual IP
Gi0/1       1    100 P Standby  10.1.100.2      local           10.1.100.6
```

Ils se disent bonjour toutes les trois secondes. Dix secondes de silence, et la doublure entre en scène.

Il reste à dire à `SW-COEUR` de s'adresser au personnage plutôt qu'à l'acteur :

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#no ip route 0.0.0.0 0.0.0.0 10.1.100.2
SW-COEUR(config)#ip route 0.0.0.0 0.0.0.0 10.1.100.6
SW-COEUR(config)#end
*Jan  4 07:37:58.030: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@pc-reseau:~# ping -c 2 -q 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.048/0.048/0.048/0.000 ms
root@pc-reseau:~# traceroute -n 198.51.100.10
traceroute to 198.51.100.10 (198.51.100.10), 30 hops max, 60 byte packets
 1  10.1.99.1  0.028 ms  0.028 ms  0.028 ms
 2  10.1.100.2  0.039 ms  0.039 ms  0.039 ms
 3  203.0.113.1  0.041 ms  0.041 ms  0.041 ms
 4  198.51.100.10  0.044 ms  0.044 ms  0.044 ms
```

L'étape 2 montre `10.1.100.2` : derrière le personnage, c'est bien `R-ORVALLE` qui joue.

### Deuxième acte, une cheville se tord

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/1
R-ORVALLE(config-if)#shutdown
*Jan  4 07:37:59.031: %OSPF-5-ADJCHG: Process 1, Nbr 2.2.2.2 on GigabitEthernet0/1 from FULL to DOWN, Neighbor Down: Interface down or detached
*Jan  4 07:37:59.031: %LINK-5-CHANGED: Interface GigabitEthernet0/1, changed state to administratively down
*Jan  4 07:37:59.031: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to down
*Jan  4 07:37:59.031: %HSRP-5-STATECHANGE: GigabitEthernet0/1 Grp 1 state Active -> Init
R-ORVALLE(config-if)#end
*Jan  4 07:37:59.031: %SYS-5-CONFIG_I: Configured from console by console
```

Comptez jusqu'à quinze.

```console
root@pc-reseau:~# ping -c 2 -q 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.048/0.049/0.050/0.001 ms
root@pc-reseau:~# traceroute -n 198.51.100.10
traceroute to 198.51.100.10 (198.51.100.10), 30 hops max, 60 byte packets
 1  10.1.99.1  0.028 ms  0.028 ms  0.028 ms
 2  10.1.100.3  0.039 ms  0.039 ms  0.039 ms
 3  203.0.113.1  0.041 ms  0.041 ms  0.041 ms
 4  198.51.100.10  0.044 ms  0.044 ms  0.044 ms
```

L'étape 2 est devenue `10.1.100.3`. Le site web répond toujours, et ni `SW-COEUR` ni aucun poste n'a changé quoi que ce soit.

```ios
R-SECOURS#show logging | include HSRP
*Jan  4 07:36:58.025: %HSRP-5-STATECHANGE: GigabitEthernet0/1 Grp 1 state Init -> Speak
*Jan  4 07:36:58.025: %HSRP-5-STATECHANGE: GigabitEthernet0/1 Grp 1 state Speak -> Standby
*Jan  4 07:38:07.331: %HSRP-5-STATECHANGE: GigabitEthernet0/1 Grp 1 state Standby -> Active
```

Neuf secondes environ entre la panne et la relève : le temps que le silence soit jugé suspect.

::: question
Et les conversations en cours ? Le téléchargement de Nour ?
:::

Coupées. Le carnet du NAT de `R-ORVALLE` a disparu avec lui, et la doublure sort avec une autre adresse publique. Il faut relancer. HSRP garantit que la porte reste ouverte, pas que la phrase en cours ne sera pas interrompue. (Des équipements plus gros savent aussi recopier le carnet.)

Le titulaire revient :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/1
R-ORVALLE(config-if)#no shutdown
*Jan  4 07:38:15.032: %OSPF-5-ADJCHG: Process 1, Nbr 2.2.2.2 on GigabitEthernet0/1 from LOADING to FULL, Loading Done
*Jan  4 07:38:15.032: %LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to up
*Jan  4 07:38:15.032: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to up
*Jan  4 07:38:15.032: %HSRP-5-STATECHANGE: GigabitEthernet0/1 Grp 1 state Init -> Speak
*Jan  4 07:38:15.032: %HSRP-5-STATECHANGE: GigabitEthernet0/1 Grp 1 state Speak -> Active
R-ORVALLE(config-if)#end
*Jan  4 07:38:15.032: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-ORVALLE#show standby brief
                     P indicates configured to preempt.
                     |
Interface   Grp  Pri P State    Active          Standby         Virtual IP
Gi0/1       1    110 P Active   local           10.1.100.3      10.1.100.6
```

`P` pour *preempt* : il a repris sa place tout seul.

### L'angle mort

Tout va bien ? Essayons une **autre** panne. Cette fois, ce n'est pas `R-ORVALLE` qui tombe, c'est sa liaison vers l'opérateur : un coup de pelleteuse dans la rue.

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/0
R-ORVALLE(config-if)#shutdown
*Jan  4 07:39:15.037: %LINK-5-CHANGED: Interface GigabitEthernet0/0, changed state to administratively down
*Jan  4 07:39:15.037: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/0, changed state to down
R-ORVALLE(config-if)#end
*Jan  4 07:39:15.037: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@pc-reseau:~# ping -c 2 -q 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 0 received, +2 errors, 100% packet loss, time 1000ms
```

Plus d'Internet, et la doublure ne bouge pas !

Mettez-vous à sa place. Elle entend le titulaire lui dire bonjour toutes les trois secondes, d'une voix claire. De son point de vue, tout va bien. Elle ne peut pas savoir qu'il est en scène, en costume, *et qu'il a perdu la voix*.

::: remember
La redondance que l'on n'a pas essayée panne par panne ne protège que de la panne qu'on a imaginée. Dressez la liste de tout ce qui peut mourir : le routeur, chaque câble, l'alimentation, l'opérateur. Puis **essayez-les**.
:::

### Exercice

Il faut que `R-ORVALLE` cède sa place quand il perd l'opérateur. IOS sait **surveiller** un objet et retirer des points de priorité à un routeur HSRP quand cet objet tombe. Avec `track 1 interface … line-protocol`, puis `standby 1 track 1 decrement …`, réglez le problème. De combien de points au minimum faut-il baisser la priorité ?

::: info
**Correction.** La priorité doit passer **sous** celle de la doublure : 110 moins 100, plus de 10 points. Prenons 20, pour être à l'aise.

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#track 1 interface GigabitEthernet0/0 line-protocol
R-ORVALLE(config-track)#interface GigabitEthernet0/1
R-ORVALLE(config-if)#standby 1 track 1 decrement 20
*Jan  4 07:39:31.039: %HSRP-5-STATECHANGE: GigabitEthernet0/1 Grp 1 state Active -> Listen
R-ORVALLE(config-if)#end
*Jan  4 07:39:31.039: %SYS-5-CONFIG_I: Configured from console by console
```

`Active -> Listen` : à la seconde où l'on pose la surveillance, `R-ORVALLE` constate que sa liaison est morte, tombe à 90, et s'efface.

```console
root@pc-reseau:~# ping -c 2 -q 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.048/0.048/0.048/0.000 ms
```

La pelleteuse est repartie, on répare :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/0
R-ORVALLE(config-if)#no shutdown
*Jan  4 07:39:47.040: %LINK-3-UPDOWN: Interface GigabitEthernet0/0, changed state to up
*Jan  4 07:39:47.040: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/0, changed state to up
R-ORVALLE(config-if)#end
*Jan  4 07:39:47.040: %SYS-5-CONFIG_I: Configured from console by console
```

Et comme `R-SECOURS` a aussi le mot `preempt`, tout cela marche dans les deux sens. Sans `preempt` **sur la doublure**, elle n'aurait pas pris la place d'un titulaire affaibli mais vivant. C'est le piège caché de cet exercice.
:::

### En résumé

- HSRP crée un routeur **virtuel** ; deux vrais routeurs s'entendent pour jouer son rôle.
- `standby 1 ip`, `priority`, `preempt` ; et les postes, ou le cœur, ne connaissent que l'adresse virtuelle.
- La doublure doit savoir faire tout ce que fait le titulaire : routes, NAT, et plus tard filtrage.
- `track` retire des points de priorité quand une liaison meurt ; il faut `preempt` des deux côtés.
- Un secours se teste, panne par panne.
