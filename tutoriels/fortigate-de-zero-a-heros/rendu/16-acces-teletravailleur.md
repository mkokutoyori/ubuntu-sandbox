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

### Un « portable » dans le laboratoire

Le simulateur n'a pas de logiciel client VPN comme FortiClient. Pour jouer le rôle du poste de Marie, nous utilisons le troisième FortiGate du laboratoire, `PORTABLE`, avec exactement les paramètres qu'on saisirait dans un client VPN. D'abord, une connectivité minimale :

```fortios
PORTABLE # config system global
PORTABLE (global) # set hostname PORTABLE
PORTABLE (global) # end
PORTABLE # config system interface
PORTABLE (interface) # edit wan1
PORTABLE (wan1) # set mode static
PORTABLE (wan1) # set ip 203.0.113.10 255.255.255.252
PORTABLE (wan1) # set allowaccess ping
PORTABLE (wan1) # next
PORTABLE (interface) # end
PORTABLE # config router static
PORTABLE (static) # edit 1
new entry '1' added
PORTABLE (1) # set gateway 203.0.113.9
PORTABLE (1) # set device "wan1"
PORTABLE (1) # next
PORTABLE (static) # end
```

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
FGT-01 (VPN-Teletravail) # set ike-version 2
FGT-01 (VPN-Teletravail) # set peertype dialup
FGT-01 (VPN-Teletravail) # set net-device disable
FGT-01 (VPN-Teletravail) # set mode-cfg enable
FGT-01 (VPN-Teletravail) # set proposal aes256-sha256
FGT-01 (VPN-Teletravail) # set dhgrp 14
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
        set ike-version 2
        set type dynamic
        set peertype dialup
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
    next
end
```

Les paramètres nouveaux :

- `type dynamic` et `peertype dialup` : on attend des clients quelconques ;
- `mode-cfg enable` : le FortiGate attribue une adresse au client ;
- `authusrgrp "GRP-Teletravailleurs"` : seuls les membres de ce groupe sont admis ;
- `ipv4-start-ip` / `ipv4-end-ip` : la plage `192.168.200.10-50`, à part de tous nos autres réseaux ;
- `ipv4-split-include "LAN-Postes"` : on annonce au client **uniquement** les réseaux à joindre par le tunnel (voir plus bas).

Remarquez aussi la politique 30 : elle autorise `NET-VPN-Clients` vers `LAN-Postes`, **et** exige l'appartenance au groupe (`set groups`). Deux protections superposées : il faut avoir réussi à monter le tunnel **et** être la bonne personne.

### Le client se connecte

Le portable déclare un tunnel vers `FGT-01`, avec l'identifiant et le mot de passe de Marie, puis le monte :

```fortios
PORTABLE # config vpn ipsec phase1-interface
PORTABLE (phase1-interface) # edit "VERS-SIEGE"
new entry 'VERS-SIEGE' added
PORTABLE (VERS-SIEGE) # set interface "wan1"
PORTABLE (VERS-SIEGE) # set ike-version 2
PORTABLE (VERS-SIEGE) # set remote-gw 203.0.113.2
PORTABLE (VERS-SIEGE) # set proposal aes256-sha256
PORTABLE (VERS-SIEGE) # set dhgrp 14
PORTABLE (VERS-SIEGE) # set mode-cfg enable
PORTABLE (VERS-SIEGE) # set xauthtype client
PORTABLE (VERS-SIEGE) # set authusr "marie.durand"
PORTABLE (VERS-SIEGE) # set authpasswd "Direction2026!"
PORTABLE (VERS-SIEGE) # set psksecret "CleTeletravail2026!"
PORTABLE (VERS-SIEGE) # next
PORTABLE (phase1-interface) # end
PORTABLE # config vpn ipsec phase2-interface
PORTABLE (phase2-interface) # edit "VERS-SIEGE-P2"
new entry 'VERS-SIEGE-P2' added
PORTABLE (VERS-SIEGE-P2) # set phase1name "VERS-SIEGE"
PORTABLE (VERS-SIEGE-P2) # set proposal aes256-sha256
PORTABLE (VERS-SIEGE-P2) # set pfs enable
PORTABLE (VERS-SIEGE-P2) # set dhgrp 14
PORTABLE (VERS-SIEGE-P2) # next
PORTABLE (phase2-interface) # end
PORTABLE # diagnose vpn tunnel up VERS-SIEGE
```

Le client a obtenu son adresse. Elle est prise dans la plage que nous avons définie :

```fortios
PORTABLE # get system interface
== [ port1 ]
[... 18 lignes omises ...]
name: dmz   mode: static    ip: 0.0.0.0 0.0.0.0   status: up    type: physical   src-check: enable    drop-overlapped-fragment: disable    drop-fragment: disable
== [ VERS-SIEGE ]
name: VERS-SIEGE   mode: static    ip: 192.168.200.10 255.255.255.0   status: up    type: tunnel   src-check: enable    drop-overlapped-fragment: disable    drop-fragment: disable
```

À droite, l'interface `VERS-SIEGE`, de type `tunnel`, porte `192.168.200.10`. Côté `FGT-01`, la liste des passerelles IKE nomme le client et son adresse :

```fortios
FGT-01 # diagnose vpn ike gateway list
vd: root/0
name: VPN-Valmont
version: 2
interface: wan1 0
addr: 0.0.0.0:500 -> 203.0.113.6:500
created: 0s ago
IKE SA: created 1/1
IPsec SA: created 1/1
------------------------------------------------------
vd: root/0
name: VPN-Teletravail
version: 2
interface: wan1 0
addr: 0.0.0.0:500 -> 0.0.0.0:500
created: 0s ago
xauth-user: marie.durand
assigned IPv4 address: 192.168.200.10/255.255.255.0
IKE SA: created 0/0
IPsec SA: created 0/1
```

(`xauth-user: marie.durand` : c'est bien **elle** qui est connectée, pas seulement un poste qui connaît le secret.) Et maintenant la preuve par le ping : le portable joint un poste du LAN.

```fortios
PORTABLE # execute ping 192.168.10.10
PING 192.168.10.10 (192.168.10.10): 56 data bytes
[... 6 lignes omises ...]
--- 192.168.10.10 ping statistics ---
5 packets transmitted, 5 packets received, 0% packet loss
round-trip min/avg/max = 0.0/0.0/0.0 ms
```

### Split tunneling : tout le trafic ou seulement le nôtre ?

Que se passe-t-il quand Marie ouvre un site web ? Deux choix possibles :

- **Tunnel complet** : *tout* son trafic passe par l'agence, y compris la vidéo de ses enfants. L'entreprise voit et contrôle tout, mais la liaison est chargée.
- **Split tunneling** : seul le trafic **vers les réseaux de l'entreprise** passe par le tunnel ; le reste sort directement par la connexion de Marie.

Nous avons choisi le second (`ipv4-split-include`). La table de routage du portable le montre :

```fortios
PORTABLE # get router info routing-table all
Codes: K - kernel, C - connected, S - static, R - RIP, B - BGP

       O - OSPF, IA - OSPF inter area

       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2

       E1 - OSPF external type 1, E2 - OSPF external type 2

       i - IS-IS, L1 - IS-IS level-1, L2 - IS-IS level-2, ia - IS-IS inter area

       V - BGP VPNv4
[... 8 lignes omises ...]

C       192.168.200.0/24 is directly connected, VERS-SIEGE

S*      0.0.0.0/0 [10/0] via 203.0.113.9, wan1, [1/0]

S       192.168.10.0/24 [1/0] is directly connected, VERS-SIEGE
```

La route par défaut (`S*`) n'a pas bougé : elle sort toujours par `wan1`. Seul `192.168.10.0/24` passe par `VERS-SIEGE`.

::: warning
Le split tunneling soulage la liaison, mais il a un coût de sécurité : le poste de Marie est à la fois sur le réseau de l'agence **et** directement sur Internet, hors de la protection du pare-feu. S'il est compromis, il devient un pont vers l'intérieur. Les politiques d'entreprise strictes exigent le tunnel complet. C'est un compromis, à documenter et à faire valider.
:::

::: summary
- Un **accès distant** (dial-up) se monte avec `type dynamic` : le FortiGate attend des clients dont il ne connaît pas l'adresse.
- Le **mode config** attribue une adresse au client ; l'**XAuth** authentifie la personne (identifiant, mot de passe, appartenance à un groupe).
- Les droits se donnent à un **groupe** d'utilisateurs, et la politique exige cette appartenance.
- Le **split tunneling** n'envoie dans le tunnel que les réseaux de l'entreprise ; c'est plus léger et moins sûr que le tunnel complet.
- `diagnose vpn ike gateway list` montre qui est connecté et quelle adresse il a reçue.
:::
