## TP : Gaspard fait le ménage

Quatre moulins, quatre passerelles de quatre familles, quatre tunnels. Vous avez de quoi être fier. Avant d'aller chercher Yannick à l'hôtel, un TP pour vérifier que tout cela tient dans vos mains, et pas seulement dans ce livre.

La règle du jeu est simple. L'énoncé vous donne des **résultats** à obtenir, jamais les commandes. Prenez une feuille, un crayon, et le temps qu'il faut. Les chapitres sont ouverts sur la table : personne, dans ce métier, ne travaille de mémoire. La seule chose interdite est de lire la correction avant d'avoir une hypothèse écrite.

### L'état des lieux

| Tunnel | Passerelles | Recette | Particularité |
|---|---|---|---|
| Kermaric – Ancelin | Cisco et Huawei | IKEv1, AES-CBC, PFS 14 | deux lignes d'ACL : bureaux et silo |
| Tréval – Kermaric | FortiGate et Cisco | IKEv2, AES-GCM, PFS 19 | une seule phase 2 pour l'instant |
| Tréval – Ancelin | FortiGate et Huawei | IKEv2, AES-CBC, PFS 19 | Ancelin n'a droit qu'au Web et au `ping` |
| Tréval – Brezac | FortiGate et strongSwan | IKEv2, AES-CBC, groupe 14 | Brezac monte son tunnel tout seul |

Sous chaque ligne de ce tableau, il y a cinq pièces à garder en tête : la phase 1, la phase 2 et ses sélecteurs, le **chemin** (une route, ou une ACL), l'**autorisation** (une politique, un filtre) et, là où l'on sort aussi sur Internet, l'**exemption de NAT**. Toutes les pannes de ce chapitre sont l'absence d'une de ces cinq pièces. Presque toutes celles de votre carrière aussi.

### Première mission : ouvrir le silo

*Difficulté : moyenne. Temps accordé : 25 minutes.*

La récolte approche, et la directrice veut voir l'automate du silo, `10.21.0.1`, depuis son poste : le niveau de grain, la température, les alarmes. Ancelin y accède déjà. Tréval, non :

```powershell
PS C:\Users\User> ping -n 1 10.21.0.1
Pinging 10.21.0.1 with 32 bytes of data:
Request timed out.

Ping statistics for 10.21.0.1:
    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),
```

**Votre mission :** depuis `PC-DIRECTION`, un `ping` vers `10.21.0.1` doit répondre, sans rien casser de ce qui marche.

**Ce que je vous demande :**

- à Kermaric, étendre ce qui existe, sans créer de nouvelle ligne de crypto map ;
- à Tréval, une seconde phase 2 nommée `VPN-SILO-P2`, attachée à la même phase 1 ;
- reprendre exactement la recette du tunnel existant, PFS compris ;
- ne donner que le sens dont on a besoin : le siège regarde l'automate, l'automate n'a aucune raison d'appeler le siège.

**Vous aurez réussi quand :**

1. le `ping` de la directrice vers le silo répond ;
2. celui vers le bureau de Clotilde, `10.20.0.10`, répond toujours ;
3. le FortiGate affiche `selectors(total,up): 2/2` pour Kermaric.

Un conseil : comptez les pièces **avant** de taper. À Tréval, il y en a quatre. Et souvenez-vous du chapitre 12 : ce que vous n'écrivez pas, l'équipement l'écrira pour vous.

### Avant de continuer : la photo

La seconde mission commence par une panne. Un bon dépanneur a toujours, quelque part, une image du réseau **quand il allait bien**. Prenez la vôtre maintenant, une fois le silo ouvert :

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary
'VPN-KERMARIC' 203.0.113.10:0  selectors(total,up): 2/2  rx(pkt,err): 94/0  tx(pkt,err): 113/0
'VPN-BREZAC' 203.0.113.18:0  selectors(total,up): 1/1  rx(pkt,err): 20/0  tx(pkt,err): 19/0
'VPN-ANCELIN' 203.0.113.14:0  selectors(total,up): 1/1  rx(pkt,err): 48/0  tx(pkt,err): 39/0
```

```ios
R-KERMARIC#show access-lists SORTIE-INTERNET
Extended IP access list SORTIE-INTERNET
    10 deny ip 10.20.0.0 0.0.0.255 10.10.0.0 0.0.0.255 (68 matches)
    20 deny ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255 (13 matches)
    30 permit ip 10.20.0.0 0.0.0.255 any (1 match)
```

Gardez ces deux sorties sous les yeux. Elles valent mieux que n'importe quel indice.

### Seconde mission : le grand ménage

*Difficulté : élevée. Temps accordé : 1 heure.*

Vendredi, dix-huit heures. Gaspard a décidé de « nettoyer les vieux trucs qui traînent ». Une route sans commentaire, une ligne d'ACL « qui interdit quelque chose, donc sûrement inutile », et un protocole au nom bizarre qu'il ne connaît pas et qu'il préfère bloquer, par prudence. Tapez ses commandes en regardant ailleurs. À Tréval :

```fortios
FGT-TREVAL # config router static
FGT-TREVAL (static) # delete 11
FGT-TREVAL (static) # end
```

À Kermaric :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended SORTIE-INTERNET
R-KERMARIC(config-ext-nacl)#no deny ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#end
*Dec 28 13:07:45.648: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
```

Et à Brezac :

```console
root@gw-brezac:~# iptables -A INPUT -p esp -j DROP
```

Lundi, huit heures. Ancelin ne peut plus commander de farine :

```console
root@pc-ancelin:~# curl -s -m 5 http://10.10.0.20/ || echo 'rien'
rien
```

Kermaric n'atteint plus Ancelin :

```powershell
PS C:\Users\User> ping -n 2 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 203.0.113.9: Destination net unreachable.
Reply from 203.0.113.9: Destination net unreachable.

Ping statistics for 10.30.0.10:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

Et la directrice, qui voulait parler à Brezac :

```powershell
PS C:\Users\User> ping -n 2 10.40.0.10
Pinging 10.40.0.10 with 32 bytes of data:
Request timed out.
Request timed out.

Ping statistics for 10.40.0.10:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

Le téléphone sonne trois fois en dix minutes, et les trois personnes disent la même phrase : « le VPN est en panne ». C'est tout ce que vous aurez.

**Votre mission :** trois pannes, trois causes différentes. Pour chacune, notez **avant de réparer** : le symptôme, la commande qui désigne le coupable, la cause. Puis réparez, **une chose à la fois**, en vérifiant après chaque geste. Terminez par une ronde : Tréval, Kermaric, Ancelin et Brezac doivent se joindre comme avant, silo compris.

**Ce que vous n'avez pas le droit de faire :** redémarrer un équipement « pour voir » ; restaurer une sauvegarde ; refaire un tunnel de zéro. Les trois réparations tiennent en une ou deux lignes chacune.

| Barème | Points |
|---|---|
| Le symptôme exact de chaque panne, noté avant toute réparation | 3 |
| La commande qui prouve la cause, pour chaque panne | 6 |
| Les trois réparations, sans dommage ailleurs | 6 |
| La ronde complète à la fin | 3 |
| Une phrase, pour chaque panne, qui explique à Gaspard ce qu'il a cassé | 2 |

Remarquez que réparer ne rapporte qu'un tiers des points. Une panne réparée sans avoir été comprise revient, en général un vendredi.

::: info
**Indice 1.** Pour Ancelin – Tréval : lisez les compteurs des **deux** côtés, et cherchez celui qui n'avance pas.

**Indice 2.** Pour Kermaric – Ancelin : *qui* répond `Destination net unreachable` ? Aurait-il dû voir ce paquet ?

**Indice 3.** Pour Brezac : le tunnel est debout des deux côtés, et personne ne ment. Écoutez Internet entre les deux, et comptez les voix.
:::

### Correction

#### Ouvrir le silo

À Kermaric, la crypto map a déjà une ligne pour Tréval. Il suffit d'ajouter le réseau à sa liste :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended KERMARIC-TREVAL
R-KERMARIC(config-ext-nacl)#permit ip 10.21.0.0 0.0.0.255 10.10.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#end
*Dec 28 13:05:25.547: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
```

Une ligne, et rien d'autre : même correspondant, même transform-set, même PFS. Créer une deuxième ligne de crypto map vers le même correspondant aurait aussi marché, au prix de deux endroits à tenir à jour. À Tréval, les quatre pièces : la phase 2, l'adresse, la route et la politique.

```fortios
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-SILO-P2"
new entry 'VPN-SILO-P2' added
FGT-TREVAL (VPN-SILO-P2) # set phase1name "VPN-KERMARIC"
FGT-TREVAL (VPN-SILO-P2) # set proposal aes256gcm
FGT-TREVAL (VPN-SILO-P2) # set pfs enable
FGT-TREVAL (VPN-SILO-P2) # set dhgrp 19
FGT-TREVAL (VPN-SILO-P2) # set src-subnet 10.10.0.0 255.255.255.0
FGT-TREVAL (VPN-SILO-P2) # set dst-subnet 10.21.0.0 255.255.255.0
FGT-TREVAL (VPN-SILO-P2) # next
FGT-TREVAL (phase2-interface) # end
FGT-TREVAL # config firewall address
FGT-TREVAL (address) # edit "NET-SILO"
new entry 'NET-SILO' added
FGT-TREVAL (NET-SILO) # set subnet 10.21.0.0 255.255.255.0
FGT-TREVAL (NET-SILO) # next
FGT-TREVAL (address) # end
FGT-TREVAL # config router static
FGT-TREVAL (static) # edit 12
new entry '12' added
FGT-TREVAL (12) # set dst 10.21.0.0 255.255.255.0
FGT-TREVAL (12) # set device "VPN-KERMARIC"
FGT-TREVAL (12) # next
FGT-TREVAL (static) # end
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 12
new entry '12' added
FGT-TREVAL (12) # set name "Treval-vers-Silo"
FGT-TREVAL (12) # set srcintf "port1"
FGT-TREVAL (12) # set dstintf "VPN-KERMARIC"
FGT-TREVAL (12) # set srcaddr "NET-TREVAL"
FGT-TREVAL (12) # set dstaddr "NET-SILO"
FGT-TREVAL (12) # set action accept
FGT-TREVAL (12) # set schedule "always"
FGT-TREVAL (12) # set service "ALL"
FGT-TREVAL (12) # next
FGT-TREVAL (policy) # end
```

Relisez la phase 2 : `aes256gcm`, `dhgrp 19`, comme sa voisine. Oubliez `set dhgrp`, et le FortiGate écrira 14 et 5 à votre place ; cette seconde phase 2, née d'un `CREATE_CHILD_SA`, serait refusée sur-le-champ par Kermaric.

La phase 1 n'a pas bougé : même correspondant, même bureau. Et une **seule** politique, puisqu'un seul sens est demandé ; les réponses, elles, passent toujours, le pare-feu se souvenant de qui a posé la question.

```powershell
PS C:\Users\User> ping -n 2 10.21.0.1
Pinging 10.21.0.1 with 32 bytes of data:
Reply from 10.21.0.1: bytes=32 time<1ms TTL=254
Reply from 10.21.0.1: bytes=32 time<1ms TTL=254

Ping statistics for 10.21.0.1:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\User> ping -n 1 10.20.0.10
Pinging 10.20.0.10 with 32 bytes of data:
Reply from 10.20.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.20.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary
'VPN-KERMARIC' 203.0.113.10:0  selectors(total,up): 2/2  rx(pkt,err): 94/0  tx(pkt,err): 113/0
'VPN-BREZAC' 203.0.113.18:0  selectors(total,up): 1/1  rx(pkt,err): 20/0  tx(pkt,err): 19/0
'VPN-ANCELIN' 203.0.113.14:0  selectors(total,up): 1/1  rx(pkt,err): 48/0  tx(pkt,err): 39/0
```

`selectors(total,up): 2/2`. Deux phases 2 sous une même phase 1, et le bureau de Clotilde répond toujours : les trois conditions de l'énoncé sont remplies.

Si vous êtes resté bloqué, voici ce que l'on voit quand il manque une pièce, et une seule :

| Il manque… | `selectors` | Ce qui la trahit |
|---|---|---|
| la phase 2 à Tréval | `1/1` | rien n'est annoncé en panne : le second sélecteur n'existe pas |
| la ligne d'ACL à Kermaric | `2/1` | une `IPsec phase 2 error` au journal du FortiGate |
| la route à Tréval | `2/1` | `get router info routing-table static` : pas de `10.21` |
| la politique à Tréval | `2/1` | `show firewall policy` : aucune ne cite `NET-SILO` |

Dans les quatre cas, la directrice voit la même chose, `Request timed out`, et `tx` n'avance pas. `2/1` se lit donc avec prudence : il dit que le sélecteur n'est pas monté, pas qu'il a été **refusé**. Sans route ni politique, personne ne l'a même demandé ; seul le journal fait la différence.

::: info
Avez-vous pensé à l'exemption de NAT à Kermaric ? Elle n'était pas nécessaire ici, car l'automate n'est pas derrière une interface `ip nat inside`. Mais si vous vous êtes posé la question, vous avez gagné votre journée.
:::

#### Par où commencer ?

Trois appels, une même phrase. Avant de choisir une panne, on regarde ce qu'elles ont en commun : rien. Trois couples de sites, et entre eux d'autres liaisons marchent, puisque Tréval joint toujours Kermaric. Ce n'est donc ni l'opérateur, ni un équipement éteint : trois causes **locales**. On les prend une par une, en commençant par celle qui arrête le travail. Ce matin, c'est la farine.

Et à chaque fois, la même suite de questions, du plus grossier au plus fin :

1. la phase 1 est-elle debout ? Sinon : adresse, clé, algorithmes, UDP 500 ;
2. la phase 2 ? Sinon : sélecteurs, algorithmes, PFS ;
3. les compteurs avancent-ils des **deux** côtés ? Celui qui n'avance pas désigne l'équipement à interroger ;
4. sur cet équipement : la route, la politique, le filtre, le NAT.

#### Ancelin ne commande plus

Côté Ancelin d'abord :

```vrp
<R-ANCELIN>display ike sa
IKE SA information :
    Conn-ID       Peer            VPN   Flag(s)   Phase   RemoteType  RemoteID
  ----------------------------------------------------------------------------------
    5             203.0.113.2:500       RD|A      v2:2    IP          203.0.113.2
    1002          203.0.113.2:500       RD|A      v2:1    IP          203.0.113.2

   Number of IKE SA : 2
  ----------------------------------------------------------------------------------

  Flag Description:
  RD--READY   ST--STAYALIVE   RL--REPLACED   FD--FADING   TO--TIMEOUT
  HRT--HEARTBEAT   LKG--LAST KNOWN GOOD SEQ NO.   BCK--BACKED UP
  M--ACTIVE   S--STANDBY   A--ALONE  NEG--NEGOTIATING
<R-ANCELIN>display ipsec sa remote 203.0.113.2 | include packet
      Outpacket count       : 31
      Outpacket encap count : 31
      Outpacket drop count  : 0
      Inpacket count        : 22
      Inpacket decap count  : 22
      Inpacket drop count   : 0
```

La phase 1 est là, la phase 2 aussi. Ancelin **envoie** : `Outpacket` a monté. Mais rien ne revient. On téléphone donc à Tréval, c'est-à-dire que l'on change de fenêtre :

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary
'VPN-KERMARIC' 203.0.113.10:0  selectors(total,up): 2/0  rx(pkt,err): 94/0  tx(pkt,err): 113/0
'VPN-BREZAC' 203.0.113.18:0  selectors(total,up): 1/1  rx(pkt,err): 20/0  tx(pkt,err): 21/0
'VPN-ANCELIN' 203.0.113.14:0  selectors(total,up): 1/1  rx(pkt,err): 51/0  tx(pkt,err): 39/0
FGT-TREVAL # get router info routing-table static
Routing table for VRF=0

S*      0.0.0.0/0 [10/0] via 203.0.113.1, wan1, [1/0]

S       10.20.0.0/24 [10/0] is directly connected, VPN-KERMARIC

S       10.40.0.0/24 [10/0] is directly connected, VPN-BREZAC

S       10.21.0.0/24 [10/0] is directly connected, VPN-KERMARIC
```

`rx` a monté, `tx` non : Tréval **reçoit** et ne répond pas. Et la table de routage le confirme par une absence : `10.20`, `10.21`, `10.40`… et pas de `10.30`. La route numéro 11 a disparu. Les réponses vers Ancelin suivaient donc la route par défaut, vers Internet, où personne ne les attendait.

- **Symptôme** : tunnel monté, trafic à sens unique.
- **Commande** : `get router info routing-table static`.
- **Cause** : la route du tunnel a été supprimée.

```fortios
FGT-TREVAL # config router static
FGT-TREVAL (static) # edit 11
new entry '11' added
FGT-TREVAL (11) # set dst 10.30.0.0 255.255.255.0
FGT-TREVAL (11) # set device "VPN-ANCELIN"
FGT-TREVAL (11) # next
FGT-TREVAL (static) # end
```

```console
root@pc-ancelin:~# curl -s -m 5 http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

#### Kermaric ne joint plus Ancelin

C'est l'**opérateur** (`203.0.113.9`) qui répond *unreachable*. Or il n'aurait jamais dû voir une adresse en `10.` : le paquet est parti en clair. Kermaric n'a pas chiffré.

```ios
R-KERMARIC#show crypto session
Crypto session current status

Interface: GigabitEthernet0/0
Session status: DOWN
Peer: 203.0.113.14 port 500
  IPSEC FLOW: permit ip 10.20.0.0/255.255.255.0 10.30.0.0/255.255.255.0
        Active SAs: 0, origin: crypto map
  IPSEC FLOW: permit ip 10.21.0.0/255.255.255.0 10.30.0.0/255.255.255.0
        Active SAs: 0, origin: crypto map

Interface: GigabitEthernet0/0
Session status: DOWN
Peer: 203.0.113.2 port 500
  IPSEC FLOW: permit ip 10.20.0.0/255.255.255.0 10.10.0.0/255.255.255.0
        Active SAs: 0, origin: crypto map
  IPSEC FLOW: permit ip 10.21.0.0/255.255.255.0 10.10.0.0/255.255.255.0
        Active SAs: 0, origin: crypto map
R-KERMARIC#show access-lists SORTIE-INTERNET
Extended IP access list SORTIE-INTERNET
    10 deny ip 10.20.0.0 0.0.0.255 10.10.0.0 0.0.0.255 (68 matches)
    30 permit ip 10.20.0.0 0.0.0.255 any (3 matches)
```

Les deux sessions sont `DOWN`. Pour Tréval, c'est normal, personne n'appelle. Pour Ancelin, nous venons d'appeler, et la demande n'est jamais partie. Et la liste du NAT a perdu un `deny` : il reste Tréval, il manque `10.30.0.0`. Le trafic vers Ancelin est traduit, donc il ne ressemble plus à ce que la crypto ACL attend.

- **Symptôme** : l'opérateur répond, aucune négociation ne part.
- **Commande** : `show access-lists SORTIE-INTERNET`.
- **Cause** : l'exemption de NAT a été supprimée.

L'ordre compte : le `deny` doit être **avant** le `permit`. On lui donne donc un numéro, 15, pour le glisser entre 10 et 30 :

Mais d'abord, l'erreur que presque tout le monde commet, y compris l'auteur de ces lignes un certain jeudi soir. On retape la ligne disparue, tout simplement :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended SORTIE-INTERNET
R-KERMARIC(config-ext-nacl)#deny ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#end
*Dec 28 13:11:19.648: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear ip nat translation *
R-KERMARIC#show access-lists SORTIE-INTERNET
Extended IP access list SORTIE-INTERNET
    10 deny ip 10.20.0.0 0.0.0.255 10.10.0.0 0.0.0.255 (68 matches)
    30 permit ip 10.20.0.0 0.0.0.255 any (3 matches)
    40 deny ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255
```

```powershell
PS C:\Users\User> ping -n 2 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 203.0.113.9: Destination net unreachable.
Reply from 203.0.113.9: Destination net unreachable.

Ping statistics for 10.30.0.10:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

La ligne est là, on la voit, et rien n'a changé. Regardez son numéro : **40**, après le `permit` numéro 30. Une liste d'accès se lit de haut en bas et s'arrête à la première ligne qui convient ; le `permit … any` convient à tout, et personne ne lira jamais la suite. On la retire, et on la remet à sa place :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended SORTIE-INTERNET
R-KERMARIC(config-ext-nacl)#no 40
R-KERMARIC(config-ext-nacl)#15 deny ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255
R-KERMARIC(config-ext-nacl)#end
*Dec 28 13:12:00.648: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear ip nat translation *
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#show access-lists SORTIE-INTERNET
Extended IP access list SORTIE-INTERNET
    10 deny ip 10.20.0.0 0.0.0.255 10.10.0.0 0.0.0.255 (68 matches)
    15 deny ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255
    30 permit ip 10.20.0.0 0.0.0.255 any (5 matches)
```

```powershell
PS C:\Users\User> ping -n 2 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62

Ping statistics for 10.30.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

::: info
Comparez avec la photo : la ligne disparue portait le numéro 20. Un trou dans une numérotation de dix en dix, 10 puis 30, est la trace d'une suppression. Les listes d'accès gardent la cicatrice de ce qu'on leur enlève.
:::

#### La directrice n'entend plus Brezac

Même suite de questions. Le tunnel, vu de Brezac :

```console
root@gw-brezac:~# ipsec status
Routed Connections:
   treval{1}:  ROUTED, TUNNEL, reqid 1
   treval{1}:   10.40.0.0/24 === 10.10.0.0/24
Security Associations (1 up, 0 connecting):
   treval[1]: ESTABLISHED 21 minutes ago, 203.0.113.18[203.0.113.18]...203.0.113.2[203.0.113.2]
   treval{2}:  INSTALLED, TUNNEL, reqid 1, ESP SPIs: 2df29f4c_i dffa939d_o
   treval{2}:   10.40.0.0/24 === 10.10.0.0/24
```

`ESTABLISHED`, `INSTALLED` : phase 1 et phase 2 debout. Et vu de Tréval :

```fortios
FGT-TREVAL # get vpn ipsec tunnel summary | grep BREZAC
'VPN-BREZAC' 203.0.113.18:0  selectors(total,up): 1/1  rx(pkt,err): 20/0  tx(pkt,err): 21/0
```

`1/1`. Comparez les compteurs avec la photo : `tx` a avancé, `rx` non. Tréval parle, et n'entend rien revenir. Reste à savoir où cela se perd : sur le chemin, ou à l'arrivée ? Il n'y a qu'un juge impartial, celui du milieu.

```console
root@ecoute:~# tcpdump -i eth0 -n -w brezac.pcap esp and host 203.0.113.18 &
[1] 125
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> ping -n 2 10.40.0.10
Pinging 10.40.0.10 with 32 bytes of data:
Request timed out.
Request timed out.

Ping statistics for 10.40.0.10:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 2 packets captured
2 packets received by filter
0 packets dropped by kernel
tcpdump -n -r brezac.pcap
reading from file brezac.pcap, link-type EN10MB (Ethernet), snapshot length 262144
13:13:40.649258 IP 203.0.113.2 > 203.0.113.18: ESP(spi=0x2df29f4c,seq=0x3), length 104
13:13:44.749284 IP 203.0.113.2 > 203.0.113.18: ESP(spi=0x2df29f4c,seq=0x4), length 104
[1]+  Done                    tcpdump -i eth0 -n -w brezac.pcap esp and host 203.0.113.18
```

**Une seule voix.** Deux paquets de Tréval vers Brezac, aucun dans l'autre sens. L'aller a bien traversé Internet : ce n'est donc pas l'opérateur. Brezac reçoit et se tait. Or le chapitre 11 nous a appris qu'une passerelle Linux a aussi un pare-feu :

```console
root@gw-brezac:~# iptables -L INPUT -v -n
Chain INPUT (policy ACCEPT 1344 packets, 151K bytes)
 pkts bytes target     prot opt in     out     source               destination
    4   496 DROP       esp  --  *      *       0.0.0.0/0            0.0.0.0/0
```

Une règle `DROP` pour le protocole `esp`, et un compteur qui n'est pas à zéro : ce sont nos `ping`. Voilà le « protocole au nom bizarre ». Mais pourquoi le tunnel semblait-il en parfaite santé ? Parce que la négociation voyage en **UDP 500**, que Gaspard n'a pas touché. Les deux gardiens bavardent à leur guichet, tandis que les camions sont refoulés à la barrière d'à côté.

- **Symptôme** : tout est vert des deux côtés, `tx` avance, `rx` non.
- **Commande** : une capture au milieu, puis `iptables -L INPUT -v -n`.
- **Cause** : ESP, protocole IP numéro 50, est jeté à l'entrée de Brezac.

```console
root@gw-brezac:~# iptables -D INPUT -p esp -j DROP
root@gw-brezac:~# iptables -S INPUT
-P INPUT ACCEPT
```

```powershell
PS C:\Users\User> ping -n 2 10.40.0.10
Pinging 10.40.0.10 with 32 bytes of data:
Reply from 10.40.0.10: bytes=32 time<1ms TTL=62
Reply from 10.40.0.10: bytes=32 time<1ms TTL=62

Ping statistics for 10.40.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

::: remember
IKE et ESP sont deux trafics **différents**. Un pare-feu peut laisser passer l'un et bloquer l'autre, et le tunnel affiche alors « établi » sans transporter un octet. Pour laisser vivre IPsec, il faut ouvrir trois choses : UDP 500, UDP 4500, et le **protocole 50**, qui n'est ni un port TCP, ni un port UDP.
:::

#### La ronde

On ne quitte jamais une panne sans avoir tout revérifié, y compris ce qui n'était pas cassé. D'Ancelin :

```console
root@pc-ancelin:~# for ip in 10.20.0.10 10.21.0.1 10.10.0.20; do ping -c 2 -q $ip | grep packets; done
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
```

De Tréval :

```console
root@srv-erp:~# for ip in 10.20.0.10 10.21.0.1 10.30.0.10 10.40.0.10; do ping -c 2 -q $ip | grep packets; done
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
```

Et la vue d'ensemble, à Kermaric :

```ios
R-KERMARIC#show crypto session
Crypto session current status

Interface: GigabitEthernet0/0
Session status: UP-ACTIVE
Peer: 203.0.113.14 port 500
  IKE SA: local 203.0.113.10/500 remote 203.0.113.14/500 Active
  IPSEC FLOW: permit ip 10.20.0.0/255.255.255.0 10.30.0.0/255.255.255.0
        Active SAs: 2, origin: crypto map
  IPSEC FLOW: permit ip 10.21.0.0/255.255.255.0 10.30.0.0/255.255.255.0
        Active SAs: 2, origin: crypto map

Interface: GigabitEthernet0/0
Session status: UP-ACTIVE
Peer: 203.0.113.2 port 500
  IKE SA: local 203.0.113.10/500 remote 203.0.113.2/500 Active
  IPSEC FLOW: permit ip 10.20.0.0/255.255.255.0 10.10.0.0/255.255.255.0
        Active SAs: 2, origin: crypto map
  IPSEC FLOW: permit ip 10.21.0.0/255.255.255.0 10.10.0.0/255.255.255.0
        Active SAs: 2, origin: crypto map
```

Le quatrième moulin répond aussi, dans la ronde de Tréval. À Kermaric : deux correspondants, deux phases 1, quatre flux. Prenez une photo : c'est à cela que doit ressembler votre réseau quand tout va bien, et c'est ce que vous voudrez comparer le jour où il ira mal.

#### Ce que l'on dit à Gaspard

Rien de méchant : il a fait trois fois la même chose, enlever ce qu'il ne comprenait pas. Trois phrases suffisent.

- « La route 11 n'avait pas de commentaire, mais c'est elle qui conduisait les réponses à Ancelin. »
- « Cette ligne `deny` n'interdisait rien : elle disait au NAT de ne pas toucher au tunnel. »
- « ESP, c'est le tunnel lui-même. »

Et une quatrième, pour nous : si ces trois objets avaient porté une **description**, il les aurait laissés tranquilles. `set comment`, `remark`, `description` : chaque marque a sa façon d'écrire à celui qui viendra après. Un nettoyage se fait d'ailleurs en **désactivant** pendant une semaine, jamais en supprimant, et jamais un vendredi.

Votre laboratoire est maintenant dans l'état du fichier `02-fin-partie-2.json`.

::: summary
- Ouvrir un réseau de plus : crypto ACL d'un côté ; phase 2, adresse, route et politique de l'autre.
- Trafic à **sens unique**, tunnel monté : cherchez la route ou la politique du côté qui reçoit sans répondre.
- Tunnel **vert** des deux côtés, rien ne revient : un filtre laisse passer IKE (UDP 500) et jette **ESP** (protocole 50). La capture au milieu tranche.
- L'opérateur répond *unreachable* : le paquet est parti **en clair**. Crypto ACL, ou exemption de NAT.
- Dans une liste d'accès, l'**ordre** décide. On numérote pour insérer au bon endroit.
- Une **photo** du réseau en bonne santé vaut tous les indices.
- Symptôme, commande, cause, réparation, **ronde**.
:::
