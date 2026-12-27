## TP : trois pannes, trois réflexes

Trois chapitres, trois laboratoires : OSPF, SD-WAN, haute disponibilité. Vous les avez montés pas à pas, avec moi. Il est temps de les reprendre seul, et dans des conditions plus réalistes : quelque chose ne va pas, ou quelqu'un vous demande quelque chose.

Ce TP comporte trois missions indépendantes. Prenez-les dans l'ordre que vous voulez.

### Les consignes

**Mission 1 : le voisin disparu** (`05-routage-dynamique.json`). Un collègue zélé a lu qu'il fallait « mettre les interfaces OSPF en passive ». Il l'a fait, puis il est parti en congé. Depuis, plus personne n'a Internet.

1. Reproduisez son geste (la commande est donnée ci-dessous), puis trouvez la preuve de la panne **sans regarder la configuration en premier**.
2. Réparez.
3. Profitez-en pour que l'opérateur connaisse aussi le réseau de la salle de réunion, `192.168.30.0/24`, sans qu'un routeur branché dans cette salle puisse se faire passer pour un voisin.

**Mission 2 : la sauvegarde prend l'autre route** (`06-sdwan.json`). Chaque nuit, la sauvegarde vers `100.64.0.11` sature le lien A, celui des utilisateurs. Faites-la passer par le lien B, **sans** perdre la sauvegarde le jour où le lien B tombe.

**Mission 3 : prouver le cluster** (`07-ha.json`). L'auditeur doute : « Votre second pare-feu a-t-il vraiment la même configuration que le premier ? Et s'il prend la main, applique-t-il vos dernières règles ? » Démontrez-le, puis faites de `FGT-B` le primaire habituel.

Je vous laisse chercher. La correction est juste en dessous, mais vous savez ce que j'en pense !

### Mission 1 : le voisin disparu

Le geste du collègue :

```fortios
FGT-01 # config router ospf
FGT-01 (ospf) # set passive-interface "port1" "port2" "wan1"
FGT-01 (ospf) # end
```

Une minute plus tard, le poste d'administration n'a plus Internet :

```console
root@pc-admin:~# ping -c 2 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Le réflexe ? Remonter la chaîne : pas d'Internet, donc pas de route par défaut ; pas de route, donc pas de voisin.

```fortios
FGT-01 # get router info ospf neighbor
OSPF process 0, VRF 0:
Neighbor ID     Pri   State           Dead Time   Address         Interface
FGT-01 # get router info routing-table ospf
No route available
```

La liste des voisins est vide et aucune route n'est apprise. Le problème n'est donc ni une politique, ni le NAT : c'est la conversation OSPF elle-même. **Maintenant** seulement, on ouvre la configuration :

```fortios
FGT-01 # show router ospf | grep passive
    set passive-interface "port1" "port2" "wan1"
```

`wan1` est passive. Souvenez-vous de l'encadré du chapitre 18 : une interface passive annonce son réseau, mais n'envoie aucun Hello. Pas de Hello, pas de voisin. On corrige, et on répond du même coup à la troisième question :

```fortios
FGT-01 # config router ospf
FGT-01 (ospf) # set passive-interface "port1" "port2" "port3"
FGT-01 (ospf) # config network
FGT-01 (network) # edit 4
new entry '4' added
FGT-01 (4) # set prefix 192.168.30.0 255.255.255.0
FGT-01 (4) # set area 0.0.0.0
FGT-01 (4) # next
FGT-01 (network) # end
FGT-01 (ospf) # end
```

```fortios
FGT-01 # get router info ospf neighbor
OSPF process 0, VRF 0:
Neighbor ID     Pri   State           Dead Time   Address         Interface
10.255.255.254    1   Full/DR         00:00:38    203.0.113.1     wan1
FGT-01 # get router info routing-table ospf
Routing table for VRF=0

O*E2    0.0.0.0/0 [110/10] via 203.0.113.1, wan1, 00:00:40, [1/0]
```

Le voisin est de nouveau `Full` et la route par défaut est revenue. Quant à la salle de réunion, c'est l'opérateur qu'il faut interroger, puisque c'est lui qui devait apprendre quelque chose :

```ios
R-ISP>show ip route ospf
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

O     192.168.10.0/24 [110/2] via 203.0.113.2, 00:00:49, GigabitEthernet0/0
O     192.168.20.0/24 [110/2] via 203.0.113.2, 00:00:49, GigabitEthernet0/0
O     192.168.30.0/24 [110/2] via 203.0.113.2, 00:00:49, GigabitEthernet0/0
```

```console
root@pc-admin:~# ping -c 2 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.
64 bytes from 198.51.100.10: icmp_seq=1 ttl=62 time=0.007 ms
64 bytes from 198.51.100.10: icmp_seq=2 ttl=62 time=0.007 ms

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.007/0.007/0.007/0.000 ms
```

::: remember
Avant d'ouvrir la configuration, demandez-vous **ce qui devrait exister et qui n'existe pas** : une route, un voisin, une session. Vous saurez alors quelle page lire.
:::

### Mission 2 : la sauvegarde prend l'autre route

Vérifions d'abord ce qu'on nous dit. La sauvegarde passe-t-elle vraiment par le lien A ?

```console
root@pc-sd:~# traceroute -n -I -m 4 100.64.0.11
traceroute to 100.64.0.11 (100.64.0.11), 4 hops max, 60 byte packets
 1  192.168.40.1  0.002 ms  0.002 ms  0.002 ms
 2  198.18.1.1  0.003 ms  0.003 ms  0.003 ms
 3  100.64.0.11  0.009 ms  0.007 ms  0.007 ms
```

Le deuxième saut est `198.18.1.1`, l'opérateur A. Le plaignant a raison.

Il nous faut une règle SD-WAN pour cette destination. En mode `manual`, on choisit soi-même l'ordre des membres : le 2 (lien B) d'abord, le 1 ensuite.

```fortios
FGT-SD # config firewall address
FGT-SD (address) # edit "SAUVEGARDE"
new entry 'SAUVEGARDE' added
FGT-SD (SAUVEGARDE) # set subnet 100.64.0.11 255.255.255.255
FGT-SD (SAUVEGARDE) # next
FGT-SD (address) # end
FGT-SD # config system sdwan
FGT-SD (sdwan) # config service
FGT-SD (service) # edit 2
new entry '2' added
FGT-SD (2) # set name "Sauvegarde-par-B"
FGT-SD (2) # set mode manual
FGT-SD (2) # set src "NET-LAN"
FGT-SD (2) # set dst "SAUVEGARDE"
FGT-SD (2) # set priority-members 2 1
FGT-SD (2) # next
FGT-SD (service) # move 2 before 1
FGT-SD (service) # end
FGT-SD (sdwan) # end
FGT-SD # show system sdwan | grep name
            set name "Sauvegarde-par-B"
            set name "Internet-au-meilleur"
```

::: question
Pourquoi cette ligne `move 2 before 1` ?
:::

Les règles SD-WAN se lisent comme les politiques : de haut en bas, la première qui correspond l'emporte. Or notre ancienne règle a pour destination `all` : placée avant, elle avalerait la sauvegarde. Une règle précise passe toujours **avant** une règle générale.

```console
root@pc-sd:~# traceroute -n -I -m 4 100.64.0.11
traceroute to 100.64.0.11 (100.64.0.11), 4 hops max, 60 byte packets
 1  192.168.40.1  0.002 ms  0.002 ms  0.002 ms
 2  198.18.2.1  0.003 ms  0.003 ms  0.003 ms
 3  100.64.0.11  0.009 ms  0.007 ms  0.007 ms
root@pc-sd:~# traceroute -n -I -m 4 100.64.0.10
traceroute to 100.64.0.10 (100.64.0.10), 4 hops max, 60 byte packets
 1  192.168.40.1  0.002 ms  0.002 ms  0.002 ms
 2  198.18.1.1  0.003 ms  0.003 ms  0.003 ms
 3  100.64.0.10  0.009 ms  0.007 ms  0.007 ms
```

La sauvegarde (`.11`) passe par l'opérateur B, le reste (`.10`) par l'opérateur A. Il reste à prouver la dernière exigence. Coupons le lien B :

```ios
R-OPB>enable
R-OPB#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-OPB(config)#interface GigabitEthernet0/1
R-OPB(config-if)#shutdown
*Dec 22 07:38:27.505: %LINK-5-CHANGED: Interface GigabitEthernet0/1, changed state to administratively down
*Dec 22 07:38:27.505: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to down
R-OPB(config-if)#end
*Dec 22 07:38:27.505: %SYS-5-CONFIG_I: Configured from console by console
```

```fortios
FGT-SD # diagnose sys sdwan service4 2
Service(2): Address Mode(IPV4) flags=0x4200 use-shortcut-sla use-shortcut
 Tie break: cfg
 Shortcut priority: 2
  Gen(1), TOS(0x0/0x0), Protocol(0): src(1->65535):dst(1->65535), Mode(manual)
  Members(2):
    1: Seq_num(2 port4 SDWAN-INTERNET), dead
    2: Seq_num(1 port1 SDWAN-INTERNET), alive, selected
  Src address(1):
	192.168.40.0-192.168.40.255
  Dst address(1):
	100.64.0.11-100.64.0.11
```

`port4` est `dead`, `port1` est `selected`. La sauvegarde continue :

```console
root@pc-sd:~# ping -c 2 100.64.0.11
PING 100.64.0.11 (100.64.0.11) 56(84) bytes of data.
64 bytes from 100.64.0.11: icmp_seq=1 ttl=62 time=0.007 ms
64 bytes from 100.64.0.11: icmp_seq=2 ttl=62 time=0.007 ms

--- 100.64.0.11 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.007/0.007/0.007/0.000 ms
root@pc-sd:~# traceroute -n -I -m 4 100.64.0.11
traceroute to 100.64.0.11 (100.64.0.11), 4 hops max, 60 byte packets
 1  192.168.40.1  0.002 ms  0.002 ms  0.002 ms
 2  198.18.1.1  0.003 ms  0.003 ms  0.003 ms
 3  100.64.0.11  0.007 ms  0.007 ms  0.007 ms
```

On rebranche avant de partir :

```ios
R-OPB#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-OPB(config)#interface GigabitEthernet0/1
R-OPB(config-if)#no shutdown
*Dec 22 07:38:58.505: %LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to up
*Dec 22 07:38:58.505: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to up
R-OPB(config-if)#end
*Dec 22 07:38:58.505: %SYS-5-CONFIG_I: Configured from console by console
```

::: warning
Une règle qui n'aurait listé qu'**un seul** membre (`set priority-members 2`) n'aurait pas eu de second choix à proposer. Quand vous écrivez une préférence, écrivez aussi le plan B.
:::

### Mission 3 : prouver le cluster

Qui est le primaire en ce moment ?

```fortios
FGT-A # get system ha status
HA Health Status: OK
Model: FortiGate-VM64-KVM
Mode: HA A-P
[... 32 lignes omises ...]
Primary     : FGT-A           , FGVMEV0000278553, HA cluster index = 1
Secondary   : FGT-B           , FGVMEV0000278554, HA cluster index = 0
number of vcluster: 1
vcluster 1: work 169.254.0.2
Primary: FGVMEV0000278553, HA operating index = 0
Secondary: FGVMEV0000278554, HA operating index = 1
```

`FGT-A`. Faisons-y un changement, utile de surcroît : une politique qui **journalise** les tentatives de la DMZ vers le LAN (elles sont déjà refusées, mais en silence).

```fortios
FGT-A # config firewall policy
FGT-A (policy) # edit 2
new entry '2' added
FGT-A (2) # set name "DMZ-vers-LAN-interdit"
FGT-A (2) # set srcintf "port2"
FGT-A (2) # set dstintf "port1"
FGT-A (2) # set srcaddr "all"
FGT-A (2) # set dstaddr "all"
FGT-A (2) # set service "ALL"
FGT-A (2) # set schedule "always"
FGT-A (2) # set action deny
FGT-A (2) # set logtraffic all
FGT-A (2) # next
FGT-A (policy) # end
```

Et posons la question à l'autre membre, sans rien y avoir tapé :

```fortios
FGT-B # show firewall policy 2
config firewall policy
    edit 2
        set name "DMZ-vers-LAN-interdit"
        set uuid 45595691-89ee-97dd-1dc5-4ed4f70ef0b3
        set srcintf "port2"
        set dstintf "port1"
        set srcaddr "all"
        set dstaddr "all"
        set schedule "always"
        set service "ALL"
        set logtraffic all
    next
end
```

La politique y est, à l'identique. Pour une preuve qui tient en une ligne, les **sommes de contrôle** :

```fortios
FGT-B # diagnose sys ha checksum cluster
================== FGVMEV0000278553 ==================
is_manage_primary()=1, is_root_primary()=1
debugzone
global: 14de396b
root: 14de396b
all: 14de396b
checksum
global: 14de396b
root: 14de396b
all: 14de396b
================== FGVMEV0000278554 ==================
is_manage_primary()=0, is_root_primary()=0
debugzone
global: 14de396b
root: 14de396b
all: 14de396b
checksum
global: 14de396b
root: 14de396b
all: 14de396b
```

Les deux membres donnent la même valeur : leurs configurations sont identiques, ligne à ligne. C'est la meilleure capture à joindre à un dossier d'audit.

Reste à faire de `FGT-B` le primaire habituel. Il faut deux choses : une priorité plus haute, et `override`, sans quoi l'ancienneté passe avant la priorité (chapitre 20).

```fortios
FGT-B # config system ha
FGT-B (ha) # set override enable
FGT-B (ha) # set priority 250
FGT-B (ha) # end
```

```fortios
FGT-B # get system ha status
HA Health Status: OK
Model: FortiGate-VM64-KVM
Mode: HA A-P
[... 6 lignes omises ...]
    <2026/12/22 08:39:38> FGVMEV0000278554 is selected as the primary because its override priority is larger than peer member FGVMEV0000278553.
[... 24 lignes omises ...]
Primary     : FGT-B           , FGVMEV0000278554, HA cluster index = 0
Secondary   : FGT-A           , FGVMEV0000278553, HA cluster index = 1
number of vcluster: 1
vcluster 1: work 169.254.0.1
Primary: FGVMEV0000278554, HA operating index = 0
Secondary: FGVMEV0000278553, HA operating index = 1
```

La raison est écrite noir sur blanc : `its override priority is larger`. Et les utilisateurs ?

```console
root@pc-ha:~# ping -c 2 192.168.20.10
PING 192.168.20.10 (192.168.20.10) 56(84) bytes of data.
64 bytes from 192.168.20.10: icmp_seq=1 ttl=63 time=0.008 ms
64 bytes from 192.168.20.10: icmp_seq=2 ttl=63 time=0.007 ms

--- 192.168.20.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.007/0.007/0.008/0.000 ms
```

Ils n'ont rien vu.

::: info
La **priorité** et l'`override` font partie des rares réglages qui ne se synchronisent **pas** entre les membres, comme le nom de la machine : chacun a sa priorité, c'est tout l'intérêt. Voilà pourquoi nous l'avons modifiée directement sur `FGT-B`.
:::

### Pour aller plus loin

- Mission 1 : et si le collègue avait plutôt mis `wan1` dans la mauvaise aire ? Essayez avec `edit 1.1.1.1` : que montre `get router info ospf neighbor` ?
- Mission 2 : ajoutez une règle pour que la sauvegarde ne prenne le lien A **que** s'il respecte le SLA.
- Mission 3 : supprimez, sur le canevas, le câble LAN de `FGT-B`. Sa priorité de 250 lui permet-elle de rester primaire ?

Les points de contrôle `17-tp5-ospf.json`, `18-tp5-sdwan.json` et `19-tp5-ha.json` contiennent les corrections.

::: summary
- On diagnostique OSPF dans l'ordre : route, voisin, puis configuration ; une interface **passive** ne forme jamais d'adjacence.
- Les règles SD-WAN se lisent **de haut en bas** ; on déplace une règle avec `move`, et on lui donne toujours un second membre.
- `diagnose sys ha checksum cluster` prouve en une capture que deux membres ont la même configuration.
- Une réparation n'est finie que lorsqu'on a rejoué le test qui échouait.
:::
