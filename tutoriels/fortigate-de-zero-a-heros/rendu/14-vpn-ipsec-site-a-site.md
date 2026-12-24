# Partie 4 : Relier les sites et les personnes {.part}

::: part-intro
La Caisse de Brumevent ouvre une petite agence à Valmont. Il faut que les deux sites se parlent comme s'ils étaient dans le même bâtiment, sans que rien de ce qu'ils s'échangent ne soit lisible sur Internet. Dans cette partie, nous allons construire un **tunnel chiffré** entre deux FortiGate, apprendre à le dépanner, puis ouvrir l'accès à deux télétravailleurs, l'une sous Linux, l'autre sous Windows.
:::

## Le VPN IPsec entre deux sites

Imaginez que vous deviez envoyer chaque jour des documents confidentiels à l'agence de Valmont. Vous pourriez les confier à La Poste dans une enveloppe ordinaire : n'importe quel facteur pourrait les lire. Ou bien vous pourriez les enfermer dans une **mallette à cadenas** dont seuls les deux sites possèdent la clé, et confier la mallette au facteur. Il la transporte sans pouvoir l'ouvrir.

Un **VPN** (*Virtual Private Network*) est cette mallette : un **tunnel chiffré** qui traverse un réseau public (Internet) en le rendant invisible. Et **IPsec** est la famille de protocoles qui fabrique le tunnel entre deux équipements.

### Notre nouvelle agence

Vous l'aviez aperçue au chapitre 2 : le laboratoire contient aussi l'agence de Valmont, un second FortiGate, `FGT-02`, relié à l'opérateur, et un poste `PC-VALMONT` (`10.50.0.10`) dans le réseau `10.50.0.0/24`. Ce FortiGate est neuf : il faut d'abord lui donner le minimum, comme nous l'avons fait pour `FGT-01` :

```fortios
FGT-02 # config system global
FGT-02 (global) # set hostname FGT-02
FGT-02 (global) # end
FGT-02 # config system interface
FGT-02 (interface) # edit wan1
FGT-02 (wan1) # set alias "INTERNET"
FGT-02 (wan1) # set mode static
FGT-02 (wan1) # set ip 203.0.113.6 255.255.255.252
FGT-02 (wan1) # set allowaccess ping
FGT-02 (wan1) # next
FGT-02 (interface) # edit port1
FGT-02 (port1) # set alias "LAN-Valmont"
FGT-02 (port1) # set mode static
FGT-02 (port1) # set ip 10.50.0.1 255.255.255.0
FGT-02 (port1) # set allowaccess ping https ssh
FGT-02 (port1) # next
FGT-02 (interface) # end
FGT-02 # config router static
FGT-02 (static) # edit 1
new entry '1' added
FGT-02 (1) # set gateway 203.0.113.5
FGT-02 (1) # set device "wan1"
FGT-02 (1) # next
The destination is set to 0.0.0.0/0 which means all IP addresses.
FGT-02 (static) # end
```

Avant de construire un tunnel, on vérifie que les deux extrémités **se voient** à travers Internet : un tunnel ne peut pas être monté entre deux machines qui ne se joignent pas.

```fortios
FGT-01 # execute ping 203.0.113.6
PING 203.0.113.6 (203.0.113.6): 56 data bytes
[... 6 lignes omises ...]
--- 203.0.113.6 ping statistics ---
5 packets transmitted, 5 packets received, 0% packet loss
round-trip min/avg/max = 0.0/0.0/0.0 ms
```

Et les deux réseaux privés, eux, ne se voient pas. Essayons depuis le poste d'administration :

```console
root@pc-admin:~# ping -c 2 -W 1 10.50.0.10
PING 10.50.0.10 (10.50.0.10) 56(84) bytes of data.
From 203.0.113.1 icmp_seq=1 Destination Net Unreachable
From 203.0.113.1 icmp_seq=2 Destination Net Unreachable

--- 10.50.0.10 ping statistics ---
2 packets transmitted, 0 received, +2 errors, 100% packet loss, time 1000ms
```

`Destination Net Unreachable` vient du routeur de l'opérateur (`203.0.113.1`) : le paquet a pris la route par défaut, sorti vers Internet, et l'opérateur ne connaît pas `10.50.0.0/24`. Normal : c'est un réseau **privé**.

### Comment se monte un tunnel IPsec

Le dialogue entre les deux FortiGate se fait en **deux phases** (avec IKE, *Internet Key Exchange*) :

| Phase | Rôle | Analogie |
|-------|------|----------|
| **Phase 1** | les deux équipements **s'identifient** mutuellement et créent un canal sécurisé pour discuter | deux diplomates vérifient leurs accréditations |
| **Phase 2** | ils négocient **ce qui sera protégé** (quels réseaux) et créent le tunnel pour les données | ils décident quels documents voyageront dans la mallette |

La phase 1 s'appuie sur un **secret partagé** (la *pre-shared key*, ou PSK) : une phrase connue des deux côtés seulement, qui prouve l'identité. La phase 2 décrit des **sélecteurs** : « le trafic de `192.168.10.0/24` vers `10.50.0.0/24` passe par ce tunnel ».

::: remember
Les deux côtés doivent être **miroirs** : même secret, mêmes algorithmes, et des sélecteurs inversés (ce qui est « source » chez l'un est « destination » chez l'autre). La quasi-totalité des pannes de VPN vient d'une asymétrie entre les deux configurations.
:::

### La phase 1

Elle se configure sur chaque FortiGate. Sur `FGT-01`, la passerelle distante est `FGT-02` (`203.0.113.6`) :

```fortios
FGT-01 # config vpn ipsec phase1-interface
FGT-01 (phase1-interface) # edit "VPN-Valmont"
new entry 'VPN-Valmont' added
FGT-01 (VPN-Valmont) # set interface "wan1"
FGT-01 (VPN-Valmont) # set ike-version 2
FGT-01 (VPN-Valmont) # set peertype any
FGT-01 (VPN-Valmont) # set net-device disable
FGT-01 (VPN-Valmont) # set proposal aes256-sha256
FGT-01 (VPN-Valmont) # set dhgrp 14
FGT-01 (VPN-Valmont) # set remote-gw 203.0.113.6
FGT-01 (VPN-Valmont) # set psksecret "CleDeLaCaisse2026!"
FGT-01 (VPN-Valmont) # set dpd on-idle
FGT-01 (VPN-Valmont) # next
FGT-01 (phase1-interface) # end
FGT-01 # show vpn ipsec phase1-interface
config vpn ipsec phase1-interface
    edit "VPN-Valmont"
        set interface "wan1"
        set ike-version 2
        set remote-gw 203.0.113.6
        set peertype any
        set psksecret ENC BQMXMAwDMm4SAB4GCVNEV1IMc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11
        set proposal aes256-sha256
        set dhgrp 14
        set dpd on-idle
    next
end
```

Lisons les paramètres :

- `interface "wan1"` : le tunnel se monte à travers cette interface ;
- `ike-version 2` : la version moderne du protocole d'échange de clés ;
- `remote-gw` : l'adresse de l'autre bout ;
- `psksecret` : le secret partagé. Remarquez que FortiOS l'affiche **chiffré** (`ENC ...`) : le secret n'apparaît jamais en clair dans une configuration ;
- `proposal aes256-sha256` : les algorithmes acceptés (chiffrement AES 256 bits, intégrité SHA-256) ;
- `dhgrp 14` : le groupe Diffie-Hellman, pour générer les clés sans jamais les transmettre ;
- `dpd on-idle` : la détection d'un pair disparu (*dead peer detection*).

Côté `FGT-02`, c'est le même réglage, avec l'adresse de `FGT-01` (`203.0.113.2`) comme passerelle distante :

```fortios
FGT-02 # config vpn ipsec phase1-interface
FGT-02 (phase1-interface) # edit "VPN-Valmont"
new entry 'VPN-Valmont' added
FGT-02 (VPN-Valmont) # set interface "wan1"
FGT-02 (VPN-Valmont) # set ike-version 2
FGT-02 (VPN-Valmont) # set peertype any
FGT-02 (VPN-Valmont) # set net-device disable
FGT-02 (VPN-Valmont) # set proposal aes256-sha256
FGT-02 (VPN-Valmont) # set dhgrp 14
FGT-02 (VPN-Valmont) # set remote-gw 203.0.113.2
FGT-02 (VPN-Valmont) # set psksecret "CleDeLaCaisse2026!"
FGT-02 (VPN-Valmont) # set dpd on-idle
FGT-02 (VPN-Valmont) # next
FGT-02 (phase1-interface) # end
FGT-02 # show vpn ipsec phase1-interface
config vpn ipsec phase1-interface
    edit "VPN-Valmont"
        set interface "wan1"
        set ike-version 2
        set remote-gw 203.0.113.2
        set peertype any
        set psksecret ENC BQMXMAwDMm4SAB4GCVNEV1IMc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11
        set proposal aes256-sha256
        set dhgrp 14
        set dpd on-idle
    next
end
```

::: warning
Un mot de passe « partagé » reste un secret : choisissez une phrase longue et aléatoire, jamais le nom de l'entreprise. Pour un auditeur, une clé pré-partagée faible ou jamais renouvelée est une constatation classique. Les certificats sont une alternative plus robuste.
:::

### La phase 2

Elle décrit **ce qui passe dans le tunnel**. Sur `FGT-01`, le trafic du réseau de Brumevent (`192.168.10.0/24`) vers celui de Valmont (`10.50.0.0/24`) :

```fortios
FGT-01 # config vpn ipsec phase2-interface
FGT-01 (phase2-interface) # edit "VPN-Valmont-P2"
new entry 'VPN-Valmont-P2' added
FGT-01 (VPN-Valmont-P2) # set phase1name "VPN-Valmont"
FGT-01 (VPN-Valmont-P2) # set proposal aes256-sha256
FGT-01 (VPN-Valmont-P2) # set pfs enable
FGT-01 (VPN-Valmont-P2) # set dhgrp 14
FGT-01 (VPN-Valmont-P2) # set src-subnet 192.168.10.0 255.255.255.0
FGT-01 (VPN-Valmont-P2) # set dst-subnet 10.50.0.0 255.255.255.0
FGT-01 (VPN-Valmont-P2) # set auto-negotiate enable
FGT-01 (VPN-Valmont-P2) # next
FGT-01 (phase2-interface) # end
FGT-01 # show vpn ipsec phase2-interface
config vpn ipsec phase2-interface
    edit "VPN-Valmont-P2"
        set phase1name "VPN-Valmont"
        set proposal aes256-sha256
        set src-subnet 192.168.10.0 255.255.255.0
        set dst-subnet 10.50.0.0 255.255.255.0
        set dhgrp 14
        set auto-negotiate enable
    next
end
```

Sur `FGT-02`, les sélecteurs sont inversés :

```fortios
FGT-02 # config vpn ipsec phase2-interface
FGT-02 (phase2-interface) # edit "VPN-Valmont-P2"
new entry 'VPN-Valmont-P2' added
FGT-02 (VPN-Valmont-P2) # set phase1name "VPN-Valmont"
FGT-02 (VPN-Valmont-P2) # set proposal aes256-sha256
FGT-02 (VPN-Valmont-P2) # set pfs enable
FGT-02 (VPN-Valmont-P2) # set dhgrp 14
FGT-02 (VPN-Valmont-P2) # set src-subnet 10.50.0.0 255.255.255.0
FGT-02 (VPN-Valmont-P2) # set dst-subnet 192.168.10.0 255.255.255.0
FGT-02 (VPN-Valmont-P2) # set auto-negotiate enable
FGT-02 (VPN-Valmont-P2) # next
FGT-02 (phase2-interface) # end
```

### Le tunnel est une interface

C'est le point qui surprend le plus : une fois la phase 1 déclarée, FortiOS crée une **interface virtuelle** portant le nom du tunnel (`VPN-Valmont`). On l'utilise ensuite **comme n'importe quelle interface** : dans une route et dans une politique.

Trois choses à écrire de chaque côté :

1. un **objet adresse** pour le réseau distant ;
2. une **route** vers ce réseau, qui sort par l'interface du tunnel : c'est elle qui envoie les paquets dans la mallette ;
3. **deux politiques**, une dans chaque sens : le tunnel est une interface comme une autre, le refus implicite s'y applique.

```fortios
FGT-01 # config firewall address
FGT-01 (address) # edit "NET-VALMONT"
new entry 'NET-VALMONT' added
FGT-01 (NET-VALMONT) # set subnet 10.50.0.0 255.255.255.0
FGT-01 (NET-VALMONT) # next
FGT-01 (address) # end
FGT-01 # config router static
FGT-01 (static) # edit 10
new entry '10' added
FGT-01 (10) # set dst 10.50.0.0 255.255.255.0
FGT-01 (10) # set device "VPN-Valmont"
FGT-01 (10) # next
FGT-01 (static) # end
FGT-01 # config firewall policy
FGT-01 (policy) # edit 20
new entry '20' added
FGT-01 (20) # set name "Brumevent-vers-Valmont"
FGT-01 (20) # set srcintf "port1"
FGT-01 (20) # set dstintf "VPN-Valmont"
FGT-01 (20) # set srcaddr "LAN-Postes"
FGT-01 (20) # set dstaddr "NET-VALMONT"
FGT-01 (20) # set action accept
FGT-01 (20) # set schedule "always"
FGT-01 (20) # set service "ALL"
FGT-01 (20) # set logtraffic all
FGT-01 (20) # next
FGT-01 (policy) # edit 21
new entry '21' added
FGT-01 (21) # set name "Valmont-vers-Brumevent"
FGT-01 (21) # set srcintf "VPN-Valmont"
FGT-01 (21) # set dstintf "port1"
FGT-01 (21) # set srcaddr "NET-VALMONT"
FGT-01 (21) # set dstaddr "LAN-Postes"
FGT-01 (21) # set action accept
FGT-01 (21) # set schedule "always"
FGT-01 (21) # set service "ALL"
FGT-01 (21) # set logtraffic all
FGT-01 (21) # next
FGT-01 (policy) # end
```

```fortios
FGT-02 # config firewall address
FGT-02 (address) # edit "NET-VALMONT"
new entry 'NET-VALMONT' added
FGT-02 (NET-VALMONT) # set subnet 10.50.0.0 255.255.255.0
FGT-02 (NET-VALMONT) # next
FGT-02 (address) # edit "NET-BRUMEVENT"
new entry 'NET-BRUMEVENT' added
FGT-02 (NET-BRUMEVENT) # set subnet 192.168.10.0 255.255.255.0
FGT-02 (NET-BRUMEVENT) # next
FGT-02 (address) # end
FGT-02 # config router static
FGT-02 (static) # edit 10
new entry '10' added
FGT-02 (10) # set dst 192.168.10.0 255.255.255.0
FGT-02 (10) # set device "VPN-Valmont"
FGT-02 (10) # next
FGT-02 (static) # end
FGT-02 # config firewall policy
FGT-02 (policy) # edit 20
new entry '20' added
FGT-02 (20) # set name "Valmont-vers-Brumevent"
FGT-02 (20) # set srcintf "port1"
FGT-02 (20) # set dstintf "VPN-Valmont"
FGT-02 (20) # set srcaddr "NET-VALMONT"
FGT-02 (20) # set dstaddr "NET-BRUMEVENT"
FGT-02 (20) # set action accept
FGT-02 (20) # set schedule "always"
FGT-02 (20) # set service "ALL"
FGT-02 (20) # set logtraffic all
FGT-02 (20) # next
FGT-02 (policy) # edit 21
new entry '21' added
FGT-02 (21) # set name "Brumevent-vers-Valmont"
FGT-02 (21) # set srcintf "VPN-Valmont"
FGT-02 (21) # set dstintf "port1"
FGT-02 (21) # set srcaddr "NET-BRUMEVENT"
FGT-02 (21) # set dstaddr "NET-VALMONT"
FGT-02 (21) # set action accept
FGT-02 (21) # set schedule "always"
FGT-02 (21) # set service "ALL"
FGT-02 (21) # set logtraffic all
FGT-02 (21) # next
FGT-02 (policy) # end
```

### Le moment de vérité

Depuis le poste d'administration de Brumevent, un ping vers le poste de Valmont :

```console
root@pc-admin:~# ping -c 3 -W 1 10.50.0.10
PING 10.50.0.10 (10.50.0.10) 56(84) bytes of data.
64 bytes from 10.50.0.10: icmp_seq=1 ttl=62 time=0.013 ms
64 bytes from 10.50.0.10: icmp_seq=2 ttl=62 time=0.013 ms
64 bytes from 10.50.0.10: icmp_seq=3 ttl=62 time=0.013 ms

--- 10.50.0.10 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.013/0.013/0.013/0.000 ms
```

Ça passe ! Remarquez le `ttl=62` : le paquet a traversé deux FortiGate. Le tunnel s'est monté tout seul : avec `auto-negotiate`, le FortiGate négocie la phase 2 de lui-même. Sans cette option, il attend le premier paquet à envoyer dans le tunnel. Vérifions l'état :

```fortios
FGT-01 # get vpn ipsec tunnel summary
'VPN-Valmont' 203.0.113.6:0  selectors(total,up): 1/1  rx(pkt,err): 3/0  tx(pkt,err): 3/0
```

`selectors(total,up): 1/1` : un sélecteur déclaré, un sélecteur actif. Si vous lisez `1/0`, la phase 1 est peut-être montée mais pas la phase 2. Les compteurs `rx` et `tx` montrent les paquets qui ont réellement traversé.

Pour le détail négocié :

```fortios
FGT-01 # diagnose vpn tunnel list
name=VPN-Valmont ver=2 serial=1 203.0.113.2:0->203.0.113.6:0
bound_if=wan1 lgwy=static/1 tun=intf mode=auto/1 encap=none/yes
proxyid_num=1 child_num=1 refcnt=1 ilast=0 olast=0
stat: rxp=3 txp=3 rxb=252 txb=252
dpd: mode=on-idle on=1 idle=5000ms retry=3 count=0
natt: mode=none draft=0 interval=0 remote_port=0
proxyid=VPN-Valmont-P2 proto=0 sa=1 ref=1 serial=1 auto-negotiate
  src: 0:192.168.10.0/255.255.255.0:0
  dst: 0:10.50.0.0/255.255.255.0:0
  SA: life=43200 pfs=enabled dh=14 enc=aes256-sha256
```

On y retrouve les sélecteurs (`src` et `dst`), l'algorithme réellement négocié (`enc=aes256-sha256`), la durée de vie des clés (`life=43200`, soit 12 heures : les clés sont renouvelées régulièrement), et `pfs=enabled` (*perfect forward secrecy* : la compromission d'une clé ne permet pas de déchiffrer le passé).

Enfin, la preuve que les données sont bien chiffrées : un sniffer sur l'interface **publique** ne montre que du trafic ESP (le protocole de chiffrement d'IPsec), jamais l'ICMP en clair :

```fortios
FGT-01 # diagnose sniffer packet wan1 'udp port 4500 or esp' 4 4
interfaces=[wan1]
filters=[udp port 4500 or esp]
0.000000 wan1 -- 203.0.113.2 -> 203.0.113.6: ip-proto-50
0.000004 wan1 -- 203.0.113.6 -> 203.0.113.2: ip-proto-50
1.000010 wan1 -- 203.0.113.2 -> 203.0.113.6: ip-proto-50
1.000020 wan1 -- 203.0.113.6 -> 203.0.113.2: ip-proto-50

4 packets received by filter
0 packets dropped by kernel
```

`ip-proto-50` est ESP. L'opérateur voit passer des paquets entre `203.0.113.2` et `203.0.113.6`, sans rien pouvoir lire de leur contenu.

### Exercices

1. Les deux agences ont pour réseau local `192.168.10.0/24`. Le tunnel peut-il fonctionner ? Que proposez-vous ?
2. `get vpn ipsec tunnel summary` affiche `selectors(total,up): 1/0`. La phase 1 est montée. Où cherchez-vous l'erreur ?
3. Le tunnel est monté, `selectors(total,up): 1/1`, mais aucun ping ne passe. Citez les deux oublis classiques.

::: summary
- Un **VPN IPsec** construit un tunnel chiffré entre deux équipements à travers Internet.
- La **phase 1** (IKE) authentifie les pairs par un secret partagé ou des certificats ; la **phase 2** décrit les réseaux protégés (**sélecteurs**) et crée le tunnel.
- Les deux côtés doivent être **miroirs** : mêmes algorithmes, même secret, sélecteurs inversés.
- Le tunnel est une **interface virtuelle** ; on écrit une **route** et **deux politiques** (une par sens) qui l'utilisent.
- `get vpn ipsec tunnel summary` donne l'état (`selectors(total,up)`), `diagnose vpn tunnel list` le détail négocié.
- Sur l'interface publique, on ne voit que de l'ESP : le trafic est chiffré.
:::
