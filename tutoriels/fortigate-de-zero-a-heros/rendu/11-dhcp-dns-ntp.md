# Partie 3 : Services réseau et inspection {.part}

::: part-intro
Un pare-feu ne fait pas que filtrer : c'est aussi, très souvent, le serveur qui distribue les adresses, répond aux questions de nom et donne l'heure. Dans cette partie, nous allons d'abord rendre le réseau **autonome** avec DHCP, DNS et NTP, puis nous irons **regarder à l'intérieur des paquets** : filtrage web, filtrage de fichiers et état des bases de signatures.
:::

## DHCP, DNS et NTP : un réseau autonome

Jusqu'ici, nous avons donné à la main une adresse à chaque machine. Pour trois postes, cela va. Pour cinquante, c'est un cauchemar, et pour des visiteurs qui branchent leur ordinateur dans la salle de réunion, c'est tout simplement impossible. Il nous faut trois services d'infrastructure, que le FortiGate sait fournir lui-même :

| Service | Question à laquelle il répond |
|---------|-------------------------------|
| **DHCP** | « Quelle adresse dois-je prendre ? » |
| **DNS** | « Quelle est l'adresse de `srv-web.brumevent.local` ? » |
| **NTP** | « Quelle heure est-il ? » |

Souvenez-vous : la salle de réunion est branchée sur `port3`, avec le poste `PC-SALLE`. Ce poste n'a encore aucune adresse :

```console
root@PC-SALLE:~# ip addr show eth0
2: eth0: <BROADCAST,UP,MULTICAST,LOWER_UP> mtu 1500 qdisc fq_codel state UP group default qlen 1000
    link/ether 02:00:00:00:00:36 brd ff:ff:ff:ff:ff:ff
    inet6 fe80::ff:fe00:36/64 scope link
       valid_lft forever preferred_lft forever
```

La ligne `inet` manque : l'interface est en marche, sans adresse. Réglons cela.

### DHCP : distribuer les adresses

**DHCP** (*Dynamic Host Configuration Protocol*) est le protocole par lequel un poste qui arrive sur le réseau demande une adresse. Le dialogue tient en quatre messages, que l'on retient par le sigle **DORA** :

1. **D**iscover : le poste crie sur le réseau « y a-t-il un serveur DHCP ? » (en diffusion, car il n'a encore aucune adresse) ;
2. **O**ffer : le serveur répond « je te propose `192.168.30.100` » ;
3. **R**equest : le poste répond « d'accord, je prends celle-là » ;
4. **A**cknowledge : le serveur confirme et précise la **durée du bail** (*lease*).

Un serveur DHCP FortiOS se configure dans `config system dhcp server`. On lui dit sur quelle interface écouter, quelle plage distribuer, et quels paramètres donner en plus de l'adresse (passerelle, masque, serveurs DNS) :

```fortios
FGT-01 # config system interface
FGT-01 (interface) # edit port3
FGT-01 (port3) # set allowaccess ping
FGT-01 (port3) # next
FGT-01 (interface) # end
FGT-01 # config system dhcp server
FGT-01 (server) # edit 1
new entry '1' added
FGT-01 (1) # set interface "port3"
FGT-01 (1) # set default-gateway 192.168.30.1
FGT-01 (1) # set netmask 255.255.255.0
FGT-01 (1) # set lease-time 86400
FGT-01 (1) # config ip-range
FGT-01 (ip-range) # edit 1
new entry '1' added
FGT-01 (1) # set start-ip 192.168.30.100
FGT-01 (1) # set end-ip 192.168.30.199
FGT-01 (1) # next
FGT-01 (ip-range) # end
FGT-01 (1) # set dns-service default
FGT-01 (1) # set status enable
FGT-01 (1) # next
FGT-01 (server) # end
FGT-01 # show system dhcp server
config system dhcp server
    edit 1
        set lease-time 86400
        set dns-service default
        set default-gateway 192.168.30.1
        set netmask 255.255.255.0
        set interface "port3"
        config ip-range
            edit 1
                set start-ip 192.168.30.100
                set end-ip 192.168.30.199
            next
        end
    next
end
```

Les paramètres importants :

- `interface "port3"` : le serveur écoute sur cette interface seulement ;
- `config ip-range` : la plage de 192.168.30.100 à 192.168.30.199 ;
- `default-gateway` : la passerelle qui sera annoncée aux clients : le FortiGate lui-même ;
- `lease-time 86400` : le bail dure 86 400 secondes, soit un jour ;
- `dns-service default` : les clients recevront les serveurs DNS **que le FortiGate utilise lui-même** (ceux de `config system dns`). Avec `dns-service local`, ils recevraient l'adresse du FortiGate, qui répondrait alors à leurs questions.

Voyons le résultat côté client. `dhclient` est le client DHCP de Linux ; l'option `-v` affiche les échanges :

```console
root@PC-SALLE:~# dhclient -v eth0
Internet Systems Consortium DHCP Client 4.4.1
Copyright 2004-2018 Internet Systems Consortium.
All rights reserved.
For info, please visit https://www.isc.org/software/dhcp/

Listening on LPF/eth0/02:00:00:00:00:36
Sending on   LPF/eth0/02:00:00:00:00:36
Sending on   Socket/fallback
DHCPDISCOVER on eth0 to 255.255.255.255 port 67 interval 3 (xid=0xd7002548)
DHCPOFFER of 192.168.30.100 from 192.168.30.1
DHCPREQUEST for 192.168.30.100 on eth0 to 255.255.255.255 port 67 (xid=0xd7002548)
DHCPACK of 192.168.30.100 from 192.168.30.1 (xid=0xd7002548)
bound to 192.168.30.100 -- renewal in 43200 seconds.
root@PC-SALLE:~# ip -4 addr show eth0
2: eth0: <BROADCAST,UP,MULTICAST,LOWER_UP> mtu 1500 qdisc fq_codel state UP group default qlen 1000
    inet 192.168.30.100/24 brd 192.168.30.255 scope global dynamic eth0
       valid_lft 86399sec preferred_lft 86399sec
root@PC-SALLE:~# ip route show
default via 192.168.30.1 dev eth0 proto dhcp
192.168.30.0/24 dev eth0 proto kernel scope link src 192.168.30.100
```

Reconnaissez-vous le dialogue DORA ? `DHCPDISCOVER`, `DHCPOFFER`, `DHCPREQUEST`, `DHCPACK`. Le poste a reçu l'adresse `192.168.30.100`, une route par défaut via `192.168.30.1`, et la durée de renouvellement (la moitié du bail).

::: remember
Un serveur DHCP est un **point de confiance**. Quiconque branche un petit routeur sauvage sur votre réseau et répond plus vite que lui peut détourner vos postes vers sa propre passerelle. Sur les ports ouverts au public, on active des protections (DHCP snooping sur les commutateurs) : votre auditeur vérifiera qu'elles existent.
:::

### Réserver une adresse

Certaines machines doivent toujours recevoir la même adresse (une imprimante, un point d'accès) sans qu'on les configure à la main : on fait une **réservation** : « la machine qui a *cette* adresse MAC reçoit *toujours* cette adresse IP ». Il nous faut d'abord l'adresse MAC du poste :

```console
root@PC-SALLE:~# ip link show eth0
2: eth0: <BROADCAST,UP,MULTICAST,LOWER_UP> mtu 1500 qdisc fq_codel state UP mode DEFAULT group default qlen 1000
    link/ether 02:00:00:00:00:36 brd ff:ff:ff:ff:ff:ff
```

Créons la réservation, et vidons les baux en cours pour que le poste redemande une adresse :

```fortios
FGT-01 # config system dhcp server
FGT-01 (server) # edit 1
FGT-01 (1) # config reserved-address
FGT-01 (reserved-address) # edit 1
new entry '1' added
FGT-01 (1) # set ip 192.168.30.50
FGT-01 (1) # set mac 02:00:00:00:00:36
FGT-01 (1) # set description "Poste de la salle de reunion"
FGT-01 (1) # next
FGT-01 (reserved-address) # end
FGT-01 (1) # next
FGT-01 (server) # end
FGT-01 # execute dhcp lease-clear all
```

```console
root@PC-SALLE:~# dhclient -v eth0
Internet Systems Consortium DHCP Client 4.4.1
Copyright 2004-2018 Internet Systems Consortium.
All rights reserved.
For info, please visit https://www.isc.org/software/dhcp/

Listening on LPF/eth0/02:00:00:00:00:36
Sending on   LPF/eth0/02:00:00:00:00:36
Sending on   Socket/fallback
DHCPREQUEST for 192.168.30.100 on eth0 to 255.255.255.255 port 67 (xid=0x49f0423f)
DHCPNAK from 192.168.30.1 (xid=0x49f0423f)
DHCPDISCOVER on eth0 to 255.255.255.255 port 67 interval 3 (xid=0xd1c12731)
DHCPOFFER of 192.168.30.50 from 192.168.30.1
DHCPREQUEST for 192.168.30.50 on eth0 to 255.255.255.255 port 67 (xid=0xd1c12731)
DHCPACK of 192.168.30.50 from 192.168.30.1 (xid=0xd1c12731)
bound to 192.168.30.50 -- renewal in 43200 seconds.
root@PC-SALLE:~# ip -4 addr show eth0
2: eth0: <BROADCAST,UP,MULTICAST,LOWER_UP> mtu 1500 qdisc fq_codel state UP group default qlen 1000
    inet 192.168.30.50/24 brd 192.168.30.255 scope global dynamic eth0
       valid_lft 86399sec preferred_lft 86399sec
```

Regardez bien la séquence : le poste tente d'abord de renouveler son ancienne adresse (`.100`), le serveur répond `DHCPNAK` (« non, tu n'as plus droit à celle-ci »), et le poste recommence tout le dialogue DORA pour recevoir `192.168.30.50`, l'adresse réservée.

### DNS : les noms plutôt que les numéros

Personne ne retient `192.168.20.10`. On préfère `srv-web.brumevent.local`. Le **DNS** (*Domain Name System*) est l'annuaire qui traduit un nom en adresse. Un FortiGate joue ici deux rôles :

- **client DNS** : il a lui-même besoin de résoudre des noms (par exemple pour joindre un service Fortinet) : on lui indique ses serveurs avec `config system dns` ;
- **serveur DNS** : il répond aux questions des postes, soit en répondant depuis une **zone locale** (`dns-database`) qu'on lui a décrite, soit en les relayant vers un serveur amont.

Nous allons faire les trois : indiquer les serveurs amont, activer le service sur `port3`, et créer une petite zone locale `brumevent.local` :

```fortios
FGT-01 # config system dns
FGT-01 (dns) # set primary 198.51.100.10
FGT-01 (dns) # set secondary 198.51.100.11
FGT-01 (dns) # end
FGT-01 # config system dns-server
FGT-01 (dns-server) # edit "port3"
new entry 'port3' added
FGT-01 (port3) # set mode recursive
FGT-01 (port3) # next
FGT-01 (dns-server) # end
FGT-01 # config system dns-database
FGT-01 (dns-database) # edit "brumevent"
new entry 'brumevent' added
FGT-01 (brumevent) # set domain "brumevent.local"
FGT-01 (brumevent) # set type primary
FGT-01 (brumevent) # set view shadow
FGT-01 (brumevent) # set authoritative disable
FGT-01 (brumevent) # config dns-entry
FGT-01 (dns-entry) # edit 1
new entry '1' added
FGT-01 (1) # set hostname "srv-web"
FGT-01 (1) # set ip 192.168.20.10
FGT-01 (1) # next
FGT-01 (dns-entry) # edit 2
new entry '2' added
FGT-01 (2) # set hostname "fgt"
FGT-01 (2) # set ip 192.168.30.1
FGT-01 (2) # next
FGT-01 (dns-entry) # end
FGT-01 (brumevent) # next
FGT-01 (dns-database) # end
FGT-01 # show system dns-database
config system dns-database
    edit "brumevent"
        set domain "brumevent.local"
        set authoritative disable
        config dns-entry
            edit 1
                set hostname "srv-web"
                set ip 192.168.20.10
            next
            edit 2
                set hostname "fgt"
                set ip 192.168.30.1
            next
        end
    next
end
```

Le `mode` du serveur décide de ce qu'il fait d'une question :

| Mode | Il consulte la zone locale ? | Il relaie le reste ? |
|------|------------------------------|----------------------|
| `recursive` | oui (les zones `shadow`, à usage interne) | oui, aux serveurs de `config system dns` |
| `forward-only` | **non**, il relaie tout | oui |
| `non-recursive` | oui (les zones `public` seulement) | non, il refuse |

::: warning
Le piège classique : on décrit une belle zone locale, on laisse l'interface en `forward-only`, et le nom reste introuvable. La zone n'est pas en cause, elle n'est simplement **jamais consultée**.
:::

Et pour tester, depuis le poste de la salle, nous interrogeons le FortiGate avec `dig` (l'outil standard d'interrogation DNS) :

```console
root@PC-SALLE:~# dig @192.168.30.1 srv-web.brumevent.local
; <<>> DiG 9.18.12-0ubuntu0.22.04.1-Ubuntu <<>> @192.168.30.1 srv-web.brumevent.local
; (1 server found)
;; global options: +cmd
;; Got answer:
;; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 256
;; flags: qr rd ra; QUERY: 1, ANSWER: 1, AUTHORITY: 0, ADDITIONAL: 1

;; OPT PSEUDOSECTION:
; EDNS: version: 0, flags:; udp: 4096
;; QUESTION SECTION:
;srv-web.brumevent.local.	IN	A

;; ANSWER SECTION:
srv-web.brumevent.local. 86400	IN	A	192.168.20.10

;; Query time: 0 msec
;; SERVER: 192.168.30.1#53(192.168.30.1) (UDP)
;; WHEN: Tue Dec 22 07:30:17 UTC 2026
;; MSG SIZE  rcvd: 68
```

Lisez la réponse : dans `ANSWER SECTION`, `srv-web.brumevent.local` a pour adresse `192.168.20.10`. Le FortiGate l'a trouvée dans sa zone locale, sans rien demander à personne. Dans les `flags`, `ra` (*recursion available*) dit qu'il sait aussi chercher ailleurs pour nous.

::: info
Pourquoi `set authoritative disable` ? Une zone **autoritaire** prétend tout savoir de son domaine : un nom qu'elle ne contient pas est déclaré inexistant. Ici, un nom absent de la zone est relayé aux serveurs amont. C'est le bon choix quand la zone locale ne fait que **compléter** un domaine qui existe aussi ailleurs.
:::

### NTP : l'heure juste

L'heure est une donnée de sécurité. Sans heure fiable, impossible de corréler les journaux de plusieurs équipements, de valider un certificat (qui n'est valable que pendant une période), ou de prouver à un auditeur *quand* quelque chose s'est produit. Le protocole **NTP** synchronise l'horloge sur un serveur de référence :

```fortios
FGT-01 # config system ntp
FGT-01 (ntp) # set ntpsync enable
FGT-01 (ntp) # set type custom
FGT-01 (ntp) # config ntpserver
FGT-01 (ntpserver) # edit 1
new entry '1' added
FGT-01 (1) # set server 198.51.100.10
FGT-01 (1) # next
FGT-01 (ntpserver) # end
FGT-01 (ntp) # end
FGT-01 # diagnose sys ntp status
synchronized: no, ntpsync: enabled, server-mode: enabled

ipv4 server(198.51.100.10) 198.51.100.10 -- unreachable(0x0)
	 no data
```

`synchronized: no` : normal, car notre serveur « Internet » ne fournit pas de service de temps (`unreachable`, `no data`). Sur un vrai réseau, on pointerait vers des serveurs de temps publics ou internes.

::: warning
Un pare-feu dont l'horloge dérive produit des journaux inutilisables en justice ou en audit. Vérifier la synchronisation NTP des équipements de sécurité fait partie de toute revue sérieuse.
:::

### Exercices

1. Une imprimante de la salle de réunion, d'adresse MAC `02:00:00:aa:bb:cc`, doit toujours recevoir `192.168.30.60`. Écrivez la réservation. L'adresse est hors de la plage distribuée : est-ce gênant ?
2. Un poste obtient bien une adresse, mais n'affiche aucun site ; `ping 198.51.100.10` répond. Quel service soupçonnez-vous, et comment le confirmez-vous ?
3. Deux équipements ont quatre minutes d'écart. Racontez en deux phrases pourquoi l'enquête sur un incident devient impossible.

::: summary
- Le FortiGate peut être **serveur DHCP** (`config system dhcp server`), avec plage, passerelle, durée de bail et réservations par adresse MAC.
- Le dialogue DHCP s'appelle **DORA** : Discover, Offer, Request, Acknowledge.
- Il est **client DNS** (`config system dns`) et **serveur DNS** (`config system dns-server`), avec une zone locale (`config system dns-database`). En mode `forward-only`, cette zone est ignorée.
- **NTP** (`config system ntp`) maintient une heure fiable, indispensable à la corrélation des journaux.
:::
