# Annexes {.part}

::: part-intro
Trois aide-mémoire, à garder près du clavier : les commandes, le dictionnaire, les messages d'erreur. On ne les lit pas d'une traite, on y revient. Le numéro de chapitre vous ramène à l'explication complète.
:::

## Annexe A : quelle commande pour quelle question ?

On ne retient pas des commandes, on retient des **questions**. En voici la liste, dans l'ordre du chapitre 22. Les noms (`TREVAL`, `VPN-KERMARIC`…) sont ceux de notre laboratoire : mettez les vôtres.

::: info
Une même passerelle parle de ses voisins de trois façons : par leur **adresse** (Cisco, Huawei), par le **nom du tunnel** (FortiGate), par le **nom de la connexion** (strongSwan). Si une commande répond « rien », vérifiez d'abord que vous appelez le voisin comme il faut.
:::

### Cisco IOS

| La question | La commande | Le mot à chercher | Chap. |
|---|---|---|---|
| La passerelle d'en face répond-elle ? | `ping 203.0.113.2` | `!!!!!` | 22 |
| Tous mes tunnels, d'un coup d'œil ? | `show crypto session` | `UP-ACTIVE` | 22 |
| La même chose, en une ligne par tunnel ? | `show crypto session brief` | `UA` | 25 |
| La phase 1, en IKEv1 ? | `show crypto isakmp sa` | `QM_IDLE` | 6 |
| La phase 1, en IKEv2 ? | `show crypto ikev2 sa` | `READY` | 8 |
| La phase 2 et ses compteurs ? | `show crypto ipsec sa peer 203.0.113.2` | `#pkts encaps`, `#pkts decaps` | 6 |
| Qu'ai-je configuré, et sur quelle interface ? | `show crypto map` | `Peer`, `Interfaces using` | 6 |
| Quelles recettes suis-je prêt à accepter ? | `show crypto isakmp policy`, `show crypto ikev2 proposal` | les intruses | 25 |
| Mon trafic est-il pris par la liste ? | `show ip access-lists NOM` | `matches` | 24 |
| Le NAT l'a-t-il traduit avant ? | `show ip nat translations` | votre réseau privé | 24 |
| Que s'est-il passé ? | `crypto logging session`, puis `show logging` | `%CRYPTO` | 22 |
| Recommencer à zéro ? | `clear crypto session` | | 22 |

### Huawei VRP

| La question | La commande | Le mot à chercher | Chap. |
|---|---|---|---|
| La passerelle d'en face répond-elle ? | `ping 203.0.113.2` | `0% packet loss` | 22 |
| Les phases 1 et 2 ? | `display ike sa` | `RD`, `v2:1`, `v2:2` | 12 |
| Le détail d'un voisin ? | `display ike sa verbose remote 203.0.113.2` | l'algorithme | 25 |
| **Pourquoi** cela a-t-il échoué ? | `display ike error-info` | la raison, et son **heure** | 23 |
| Quelles recettes ? | `display ike proposal` | une seule, si possible | 25 |
| Quels voisins, en quelle version ? | `display ike peer brief` | `v2` | 25 |
| Les compteurs d'un tunnel ? | `display ipsec sa remote 203.0.113.2` | `Outpacket`, `Inpacket` | 24 |
| Des paquets jetés ? | `display ipsec statistics` | `dropped`, `replay` | 24 |
| Les politiques et leurs interfaces ? | `display ipsec policy` | `Using interface` | 12 |
| Les listes ? | `display acl 3001` | l'ordre, les masques | 24 |
| Recommencer à zéro ? | `reset ike sa`, `reset ipsec sa` | | 22 |

### FortiGate

| La question | La commande | Le mot à chercher | Chap. |
|---|---|---|---|
| La passerelle d'en face répond-elle ? | `execute ping 203.0.113.10` | `0% packet loss` | 22 |
| Tous mes tunnels ? | `get vpn ipsec tunnel summary` | `selectors(total,up): 1/1` | 12 |
| La phase 1 ? | `diagnose vpn ike gateway list name VPN-ANCELIN` | `IKE SA: created 1/1` | 22 |
| La phase 2, ses durées, son DPD ? | `diagnose vpn tunnel list name VPN-ANCELIN` | `life`, `dpd`, `rxp`, `txp` | 25 |
| Quelle route prendra ce paquet ? | `get router info routing-table details 10.30.0.10` | le nom du tunnel | 24 |
| Quelle politique l'accepte, ou le jette ? | `diagnose debug flow …` | `Denied by forward policy check` | 24 |
| Passe-t-il vraiment ? | `diagnose sniffer packet port1 "host 10.30.0.10" 4` | `echo request`, `echo reply` | 24 |
| Que s'est-il passé ? | `execute log filter …`, puis `execute log display` | `reason=` | 22 |
| Recommencer à zéro ? | `diagnose vpn ike gateway clear name VPN-ANCELIN` | | 23 |

### Linux, avec strongSwan

| La question | La commande | Le mot à chercher | Chap. |
|---|---|---|---|
| Tous mes tunnels ? | `ipsec status` | `ESTABLISHED`, puis `INSTALLED` | 11 |
| Avec les algorithmes et les compteurs ? | `ipsec statusall` | `bytes_i`, `bytes_o` | 11 |
| Que sait vraiment le noyau ? | `ip -s xfrm state` | `replay`, `failed` | 24 |
| Quel trafic doit être chiffré ? | `ip xfrm policy` | les deux réseaux | 11 |
| Quelle route prendra ce paquet ? | `ip route get 10.10.0.20` | `table 220` | 11 |
| Que s'est-il passé ? | `grep charon /var/log/syslog` | `received … notify` | 22 |
| Mon pare-feu jette-t-il ? | `iptables -L -v -n` | le compteur du `DROP` | 27 |
| Monter, démonter ? | `ipsec up treval`, `ipsec down treval` | `established successfully` | 11 |
| Relire une clé, une configuration ? | `ipsec rereadsecrets`, `ipsec reload` | | 23 |

### Windows

Les commandes se tapent dans PowerShell. La colonne du chapitre renvoie à la partie 3, où Solène s'en est servie.

| La question | La commande | Le mot à chercher | Chap. |
|---|---|---|---|
| Quelles connexions VPN ? | `Get-VpnConnection -AllUserConnection` | `ConnectionStatus`, `TunnelType` | 19 |
| Appeler ? | `rasdial "Nom" utilisateur motdepasse` | le numéro d'erreur | 19 |
| Quels algorithmes proposera-t-elle ? | `(Get-VpnConnection -Name "Nom" -AllUserConnection).IPsecCustomPolicy` | vide : ceux d'usine | 19 |
| Quel trafic part dans le tunnel ? | `Get-NetRoute -AddressFamily IPv4` | la route du réseau distant | 19 |

### Écouter, partout

| Ce que l'on veut voir | Le filtre de `tcpdump` | Chap. |
|---|---|---|
| Toute la négociation | `udp port 500 or udp port 4500` | 7 |
| Les données chiffrées | `esp` | 5 |
| Les données chiffrées, derrière un NAT | `udp port 4500` | 16 |
| Les paquets trop gros | `icmp` | 14 |

::: remember
Une seule règle pour choisir : la commande qui montre l'**état** d'abord (`session`, `summary`, `status`), celle qui montre les **compteurs** ensuite, le **journal** après, et la **configuration** en dernier.
:::
