## EtherChannel : deux câbles pour de vrai

Basile est vexé. Six ans que son second câble ne sert à rien. « Et si on lui trouvait un travail ? » proposez-vous.

### Un gros câble au lieu de deux

Spanning-tree bloque `Fa0/22` parce que deux câbles parallèles forment une boucle. Mais si les deux commutateurs se mettaient d'accord pour dire : « ces deux câbles n'en sont *qu'un* » ? Plus de boucle, donc plus rien à bloquer, et les deux travaillent.

C'est exactement ce que fait **EtherChannel** : il réunit de deux à huit liaisons en une seule interface logique, le **Port-channel**. Le trafic se répartit entre les câbles, et si l'un d'eux meurt, les autres continuent sans que personne, pas même spanning-tree, ne s'en aperçoive.

### Se mettre d'accord

Deux commutateurs peuvent en convenir par un protocole normalisé, **LACP** (IEEE 802.3ad, aujourd'hui 802.1AX). Chacun annonce : « je suis d'accord pour grouper ces prises ». Cela évite un malentendu redoutable, où un côté groupe et l'autre non.

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#interface range FastEthernet0/21 - 22
SW-COEUR(config-if-range)#channel-group 1 mode active
SW-COEUR(config-if-range)#end
*Jan  4 07:33:40.401: %SYS-5-CONFIG_I: Configured from console by console
```

Rien ne se passe encore : `SW-COEUR` propose, personne ne répond. Allons de l'autre côté :

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface range FastEthernet0/21 - 22
SW-ACCUEIL(config-if-range)#channel-group 1 mode active
*Jan  4 07:33:40.401: %EC-5-BUNDLE: Interface FastEthernet0/21 joined port-channel Port-channel1
*Jan  4 07:33:40.401: %EC-5-BUNDLE: Interface FastEthernet0/22 joined port-channel Port-channel1
SW-ACCUEIL(config-if-range)#end
*Jan  4 07:33:40.401: %SYS-5-CONFIG_I: Configured from console by console
```

`joined port-channel Port-channel1` : à la seconde où les deux sont d'accord, le groupe est formé.

```ios
SW-ACCUEIL#show etherchannel summary
Flags:  D - down        P - bundled in port-channel
        I - stand-alone s - suspended
        H - Hot-standby (LACP only)
        R - Layer3      S - Layer2
        U - in use      f - failed to allocate aggregator

        M - not in use, minimum links not met
        u - unsuitable for bundling
        w - waiting to be aggregated
        d - default port

Number of channel-groups in use: 1
Number of aggregators:           1

Group  Port-channel  Protocol    Ports
------+-------------+-----------+-----------------------------------------------
1      Po1(SU)         LACP      Fa0/21(P)      Fa0/22(P)
```

Deux paires de parenthèses à savoir lire :

- `Po1(SU)` : `S` pour couche 2 (*Layer2*), `U` pour *in use*. Le groupe est en service ;
- `Fa0/21(P)` : `P` pour *bundled in port-channel*. Ce câble-là travaille dans le groupe.

Toute autre lettre derrière un câble mérite une enquête : `I`, il travaille en solitaire ; `s`, suspendu parce que sa configuration diffère ; `D`, il est mort.

### Et spanning-tree ?

```ios
SW-ACCUEIL#show spanning-tree vlan 99
VLAN0099
  Spanning tree enabled protocol rstp
  Root ID    Priority    24675
             Address     0200.0000.00d2
             Cost        12
             Port        56 (Port-channel1)
             Hello Time   2 sec  Max Age 20 sec  Forward Delay 15 sec

  Bridge ID  Priority    32867  (priority 32768 sys-id-ext 99)
             Address     0200.0000.00ec
             Hello Time   2 sec  Max Age 20 sec  Forward Delay 15 sec
             Aging Time  300 sec

Interface           Role Sts Cost      Prio.Nbr Type
------------------- ---- --- --------- -------- --------------------------------
Fa0/24              Desg FWD 19        128.24   P2p
Po1                 Root FWD 12        128.56   P2p
```

`Fa0/21` et `Fa0/22` ont disparu de la liste. Il n'y a plus qu'un `Po1`, et il est `FWD`. Son coût est descendu à 12 : à deux, on est « plus près ».

::: question
Donc 200 Mbit/s entre l'accueil et le cœur ?
:::

Oui, mais **pas pour une seule conversation**. Le commutateur choisit un câble par conversation, d'après les adresses, et s'y tient, pour que les trames n'arrivent pas dans le désordre. Un unique gros téléchargement ira donc à 100. Vingt personnes qui travaillent se partageront 200. On élargit la route, on ne fait pas rouler les voitures plus vite.

### Couper un câble

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#interface FastEthernet0/21
SW-COEUR(config-if)#shutdown
*Jan  4 07:34:40.407: %LINK-5-CHANGED: Interface FastEthernet0/21, changed state to administratively down
*Jan  4 07:34:40.407: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/21, changed state to down
*Jan  4 07:34:40.407: %EC-5-UNBUNDLE: Interface FastEthernet0/21 left the port-channel Port-channel1
SW-COEUR(config-if)#end
*Jan  4 07:34:40.407: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@pc-reseau:~# ping -c 3 10.1.99.3
PING 10.1.99.3 (10.1.99.3) 56(84) bytes of data.
64 bytes from 10.1.99.3: icmp_seq=1 ttl=255 time=0.054 ms
64 bytes from 10.1.99.3: icmp_seq=2 ttl=255 time=0.054 ms
64 bytes from 10.1.99.3: icmp_seq=3 ttl=255 time=0.054 ms

--- 10.1.99.3 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.054/0.054/0.054/0.000 ms
```

```ios
SW-ACCUEIL#show etherchannel summary | include Po1
1      Po1(SU)         LACP      Fa0/21(D)      Fa0/22(P)
```

`Fa0/21(D)`, *down*. L'autre porte tout, tout seul. Aucun recalcul d'arbre, aucune seconde perdue.

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#interface FastEthernet0/21
SW-COEUR(config-if)#no shutdown
*Jan  4 07:34:42.408: %LINK-3-UPDOWN: Interface FastEthernet0/21, changed state to up
*Jan  4 07:34:42.408: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/21, changed state to up
*Jan  4 07:34:42.408: %EC-5-BUNDLE: Interface FastEthernet0/21 joined port-channel Port-channel1
SW-COEUR(config-if)#end
*Jan  4 07:34:42.408: %SYS-5-CONFIG_I: Configured from console by console
```

::: remember
Spanning-tree **survit** à la panne d'un câble en changeant de chemin. EtherChannel ne change même pas de chemin. Entre deux mêmes équipements, préférez EtherChannel ; entre trois, laissez spanning-tree faire son métier. Le musée a désormais les deux.
:::

### Une seule configuration

À partir de maintenant, on ne configure plus `Fa0/21` ni `Fa0/22`, mais `interface Port-channel1`, et les membres suivent.

::: error
**`Fa0/22(s)`, suspendu.** Un membre refuse de rejoindre le groupe quand il ne lui ressemble pas : autre mode, autre VLAN natif, autre liste de VLAN admis, autre vitesse. C'est la panne classique de celui qui a modifié *une* des deux prises. Remettez-les à l'identique, puis modifiez toujours le Port-channel.
:::

### Exercice

LACP a deux attitudes : `active` (je propose) et `passive` (j'accepte si on me propose). Il existe aussi `on` : je groupe d'office, sans parler à personne. Complétez de tête, puis vérifiez sur `SW-COEUR` ce que le Port-channel a hérité de ses membres.

| Un côté | L'autre côté | Le groupe se forme ? |
|---|---|---|
| `active` | `active` | ? |
| `active` | `passive` | ? |
| `passive` | `passive` | ? |
| `on` | `active` | ? |

::: info
**Correction.** Oui ; oui ; **non**, chacun attend poliment que l'autre commence ; **non**, l'un parle à quelqu'un qui n'écoute pas. Cette dernière combinaison est la pire, parce que le côté `on` se croit groupé et que l'autre non : c'est la recette d'une boucle. Prenez l'habitude de mettre `active` des deux côtés.

```ios
SW-COEUR#show running-config | section interface Port-channel1
interface Port-channel1
 switchport mode trunk
 switchport trunk native vlan 999
 switchport trunk allowed vlan 10,20,40,50,99
 switchport trunk encapsulation dot1q
!
```

Le Port-channel a repris le trunk que portaient ses prises : mode, VLAN natif, liste admise.
:::

### En résumé

- **EtherChannel** réunit plusieurs câbles en une seule interface logique, `Port-channel`.
- `channel-group 1 mode active` des deux côtés, et LACP s'assure que tout le monde est d'accord.
- `show etherchannel summary` : on veut voir `SU` et des `P`.
- Le débit s'additionne entre les conversations, pas au sein d'une seule.
- On configure le Port-channel, jamais ses membres un par un.
