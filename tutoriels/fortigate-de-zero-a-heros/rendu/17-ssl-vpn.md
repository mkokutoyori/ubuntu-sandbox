## Par la porte du web : le SSL-VPN

Il est neuf heures du matin. Marie est à l'hôtel, en déplacement, elle a une présentation à finir, et le tunnel qui marchait si bien chez elle ne monte plus. Rien n'a changé sur son portable, rien n'a changé sur le pare-feu. Et pourtant…

Dans ce chapitre, nous allons trouver ce qui bloque, ouvrir à Marie un second chemin, le **SSL-VPN**, puis regarder en face ce que ce chemin coûte. Car c'est l'un des accès les plus pratiques du FortiGate, et l'un des plus attaqués.

::: info
Ce chapitre part du point de contrôle `04-vpn-ipsec.json`. C'est une **parenthèse** : à la fin, vous exporterez un laboratoire à part, et le chapitre 18 repartira, lui aussi, de `04-vpn-ipsec.json`.
:::

### Le Wi-Fi de l'hôtel

Beaucoup de réseaux publics ne laissent passer que le nécessaire pour naviguer : HTTP (TCP 80), HTTPS (TCP 443), et c'est tout. Reproduisons cela chez l'opérateur, avec une liste de contrôle d'accès (*ACL*) sur le routeur `R-ISP`, qui ne vise que le portable de Marie :

```ios
R-ISP>enable
R-ISP#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ISP(config)#ip access-list extended WIFI-HOTEL
R-ISP(config-ext-nacl)#permit tcp host 203.0.113.10 any eq www
R-ISP(config-ext-nacl)#permit tcp host 203.0.113.10 any eq 443
R-ISP(config-ext-nacl)#permit icmp host 203.0.113.10 any
R-ISP(config-ext-nacl)#deny ip host 203.0.113.10 any
R-ISP(config-ext-nacl)#permit ip any any
R-ISP(config-ext-nacl)#exit
R-ISP(config)#interface GigabitEthernet0/2
R-ISP(config-if)#ip access-group WIFI-HOTEL in
R-ISP(config-if)#end
*Dec 22 08:01:42.653: %SYS-5-CONFIG_I: Configured from console by console
```

Les lignes se lisent dans l'ordre : le web passe, le ping passe, **tout le reste** de ce que Marie envoie est jeté, et les autres clients de l'opérateur ne sont pas concernés.

Marie essaie de se connecter :

```console
root@portable:~# ping -c 1 203.0.113.2
PING 203.0.113.2 (203.0.113.2) 56(84) bytes of data.
64 bytes from 203.0.113.2: icmp_seq=1 ttl=63 time=0.005 ms

--- 203.0.113.2 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.005/0.005/0.005/0.000 ms
root@portable:~# ipsec up siege
initiating Aggressive Mode IKE_SA siege[1] to 203.0.113.2
sending retransmit 1 of request message ID 0, seq 1
sending retransmit 2 of request message ID 0, seq 1
sending retransmit 3 of request message ID 0, seq 1
sending retransmit 4 of request message ID 0, seq 1
sending retransmit 5 of request message ID 0, seq 1
giving up after 5 retransmits
peer not responding, trying again (2/3)
initiating Aggressive Mode IKE_SA siege[1] to 203.0.113.2
sending retransmit 1 of request message ID 0, seq 1
sending retransmit 2 of request message ID 0, seq 1
sending retransmit 3 of request message ID 0, seq 1
sending retransmit 4 of request message ID 0, seq 1
sending retransmit 5 of request message ID 0, seq 1
[... 8 lignes omises ...]
giving up after 5 retransmits
establishing IKE_SA failed, peer not responding
establishing connection 'siege' failed
```

Le ping répond : l'agence est donc bien joignable. Mais strongSwan envoie son premier message, attend, le renvoie cinq fois, recommence tout deux fois, et abandonne.

::: error
`giving up after 5 retransmits`, puis `peer not responding` : le client n'a reçu **aucune** réponse. Ce n'est pas un mauvais mot de passe (il y aurait un refus), ni un désaccord sur les algorithmes. Soit le FortiGate se tait, soit quelqu'un, en chemin, jette les paquets.
:::

Ici, nous pouvons regarder le « quelqu'un » :

```ios
R-ISP#show ip access-lists WIFI-HOTEL
Extended IP access list WIFI-HOTEL
    10 permit tcp host 203.0.113.10 any eq www
    20 permit tcp host 203.0.113.10 any eq 443
    30 permit icmp host 203.0.113.10 any (1 match)
    40 deny ip host 203.0.113.10 any (18 matches)
    50 permit ip any any
```

La ligne `deny` a compté les messages de Marie. IKE utilise **UDP 500** (et UDP 4500), et l'hôtel n'en veut pas. Personne n'est en panne : le chemin est simplement fermé.

### L'idée : se déguiser en site web

Le port TCP 443, lui, est ouvert partout, sans quoi personne ne pourrait lire ses courriels. D'où l'idée du **SSL-VPN** : faire voyager le trafic de l'entreprise à l'intérieur d'une banale connexion HTTPS.

| | VPN IPsec (chapitre 16) | SSL-VPN |
|---|---|---|
| Transport | UDP 500 et 4500 | **TCP 443** |
| Chiffrement | ESP | **TLS**, comme un site web |
| Passe dans un hôtel | pas toujours | presque toujours |
| Vu de l'extérieur | un VPN | une page web |
| Ce qu'on expose sur Internet | un service qui ne répond qu'aux clients IKE | **une page de connexion**, visible de tous |

Relisez la dernière ligne : tout l'avantage et tout l'inconvénient du SSL-VPN y sont.

::: question
**On dit « SSL » ou « TLS » ?** SSL est l'ancêtre, abandonné depuis longtemps ; c'est bien TLS qui travaille. Mais le nom est resté dans les menus, comme on « raccroche » un téléphone qui n'a plus de crochet.
:::

Il existe deux façons de s'en servir. Le mode **web** affiche un portail dans le navigateur, avec des liens vers quelques applications internes. Le mode **tunnel** installe une vraie carte réseau virtuelle sur le poste, comme IPsec. C'est celui-ci qu'il faut à Marie.

### Avant d'aller plus loin : une technologie en fin de vie

::: warning
Notre FortiGate est en **7.6.2**. À partir de FortiOS **7.6.3**, le mode tunnel du SSL-VPN **n'existe plus** : ni dans l'interface graphique, ni en ligne de commande, et la mise à jour **ne convertit pas** la configuration. Fortinet demande de passer à IPsec, que les versions récentes savent faire circuler sur TCP 443. Quiconque met son boîtier à jour sans avoir préparé la migration coupe tous ses télétravailleurs.
:::

Alors pourquoi l'apprendre ? Parce que des milliers de pare-feu en service l'utilisent encore, parce que vous devrez les administrer, les auditer… et les migrer. On migre mal ce qu'on ne comprend pas.

### Le portail et les adresses

Comme pour les clients IPsec, chaque client recevra une adresse. Nous lui réservons une plage à part, `192.168.202.10-50`. Le **portail**, lui, décrit ce qu'on offre au client une fois connecté :

```fortios
FGT-01 # config firewall address
FGT-01 (address) # edit "NET-SSLVPN"
new entry 'NET-SSLVPN' added
FGT-01 (NET-SSLVPN) # set type iprange
FGT-01 (NET-SSLVPN) # set start-ip 192.168.202.10
FGT-01 (NET-SSLVPN) # set end-ip 192.168.202.50
FGT-01 (NET-SSLVPN) # next
FGT-01 (address) # end
FGT-01 # config vpn ssl web portal
FGT-01 (portal) # edit "full-access"
FGT-01 (full-access) # set tunnel-mode enable
FGT-01 (full-access) # set ipv6-tunnel-mode disable
FGT-01 (full-access) # set web-mode disable
FGT-01 (full-access) # set ip-pools "NET-SSLVPN"
FGT-01 (full-access) # set split-tunneling enable
FGT-01 (full-access) # set split-tunneling-routing-address "LAN-Postes"
FGT-01 (full-access) # set dns-server1 192.168.10.1
FGT-01 (full-access) # set dns-suffix "brumevent.local"
FGT-01 (full-access) # next
FGT-01 (portal) # end
FGT-01 # show vpn ssl web portal full-access
config vpn ssl web portal
    edit "full-access"
        set tunnel-mode enable
        set ip-pools "NET-SSLVPN"
        set split-tunneling-routing-address "LAN-Postes"
        set dns-server1 192.168.10.1
        set dns-suffix "brumevent.local"
        set ipv6-pools "SSLVPN_TUNNEL_IPv6_ADDR1"
    next
end
```

- `full-access` est un portail fourni d'origine ; nous l'adaptons (la version d'évaluation que nous utilisons n'en admet qu'un seul) ;
- `tunnel-mode enable`, `web-mode disable` : le tunnel, et rien d'autre. On n'ouvre pas un portail web dont personne n'a besoin ;
- `ip-pools` : la plage d'adresses à distribuer ;
- `split-tunneling` et `split-tunneling-routing-address "LAN-Postes"` : seul le trafic vers les postes de l'agence passe par le tunnel, avec les mêmes avantages et le même risque qu'au chapitre 16 ;
- `dns-server1`, `dns-suffix` : le DNS de l'agence, et le domaine à essayer quand Marie tape un nom court.

Dans ce que rend `show`, `web-mode` et `split-tunneling` ont disparu : ils ont repris leur valeur par défaut, et `show` n'affiche que les écarts.

### Le service lui-même

```fortios
FGT-01 # config vpn ssl settings
FGT-01 (settings) # set status enable
FGT-01 (settings) # set servercert "FGT-VPN"
FGT-01 (settings) # set tunnel-ip-pools "NET-SSLVPN"
FGT-01 (settings) # set port 443
Warning: SSL-VPN is using the same port number as administrative HTTPS GUI access.
If both are set to 443 and you have enabled port-precedence in the SSL-VPN settings,
you may have issues connecting to the administrative HTTPS GUI access. To resolve
this, you may change the administrative HTTPS GUI port or the SSL-VPN port.
FGT-01 (settings) # set source-interface "wan1"
FGT-01 (settings) # set source-address "all"
FGT-01 (settings) # set default-portal "full-access"
FGT-01 (settings) # config authentication-rule
FGT-01 (authentication-rule) # edit 1
new entry '1' added
FGT-01 (1) # set groups "GRP-Teletravailleurs"
FGT-01 (1) # set portal "full-access"
FGT-01 (1) # next
FGT-01 (authentication-rule) # end
FGT-01 (settings) # end
FGT-01 # show vpn ssl settings
config vpn ssl settings
    set status enable
    set servercert "FGT-VPN"
    set tunnel-ip-pools "NET-SSLVPN"
    set port 443
    set source-interface "wan1"
    set source-address "all"
    set default-portal "full-access"
    config authentication-rule
        edit 1
            set groups "GRP-Teletravailleurs"
            set portal "full-access"
        next
    end
end
```

- `servercert "FGT-VPN"` : le certificat que notre autorité a signé au chapitre 16. Il va resservir tel quel ;
- `port 443` : tout l'intérêt de l'opération ;
- `source-interface "wan1"` : le service n'écoute que du côté d'Internet ;
- `source-address "all"` : il répond à la terre entière, pour l'instant ;
- `authentication-rule` : les membres de `GRP-Teletravailleurs` arrivent sur le portail `full-access`. C'est le groupe du chapitre 16 : Marie et Paul gardent leur mot de passe ;
- `default-portal` : le portail de ceux qu'aucune règle ne nomme mais qu'une politique autorise.

Et l'avertissement ? L'interface d'administration du FortiGate utilise **aussi** le port 443. Quand les deux services se trouvent sur la même interface, il faut un gagnant : c'est le SSL-VPN (option `port-precedence`, active par défaut), et l'administration n'y est plus joignable. Chez nous, `wan1` n'autorise pas l'administration depuis le chapitre 4, et c'est très bien ainsi : aucun conflit.

::: info
Notre VIP du chapitre 8 publie déjà le site web de l'agence sur la même adresse, `203.0.113.2`. Pas de conflit non plus : elle ne prend que le port **80**. Si elle prenait aussi le 443, elle l'emporterait, et le SSL-VPN ne verrait jamais personne.
:::

Il manque encore l'essentiel. Un tunnel monté n'autorise **rien** ; seule une politique le fait :

```fortios
FGT-01 # config firewall policy
FGT-01 (policy) # edit 32
new entry '32' added
FGT-01 (32) # set name "SSLVPN-vers-LAN"
FGT-01 (32) # set srcintf "ssl.root"
FGT-01 (32) # set dstintf "port1"
FGT-01 (32) # set srcaddr "NET-SSLVPN"
FGT-01 (32) # set dstaddr "LAN-Postes"
FGT-01 (32) # set groups "GRP-Teletravailleurs"
FGT-01 (32) # set action accept
FGT-01 (32) # set schedule "always"
FGT-01 (32) # set service "ALL"
FGT-01 (32) # set logtraffic all
FGT-01 (32) # next
FGT-01 (policy) # end
FGT-01 # show firewall policy 32
config firewall policy
    edit 32
        set name "SSLVPN-vers-LAN"
        set uuid 64a07d24-074a-d835-f71e-90856033d8ca
        set srcintf "ssl.root"
        set dstintf "port1"
        set action accept
        set srcaddr "NET-SSLVPN"
        set dstaddr "LAN-Postes"
        set schedule "always"
        set service "ALL"
        set logtraffic all
        set groups "GRP-Teletravailleurs"
    next
end
```

Le trafic des clients entre dans le pare-feu par une interface virtuelle, `ssl.root` (`root` est le nom de notre VDOM). Pour le reste, c'est la jumelle des politiques 30 et 31, avec le groupe exigé.

### Le client : openfortivpn

En entreprise, Marie utiliserait **FortiClient**, le client de Fortinet. Sous Linux, il existe un équivalent libre, **openfortivpn**, qui parle le même langage :

```console
root@portable:~# apt install -y openfortivpn
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following additional packages will be installed:
  ppp
The following NEW packages will be installed:
  openfortivpn ppp
0 upgraded, 2 newly installed, 0 to remove and 78 not upgraded.
Selecting previously unselected package ppp.
Preparing to unpack .../ppp_2.4.9-1+1ubuntu3_amd64.deb ...
Unpacking ppp (2.4.9-1+1ubuntu3) ...
Selecting previously unselected package openfortivpn.
Preparing to unpack .../openfortivpn_1.17.1-1build1_amd64.deb ...
Unpacking openfortivpn (1.17.1-1build1) ...
Setting up ppp (2.4.9-1+1ubuntu3) ...
Setting up openfortivpn (1.17.1-1build1) ...
root@portable:~# openfortivpn --version
1.17.1
```

Remarquez le paquet `ppp`, installé au passage. À l'intérieur du TLS, le FortiGate et le client parlent **PPP**, le protocole des modems d'autrefois : il sait négocier une adresse et transporter des paquets IP d'un point à un autre. On fait du neuf avec du solide.

Premier essai :

```console
root@portable:~# openfortivpn 203.0.113.2:443 -u marie.durand -p Direction2026!
WARN:   You should not pass the password on the command line. Type it interactively or use a configuration file instead.
ERROR:  Gateway certificate validation failed, and the certificate digest is not in the local whitelist. If you trust it, rerun with:
ERROR:      --trusted-cert 9509e637b9f57ec3d414795fd8d0ba1c199623ab6e0c44218808da43a43cf189
ERROR:  or add this line to your configuration file:
ERROR:      trusted-cert = 9509e637b9f57ec3d414795fd8d0ba1c199623ab6e0c44218808da43a43cf189
ERROR:  Gateway certificate:
ERROR:      subject:
ERROR:          C=FR
ERROR:          ST=Brumevent
ERROR:          L=Brumevent
ERROR:          O=Caisse locale de Brumevent
ERROR:          OU=Informatique
ERROR:          CN=203.0.113.2
ERROR:      issuer:
ERROR:          C=FR
ERROR:          O=Caisse locale de Brumevent
ERROR:          CN=Brumevent Root CA
ERROR:      sha256 digest:
ERROR:          9509e637b9f57ec3d414795fd8d0ba1c199623ab6e0c44218808da43a43cf189
INFO:   Closed connection to gateway.
ERROR:  Gateway certificate validation failed, and the certificate digest is not in the local whitelist. If you trust it, rerun with:
[... 16 lignes omises ...]
ERROR:          9509e637b9f57ec3d414795fd8d0ba1c199623ab6e0c44218808da43a43cf189
INFO:   Could not log out.
```

::: error
`Gateway certificate validation failed` : c'est la même situation que l'erreur 13801 de Windows. Le client a bien reçu un certificat, signé par `Brumevent Root CA`, mais il ne connaît pas cette autorité. Il raccroche **avant** d'envoyer le mot de passe.
:::

Le programme propose une solution toute prête : ajouter `trusted-cert` et l'empreinte affichée. C'est tentant… et c'est un piège. Dans un hôtel, rien ne prouve que cette empreinte soit celle de notre pare-feu. Si un pirate s'est glissé au milieu, c'est la **sienne** que vous recopiez. Et le jour où le certificat sera renouvelé, tout s'arrêtera.

La bonne solution est la même que pour Paul : faire confiance à l'**autorité**, dont le certificat est publié sur le site de l'agence.

```console
root@portable:~# curl -s -o /etc/openfortivpn/brumevent-ca.crt http://203.0.113.2/brumevent-ca.crt
root@portable:~# openssl x509 -in /etc/openfortivpn/brumevent-ca.crt -noout -subject -fingerprint -sha256
subject=C = FR, O = Caisse locale de Brumevent, CN = Brumevent Root CA
sha256 Fingerprint=60:31:D3:51:90:A3:7B:CD:4B:CC:BB:3E:6F:05:6E:C6:5D:94:1A:F4:69:BE:9F:FD:7B:68:4C:71:D8:5A:35:3D
```

::: warning
Ce fichier vient d'être téléchargé en HTTP, donc sans aucune protection. L'empreinte affichée doit être comparée avec celle que donne l'informatique **par un autre canal** : une carte plastifiée dans la sacoche, un appel. C'est cette comparaison qui fait la sécurité, pas le téléchargement.
:::

Et puisque `openfortivpn` déconseille, à juste titre, d'écrire un mot de passe sur la ligne de commande (il resterait dans l'historique et serait visible dans la liste des processus), rangeons tout dans un fichier que seul `root` peut lire :

```console
root@portable:~# cat <<'EOF' > /etc/openfortivpn/agence.conf
host = 203.0.113.2
port = 443
username = marie.durand
password = Direction2026!
ca-file = /etc/openfortivpn/brumevent-ca.crt
EOF
root@portable:~# chmod 600 /etc/openfortivpn/agence.conf
root@portable:~# ls -l /etc/openfortivpn/agence.conf
-rw------- 1 root root 125 Dec 22 08:01 /etc/openfortivpn/agence.conf
```

### Marie se connecte

Le paquet fournit un service systemd par profil : `openfortivpn@agence` lit `/etc/openfortivpn/agence.conf`.

```console
root@portable:~# systemctl start openfortivpn@agence
root@portable:~# journalctl -u openfortivpn@agence --no-pager -o cat
Started OpenFortiVPN for agence.
INFO:   Connected to gateway.
INFO:   Authenticated.
INFO:   Remote gateway has allocated a VPN.
Using interface ppp0
Connect: ppp0 <--> /dev/pts/0
INFO:   Negotiation complete.
INFO:   Got addresses: [192.168.202.10], ns [192.168.10.1, 0.0.0.0], ns_suffix [brumevent.local]
INFO:   Negotiation complete.
local  IP address 192.168.202.10
remote IP address 169.254.2.1
INFO:   Interface ppp0 is UP.
INFO:   Setting new routes...
INFO:   Adding VPN nameservers...
INFO:   Tunnel is up and running.
```

Le journal raconte toute l'histoire : la connexion TLS, l'authentification, l'attribution d'un VPN, puis la négociation PPP, l'adresse reçue, les routes et le DNS. Regardons le résultat sur le poste :

```console
root@portable:~# ip addr show ppp0
6: ppp0: <POINTOPOINT,MULTICAST,NOARP,UP,LOWER_UP> mtu 1354 qdisc fq_codel state UNKNOWN group default qlen 3
    link/ppp
    inet 192.168.202.10 peer 169.254.2.1/32 scope global ppp0
       valid_lft forever preferred_lft forever
root@portable:~# ip route
default via 203.0.113.9 dev eth0 proto static
169.254.2.1 dev ppp0 proto kernel scope link src 192.168.202.10
192.168.10.0/24 dev ppp0 scope link
203.0.113.2 via 203.0.113.9 dev eth0
203.0.113.8/30 dev eth0 proto kernel scope link src 203.0.113.10
root@portable:~# head -n 2 /etc/resolv.conf
nameserver 192.168.10.1
search brumevent.local
```

Trois routes méritent un arrêt :

- `192.168.10.0/24 dev ppp0` : l'agence passe par le tunnel ;
- `203.0.113.2 via 203.0.113.9 dev eth0` : l'adresse publique du FortiGate, elle, passe par la vraie carte. Sans cette route, un tunnel complet essaierait de se faire passer… à l'intérieur de lui-même ;
- `default` n'a pas bougé : c'est le *split tunneling*.

L'instant de vérité :

```console
root@portable:~# ping -c 3 192.168.10.10
PING 192.168.10.10 (192.168.10.10) 56(84) bytes of data.
64 bytes from 192.168.10.10: icmp_seq=1 ttl=63 time=0.037 ms
64 bytes from 192.168.10.10: icmp_seq=2 ttl=63 time=0.037 ms
64 bytes from 192.168.10.10: icmp_seq=3 ttl=63 time=0.045 ms

--- 192.168.10.10 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.037/0.039/0.045/0.003 ms
```

Marie travaille, et le Wi-Fi de l'hôtel n'y a vu que du web :

```console
root@portable:~# ss -tnp state established
Recv-Q    Send-Q       Local Address:Port        Peer Address:Port   Process
0         0             203.0.113.10:54998        203.0.113.2:443
```

Une seule connexion, vers le port 443. Tout est dedans.

### Vu du FortiGate

```fortios
FGT-01 # get vpn ssl monitor
SSL VPN Login Users:
 Index   User            Group           Auth Type       Timeout         From            HTTP in/out     HTTPS in/out
 0       marie.durand    GRP-Teletravailleurs 1(1)            300             203.0.113.10    0/0             0/0

SSL VPN sessions:
 Index   User            Group           Source IP       Duration        I/O Bytes       Tunnel/Dest IP
 0       marie.durand    GRP-Teletravailleurs 203.0.113.10    2               252/252         192.168.202.10
FGT-01 # get router info routing-table all | grep ssl
S       192.168.202.10/32 [1/0] is directly connected, ssl.root
```

Le premier tableau montre **qui** est authentifié et depuis quelle adresse publique ; le second, le tunnel, avec les octets échangés et l'adresse attribuée. Et le pare-feu a ajouté une route vers cette adresse par `ssl.root`, qui disparaîtra avec la session.

Le journal garde la trace des deux moments, l'authentification puis le tunnel :

```fortios
FGT-01 # execute log filter category event
FGT-01 # execute log filter field subtype vpn
FGT-01 # execute log filter field action tunnel-up
FGT-01 # execute log display
2 logs found.
2 logs returned.
100.0% of logs has been searched.

1: date=2026-12-22 time=09:01:42 eventtime=1797926502653452000 logid="0101039424" type="event" subtype="vpn" level="information" vd="root" devname="FGT-01" devid="FGVMEV0000278553" logdesc="SSL VPN tunnel up" action="tunnel-up" tunneltype="ssl-web" tunnelid=100920544 remip=203.0.113.10 user="marie.durand" group="GRP-Teletravailleurs" dst_host="N/A" reason="login successfully" msg="SSL tunnel established"
2: date=2026-12-22 time=09:01:42 eventtime=1797926502653636400 logid="0101039947" type="event" subtype="vpn" level="information" vd="root" devname="FGT-01" devid="FGVMEV0000278553" logdesc="SSL VPN tunnel up" action="tunnel-up" tunneltype="ssl-tunnel" tunnelid=100920544 remip=203.0.113.10 tunnelip=192.168.202.10 user="marie.durand" group="GRP-Teletravailleurs" dst_host="N/A" reason="tunnel established" msg="SSL tunnel established"
```

::: audit
La seconde ligne est celle que recherche un enquêteur. Elle relie quatre choses : une **personne** (`user`), une adresse **publique** (`remip`), une adresse **interne** (`tunnelip`) et une **heure**. Si un poste du LAN a été visité depuis `192.168.202.10` hier à neuf heures, c'est cette ligne, et elle seule, qui dit que c'était Marie. Vérifiez qu'elle est conservée assez longtemps, et ailleurs que sur le pare-feu.
:::

### La page que tout le monde voit

Notre page de connexion est désormais ouverte à Internet. Dans la vraie vie, les robots la trouvent en quelques heures et commencent à essayer des mots de passe. Jouons le robot, depuis le portable de Marie :

```console
root@portable:~# systemctl stop openfortivpn@agence
root@portable:~# openfortivpn -c /etc/openfortivpn/agence.conf -p azerty
WARN:   You should not pass the password on the command line. Type it interactively or use a configuration file instead.
INFO:   Connected to gateway.
ERROR:  Could not authenticate to gateway. Please check the password, client certificate, etc.
INFO:   Closed connection to gateway.
INFO:   Logged out.
root@portable:~# openfortivpn -c /etc/openfortivpn/agence.conf -p 123456
WARN:   You should not pass the password on the command line. Type it interactively or use a configuration file instead.
INFO:   Connected to gateway.
ERROR:  Could not authenticate to gateway. Please check the password, client certificate, etc.
INFO:   Closed connection to gateway.
INFO:   Logged out.
root@portable:~# openfortivpn -c /etc/openfortivpn/agence.conf
INFO:   Connected to gateway.
ERROR:  Could not authenticate to gateway. Please check the password, client certificate, etc.
INFO:   Closed connection to gateway.
INFO:   Logged out.
```

Lisez bien la troisième tentative : elle utilise le fichier, donc le **bon** mot de passe. Et elle échoue. Après deux erreurs, le FortiGate bloque l'adresse d'où elles viennent pendant soixante secondes, sans le dire. C'est volontaire : prévenir le robot qu'il est bloqué lui apprendrait quelque chose.

::: question
**Marie s'est trompée deux fois, et maintenant même le bon mot de passe est refusé. Que lui dire ?** D'attendre une minute. C'est l'un des appels les plus fréquents au support, et la réponse se trouve dans le journal, pas dans son mot de passe.
:::

```fortios
FGT-01 # execute log filter field action ssl-login-fail
FGT-01 # execute log display
3 logs found.
3 logs returned.
100.0% of logs has been searched.

1: date=2026-12-22 time=09:01:44 eventtime=1797926504653921500 logid="0101039426" type="event" subtype="vpn" level="alert" vd="root" devname="FGT-01" devid="FGVMEV0000278553" logdesc="SSL VPN login fail" action="ssl-login-fail" tunneltype="ssl-web" tunnelid=0 remip=203.0.113.10 user="marie.durand" group="N/A" dst_host="N/A" reason="sslvpn_login_permission_denied" msg="SSL user failed to logged in"
2: date=2026-12-22 time=09:01:44 eventtime=1797926504654080500 logid="0101039426" type="event" subtype="vpn" level="alert" vd="root" devname="FGT-01" devid="FGVMEV0000278553" logdesc="SSL VPN login fail" action="ssl-login-fail" tunneltype="ssl-web" tunnelid=0 remip=203.0.113.10 user="marie.durand" group="N/A" dst_host="N/A" reason="sslvpn_login_permission_denied" msg="SSL user failed to logged in"
3: date=2026-12-22 time=09:01:44 eventtime=1797926504654237400 logid="0101039426" type="event" subtype="vpn" level="alert" vd="root" devname="FGT-01" devid="FGVMEV0000278553" logdesc="SSL VPN login fail" action="ssl-login-fail" tunneltype="ssl-web" tunnelid=0 remip=203.0.113.10 user="marie.durand" group="N/A" dst_host="N/A" reason="sslvpn_login_permission_denied" msg="SSL user failed to logged in"
```

Trois lignes de niveau `alert`, avec le nom essayé et l'adresse d'origine. Beaucoup de noms différents depuis une même adresse, ou un même nom depuis vingt pays : les deux méritent une alerte automatique, comme celles que nous construirons au chapitre 31.

### Réduire la surface

On ne peut pas cacher la page, mais on peut la rendre bien moins accueillante :

```fortios
FGT-01 # config firewall address
FGT-01 (address) # edit "INTERDITS-SSLVPN"
new entry 'INTERDITS-SSLVPN' added
FGT-01 (INTERDITS-SSLVPN) # set subnet 198.51.100.0 255.255.255.0
FGT-01 (INTERDITS-SSLVPN) # next
FGT-01 (address) # end
FGT-01 # config vpn ssl settings
FGT-01 (settings) # set source-address "INTERDITS-SSLVPN"
FGT-01 (settings) # set source-address-negate enable
FGT-01 (settings) # set login-attempt-limit 3
FGT-01 (settings) # set login-block-time 600
FGT-01 (settings) # set idle-timeout 900
FGT-01 (settings) # set auth-timeout 28800
FGT-01 (settings) # end
FGT-01 # show vpn ssl settings
config vpn ssl settings
    set status enable
    set servercert "FGT-VPN"
    set idle-timeout 900
    set login-attempt-limit 3
    set login-block-time 600
    set tunnel-ip-pools "NET-SSLVPN"
    set port 443
    set source-interface "wan1"
    set source-address "INTERDITS-SSLVPN"
    set source-address-negate enable
    set default-portal "full-access"
    config authentication-rule
        edit 1
            set groups "GRP-Teletravailleurs"
            set portal "full-access"
        next
    end
end
```

- `source-address` avec `source-address-negate enable` se lit à l'envers : « tout le monde, **sauf** ce réseau ». Ici, nous écartons un hébergeur d'où ne vient jamais aucun employé. En production, on y met souvent des listes d'adresses malveillantes ou des pays entiers ;
- `login-attempt-limit 3` et `login-block-time 600` : trois essais, puis dix minutes de silence. Le robot passe de milliers d'essais par heure à une poignée ;
- `idle-timeout 900` : un quart d'heure sans trafic, et la session se ferme ;
- `auth-timeout 28800` : au bout de huit heures, on se réidentifie, même si l'on travaille.

Vérifions depuis le réseau écarté :

```console
root@internet:~# curl -sk -m 3 https://203.0.113.2/remote/login; echo "[code=$?]"
[code=28]
```

Code 28 : délai dépassé. Pas de refus, pas de page, pas même la preuve qu'un service existe. Marie, elle, peut revenir une fois son blocage terminé :

```console
root@portable:~# systemctl start openfortivpn@agence
root@portable:~# ping -c 2 192.168.10.10
PING 192.168.10.10 (192.168.10.10) 56(84) bytes of data.
64 bytes from 192.168.10.10: icmp_seq=1 ttl=63 time=0.037 ms
64 bytes from 192.168.10.10: icmp_seq=2 ttl=63 time=0.037 ms

--- 192.168.10.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.037/0.037/0.037/0.000 ms
```

Et si l'on apprend, en fin de journée, que le portable vient d'être volé ? On n'attend pas :

```fortios
FGT-01 # execute vpn sslvpn list
SSL VPN Login Users:
 Index   User            Group           Auth Type       Timeout         From            HTTP in/out     HTTPS in/out
 1       marie.durand    GRP-Teletravailleurs 1(1)            900             203.0.113.10    0/0             0/0

SSL VPN sessions:
 Index   User            Group           Source IP       Duration        I/O Bytes       Tunnel/Dest IP
 1       marie.durand    GRP-Teletravailleurs 203.0.113.10    1               168/168         192.168.202.10
FGT-01 # execute vpn sslvpn del-tunnel 1
```

Le numéro à donner est celui de la colonne `Index`. Sur le portable, tout s'éteint aussitôt, interface, routes et DNS compris :

```console
root@portable:~# systemctl is-active openfortivpn@agence
failed
root@portable:~# ip route
default via 203.0.113.9 dev eth0 proto static
203.0.113.8/30 dev eth0 proto kernel scope link src 203.0.113.10
```

::: warning
Raccrocher ne suffit pas : le mot de passe est dans le fichier du portable, et le voleur peut se reconnecter dans la minute. Il faut aussi désactiver le compte (`set status disable` dans `config user local`), et **dans cet ordre** : le compte d'abord, le tunnel ensuite.
:::

### Ce que l'auditeur doit savoir

Le SSL-VPN de FortiOS a connu plusieurs failles critiques, exploitables **sans mot de passe** et réellement exploitées par des attaquants : CVE-2018-13379, CVE-2022-42475, CVE-2023-27997, CVE-2024-21762. Aucun des réglages ci-dessus ne protège contre une faille du service lui-même. Seules deux mesures comptent alors : **mettre à jour**, vite, et **ne pas exposer** ce dont on ne se sert pas.

::: audit
Six questions à poser devant un SSL-VPN, avec leur preuve :

1. Sert-il encore ? `get vpn ssl monitor` et le journal des trente derniers jours. Sinon : `set status disable`.
2. Quelle version, et quelle date de mise à jour ? `get system status`.
3. La **migration** est-elle prévue avant le passage en 7.6.3 ? On demande un plan daté, pas une intention.
4. Y a-t-il une **double authentification** ? `show user local` (`two-factor`). Un mot de passe seul, sur une page publique, est un constat **majeur**.
5. Le certificat est-il celui de l'entreprise ? Un `Fortinet_Factory` habitue les utilisateurs à accepter n'importe quoi.
6. Quelles politiques partent de `ssl.root`, et vers quoi ? Un `dstaddr "all"` avec `service "ALL"` offre tout le réseau à qui vole un seul mot de passe.
:::

Appliquez la grille à ce que nous venons de construire. Le certificat est bon, le groupe est exigé, la destination est limitée au LAN. Mais il n'y a pas de double authentification, et notre politique 32 ouvre **tous** les services. En production, nous ne serions pas acceptés tels quels.

À ce stade, le laboratoire est dans l'état du point de contrôle `27-ssl-vpn.json`.

### Exercices

1. Un collègue propose de déplacer le SSL-VPN sur le port 10443 « pour que les robots ne le trouvent pas ». Qu'y gagne-t-on, et qu'y perd Marie ?
2. Marie voit `Tunnel is up and running.`, mais aucun ping ne passe vers l'agence. Citez deux causes possibles sur le FortiGate, et la commande qui permet de vérifier chacune.
3. Le directeur vous demande de mettre le pare-feu en 7.6.4 ce soir, pour corriger une faille. Que lui répondez-vous ?

::: summary
- Certains réseaux ne laissent passer que le web : IPsec (UDP 500 et 4500) y reste sans réponse, le **SSL-VPN** (TCP 443) passe.
- Côté FortiGate, il faut quatre choses : une **plage d'adresses**, un **portail** en mode tunnel, les **réglages** (`config vpn ssl settings`), et une **politique** depuis `ssl.root`.
- Le client vérifie le **certificat** : on installe l'autorité, on ne recopie pas une empreinte lue sur le réseau.
- `get vpn ssl monitor` montre qui est connecté ; `execute vpn sslvpn del-tunnel` raccroche ; le journal relie la personne, l'adresse publique et l'adresse interne.
- Une page de connexion publique sera attaquée : on limite les origines et les essais, on ajoute un second facteur, et on met à jour sans attendre.
- Le mode tunnel **disparaît en FortiOS 7.6.3** : la migration vers IPsec se prépare avant la mise à jour.
:::
