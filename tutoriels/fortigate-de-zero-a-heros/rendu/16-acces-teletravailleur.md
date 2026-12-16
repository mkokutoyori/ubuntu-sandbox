## L'accès du télétravailleur

Marie Durand, de la direction, travaille deux jours par semaine de chez elle. Elle a besoin des dossiers de l'agence, mais il est hors de question d'exposer les serveurs sur Internet. La réponse est la même que pour Valmont : un tunnel chiffré. Mais il y a une différence de taille.

Valmont est un site **fixe** : son adresse publique est connue, et on peut déclarer d'avance l'autre bout du tunnel. Marie, elle, se connecte depuis son domicile, une gare, un hôtel : on ne connaît **jamais d'avance** son adresse. On appelle cela un accès **dial-up** (ou *accès distant*) : le FortiGate attend que les clients viennent à lui.

### Ce qui change par rapport au site à site

| | Site à site | Accès distant |
|---|-------------|---------------|
| Adresse de l'autre bout | connue, déclarée (`remote-gw`) | inconnue (`type dynamic`) |
| Qui s'authentifie | les équipements | **la personne** (identifiant et mot de passe) |
| Adresse dans le réseau | celle du poste, inchangée | une adresse **attribuée** par le FortiGate |
| Sélecteurs de phase 2 | fixés | tout le trafic autorisé par les politiques |

Deux nouveautés : le FortiGate **donne** une adresse au client (le *mode config*), et **vérifie l'identité** de la personne (l'*XAuth*) en plus du secret partagé.

### Le portable de Marie

Dans le laboratoire, le poste de Marie est `PORTABLE` : un PC sous Linux, branché chez son fournisseur d'accès comme n'importe quelle box. Il a une adresse publique, une route par défaut vers l'opérateur, et il joint déjà l'adresse publique de l'agence, `203.0.113.2` — en clair, pour l'instant :

```console
[root@portable ~]# ip -4 addr show eth0
2: eth0: <BROADCAST,UP,MULTICAST,LOWER_UP> mtu 1500 qdisc fq_codel state UP group default qlen 1000
    link/ether 02:00:00:00:00:48 brd ff:ff:ff:ff:ff:ff
    inet 203.0.113.10/30 brd 203.0.113.11 scope global eth0
       valid_lft forever preferred_lft forever
[root@portable ~]# ip route
203.0.113.8/30 dev eth0 proto kernel scope link src 203.0.113.10
default via 203.0.113.9 dev eth0 proto static
[root@portable ~]# ping -c 2 203.0.113.2
PING 203.0.113.2 (203.0.113.2) 56(84) bytes of data.
64 bytes from 203.0.113.2: icmp_seq=1 ttl=63 time=0.008 ms
64 bytes from 203.0.113.2: icmp_seq=2 ttl=63 time=0.005 ms

--- 203.0.113.2 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.005/0.006/0.008/0.001 ms
```

Pour monter le tunnel, il lui faut un **client VPN IPsec**. En entreprise, ce serait souvent FortiClient ; ici nous utilisons **strongSwan**, le client IPsec libre que l'on installe sur n'importe quel Linux. Les deux parlent le même protocole : ce que nous configurons côté FortiGate est exactement ce qu'attendrait FortiClient.

### L'utilisateur et son groupe

Pour qu'une personne puisse s'authentifier, elle doit exister. Nous créons un compte local sur le FortiGate, puis un **groupe** qui rassemble les télétravailleurs :

```fortios
FGT-01 # config user local
FGT-01 (local) # edit "marie.durand"
new entry 'marie.durand' added
FGT-01 (marie.durand) # set type password
FGT-01 (marie.durand) # set passwd "Direction2026!"
FGT-01 (marie.durand) # set status enable
FGT-01 (marie.durand) # next
FGT-01 (local) # end
FGT-01 # config user group
FGT-01 (group) # edit "GRP-Teletravailleurs"
new entry 'GRP-Teletravailleurs' added
FGT-01 (GRP-Teletravailleurs) # set member "marie.durand"
FGT-01 (GRP-Teletravailleurs) # next
FGT-01 (group) # end
FGT-01 # show user group "GRP-Teletravailleurs"
config user group
    edit "GRP-Teletravailleurs"
        set member "marie.durand"
    next
end
```

Pourquoi un groupe ? Parce qu'on autorise rarement des personnes une à une. On écrit « le groupe des télétravailleurs peut accéder au LAN » : le jour où une collègue arrive, on l'ajoute au groupe, sans toucher aux politiques.

### La phase 1 « dial-up » et sa politique

Côté `FGT-01`, la phase 1 change : on ne donne pas d'adresse distante, on dit `type dynamic`, et on précise la plage d'adresses à distribuer :

```fortios
FGT-01 # config firewall address
FGT-01 (address) # edit "NET-VPN-Clients"
new entry 'NET-VPN-Clients' added
FGT-01 (NET-VPN-Clients) # set subnet 192.168.200.0 255.255.255.0
FGT-01 (NET-VPN-Clients) # next
FGT-01 (address) # end
FGT-01 # config vpn ipsec phase1-interface
FGT-01 (phase1-interface) # edit "VPN-Teletravail"
new entry 'VPN-Teletravail' added
FGT-01 (VPN-Teletravail) # set type dynamic
FGT-01 (VPN-Teletravail) # set interface "wan1"
FGT-01 (VPN-Teletravail) # set ike-version 1
FGT-01 (VPN-Teletravail) # set mode aggressive
FGT-01 (VPN-Teletravail) # set peertype any
FGT-01 (VPN-Teletravail) # set net-device disable
FGT-01 (VPN-Teletravail) # set mode-cfg enable
FGT-01 (VPN-Teletravail) # set proposal aes256-sha256
FGT-01 (VPN-Teletravail) # set dhgrp 14
FGT-01 (VPN-Teletravail) # set xauthtype auto
FGT-01 (VPN-Teletravail) # set authusrgrp "GRP-Teletravailleurs"
FGT-01 (VPN-Teletravail) # set psksecret "CleTeletravail2026!"
FGT-01 (VPN-Teletravail) # set ipv4-start-ip 192.168.200.10
FGT-01 (VPN-Teletravail) # set ipv4-end-ip 192.168.200.50
FGT-01 (VPN-Teletravail) # set ipv4-netmask 255.255.255.0
FGT-01 (VPN-Teletravail) # set ipv4-split-include "LAN-Postes"
FGT-01 (VPN-Teletravail) # set ipv4-dns-server1 192.168.10.1
FGT-01 (VPN-Teletravail) # set dpd on-idle
FGT-01 (VPN-Teletravail) # next
FGT-01 (phase1-interface) # end
FGT-01 # config vpn ipsec phase2-interface
FGT-01 (phase2-interface) # edit "VPN-Teletravail-P2"
new entry 'VPN-Teletravail-P2' added
FGT-01 (VPN-Teletravail-P2) # set phase1name "VPN-Teletravail"
FGT-01 (VPN-Teletravail-P2) # set proposal aes256-sha256
FGT-01 (VPN-Teletravail-P2) # set pfs enable
FGT-01 (VPN-Teletravail-P2) # set dhgrp 14
FGT-01 (VPN-Teletravail-P2) # next
FGT-01 (phase2-interface) # end
FGT-01 # config firewall policy
FGT-01 (policy) # edit 30
new entry '30' added
FGT-01 (30) # set name "Teletravail-vers-LAN"
FGT-01 (30) # set srcintf "VPN-Teletravail"
FGT-01 (30) # set dstintf "port1"
FGT-01 (30) # set srcaddr "NET-VPN-Clients"
FGT-01 (30) # set dstaddr "LAN-Postes"
FGT-01 (30) # set groups "GRP-Teletravailleurs"
FGT-01 (30) # set action accept
FGT-01 (30) # set schedule "always"
FGT-01 (30) # set service "ALL"
FGT-01 (30) # set logtraffic all
FGT-01 (30) # next
FGT-01 (policy) # end
FGT-01 # show vpn ipsec phase1-interface VPN-Teletravail
config vpn ipsec phase1-interface
    edit "VPN-Teletravail"
        set interface "wan1"
        set ike-version 1
        set type dynamic
        set mode aggressive
        set peertype any
        set psksecret ENC BQMXIAwjNlkBCBsUBQ1GVVYbUg==
        set proposal aes256-sha256
        set dhgrp 14
        set dpd on-idle
        set net-device disable
        set mode-cfg enable
        set authusrgrp "GRP-Teletravailleurs"
        set ipv4-start-ip 192.168.200.10
        set ipv4-end-ip 192.168.200.50
        set ipv4-netmask 255.255.255.0
        set ipv4-split-include "LAN-Postes"
        set ipv4-dns-server1 192.168.10.1
        set xauthtype auto
    next
end
```

Les paramètres nouveaux :

- `type dynamic` et `peertype any` : on attend des clients quelconques, dont on ne connaît ni l'adresse ni l'identifiant IKE ;
- `ike-version 1` et `mode aggressive` : c'est le mode d'échange des clients nomades en IKEv1 ; le client se présente dès le premier message, ce qui permet au FortiGate de choisir la bonne phase 1 sans connaître son adresse ;
- `xauthtype auto` et `authusrgrp "GRP-Teletravailleurs"` : après le secret partagé, le FortiGate demande **l'identifiant et le mot de passe** de la personne (l'*XAuth*), et n'admet que les membres du groupe ;
- `mode-cfg enable` : le FortiGate attribue une adresse au client ;
- `ipv4-start-ip` / `ipv4-end-ip` : la plage `192.168.200.10-50`, à part de tous nos autres réseaux ;
- `ipv4-split-include "LAN-Postes"` : on annonce au client **uniquement** les réseaux à joindre par le tunnel (voir plus bas) ;
- `ipv4-dns-server1` : le serveur DNS que le client utilisera tant que le tunnel est monté.

::: warning
Le FortiGate n'admet que ce qu'il déclare. Un client qui se présente en mode principal (`main`) au lieu du mode agressif, ou en IKEv2, ne reçoit **aucune réponse** : il réessaie, puis abandonne. Un client qui ne fait pas d'XAuth est refusé. Quand un télétravailleur « n'arrive pas à se connecter », c'est la première chose à comparer.
:::

::: warning
Le mode agressif a une faiblesse connue : avec une clé partagée par tout le groupe, l'identité circule en clair et un attaquant qui capture l'échange peut tenter de deviner la clé hors ligne. C'est pourquoi la clé de groupe doit être longue, et pourquoi l'XAuth (un mot de passe **par personne**) n'est pas optionnelle. En production, on préfère aujourd'hui IKEv2 avec une authentification EAP ou des certificats.
:::

Remarquez aussi la politique 30 : elle autorise `NET-VPN-Clients` vers `LAN-Postes`, **et** exige l'appartenance au groupe (`set groups`). Deux protections superposées : il faut avoir réussi à monter le tunnel **et** être la bonne personne.

### Le client se connecte

Sur le portable, on installe strongSwan. Le paquet n'est pas présent d'origine sur Ubuntu :

```console
[root@portable ~]# apt install -y strongswan
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following NEW packages will be installed:
  strongswan
0 upgraded, 1 newly installed, 0 to remove and 0 not upgraded.
Selecting previously unselected package strongswan.
Preparing to unpack .../strongswan_5.9.5-2ubuntu2_amd64.deb ...
Unpacking strongswan (5.9.5-2ubuntu2) ...
Setting up strongswan (5.9.5-2ubuntu2) ...
[root@portable ~]# ipsec version
Linux strongSwan U5.9.5/K5.15.0-130-generic
University of Applied Sciences Rapperswil, Switzerland
See 'ipsec --copyright' for copyright information.
```

La configuration tient en deux fichiers. `/etc/ipsec.conf` décrit la connexion, `/etc/ipsec.secrets` contient les secrets — c'est pour cela que ce second fichier n'est lisible que par `root`. On ajoute la connexion `siege`, puis on demande à strongSwan de **recharger** sa configuration : il ne relit pas le fichier tout seul.

```console
[root@portable ~]# cat <<'EOF' >> /etc/ipsec.conf

conn siege
    keyexchange=ikev1
    aggressive=yes
    left=%defaultroute
    leftsourceip=%config
    leftauth=psk
    leftauth2=xauth
    xauth_identity=marie.durand
    right=203.0.113.2
    rightauth=psk
    rightsubnet=192.168.10.0/24
    ike=aes256-sha256-modp2048!
    esp=aes256-sha256-modp2048!
    auto=add
EOF
[root@portable ~]# cat <<'EOF' >> /etc/ipsec.secrets
: PSK "CleTeletravail2026!"
marie.durand : XAUTH "Direction2026!"
EOF
[root@portable ~]# ipsec reload
Reloading strongSwan IPsec configuration...
[root@portable ~]# ipsec statusall siege
Status of IKE charon daemon (strongSwan 5.9.5, Linux 5.15.0-130-generic, x86_64):
  uptime: 0 seconds, since Dec 16 11:21:30 2026
  worker threads: 11 of 16 idle, 5/0/0/0 working, job queue: 0/0/0/0, scheduled: 0
  loaded plugins: charon aesni aes rc2 sha2 sha1 md5 mgf1 random nonce x509 revocation constraints pubkey pkcs1 pkcs7 pkcs8 pkcs12 pgp dnskey sshkey pem openssl fips-prf gmp agent xcbc hmac gcm drbg attr kernel-netlink resolve socket-default connmark stroke updown eap-mschapv2 xauth-generic counters
Listening IP addresses:
  203.0.113.10
Connections:
       siege:  %any...203.0.113.2  IKEv1 Aggressive
       siege:   local:  uses pre-shared key authentication
       siege:   local:  uses XAuth authentication: any with XAuth identity 'marie.durand'
       siege:   remote: [203.0.113.2] uses pre-shared key authentication
       siege:   child:  dynamic === 192.168.10.0/24 TUNNEL
Security Associations (0 up, 0 connecting):
  no match
```

Chaque ligne répond à un paramètre du FortiGate :

| `ipsec.conf` | Rôle | Côté FortiGate |
|--------------|------|----------------|
| `keyexchange=ikev1`, `aggressive=yes` | IKEv1 en mode agressif | `ike-version 1`, `mode aggressive` |
| `left=%defaultroute` | sortir par la route par défaut, quelle que soit l'adresse du jour | `type dynamic` |
| `leftauth=psk`, `rightauth=psk` | le secret partagé du groupe, dans `ipsec.secrets` | `psksecret` |
| `leftauth2=xauth`, `xauth_identity=marie.durand` | puis l'identifiant et le mot de passe de Marie | `xauthtype auto`, `authusrgrp` |
| `leftsourceip=%config` | demander une adresse au FortiGate | `mode-cfg enable` et la plage |
| `right=203.0.113.2` | l'adresse publique de l'agence | `interface "wan1"` |
| `rightsubnet=192.168.10.0/24` | ce qu'on veut joindre par le tunnel | `ipv4-split-include` |
| `ike=…`, `esp=…` | les mêmes algorithmes, le `!` interdisant tout autre choix | `proposal`, `dhgrp`, `pfs` |

`ipsec statusall` confirme que la connexion est chargée, avec ses deux tours d'authentification : le secret partagé, puis l'XAuth. Il ne reste qu'à monter le tunnel :

```console
[root@portable ~]# ipsec up siege
initiating Aggressive Mode IKE_SA siege[1] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
XAuth authentication of 'marie.durand' (myself) successful
IKE_SA siege[1] established between 203.0.113.10[203.0.113.10]...203.0.113.2[203.0.113.2]
scheduling reauthentication in 10242s
maximum IKE_SA lifetime 10782s
installing DNS server 192.168.10.1 to /etc/resolv.conf
installing new virtual IP 192.168.200.10
selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/MODP_2048/NO_EXT_SEQ
CHILD_SA siege{1} established with SPIs 0dabc914_i 9a7eba3d_o and TS 192.168.200.10/32 === 192.168.10.0/24
connection 'siege' established successfully
```

Chaque ligne raconte une étape : la phase 1 en mode agressif et la proposition retenue, l'authentification XAuth de Marie, l'adresse DNS et l'**adresse virtuelle** reçues du FortiGate, enfin la phase 2 (`CHILD_SA`) avec ses deux SPI et ses sélecteurs : `192.168.200.10/32 === 192.168.10.0/24`.

L'adresse reçue est posée sur l'interface du portable, en `/32`, à côté de son adresse publique. Elle est prise dans la plage que nous avons définie :

```console
[root@portable ~]# ip -4 addr show eth0
2: eth0: <BROADCAST,UP,MULTICAST,LOWER_UP> mtu 1500 qdisc fq_codel state UP group default qlen 1000
    link/ether 02:00:00:00:00:48 brd ff:ff:ff:ff:ff:ff
    inet 203.0.113.10/30 brd 203.0.113.11 scope global eth0
       valid_lft forever preferred_lft forever
    inet 192.168.200.10/32 scope global eth0
       valid_lft forever preferred_lft forever
```

Côté `FGT-01`, la liste des passerelles IKE nomme le client et son adresse :

```fortios
FGT-01 # diagnose vpn ike gateway list
vd: root/0
name: VPN-Valmont
version: 2
interface: wan1 0
addr: 0.0.0.0:500 -> 203.0.113.6:500
created: 1s ago
IKE SA: created 1/1
IPsec SA: created 1/1
------------------------------------------------------
vd: root/0
name: VPN-Teletravail
version: 1
interface: wan1 0
addr: 0.0.0.0:500 -> 0.0.0.0:500
created: 0s ago
xauth-user: marie.durand
assigned IPv4 address: 192.168.200.10/255.255.255.0
IKE SA: created 0/0
IPsec SA: created 0/1
```

(`xauth-user: marie.durand` : c'est bien **elle** qui est connectée, pas seulement un poste qui connaît le secret.) Et maintenant la preuve par le ping : le portable joint un poste du LAN.

```console
[root@portable ~]# ping -c 3 192.168.10.10
PING 192.168.10.10 (192.168.10.10) 56(84) bytes of data.
64 bytes from 192.168.10.10: icmp_seq=1 ttl=63 time=0.011 ms
64 bytes from 192.168.10.10: icmp_seq=2 ttl=63 time=0.011 ms
64 bytes from 192.168.10.10: icmp_seq=3 ttl=63 time=0.011 ms

--- 192.168.10.10 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.011/0.011/0.011/0.000 ms
```

### Split tunneling : tout le trafic ou seulement le nôtre ?

Que se passe-t-il quand Marie ouvre un site web ? Deux choix possibles :

- **Tunnel complet** : *tout* son trafic passe par l'agence, y compris la vidéo de ses enfants. L'entreprise voit et contrôle tout, mais la liaison est chargée.
- **Split tunneling** : seul le trafic **vers les réseaux de l'entreprise** passe par le tunnel ; le reste sort directement par la connexion de Marie.

Nous avons choisi le second (`ipv4-split-include`). Les tables de routage du portable le montrent :

```console
[root@portable ~]# ip route
203.0.113.8/30 dev eth0 proto kernel scope link src 203.0.113.10
default via 203.0.113.9 dev eth0 proto static
[root@portable ~]# ip rule
0:	from all lookup local
220:	from all lookup 220
32766:	from all lookup main
32767:	from all lookup default
[root@portable ~]# ip route show table 220
192.168.10.0/24 via 203.0.113.9 dev eth0 proto static src 192.168.200.10
```

La route par défaut n'a pas bougé : elle sort toujours vers l'opérateur, `203.0.113.9`. strongSwan a ajouté une **règle** (`220: from all lookup 220`) qui fait consulter une table à part, la table 220, avant la table principale ; elle ne contient qu'une route, celle du LAN de l'agence, avec comme adresse source l'adresse virtuelle. Tout ce qui part vers `192.168.10.0/24` sort donc avec `192.168.200.10` et est chiffré ; le reste ne passe pas par le tunnel.

::: warning
Le split tunneling soulage la liaison, mais il a un coût de sécurité : le poste de Marie est à la fois sur le réseau de l'agence **et** directement sur Internet, hors de la protection du pare-feu. S'il est compromis, il devient un pont vers l'intérieur. Les politiques d'entreprise strictes exigent le tunnel complet. C'est un compromis, à documenter et à faire valider.
:::

### Fermer le tunnel

Quand Marie a fini sa journée, elle ferme le tunnel. L'adresse virtuelle, la route de la table 220 et le serveur DNS disparaissent avec lui :

```console
[root@portable ~]# ipsec down siege
closing CHILD_SA siege{1} with SPIs 0dabc914_i (252 bytes) 9a7eba3d_o (252 bytes) and TS 192.168.200.10/32 === 192.168.10.0/24
sending DELETE for ESP CHILD_SA with SPI 0dabc914
deleting IKE_SA siege[1] between 203.0.113.10[203.0.113.10]...203.0.113.2[203.0.113.2]
sending DELETE for IKE_SA siege[1]
IKE_SA [1] closed successfully
[root@portable ~]# ip -4 addr show eth0
2: eth0: <BROADCAST,UP,MULTICAST,LOWER_UP> mtu 1500 qdisc fq_codel state UP group default qlen 1000
    link/ether 02:00:00:00:00:48 brd ff:ff:ff:ff:ff:ff
    inet 203.0.113.10/30 brd 203.0.113.11 scope global eth0
       valid_lft forever preferred_lft forever
```

::: summary
- Un **accès distant** (dial-up) se monte avec `type dynamic` : le FortiGate attend des clients dont il ne connaît pas l'adresse.
- Le **mode config** attribue une adresse au client ; l'**XAuth** authentifie la personne (identifiant, mot de passe, appartenance à un groupe).
- Les droits se donnent à un **groupe** d'utilisateurs, et la politique exige cette appartenance.
- Le **split tunneling** n'envoie dans le tunnel que les réseaux de l'entreprise ; c'est plus léger et moins sûr que le tunnel complet.
- `diagnose vpn ike gateway list` montre qui est connecté et quelle adresse il a reçue.
- Le client doit parler **exactement** ce que le FortiGate déclare : version d'IKE, mode d'échange, XAuth. Sinon il n'obtient pas de réponse, ou il est refusé.
:::
