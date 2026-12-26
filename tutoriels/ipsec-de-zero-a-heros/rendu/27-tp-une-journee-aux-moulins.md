## TP : une journée aux Moulins

Voici le dernier TP du cours. Il ne ressemble pas aux autres. Il n'annonce pas ce qu'il contient, il mélange les moulins et les marques, et il se permet d'arriver dans le désordre, comme une vraie journée.

Trois pannes, une demande nouvelle, un rapport à rendre avant 18 heures. Et une seule règle, celle du chapitre 22 : on lit, on pose le livre, on cherche, et l'on ne regarde la solution qu'ensuite.

::: info
**Avant de commencer.** Enregistrez votre laboratoire. Ressortez vos cinq questions : *les passerelles se joignent-elles ? quelqu'un demande-t-il ? la phase 1 ? la phase 2, pour le bon réseau ? les compteurs, dans les deux sens ?* Prenez une feuille, tracez quatre colonnes : heure, ce que je vois, ce que j'en conclus, ce que je change. Vous la rendrez ce soir. Et ne cherchez pas à faire coïncider l'horloge du laboratoire avec celle du récit : elle avance à son rythme, au gré de vos commandes.
:::

### 8 h 30 : la ronde

Un bon dépanneur commence sa journée avant le téléphone. Écrivons sur `SRV-ERP` un tout petit script, qui frappe à la porte de chaque moulin :

```console
root@srv-erp:~/audit/2026-12-28# cat > /root/ronde.sh <<'EOF'
#!/bin/bash
# ronde.sh : un ping vers chaque moulin, une ligne par reponse
while read nom ip; do
  if ping -c 3 -q $ip > /dev/null 2>&1; then etat=OK; else etat='EN PANNE'; fi
  echo "$(date +%T) $nom $ip $etat"
done <<FIN
kermaric 10.20.0.10
silo 10.21.0.1
ancelin 10.30.0.10
brezac 10.40.0.10
FIN
EOF
root@srv-erp:~/audit/2026-12-28# chmod 700 /root/ronde.sh
root@srv-erp:~/audit/2026-12-28# /root/ronde.sh
15:42:18 kermaric 10.20.0.10 OK
15:42:20 silo 10.21.0.1 OK
15:42:22 ancelin 10.30.0.10 OK
15:42:24 brezac 10.40.0.10 OK
```

Quatre lignes, quatre `OK`. Gardez cette sortie : dans une heure, elle prouvera que tout allait bien à 8 h 30, et donc que la cause est **postérieure**. Peu de preuves coûtent aussi peu cher.

::: question
Pourquoi trois `ping`, et pas un seul ?
:::

Parce qu'un tunnel endormi peut perdre le premier paquet, le temps de se réveiller. Un test qui crie au loup chaque matin finit débranché. Trois essais, et l'on ne sonne l'alarme que si aucun ne passe.

Vous allez vous servir un café. Grave erreur.

### Les coulisses

Gaspard a lu le chapitre 25. Il a été emballé. Il a décidé de « durcir encore un peu », pendant votre café. Tapez ses commandes, sans chercher à les comprendre, et sans les retenir si vous y arrivez. À Tréval :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-ANCELIN"
FGT-TREVAL (VPN-ANCELIN) # set dhgrp 14
FGT-TREVAL (VPN-ANCELIN) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-ANCELIN-P2"
FGT-TREVAL (VPN-ANCELIN-P2) # set dst-subnet 10.31.0.0 255.255.255.0
FGT-TREVAL (VPN-ANCELIN-P2) # next
FGT-TREVAL (phase2-interface) # end
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 21
FGT-TREVAL (21) # set service "HTTPS"
FGT-TREVAL (21) # next
FGT-TREVAL (policy) # end
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-ANCELIN
```

Au serveur, une histoire de disque à nettoyer :

```console
root@srv-erp:~/audit/2026-12-28# systemctl stop nginx
```

Et à Brézac :

```console
root@gw-brezac:~# iptables -P FORWARD DROP
```

### Les missions

#### Mission 1, 9 h 10 : Ancelin n'a plus rien

*Difficulté : élevée. Temps accordé : 40 minutes.*

Ancelin appelle. Ni commandes, ni serveur, ni rien :

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
root@pc-ancelin:~# curl -s -m 5 http://10.10.0.20/ || echo "pas de reponse"
pas de reponse
```

**Votre mission :** rétablir la liaison entre `PC-ANCELIN` et `SRV-ERP`, sans relâcher la sécurité d'un cran. En particulier, Ancelin ne doit pouvoir ouvrir à Tréval que ce que le chapitre 13 lui avait accordé.

::: warning
Je vous dois un avertissement honnête : après votre première réparation, le `ping` ne marchera **pas**. Ne l'annulez pas pour autant.
:::

#### Mission 2, 10 h 40 : « le VPN est tombé »

*Difficulté : faible. Temps accordé : 10 minutes.*

Kermaric, cette fois. La page des commandes ne s'ouvre plus. « C'est le VPN, comme d'habitude. »

```powershell
PS C:\Users\Administrator> curl.exe -s -m 5 http://10.10.0.20/
PS C:\Users\Administrator> "code de sortie : $LASTEXITCODE"
code de sortie : 7
```

**Votre mission :** dire en moins de cinq minutes si c'est le VPN ou non, preuve en main. Puis rétablir la page.

#### Mission 3, 11 h 30 : le laboratoire est muet

*Difficulté : moyenne. Temps accordé : 20 minutes.*

Brézac ne transmet plus ses analyses :

```console
root@srv-labo:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

**Votre mission :** trouver, réparer, et faire en sorte que la réparation survive à un redémarrage. Attention, la facilité consisterait à défaire ce que Gaspard a voulu faire. Demandez-vous d'abord s'il avait **tort**.

#### Mission 4, 14 h 00 : une demande

*Difficulté : élevée. Temps accordé : 45 minutes.*

Un courriel de la directrice :

> Le laboratoire de Brézac doit récupérer directement les relevés d'Ancelin, et Ancelin consulter les analyses de Brézac. Sans passer par Tréval, s'il vous plaît, je ne veux pas que tout s'arrête quand le siège a un souci. Pour ce soir, c'est possible ?

Aujourd'hui, rien ne passe :

```console
root@pc-ancelin:~# ping -c 2 10.40.0.10
PING 10.40.0.10 (10.40.0.10) 56(84) bytes of data.

--- 10.40.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

**Votre mission :** monter un tunnel direct entre `R-ANCELIN` et `GW-BREZAC`. Un couple que nous n'avons jamais marié : Huawei et strongSwan.

Ce que je vous demande :

- IKEv2 seul, AES-256, SHA-256, groupe 19, PFS ;
- une clé neuve, tirée au sort, qui ne sert qu'à ce tunnel ;
- les tunnels existants ne changent pas ;
- les portes du chapitre 25 restent fermées à tous les autres.

::: info
**Indice.** Faites l'inventaire des pièces avant de taper. Il y en a trois de chaque côté : la négociation, le trafic à protéger, et… relisez la dernière contrainte.
:::

#### Mission 5, 17 h 30 : le rapport

*Temps accordé : 20 minutes.*

Une page, pas plus, pour la directrice. Ce qui s'est passé, ce qui a été fait, ce qui reste. Elle ne sait pas ce qu'est une phase 1, et n'a aucune envie de l'apprendre.

Posez le livre ici. À tout à l'heure.

### Mission 1, une solution

**Question 1 et 3.** Les passerelles se joignent-elles ? Et la phase 1 ? Je pose les deux d'un coup, depuis Ancelin :

```vrp
<R-ANCELIN>ping -c 2 203.0.113.2
PING 203.0.113.2: 56  data bytes, press CTRL_C to break
Reply from 203.0.113.2: bytes=56 Sequence=1 ttl=62 time=0 ms
Reply from 203.0.113.2: bytes=56 Sequence=2 ttl=62 time=0 ms

--- 203.0.113.2 ping statistics ---
2 packet(s) transmitted, 2 packet(s) received, 0% packet loss
<R-ANCELIN>display ike sa
IKE SA information :
    Conn-ID       Peer            VPN   Flag(s)   Phase   RemoteType  RemoteID
  ----------------------------------------------------------------------------------
    1008          203.0.113.2:500                 v2:1

   Number of IKE SA : 1
  ----------------------------------------------------------------------------------

  Flag Description:
  RD--READY   ST--STAYALIVE   RL--REPLACED   FD--FADING   TO--TIMEOUT
  HRT--HEARTBEAT   LKG--LAST KNOWN GOOD SEQ NO.   BCK--BACKED UP
  M--ACTIVE   S--STANDBY   A--ALONE  NEG--NEGOTIATING
<R-ANCELIN>display ike error-info
 current info Num :1
 ike error information:
  current ike Error-info number 1
  -----------------------------------------------------------------------------
  peer      port      error-reason                version     error-time
  -----------------------------------------------------------------------------
  203.0.113.2 500       phase1 proposal mismatch   v2          2026-12-28 15:43:08
```

Le `ping` public passe. La phase 1, non : sa ligne ne porte aucun drapeau `RD`. Et `display ike error-info` dit pourquoi : `phase1 proposal mismatch`. Les deux passerelles ne sont pas d'accord sur la recette. Tréval le confirme de son côté :

```fortios
FGT-TREVAL # execute log filter reset
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter field level error
FGT-TREVAL # execute log filter view-lines 100
FGT-TREVAL # execute log display
[... 47 lignes omises ...]
44: date=2026-12-28 time=16:43:08 eventtime=1798472588695369700 logid="0101037124" type="event" subtype="vpn" level="error" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec phase 1 error" msg="IPsec phase 1 error" action="negotiate" remip=203.0.113.14 locip=203.0.113.2 remport=500 locport=500 outintf="wan1" cookies="485eff78e4306b89/9a3e376ad5cec312" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-ANCELIN" status="negotiate_error" reason="peer SA proposal not match local policy"
```

`peer SA proposal not match local policy` : même histoire, racontée par l'autre témoin. (Et son heure avance de soixante minutes sur celle d'Ancelin, souvenez-vous du chapitre 26.) On compare donc les deux recettes, ligne à ligne :

```fortios
FGT-TREVAL # show vpn ipsec phase1-interface VPN-ANCELIN | grep -e proposal -e dhgrp
        set proposal aes256-sha256
        set dhgrp 14
```

```vrp
<R-ANCELIN>display ike proposal
Number of IKE Proposals: 1

-------------------------------------------
 IKE Proposal: 20
  Authentication method      : pre-shared
  Authentication algorithm   : SHA2-256
  Encryption algorithm       : AES-CBC-256
  DH group                   : ECP-256
  SA duration                : 86400
  PRF                        : PRF-HMAC-SHA2-256
-------------------------------------------
```

`ECP-256`, c'est le nom du groupe 19 quand on le lit chez Huawei. En face, `14`. Coupable trouvé. Qui a raison ? Le chapitre 25 : groupe 19 partout. On répare donc **Tréval**, et surtout pas Ancelin :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-ANCELIN"
FGT-TREVAL (VPN-ANCELIN) # set dhgrp 19
FGT-TREVAL (VPN-ANCELIN) # next
FGT-TREVAL (phase1-interface) # end
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

::: question
Rien n'a changé. J'ai dû me tromper ?
:::

C'est exactement ce que l'on se dit, et c'est là que les mauvaises soirées commencent. On annule, on essaie autre chose, on tourne en rond. Non : on **repose les questions**, depuis le début.

```vrp
<R-ANCELIN>display ike sa remote 203.0.113.2
IKE SA information :
    Conn-ID       Peer            VPN   Flag(s)   Phase   RemoteType  RemoteID
  ----------------------------------------------------------------------------------
    1008          203.0.113.2:500                 v2:1
    1009          203.0.113.2:500       RD|ST|A   v2:1    IP          203.0.113.2

   Number of IKE SA : 2
  ----------------------------------------------------------------------------------

  Flag Description:
  RD--READY   ST--STAYALIVE   RL--REPLACED   FD--FADING   TO--TIMEOUT
  HRT--HEARTBEAT   LKG--LAST KNOWN GOOD SEQ NO.   BCK--BACKED UP
  M--ACTIVE   S--STANDBY   A--ALONE  NEG--NEGOTIATING
<R-ANCELIN>display ike error-info
 current info Num :2
 ike error information:
  current ike Error-info number 2
  -----------------------------------------------------------------------------
  peer      port      error-reason                version     error-time
  -----------------------------------------------------------------------------
  203.0.113.2 500       phase1 proposal mismatch   v2          2026-12-28 15:43:08
  203.0.113.2 500       flow or peer mismatch      v2          2026-12-28 15:46:54
```

Tout a changé, au contraire ! Une ligne `v2:1` porte maintenant `RD`, *ready* : la phase 1 est **debout**. (La ligne sans drapeau est le souvenir de l'essai raté.) Quant à la dernière commande, elle a deux lignes, et il faut lire leur **heure**. `phase1 proposal mismatch`, c'est l'erreur de tout à l'heure : elle est réparée, mais le routeur n'oublie rien. Une vieille erreur ressemble beaucoup à une nouvelle, sauf sur sa montre. La nouvelle, c'est `flow or peer mismatch` : les deux voisins ne parlent pas des mêmes réseaux.

Ce qui manque, c'est une ligne `v2:2`. Nous sommes montés d'un étage : question 4, la phase 2, pour le bon réseau.

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary | grep ANCELIN
'VPN-ANCELIN' 203.0.113.14:0  selectors(total,up): 1/0  rx(pkt,err): 390/0  tx(pkt,err): 380/0
FGT-TREVAL # show vpn ipsec phase2-interface VPN-ANCELIN-P2 | grep subnet
        set src-subnet 10.10.0.0 255.255.255.0
        set dst-subnet 10.31.0.0 255.255.255.0
```

`1/0` : un sélecteur configuré, aucun debout. Et le réseau d'en face est `10.31.0.0`. Ancelin habite en `10.30.0.0`. Un chiffre.

```fortios
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-ANCELIN-P2"
FGT-TREVAL (VPN-ANCELIN-P2) # set dst-subnet 10.30.0.0 255.255.255.0
FGT-TREVAL (VPN-ANCELIN-P2) # next
FGT-TREVAL (phase2-interface) # end
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-ANCELIN
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Toujours rien. Vous savez maintenant ce qu'il faut faire : on remonte l'escalier.

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary | grep ANCELIN
'VPN-ANCELIN' 203.0.113.14:0  selectors(total,up): 1/1  rx(pkt,err): 392/0  tx(pkt,err): 380/0
FGT-TREVAL # show firewall policy 21 | grep -e service -e name
        set name "Ancelin-vers-Treval"
        set service "HTTPS"
```

`1/1`. La phase 2 est debout. `rx` a augmenté, `tx` n'a pas bougé : Tréval **reçoit**, déchiffre, et ne renvoie rien. Question 5. Nous sommes sortis d'IPsec, c'est le pare-feu qui jette. La politique 21, celle d'Ancelin, n'accepte plus que `HTTPS`. Or les commandes sont en `HTTP`, et votre test est un `PING`.

```fortios
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 21
FGT-TREVAL (21) # set service "HTTP" "PING"
FGT-TREVAL (21) # next
FGT-TREVAL (policy) # end
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.017 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

Trois pannes, empilées comme des poupées russes. Chacune cachait la suivante, et aucune n'était visible tant que la précédente tenait.

| L'étage | Le symptôme | La preuve | La cause |
|---|---|---|---|
| Phase 1 | rien | `phase1 proposal mismatch` | groupe 14 contre 19 |
| Phase 2 | rien | `selectors 1/0` | `10.31` au lieu de `10.30` |
| Politique | rien | `rx` monte, `tx` non | `HTTPS` au lieu de `HTTP`, `PING` |

Regardez la deuxième colonne. Pour l'utilisateur, **rien n'a changé** pendant quarante minutes. Pour vous, le problème a changé trois fois de nom. C'est toute la différence entre tâtonner et avancer.

::: remember
Une réparation juste peut ne produire **aucun effet visible**. On ne la juge pas au `ping` final, on la juge à l'étage qu'elle devait remettre debout. Si l'étage est debout, la réparation est bonne : on la garde, et l'on monte.
:::

Une remarque pour les politiques : `set service "ALL"` aurait marché, en deux secondes. Et personne, jamais, ne serait revenu le resserrer.

### Mission 2, une solution

Une question, une seule, avant d'ouvrir la moindre configuration :

```powershell
PS C:\Users\Administrator> ping -n 2 10.10.0.20
Pinging 10.10.0.20 with 32 bytes of data:
Reply from 10.10.0.20: bytes=32 time<1ms TTL=62
Reply from 10.10.0.20: bytes=32 time<1ms TTL=62

Ping statistics for 10.10.0.20:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Le poste de Kermaric atteint le serveur, à travers le tunnel, dans les deux sens. Les cinq réponses sont « oui » d'un coup. **Ce n'est pas le VPN.** Et le code de sortie de `curl` le disait déjà : `7`, « impossible de se connecter ». Pas 28, le délai dépassé. Quelqu'un, là-bas, a répondu « non ».

```console
root@srv-erp:~/audit/2026-12-28# ss -lnt | grep ":80 " || echo "personne sur le port 80"
personne sur le port 80
root@srv-erp:~/audit/2026-12-28# systemctl is-active nginx
inactive
```

Le serveur web est arrêté.

```console
root@srv-erp:~/audit/2026-12-28# systemctl start nginx
root@srv-erp:~/audit/2026-12-28# systemctl is-active nginx
active
```

```powershell
PS C:\Users\Administrator> curl.exe -s -m 5 http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

Trois minutes. Ne vous moquez pas trop de Kermaric : vu de leur chaise, un serveur éteint et un tunnel coupé sont la même chose, une page blanche. C'est à vous de savoir les distinguer, et de le dire avec tact.

::: info
Rappelez-vous cette petite clé de lecture : une réponse **négative et immédiate** vient d'une machine vivante. Un **silence** vient d'un filtre, d'une route ou d'un tunnel.
:::

### Mission 3, une solution

Rien ne passe, et c'est un silence. Au travail, sur la passerelle :

```console
root@gw-brezac:~# ipsec statusall | grep -E 'ESTABLISHED|bytes_i'
   treval[1]: ESTABLISHED 23 minutes ago, 203.0.113.18[C=FR, O=Les Moulins de Treval, CN=203.0.113.18]...203.0.113.2[C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2]
   treval{2}:  AES_CBC_256/HMAC_SHA2_256_128, 50134 bytes_i (440 pkts, 513s ago), 54846 bytes_o (442 pkts, 513s ago), rekeying in 24 minutes
root@gw-brezac:~# ping -c 2 -I 10.40.0.1 10.10.0.20
PING 10.10.0.20 (10.10.0.20) from 10.40.0.1 : 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=63 time=0.015 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=63 time=0.015 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.015/0.015/0.015/0.000 ms
```

La phase 1 est établie. Et la **passerelle** elle-même joint le serveur de Tréval, par le tunnel, en partant de `10.40.0.1`. IPsec va bien. Pourtant, le poste qui est derrière elle n'y arrive pas.

Quelle différence y a-t-il entre un paquet de la passerelle et un paquet du laboratoire ? Le second **traverse** la machine. Chez Linux, ce qui traverse passe par la chaîne `FORWARD` :

```console
root@gw-brezac:~# iptables -L FORWARD -v -n
Chain FORWARD (policy DROP 105 packets, 31250 bytes)
 pkts bytes target     prot opt in     out     source               destination
```

`policy DROP`, et des paquets au compteur. Gaspard avait fermé la porte `INPUT` avec vous au chapitre 25, il a voulu fermer l'autre.

Avait-il tort ? Sur l'**idée**, non. Une passerelle qui ne transmet que ce qu'on lui a permis, c'est même mieux qu'avant. Il lui a seulement manqué les permissions. Au lieu d'annuler son geste, terminons-le :

```console
root@gw-brezac:~# iptables -A FORWARD -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
root@gw-brezac:~# iptables -A FORWARD -s 10.40.0.0/24 -j ACCEPT
root@gw-brezac:~# iptables -A FORWARD -d 10.40.0.0/24 -m policy --dir in --pol ipsec -j ACCEPT
root@gw-brezac:~# netfilter-persistent save
run-parts: executing /usr/share/netfilter-persistent/plugins.d/15-ip4tables save
run-parts: executing /usr/share/netfilter-persistent/plugins.d/25-ip6tables save
```

Les réponses, ce qui part du laboratoire, et ce qui arrive **par le tunnel** (`--pol ipsec`). Le tout sur le disque. Les deux sens :

```console
root@srv-labo:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.017 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

```console
root@srv-erp:~/audit/2026-12-28# ping -c 2 10.40.0.10
PING 10.40.0.10 (10.40.0.10) 56(84) bytes of data.
64 bytes from 10.40.0.10: icmp_seq=1 ttl=62 time=0.017 ms
64 bytes from 10.40.0.10: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.40.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

Les tunnels à venir sont déjà prévus : la troisième règle ne nomme aucun moulin, elle exige seulement que le paquet sorte d'un tunnel. Cela tombe bien, il est presque 14 heures.

### Mission 4, une solution

L'inventaire, d'abord. Des deux côtés :

1. **la négociation** : le correspondant, la recette, la clé ;
2. **le trafic** : `10.30.0.0/24` d'un côté, `10.40.0.0/24` de l'autre ;
3. **la porte** : les deux filtres du chapitre 25, qui n'ont jamais entendu parler de ce correspondant.

Et une question à se poser à voix haute : *et le NAT ?* À Ancelin, la liste 3999 commence par refuser tout ce qui va vers `10.0.0.0/8`. Brézac est dedans. Vous aviez vu grand au chapitre 24, vous êtes tranquille aujourd'hui.

La clé :

```console
root@gw-brezac:~# openssl rand -base64 24
oiHeqSn9lOnMz2NmgBQxZNyrdUOSD2l5
```

Brézac, les trois pièces en une fois :

```console
root@gw-brezac:~# cat >> /etc/ipsec.conf <<'EOF'

conn ancelin
    keyexchange=ikev2
    authby=secret
    left=203.0.113.18
    leftsubnet=10.40.0.0/24
    right=203.0.113.14
    rightsubnet=10.30.0.0/24
    ike=aes256-sha256-ecp256!
    esp=aes256-sha256-ecp256!
    auto=route
    dpdaction=restart
    dpddelay=10s
EOF
root@gw-brezac:~# echo '203.0.113.18 203.0.113.14 : PSK "oiHeqSn9lOnMz2NmgBQxZNyrdUOSD2l5"' >> /etc/ipsec.secrets
root@gw-brezac:~# iptables -I INPUT 3 -s 203.0.113.14 -p udp -m multiport --dports 500,4500 -j ACCEPT
root@gw-brezac:~# iptables -I INPUT 4 -s 203.0.113.14 -p esp -j ACCEPT
root@gw-brezac:~# netfilter-persistent save
run-parts: executing /usr/share/netfilter-persistent/plugins.d/15-ip4tables save
run-parts: executing /usr/share/netfilter-persistent/plugins.d/25-ip6tables save
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
```

`ecp256` est encore un autre nom du groupe 19. Décidément. Remarquez les règles **insérées** (`-I`) aux places 3 et 4, à côté de leurs sœurs de Tréval. Et les deux adresses devant la clé, dans `ipsec.secrets` : c'est ce qui permet à deux tunnels de cohabiter sans se tromper de clé.

Ancelin :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]acl number 3002
[R-ANCELIN-acl-adv-3002]rule 5 permit ip source 10.30.0.0 0.0.0.255 destination 10.40.0.0 0.0.0.255
[R-ANCELIN-acl-adv-3002]quit
[R-ANCELIN]ike peer BREZAC
[R-ANCELIN-ike-peer-BREZAC]undo version 1
[R-ANCELIN-ike-peer-BREZAC]ike-proposal 20
[R-ANCELIN-ike-peer-BREZAC]pre-shared-key cipher oiHeqSn9lOnMz2NmgBQxZNyrdUOSD2l5
[R-ANCELIN-ike-peer-BREZAC]remote-address 203.0.113.18
[R-ANCELIN-ike-peer-BREZAC]dpd type periodic
[R-ANCELIN-ike-peer-BREZAC]dpd idle-time 10
[R-ANCELIN-ike-peer-BREZAC]dpd retry-limit 3
[R-ANCELIN-ike-peer-BREZAC]quit
[R-ANCELIN]ipsec policy MOULINS 30 isakmp
[R-ANCELIN-ipsec-policy-MOULINS-30]security acl 3002
[R-ANCELIN-ipsec-policy-MOULINS-30]ike-peer BREZAC
[R-ANCELIN-ipsec-policy-MOULINS-30]proposal AES256-SHA256
[R-ANCELIN-ipsec-policy-MOULINS-30]pfs dh-group19
[R-ANCELIN-ipsec-policy-MOULINS-30]quit
[R-ANCELIN]quit
```

Une troisième ligne, numéro 30, dans la même politique `MOULINS`. Une interface ne porte qu'une politique, mais une politique porte autant de lignes que de correspondants.

```console
root@pc-ancelin:~# ping -c 2 10.40.0.10
PING 10.40.0.10 (10.40.0.10) 56(84) bytes of data.

--- 10.40.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Si vous en êtes là en vous grattant la tête, bravo, vous avez bien travaillé : c'est que votre porte est **bien fermée**. Ancelin a envoyé sa demande, Brézac a répondu, et la liste 3100 a jeté la réponse. Trois lignes à glisser entre les anciennes :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]acl number 3100
[R-ANCELIN-acl-adv-3100]rule 21 permit udp source 203.0.113.18 0 destination 203.0.113.14 0 destination-port eq 500
[R-ANCELIN-acl-adv-3100]rule 22 permit udp source 203.0.113.18 0 destination 203.0.113.14 0 destination-port eq 4500
[R-ANCELIN-acl-adv-3100]rule 31 permit 50 source 203.0.113.18 0 destination 203.0.113.14 0
[R-ANCELIN-acl-adv-3100]quit
[R-ANCELIN]quit
<R-ANCELIN>reset ike sa
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

Le protocole 50 compris, celui que l'on oublie. Et maintenant :

```console
root@pc-ancelin:~# ping -c 3 10.40.0.10
PING 10.40.0.10 (10.40.0.10) 56(84) bytes of data.
64 bytes from 10.40.0.10: icmp_seq=1 ttl=62 time=0.028 ms
64 bytes from 10.40.0.10: icmp_seq=2 ttl=62 time=0.009 ms
64 bytes from 10.40.0.10: icmp_seq=3 ttl=62 time=0.009 ms

--- 10.40.0.10 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.009/0.015/0.028/0.008 ms
root@pc-ancelin:~# curl -s http://10.40.0.10/
<html><body><h1>Laboratoire de Brezac - analyses des bles</h1></body></html>
```

```console
root@gw-brezac:~# ipsec status
Routed Connections:
   treval{1}:  ROUTED, TUNNEL, reqid 1
   treval{1}:   10.40.0.0/24 === 10.10.0.0/24
  ancelin{2}:  ROUTED, TUNNEL, reqid 2
  ancelin{2}:   10.40.0.0/24 === 10.30.0.0/24
Security Associations (1 up, 0 connecting):
  ancelin[3]: ESTABLISHED 22 seconds ago, 203.0.113.18[203.0.113.18]...203.0.113.14[203.0.113.14]
  ancelin{3}:  INSTALLED, TUNNEL, reqid 2, ESP SPIs: 372f0ec2_i 921a88b1_o
  ancelin{3}:   10.40.0.0/24 === 10.30.0.0/24
```

```console
root@srv-labo:~# ping -c 2 10.30.0.10
PING 10.30.0.10 (10.30.0.10) 56(84) bytes of data.
64 bytes from 10.30.0.10: icmp_seq=1 ttl=62 time=0.009 ms
64 bytes from 10.30.0.10: icmp_seq=2 ttl=62 time=0.009 ms

--- 10.30.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.009/0.009/0.009/0.000 ms
```

Huawei et strongSwan ne s'étaient jamais parlé. Il leur a fallu les mêmes mots, dans le même ordre, et deux portes ouvertes. Reste à montrer que l'on n'a pas ouvert **trop** :

```console
root@ecoute:~# nmap -Pn -p 22,80 203.0.113.14
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-28 15:55 UTC
Nmap scan report for 203.0.113.14
Host is up (0.0000040s latency).
PORT   STATE    SERVICE
22/tcp filtered ssh
80/tcp filtered http

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
root@ecoute:~# nmap -Pn -p 22,80 203.0.113.18
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-28 15:55 UTC
Nmap scan report for 203.0.113.18
Host is up.
PORT   STATE    SERVICE
22/tcp filtered ssh
80/tcp filtered http

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
```

`filtered` partout pour un inconnu. Mission accomplie.

::: question
Quatre sites, cinq tunnels. Et si demain il y a dix moulins ?
:::

Pour relier dix sites deux à deux, il faudrait quarante-cinq tunnels. Personne ne tient cela à la main. On choisit alors un site central par lequel tout passe, ce que la directrice ne veut pas, ou des techniques qui montent les tunnels à la demande. Le prochain chapitre vous dira leurs noms.

### Mission 5, une solution

On ne rédige pas avant d'avoir fait la ronde du soir. La même que ce matin :

```console
root@srv-erp:~/audit/2026-12-28# /root/ronde.sh
15:55:48 kermaric 10.20.0.10 OK
15:55:50 silo 10.21.0.1 OK
15:55:52 ancelin 10.30.0.10 OK
15:55:54 brezac 10.40.0.10 OK
```

Et depuis Ancelin, qui a eu une rude journée :

```console
root@pc-ancelin:~# for ip in 10.10.0.20 10.20.0.10 10.40.0.10; do echo "$ip : $(ping -c 2 -q $ip | grep packets)"; done
10.10.0.20 : 2 packets transmitted, 2 received, 0% packet loss, time 1000ms
10.20.0.10 : 2 packets transmitted, 2 received, 0% packet loss, time 1000ms
10.40.0.10 : 2 packets transmitted, 2 received, 0% packet loss, time 1000ms
```

Voici mon rapport. Le vôtre est peut-être meilleur.

> **Compte rendu du 28 décembre 2026**
>
> **En bref.** Trois incidents, tous résolus. La liaison directe Ancelin – Brézac demandée ce jour est en service. Aucune donnée perdue, aucune baisse du niveau de protection.
>
> | | Qui | Ce qui ne marchait plus | La cause | Ce qui a été fait |
> |---|---|---|---|---|
> | **1** | Ancelin | tout accès au siège | trois réglages modifiés le matin même à Tréval, sans vérification | réglages rétablis |
> | **2** | Kermaric | la page des commandes | le serveur web était arrêté ; la liaison n'était pas en cause | service relancé |
> | **3** | Brézac | l'envoi des analyses | un filtrage neuf, bonne idée, mais incomplet | filtrage complété et **conservé** |
>
> **Fait en plus.** Liaison directe entre Ancelin et Brézac, vérifiée dans les deux sens. Elle ne dépend pas du siège. Vérifié aussi : elle ne s'ouvre à personne d'autre.
>
> **Ce qui reste.** *Les trois incidents ont la même origine : des changements faits seul, sans annonce et sans contrôle.* Je propose que tout changement sur une passerelle soit annoncé la veille, sauvegardé avant, et vérifié par la ronde après. La ronde prend dix secondes.
>
> **À décider.** Inscrire la nouvelle liaison à l'inventaire, avec un responsable. Je propose de la revoir dans un an.

Comptez les mots interdits : ni « phase », ni « sélecteur », ni « groupe 14 ». Tout cela est dans votre feuille à quatre colonnes, que vous joignez en annexe pour le prochain dépanneur.

Et voyez la partie « Ce qui reste ». Les pannes sont réparées, mais la **cause des pannes** est une habitude. On ne la corrige pas avec `set dhgrp 19`. On ne cite pas non plus Gaspard : un rapport qui désigne un coupable garantit que la prochaine erreur sera cachée. Offrez-lui plutôt un café, et le script `ronde.sh`.

### Combien vous donnez-vous ?

| | Points |
|---|---|
| Avoir gardé la sortie de la ronde du matin | 2 |
| Mission 1 : ne **pas** avoir annulé une réparation juste | 4 |
| Mission 1 : avoir restauré `HTTP` et `PING`, et pas `ALL` | 2 |
| Mission 2 : moins de cinq minutes, sans ouvrir une configuration IPsec | 2 |
| Mission 3 : avoir complété le filtre au lieu de le retirer | 3 |
| Mission 4 : avoir pensé aux **deux** portes | 3 |
| Mission 4 : avoir testé que l'inconnu ne passe pas | 2 |
| Un rapport que la directrice comprend | 2 |

Seize sur vingt et plus : vous pouvez poser ce livre. Entre dix et quinze : refaites la mission qui vous a résisté, demain, à froid. Moins de dix : rouvrez le chapitre 22, puis recommencez. Personne ne regarde.

Votre laboratoire est maintenant dans l'état du fichier `04-fin-partie-4.json`.

::: summary
- Une **ronde** le matin, la même le soir : elle date les pannes et prouve les réparations.
- Des pannes **empilées** : après chaque réparation, on repose les questions depuis le début.
- Une réparation se juge à l'**étage** qu'elle relève, pas au `ping` final.
- Lisez l'**heure** d'une erreur avant de la croire.
- Un refus immédiat vient d'une machine vivante, un silence vient d'un filtre ou d'une route.
- Un tunnel neuf : négociation, trafic, **porte**, NAT. Des deux côtés. Puis un test à l'envers.
- Le rapport dit ce qui s'est passé, ce qui a été fait, ce qui reste. Il corrige une **habitude**, il ne désigne personne.
:::
