## La haute disponibilité : un second pare-feu en réserve

Deux liens Internet protègent d'une panne d'opérateur. Mais que se passe-t-il si c'est **le pare-feu lui-même** qui tombe ? Une alimentation qui grille, un disque qui lâche, une mise à jour qui tourne mal : le pare-feu est un **point unique de défaillance**. Tout le trafic de l'agence passe par lui ; s'il s'arrête, tout s'arrête.

La solution classique : en acheter **deux**, identiques, et les faire fonctionner en **cluster**. Si l'un tombe, l'autre prend le relais, en quelques secondes, sans que les utilisateurs touchent à quoi que ce soit. Chez Fortinet, ce mécanisme s'appelle **FGCP** (*FortiGate Clustering Protocol*), ou simplement **HA** (*High Availability*).

### Le principe

Les deux FortiGate sont reliés entre eux par un câble dédié, le **lien de battement de cœur** (*heartbeat*), sur lequel ils s'échangent en permanence : « je suis vivant », « voici ma configuration », « voici mes sessions en cours ».

Dans le mode que nous utilisons, **actif-passif** (`a-p`) :

- un membre est **primaire** (*primary*) : il traite **tout** le trafic ;
- l'autre est **secondaire** : il surveille, reçoit la configuration et la table des sessions, et ne fait rien d'autre ;
- si le primaire disparaît, le secondaire devient primaire : c'est la **bascule** (*failover*).

Vu de l'extérieur, les deux ne font qu'un : ils partagent les mêmes adresses. Les postes continuent de viser `192.168.10.1`, qui répond désormais depuis l'autre boîtier.

::: info
Il existe aussi un mode **actif-actif**, où les deux membres se répartissent la charge, mais il est plus délicat à comprendre et à dépanner. Pour une agence, actif-passif est presque toujours le bon choix.
:::

### Notre cluster

Troisième laboratoire de cette partie : `07-ha-depart.json`. Deux FortiGate, `FGT-A` et `FGT-B`, reliés entre eux **deux fois** (`port5` et `port6`, pour que le battement de cœur survive à la panne d'un câble) et reliés chacun au commutateur du LAN et à celui de la DMZ. Un poste `PC-HA` côté LAN, un serveur `SRV-HA` côté DMZ.

Pour qu'une bascule ait un sens, **les deux membres doivent avoir exactement la même configuration**. On commence donc par préparer les deux de la même façon : mêmes adresses, même politique.

```fortios
FGT-A # config system global
FGT-A (global) # set hostname FGT-A
FGT-A (global) # end
FGT-A # config system interface
FGT-A (interface) # edit "port1"
FGT-A (port1) # set alias "LAN"
FGT-A (port1) # set mode static
FGT-A (port1) # set ip 192.168.10.1 255.255.255.0
FGT-A (port1) # set allowaccess ping
FGT-A (port1) # next
FGT-A (interface) # edit "port2"
FGT-A (port2) # set alias "DMZ"
FGT-A (port2) # set mode static
FGT-A (port2) # set ip 192.168.20.1 255.255.255.0
FGT-A (port2) # set allowaccess ping
FGT-A (port2) # next
FGT-A (interface) # end
FGT-A # config firewall policy
FGT-A (policy) # edit 1
new entry '1' added
FGT-A (1) # set name "LAN-vers-DMZ"
FGT-A (1) # set srcintf "port1"
FGT-A (1) # set dstintf "port2"
FGT-A (1) # set srcaddr "all"
FGT-A (1) # set dstaddr "all"
FGT-A (1) # set service "ALL"
FGT-A (1) # set action accept
FGT-A (1) # set schedule "always"
FGT-A (1) # next
FGT-A (policy) # end
```

```fortios
FGT-B # config system global
FGT-B (global) # set hostname FGT-B
FGT-B (global) # end
FGT-B # config system interface
FGT-B (interface) # edit "port1"
FGT-B (port1) # set alias "LAN"
FGT-B (port1) # set mode static
FGT-B (port1) # set ip 192.168.10.1 255.255.255.0
FGT-B (port1) # set allowaccess ping
FGT-B (port1) # next
FGT-B (interface) # edit "port2"
FGT-B (port2) # set alias "DMZ"
FGT-B (port2) # set mode static
FGT-B (port2) # set ip 192.168.20.1 255.255.255.0
FGT-B (port2) # set allowaccess ping
FGT-B (port2) # next
FGT-B (interface) # end
FGT-B # config firewall policy
FGT-B (policy) # edit 1
new entry '1' added
FGT-B (1) # set name "LAN-vers-DMZ"
FGT-B (1) # set srcintf "port1"
FGT-B (1) # set dstintf "port2"
FGT-B (1) # set srcaddr "all"
FGT-B (1) # set dstaddr "all"
FGT-B (1) # set service "ALL"
FGT-B (1) # set action accept
FGT-B (1) # set schedule "always"
FGT-B (1) # next
FGT-B (policy) # end
```

::: warning
En production, vous ne configurez pas deux fois : une fois le cluster formé, tout ce que vous tapez sur le primaire est **copié automatiquement** sur le secondaire. Ici, nous préparons les deux à la main pour avoir un point de départ simple ; on parle de configuration « avant cluster ».
:::

### Former le cluster

La configuration HA est la même des deux côtés, **à une exception près** : la **priorité**. Le membre qui a la priorité la plus élevée sera le primaire. Voici le primaire désigné, `FGT-A` :

```fortios
FGT-A # config system ha
FGT-A (ha) # set group-name "CLUSTER-BRUMEVENT"
FGT-A (ha) # set mode a-p
FGT-A (ha) # set password "HAdeBrumevent2026!"
FGT-A (ha) # set hbdev "port5" 50 "port6" 100
FGT-A (ha) # set session-pickup enable
FGT-A (ha) # set priority 200
FGT-A (ha) # set override disable
FGT-A (ha) # set monitor "port1" "port2"
FGT-A (ha) # end
FGT-A # show system ha
config system ha
    set group-name "CLUSTER-BRUMEVENT"
    set mode a-p
    set password ENC Di4WESs9JkAWHwgbGFNEV1IMc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11
    set hbdev "port5" 50 "port6" 100
    set override disable
    set priority 200
    set session-pickup enable
    set monitor "port1" "port2"
end
```

Reprenons les paramètres :

- `group-name` et `password` : le nom du cluster et un secret, **identiques** des deux côtés. Deux FortiGate ne forment un cluster que s'ils partagent les deux ;
- `mode a-p` : actif-passif ;
- `hbdev "port5" 50 "port6" 100` : les interfaces de battement de cœur, avec leur priorité (celle qui a la plus forte priorité est utilisée en premier) ;
- `session-pickup enable` : le secondaire reçoit la **table des sessions** ; après une bascule, les connexions TCP en cours **continuent** au lieu de repartir de zéro (l'UDP et l'ICMP ne sont copiés que si l'on ajoute `set session-pickup-connectionless enable`) ;
- `priority 200` : plus la valeur est haute, plus le membre est susceptible d'être primaire ;
- `override disable` : voir plus bas ;
- `monitor "port1" "port2"` : les interfaces **surveillées**. Si l'une d'elles tombe sur le primaire, il cède sa place, même s'il fonctionne encore par ailleurs : un pare-feu dont l'interface LAN est morte est inutile.

Le secondaire, `FGT-B`, reçoit la même chose avec une priorité plus basse :

```fortios
FGT-B # config system ha
FGT-B (ha) # set group-name "CLUSTER-BRUMEVENT"
FGT-B (ha) # set mode a-p
FGT-B (ha) # set password "HAdeBrumevent2026!"
FGT-B (ha) # set hbdev "port5" 50 "port6" 100
FGT-B (ha) # set session-pickup enable
FGT-B (ha) # set priority 100
FGT-B (ha) # set override disable
FGT-B (ha) # set monitor "port1" "port2"
FGT-B (ha) # end
FGT-B # show system ha
config system ha
    set group-name "CLUSTER-BRUMEVENT"
    set mode a-p
    set password ENC Di4WESs9JkAWHwgbGFNEV1IMc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11
    set hbdev "port5" 50 "port6" 100
    set override disable
    set priority 100
    set session-pickup enable
    set monitor "port1" "port2"
end
```

### Vérifier l'état du cluster

Après quelques battements de cœur, le cluster est formé. La commande à connaître par cœur :

```fortios
FGT-A # get system ha status
HA Health Status: OK
Model: FortiGate-VM64-KVM
Mode: HA A-P
Group Name: CLUSTER-BRUMEVENT
Group ID: 0
Debug: 0
Cluster Uptime: 0 days 0h:0m:20s
Cluster state change time: 2026-12-22 08:34:03
Primary selected using:
    <2026/12/22 08:34:03> FGVMEV0000278553 is selected as the primary because its override priority is larger than peer member FGVMEV0000278554.
ses_pickup: enable, ses_pickup_delay=disable
override: disable
Configuration Status:
    FGVMEV0000278553(updated 0 seconds ago): in-sync
    FGVMEV0000278554(updated 0 seconds ago): in-sync
System Usage stats:
    FGVMEV0000278553(updated 0 seconds ago):
        sessions=0, average-cpu-user/nice/system/idle=0%/0%/0%/100%, memory=17%
    FGVMEV0000278554(updated 0 seconds ago):
        sessions=0, average-cpu-user/nice/system/idle=0%/0%/0%/100%, memory=17%
HBDEV stats:
    FGVMEV0000278553(updated 0 seconds ago):
        port5: physical/1000auto, up, rx-bytes/packets/dropped/errors=6400/100/0/0, tx=6464/101/0/0
        port6: physical/1000auto, up, rx-bytes/packets/dropped/errors=6400/100/0/0, tx=6464/101/0/0
    FGVMEV0000278554(updated 0 seconds ago):
        port5: physical/1000auto, up, rx-bytes/packets/dropped/errors=6464/101/0/0, tx=6336/99/0/0
        port6: physical/1000auto, up, rx-bytes/packets/dropped/errors=6464/101/0/0, tx=6336/99/0/0
MONDEV stats:
    FGVMEV0000278553(updated 0 seconds ago):
        port1: physical/1000auto, up, rx-bytes/packets/dropped/errors=478/6/0/0, tx=192/3/0/0
        port2: physical/1000auto, up, rx-bytes/packets/dropped/errors=478/6/0/0, tx=192/3/0/0
    FGVMEV0000278554(updated 0 seconds ago):
        port1: physical/1000auto, up, rx-bytes/packets/dropped/errors=330/5/0/0, tx=0/0/0/0
        port2: physical/1000auto, up, rx-bytes/packets/dropped/errors=330/5/0/0, tx=0/0/0/0
Primary     : FGT-A           , FGVMEV0000278553, HA cluster index = 1
Secondary   : FGT-B           , FGVMEV0000278554, HA cluster index = 0
number of vcluster: 1
vcluster 1: work 169.254.0.2
Primary: FGVMEV0000278553, HA operating index = 0
Secondary: FGVMEV0000278554, HA operating index = 1
```

Lisez-la comme un bulletin de santé :

- `HA Health Status: OK` : tout va bien ;
- `Primary selected using` : la **raison** pour laquelle ce membre est primaire. Ici, sa priorité est supérieure à celle du pair ;
- `Configuration Status` : `in-sync` pour les deux membres : leurs configurations sont identiques. Un membre `out-of-sync` ne reprendrait pas correctement le trafic : c'est la première chose à vérifier ;
- `HBDEV stats` : l'état et les compteurs des liens de battement de cœur ;
- `Primary` et `Secondary` : qui fait quoi. Les deux membres sont identifiés par leur nom et par leur **numéro de série** ;
- `vcluster 1: work` : le membre que vous interrogez travaille. Sur le secondaire, vous liriez `standby`.

::: remember
Le premier réflexe en cas de doute sur un cluster : `get system ha status`, et vérifier que les deux membres sont présents et **in-sync**.
:::

Une autre vérification : la somme de contrôle de la configuration de chaque membre doit être la même.

```fortios
FGT-A # diagnose sys ha checksum cluster
================== FGVMEV0000278553 ==================
is_manage_primary()=1, is_root_primary()=1
debugzone
global: c20a41c5
root: c20a41c5
all: c20a41c5
checksum
global: c20a41c5
root: c20a41c5
all: c20a41c5
================== FGVMEV0000278554 ==================
is_manage_primary()=0, is_root_primary()=0
debugzone
global: c20a41c5
root: c20a41c5
all: c20a41c5
checksum
global: c20a41c5
root: c20a41c5
all: c20a41c5
```

Et le trafic passe, bien sûr, par le primaire :

```console
root@pc-ha:~# ping -c 2 192.168.20.10
PING 192.168.20.10 (192.168.20.10) 56(84) bytes of data.
64 bytes from 192.168.20.10: icmp_seq=1 ttl=63 time=0.007 ms
64 bytes from 192.168.20.10: icmp_seq=2 ttl=63 time=0.007 ms

--- 192.168.20.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.007/0.007/0.007/0.000 ms
```

### La bascule

Provoquons maintenant un changement de primaire. En production, on le fait lors d'une intervention planifiée (par exemple pour mettre à jour le premier membre), ou subitement en cas de panne. La commande suivante force le primaire à céder sa place. Le FortiGate vous prévient et demande une confirmation :

```fortios
FGT-A # execute ha failover set 1
Caution: This command will trigger an HA failover.
It is intended for testing purposes.
Do you want to continue? (y/n)
y
```

Interrogeons l'état, cette fois depuis l'autre membre :

```fortios
FGT-B # get system ha status
HA Health Status: OK
Model: FortiGate-VM64-KVM
Mode: HA A-P
[... 6 lignes omises ...]
    <2026/12/22 08:34:44> FGVMEV0000278554 is selected as the primary because EXE_FAIL_OVER flag is set on peer member FGVMEV0000278553.
[... 24 lignes omises ...]
Primary     : FGT-B           , FGVMEV0000278554, HA cluster index = 0
Secondary   : FGT-A           , FGVMEV0000278553, HA cluster index = 1
number of vcluster: 1
vcluster 1: work 169.254.0.1
Primary: FGVMEV0000278554, HA operating index = 0
Secondary: FGVMEV0000278553, HA operating index = 1
```

`Primary     : FGT-B` : les rôles sont échangés. La première ligne sous `Primary selected using` donne la raison : le drapeau `EXE_FAIL_OVER` est levé sur l'autre membre, autrement dit quelqu'un a forcé la bascule à la main. Et surtout, pour l'utilisateur, **rien n'a changé** :

```console
root@pc-ha:~# ping -c 2 192.168.20.10
PING 192.168.20.10 (192.168.20.10) 56(84) bytes of data.
64 bytes from 192.168.20.10: icmp_seq=1 ttl=63 time=0.007 ms
64 bytes from 192.168.20.10: icmp_seq=2 ttl=63 time=0.007 ms

--- 192.168.20.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.007/0.007/0.007/0.000 ms
```

Attention, l'ordre que vous venez de donner **reste en vigueur**. `FGT-A` est désormais écarté du rôle de primaire, quoi qu'il arrive, jusqu'à ce que vous disiez le contraire. On le vérifie :

```fortios
FGT-A # execute ha failover status
failover status: set
```

Et on l'annule, sur le membre où l'on avait donné l'ordre :

```fortios
FGT-A # execute ha failover unset 1
Caution: This command may trigger an HA failover.
It is intended for testing purposes.
Do you want to continue? (y/n)
y
FGT-A # execute ha failover status
failover status: unset
```

Le message vous avait prévenu : « cette commande **peut** déclencher une bascule ». Le drapeau baissé, les deux membres sont de nouveau départagés par les critères ordinaires. Regardons :

```fortios
FGT-A # get system ha status | grep Primary
Primary selected using:
Primary     : FGT-A           , FGVMEV0000278553, HA cluster index = 1
Primary: FGVMEV0000278553, HA operating index = 0
```

`FGT-A` a repris la main. Vous allez comprendre pourquoi dans un instant.

::: warning
Oublier `unset` après un test est une erreur classique, et elle ne se voit pas : le cluster fonctionne, `HA Health Status` affiche `OK`. Mais le jour où `FGT-B` perd son interface LAN, `FGT-A` ne reprend pas la main, alors que c'est précisément pour cela qu'on l'a acheté. Terminez toujours un test de bascule par `execute ha failover status`.
:::

### `override` : qui reprend la main au retour ?

Une question reste : quand le premier membre revient après une panne, doit-il **reprendre** son rôle de primaire parce que sa priorité est supérieure ?

- avec `override disable` (le défaut, et notre choix), l'**ancienneté** de fonctionnement passe avant la priorité : le membre qui redémarre est le plus jeune, donc il **reste secondaire**. On évite ainsi une seconde coupure pour rien ;
- avec `override enable`, la **priorité** l'emporte : le membre de priorité maximale redevient primaire dès qu'il revient, au prix d'une seconde bascule.

Il y a un piège, et vous venez de marcher dessus. L'ancienneté ne compte que si l'écart dépasse **cinq minutes** ; en dessous, FortiOS considère que les deux membres ont le même âge, et passe au critère suivant : la priorité. Dans notre laboratoire, les deux boîtiers ont démarré ensemble. `FGT-A` et ses 200 points ont donc gagné.

La conséquence est très concrète : si votre primaire redémarre alors que son pair ne tourne que depuis trois minutes, il reprendra la main **malgré** `override disable`. Ce n'est pas une panne, c'est la règle. La marge se règle avec `set ha-uptime-diff-margin` (300 secondes par défaut) ; on ne la diminue que pour des essais.

::: warning
Une bascule n'est jamais complètement invisible : certaines connexions sensibles (VPN, sessions qui ne sont pas reprises) peuvent être coupées. On teste donc régulièrement la bascule, hors heures ouvrées, pour savoir à l'avance ce qui se passe réellement.
:::

### Et les routes apprises ?

Reste une question que notre petit cluster n'a pas posée. Le secondaire reçoit la configuration, donc les routes **statiques**, et il reçoit les sessions. Mais au chapitre du routage dynamique, nous avons vu des routes que personne ne tape : celles qu'**OSPF** apprend en discutant avec ses voisins. Au moment de la bascule, le secondaire n'a jamais parlé à personne. Que sait-il des routes de la région ?

Ouvrez le laboratoire `28-ha-routage-depart.json`. Le cluster est **déjà formé** (`FGT-A` primaire, `FGT-B` secondaire, `override disable`, et une marge d'ancienneté ramenée à 10 secondes pour ne pas attendre entre deux pannes), et un routeur `R-REGION` remplace la DMZ : derrière lui, le réseau `10.80.0.0/24` et son serveur `SRV-REGION`. Le routeur parle OSPF, les FortiGate pas encore.

On configure donc OSPF. Une seule fois, sur le primaire :

```fortios
FGT-A # config router ospf
FGT-A (ospf) # set router-id 10.255.80.2
FGT-A (ospf) # config area
FGT-A (area) # edit 0.0.0.0
new entry '0.0.0.0' added
FGT-A (0.0.0.0) # next
FGT-A (area) # end
FGT-A (ospf) # config network
FGT-A (network) # edit 1
new entry '1' added
FGT-A (1) # set prefix 10.80.1.0 255.255.255.0
FGT-A (1) # next
FGT-A (network) # edit 2
new entry '2' added
FGT-A (2) # set prefix 192.168.10.0 255.255.255.0
FGT-A (2) # next
FGT-A (network) # end
FGT-A (ospf) # set passive-interface "port1"
FGT-A (ospf) # end
```

Une minute plus tard, le primaire a son voisin et sa route :

```fortios
FGT-A # get router info ospf neighbor
OSPF process 0, VRF 0:
Neighbor ID     Pri   State           Dead Time   Address         Interface
10.255.80.1       1   Full/DR         00:00:40    10.80.1.2       port2
FGT-A # get router info routing-table ospf
Routing table for VRF=0

O       10.80.0.0/24 [110/2] via 10.80.1.2, port2, 00:00:39, [1/0]
```

Passons sur le secondaire :

```fortios
FGT-B # show router ospf | grep router-id
    set router-id 10.255.80.2
FGT-B # get router info ospf neighbor
OSPF process 0, VRF 0:
Neighbor ID     Pri   State           Dead Time   Address         Interface
FGT-B # get router info routing-table ospf
No route available
```

Tout le problème tient dans ces quelques lignes. La **configuration** OSPF est bien arrivée. Mais il n'y a **aucun voisin**, et **aucune route** apprise : dans un cluster actif-passif, OSPF ne tourne que sur le primaire. C'est logique : vus de l'extérieur, les deux boîtiers ne font qu'un, et `R-REGION` ne doit voir qu'un seul voisin.

Si le secondaire devait refaire connaissance avec le routeur avant de savoir où envoyer les paquets, chaque bascule coûterait de longues secondes. Alors Fortinet triche un peu. Regardez une autre table du même secondaire :

```fortios
FGT-B # get router info kernel
tab=254 vf=0 scope=253 type=1 proto=2 prio=0 0.0.0.0/0->192.168.10.0/24 pref=192.168.10.1 gwy=0.0.0.0 dev=1(port1)
tab=254 vf=0 scope=253 type=1 proto=2 prio=0 0.0.0.0/0->10.80.1.0/24 pref=10.80.1.1 gwy=0.0.0.0 dev=2(port2)
tab=254 vf=0 scope=0 type=1 proto=14 prio=1 0.0.0.0/0->10.80.0.0/24 pref=0.0.0.0 gwy=10.80.1.2 dev=2(port2)
```

La dernière ligne est la route de la région. Le FortiGate tient en effet **deux** tables :

- la **table de routage**, celle de `get router info routing-table`, où les protocoles proposent leurs routes ;
- la **table du noyau** (*kernel*), celle de `get router info kernel`, que le boîtier consulte pour chaque paquet. C'est elle, et elle seule, que le primaire **copie** au secondaire.

::: remember
Sur un secondaire, une table de routage sans OSPF est **normale**. Pour savoir s'il est prêt à prendre la main, on lit `get router info kernel`.
:::

### Une vraie panne, chronomètre en main

Tout à l'heure, nous avions *demandé* la bascule. Cette fois, coupons le courant. D'abord, un ping de contrôle :

```console
root@pc-ha:~# ping -c 2 10.80.0.10
PING 10.80.0.10 (10.80.0.10) 56(84) bytes of data.
64 bytes from 10.80.0.10: icmp_seq=1 ttl=62 time=0.009 ms
64 bytes from 10.80.0.10: icmp_seq=2 ttl=62 time=0.009 ms

--- 10.80.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.009/0.009/0.009/0.000 ms
```

Préparez la commande suivante dans le terminal de `PC-HA`, sélectionnez `FGT-A` sur le plan, éteignez-le avec le bouton d'alimentation qui apparaît sous lui, et lancez-la **aussitôt**. Le ping envoie un paquet par seconde ; `tail` ne garde que le bilan :

```console
root@pc-ha:~# ping -c 60 10.80.0.10 | tail -n 3
--- 10.80.0.10 ping statistics ---
60 packets transmitted, 37 received, 38.3333% packet loss, time 59000ms
rtt min/avg/max/mdev = 0.009/0.009/0.009/0.000 ms
```

Aïe. Plus de vingt secondes de coupure, alors que `FGT-B` avait la route ! Il y a deux coupables, qui se suivent.

**Le premier est chez nous.** Les routes copiées sont un prêt, pas un cadeau : le nouveau primaire ne les garde que pendant `route-ttl`, **10 secondes** par défaut, le temps qu'OSPF les réapprenne. Or refaire un voisinage OSPF demande souvent plus de temps que cela.

**Le second est en face.** `R-REGION` voit son voisin redémarrer de zéro. Il fait ce que tout routeur ferait : il le déclare perdu et **retire** la route vers `192.168.10.0`. Même si nos paquets partaient encore, les réponses ne sauraient plus revenir.

Puis tout rentre dans l'ordre : le voisin est de nouveau là, et l'**âge** de la route (la durée après l'adresse du voisin) avoue qu'elle vient d'être réapprise.

```ios
R-REGION>show ip ospf neighbor
Neighbor ID     Pri   State           Dead Time   Address         Interface
10.255.80.2       1   FULL/BDR        00:00:32    10.80.1.1       GigabitEthernet0/0
R-REGION>show ip route ospf | include 192.168
O     192.168.10.0/24 [110/2] via 10.80.1.1, 00:00:44, GigabitEthernet0/0
```

### Redémarrer en douceur

Un remède pour chaque coupable :

- `set route-ttl 60`, dans `config system ha` : le nouveau primaire garde les routes prêtées une minute ;
- `set restart-mode graceful-restart`, dans `config router ospf` : en prenant la main, il **prévient** ses voisins. « Je redémarre, mais je sais toujours où envoyer vos paquets : gardez mes routes. » C'est le **redémarrage en douceur** (*graceful restart*), une norme : la RFC 3623.

`FGT-B` est primaire, c'est donc sur lui qu'on tape. Rallumez d'abord `FGT-A`, avec le même bouton :

```fortios
FGT-B # config router ospf
FGT-B (ospf) # set restart-mode graceful-restart
FGT-B (ospf) # end
FGT-B # config system ha
FGT-B (ha) # set route-ttl 60
FGT-B (ha) # end
```

Et sur l'autre membre, une fois revenu :

```fortios
FGT-A # config system ha
FGT-A (ha) # set route-ttl 60
FGT-A (ha) # end
FGT-A # show router ospf | grep restart-mode
    set restart-mode graceful-restart
```

Remarquez la différence : `restart-mode` est arrivé tout seul, car il fait partie de la configuration partagée. Le bloc `config system ha`, lui, décrit **chaque membre** (la priorité, par exemple, y est volontairement différente). Dans notre laboratoire il n'est pas copié : on tape `route-ttl` des deux côtés.

Où en est le cluster ?

```fortios
FGT-B # get system ha status | grep in-sync
    FGVMEV0000278554(updated 0 seconds ago): in-sync
    FGVMEV0000278553(updated 0 seconds ago): in-sync
FGT-B # get system ha status | grep Primary
Primary selected using:
Primary     : FGT-B           , FGVMEV0000278554, HA cluster index = 0
Primary: FGVMEV0000278554, HA operating index = 0
```

`FGT-A` est revenu, et il est resté **secondaire** malgré sa priorité de 200 : `FGT-B` est maintenant l'aîné, et `override disable` fait passer l'âge d'abord.

Encore une chose : une demande de douceur ne vaut que si le voisin l'**accepte**. On dit qu'il joue le rôle d'**assistant** (*helper*). Sur un routeur Cisco, c'est le cas sans rien configurer :

```ios
R-REGION>show ip ospf nsf
Routing Process "ospf 1"
 IETF NSF helper support enabled
 Cisco NSF helper support enabled
 OSPF restart state is NO_RESTART
```

La ligne qui nous intéresse est `IETF NSF helper support enabled`. *NSF* (*Non-Stop Forwarding*) est le nom que Cisco donne au mécanisme, et la variante « IETF » est celle de la norme, donc celle de Fortinet.

### La même panne, deuxième prise

C'est `FGT-B` qui travaille : c'est lui qu'on éteint. Même geste, même commande.

```console
root@pc-ha:~# ping -c 60 10.80.0.10 | tail -n 3
--- 10.80.0.10 ping statistics ---
60 packets transmitted, 58 received, 3.33333% packet loss, time 59000ms
rtt min/avg/max/mdev = 0.009/0.009/0.009/0.000 ms
```

De vingt-trois paquets perdus à **deux**. Ces deux-là sont incompressibles avec nos réglages : c'est le temps que met `FGT-A` à constater le silence de son pair (6 battements manqués, à 200 millisecondes l'un).

Et le routeur d'en face ? Rallumez `FGT-B`, puis posez-lui la question :

```ios
R-REGION>show ip route ospf | include 192.168
O     192.168.10.0/24 [110/2] via 10.80.1.1, 00:02:43, GigabitEthernet0/0
```

L'âge de la route n'est **pas reparti de zéro** : elle était là avant la panne, et elle n'a jamais été retirée. `R-REGION` a couvert son voisin pendant tout le redémarrage.

Dernière vérification, sur `FGT-A` redevenu primaire :

```fortios
FGT-A # get system ha status | grep in-sync
    FGVMEV0000278553(updated 0 seconds ago): in-sync
    FGVMEV0000278554(updated 0 seconds ago): in-sync
FGT-A # get system ha status | grep Primary
Primary selected using:
Primary     : FGT-A           , FGVMEV0000278553, HA cluster index = 1
Primary: FGVMEV0000278553, HA operating index = 0
FGT-A # get router info routing-table ospf
Routing table for VRF=0

O       10.80.0.0/24 [110/2] via 10.80.1.2, port2, 00:01:49, [1/0]
```

Deux membres `in-sync`, et une route réapprise dans les règles : le prêt est remboursé.

::: warning
Le redémarrage en douceur suppose que le chemin **existe encore**. Si le réseau change pendant qu'un voisin nous couvre, il continuera quelques instants d'envoyer du trafic vers une route périmée. C'est pourquoi un assistant qui voit la topologie changer met fin à la faveur et recalcule tout, et pourquoi on ne règle pas `route-ttl` sur une heure « pour être tranquille ».
:::

### Ce que l'auditeur veut voir

Un cluster HA est un **contrôle de continuité d'activité**. L'auditeur vérifie que le cluster est sain (`in-sync`, deux membres), que les liens de battement de cœur sont redondants, que les interfaces critiques sont **surveillées**, que la bascule a été **testée** et la date du dernier test documentée, et que les deux membres ont la même version de FortiOS.

Si le pare-feu fait du routage dynamique, il ajoute deux questions : `get router info kernel` donne-t-il les mêmes routes sur les **deux** membres ? Et le compte rendu du test indique-t-il une **durée de coupure mesurée**, à comparer à celle que l'activité accepte ? « La bascule fonctionne » n'est pas une mesure ; « deux secondes, ping à l'appui » en est une.

À ce stade, le premier laboratoire est dans l'état du point de contrôle `07-ha.json`, et celui du routage dans l'état de `29-ha-routage.json`.

### Exercices

1. Les deux câbles de battement de cœur sont débranchés par erreur. Que fait chaque FortiGate ? Comment appelle-t-on cette situation, et comment s'en protège-t-on ?
2. Vous modifiez une politique sur le membre secondaire. Bonne idée ?
3. Votre cluster protège des pannes de matériel. Citez deux sinistres dont il ne protège pas.
4. Dans le laboratoire `29-ha-routage.json`, un collègue garde `route-ttl 60` mais supprime `restart-mode` (`unset restart-mode`), « puisque les routes sont prêtées une minute ». Éteignez le primaire et observez un `ping -c 40 10.80.0.10`. Pourquoi la coupure arrive-t-elle en **deux fois** ?

::: summary
- Un **cluster HA** (FGCP) fait fonctionner deux FortiGate comme un seul ; en **actif-passif**, le primaire traite le trafic et le secondaire est en réserve.
- Les membres partagent un **nom de groupe** et un **mot de passe**, échangent un **battement de cœur** sur des liens dédiés, et synchronisent configuration et sessions.
- La **priorité** désigne le primaire ; `monitor` déclenche une bascule quand une interface critique tombe ; `override` décide qui reprend la main au retour.
- Sans `override`, l'ancienneté passe avant la priorité, mais seulement au-delà de **cinq minutes** d'écart.
- OSPF ne tourne que sur le primaire ; le secondaire reçoit une copie de la **table du noyau** (`get router info kernel`), que le nouveau primaire garde pendant `route-ttl`.
- `restart-mode graceful-restart` demande aux voisins de **conserver nos routes** pendant la bascule : la coupure passe de plus de vingt secondes à deux.
- `get system ha status` donne la santé du cluster : membres, raison de l'élection, `in-sync`, liens de battement de cœur.
- Une bascule se teste, et se documente.
:::
