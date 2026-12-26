## Annexe B : le dictionnaire, d'une marque à l'autre

Quatre constructeurs, une seule norme, et quatre vocabulaires. Quand deux passerelles ne s'entendent pas, la moitié du travail consiste à traduire. Lisez ces tableaux en ligne.

### Les objets

| L'idée | Cisco IOS | Huawei VRP | FortiGate | strongSwan |
|---|---|---|---|---|
| La recette de phase 1 | `crypto ikev2 proposal` (IKEv1 : `crypto isakmp policy`) | `ike proposal` | `set proposal`, `set dhgrp` dans la phase 1 | `ike=` |
| Le voisin | `crypto ikev2 profile` et `set peer` | `ike peer` | `phase1-interface` | `right=` |
| La clé partagée | `crypto ikev2 keyring` (IKEv1 : `crypto isakmp key`) | `pre-shared-key cipher` | `set psksecret` | `/etc/ipsec.secrets` |
| La recette de phase 2 | `crypto ipsec transform-set` | `ipsec proposal` | `set proposal` dans la phase 2 | `esp=` |
| Le trafic à protéger | liste d'accès, `match address` | liste d'accès, `security acl` | `set src-subnet`, `set dst-subnet` | `leftsubnet=`, `rightsubnet=` |
| Ce qui réunit le tout | `crypto map` | `ipsec policy` | la phase 2, attachée à la phase 1 | `conn` |
| Où cela se pose | `crypto map` sur l'interface | `ipsec policy` sur l'interface | `set interface` ; puis route et politiques | rien à poser |

::: info
Remarquez la dernière ligne. Cisco (avec une crypto map), Huawei et strongSwan décident par **politique** : un paquet qui ressemble à la liste est chiffré. Le FortiGate décide par **route** : un paquet qui part vers l'interface du tunnel est chiffré. C'est le sujet du chapitre 13, et la source de la moitié des oublis.
:::

### Les algorithmes

| L'idée | Cisco IOS | Huawei VRP | FortiGate | strongSwan |
|---|---|---|---|---|
| AES-256 en phase 1 | `encryption aes-cbc-256` | `encryption-algorithm aes-256` | `aes256-…` | `aes256-…` |
| SHA-256 en phase 1 | `integrity sha256` | `authentication-algorithm sha2-256` | `…-sha256` | `…-sha256` |
| Groupe 14 | `group 14` | `dh group14` | `set dhgrp 14` | `modp2048` |
| Groupe 19 | `group 19` | `dh group19`, affiché `ECP-256` | `set dhgrp 19` | `ecp256` |
| ESP avec AES-256 | `esp-aes 256` | `esp encryption-algorithm aes-256` | `aes256-…` | `aes256-…` |
| ESP avec SHA-256 | `esp-sha256-hmac` | `esp authentication-algorithm sha2-256` | `…-sha256` | `…-sha256` |
| ESP avec AES-GCM | `esp-gcm 256` | selon le modèle | `aes256gcm` | `aes256gcm16` |
| PFS | `set pfs group19` | `pfs dh-group19` | `set dhgrp 19` dans la phase 2 | le groupe à la fin de `esp=` |

Deux pièges de traduction :

- chez strongSwan, `esp=aes256-sha256` sans groupe veut dire **sans PFS**. Le point d'exclamation final signifie « cette recette, et aucune autre » ;
- `ECP-256`, `ecp256`, `group 19` : trois noms, une seule courbe.

### Les réglages de vie

| L'idée | Cisco IOS | Huawei VRP | FortiGate | strongSwan |
|---|---|---|---|---|
| IKEv2 seul | un `ikev2-profile` sur la crypto map | `undo version 1` | `set ike-version 2` | `keyexchange=ikev2` |
| Durée de la phase 1 | `lifetime 28800` | `sa duration` | `set keylife` | `ikelifetime=` |
| Durée de la phase 2 | `set security-association lifetime seconds` | `sa duration time-based` | `set keylifeseconds` | `lifetime=` |
| Détection du voisin mort | `dpd 10 3 periodic` | `dpd type periodic`, `dpd idle-time` | `set dpd on-demand` | `dpdaction=`, `dpddelay=` |
| Monter sans attendre | un trafic régulier (`ip sla`) | voir votre version | `set auto-negotiate enable` | `auto=start` |
| Monter à la demande | par défaut | par défaut | par défaut | `auto=route` |

### Les mots de l'état

| Ce que l'on veut entendre | Cisco IOS | Huawei VRP | FortiGate | strongSwan |
|---|---|---|---|---|
| Phase 1 debout | `READY` (IKEv1 : `QM_IDLE`) | `RD`, ligne `v2:1` | `IKE SA: created 1/1` | `ESTABLISHED` |
| Phase 2 debout | `Active SAs: 2` | `RD`, ligne `v2:2` | `selectors(total,up): 1/1` | `INSTALLED` |
| Paquets chiffrés, sortants | `#pkts encaps` | `Outpacket encap count` | `tx(pkt,err)` | `bytes_o` |
| Paquets déchiffrés, entrants | `#pkts decaps` | `Inpacket decap count` | `rx(pkt,err)` | `bytes_i` |

### Ce qu'il ne faut pas oublier autour

| L'idée | Cisco IOS | Huawei VRP | FortiGate | strongSwan |
|---|---|---|---|---|
| Ne pas traduire le trafic du tunnel | `deny` en tête de la liste du NAT | `rule deny` en tête de la liste du NAT | pas de `set nat enable` sur ces politiques | `-m policy --pol ipsec` avant le `MASQUERADE` |
| La route vers l'autre site | la route par défaut suffit | la route par défaut suffit | **une route vers l'interface du tunnel** | posée par `charon`, table 220 |
| Autoriser le trafic déchiffré | la liste d'entrée ne voit que le paquet chiffré | la même chose dans notre laboratoire | **une politique par sens** | chaîne `FORWARD` |
| Réduire les paquets | `ip tcp adjust-mss 1360` | `tcp adjust-mss 1360` | `set tcp-mss-sender`, `set tcp-mss-receiver` | cible `TCPMSS` d'`iptables` |

::: remember
Quand vous configurez un tunnel entre deux marques, remplissez d'abord une **feuille** à deux colonnes, dans le vocabulaire de la **norme** : AES-256, SHA-256, groupe 19, 8 heures, 1 heure. Traduisez ensuite, chacun de son côté. Traduire directement d'une marque à l'autre, c'est traduire une traduction.
:::
