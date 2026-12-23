## La grille d'audit d'un FortiGate

Jusqu'ici, nous avons construit. Changeons de casquette : vous êtes maintenant **auditeur**. On vous remet les accès en lecture seule d'un pare-feu, et on vous demande : « Est-il correctement configuré ? Peut-on s'y fier ? »

La réponse ne vient pas d'une impression, mais d'une **grille** : une liste de contrôles, chacun associé à une **preuve** que l'on peut obtenir par une commande. C'est ce qui distingue un audit d'un avis.

### La grille

| N° | Contrôle | Pourquoi | Preuve (commande) |
|----|----------|----------|-------------------|
| 1 | Version du système et des bases de signatures | un système ancien a des failles connues ; des signatures périmées ne protègent plus | `get system status` |
| 2 | Comptes d'administration, profils, hôtes de confiance | moindre privilège, pas de compte partagé | `show system admin` |
| 3 | Accès d'administration par interface | pas d'administration depuis l'extérieur | `show system interface` |
| 4 | Politique de mots de passe et verrouillage | résistance à la force brute | `show system password-policy`, `show full-configuration system global` |
| 5 | Politiques trop larges (`ALL`, `all`) | un `ALL` appelle toujours une justification | `show firewall policy` |
| 6 | Protection de contenu attachée aux politiques | un profil non attaché ne protège rien | `show firewall policy` (`utm-status`) |
| 7 | Synchronisation horaire | des journaux sans heure fiable sont inexploitables | `diagnose sys ntp status` |
| 8 | Journalisation, rétention, envoi à un serveur distinct | piste d'audit non effaçable par l'attaquant | `show log disk setting`, `show log syslogd setting` |
| 9 | VPN : algorithmes et secrets | un chiffrement faible ou un secret trivial ruine le tunnel | `show vpn ipsec phase1-interface`, `get vpn ipsec tunnel summary` |
| 10 | Haute disponibilité et sauvegarde | continuité et capacité de restaurer | `get system ha status`, sauvegardes |

Chaque ligne demande une réponse **factuelle** (« conforme », « non conforme », « non vérifiable ») appuyée par une preuve. Passons les principales en revue sur notre pare-feu de Brumevent. Les contrôles 3, 4, 8 et 10 reposent sur des commandes que vous avez déjà tapées aux chapitres 19, 32 et 34 : à vous de les rejouer.

### 1. Version et signatures

```fortios
FGT-01 # get system status
Version: FortiGate-VM64-KVM v7.6.2,build3462,250127 (GA.F)
Virus-DB: 1.00000(2020-01-01 01:00)
IPS-DB: 1.00000(2020-01-01 01:00)
APP-DB: 1.00000(2020-01-01 01:00)
IPS-Engine: 0.00000(2020-01-01 01:00)
[... 17 lignes omises ...]
```

La version de FortiOS est la 7.6, une branche supportée. Mais regardez `Virus-DB: 1.00000` : la base antivirus n'a **jamais été mise à jour** (version d'origine). Sur un vrai boîtier, c'est une **non-conformité majeure** : aucune détection de virus récent. (Dans le laboratoire, aucun service Fortinet n'est joignable : nous le savons depuis le chapitre 12.)

### 2. Les comptes

```fortios
FGT-01 # show system admin
config system admin
    edit "admin"
        set accprofile "super_admin"
    next
    edit "auditeur"
        set trusthost1 192.168.10.10 255.255.255.255
        set accprofile "lecture-seule"
        set password ENC BxoWHR0qJl8xGxgYCRcRCxAOQVVRRGV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11
    next
end
```

Deux comptes : `admin` (le compte d'usine, profil `super_admin`, c'est-à-dire tous les droits) et `auditeur` (en lecture seule, restreint à un poste). Remarquez que, pour `admin`, **aucun mot de passe n'apparaît** et qu'aucun `trusthost` n'est défini : sur un boîtier d'usine, ce compte n'a pas de mot de passe. C'est un constat grave si le boîtier est en production. Idéalement, le compte d'usine est renommé ou verrouillé, et chaque administrateur a un compte nominatif.

### 5. Les politiques trop larges

```fortios
FGT-01 # show firewall policy | grep service
        set service "ALL"
        set service "ALL"
        set service "HTTP"
        set service "HTTP" "HTTPS" "PING" "SSH"
        set service "HTTP" "HTTPS" "DNS"
        set service "ALL"
        set service "ALL"
        set service "ALL"
        set service "ALL"
```

Le filtre `| grep` ne montre que les lignes qui contiennent le mot cherché : ici, tous les services utilisés par les politiques. Un `service "ALL"` ressort immédiatement. Chacune de ces occurrences est une **question à poser** au responsable : « pourquoi tous les services ? ».

### 6. Les profils de sécurité attachés

```fortios
FGT-01 # show firewall policy | grep -f utm-status
config firewall policy
    edit 1
        set name "LAN-vers-Internet"
        set uuid 425951d8-8f9d-7513-924b-f97c3c22a186
        set srcintf "port1"
        set dstintf "wan1"
        set action accept
        set srcaddr "LAN-Postes"
        set dstaddr "all"
        set schedule "always"
        set service "ALL"
        set utm-status enable <---
        set ssl-ssh-profile "certificate-inspection"
        set webfilter-profile "WEB-Agence"
        set file-filter-profile "FICHIERS-Agence"
        set logtraffic all
        set nat enable
    next
end
```

On cherche ici les politiques qui activent l'inspection (`utm-status enable`). L'option `-f` rend le bloc entier de chaque ligne trouvée et la signale par `<---`. Une politique qui **n'apparaît pas** dans cette liste n'inspecte pas son contenu. À rapprocher du chapitre 13 : l'inspection est une propriété de **chaque** politique.

### 7. L'heure

```fortios
FGT-01 # diagnose sys ntp status
synchronized: no, ntpsync: enabled, server-mode: enabled

ipv4 server(198.51.100.10) 198.51.100.10 -- unreachable(0x0)
	 no data
```

`synchronized: no` : l'horloge du pare-feu n'est synchronisée avec aucun serveur. Dans notre laboratoire, c'est attendu (aucun serveur de temps joignable). Sur un vrai pare-feu, c'est un constat, parce que toute corrélation de journaux repose sur l'heure.

### 9. Les VPN

Si vous venez d'importer un laboratoire, ses tunnels ne sont pas encore montés : un ping vers l'agence de Valmont réveille le premier. (Un vrai boîtier, avec `auto-negotiate`, l'aurait déjà renégocié.)

```console
root@pc-admin:~# ping -c 2 -W 1 10.50.0.10
PING 10.50.0.10 (10.50.0.10) 56(84) bytes of data.
64 bytes from 10.50.0.10: icmp_seq=1 ttl=62 time=0.013 ms
64 bytes from 10.50.0.10: icmp_seq=2 ttl=62 time=0.013 ms

--- 10.50.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.013/0.013/0.013/0.000 ms
```

```fortios
FGT-01 # get vpn ipsec tunnel summary
'VPN-Valmont' 203.0.113.6:0  selectors(total,up): 1/1  rx(pkt,err): 2/0  tx(pkt,err): 2/0
'VPN-Teletravail' 0.0.0.0:0  selectors(total,up): 1/0  rx(pkt,err): 0/0  tx(pkt,err): 0/0
'VPN-Nomades' 0.0.0.0:0  selectors(total,up): 1/0  rx(pkt,err): 0/0  tx(pkt,err): 0/0
```

Le tunnel de Valmont est monté (`selectors(total,up): 1/1`) ; ceux de Marie (`VPN-Teletravail`) et de Paul (`VPN-Nomades`) sont en attente (`1/0`) : aucun client n'est connecté pour l'instant. On y adjoindrait la relecture des algorithmes (`aes256-sha256`, `dhgrp 14` : acceptables) et la façon dont le secret est géré (clé pré-partagée forte et renouvelée, ou certificats).

### Rendre un constat utile

Un bon constat d'audit comporte quatre éléments (le TP final y ajoutera une **cotation**, pour classer les constats entre eux) :

1. **ce qu'on a observé**, avec la **preuve** (la commande, la date, le résultat) ;
2. **le critère** auquel on le compare (la politique de sécurité de l'entreprise, une norme, une bonne pratique) ;
3. **le risque** concret si rien n'est fait ;
4. **la recommandation**, réaliste et priorisée.

::: remember
Un auditeur ne « croit » rien. Il **demande les preuves**, les obtient lui-même par une commande en lecture seule, les horodate, et sépare ce qu'il a **vu** de ce qu'on lui a **dit**.
:::

::: summary
- Un audit de pare-feu repose sur une **grille de contrôles**, chacun lié à une **preuve** obtenue par commande.
- Les points qui reviennent toujours : version et signatures, comptes et droits, accès d'administration, politiques trop larges, protections attachées, heure, journalisation, VPN, haute disponibilité et sauvegardes.
- Une réponse factuelle (conforme / non conforme / non vérifiable) est toujours accompagnée de sa preuve.
- Un constat utile contient : observation, critère, risque, recommandation.
:::
