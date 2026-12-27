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
root@portable:~# ip -4 addr show eth0
2: eth0: <BROADCAST,UP,MULTICAST,LOWER_UP> mtu 1500 qdisc fq_codel state UP group default qlen 1000
    inet 203.0.113.10/30 brd 203.0.113.11 scope global eth0
       valid_lft forever preferred_lft forever
root@portable:~# ip route
default via 203.0.113.9 dev eth0 proto static
203.0.113.8/30 dev eth0 proto kernel scope link src 203.0.113.10
root@portable:~# ping -c 2 203.0.113.2
PING 203.0.113.2 (203.0.113.2) 56(84) bytes of data.
64 bytes from 203.0.113.2: icmp_seq=1 ttl=63 time=0.005 ms
64 bytes from 203.0.113.2: icmp_seq=2 ttl=63 time=0.005 ms

--- 203.0.113.2 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.005/0.005/0.005/0.000 ms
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
        set type dynamic
        set mode aggressive
        set peertype any
        set psksecret ENC BQMXIAwjNlkBCBsUBQ1GVVYbUmVjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11
        set proposal aes256-sha256
        set dhgrp 14
        set dpd on-idle
        set mode-cfg enable
        set xauthtype auto
        set authusrgrp "GRP-Teletravailleurs"
        set ipv4-start-ip 192.168.200.10
        set ipv4-end-ip 192.168.200.50
        set ipv4-netmask 255.255.255.0
        set ipv4-split-include "LAN-Postes"
        set ipv4-dns-server1 192.168.10.1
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
root@portable:~# apt install -y strongswan
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following NEW packages will be installed:
  strongswan
0 upgraded, 1 newly installed, 0 to remove and 78 not upgraded.
Selecting previously unselected package strongswan.
Preparing to unpack .../strongswan_5.9.5-2ubuntu2.8_amd64.deb ...
Unpacking strongswan (5.9.5-2ubuntu2.8) ...
Setting up strongswan (5.9.5-2ubuntu2.8) ...
root@portable:~# ipsec version
Linux strongSwan U5.9.5/K5.15.0-130-generic
University of Applied Sciences Rapperswil, Switzerland
See 'ipsec --copyright' for copyright information.
```

La configuration tient en deux fichiers. `/etc/ipsec.conf` décrit la connexion, `/etc/ipsec.secrets` contient les secrets — c'est pour cela que ce second fichier n'est lisible que par `root`. On ajoute la connexion `siege`, puis on demande à strongSwan de **recharger** sa configuration : il ne relit pas le fichier tout seul.

```console
root@portable:~# cat <<'EOF' >> /etc/ipsec.conf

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
root@portable:~# cat <<'EOF' >> /etc/ipsec.secrets
: PSK "CleTeletravail2026!"
marie.durand : XAUTH "Direction2026!"
EOF
root@portable:~# ipsec reload
Reloading strongSwan IPsec configuration...
root@portable:~# ipsec statusall siege
Status of IKE charon daemon (strongSwan 5.9.5, Linux 5.15.0-130-generic, x86_64):
  uptime: 0 seconds, since Dec 22 07:30:28 2026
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
root@portable:~# ipsec up siege
initiating Aggressive Mode IKE_SA siege[1] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
XAuth authentication of 'marie.durand' (myself) successful
IKE_SA siege[1] established between 203.0.113.10[203.0.113.10]...203.0.113.2[203.0.113.2]
scheduling reauthentication in 9992s
maximum IKE_SA lifetime 10532s
installing DNS server 192.168.10.1 to /etc/resolv.conf
installing new virtual IP 192.168.200.10
selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/MODP_2048/NO_EXT_SEQ
CHILD_SA siege{1} established with SPIs 60d9227a_i d9f924be_o and TS 192.168.200.10/32 === 192.168.10.0/24
connection 'siege' established successfully
```

Chaque ligne raconte une étape : la phase 1 en mode agressif et la proposition retenue, l'authentification XAuth de Marie, l'adresse DNS et l'**adresse virtuelle** reçues du FortiGate, enfin la phase 2 (`CHILD_SA`) avec ses deux SPI et ses sélecteurs : `192.168.200.10/32 === 192.168.10.0/24`.

L'adresse reçue est posée sur l'interface du portable, en `/32`, à côté de son adresse publique. Elle est prise dans la plage que nous avons définie :

```console
root@portable:~# ip -4 addr show eth0
2: eth0: <BROADCAST,UP,MULTICAST,LOWER_UP> mtu 1500 qdisc fq_codel state UP group default qlen 1000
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
interface: wan1 8
addr: 203.0.113.2:500 -> 203.0.113.6:500
created: 1s ago
IKE SA: created 1/1
IPsec SA: created 1/1
------------------------------------------------------
vd: root/0
name: VPN-Teletravail_0
version: 1
interface: wan1 8
addr: 203.0.113.2:500 -> 203.0.113.10:500
created: 0s ago
xauth-user: marie.durand
assigned IPv4 address: 192.168.200.10/255.255.255.0
IKE SA: created 1/1
IPsec SA: created 1/1
```

`VPN-Teletravail_0` est la première connexion ouverte par le tunnel `VPN-Teletravail` ; un second télétravailleur apparaîtrait sous le nom `VPN-Teletravail_1`. La ligne `addr:` donne les deux bouts, celui du pare-feu et celui du portable. Et `xauth-user: marie.durand` prouve que c'est bien **elle** qui est connectée, pas seulement un poste qui connaît le secret. Et maintenant la preuve par le ping : le portable joint un poste du LAN.

```console
root@portable:~# ping -c 3 192.168.10.10
PING 192.168.10.10 (192.168.10.10) 56(84) bytes of data.
64 bytes from 192.168.10.10: icmp_seq=1 ttl=63 time=0.012 ms
64 bytes from 192.168.10.10: icmp_seq=2 ttl=63 time=0.012 ms
64 bytes from 192.168.10.10: icmp_seq=3 ttl=63 time=0.012 ms

--- 192.168.10.10 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.012/0.012/0.012/0.000 ms
```

### Split tunneling : tout le trafic ou seulement le nôtre ?

Que se passe-t-il quand Marie ouvre un site web ? Deux choix possibles :

- **Tunnel complet** : *tout* son trafic passe par l'agence, y compris la vidéo de ses enfants. L'entreprise voit et contrôle tout, mais la liaison est chargée.
- **Split tunneling** : seul le trafic **vers les réseaux de l'entreprise** passe par le tunnel ; le reste sort directement par la connexion de Marie.

Nous avons choisi le second (`ipv4-split-include`). Les tables de routage du portable le montrent :

```console
root@portable:~# ip route
default via 203.0.113.9 dev eth0 proto static
203.0.113.8/30 dev eth0 proto kernel scope link src 203.0.113.10
root@portable:~# ip rule
0:	from all lookup local
220:	from all lookup 220
32766:	from all lookup main
32767:	from all lookup default
root@portable:~# ip route show table 220
192.168.10.0/24 via 203.0.113.9 dev eth0 proto static src 192.168.200.10
```

La route par défaut n'a pas bougé : elle sort toujours vers l'opérateur, `203.0.113.9`. strongSwan a ajouté une **règle** (`220: from all lookup 220`) qui fait consulter une table à part, la table 220, avant la table principale ; elle ne contient qu'une route, celle du LAN de l'agence, avec comme adresse source l'adresse virtuelle. Tout ce qui part vers `192.168.10.0/24` sort donc avec `192.168.200.10` et est chiffré ; le reste ne passe pas par le tunnel.

::: warning
Le split tunneling soulage la liaison, mais il a un coût de sécurité : le poste de Marie est à la fois sur le réseau de l'agence **et** directement sur Internet, hors de la protection du pare-feu. S'il est compromis, il devient un pont vers l'intérieur. Les politiques d'entreprise strictes exigent le tunnel complet. C'est un compromis, à documenter et à faire valider.
:::

### Fermer le tunnel

Quand Marie a fini sa journée, elle ferme le tunnel. L'adresse virtuelle, la route de la table 220 et le serveur DNS disparaissent avec lui :

```console
root@portable:~# ipsec down siege
closing CHILD_SA siege{1} with SPIs 60d9227a_i (252 bytes) d9f924be_o (252 bytes) and TS 192.168.200.10/32 === 192.168.10.0/24
sending DELETE for ESP CHILD_SA with SPI 60d9227a
deleting IKE_SA siege[1] between 203.0.113.10[203.0.113.10]...203.0.113.2[203.0.113.2]
sending DELETE for IKE_SA siege[1]
IKE_SA [1] closed successfully
root@portable:~# ip -4 addr show eth0
2: eth0: <BROADCAST,UP,MULTICAST,LOWER_UP> mtu 1500 qdisc fq_codel state UP group default qlen 1000
    inet 203.0.113.10/30 brd 203.0.113.11 scope global eth0
       valid_lft forever preferred_lft forever
```

### Et sous Windows ? Le client intégré

Marie n'est pas la seule à travailler de chez elle. Paul Martin, chargé de clientèle, a reçu un portable **Windows**, `PORTABLE-WIN`, branché chez le même fournisseur d'accès. Bonne nouvelle : Windows contient un client VPN IPsec, il n'y a **rien à installer**. Mauvaise nouvelle : il ne parle pas la même langue que strongSwan tel que nous l'avons configuré.

| | Marie (strongSwan) | Paul (client Windows) |
|---|---|---|
| Version d'IKE | IKEv1, mode agressif | **IKEv2** |
| Comment le FortiGate prouve son identité | le secret partagé du groupe | un **certificat** |
| Comment la personne prouve la sienne | XAuth (identifiant, mot de passe) | **EAP-MSCHAPv2** (identifiant, mot de passe) |

Le client de Windows ne sait pas faire d'IKEv1 agressif avec XAuth : nous allons donc créer une **seconde** phase 1 dial-up, en IKEv2, à côté de celle de Marie. Et surtout, il exige que le serveur présente un **certificat** en lequel il a confiance. C'est la vraie nouveauté de cette section.

Le poste de Paul a son adresse publique, et il joint déjà l'agence en clair :

```powershell
PS C:\Users\Administrator> ipconfig
Windows IP Configuration

Ethernet adapter Ethernet 0:

   Connection-specific DNS Suffix  . :
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:64%2
   IPv4 Address. . . . . . . . . . . : 203.0.113.14
   Subnet Mask . . . . . . . . . . . : 255.255.255.252
   Default Gateway . . . . . . . . . : 203.0.113.13

Ethernet adapter Ethernet 1:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

Ethernet adapter Ethernet 2:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

Ethernet adapter Ethernet 3:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected
PS C:\Users\Administrator> ping -n 2 203.0.113.2
Pinging 203.0.113.2 with 32 bytes of data:
Reply from 203.0.113.2: bytes=32 time<1ms TTL=63
Reply from 203.0.113.2: bytes=32 time<1ms TTL=63

Ping statistics for 203.0.113.2:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

(Les adaptateurs `Ethernet 1` à `3` sont les autres prises de la machine, sans câble.)

### Pourquoi un certificat ?

Avec un secret partagé, tout le monde dans le groupe connaît le secret. Si un portable est volé ou si un ancien salarié l'a noté, un attaquant peut monter un faux « FortiGate » sur un point d'accès Wi-Fi d'hôtel, recevoir la connexion de Paul, et lui demander poliment son mot de passe. Windows refuse ce risque : avant de donner quoi que ce soit, il veut une **preuve** que la machine en face est bien l'agence.

Cette preuve, c'est un **certificat** : un petit document qui dit « la clé publique que voici appartient à `203.0.113.2` », **signé** par une **autorité de certification** (une *CA*). C'est exactement le principe de la carte d'identité : la préfecture (l'autorité) atteste que la photo (la clé) correspond au nom. Pour vérifier une carte d'identité, il faut faire confiance à la préfecture ; pour vérifier un certificat, il faut faire confiance à l'autorité qui l'a signé.

| Élément | Où il vit | Rôle |
|---------|-----------|------|
| la clé **privée** du FortiGate | sur le FortiGate, et nulle part ailleurs | signer les échanges : seul le vrai FortiGate peut le faire |
| la **demande** de certificat (*CSR*) | voyage du FortiGate vers l'autorité | contient la clé publique et le nom à certifier |
| le **certificat** du FortiGate | sur le FortiGate | présenté à chaque client |
| le certificat de l'**autorité** | sur chaque poste client | permet de vérifier la signature du certificat |
| la clé privée de l'**autorité** | dans un coffre | signer les certificats : c'est le bien le plus précieux de tous |

Une entreprise achète parfois ses certificats à une autorité publique (celles que Windows connaît déjà). Pour un usage interne, on monte souvent **sa propre autorité**. C'est ce que nous allons faire, sur le poste d'administration.

### Un serveur TFTP pour échanger des fichiers avec le FortiGate

Le FortiGate doit envoyer sa demande de certificat à l'autorité, puis recevoir le certificat signé. Il sait le faire par **TFTP** (*Trivial File Transfer Protocol*), un protocole de transfert de fichiers minimaliste, sans authentification, sur UDP 69. Le poste d'administration fera le serveur : sous Ubuntu, le plus courant est `tftpd-hpa`.

```console
root@pc-admin:~# apt install -y tftpd-hpa
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following NEW packages will be installed:
  tftpd-hpa
0 upgraded, 1 newly installed, 0 to remove and 78 not upgraded.
Selecting previously unselected package tftpd-hpa.
Preparing to unpack .../tftpd-hpa_5.2+20150808-1.2build2_amd64.deb ...
Unpacking tftpd-hpa (5.2+20150808-1.2build2) ...
Setting up tftpd-hpa (5.2+20150808-1.2build2) ...
root@pc-admin:~# sed -i 's/TFTP_OPTIONS="--secure"/TFTP_OPTIONS="--secure --create"/' /etc/default/tftpd-hpa
root@pc-admin:~# systemctl restart tftpd-hpa
root@pc-admin:~# cat /etc/default/tftpd-hpa
# /etc/default/tftpd-hpa

TFTP_USERNAME="tftp"
TFTP_DIRECTORY="/srv/tftp"
TFTP_ADDRESS=":69"
TFTP_OPTIONS="--secure --create"
root@pc-admin:~# systemctl is-active tftpd-hpa
active
```

Le serveur sert le répertoire `/srv/tftp`, sous l'identité d'un utilisateur système `tftp`. L'option `--secure` l'enferme dans ce répertoire : un client ne peut pas demander `../../etc/shadow`. Nous avons ajouté `--create` : par défaut, `tftpd-hpa` **refuse de créer** un fichier qui n'existe pas encore. C'est une protection volontaire, puisque TFTP n'a aucune authentification ; nous la levons parce que le FortiGate doit déposer des fichiers nouveaux, et nous réservons ce serveur au réseau d'administration.

::: warning
TFTP ne chiffre rien et n'authentifie personne. On ne l'ouvre que sur un réseau de confiance, jamais depuis Internet. Nous ne lui confierons que des fichiers publics (une demande de certificat, un certificat) : la clé privée du FortiGate, elle, ne quittera jamais le boîtier.
:::

### L'autorité de certification de la Caisse

Créons l'autorité. Deux commandes `openssl` suffisent : la première fabrique la clé privée de l'autorité, la seconde fabrique son certificat, **auto-signé** (une autorité racine se certifie elle-même : c'est pour cela qu'il faut la déclarer explicitement « de confiance »).

```console
root@pc-admin:~# mkdir -p /root/pki
root@pc-admin:~# cd /root/pki
root@pc-admin:~/pki# openssl genrsa -out brumevent-ca.key 2048
root@pc-admin:~/pki# openssl req -x509 -new -key brumevent-ca.key -sha256 -days 3650 -subj "/C=FR/O=Caisse locale de Brumevent/CN=Brumevent Root CA" -out brumevent-ca.crt
root@pc-admin:~/pki# openssl x509 -in brumevent-ca.crt -noout -subject -issuer -dates
subject=C = FR, O = Caisse locale de Brumevent, CN = Brumevent Root CA
issuer=C = FR, O = Caisse locale de Brumevent, CN = Brumevent Root CA
notBefore=Dec 22 07:30:30 2026 GMT
notAfter=Dec 19 07:30:30 2036 GMT
```

- `genrsa -out brumevent-ca.key 2048` : une clé RSA de 2048 bits ;
- `req -x509 -new` : un certificat (et non une simple demande), signé avec cette clé ;
- `-days 3650` : valable dix ans, la durée habituelle d'une autorité racine ;
- `-subj` : le nom de l'autorité, `Brumevent Root CA`. Le sujet (*subject*) et l'émetteur (*issuer*) sont identiques : c'est la signature d'une autorité racine.

::: warning
La clé `brumevent-ca.key` permet de fabriquer un certificat valable pour **n'importe quel** nom, auquel tous les postes de la Caisse feraient confiance. En production, elle vit hors ligne (dans un coffre, sur une machine débranchée du réseau, ou dans un boîtier spécialisé, un *HSM*). La laisser sur un poste connecté, comme ici, est un constat d'audit majeur.
:::

### Le FortiGate demande son certificat

C'est le FortiGate qui fabrique **sa propre** clé privée et la **demande** de certificat qui va avec. On le fait avec `execute vpn certificate local generate`, puis on exporte la demande vers le serveur TFTP :

```fortios
FGT-01 # execute vpn certificate local generate rsa FGT-VPN 2048 203.0.113.2 FR Brumevent Brumevent "Caisse locale de Brumevent" Informatique
FGT-01 # execute vpn certificate local export tftp FGT-VPN csr FGT-VPN.csr 192.168.10.10
```

Les arguments, dans l'ordre : le type de clé (`rsa`), le nom du certificat dans le FortiGate (`FGT-VPN`), la taille de la clé, puis le **sujet** : `203.0.113.2`. Ce n'est pas un hasard : Windows vérifie que le nom inscrit dans le certificat correspond à l'adresse qu'il appelle. Suivent le pays, la région, la ville, l'organisation et le service.

Sur le poste d'administration, l'autorité vérifie la demande, puis la **signe** :

```console
root@pc-admin:~/pki# openssl req -in /srv/tftp/FGT-VPN.csr -noout -subject
subject=C = FR, ST = Brumevent, L = Brumevent, O = Caisse locale de Brumevent, OU = Informatique, CN = 203.0.113.2
root@pc-admin:~/pki# openssl x509 -req -in /srv/tftp/FGT-VPN.csr -CA brumevent-ca.crt -CAkey brumevent-ca.key -CAcreateserial -days 825 -sha256 -out /srv/tftp/FGT-VPN.crt
Certificate request self-signature ok
subject=C = FR, ST = Brumevent, L = Brumevent, O = Caisse locale de Brumevent, OU = Informatique, CN = 203.0.113.2
root@pc-admin:~/pki# cp brumevent-ca.crt /srv/tftp/
root@pc-admin:~/pki# openssl verify -CAfile brumevent-ca.crt /srv/tftp/FGT-VPN.crt
/srv/tftp/FGT-VPN.crt: OK
```

`openssl x509 -req` transforme la demande en certificat signé par l'autorité (`-CA`, `-CAkey`), valable 825 jours. `openssl verify` contrôle la chaîne : le certificat du FortiGate a bien été émis par notre autorité. On dépose aussi le certificat de l'autorité dans `/srv/tftp`.

Le FortiGate récupère son certificat signé, puis celui de l'autorité :

```fortios
FGT-01 # execute vpn certificate local import tftp FGT-VPN.crt 192.168.10.10
FGT-01 # execute vpn certificate ca import tftp brumevent-ca.crt 192.168.10.10
FGT-01 # show vpn certificate ca | grep edit
    edit "CA_Cert_1"
```

Le FortiGate rapproche le certificat signé de la demande qu'il avait gardée en attente : la clé privée correspondante ne l'a jamais quitté. Le certificat de l'autorité, lui, est rangé parmi les autorités connues sous le nom `CA_Cert_1`.

### La phase 1 IKEv2 et l'utilisateur de Paul

Paul a besoin d'un compte, et il rejoint le groupe des télétravailleurs. Remarquez `append member` : `set member` **remplacerait** la liste et chasserait Marie du groupe.

```fortios
FGT-01 # config user local
FGT-01 (local) # edit "paul.martin"
new entry 'paul.martin' added
FGT-01 (paul.martin) # set type password
FGT-01 (paul.martin) # set passwd "Clientele2026!"
FGT-01 (paul.martin) # set status enable
FGT-01 (paul.martin) # next
FGT-01 (local) # end
FGT-01 # config user group
FGT-01 (group) # edit "GRP-Teletravailleurs"
FGT-01 (GRP-Teletravailleurs) # append member "paul.martin"
FGT-01 (GRP-Teletravailleurs) # next
FGT-01 (group) # end
FGT-01 # show user group "GRP-Teletravailleurs"
config user group
    edit "GRP-Teletravailleurs"
        set member "marie.durand" "paul.martin"
    next
end
```

Puis la seconde phase 1 dial-up, sa phase 2 et sa politique :

```fortios
FGT-01 # config firewall address
FGT-01 (address) # edit "NET-VPN-Nomades"
new entry 'NET-VPN-Nomades' added
FGT-01 (NET-VPN-Nomades) # set subnet 192.168.201.0 255.255.255.0
FGT-01 (NET-VPN-Nomades) # next
FGT-01 (address) # end
FGT-01 # config vpn ipsec phase1-interface
FGT-01 (phase1-interface) # edit "VPN-Nomades"
new entry 'VPN-Nomades' added
FGT-01 (VPN-Nomades) # set type dynamic
FGT-01 (VPN-Nomades) # set interface "wan1"
FGT-01 (VPN-Nomades) # set ike-version 2
FGT-01 (VPN-Nomades) # set authmethod signature
FGT-01 (VPN-Nomades) # set certificate "FGT-VPN"
FGT-01 (VPN-Nomades) # set peertype any
FGT-01 (VPN-Nomades) # set net-device disable
FGT-01 (VPN-Nomades) # set mode-cfg enable
FGT-01 (VPN-Nomades) # set proposal aes256-sha256
FGT-01 (VPN-Nomades) # set dhgrp 14
FGT-01 (VPN-Nomades) # set eap enable
FGT-01 (VPN-Nomades) # set eap-identity send-request
FGT-01 (VPN-Nomades) # set authusrgrp "GRP-Teletravailleurs"
FGT-01 (VPN-Nomades) # set ipv4-start-ip 192.168.201.10
FGT-01 (VPN-Nomades) # set ipv4-end-ip 192.168.201.50
FGT-01 (VPN-Nomades) # set ipv4-netmask 255.255.255.0
FGT-01 (VPN-Nomades) # set ipv4-dns-server1 192.168.10.1
FGT-01 (VPN-Nomades) # set dpd on-idle
FGT-01 (VPN-Nomades) # next
FGT-01 (phase1-interface) # end
FGT-01 # config vpn ipsec phase2-interface
FGT-01 (phase2-interface) # edit "VPN-Nomades-P2"
new entry 'VPN-Nomades-P2' added
FGT-01 (VPN-Nomades-P2) # set phase1name "VPN-Nomades"
FGT-01 (VPN-Nomades-P2) # set proposal aes256-sha256
FGT-01 (VPN-Nomades-P2) # set pfs enable
FGT-01 (VPN-Nomades-P2) # set dhgrp 14
FGT-01 (VPN-Nomades-P2) # next
FGT-01 (phase2-interface) # end
FGT-01 # config firewall policy
FGT-01 (policy) # edit 31
new entry '31' added
FGT-01 (31) # set name "Nomades-vers-LAN"
FGT-01 (31) # set srcintf "VPN-Nomades"
FGT-01 (31) # set dstintf "port1"
FGT-01 (31) # set srcaddr "NET-VPN-Nomades"
FGT-01 (31) # set dstaddr "LAN-Postes"
FGT-01 (31) # set groups "GRP-Teletravailleurs"
FGT-01 (31) # set action accept
FGT-01 (31) # set schedule "always"
FGT-01 (31) # set service "ALL"
FGT-01 (31) # set logtraffic all
FGT-01 (31) # next
FGT-01 (policy) # end
FGT-01 # show vpn ipsec phase1-interface VPN-Nomades
config vpn ipsec phase1-interface
    edit "VPN-Nomades"
        set interface "wan1"
        set ike-version 2
        set type dynamic
        set peertype any
        set authmethod signature
        set certificate "FGT-VPN"
        set proposal aes256-sha256
        set dhgrp 14
        set dpd on-idle
        set mode-cfg enable
        set eap enable
        set eap-identity send-request
        set authusrgrp "GRP-Teletravailleurs"
        set ipv4-start-ip 192.168.201.10
        set ipv4-end-ip 192.168.201.50
        set ipv4-netmask 255.255.255.0
        set ipv4-dns-server1 192.168.10.1
    next
end
```

Par rapport à `VPN-Teletravail`, les différences sont :

- `ike-version 2` : le client de Windows ne parle qu'IKEv2 ; il n'y a plus de « mode agressif » ;
- `authmethod signature` et `certificate "FGT-VPN"` : le FortiGate prouve son identité avec son certificat, plus de secret partagé ;
- `eap enable` et `eap-identity send-request` : la personne s'authentifie par **EAP**. Le FortiGate lui demande son identifiant, puis vérifie son mot de passe par l'échange MSCHAPv2, sans que le mot de passe circule en clair ;
- `authusrgrp "GRP-Teletravailleurs"` : seuls les membres du groupe sont admis ;
- une plage d'adresses à part, `192.168.201.10-50`, pour reconnaître d'un coup d'œil les clients Windows dans les journaux.

La politique 31 est la jumelle de la politique 30 : `NET-VPN-Nomades` vers `LAN-Postes`, réservée au groupe.

::: info
Deux phases 1 dial-up sur la même interface `wan1`, est-ce un problème ? Non : à l'arrivée d'un client, le FortiGate choisit la phase 1 qui correspond à ce qu'il propose. Un client IKEv1 agressif tombe sur `VPN-Teletravail`, un client IKEv2 avec EAP sur `VPN-Nomades`, et chacun reçoit une adresse de **sa** plage.
:::

### Le profil VPN de Windows

Sur le portable de Paul, une connexion VPN se déclare avec `Add-VpnConnection`. Nous l'appelons `Siege`, comme celle de Marie :

```powershell
PS C:\Users\Administrator> Add-VpnConnection -Name "Siege" -ServerAddress "203.0.113.2" -TunnelType Ikev2 -AuthenticationMethod Eap -SplitTunneling
PS C:\Users\Administrator> Add-VpnConnectionRoute -ConnectionName "Siege" -DestinationPrefix 192.168.10.0/24
PS C:\Users\Administrator> Set-VpnConnectionIPsecConfiguration -ConnectionName "Siege" -EncryptionMethod AES256 -IntegrityCheckMethod SHA256 -DHGroup Group14 -CipherTransformConstants AES256 -AuthenticationTransformConstants SHA256128 -PfsGroup PFS2048 -Force
PS C:\Users\Administrator> Get-VpnConnection -Name "Siege"
Name                  : Siege
ServerAddress         : 203.0.113.2
AllUserConnection     : False
Guid                  : {8B69139B-9AB1-D3E1-0A27-E93517291BD8}
TunnelType            : Ikev2
AuthenticationMethod  : {Eap}
EncryptionLevel       : Required
L2tpIPsecAuth         :
UseWinlogonCredential : False
EapConfigXmlStream    : #document
ConnectionStatus      : Disconnected
NapState              : NotConnected
RememberCredential    : False
SplitTunneling        : True
DnsSuffix             :
IdleDisconnectSeconds : 0
```

- `-TunnelType Ikev2 -AuthenticationMethod Eap` : IKEv2, avec EAP pour la personne ;
- `-SplitTunneling` et `Add-VpnConnectionRoute` : seul le LAN de l'agence, `192.168.10.0/24`, passera par le tunnel, comme pour Marie ;
- `Set-VpnConnectionIPsecConfiguration` : les algorithmes. **Ne sautez pas cette ligne.** Sans elle, Windows propose par défaut 3DES, SHA-1 et le groupe Diffie-Hellman 2, des algorithmes dépassés que notre FortiGate refuse.

| Windows | Rôle | Côté FortiGate |
|---------|------|----------------|
| `-EncryptionMethod AES256`, `-IntegrityCheckMethod SHA256`, `-DHGroup Group14` | la phase 1 | `proposal aes256-sha256`, `dhgrp 14` |
| `-CipherTransformConstants AES256`, `-AuthenticationTransformConstants SHA256128` | la phase 2 | `proposal aes256-sha256` (phase 2) |
| `-PfsGroup PFS2048` | le PFS en phase 2 | `pfs enable`, `dhgrp 14` |

### Un premier essai… raté

Essayons tout de suite. `rasdial` est la commande qui compose une connexion :

```powershell
PS C:\Users\Administrator> rasdial Siege paul.martin Clientele2026!
Connecting to Siege...
Verifying username and password...
Remote Access error 13801 - IKE authentication credentials are unacceptable.

For more help on this error:
        Type 'hh netcfg.chm'
        In help, click Troubleshooting, then Error Messages, then 13801
```

::: error
`Remote Access error 13801 - IKE authentication credentials are unacceptable.` Windows a reçu le certificat du FortiGate et ne peut pas le vérifier : il ne connaît pas l'autorité qui l'a signé. Il refuse de continuer, et c'est exactement ce qu'on attend de lui. C'est l'erreur la plus fréquente avec le client intégré de Windows.
:::

Remarquez l'ordre : Paul a tapé son mot de passe, mais celui-ci n'a pas quitté le portable. Windows vérifie **d'abord** le serveur, et ne confie rien à une machine en qui il n'a pas confiance.

### Faire confiance à l'autorité

Il faut installer le certificat de l'autorité sur le portable. En entreprise, c'est le rôle d'une stratégie de groupe ou d'un outil de gestion des postes ; ici, nous allons le **publier** sur le serveur web de l'agence, déjà accessible depuis Internet par la VIP du chapitre 8, et Paul le téléchargera.

Le poste d'administration doit d'abord pouvoir déposer un fichier sur le serveur web. On ajoute SSH aux services autorisés de l'administration vers la DMZ (`append` ajoute une valeur à une liste sans effacer les autres), et on crée sur le serveur un compte de publication, propriétaire du répertoire du site :

```fortios
FGT-01 # config firewall policy
FGT-01 (policy) # edit 4
FGT-01 (4) # append service "SSH"
FGT-01 (4) # next
FGT-01 (policy) # end
FGT-01 # show firewall policy 4
config firewall policy
    edit 4
        set name "LAN-vers-DMZ"
        set uuid 475959b7-3571-0895-a036-40b8f7427db0
        set srcintf "port1"
        set dstintf "port2"
        set action accept
        set srcaddr "LAN-Postes"
        set dstaddr "SRV-WEB-prive"
        set schedule "always"
        set service "HTTP" "HTTPS" "PING" "SSH"
        set logtraffic all
    next
end
```

```console
root@srv-web:~# useradd -m -s /bin/bash webmaster
root@srv-web:~# echo 'webmaster:Publication2026!' | chpasswd
root@srv-web:~# chown -R webmaster /var/www/site
root@srv-web:~# systemctl is-active ssh
active
```

Puis on publie le certificat de l'autorité avec `scp` (la copie de fichiers par SSH) :

```console
root@pc-admin:~/pki# scp /root/pki/brumevent-ca.crt webmaster@192.168.20.10:/var/www/site/
Warning: Permanently added '192.168.20.10' (ED25519) to the list of known hosts.
brumevent-ca.crt                             100% 1269     1.2KB/s   00:00
```

À la première connexion, `scp` montre l'empreinte de la clé du serveur et demande confirmation (répondez `yes`), puis il demande le mot de passe de `webmaster` (rien ne s'affiche quand on le tape). Le fichier est maintenant servi par le site :

```console
root@pc-admin:~/pki# curl -s http://192.168.20.10/brumevent-ca.crt | head -n 2
-----BEGIN CERTIFICATE-----
MIIDfTCCAmWgAwIBAgIUVksL5ycvqjrB1eSanKzJ2QcibLwwDQYJKoZIhvcNAQEL
```

::: info
On ne publie que le **certificat** de l'autorité : il est public par nature, il ne permet que de **vérifier**. La clé privée de l'autorité ne quitte jamais `/root/pki`.
:::

Sur le portable de Paul, on télécharge le certificat avec `Invoke-WebRequest`, puis on l'installe dans le magasin des **autorités racines de confiance** de la machine :

```powershell
PS C:\Users\Administrator> Invoke-WebRequest -Uri http://203.0.113.2/brumevent-ca.crt -OutFile C:\Users\Administrator\brumevent-ca.crt
PS C:\Users\Administrator> Import-Certificate -FilePath C:\Users\Administrator\brumevent-ca.crt -CertStoreLocation Cert:\LocalMachine\Root
   PSParentPath: Microsoft.PowerShell.Security\Certificate::LocalMachine\Root

Thumbprint                                Subject              EnhancedKeyUsageList
----------                                -------              --------------------
B595E48F8CDC05B60BCA86260BE92B363FA9D112  CN=Brumevent Root C…
```

`Import-Certificate` affiche l'empreinte (*thumbprint*) et le début du sujet du certificat installé. Avant d'installer un certificat racine, on compare toujours son empreinte avec celle que donne l'administrateur par un autre canal (téléphone, courrier) : installer une fausse autorité, c'est accepter tous les faux serveurs qu'elle signera.

### Paul se connecte

Deuxième essai :

```powershell
PS C:\Users\Administrator> rasdial Siege paul.martin Clientele2026!
Connecting to Siege...
Verifying username and password...
Registering your computer on the network...
Successfully connected to Siege.
Command completed successfully.
```

Les trois étapes s'enchaînent : la connexion IKEv2, la vérification de l'identifiant et du mot de passe (EAP), puis l'enregistrement sur le réseau, c'est-à-dire la réception d'une adresse. Windows crée une carte réseau virtuelle, `PPP adapter Siege`, qui porte l'adresse reçue :

```powershell
PS C:\Users\Administrator> ipconfig
Windows IP Configuration

Ethernet adapter Ethernet 0:

   Connection-specific DNS Suffix  . :
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:64%2
   IPv4 Address. . . . . . . . . . . : 203.0.113.14
[... 17 lignes omises ...]

PPP adapter Siege:

   Connection-specific DNS Suffix  . :
   IPv4 Address. . . . . . . . . . . : 192.168.201.10
   Subnet Mask . . . . . . . . . . . : 255.255.255.255
   Default Gateway . . . . . . . . . :
```

Côté FortiGate, `VPN-Nomades` nomme l'utilisateur et l'adresse qu'il a reçue, prise dans **sa** plage :

```fortios
FGT-01 # diagnose vpn ike gateway list name VPN-Nomades
vd: root/0
name: VPN-Nomades_0
version: 2
interface: wan1 8
addr: 203.0.113.2:500 -> 203.0.113.14:500
created: 0s ago
eap-user: paul.martin
assigned IPv4 address: 192.168.201.10/255.255.255.0
IKE SA: created 1/1
IPsec SA: created 1/1
```

Et la preuve par le ping, avec la table de routage de Windows :

```powershell
PS C:\Users\Administrator> ping -n 3 192.168.10.10
Pinging 192.168.10.10 with 32 bytes of data:
Reply from 192.168.10.10: bytes=32 time<1ms TTL=63
Reply from 192.168.10.10: bytes=32 time<1ms TTL=63
Reply from 192.168.10.10: bytes=32 time<1ms TTL=63

Ping statistics for 192.168.10.10:
    Packets: Sent = 3, Received = 3, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\Administrator> route print -4
===========================================================================
Interface List
   2...02 00 00 00 00 64 ......Intel(R) 82540EM Gigabit Ethernet Controller
   3...02 00 00 00 00 65 ......Intel(R) 82540EM Gigabit Ethernet Controller #2
   4...02 00 00 00 00 66 ......Intel(R) 82540EM Gigabit Ethernet Controller #3
   5...02 00 00 00 00 67 ......Intel(R) 82540EM Gigabit Ethernet Controller #4
   6...02 00 00 00 00 cf ......Siege
   1...........................Software Loopback Interface 1
===========================================================================

IPv4 Route Table
===========================================================================
Active Routes:
Network Destination        Netmask          Gateway         Interface  Metric
  127.0.0.0                255.0.0.0        On-link         127.0.0.1      331
  127.0.0.1                255.255.255.255  On-link         127.0.0.1      331
  127.255.255.255          255.255.255.255  On-link         127.0.0.1      331
  192.168.10.0             255.255.255.0    On-link         192.168.201.10 1
  203.0.113.2              255.255.255.255  203.0.113.13    203.0.113.14   1
  203.0.113.12             255.255.255.252  On-link         203.0.113.14   0
  0.0.0.0                  0.0.0.0          203.0.113.13    203.0.113.14   0
  192.168.201.10           255.255.255.255  On-link         192.168.201.10 0
===========================================================================
Persistent Routes:
  None
```

La route `192.168.10.0/24` passe par l'adresse du tunnel, `192.168.201.10` ; la route par défaut sort toujours vers l'opérateur, `203.0.113.13` : c'est le split tunneling. Une route vers l'adresse de l'agence elle-même, `203.0.113.2`, garantit que les paquets chiffrés, eux, sortent bien par la carte physique.

### Raccrocher

`rasdial /disconnect` ferme le tunnel :

```powershell
PS C:\Users\Administrator> rasdial Siege /disconnect
Command completed successfully.
```

Côté FortiGate, l'adresse de Paul est rendue à la plage, et la liste des connexions de ce tunnel est vide :

```fortios
FGT-01 # diagnose vpn ike gateway list name VPN-Nomades
```

À ce stade, le laboratoire est dans l'état du point de contrôle `04-vpn-ipsec.json`. Gardez-le : les chapitres 17 et 18 en repartent tous les deux.

### Exercices

1. Marie quitte l'entreprise ce soir. Que faites-vous sur le FortiGate ? Et si son accès reposait uniquement sur la clé partagée du groupe ?
2. La direction hésite entre le tunnel complet et le *split tunneling*. Donnez un argument pour chacun.
3. Windows affiche l'erreur 13801. Sur quelle machine corrigez-vous, et quoi ?

::: summary
- Un **accès distant** (dial-up) se monte avec `type dynamic` : le FortiGate attend des clients dont il ne connaît pas l'adresse.
- Le **mode config** attribue une adresse au client ; l'**XAuth** authentifie la personne (identifiant, mot de passe, appartenance à un groupe).
- Les droits se donnent à un **groupe** d'utilisateurs, et la politique exige cette appartenance.
- Le **split tunneling** n'envoie dans le tunnel que les réseaux de l'entreprise ; c'est plus léger et moins sûr que le tunnel complet.
- `diagnose vpn ike gateway list` montre qui est connecté et quelle adresse il a reçue.
- Le client doit parler **exactement** ce que le FortiGate déclare : version d'IKE, mode d'échange, XAuth. Sinon il n'obtient pas de réponse, ou il est refusé.
- Le client intégré de **Windows** parle **IKEv2** : le FortiGate y prouve son identité par un **certificat**, la personne la sienne par **EAP**.
- Un certificat ne vaut que par l'**autorité** qui l'a signé : sans elle dans le magasin racine du poste, Windows refuse (erreur 13801).
:::
