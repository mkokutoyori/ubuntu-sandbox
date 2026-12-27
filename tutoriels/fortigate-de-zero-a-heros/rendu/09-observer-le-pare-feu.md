## Observer le pare-feu : sessions, traces et journaux

Un pare-feu qui ne marche pas est un pare-feu qu'on ne sait pas observer. Dans ce chapitre, nous allons apprendre trois outils qui répondent chacun à une question différente :

| Outil | Question |
|-------|----------|
| `diagnose debug flow` | **Pourquoi** ce paquet a-t-il été accepté ou refusé ? |
| `diagnose sniffer packet` | **Que voit** réellement l'interface ? |
| les **journaux** (*logs*) | **Que s'est-il passé** hier ? |

### Suivre la décision d'un paquet : `debug flow`

Notre poste d'administration tente de joindre le serveur web de la DMZ, et ça ne marche pas : nous n'avons écrit aucune politique `port1 → port2`. Le diagnostic le plus puissant de FortiOS est le **debug flow** : il montre, étape par étape, ce que le FortiGate pense de chaque paquet.

On commence par **armer** la trace, avec un filtre pour ne voir que la conversation qui nous intéresse (sinon, on est noyé) :

```fortios
FGT-01 # diagnose debug reset
FGT-01 # diagnose debug flow filter clear
FGT-01 # diagnose debug flow filter saddr 192.168.10.10
FGT-01 # diagnose debug flow filter daddr 192.168.20.10
FGT-01 # diagnose debug flow show function-name disable
do not show function name
FGT-01 # diagnose debug flow trace start 20
FGT-01 # diagnose debug enable
```

Puis on génère le trafic, depuis le poste :

```console
root@pc-admin:~# curl -s --connect-timeout 3 http://192.168.20.10/
```

Le `curl` n'affiche rien : il a expiré. Voyons pourquoi :

```fortios
FGT-01 # diagnose debug enable
id=20085 trace_id=2 msg="vd-root:0 received a packet(proto=6, 192.168.10.10:52762->192.168.20.10:80) tun_id=0.0.0.0 from port1."
id=20085 trace_id=2 msg="find a route: flag=04000000 gw-192.168.20.10 via port2"
id=20085 trace_id=2 msg="Denied by forward policy check (policy 0)"
id=20085 trace_id=3 msg="vd-root:0 received a packet(proto=6, 192.168.10.10:52762->192.168.20.10:80) tun_id=0.0.0.0 from port1."
id=20085 trace_id=3 msg="find a route: flag=04000000 gw-192.168.20.10 via port2"
id=20085 trace_id=3 msg="Denied by forward policy check (policy 0)"
id=20085 trace_id=4 msg="vd-root:0 received a packet(proto=6, 192.168.10.10:52762->192.168.20.10:80) tun_id=0.0.0.0 from port1."
id=20085 trace_id=4 msg="find a route: flag=04000000 gw-192.168.20.10 via port2"
id=20085 trace_id=4 msg="Denied by forward policy check (policy 0)"
```

::: info
Sur un vrai FortiGate, la trace s'affiche en direct dans la console, au moment où le trafic passe. Dans notre simulateur, la trace s'accumule et on l'affiche en retapant `diagnose debug enable`. Le contenu des lignes est le même.
:::

Lisez ces lignes comme un journal de bord :

- `received a packet(proto=6, 192.168.10.10:52762->192.168.20.10:80) … from port1` : un paquet TCP arrive par `port1` ;
- `find a route: … via port2` : le routage trouve l'interface de sortie ;
- `Denied by forward policy check (policy 0)` : **verdict**. La politique 0, c'est le refus implicite : aucune politique ne correspondait.

Nous avons trouvé la cause, sans deviner. Écrivons la politique manquante :

```fortios
FGT-01 # config firewall policy
FGT-01 (policy) # edit 4
new entry '4' added
FGT-01 (4) # set name "LAN-vers-DMZ"
FGT-01 (4) # set srcintf "port1"
FGT-01 (4) # set dstintf "port2"
FGT-01 (4) # set srcaddr "LAN-Postes"
FGT-01 (4) # set dstaddr "SRV-WEB-prive"
FGT-01 (4) # set service "HTTP" "HTTPS" "PING"
FGT-01 (4) # set action accept
FGT-01 (4) # set schedule "always"
FGT-01 (4) # set logtraffic all
FGT-01 (4) # next
FGT-01 (policy) # end
```

Notez que cette politique est précise : seul `LAN-Postes` vers le seul `SRV-WEB-prive`, et seulement trois services. Le LAN n'a pas besoin d'autre chose pour consulter le site interne.

On réarme une trace propre (on remet à zéro, puis on repose le même filtre) et on retente :

```fortios
FGT-01 # diagnose debug reset
FGT-01 # diagnose debug flow filter clear
FGT-01 # diagnose debug flow filter saddr 192.168.10.10
FGT-01 # diagnose debug flow filter daddr 192.168.20.10
FGT-01 # diagnose debug flow show function-name disable
do not show function name
FGT-01 # diagnose debug flow trace start 20
FGT-01 # diagnose debug enable
```

```console
root@pc-admin:~# curl -s --connect-timeout 3 http://192.168.20.10/
<html><body><h1>Caisse locale de Brumevent - prise de rendez-vous</h1></body></html>
```

Cette fois le serveur répond. Et le diagnostic ?

```fortios
FGT-01 # diagnose debug enable
id=20085 trace_id=6 msg="vd-root:0 received a packet(proto=6, 192.168.10.10:52770->192.168.20.10:80) tun_id=0.0.0.0 from port1."
id=20085 trace_id=6 msg="allocate a new session-00000005"
id=20085 trace_id=6 msg="find a route: flag=04000000 gw-192.168.20.10 via port2"
id=20085 trace_id=6 msg="Allowed by Policy-4:"
id=20085 trace_id=7 msg="vd-root:0 received a packet(proto=6, 192.168.10.10:52770->192.168.20.10:80) tun_id=0.0.0.0 from port1."
[... 12 lignes omises ...]
id=20085 trace_id=11 msg="allocate a new session-00000005"
id=20085 trace_id=11 msg="Allowed by Policy-4:"
```

Le verdict a changé : `Allowed by Policy-4`. Si nous n'avions pas réarmé la trace, l'ancien refus s'y trouverait encore avant le succès, et nous aurions pu lire un vieux verdict : il faut toujours **repartir d'une trace propre** (`diagnose debug reset`).

On n'oublie pas de **tout désarmer** quand on a fini :

```fortios
FGT-01 # diagnose debug disable
FGT-01 # diagnose debug flow trace stop
FGT-01 # diagnose debug reset
```

::: warning
Laisser un `debug flow` actif sur un boîtier en production le ralentit, et noie la console. La règle : un filtre précis, un nombre limité de paquets (`trace start 20`), et on coupe dès qu'on a la réponse.
:::

### Regarder passer les paquets : le sniffer

Le `debug flow` montre la *pensée* du FortiGate. Le **sniffer** montre la *réalité* : les paquets qui traversent les interfaces, comme un `tcpdump`. Il répond à la question : « le paquet est-il seulement arrivé ? est-il reparti ? ».

Générons un ping, puis relisons-le. (Sur un vrai boîtier, on lance le sniffer **d'abord**, puis le trafic, et les paquets défilent en direct ; le simulateur, lui, garde les derniers paquets en mémoire et vous les montre après coup.)

```console
root@pc-admin:~# ping -c 2 192.168.20.10
PING 192.168.20.10 (192.168.20.10) 56(84) bytes of data.
64 bytes from 192.168.20.10: icmp_seq=1 ttl=63 time=0.005 ms
64 bytes from 192.168.20.10: icmp_seq=2 ttl=63 time=0.005 ms

--- 192.168.20.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.005/0.005/0.005/0.000 ms
```

```fortios
FGT-01 # diagnose sniffer packet any 'icmp and host 192.168.20.10' 4 4
interfaces=[any]
filters=[icmp and host 192.168.20.10]
0.000000 port1 -- 192.168.10.10 -> 192.168.20.10: icmp: echo request
0.000000 port2 -- 192.168.10.10 -> 192.168.20.10: icmp: echo request
0.000002 port2 -- 192.168.20.10 -> 192.168.10.10: icmp: echo reply
0.000002 port1 -- 192.168.20.10 -> 192.168.10.10: icmp: echo reply

4 packets received by filter
0 packets dropped by kernel
```

La syntaxe est `diagnose sniffer packet <interface> '<filtre>' <niveau> <nombre>` :

- l'interface : `any` pour toutes, ou un nom (`port1`) ;
- le filtre : la syntaxe des filtres BPF, la même que `tcpdump` (`'icmp'`, `'host 192.168.20.10 and port 80'`) ;
- le niveau de détail : `4` affiche les en-têtes **et le nom de l'interface** ;
- le nombre de paquets à capturer avant de s'arrêter.

Lisons la capture : la requête entre par `port1` (`192.168.10.10 -> 192.168.20.10`), ressort par `port2`, la réponse fait le chemin inverse. Quatre paquets pour un ping : exactement ce qu'on attend d'un pare-feu qui route.

::: remember
**Sniffer** : « est-ce que ça arrive ? ». **Debug flow** : « qu'est-ce que le pare-feu en fait ? ». Quand un flux ne passe pas, on commence par le sniffer côté entrée, puis le debug flow, puis le sniffer côté sortie.
:::

### Les journaux : la mémoire du pare-feu

Le debug est éphémère. Pour garder une trace, il y a les **journaux** (*logs*). Nous avons mis `logtraffic all` sur nos politiques : chaque session y est donc enregistrée. Interrogeons-les :

```fortios
FGT-01 # execute log filter category 0
FGT-01 # execute log display
4 logs found.
4 logs returned.
100.0% of logs has been searched.

[... 1 ligne omise ...]
2: date=2026-12-22 time=08:30:08 eventtime=1797924608500205300 logid="0000000015" type="traffic" subtype="forward" level="warning" vd="root" devname="FGT-01" devid="FGVMEV0084683554" srcip=192.168.10.11 srcport=0 srcintf="port1" dstip=198.51.100.10 dstport=0 dstintf="wan1" proto=1 action="deny" policyid=2 service="PING" sentbyte=0 rcvdbyte=0
3: date=2026-12-22 time=08:30:11 eventtime=1797924611000259000 logid="0000000013" type="traffic" subtype="forward" level="notice" vd="root" devname="FGT-01" devid="FGVMEV0084683554" sessionid=4 srcip=198.51.100.10 srcport=43888 srcintf="wan1" dstip=203.0.113.2 dstport=80 dstintf="port2" proto=6 policyid=3 policyname="Internet-vers-Web" service="HTTP" trandisp="dnat" tranip=192.168.20.10 tranport=80 action="close" duration=1 sentbyte=394 rcvdbyte=589 sentpkt=6 rcvdpkt=5
4: date=2026-12-22 time=08:30:14 eventtime=1797924614000305700 logid="0000000013" type="traffic" subtype="forward" level="notice" vd="root" devname="FGT-01" devid="FGVMEV0084683554" sessionid=5 srcip=192.168.10.10 srcport=52770 srcintf="port1" dstip=192.168.20.10 dstport=80 dstintf="port2" proto=6 policyid=4 policyname="LAN-vers-DMZ" service="HTTP" trandisp="noop" action="close" duration=1 sentbyte=396 rcvdbyte=589 sentpkt=6 rcvdpkt=5
```

La commande `execute log filter category 0` sélectionne les journaux de **trafic** (la catégorie 0) ; `execute log display` les affiche. Chaque entrée est une suite de `clé=valeur`. Les plus utiles :

| Champ | Signification |
|-------|---------------|
| `srcip`, `dstip`, `srcport`, `dstport` | la conversation |
| `srcintf`, `dstintf` | les interfaces traversées |
| `policyid`, `policyname` | **la politique qui a décidé** |
| `action` | `accept`, `deny`, `close`… |
| `trandisp`, `tranip`, `tranport` | la traduction appliquée (`snat` ou `dnat`) |
| `sentbyte`, `rcvdbyte` | volume émis et reçu |

Chaque ligne se lit comme une phrase : « le poste 192.168.10.10 a joint 192.168.20.10 en TCP/80, la politique 4 *LAN-vers-DMZ* l'a autorisé, 396 octets sont partis ». C'est la matière première de toute enquête, et la preuve qu'un auditeur demandera.

::: info
Dans ce cours, les journaux sont stockés sur le disque de notre boîtier virtuel. En production, on les envoie en général à un serveur central (**syslog**) ou à un outil dédié (FortiAnalyzer) : un attaquant qui prend le pare-feu peut effacer ses journaux locaux, pas ceux qu'il a déjà envoyés ailleurs. Nous y reviendrons en partie 8.
:::

### Exercices

1. Écrivez les commandes qui suivent la décision du pare-feu pour les seuls paquets HTTPS de `PC-COMPTA` (`192.168.10.11`). Quelle commande n'oubliez-vous surtout pas ensuite ?
2. Le sniffer montre la requête qui entre par `port1`, puis la même qui sort par `wan1`, et rien d'autre. Où est le problème ?
3. Un utilisateur se plaint d'une coupure survenue « hier vers dix-sept heures ». Lequel des trois outils de ce chapitre vous est utile ? Pourquoi pas les deux autres ?

::: summary
- `diagnose debug flow` suit la **décision** d'un paquet : routage, politique appliquée, traduction. `Denied … (policy 0)` signale un refus implicite.
- On l'arme avec un **filtre précis**, on génère le trafic, on lit, puis on **désarme** (`diagnose debug reset`).
- `diagnose sniffer packet` montre les paquets réels qui traversent les interfaces (filtres BPF, niveau 4 pour voir les interfaces).
- Les **journaux** (`execute log display`) conservent l'historique : qui, quoi, quelle politique, quelle traduction.
- Méthode : sniffer en entrée, debug flow, sniffer en sortie.
:::
