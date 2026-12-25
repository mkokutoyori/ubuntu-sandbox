## Trois marques, une seule langue

Tréval parle à Kermaric, Kermaric parle à Ancelin. Il manque un côté au triangle : Ancelin et Tréval, un Huawei et un FortiGate. Ancelin attend toujours de pouvoir ouvrir l'application de commandes ; aujourd'hui, le petit épeautre passe en priorité.

Vous connaissez chaque équipement séparément. Ce chapitre vous apprend à passer de l'un à l'autre sans vous perdre, parce que dans la vraie vie, l'équipement d'en face est *toujours* de l'autre marque.

### Le dictionnaire

Les trois constructeurs parlent la même langue sur le fil : elle s'appelle IKE, et une RFC la décrit. Mais dans leurs menus, chacun a baptisé les pièces à sa façon.

| L'idée | Cisco IOS | Huawei VRP | FortiGate |
|---|---|---|---|
| Algorithmes de phase 1 | `isakmp policy` (v1), `ikev2 proposal` (v2) | `ike proposal` | `proposal`, `dhgrp` dans phase1 |
| Le correspondant | `set peer` et `ikev2 profile` | `ike peer` | `remote-gw` dans phase1 |
| La clé pré-partagée | `isakmp key`, `ikev2 keyring` | `pre-shared-key` | `psksecret` |
| Algorithmes de phase 2 | `transform-set` | `ipsec proposal` | `proposal` dans phase2 |
| Quoi protéger | crypto ACL | `security acl` | `src-subnet`, `dst-subnet` |
| PFS | `set pfs` | `pfs` | `pfs`, `dhgrp` dans phase2 |
| L'assemblage | `crypto map` | `ipsec policy` | l'interface de tunnel |
| La mise en service | `crypto map` sur l'interface | `ipsec policy` sur l'interface | route et politiques |

::: warning
Trois faux amis. Une *policy* Cisco, ce sont des algorithmes ; une *policy* Huawei, c'est l'assemblage ; une *policy* FortiGate, c'est une règle de pare-feu. Et `proposal` désigne la phase 1 ou la phase 2 selon l'endroit où vous le lisez. Au téléphone, dites « phase 1 » et « phase 2 », jamais « la policy ».
:::

Les unités aussi se traduisent. `modp2048`, `MODP-2048`, `group 14`, `dh group14`, `dhgrp 14` : c'est la même chose. `ECP-256` et groupe 19 aussi. Quand un partenaire vous envoie sa fiche, commencez par la réécrire dans **vos** mots.

### La feuille

| | Tréval | Ancelin |
|---|---|---|
| Passerelle | `203.0.113.2` | `203.0.113.14` |
| Réseau | `10.10.0.0/24` | `10.30.0.0/24` |
| Phase 1 | IKEv2, AES-256, SHA-256, groupe 19 | *idem* |
| Clé | `Epeautre-Gris-3315` | *idem* |
| Phase 2 | ESP, AES-256, SHA-256, PFS groupe 19 | *idem* |

### Ancelin

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike proposal 20
[R-ANCELIN-ike-proposal-20]encryption-algorithm aes-256
[R-ANCELIN-ike-proposal-20]authentication-algorithm sha2-256
[R-ANCELIN-ike-proposal-20]integrity-algorithm hmac-sha2-256
[R-ANCELIN-ike-proposal-20]authentication-method pre-share
[R-ANCELIN-ike-proposal-20]dh group19
[R-ANCELIN-ike-proposal-20]quit
[R-ANCELIN]ike peer TREVAL
[R-ANCELIN-ike-peer-TREVAL]undo version 1
[R-ANCELIN-ike-peer-TREVAL]pre-shared-key cipher Epeautre-Gris-3315
[R-ANCELIN-ike-peer-TREVAL]ike-proposal 20
[R-ANCELIN-ike-peer-TREVAL]remote-address 203.0.113.2
[R-ANCELIN-ike-peer-TREVAL]dpd type periodic
[R-ANCELIN-ike-peer-TREVAL]quit
```

Presque tout est familier. Deux nouveautés par rapport au chapitre 6 :

- `integrity-algorithm` : IKEv2 distingue l'algorithme qui **scelle** les messages de celui qui **fabrique les clés**. En IKEv1, `authentication-algorithm` faisait les deux ;
- `undo version 1` au lieu d'`undo version 2`. Un `ike peer` neuf répond aux deux versions, et ouvre toujours en IKEv2 ; on **retire** celle dont on ne veut pas. C'est une façon de penser très Huawei : on ne choisit pas, on élimine.

La proposition 10 reste en place pour Kermaric. Chaque `ike peer` désigne la sienne : les deux tunnels ne se mélangent pas.

```vrp
[R-ANCELIN]acl number 3001
[R-ANCELIN-acl-adv-3001]rule 5 permit ip source 10.30.0.0 0.0.0.255 destination 10.10.0.0 0.0.0.255
[R-ANCELIN-acl-adv-3001]quit
[R-ANCELIN]ipsec policy MOULINS 20 isakmp
[R-ANCELIN-ipsec-policy-MOULINS-20]security acl 3001
[R-ANCELIN-ipsec-policy-MOULINS-20]ike-peer TREVAL
[R-ANCELIN-ipsec-policy-MOULINS-20]proposal AES256-SHA256
[R-ANCELIN-ipsec-policy-MOULINS-20]pfs dh-group19
[R-ANCELIN-ipsec-policy-MOULINS-20]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
<R-ANCELIN>display ike peer brief
Current ike peer number: 2
---------------------------------------------------------------------------
Peer name        Version  Exchange-mode   Proposal   Id-type   RemoteAddr
---------------------------------------------------------------------------
KERMARIC         v1       main            10         IP        203.0.113.10
TREVAL           v2       main            20         IP        203.0.113.2
```

Même `ipsec policy MOULINS`, nouvelle ligne `20` : le même principe que la crypto map. L'`ipsec proposal` du chapitre 6 ressert telle quelle. Et le dernier tableau résume les deux correspondants : un `v1`, un `v2`.

### Tréval

Le tunnel :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-ANCELIN"
new entry 'VPN-ANCELIN' added
FGT-TREVAL (VPN-ANCELIN) # set interface "wan1"
FGT-TREVAL (VPN-ANCELIN) # set ike-version 2
FGT-TREVAL (VPN-ANCELIN) # set peertype any
FGT-TREVAL (VPN-ANCELIN) # set proposal aes256-sha256
FGT-TREVAL (VPN-ANCELIN) # set dhgrp 19
FGT-TREVAL (VPN-ANCELIN) # set remote-gw 203.0.113.14
FGT-TREVAL (VPN-ANCELIN) # set psksecret "Epeautre-Gris-3315"
FGT-TREVAL (VPN-ANCELIN) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-ANCELIN-P2"
new entry 'VPN-ANCELIN-P2' added
FGT-TREVAL (VPN-ANCELIN-P2) # set phase1name "VPN-ANCELIN"
FGT-TREVAL (VPN-ANCELIN-P2) # set proposal aes256-sha256
FGT-TREVAL (VPN-ANCELIN-P2) # set pfs enable
FGT-TREVAL (VPN-ANCELIN-P2) # set dhgrp 19
FGT-TREVAL (VPN-ANCELIN-P2) # set src-subnet 10.10.0.0 255.255.255.0
FGT-TREVAL (VPN-ANCELIN-P2) # set dst-subnet 10.30.0.0 255.255.255.0
FGT-TREVAL (VPN-ANCELIN-P2) # next
FGT-TREVAL (phase2-interface) # end
```

La route et les politiques :

```fortios
FGT-TREVAL # config firewall address
FGT-TREVAL (address) # edit "NET-ANCELIN"
new entry 'NET-ANCELIN' added
FGT-TREVAL (NET-ANCELIN) # set subnet 10.30.0.0 255.255.255.0
FGT-TREVAL (NET-ANCELIN) # next
FGT-TREVAL (address) # end
FGT-TREVAL # config router static
FGT-TREVAL (static) # edit 11
new entry '11' added
FGT-TREVAL (11) # set dst 10.30.0.0 255.255.255.0
FGT-TREVAL (11) # set device "VPN-ANCELIN"
FGT-TREVAL (11) # next
FGT-TREVAL (static) # end
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 20
new entry '20' added
FGT-TREVAL (20) # set name "Treval-vers-Ancelin"
FGT-TREVAL (20) # set srcintf "port1"
FGT-TREVAL (20) # set dstintf "VPN-ANCELIN"
FGT-TREVAL (20) # set srcaddr "NET-TREVAL"
FGT-TREVAL (20) # set dstaddr "NET-ANCELIN"
FGT-TREVAL (20) # set action accept
FGT-TREVAL (20) # set schedule "always"
FGT-TREVAL (20) # set service "ALL"
FGT-TREVAL (20) # next
FGT-TREVAL (policy) # edit 21
new entry '21' added
FGT-TREVAL (21) # set name "Ancelin-vers-Treval"
FGT-TREVAL (21) # set srcintf "VPN-ANCELIN"
FGT-TREVAL (21) # set dstintf "port1"
FGT-TREVAL (21) # set srcaddr "NET-ANCELIN"
FGT-TREVAL (21) # set dstaddr "NET-TREVAL"
FGT-TREVAL (21) # set action accept
FGT-TREVAL (21) # set schedule "always"
FGT-TREVAL (21) # set service "ALL"
FGT-TREVAL (21) # next
FGT-TREVAL (policy) # end
```

Avez-vous remarqué que `NET-TREVAL` n'est pas redéfini ? Les objets d'adresse se partagent. Dans deux ans, quand Tréval changera de réseau, vous corrigerez **un** objet, et toutes les politiques suivront.

### Le triangle est fermé

```console
root@pc-ancelin:~# curl -s http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

Ancelin peut commander sa farine. Qu'en disent les deux passerelles ?

```vrp
<R-ANCELIN>display ike sa
IKE SA information :
    Conn-ID       Peer            VPN   Flag(s)   Phase   RemoteType  RemoteID
  ----------------------------------------------------------------------------------
    1             203.0.113.2:500       RD|ST|A   v2:2    IP          203.0.113.2
    1001          203.0.113.2:500       RD|ST|A   v2:1    IP          203.0.113.2

   Number of IKE SA : 2
  ----------------------------------------------------------------------------------

  Flag Description:
  RD--READY   ST--STAYALIVE   RL--REPLACED   FD--FADING   TO--TIMEOUT
  HRT--HEARTBEAT   LKG--LAST KNOWN GOOD SEQ NO.   BCK--BACKED UP
  M--ACTIVE   S--STANDBY   A--ALONE  NEG--NEGOTIATING
```

`v2:1` et `v2:2` : les deux étages d'IKEv2, vus par Huawei. Un nouveau drapeau est apparu, `ST` pour *stay alive* : c'est ce côté-ci qui a **initié** l'association, c'est donc lui qui la renouvellera.

```vrp
<R-ANCELIN>display ipsec sa remote 203.0.113.2
ipsec sa information:
===============================
Interface: GigabitEthernet0/0/0
===============================
 -----------------------------
  IPSec policy name: "MOULINS"
  Sequence number  : 20
  Acl group        : 3001
  Acl rule         : 5
  Mode             : ISAKMP
  -----------------------------
    Connection ID     : 1
    Encapsulation mode: Tunnel
    Holding time      : 0d 0h 0m 40s
    Tunnel local      : 203.0.113.14:500
    Tunnel remote     : 203.0.113.2:500
    Flow source       : 10.30.0.0/255.255.255.0 0/0
    Flow destination  : 10.10.0.0/255.255.255.0 0/0

    [Outbound ESP SAs]
      SPI: 3143617124 (0xbb5fca64)
      Proposal: ESP-ENCRYPT-AES-256 SHA2-256-128
      SA remaining key duration (kilobytes/sec): 1843199/3560
      Outpacket count       : 6
      Outpacket encap count : 6
      Outpacket drop count  : 0
      Slice Failure: 0
      Max sent sequence-number: 6
      UDP encapsulation used for NAT traversal: N

    [Inbound ESP SAs]
      SPI: 3356179559 (0xc80b3c67)
      Proposal: ESP-ENCRYPT-AES-256 SHA2-256-128
      SA remaining key duration (kilobytes/sec): 1843199/3560
      Inpacket count        : 5
      Inpacket decap count  : 5
      Inpacket drop count   : 0
      Authentication Failure: 0
      Replay Failure: 0
      Decrypt Check Failure: 0
      Max received sequence-number: 5
      UDP encapsulation used for NAT traversal: N
      Anti-replay : Enable
      Anti-replay window size: 64
```

La ligne `Sequence number : 20` et l'`Acl group : 3001` vous disent quelle ligne de votre configuration a produit ce tunnel. Précieux, le jour où il y en a quarante.

```fortios
FGT-TREVAL # diagnose vpn tunnel list name VPN-ANCELIN
name=VPN-ANCELIN ver=2 serial=3 203.0.113.2:0->203.0.113.14:0
bound_if=wan1 lgwy=static/1 tun=intf mode=auto/1 encap=none/yes
proxyid_num=1 child_num=1 refcnt=1 ilast=60 olast=60
stat: rxp=6 txp=5 rxb=393 txb=579
dpd: mode=on-demand on=1 idle=5000ms retry=3 count=0
natt: mode=none draft=0 interval=0 remote_port=0
proxyid=VPN-ANCELIN-P2 proto=0 sa=1 ref=1 serial=1
  src: 0:10.10.0.0/255.255.255.0:0
  dst: 0:10.30.0.0/255.255.255.0:0
  SA: life=43200 pfs=enabled dh=19 enc=aes256-sha256
```

Tout y est, en une ligne : `pfs=enabled dh=19 enc=aes256-sha256`. Et `dpd: mode=on-demand` : ce FortiGate ne demande des nouvelles que s'il a un doute.

Un dernier tour de piste depuis le serveur de Tréval, vers les deux autres moulins :

```console
root@srv-erp:~# for ip in 10.20.0.10 10.30.0.10; do ping -c 2 -q $ip | grep packets; done
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
```

::: info
Vous venez de construire un **maillage complet** (*full mesh*) : chaque site parle directement à chaque autre. Avec trois sites, trois tunnels. Avec quatre, six. Avec vingt, cent quatre-vingt-dix ! La formule est `n × (n − 1) ÷ 2`, et c'est elle qui décide un jour les entreprises à passer à l'étoile (*hub and spoke*), où tout le monde passe par le siège. Nous en reparlerons.
:::

### Ce que vous n'avez pas écrit

Relisez la feuille de tout à l'heure : elle tient en cinq lignes. La configuration de chaque équipement en contient deux fois plus. D'où vient le reste ? Des **valeurs par défaut** (*defaults*), c'est-à-dire des décisions prises à votre place, un jour, dans un bureau de Californie ou de Shenzhen. Tant que les deux bouts sont de la même marque, ils se trompent ensemble, et tout marche. Entre deux marques, chacun apporte ses habitudes.

La seule façon honnête de les connaître est de les demander. On crée un brouillon, on n'y met que le strict minimum, et l'on regarde ce que l'équipement a ajouté. Le FortiGate d'abord :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "BROUILLON"
new entry 'BROUILLON' added
FGT-TREVAL (BROUILLON) # set interface "wan1"
FGT-TREVAL (BROUILLON) # set remote-gw 198.51.100.77
FGT-TREVAL (BROUILLON) # set psksecret "Brouillon-0000"
FGT-TREVAL (BROUILLON) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "BROUILLON-P2"
new entry 'BROUILLON-P2' added
FGT-TREVAL (BROUILLON-P2) # set phase1name "BROUILLON"
FGT-TREVAL (BROUILLON-P2) # next
FGT-TREVAL (phase2-interface) # end
```

```fortios
FGT-TREVAL # show full-configuration vpn ipsec phase1-interface BROUILLON | grep ike-version
        set ike-version 1
FGT-TREVAL # show full-configuration vpn ipsec phase1-interface BROUILLON | grep proposal
        set proposal aes128-sha256 aes256-sha256
FGT-TREVAL # show full-configuration vpn ipsec phase1-interface BROUILLON | grep dhgrp
        set dhgrp 14 5
FGT-TREVAL # show full-configuration vpn ipsec phase2-interface BROUILLON-P2
config vpn ipsec phase2-interface
    edit "BROUILLON-P2"
        set phase1name "BROUILLON"
        set proposal aes128-sha256 aes256-sha256
        set src-subnet 0.0.0.0 0.0.0.0
        set dst-subnet 0.0.0.0 0.0.0.0
        set src-addr-type subnet
        set dst-addr-type subnet
        set pfs enable
        set dhgrp 14 5
        set keylifeseconds 43200
        set auto-negotiate disable
    next
end
```

IKE version **1**, alors que vous n'avez rien demandé. Deux recettes par phase au lieu d'une. Deux groupes, 14 et 5. Des sélecteurs `0.0.0.0/0` : « tout vers tout ». Et 43 200 secondes, soit douze heures, pour une phase 2 que les deux autres marques renouvellent toutes les heures.

On efface le brouillon, et l'on passe chez Huawei :

```fortios
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # delete "BROUILLON-P2"
FGT-TREVAL (phase2-interface) # end
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # delete "BROUILLON"
FGT-TREVAL (phase1-interface) # end
```

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike proposal 99
[R-ANCELIN-ike-proposal-99]display this
#
ike proposal 99
 encryption-algorithm des
 dh group1
 authentication-algorithm sha1
#
[R-ANCELIN-ike-proposal-99]quit
[R-ANCELIN]undo ike proposal 99
[R-ANCELIN]ike peer BROUILLON
[R-ANCELIN-ike-peer-BROUILLON]quit
[R-ANCELIN]display ike peer name BROUILLON | include version|DPD
   IKE version                : Version one and two
   DPD                        : Enable
   DPD mode                   : Periodic
   DPD idle time              : 10
   DPD retransmit interval    : 15
   DPD retry limit            : 3
[R-ANCELIN]undo ike peer BROUILLON
[R-ANCELIN]quit
```

Une proposition IKE vide n'est pas vide : c'est `des`, `group1`, `sha1`. Trois noms qui dormaient déjà dans la colonne « à ne plus jamais employer » du chapitre 9. Le correspondant, lui, accepte les deux versions d'IKE. Et chez Cisco ?

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto isakmp policy 99
R-KERMARIC(config-isakmp)#end
*Dec 28 10:38:36.024: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#show crypto isakmp policy
Global IKE policy
Protection suite of priority 10
	encryption algorithm:   AES - Advanced Encryption Standard (256 bit keys).
	hash algorithm:         Secure Hash Standard 2 (256 bit)
	authentication method:  Pre-Shared Key
	Diffie-Hellman group:   #14 (2048 bit)
	lifetime:               28800 seconds, no volume limit
Protection suite of priority 99
	encryption algorithm:   DES
	hash algorithm:         Secure Hash Standard
	authentication method:  Rivest-Shamir-Adleman Signature
	Diffie-Hellman group:   #1 (768 bit)
	lifetime:               86400 seconds, no volume limit
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#no crypto isakmp policy 99
R-KERMARIC(config)#end
*Dec 28 10:38:36.024: %SYS-5-CONFIG_I: Configured from console by console
```

La même époque : DES, groupe 1. Avec une surprise en plus, `Rivest-Shamir-Adleman Signature` : sans la ligne `authentication pre-share`, ce routeur attend un **certificat**. Votre clé pré-partagée a beau être juste, elle ne servira à rien.

::: warning
Ces valeurs changent d'une version de logiciel à l'autre, et c'est bien ce qui les rend dangereuses : les plus récentes sont plus sérieuses. Le jour où l'on met à jour un seul des deux équipements, une ligne que personne n'a écrite peut changer de sens. **Écrivez tout ce qui figure sur la feuille**, même lorsque la valeur par défaut vous convient.
:::

Le tableau à garder sous la main, tel que nos trois machines viennent de le dire :

| Sans rien préciser | Cisco IOS | Huawei VRP | FortiGate |
|---|---|---|---|
| Version d'IKE | selon les commandes employées | les deux | 1 |
| Phase 1 | DES, SHA-1, groupe 1 | DES, SHA-1, groupe 1 | AES-128 ou 256, SHA-256, groupes 14 et 5 |
| Authentification | signature RSA | clé pré-partagée | clé pré-partagée |
| Durée de phase 1 | 86 400 s | 86 400 s | 86 400 s |
| Durée de phase 2 | 3 600 s | 3 600 s | 43 200 s |
| PFS | non | non | **oui**, groupes 14 et 5 |
| Sélecteurs | aucun : l'ACL est obligatoire | aucun : l'ACL est obligatoire | tout vers tout |
| DPD | non | périodique | à la demande |

Toutes ces différences ne se valent pas. Les **durées** peuvent diverger sans dommage : nous l'avons vu au chapitre 10, le plus pressé renouvelle, et l'autre suit. Le **DPD** aussi : chacun veille à sa manière. En revanche, version, algorithmes, groupe, sélecteurs et PFS doivent s'accorder. Et le dernier de cette liste est un farceur.

### La panne qui attend une heure

Un vendredi, 17 h. Quelqu'un configure Tréval d'après la feuille, mais oublie une ligne : le groupe de la **phase 2**. Le FortiGate garde donc le sien, 14, quand Ancelin exige 19. Mettons-nous dans cette situation :

```fortios
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-ANCELIN-P2"
FGT-TREVAL (VPN-ANCELIN-P2) # set dhgrp 14
FGT-TREVAL (VPN-ANCELIN-P2) # next
FGT-TREVAL (phase2-interface) # end
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-ANCELIN
```

Puis on teste, comme tout le monde :

```console
root@pc-ancelin:~# curl -s http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

La page s'affiche. Les deux étages sont debout :

```vrp
<R-ANCELIN>display ike sa | include 203.0.113.2
    3             203.0.113.2:500       RD|A      v2:2    IP          203.0.113.2
    1002          203.0.113.2:500       RD|A      v2:1    IP          203.0.113.2
```

On ferme son ordinateur, on souhaite un bon week-end à la ronde. Une heure passe.

```console
root@pc-ancelin:~# curl -s -m 5 http://10.10.0.20/ || echo 'rien'
rien
```

::: question
Personne n'a touché à rien. Qu'est-ce qui a changé en une heure ?
:::

```vrp
<R-ANCELIN>display ike sa | include 203.0.113.2
    1002          203.0.113.2:500       RD|A      v2:1    IP          203.0.113.2
<R-ANCELIN>display ipsec sa brief
IPSec SA information:
  Src address      Dst address      SPI         VPN  Protocol  Algorithm
  ----------------------------------------------------------------------------------

  Number of IPSec SA: 0
  ----------------------------------------------------------------------------------
```

Regardez ce qui **manque**. `v2:1` est là : les deux gardiens se connaissent, se parlent, se font confiance. `v2:2` a disparu, et la liste des SA est vide (celles de Kermaric, faute de trafic, se sont éteintes aussi, et renaîtront au premier paquet). Il reste un bureau ouvert, et plus de camion.

::: info
C'est pour cela que ces pannes sont si mal décrites au téléphone. Le tableau de bord de l'opérateur affiche « IKE : établi », en vert, et il a raison. Celui de l'utilisateur affiche une page blanche, et il a raison aussi. Demandez toujours **quel étage** est debout.
:::

Le FortiGate donne l'heure du décès. Même méthode de filtrage qu'au chapitre 10 : on lance une première fois sans `start-line`, on lit le nombre de lignes trouvées, et l'on ne demande que la dernière.

```fortios
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter field action tunnel-down
FGT-TREVAL # execute log filter start-line 17
FGT-TREVAL # execute log display
17 logs found.
1 logs returned.
100.0% of logs has been searched.

1: date=2026-12-28 time=12:38:56 eventtime=1798457936731879200 logid="0101037138" type="event" subtype="vpn" level="notice" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec connection status changed" msg="IPsec connection status change" action="tunnel-down" remip=203.0.113.14 locip=203.0.113.2 remport=500 locport=500 outintf="wan1" cookies="f410c64873c1806f/3fce19c7f212cb28" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-ANCELIN" tunnelip=N/A tunneltype="ipsec" duration=3600 sentbyte=579 rcvdbyte=393 nextstat=0
FGT-TREVAL # execute log filter reset
```

`duration=3600`. Pas 3 412, pas 5 871 : **trois mille six cents**, tout rond. Une panne qui survient à une heure ronde n'est jamais un hasard, c'est une durée de vie qui expire. Et pourquoi la suivante n'est-elle pas née ?

```fortios
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter field level error
FGT-TREVAL # execute log filter start-line 15
FGT-TREVAL # execute log display
15 logs found.
1 logs returned.
100.0% of logs has been searched.

1: date=2026-12-28 time=12:39:39 eventtime=1798457979032002300 logid="0101037125" type="event" subtype="vpn" level="error" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec phase 2 error" msg="IPsec phase 2 error" action="negotiate" remip=203.0.113.14 locip=203.0.113.2 remport=500 locport=500 outintf="wan1" cookies="f410c64873c1806f/3fce19c7f212cb28" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-ANCELIN" status="negotiate_error" reason="peer SA proposal not match local policy"
FGT-TREVAL # execute log filter reset
```

`IPsec phase 2 error`, donc inutile de vérifier la clé ou l'adresse. `peer SA proposal not match local policy` : ce que l'autre propose ne correspond pas à ce que j'ai. Le message ne dit pas **quoi**. FortiOS emploie cette même phrase pour un algorithme, un groupe ou un sélecteur qui ne va pas. À nous de comparer, ligne à ligne :

```vrp
<R-ANCELIN>display ipsec policy name MOULINS | include Peer|secrecy|time
    Peer name    :  KERMARIC
    Perfect forward secrecy: DH group 14
    IPSec SA local duration(time based): 3600 seconds
    Peer name    :  TREVAL
    Perfect forward secrecy: DH group 19
    IPSec SA local duration(time based): 3600 seconds
```

```fortios
FGT-TREVAL # show full-configuration vpn ipsec phase2-interface VPN-ANCELIN-P2
config vpn ipsec phase2-interface
    edit "VPN-ANCELIN-P2"
        set phase1name "VPN-ANCELIN"
        set proposal aes256-sha256
        set src-subnet 10.10.0.0 255.255.255.0
        set dst-subnet 10.30.0.0 255.255.255.0
        set src-addr-type subnet
        set dst-addr-type subnet
        set pfs enable
        set dhgrp 14
        set keylifeseconds 43200
        set auto-negotiate disable
    next
end
```

Les algorithmes : identiques. Les réseaux : en miroir. PFS : **19** d'un côté, **14** de l'autre. Trouvé.

Reste le mystère principal : pourquoi cela marchait-il au début ? Souvenez-vous du chapitre 8. En IKEv2, la **première** CHILD_SA naît dans le message `IKE_AUTH`, avec des clés tirées de l'échange Diffie-Hellman qui vient d'avoir lieu. Aucun second échange, donc aucun groupe de phase 2 à comparer, donc aucun désaccord. Le groupe de PFS n'est lu que plus tard, au premier `CREATE_CHILD_SA`, c'est-à-dire… au premier renouvellement. En IKEv1, la même faute se serait vue à la première seconde.

::: remember
En IKEv2, **un tunnel qui monte ne prouve pas que PFS concorde**. L'erreur dort jusqu'au premier renouvellement : une heure ici, douze heures entre deux FortiGate. Un essai d'interopérabilité n'est terminé qu'après avoir vu les clés se renouveler **une fois**.
:::

On répare, au bon endroit cette fois :

```fortios
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-ANCELIN-P2"
FGT-TREVAL (VPN-ANCELIN-P2) # set dhgrp 19
FGT-TREVAL (VPN-ANCELIN-P2) # next
FGT-TREVAL (phase2-interface) # end
```

```console
root@pc-ancelin:~# curl -s -m 5 http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

« Ça marche ! » Oui, mais cela marchait déjà vendredi à 17 h. Cette fois, on attend la preuve :

```vrp
<R-ANCELIN>display ike sa | include 203.0.113.2
    5             203.0.113.2:500       RD|A      v2:2    IP          203.0.113.2
    1002          203.0.113.2:500       RD|A      v2:1    IP          203.0.113.2
```

```console
root@pc-ancelin:~# curl -s -m 5 http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

Une heure et une minute plus tard, `v2:2` est toujours là, avec des clés neuves, et la farine se commande. Maintenant, vous pouvez partir en week-end.

::: info
En vrai, on n'attend pas une heure devant son écran. On abaisse la durée de phase 2 à quelques minutes le temps de l'essai, comme au chapitre 10, on regarde passer un renouvellement, et l'on remet la durée prévue. Cinq minutes d'essai, contre un lundi matin difficile.
:::

### La méthode, quand la marque d'en face est inconnue

Un jour, le correspondant aura un équipement dont vous n'avez jamais entendu parler. Peu importe. La méthode est toujours la même :

1. **la feuille d'abord**, remplie à deux, au téléphone. Pas « comme d'habitude », pas « les réglages standard » : des mots et des chiffres ;
2. la **version d'IKE**, un seul groupe, un seul algorithme par case. Moins il y a de choix, moins il y a de surprises ;
3. les réseaux **en miroir**, avec le **masque** exact ;
4. un premier essai avec les deux personnes devant leur écran, chacune provoquant le trafic **à son tour**, et l'on ne raccroche pas avant d'avoir vu un renouvellement ;
5. et l'on garde la feuille. Elle vaudra de l'or dans trois ans.

### Exercice : le traducteur

*Sans terminal.* Un partenaire vous envoie ce morceau de configuration Huawei :

```
ike proposal 5
 encryption-algorithm aes-256
 authentication-algorithm sha2-384
 authentication-method pre-share
 dh group20
ike peer MOULINS
 undo version 1
 pre-shared-key cipher %^%#...
 ike-proposal 5
 remote-address 203.0.113.2
acl number 3005
 rule 5 permit ip source 172.16.8.0 0.0.0.255 destination 10.10.0.0 0.0.0.255
ipsec proposal P5
 esp encryption-algorithm aes-256
 esp authentication-algorithm sha2-256
ipsec policy VPN 1 isakmp
 security acl 3005
 ike-peer MOULINS
 proposal P5
 pfs dh-group20
```

1. Remplissez votre feuille.
2. Écrivez les deux sous-réseaux de la phase 2 du FortiGate de Tréval. Attention au sens.
3. Que manque-t-il dans ce que l'on vous a envoyé ?
4. Un collègue pressé remplit le FortiGate, mais oublie `dhgrp` dans la phase 1 **et** dans la phase 2. Que verra-t-on, et quand ?

#### Correction

**1.** IKEv2 (la version 1 est retirée), AES-256, SHA-384, groupe 20, clé pré-partagée. Phase 2 : ESP, AES-256, SHA-256, PFS groupe 20.

**2.** Du point de vue de Tréval, tout est en miroir : `src-subnet 10.10.0.0 255.255.255.0` et `dst-subnet 172.16.8.0 255.255.255.0`.

**3.** Deux choses. La **clé**, affichée chiffrée : on vous la donnera par un autre canal, au téléphone, jamais dans le même courriel. Et l'**adresse publique** du partenaire, sans laquelle vous ne pouvez pas remplir `remote-gw`. On oublie toujours son propre numéro de téléphone.

**4.** Le FortiGate propose alors les groupes 14 et 5, et le partenaire veut 20. En phase 1, l'échec est immédiat, `IPsec phase 1 error` : rien ne monte. Le collègue corrige la phase 1, le tunnel monte, il s'en va content. Et l'oubli de la phase 2 se rappelle à lui une heure plus tard, au premier renouvellement. Deux fois la même faute, deux symptômes qui n'ont pas l'air parents.

::: summary
- Les trois marques parlent le même IKE ; seuls les **noms** changent. Traduisez toujours vers « phase 1 » et « phase 2 ».
- **Huawei** en IKEv2 : `undo version 1` dans l'`ike peer`, `integrity-algorithm` dans la proposition, `pfs` dans l'`ipsec policy`.
- Une seule `ipsec policy` par interface, une **ligne** par correspondant, comme la crypto map.
- **FortiGate** : phase 1, phase 2, route, deux politiques, et des objets d'adresse partagés.
- Les **valeurs par défaut** diffèrent d'une marque à l'autre et d'une version à l'autre : on écrit tout ce qui est sur la feuille. Les durées et le DPD peuvent diverger ; le reste, non.
- En IKEv2, un désaccord sur **PFS** ne se voit qu'au premier **renouvellement** : `duration=3600` tout rond le trahit.
- Un maillage complet coûte `n × (n − 1) ÷ 2` tunnels.
- La feuille se remplit **à deux**, avant le clavier.
:::
