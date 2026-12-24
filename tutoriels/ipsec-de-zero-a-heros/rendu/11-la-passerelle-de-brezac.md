## La passerelle de Brézac

Jusqu'ici, nos passerelles étaient des boîtiers : un logo sur la façade, une facture dans un classeur. À Brézac, il y a un serveur Linux à deux cartes réseau, et le laboratoire d'analyses attend toujours de pouvoir ouvrir l'application de commandes du siège. On ne va pas leur acheter un boîtier. On va installer **strongSwan**.

strongSwan est un logiciel libre qui parle IKE, en version 1 comme en version 2. Il tourne sur des serveurs, des téléphones, des routeurs dont vous ne soupçonnez rien, et derrière quelques offres de VPN « maison » vendues fort cher. Et il a une qualité rare pour qui apprend : il **raconte** ce qu'il fait, en phrases complètes.

### La feuille

| | Tréval | Brézac |
|---|---|---|
| Passerelle | `203.0.113.2` | `203.0.113.18` |
| Réseau | `10.10.0.0/24` | `10.40.0.0/24` |
| Phase 1 | IKEv2, AES-256, SHA-256, groupe 14 | *idem* |
| Clé | `Seigle-Fume-4478` | *idem* |
| Phase 2 | ESP, AES-256, SHA-256, PFS groupe 14 | *idem* |

```console
root@gw-brezac:~# apt install -y strongswan
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following NEW packages will be installed:
  strongswan
0 upgraded, 1 newly installed, 0 to remove and 79 not upgraded.
Selecting previously unselected package strongswan.
Preparing to unpack .../strongswan_5.9.5-2ubuntu2.8_amd64.deb ...
Unpacking strongswan (5.9.5-2ubuntu2.8) ...
Setting up strongswan (5.9.5-2ubuntu2.8) ...
root@gw-brezac:~# ipsec version
Linux strongSwan U5.9.5/K5.15.0-130-generic
University of Applied Sciences Rapperswil, Switzerland
See 'ipsec --copyright' for copyright information.
```

### Deux fichiers, et c'est tout

Pas de mode de configuration, pas de poupées russes. Le premier fichier, `/etc/ipsec.conf`, décrit la **connexion** (*conn*) :

```console
root@gw-brezac:~# cat > /etc/ipsec.conf <<'EOF'
conn treval
    keyexchange=ikev2
    authby=secret
    left=203.0.113.18
    leftsubnet=10.40.0.0/24
    right=203.0.113.2
    rightsubnet=10.10.0.0/24
    ike=aes256-sha256-modp2048!
    esp=aes256-sha256-modp2048!
    auto=add
EOF
```

Rapprochez-le de la feuille, tout y est. Deux points de vocabulaire :

- **`left` et `right`**, gauche et droite. Par habitude, `left` c'est *local*, et `right`, c'est *remote* : la même initiale, impossible d'oublier. `leftsubnet` et `rightsubnet` sont les sélecteurs ;
- **`ike` et `esp`** : la phase 1 et la phase 2, chacune sur une ligne, sous la forme `chiffrement-intégrité-groupe`. `modp2048`, c'est le groupe 14. Un groupe sur la ligne `esp`, c'est la PFS.

::: warning
Et ce **point d'exclamation** ? Il veut dire « ceci, et rien d'autre ». Sans lui, strongSwan ajoute sa propre liste d'algorithmes derrière la vôtre, et votre tunnel pourrait se monter un jour avec un réglage que vous n'avez jamais écrit. Vous avez rempli une feuille : tenez-vous-y.
:::

Le second fichier, `/etc/ipsec.secrets`, contient les clés. Une ligne par correspondant : *qui*, *avec qui*, et le secret.

```console
root@gw-brezac:~# cat > /etc/ipsec.secrets <<'EOF'
203.0.113.18 203.0.113.2 : PSK "Seigle-Fume-4478"
EOF
root@gw-brezac:~# ls -l /etc/ipsec.secrets
-rw------- 1 root root 50 Dec 28 09:00 /etc/ipsec.secrets
```

Lisible par `root`, et par personne d'autre. C'est un mot de passe en clair dans un fichier : vérifiez ces droits, toujours.

On relance le service, et on lui demande ce qu'il a compris :

```console
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:~# ipsec statusall | sed -n '/^Connections/,$p'
Connections:
      treval:  203.0.113.18...203.0.113.2  IKEv2
      treval:   local:  [203.0.113.18] uses pre-shared key authentication
      treval:   remote: [203.0.113.2] uses pre-shared key authentication
      treval:   child:  10.40.0.0/24 === 10.10.0.0/24 TUNNEL
Security Associations (0 up, 0 connecting):
  none
```

`0 up` : la connexion est connue, rien n'est monté.

### Tréval, une fois de plus

Les quatre pièces du chapitre 8, dans le même ordre. Le tunnel :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-BREZAC"
new entry 'VPN-BREZAC' added
FGT-TREVAL (VPN-BREZAC) # set interface "wan1"
FGT-TREVAL (VPN-BREZAC) # set ike-version 2
FGT-TREVAL (VPN-BREZAC) # set peertype any
FGT-TREVAL (VPN-BREZAC) # set proposal aes256-sha256
FGT-TREVAL (VPN-BREZAC) # set dhgrp 14
FGT-TREVAL (VPN-BREZAC) # set remote-gw 203.0.113.18
FGT-TREVAL (VPN-BREZAC) # set psksecret "Seigle-Fume-4478"
FGT-TREVAL (VPN-BREZAC) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-BREZAC-P2"
new entry 'VPN-BREZAC-P2' added
FGT-TREVAL (VPN-BREZAC-P2) # set phase1name "VPN-BREZAC"
FGT-TREVAL (VPN-BREZAC-P2) # set proposal aes256-sha256
FGT-TREVAL (VPN-BREZAC-P2) # set pfs enable
FGT-TREVAL (VPN-BREZAC-P2) # set dhgrp 14
FGT-TREVAL (VPN-BREZAC-P2) # set src-subnet 10.10.0.0 255.255.255.0
FGT-TREVAL (VPN-BREZAC-P2) # set dst-subnet 10.40.0.0 255.255.255.0
FGT-TREVAL (VPN-BREZAC-P2) # next
FGT-TREVAL (phase2-interface) # end
```

La route et les politiques :

```fortios
FGT-TREVAL # config firewall address
FGT-TREVAL (address) # edit "NET-BREZAC"
new entry 'NET-BREZAC' added
FGT-TREVAL (NET-BREZAC) # set subnet 10.40.0.0 255.255.255.0
FGT-TREVAL (NET-BREZAC) # next
FGT-TREVAL (address) # end
FGT-TREVAL # config router static
FGT-TREVAL (static) # edit 40
new entry '40' added
FGT-TREVAL (40) # set dst 10.40.0.0 255.255.255.0
FGT-TREVAL (40) # set device "VPN-BREZAC"
FGT-TREVAL (40) # next
FGT-TREVAL (static) # end
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 40
new entry '40' added
FGT-TREVAL (40) # set name "Treval-vers-Brezac"
FGT-TREVAL (40) # set srcintf "port1"
FGT-TREVAL (40) # set dstintf "VPN-BREZAC"
FGT-TREVAL (40) # set srcaddr "NET-TREVAL"
FGT-TREVAL (40) # set dstaddr "NET-BREZAC"
FGT-TREVAL (40) # set action accept
FGT-TREVAL (40) # set schedule "always"
FGT-TREVAL (40) # set service "ALL"
FGT-TREVAL (40) # next
FGT-TREVAL (policy) # edit 41
new entry '41' added
FGT-TREVAL (41) # set name "Brezac-vers-Treval"
FGT-TREVAL (41) # set srcintf "VPN-BREZAC"
FGT-TREVAL (41) # set dstintf "port1"
FGT-TREVAL (41) # set srcaddr "NET-BREZAC"
FGT-TREVAL (41) # set dstaddr "NET-TREVAL"
FGT-TREVAL (41) # set action accept
FGT-TREVAL (41) # set schedule "always"
FGT-TREVAL (41) # set service "ALL"
FGT-TREVAL (41) # next
FGT-TREVAL (policy) # end
```

Vous pourriez presque le faire les yeux fermés, non ?

### « Je sais, mais je n'agis pas »

Tout est prêt des deux côtés. Le laboratoire essaie :

```console
root@srv-labo:~# ping -c 2 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.

--- 10.10.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Rien ! Sur le Cisco et le Huawei, le premier paquet suffisait à réveiller le tunnel. Pourquoi pas ici ?

À cause de la dernière ligne du fichier, `auto=add`. Elle signifie « **ajoute** cette connexion à ton carnet », et pas davantage. Nous allons donc appeler nous-mêmes, sous l'oreille d'`ECOUTE` :

```console
root@ecoute:~# tcpdump -i eth0 -n -w brezac.pcap host 203.0.113.18 &
[1] 83
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@gw-brezac:~# ipsec up treval
initiating IKE_SA treval[1] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
authentication of '203.0.113.18' (myself) with pre-shared key
establishing CHILD_SA treval{1}
authentication of '203.0.113.2' with pre-shared key successful
IKE_SA treval[1] established between 203.0.113.18[203.0.113.18]...203.0.113.2[203.0.113.2]
scheduling reauthentication in 10143s
maximum IKE_SA lifetime 10683s
selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/NO_EXT_SEQ
CHILD_SA treval{1} established with SPIs d80f23f7_i 89a277f5_o and TS 10.40.0.0/24 === 10.10.0.0/24
connection 'treval' established successfully
```

Lisez cette sortie lentement : c'est tout le chapitre 8, raconté par l'un des deux participants.

1. `selected proposal: IKE:…` : les deux passerelles sont d'accord sur les algorithmes. C'est `IKE_SA_INIT`.
2. `authentication of '203.0.113.18' (myself)` : je prouve qui je suis. `authentication of '203.0.113.2' … successful` : l'autre aussi, et je le crois. C'est `IKE_AUTH`.
3. `IKE_SA treval[1] established` : la phase 1 est debout. Entre **crochets**, son numéro.
4. `CHILD_SA treval{1} established` : la phase 2 aussi. Entre **accolades**, son numéro, puis ses deux SPI, `_i` pour l'entrant (*in*) et `_o` pour le sortant (*out*), et les sélecteurs.

Crochets pour la phase 1, accolades pour la phase 2 : cette convention est partout dans strongSwan. Au laboratoire d'essayer :

```console
root@srv-labo:~# ping -c 1 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.
64 bytes from 10.10.0.10: icmp_seq=1 ttl=126 time=0.017 ms

--- 10.10.0.10 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
root@srv-labo:~# curl -s http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

*Moulins de Tréval, commandes de farine.* Le seigle peut partir. Sur le fil :

```console
root@ecoute:~# kill %1
root@ecoute:~# 21 packets captured
21 packets received by filter
0 packets dropped by kernel
tcpdump -n -r brezac.pcap | head -n 7
reading from file brezac.pcap, link-type EN10MB (Ethernet), snapshot length 262144
09:02:28.210359 IP 203.0.113.18.500 > 203.0.113.2.500: isakmp: parent_sa ikev2_init[I]
09:02:28.210375 IP 203.0.113.2.500 > 203.0.113.18.500: isakmp: parent_sa ikev2_init[R]
09:02:28.210385 IP 203.0.113.18.500 > 203.0.113.2.500: isakmp: child_sa  ikev2_auth[I]
09:02:28.210394 IP 203.0.113.2.500 > 203.0.113.18.500: isakmp: child_sa  ikev2_auth[R]
09:02:43.710429 IP 203.0.113.2.500 > 203.0.113.18.500: isakmp: parent_sa inf2
09:02:43.710433 IP 203.0.113.18.500 > 203.0.113.2.500: isakmp: parent_sa inf2[IR]
09:02:48.210439 IP 203.0.113.18 > 203.0.113.2: ESP(spi=0x89a277f5,seq=0x1), length 136
[1]+  Done                    tcpdump -i eth0 -n -w brezac.pcap host 203.0.113.18
```

Quatre messages, puis ESP. Les paquets d'un Linux et d'un FortiGate ressemblent à s'y méprendre à ceux d'un Cisco. C'est tout l'intérêt d'une norme.

### L'état des lieux

```console
root@gw-brezac:~# ipsec statusall treval | sed -n '/^Security/,$p'
Security Associations (1 up, 0 connecting):
   treval[1]: ESTABLISHED 60 seconds ago, 203.0.113.18[203.0.113.18]...203.0.113.2[203.0.113.2]
   treval[1]: IKEv2 SPIs: aa00ba311ac966f1_i* 7012ba21f4a626ea_r, pre-shared key reauthentication in 2 hours
   treval[1]: IKE proposal: AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
   treval{1}:  INSTALLED, TUNNEL, reqid 1, ESP SPIs: d80f23f7_i 89a277f5_o
   treval{1}:  AES_CBC_256/HMAC_SHA2_256_128, 663 bytes_i (6 pkts, 40s ago), 477 bytes_o (7 pkts, 40s ago), rekeying in 48 minutes
   treval{1}:   10.40.0.0/24 === 10.10.0.0/24
```

La petite **étoile** à côté du premier SPI désigne le nôtre : Brézac a initié. `reauthentication in 2 hours` et `rekeying in … minutes` annoncent les deux renouvellements, phase 1 et phase 2. Les octets sont comptés dans les deux sens, comme `encaps` et `decaps`.

::: question
Et les réglages du noyau ? Un Linux a bien un pare-feu, des routes… Où se cache le tunnel ?
:::

Excellente question, et la réponse va vous rappeler quelqu'un.

### Le règlement et le registre, pour de vrai

strongSwan ne chiffre **rien**. Il négocie. Une fois l'accord trouvé, il confie le résultat au noyau Linux, dont la partie IPsec s'appelle **xfrm** (pour *transform*, « transformer »). Et le noyau tient exactement les deux carnets du chapitre 5.

D'abord la **SPD**, le règlement :

```console
root@gw-brezac:~# ip xfrm policy list nosock
src 10.40.0.0/24 dst 10.10.0.0/24
	dir out priority 375423
	tmpl src 203.0.113.18 dst 203.0.113.2
		proto esp spi 0x89a277f5 reqid 1 mode tunnel
src 10.10.0.0/24 dst 10.40.0.0/24
	dir fwd priority 375423
	tmpl src 203.0.113.2 dst 203.0.113.18
		proto esp reqid 1 mode tunnel
src 10.10.0.0/24 dst 10.40.0.0/24
	dir in priority 375423
	tmpl src 203.0.113.2 dst 203.0.113.18
		proto esp reqid 1 mode tunnel
```

- `dir out` : ce qui sort de `10.40.0.0/24` vers `10.10.0.0/24` passe par le tunnel (`tmpl`, le modèle à appliquer) ;
- `dir fwd` (*forward*) : ce qui arrive du tunnel pour être **relayé** vers le laboratoire ;
- `dir in` : ce qui arrive du tunnel pour la passerelle **elle-même**.

Ces deux dernières lignes sont aussi une protection. Un paquet qui prétendrait venir de `10.10.0.0/24` sans être passé par le tunnel est jeté : le règlement dit qu'il *devait* être chiffré.

Puis la **SAD**, le registre des contrats :

```console
root@gw-brezac:~# ip xfrm state
src 203.0.113.18 dst 203.0.113.2
	proto esp spi 0x89a277f5 reqid 1 mode tunnel
	replay-window 0 flag af-unspec
	auth-trunc hmac(sha256) 0x9178fa4e961d39e2fecb392ba2c3f5df92d2864c8f76096bba6929d1f3e4fcab 128
	enc cbc(aes) 0x68570ff0ad1dbfa323e899fe73a21ea497c44f746023741d92a50a66d3023f88
	anti-replay context: seq 0x0, oseq 0x7, bitmap 0x00000000
src 203.0.113.2 dst 203.0.113.18
	proto esp spi 0xd80f23f7 reqid 1 mode tunnel
	replay-window 32 flag af-unspec
	auth-trunc hmac(sha256) 0x9178fa4e961d39e2fecb392ba2c3f5df92d2864c8f76096bba6929d1f3e4fcab 128
	enc cbc(aes) 0x68570ff0ad1dbfa323e899fe73a21ea497c44f746023741d92a50a66d3023f88
	anti-replay context: seq 0x6, oseq 0x0, bitmap 0x0000003f
```

Deux contrats, un par sens. Vous reconnaissez les SPI, les algorithmes, la fenêtre anti-rejeu… et après `enc` et `auth-trunc`, en toutes lettres, **les clés**.

::: warning
Ne collez jamais la sortie de `ip xfrm state` dans un courriel ou sur un forum. Avec ces clés et une capture, n'importe qui déchiffre votre trafic : ce sont précisément les deux champs que Wireshark demande pour le faire.
:::

::: info
Notre laboratoire donne la même clé aux deux sens. Une vraie négociation en fabrique une paire **par** sens : sur un vrai Linux, vous lirez quatre valeurs différentes.
:::

Reste une curiosité. Nous n'avons ajouté aucune route sur `GW-BREZAC`. Pourtant :

```console
root@gw-brezac:~# ip rule
0:	from all lookup local
220:	from all lookup 220
32766:	from all lookup main
32767:	from all lookup default
root@gw-brezac:~# ip route show table 220
10.10.0.0/24 via 203.0.113.17 dev eth0 proto static src 10.40.0.1
root@gw-brezac:~# ping -c 1 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.
64 bytes from 10.10.0.10: icmp_seq=1 ttl=127 time=0.015 ms

--- 10.10.0.10 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.015/0.015/0.015/0.000 ms
```

strongSwan range ses routes dans une table à part, la **220**, consultée avant la table principale. Un simple `ip route` ne la montre **pas**. Elle sert surtout au dernier détail, `src 10.40.0.1` : quand la passerelle parle en son propre nom, elle prend son adresse *intérieure*. Avec son adresse publique, elle ne correspondrait pas au sélecteur, et son `ping` partirait en clair.

### Répondre n'est pas appeler

Fermons proprement :

```console
root@gw-brezac:~# ipsec down treval
deleting IKE_SA treval[1] between 203.0.113.18[203.0.113.18]...203.0.113.2[203.0.113.2]
sending DELETE for IKE_SA treval[1]
IKE_SA deleted
IKE_SA [1] closed successfully
root@gw-brezac:~# ip xfrm state
```

`ip xfrm state` ne répond plus rien : le registre est vide. Et le laboratoire se retrouve muet :

```console
root@srv-labo:~# ping -c 2 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.

--- 10.10.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Mais si c'est **Tréval** qui a quelque chose à dire…

```console
root@srv-erp:~# ping -c 2 10.40.0.10
PING 10.40.0.10 (10.40.0.10) 56(84) bytes of data.
64 bytes from 10.40.0.10: icmp_seq=1 ttl=62 time=0.066 ms
64 bytes from 10.40.0.10: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.40.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.041/0.066/0.024 ms
```

Le FortiGate a appelé, et Brézac a décroché. Le journal raconte la scène, vue cette fois de l'autre bout du fil :

```console
root@gw-brezac:~# grep charon /var/log/syslog | tail -n 11 | cut -d ' ' -f 5-
charon: 03[IKE] 203.0.113.2 is initiating an IKE_SA
charon: 03[CFG] selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
charon: 03[CFG] looking for peer configs matching 203.0.113.18[203.0.113.18]...203.0.113.2[203.0.113.2]
charon: 03[CFG] selected peer config 'treval'
charon: 03[IKE] authentication of '203.0.113.2' with pre-shared key successful
charon: 03[IKE] authentication of '203.0.113.18' (myself) with pre-shared key
charon: 03[IKE] IKE_SA treval[2] established between 203.0.113.18[203.0.113.18]...203.0.113.2[203.0.113.2]
charon: 03[IKE] scheduling reauthentication in 9947s
charon: 03[IKE] maximum IKE_SA lifetime 10487s
charon: 04[CFG] selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/NO_EXT_SEQ
charon: 04[IKE] CHILD_SA treval{2} established with SPIs fe559c01_i aa9c9640_o and TS 10.40.0.0/24 === 10.10.0.0/24
```

`203.0.113.2 is initiating an IKE_SA`, puis `looking for peer configs` et `selected peer config 'treval'` : on frappe à la porte, on cherche dans le carnet, on trouve. `auto=add` sait **répondre** ; il ne sait pas **appeler**.

::: remember
Un tunnel qui marche « seulement quand c'est l'autre qui commence », vous l'aviez déjà croisé au chapitre 7 avec des sélecteurs mal recopiés. Chez strongSwan, avant de soupçonner les sélecteurs, regardez la ligne `auto`.
:::

| `auto=` | Au démarrage | Au premier paquet | Si l'autre appelle |
|---|---|---|---|
| `ignore` | rien | rien | ne le connaît pas |
| `add` | rien | rien | répond |
| `route` | tend un piège | appelle | répond |
| `start` | appelle | tunnel déjà monté | répond |

### Tendre un piège

Pour une passerelle, le bon choix est presque toujours `route`. Profitons-en pour lui apprendre à vérifier que Tréval est vivant :

```console
root@gw-brezac:~# sed -i 's/auto=add/auto=route/' /etc/ipsec.conf
root@gw-brezac:~# cat >> /etc/ipsec.conf <<'EOF'
    dpdaction=restart
    dpddelay=10s
EOF
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:~# ipsec status
Routed Connections:
   treval{1}:  ROUTED, TUNNEL, reqid 1
   treval{1}:   10.40.0.0/24 === 10.10.0.0/24
Security Associations (0 up, 0 connecting):
  none
```

`dpddelay=10s` : une question toutes les dix secondes. `dpdaction=restart` : si personne ne répond, on rappelle.

Et un mot nouveau, `ROUTED`. Le règlement est déjà installé dans le noyau, mais le registre est vide. C'est un **piège** (*trap*) : le premier paquet qui tombe dedans fait sonner strongSwan.

```console
root@srv-labo:~# ping -c 3 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.
64 bytes from 10.10.0.10: icmp_seq=2 ttl=126 time=0.017 ms
64 bytes from 10.10.0.10: icmp_seq=3 ttl=126 time=0.017 ms

--- 10.10.0.10 ping statistics ---
3 packets transmitted, 2 received, 33.3333% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

```console
root@gw-brezac:~# grep KNL /var/log/syslog | tail -n 1
Dec 28 09:06:30 gw-brezac charon: 06[KNL] creating acquire job for policy 10.40.0.10/32[icmp/8] === 10.10.0.10/32[icmp] with reqid {1}
root@gw-brezac:~# ipsec status
Routed Connections:
   treval{1}:  ROUTED, TUNNEL, reqid 1
   treval{1}:   10.40.0.0/24 === 10.10.0.0/24
Security Associations (1 up, 0 connecting):
   treval[1]: ESTABLISHED 22 seconds ago, 203.0.113.18[203.0.113.18]...203.0.113.2[203.0.113.2]
   treval{2}:  INSTALLED, TUNNEL, reqid 1, ESP SPIs: f403f766_i f9daa405_o
   treval{2}:   10.40.0.0/24 === 10.10.0.0/24
```

Le noyau a demandé une SA (`creating acquire job`), en précisant quel paquet la réclamait. Le premier `ping` a servi de réveil : il est perdu, les suivants passent. Voilà enfin une passerelle qui se comporte comme les trois autres.

Et le test de l'aspirateur ? Éteignez `GW-BREZAC`, rallumez-le.

```console
root@gw-brezac:~# uptime
Device is powered off
```

```console
root@gw-brezac:~# ipsec status
Routed Connections:
   treval{1}:  ROUTED, TUNNEL, reqid 1
   treval{1}:   10.40.0.0/24 === 10.10.0.0/24
Security Associations (0 up, 0 connecting):
  none
```

```console
root@srv-labo:~# ping -c 3 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.
64 bytes from 10.10.0.10: icmp_seq=2 ttl=126 time=0.017 ms
64 bytes from 10.10.0.10: icmp_seq=3 ttl=126 time=0.017 ms

--- 10.10.0.10 ping statistics ---
3 packets transmitted, 2 received, 33.3333% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

Le service a redémarré avec la machine, le piège s'est retendu, le premier paquet a tout relancé. Tréval gardait pourtant une vieille association en mémoire ; en voyant arriver une négociation toute neuve, il l'a remplacée.

### Un détail qui coûte cher

Comparez deux lignes. Au montage, tout à l'heure, strongSwan annonçait :

```
selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/NO_EXT_SEQ
```

Nous avions demandé la PFS avec le groupe 14. Où est-elle passée ? Avancez la montre de cinquante-cinq minutes, le temps d'un renouvellement :

```console
root@gw-brezac:~# ipsec statusall treval | tail -n 3
   treval{3}:  INSTALLED, TUNNEL, reqid 1, ESP SPIs: cd80af7b_i a904b117_o
   treval{3}:  AES_CBC_256/HMAC_SHA2_256_128/MODP_2048, 0 bytes_i, 0 bytes_o, rekeying in 40 minutes
   treval{3}:   10.40.0.0/24 === 10.10.0.0/24
root@gw-brezac:~# grep 'CHILD_SA' /var/log/syslog | tail -n 8 | cut -d ' ' -f 5-
charon: 11[KNL] creating rekey job for CHILD_SA ESP/0x143f73b5/203.0.113.18
charon: 11[IKE] establishing CHILD_SA treval{3} reqid 1
charon: 11[IKE] inbound CHILD_SA treval{3} established with SPIs cd80af7b_i a904b117_o and TS 10.40.0.0/24 === 10.10.0.0/24
charon: 11[IKE] outbound CHILD_SA treval{3} established with SPIs cd80af7b_i a904b117_o and TS 10.40.0.0/24 === 10.10.0.0/24
charon: 11[IKE] closing CHILD_SA treval{2} with SPIs 143f73b5_i (168 bytes) 64d9010a_o (168 bytes) and TS 10.40.0.0/24 === 10.10.0.0/24
charon: 11[IKE] sending DELETE for ESP CHILD_SA with SPI 143f73b5
charon: 11[IKE] received DELETE for ESP CHILD_SA with SPI 64d9010a
charon: 11[IKE] CHILD_SA closed
```

La voilà : `AES_CBC_256/HMAC_SHA2_256_128/MODP_2048`. En IKEv2, la **première** phase 2 voyage à l'intérieur d'`IKE_AUTH`, qui ne transporte pas de valeur Diffie-Hellman : elle utilise celle qui vient d'être échangée, toute fraîche. La PFS ne sert qu'à partir du premier renouvellement.

::: warning
Conséquence sournoise : un désaccord sur le groupe PFS ne se voit **pas** au montage. Le tunnel naît, tout le monde applaudit, et il tombe trois quarts d'heure plus tard. Un tunnel qui meurt toujours au bout du même délai, un peu inférieur à la durée de vie de la phase 2 : comparez les groupes PFS.
:::

Au passage, vous venez de lire un renouvellement complet : on construit le nouveau contrat (`inbound`, puis `outbound`), on ferme l'ancien, et l'on se dit au revoir dans les deux sens.

### Le dictionnaire, colonne Linux

| L'idée | strongSwan | Rappel chez Cisco |
|---|---|---|
| Phase 1 | `ike=` | `ikev2 proposal` |
| Phase 2 et PFS | `esp=` | `transform-set`, `set pfs` |
| Correspondant | `right=` | `set peer` |
| Clé | `/etc/ipsec.secrets` | `keyring` |
| Quoi protéger | `leftsubnet=`, `rightsubnet=` | crypto ACL |
| Voir | `ipsec statusall`, `ip xfrm state` | `show crypto ikev2 sa`, `show crypto ipsec sa` |
| Effacer | `ipsec down nom` | `clear crypto session` |
| Journal | `/var/log/syslog`, lignes `charon` | `show logging` |

::: info
strongSwan a aussi une interface plus récente, `swanctl`, avec un autre format de fichier. Les idées sont les mêmes, les noms à peine différents. Nous gardons `ipsec.conf` : c'est lui que vous trouverez sur la plupart des serveurs déjà en service.
:::

### Exercice : quatre essais ratés

Un stagiaire du laboratoire a « essayé des trucs ». Il a laissé quatre configurations dans `/root`. Préparez-les sans regarder :

```console
root@gw-brezac:~# cd /root
root@gw-brezac:~# for n in 0 1 2 3 4; do cp /etc/ipsec.conf essai-$n.conf; cp /etc/ipsec.secrets essai-$n.secrets; done
root@gw-brezac:~# sed -i 's/^    ike=.*/    ike=aes256-sha256-ecp256!/' essai-1.conf
root@gw-brezac:~# sed -i 's/Fume/Fumee/' essai-2.secrets
root@gw-brezac:~# sed -i 's/leftsubnet=10.40/leftsubnet=10.4/' essai-3.conf
root@gw-brezac:~# sed -i 's/^    esp=.*/    esp=aes128-sha1!/' essai-4.conf
```

Chacune contient **une** faute, et une seule. Pour chaque essai, dites, d'après la sortie seulement : quel message a échoué, et quelle ligne de la feuille vous iriez vérifier.

**Essai 1**

```console
root@gw-brezac:~# cp essai-1.conf /etc/ipsec.conf
root@gw-brezac:~# cp essai-1.secrets /etc/ipsec.secrets
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:~# ipsec up treval
initiating IKE_SA treval[1] to 203.0.113.2
received NO_PROPOSAL_CHOSEN notify error
establishing connection 'treval' failed
```

**Essai 2**

```console
root@gw-brezac:~# cp essai-2.conf /etc/ipsec.conf
root@gw-brezac:~# cp essai-2.secrets /etc/ipsec.secrets
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:~# ipsec up treval
initiating IKE_SA treval[1] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
authentication of '203.0.113.18' (myself) with pre-shared key
establishing CHILD_SA treval{2} reqid 1
received AUTHENTICATION_FAILED notify error
establishing connection 'treval' failed
```

**Essai 3**

```console
root@gw-brezac:~# cp essai-3.conf /etc/ipsec.conf
root@gw-brezac:~# cp essai-3.secrets /etc/ipsec.secrets
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:~# ipsec up treval
initiating IKE_SA treval[1] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
authentication of '203.0.113.18' (myself) with pre-shared key
establishing CHILD_SA treval{2} reqid 1
authentication of '203.0.113.2' with pre-shared key successful
IKE_SA treval[1] established between 203.0.113.18[203.0.113.18]...203.0.113.2[203.0.113.2]
scheduling reauthentication in 9841s
maximum IKE_SA lifetime 10381s
received TS_UNACCEPTABLE notify, no CHILD_SA built
failed to establish CHILD_SA, keeping IKE_SA
establishing connection 'treval' failed
```

**Essai 4**

```console
root@gw-brezac:~# cp essai-4.conf /etc/ipsec.conf
root@gw-brezac:~# cp essai-4.secrets /etc/ipsec.secrets
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:~# ipsec up treval
initiating IKE_SA treval[1] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
authentication of '203.0.113.18' (myself) with pre-shared key
establishing CHILD_SA treval{2} reqid 1
authentication of '203.0.113.2' with pre-shared key successful
IKE_SA treval[1] established between 203.0.113.18[203.0.113.18]...203.0.113.2[203.0.113.2]
scheduling reauthentication in 9808s
maximum IKE_SA lifetime 10348s
received NO_PROPOSAL_CHOSEN notify, no CHILD_SA built
failed to establish CHILD_SA, keeping IKE_SA
establishing connection 'treval' failed
```

#### Correction

Une seule question à se poser : **jusqu'où est-on allé ?**

1. Pas même de `selected proposal`. On est tombé dès `IKE_SA_INIT` : les algorithmes ou le groupe de la **phase 1**.
2. Proposition acceptée, puis `AUTHENTICATION_FAILED`. L'autre n'a pas cru à notre preuve : la **clé**, ou l'identité.
3. `IKE_SA established`, puis `TS_UNACCEPTABLE`. *TS* pour *traffic selectors* : les **réseaux** ne sont pas en miroir.
4. `IKE_SA established`, puis `NO_PROPOSAL_CHOSEN`. Même mot que l'essai 1, mais **après** la phase 1 : ce sont les algorithmes de la **phase 2**.

Les essais 1 et 4 affichent la même erreur pour deux causes différentes. C'est l'endroit où elle apparaît qui parle, pas son nom. Vérifions :

```console
root@gw-brezac:~# for n in 1 2 3 4; do diff essai-0.conf essai-$n.conf; diff essai-0.secrets essai-$n.secrets; done
8c8
<     ike=aes256-sha256-modp2048!
---
>     ike=aes256-sha256-ecp256!
1c1
< 203.0.113.18 203.0.113.2 : PSK "Seigle-Fume-4478"
---
> 203.0.113.18 203.0.113.2 : PSK "Seigle-Fumee-4478"
5c5
<     leftsubnet=10.40.0.0/24
---
>     leftsubnet=10.4.0.0/24
9c9
<     esp=aes256-sha256-modp2048!
---
>     esp=aes128-sha1!
```

`10.4` au lieu de `10.40`, un *e* de trop à « fumé »… De vraies fautes de fin de journée. On remet tout en place :

```console
root@gw-brezac:~# cp essai-0.conf /etc/ipsec.conf
root@gw-brezac:~# cp essai-0.secrets /etc/ipsec.secrets
root@gw-brezac:~# rm essai-*
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
```

```console
root@srv-labo:~# ping -c 3 10.10.0.10
PING 10.10.0.10 (10.10.0.10) 56(84) bytes of data.
64 bytes from 10.10.0.10: icmp_seq=2 ttl=126 time=0.017 ms
64 bytes from 10.10.0.10: icmp_seq=3 ttl=126 time=0.017 ms

--- 10.10.0.10 ping statistics ---
3 packets transmitted, 2 received, 33.3333% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

::: summary
- **strongSwan** : `/etc/ipsec.conf` pour la connexion, `/etc/ipsec.secrets` pour les clés. `left` est local, `right` est distant.
- Le `!` après une proposition : « ceci, et rien d'autre ».
- `treval[1]` est une phase 1, `treval{1}` une phase 2.
- strongSwan négocie, le **noyau** chiffre : `ip xfrm policy` montre la SPD, `ip xfrm state` la SAD… avec les clés.
- Ses routes sont dans la **table 220**.
- `auto=add` répond sans appeler ; `auto=route` tend un piège ; `auto=start` appelle au démarrage.
- En IKEv2, la **PFS** n'agit qu'au premier renouvellement : un désaccord se paie avec retard.
- Devant un échec : **jusqu'où est-on allé ?**
:::
