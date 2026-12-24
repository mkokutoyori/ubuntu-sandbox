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
- `undo version 1` au lieu d'`undo version 2`. Un `ike peer` neuf accepte les deux versions ; on **retire** celle dont on ne veut pas. C'est une façon de penser très Huawei : on ne choisit pas, on élimine.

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
      SPI: 1244388321 (0x4a2bdbe1)
      Proposal: ESP-ENCRYPT-AES-256 SHA2-256-128
      SA remaining key duration (kilobytes/sec): 1843199/3560
      Outpacket count       : 6
      Outpacket encap count : 6
      Outpacket drop count  : 0
      Slice Failure: 0
      Max sent sequence-number: 6
      UDP encapsulation used for NAT traversal: N

    [Inbound ESP SAs]
      SPI: 3059734255 (0xb65fd6ef)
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
name=VPN-ANCELIN ver=2 serial=2 203.0.113.2:0->203.0.113.14:0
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

### La méthode, quand la marque d'en face est inconnue

Un jour, le correspondant aura un équipement dont vous n'avez jamais entendu parler. Peu importe. La méthode est toujours la même :

1. **la feuille d'abord**, remplie à deux, au téléphone. Pas « comme d'habitude », pas « les réglages standard » : des mots et des chiffres ;
2. la **version d'IKE**, un seul groupe, un seul algorithme par case. Moins il y a de choix, moins il y a de surprises ;
3. les réseaux **en miroir**, avec le **masque** exact ;
4. un premier essai avec les deux personnes devant leur écran, chacune provoquant le trafic **à son tour** ;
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

#### Correction

**1.** IKEv2 (la version 1 est retirée), AES-256, SHA-384, groupe 20, clé pré-partagée. Phase 2 : ESP, AES-256, SHA-256, PFS groupe 20.

**2.** Du point de vue de Tréval, tout est en miroir : `src-subnet 10.10.0.0 255.255.255.0` et `dst-subnet 172.16.8.0 255.255.255.0`.

**3.** Deux choses. La **clé**, affichée chiffrée : on vous la donnera par un autre canal, au téléphone, jamais dans le même courriel. Et l'**adresse publique** du partenaire, sans laquelle vous ne pouvez pas remplir `remote-gw`. On oublie toujours son propre numéro de téléphone.

::: summary
- Les trois marques parlent le même IKE ; seuls les **noms** changent. Traduisez toujours vers « phase 1 » et « phase 2 ».
- **Huawei** en IKEv2 : `undo version 1` dans l'`ike peer`, `integrity-algorithm` dans la proposition, `pfs` dans l'`ipsec policy`.
- Une seule `ipsec policy` par interface, une **ligne** par correspondant, comme la crypto map.
- **FortiGate** : phase 1, phase 2, route, deux politiques, et des objets d'adresse partagés.
- Un maillage complet coûte `n × (n − 1) ÷ 2` tunnels.
- La feuille se remplit **à deux**, avant le clavier.
:::
