## BGP : parler avec deux opérateurs

Le siège a deux opérateurs, et la banque possède désormais son propre bloc d'adresses : `203.0.113.0/24`. Elle ne dépend plus des adresses qu'un opérateur lui prête ; si elle en change, ses adresses la suivent.

Mais un bloc d'adresses, ce n'est utile que si le reste du monde sait où il se trouve. Il faut **le dire aux opérateurs**. La langue qu'ils parlent entre eux s'appelle **BGP** (*Border Gateway Protocol*), et c'est elle qui fait tenir Internet debout.

### Le principe

Internet est un assemblage de réseaux indépendants, les **systèmes autonomes** (*Autonomous System*, AS). Chaque opérateur en est un, chaque grande entreprise peut en être un, et chacun porte un numéro. Dans notre laboratoire :

| AS | Qui |
|----|-----|
| 64500 | la banque |
| 64501 | l'opérateur Nord |
| 64502 | l'opérateur Sud |

Deux routeurs BGP ouvrent une session (TCP, port 179) et s'échangent des phrases de ce genre : « je sais joindre `198.51.100.0/24`, et voici la liste des AS à traverser ». Cette liste, le **chemin d'AS**, a deux vertus. Elle évite les boucles : si mon numéro y figure déjà, je refuse l'annonce. Et elle donne une idée de la distance : à choisir, on prend le chemin le plus court.

::: question
Au chapitre 17, OSPF faisait déjà cela. Pourquoi un autre protocole ?
:::

OSPF cherche le chemin **le plus rapide**, entre des routeurs qui se font confiance et qui dessinent ensemble la même carte. BGP cherche le chemin **que l'on a choisi**, entre des organisations qui ne se doivent rien. OSPF calcule ; BGP négocie. C'est pourquoi l'on parle de *politique* de routage.

### Ouvrir les sessions

Pour l'instant, en IPv4, le siège est isolé. Nous n'avons écrit aucune route :

```console
root@pc-srg:~# ping -c 2 198.51.100.50
PING 198.51.100.50 (198.51.100.50) 56(84) bytes of data.

--- 198.51.100.50 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Déclarons nos deux voisins :

```fortios
FGT-SRG # config router bgp
FGT-SRG (bgp) # set as 64500
FGT-SRG (bgp) # set router-id 198.18.10.2
FGT-SRG (bgp) # set keepalive-timer 10
FGT-SRG (bgp) # set holdtime-timer 30
FGT-SRG (bgp) # config neighbor
FGT-SRG (neighbor) # edit "198.18.10.1"
new entry '198.18.10.1' added
FGT-SRG (198.18.10.1) # set remote-as 64501
FGT-SRG (198.18.10.1) # set description "Operateur-Nord"
FGT-SRG (198.18.10.1) # next
FGT-SRG (neighbor) # edit "198.18.20.1"
new entry '198.18.20.1' added
FGT-SRG (198.18.20.1) # set remote-as 64502
FGT-SRG (198.18.20.1) # set description "Operateur-Sud"
FGT-SRG (198.18.20.1) # next
FGT-SRG (neighbor) # end
FGT-SRG (bgp) # end
```

- `as 64500` : notre numéro ;
- `remote-as` : celui du voisin. S'il ne correspond pas à la réalité, la session ne montera pas ;
- `keepalive-timer 10`, `holdtime-timer 30` : on se fait signe toutes les 10 secondes, et on déclare l'autre mort après 30 secondes de silence. Les valeurs d'origine (60 et 180) sont bien longues pour une banque.

```fortios
FGT-SRG # get router info bgp summary
BGP router identifier 198.18.10.2, local AS number 64500
BGP table version is 1
1 BGP AS-PATH entries
0 BGP community entries

Neighbor        V         AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd
198.18.10.1    4      64501      18      17        0    0    0 00:02:30        1
198.18.20.1    4      64502      18      18        1    0    0 00:02:30        1

Total number of neighbors 2
```

La dernière colonne est la plus intéressante. Un **nombre** signifie que la session est établie, et combien de réseaux le voisin nous a appris. Un **mot** (`Active`, `Idle`, `Connect`) signifie qu'elle ne l'est pas.

::: error
`Active` est le faux ami de BGP : cela ne veut pas dire « active », mais « j'essaie activement de me connecter ». Si vous lisez `Active` pendant plus de deux minutes, vérifiez l'adresse du voisin, son `remote-as`, et que rien ne bloque le port TCP 179.
:::

### Choisir le meilleur chemin

```fortios
FGT-SRG # get router info bgp network
VRF 0 BGP table version is 1, local router ID is 198.18.10.2
Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,
              S Stale
Origin codes: i - IGP, e - EGP, ? - incomplete

   Network          Next Hop            Metric LocPrf Weight RouteTag Path
*> 198.51.100.0/24  198.18.10.1              0             0        0 64501 i <-/1>
*                   198.18.20.1              0             0        0 64502 i <-/->

Total number of prefixes 1
```

Les deux opérateurs annoncent le même réseau. L'étoile marque les chemins valides, le `>` désigne **le meilleur**, le seul qui sera installé dans la table de routage :

```fortios
FGT-SRG # get router info routing-table bgp
Routing table for VRF=0

B       198.51.100.0/24 [20/0] via 198.18.10.1, wan1, 00:02:30, [1/0]
```

`B` pour BGP, distance 20. Comment le meilleur est-il élu ? BGP compare les critères dans un ordre immuable et s'arrête à la première différence. Retenez les principaux :

1. la **préférence locale** la plus **haute** (notre choix à nous) ;
2. le **chemin d'AS** le plus **court** ;
3. l'origine, puis le MED ;
4. à égalité, des critères de départage, jusqu'au plus petit identifiant de routeur.

Ici, tout est égal : c'est le départage qui a retenu l'opérateur Nord.

### Annoncer nos adresses

Autorisons la sortie du siège et l'accès au serveur public. Une nouveauté : nous sortons avec une adresse de **notre** bloc, pas avec celle d'un opérateur.

```fortios
FGT-SRG # config firewall ippool
FGT-SRG (ippool) # edit "SORTIE-SIEGE"
new entry 'SORTIE-SIEGE' added
FGT-SRG (SORTIE-SIEGE) # set startip 203.0.113.200
FGT-SRG (SORTIE-SIEGE) # set endip 203.0.113.200
FGT-SRG (SORTIE-SIEGE) # next
FGT-SRG (ippool) # end
FGT-SRG # config firewall address
FGT-SRG (address) # edit "LAN-SIEGE"
new entry 'LAN-SIEGE' added
FGT-SRG (LAN-SIEGE) # set subnet 10.70.10.0 255.255.255.0
FGT-SRG (LAN-SIEGE) # next
FGT-SRG (address) # edit "SRV-PUBLIC"
new entry 'SRV-PUBLIC' added
FGT-SRG (SRV-PUBLIC) # set subnet 203.0.113.10 255.255.255.255
FGT-SRG (SRV-PUBLIC) # next
FGT-SRG (address) # end
FGT-SRG # config firewall policy
FGT-SRG (policy) # edit 10
new entry '10' added
FGT-SRG (10) # set name "Siege-vers-Internet"
FGT-SRG (10) # set srcintf "port1"
FGT-SRG (10) # set dstintf "wan1" "wan2"
FGT-SRG (10) # set srcaddr "LAN-SIEGE"
FGT-SRG (10) # set dstaddr "all"
FGT-SRG (10) # set service "HTTP" "HTTPS" "DNS" "PING"
FGT-SRG (10) # set schedule "always"
FGT-SRG (10) # set action accept
FGT-SRG (10) # set nat enable
FGT-SRG (10) # set ippool enable
FGT-SRG (10) # set poolname "SORTIE-SIEGE"
FGT-SRG (10) # set logtraffic all
FGT-SRG (10) # next
FGT-SRG (policy) # edit 11
new entry '11' added
FGT-SRG (11) # set name "Internet-vers-Public"
FGT-SRG (11) # set srcintf "wan1" "wan2"
FGT-SRG (11) # set dstintf "port2"
FGT-SRG (11) # set srcaddr "all"
FGT-SRG (11) # set dstaddr "SRV-PUBLIC"
FGT-SRG (11) # set service "HTTP" "HTTPS"
FGT-SRG (11) # set schedule "always"
FGT-SRG (11) # set action accept
FGT-SRG (11) # set logtraffic all
FGT-SRG (11) # next
FGT-SRG (policy) # end
```

```console
root@pc-srg:~# curl -s -m 5 "http://198.51.100.50/"; echo "[code=$?]"
[code=28]
```

Pas de réponse. La route existe, la politique aussi… Que se passe-t-il ? Mettons-nous à la place de l'opérateur :

```ios
R-OPN>show ip bgp
BGP table version is 1, local router ID is 198.51.100.1
     Network          Next Hop            Metric LocPrf Weight Path
*>   198.51.100.0/24  0.0.0.0             0         32768 i
*                     198.51.100.2        0             0 64502 i
```

`203.0.113.0/24` n'y est pas. Notre question part bien, mais personne ne sait à qui renvoyer la réponse. Nous avons appris le monde ; nous avons oublié de nous présenter !

```fortios
FGT-SRG # config router bgp
FGT-SRG (bgp) # config network
FGT-SRG (network) # edit 1
new entry '1' added
FGT-SRG (1) # set prefix 203.0.113.0 255.255.255.0
FGT-SRG (1) # next
FGT-SRG (network) # end
FGT-SRG (bgp) # end
FGT-SRG # get router info bgp neighbors 198.18.10.1 advertised-routes
% No prefix for neighbor 198.18.10.1
```

`No prefix` : le FortiGate **refuse** d'annoncer ce réseau. Pourquoi ? Par honnêteté. BGP n'annonce un réseau que s'il figure *exactement* dans la table de routage. Or nous avons un `/25` (celui du serveur public), pas le `/24` entier.

La solution est classique, et un peu étrange au premier abord. On crée une route vers `203.0.113.0/24` qui mène… nulle part :

```fortios
FGT-SRG # config router static
FGT-SRG (static) # edit 1
new entry '1' added
FGT-SRG (1) # set dst 203.0.113.0 255.255.255.0
FGT-SRG (1) # set blackhole enable
FGT-SRG (1) # set distance 254
FGT-SRG (1) # next
FGT-SRG (static) # end
FGT-SRG # get router info bgp neighbors 198.18.10.1 advertised-routes
VRF 0 BGP table version is 2, local router ID is 198.18.10.2
Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,
              S Stale
Origin codes: i - IGP, e - EGP, ? - incomplete

   Network          Next Hop            Metric LocPrf Weight RouteTag Path
*> 203.0.113.0/24   198.18.10.2              0             0        0 64500 i <-/1>

Total number of prefixes 1
```

Cette route **trou noir** (*blackhole*) a deux rôles. Elle justifie l'annonce. Et elle jette proprement les paquets destinés aux adresses que nous n'utilisons pas, au lieu de les renvoyer vers l'opérateur, qui nous les renverrait à son tour. Sa distance de 254 garantit qu'elle ne gênera personne : la moindre route plus précise passe devant.

```console
root@pc-srg:~# curl -s -m 5 "http://198.51.100.50/"; echo "[code=$?]"
<html><body><h1>Un site sur Internet</h1></body></html>
[code=0]
```

Internet répond. Et le serveur visité a vu notre adresse, celle de la banque ; de l'extérieur, le site public est joignable aussi :

```console
root@externe:~# tail -n 1 /var/log/nginx/access.log
203.0.113.200 - - [23/Dec/2026:05:15:23 +0000] "GET / HTTP/1.1" 200 56 "-" "curl/8.5.0"
root@externe:~# curl -s -m 5 http://203.0.113.10/
<html><body><h1>Caisse de Brumevent - site public</h1></body></html>
```

### Le piège du transit

Tout fonctionne. Beaucoup s'arrêteraient là, et ce serait une grave erreur. Regardons ce que nous annonçons à l'opérateur **Sud** :

```fortios
FGT-SRG # get router info bgp neighbors 198.18.20.1 advertised-routes
VRF 0 BGP table version is 2, local router ID is 198.18.10.2
Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,
              S Stale
Origin codes: i - IGP, e - EGP, ? - incomplete

   Network          Next Hop            Metric LocPrf Weight RouteTag Path
*> 198.51.100.0/24  198.18.20.2              0             0        0 64500 64501 i <-/1>
*> 203.0.113.0/24   198.18.20.2              0             0        0 64500 i <-/1>

Total number of prefixes 2
```

Deux lignes ! La seconde est notre bloc. Mais la première dit : « pour joindre `198.51.100.0/24`, vous pouvez passer par la banque ». Nous répétons à l'un ce que l'autre nous a dit. L'opérateur Sud l'a bien reçu :

```ios
R-OPS>show ip bgp
BGP table version is 1, local router ID is 198.51.100.2
     Network          Next Hop            Metric LocPrf Weight Path
*>   198.51.100.0/24  0.0.0.0             0         32768 i
*                     198.51.100.1        0             0 64501 i
*                     198.18.20.2         0             0 64500 64501 i
*>   203.0.113.0/24   198.18.20.2         0             0 64500 i
*                     198.51.100.1        0             0 64501 64500 i
```

`64500 64501` : un chemin par **chez nous**. Que son lien direct tombe, et il l'empruntera : le trafic de deux opérateurs traversera le pare-feu d'une banque. Celle-ci serait devenue, sans le vouloir, un opérateur de **transit**.

::: warning
Ce n'est pas un scénario d'école. Des entreprises ont absorbé ainsi le trafic de régions entières, et l'incident a parfois rendu inaccessibles de grands sites mondiaux pendant des heures. On appelle cela une **fuite de routes** (*route leak*).
:::

La parade tient en une phrase : **n'annoncer que ce qui nous appartient**. On l'écrit avec une liste de préfixes, appliquée à la sortie vers chaque voisin :

```fortios
FGT-SRG # config router prefix-list
FGT-SRG (prefix-list) # edit "NOS-PREFIXES"
new entry 'NOS-PREFIXES' added
FGT-SRG (NOS-PREFIXES) # config rule
FGT-SRG (rule) # edit 1
new entry '1' added
FGT-SRG (1) # set prefix 203.0.113.0 255.255.255.0
FGT-SRG (1) # unset ge
FGT-SRG (1) # unset le
FGT-SRG (1) # next
FGT-SRG (rule) # end
FGT-SRG (NOS-PREFIXES) # next
FGT-SRG (prefix-list) # end
FGT-SRG # config router bgp
FGT-SRG (bgp) # config neighbor
FGT-SRG (neighbor) # edit "198.18.10.1"
FGT-SRG (198.18.10.1) # set prefix-list-out "NOS-PREFIXES"
FGT-SRG (198.18.10.1) # next
FGT-SRG (neighbor) # edit "198.18.20.1"
FGT-SRG (198.18.20.1) # set prefix-list-out "NOS-PREFIXES"
FGT-SRG (198.18.20.1) # next
FGT-SRG (neighbor) # end
FGT-SRG (bgp) # end
```

`unset ge` et `unset le` exigent la longueur exacte : `/24`, ni plus, ni moins.

```fortios
FGT-SRG # get router info bgp neighbors 198.18.20.1 advertised-routes
VRF 0 BGP table version is 5, local router ID is 198.18.10.2
Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,
              S Stale
Origin codes: i - IGP, e - EGP, ? - incomplete

   Network          Next Hop            Metric LocPrf Weight RouteTag Path
*> 203.0.113.0/24   198.18.20.2              0             0        0 64500 i <-/1>

Total number of prefixes 1
```

Une seule ligne, la nôtre. Respirons.

::: info
Dans notre laboratoire, changer un filtre relance la session avec le voisin, d'où les deux minutes d'attente. Sur un pare-feu en production, on demande soi-même le rafraîchissement, au moment choisi, avec `execute router clear bgp ip <voisin>`.
:::

### Préférer un opérateur

Le contrat de l'opérateur Sud est moins cher. La direction veut que le trafic passe par lui, dans les **deux** sens, le Nord restant en secours.

Pour le trafic **sortant**, c'est simple, c'est notre décision : on donne une préférence locale plus haute aux routes apprises du Sud. Pour le trafic **entrant**, ce sont les autres qui décident ; nous ne pouvons que les influencer, en rendant le chemin par le Nord moins attrayant. L'astuce consiste à allonger artificiellement le chemin d'AS en y répétant notre numéro :

```fortios
FGT-SRG # config router route-map
FGT-SRG (route-map) # edit "PREFERE"
new entry 'PREFERE' added
FGT-SRG (PREFERE) # config rule
FGT-SRG (rule) # edit 1
new entry '1' added
FGT-SRG (1) # set set-local-preference 200
FGT-SRG (1) # next
FGT-SRG (rule) # end
FGT-SRG (PREFERE) # next
FGT-SRG (route-map) # edit "ALLONGE"
new entry 'ALLONGE' added
FGT-SRG (ALLONGE) # config rule
FGT-SRG (rule) # edit 1
new entry '1' added
FGT-SRG (1) # set set-aspath "64500 64500 64500"
FGT-SRG (1) # next
FGT-SRG (rule) # end
FGT-SRG (ALLONGE) # next
FGT-SRG (route-map) # end
FGT-SRG # config router bgp
FGT-SRG (bgp) # config neighbor
FGT-SRG (neighbor) # edit "198.18.20.1"
FGT-SRG (198.18.20.1) # set route-map-in "PREFERE"
FGT-SRG (198.18.20.1) # next
FGT-SRG (neighbor) # edit "198.18.10.1"
FGT-SRG (198.18.10.1) # set route-map-out "ALLONGE"
FGT-SRG (198.18.10.1) # next
FGT-SRG (neighbor) # end
FGT-SRG (bgp) # end
```

```fortios
FGT-SRG # get router info bgp network
VRF 0 BGP table version is 9, local router ID is 198.18.10.2
Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,
              S Stale
Origin codes: i - IGP, e - EGP, ? - incomplete

   Network          Next Hop            Metric LocPrf Weight RouteTag Path
*> 198.51.100.0/24  198.18.20.1              0    200      0        0 64502 i <-/1>
*                   198.18.10.1              0             0        0 64501 i <-/->
*> 203.0.113.0/24   0.0.0.0                            32768        0 i <-/1>

Total number of prefixes 2
FGT-SRG # get router info routing-table bgp
Routing table for VRF=0

B       198.51.100.0/24 [20/0] via 198.18.20.1, wan2, 00:00:30, [1/0]
```

`LocPrf 200` : le Sud est désormais le meilleur chemin, et la route passe par `wan2`. Côté opérateur Nord :

```ios
R-OPN>show ip bgp
BGP table version is 1, local router ID is 198.51.100.1
     Network          Next Hop            Metric LocPrf Weight Path
*>   198.51.100.0/24  0.0.0.0             0         32768 i
*                     198.51.100.2        0             0 64502 i
*>   203.0.113.0/24   198.51.100.2        0             0 64502 64500 i
*                     198.18.10.2         0             0 64500 64500 64500 64500 i
```

Il a deux chemins vers nous : direct, mais avec un chemin gonflé (`64500 64500 64500 64500`), ou par son concurrent (`64502 64500`), plus court. Il choisit le second. Le retour passera donc aussi par le Sud.

### Et quand un opérateur tombe ?

C'est tout l'intérêt d'en avoir deux. Coupons le lien Sud :

```fortios
FGT-SRG # config system interface
FGT-SRG (interface) # edit "wan2"
FGT-SRG (wan2) # set status down
FGT-SRG (wan2) # next
FGT-SRG (interface) # end
FGT-SRG # get router info routing-table bgp
Routing table for VRF=0

B       198.51.100.0/24 [20/0] via 198.18.10.1, wan1, 00:00:00, [1/0]
```

La route est repassée par le Nord, immédiatement, sans intervention. Pour l'utilisateur :

```console
root@pc-srg:~# curl -s -m 5 "http://198.51.100.50/"; echo "[code=$?]"
<html><body><h1>Un site sur Internet</h1></body></html>
[code=0]
```

Le site répond, et notre adresse publique n'a pas changé. Voilà ce qu'aucun NAT chez l'opérateur ne pouvait offrir. Le journal raconte toute l'histoire :

```fortios
FGT-SRG # execute log filter reset
FGT-SRG # execute log filter category event
FGT-SRG # execute log filter field logid 0103020300
FGT-SRG # execute log display
11 logs found.
11 logs returned.
100.0% of logs has been searched.

1: date=2026-12-23 time=06:12:45 eventtime=1798002765428997400 logid="0103020300" type="event" subtype="router" level="warning" vd="root" devname="FGT-SRG" devid="FGVMEV0025224903" logdesc="BGP neighbor status changed" msg="BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198.18.10.1 Up"
2: date=2026-12-23 time=06:12:45 eventtime=1798002765429004800 logid="0103020300" type="event" subtype="router" level="warning" vd="root" devname="FGT-SRG" devid="FGVMEV0025224903" logdesc="BGP neighbor status changed" msg="BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198.18.20.1 Up"
3: date=2026-12-23 time=06:15:23 eventtime=1798002923430977300 logid="0103020300" type="event" subtype="router" level="warning" vd="root" devname="FGT-SRG" devid="FGVMEV0025224903" logdesc="BGP neighbor status changed" msg="BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198.18.10.1 Down BGP Notification CEASE"
4: date=2026-12-23 time=06:15:23 eventtime=1798002923430981000 logid="0103020300" type="event" subtype="router" level="warning" vd="root" devname="FGT-SRG" devid="FGVMEV0025224903" logdesc="BGP neighbor status changed" msg="BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198.18.20.1 Down BGP Notification CEASE"
5: date=2026-12-23 time=06:17:23 eventtime=1798003043432189700 logid="0103020300" type="event" subtype="router" level="warning" vd="root" devname="FGT-SRG" devid="FGVMEV0025224903" logdesc="BGP neighbor status changed" msg="BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198.18.10.1 Up"
6: date=2026-12-23 time=06:17:23 eventtime=1798003043432202800 logid="0103020300" type="event" subtype="router" level="warning" vd="root" devname="FGT-SRG" devid="FGVMEV0025224903" logdesc="BGP neighbor status changed" msg="BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198.18.20.1 Up"
7: date=2026-12-23 time=06:17:53 eventtime=1798003073432540200 logid="0103020300" type="event" subtype="router" level="warning" vd="root" devname="FGT-SRG" devid="FGVMEV0025224903" logdesc="BGP neighbor status changed" msg="BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198.18.10.1 Down BGP Notification CEASE"
8: date=2026-12-23 time=06:17:53 eventtime=1798003073432542500 logid="0103020300" type="event" subtype="router" level="warning" vd="root" devname="FGT-SRG" devid="FGVMEV0025224903" logdesc="BGP neighbor status changed" msg="BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198.18.20.1 Down BGP Notification CEASE"
9: date=2026-12-23 time=06:19:53 eventtime=1798003193433746000 logid="0103020300" type="event" subtype="router" level="warning" vd="root" devname="FGT-SRG" devid="FGVMEV0025224903" logdesc="BGP neighbor status changed" msg="BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198.18.10.1 Up"
10: date=2026-12-23 time=06:19:53 eventtime=1798003193433759000 logid="0103020300" type="event" subtype="router" level="warning" vd="root" devname="FGT-SRG" devid="FGVMEV0025224903" logdesc="BGP neighbor status changed" msg="BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198.18.20.1 Up"
11: date=2026-12-23 time=06:20:26 eventtime=1798003226434103300 logid="0103020300" type="event" subtype="router" level="warning" vd="root" devname="FGT-SRG" devid="FGVMEV0025224903" logdesc="BGP neighbor status changed" msg="BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198.18.20.1 Down Interface Flap"
```

`Up` et `Down` se succèdent, avec la raison : `CEASE` quand nous avons modifié les filtres, `Interface Flap` pour la coupure. Gardez en tête le numéro de cet événement, `0103020300` : nous nous en servirons au chapitre 31.

```fortios
FGT-SRG # config system interface
FGT-SRG (interface) # edit "wan2"
FGT-SRG (wan2) # set status up
FGT-SRG (wan2) # next
FGT-SRG (interface) # end
```

```fortios
FGT-SRG # get router info routing-table bgp
Routing table for VRF=0

B       198.51.100.0/24 [20/0] via 198.18.20.1, wan2, 00:00:30, [1/0]
```

::: audit
Sur un pare-feu qui parle BGP, quatre questions : les annonces sont-elles **filtrées en sortie** (sinon, risque de transit) ? Les annonces reçues sont-elles filtrées **en entrée** ? La session est-elle protégée par un **mot de passe** (`set password` chez le voisin) ? Et la bascule d'un opérateur à l'autre a-t-elle été **testée**, avec une date ?
:::

À ce stade, le laboratoire est dans l'état du point de contrôle `22-siege-bgp.json`.

### Exercices

1. `get router info bgp summary` affiche `Active` pour un voisin depuis dix minutes. Citez trois causes possibles, de la plus simple à la moins probable.
2. Pourquoi la route trou noir ne détruit-elle pas le trafic du serveur public `203.0.113.10` ?
3. Le contrat change : il faut maintenant préférer le Nord. Que modifiez-vous, et de combien de lignes ?

::: summary
- **BGP** relie des **systèmes autonomes** ; une annonce porte un réseau et le **chemin d'AS** pour y aller.
- Dans `get router info bgp summary`, un **nombre** en dernière colonne signifie que tout va bien ; un mot signifie que la session n'est pas établie.
- On n'annonce un réseau que s'il est **exactement** dans la table de routage : d'où la route **trou noir** de distance 254.
- Sans **filtre de sortie**, on devient un réseau de transit : `prefix-list-out` sur **chaque** voisin.
- La **préférence locale** choisit le chemin de sortie ; l'**allongement du chemin d'AS** influence le chemin d'entrée.
:::
