# Partie 5 : S'ouvrir sur le monde {.part}

::: part-intro
Jusqu'ici, le musée était client d'Internet, par une seule porte. Il en devient un morceau : deux opérateurs, ses propres adresses, et son mot à dire sur le chemin. C'est le travail de BGP, le protocole qui fait tenir Internet debout.
:::

## Deux opérateurs : BGP

Un samedi de février, à onze heures, une pelleteuse a mordu dans un trottoir du centre-ville. Tout le quartier a perdu Internet pendant quatre heures. Au musée, `R-ORVALLE` marchait. `R-SECOURS` aussi. Le pare-feu, les VLAN, la fibre des Réserves : tout marchait. Et Nour a refusé du monde, parce que le terminal de paiement ne joignait plus la banque.

« Je croyais que nous avions un secours », dit Adèle.

Nous avions **deux routeurs et un seul opérateur**. Au chapitre 16, je vous demandais de dresser la liste de tout ce qui peut mourir. Le dernier mot de cette liste était « l'opérateur ».

### Pourquoi ne pas prendre deux abonnements, tout simplement ?

On peut, et pour beaucoup d'entreprises c'est la bonne réponse : deux lignes, deux routes par défaut, et on bascule de l'une à l'autre. Mais regardez ce que cela laisse de côté.

- **L'adresse change.** Nos adresses publiques appartiennent à l'opérateur. Le jour où l'on bascule, le musée sort sous un autre nom : la banque, qui n'accepte que `203.0.113.2`, ne nous reconnaît plus. Et si un jour la billetterie est hébergée ici, les visiteurs cherchent toujours l'ancienne adresse.
- **On ne voit que le premier câble.** Une route par défaut dit « donne tout à cet opérateur ». Si c'est *chez lui* que quelque chose casse, le câble reste vert, et la route continue de mener nulle part.

Il faudrait deux choses : des adresses **à nous**, valables quel que soit l'opérateur, et des opérateurs qui nous **racontent** ce qu'ils savent joindre, pour que nous puissions choisir.

### Des réseaux qui portent un numéro

Internet n'est pas un réseau. C'est environ quatre-vingt mille réseaux indépendants qui ont accepté de se parler : des opérateurs, des universités, des banques, de grands sites. Chacun est maître chez lui. Chacun s'appelle un **système autonome** (*autonomous system*, AS), et chacun porte un numéro unique.

Pour obtenir un numéro et un bloc d'adresses, on s'adresse à un registre régional (en Europe, le RIPE NCC), en général par l'intermédiaire de son opérateur. Adèle a signé les papiers, et voici les nouveaux habitants de notre plan :

| Qui | Numéro d'AS | Ses adresses |
|---|---|---|
| le musée | 64500 | `192.0.2.0/24` : elles sont **à nous** |
| le premier opérateur, `R-FAI` | 64501 | `203.0.113.0/24` |
| le second opérateur, `R-FAI2` | 64502 | `198.18.2.0/24` |
| le reste du monde, `R-MONDE` | 64510 | `198.51.100.0/24`, où vit la *Gazette des Musées* |

<figure><img src="figures/deux-operateurs.svg" alt="Le musée relié à deux opérateurs, eux-mêmes reliés au reste du monde par un point d'échange"/><figcaption>Deux portes, deux opérateurs, un seul monde derrière</figcaption></figure>

::: info
Ces numéros et ces adresses sont réservés à la documentation et aux essais : aucun n'existe sur le vrai Internet. Le commutateur `SW-ECHANGE` joue un **point d'échange**, un lieu bien réel où des dizaines d'opérateurs branchent leurs routeurs sur le même commutateur.
:::

Ce chantier demande de tirer des câbles et de configurer trois routeurs qui ne sont pas à nous. Les opérateurs l'ont fait : **ouvrez `labs/05-deux-operateurs.json`** avec le bouton Import. C'est votre laboratoire du chapitre 37, avec trois appareils de plus et le câble de `R-SECOURS` branché chez le second opérateur.

Une fois n'est pas coutume, asseyons-nous à la place de l'opérateur pour lire ce qu'il a préparé :

```ios
R-FAI2#enable
R-FAI2#show running-config | section router bgp
router bgp 64502
 bgp router-id 198.18.0.2
 bgp log-neighbor-changes
 network 198.18.2.0
 neighbor 198.18.0.1 remote-as 64501
 neighbor 198.18.0.3 remote-as 64510
 neighbor 198.19.2.2 remote-as 64500
 neighbor 198.19.2.2 description Musee d Orvalle
 neighbor 198.19.2.2 password Ecrivain-a-Plume-64502
!
```

Les trois dernières lignes parlent de nous. L'AS 64502 attend un voisin à l'adresse `198.19.2.2`, qui devra se présenter avec le numéro 64500 et un **mot de passe**. Il nous l'a donné par téléphone.

### Lire la carte du monde

Avant d'y entrer, regardons cette carte depuis `R-MONDE` :

```ios
R-MONDE>enable
R-MONDE#show ip bgp
BGP table version is 4, local router ID is 198.18.0.3
Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,
              r RIB-failure, S Stale, m multipath, b backup-path, x best-external
Origin codes: i - IGP, e - EGP, ? - incomplete

   Network          Next Hop            Metric LocPrf Weight Path
*> 198.18.2.0/24    198.18.0.2               0             0 64502 i
*                   198.18.0.2                             0 64501 64502 i
*> 198.51.100.0/24  0.0.0.0                  0         32768 i
*> 203.0.113.0/24   198.18.0.1               0             0 64501 i
*                   198.18.0.1                             0 64502 64501 i
```

Prenez la colonne de droite, c'est la plus importante du chapitre. `64501 64502` se lit : « pour aller là, on traverse l'AS 64501, puis l'AS 64502 ». C'est le **chemin d'AS** (*AS path*).

Rappelez-vous OSPF : chaque routeur y connaît la carte complète et calcule le plus court chemin. BGP ne fait rien de tel. Chaque AS dit seulement à ses voisins : « je sais aller là, et voici les réseaux que l'on traverse ». Personne ne dévoile son plan intérieur, et chacun choisit selon ses propres intérêts.

| | OSPF | BGP |
|---|---|---|
| Où | à l'intérieur d'une organisation | entre les organisations |
| Ce que l'on échange | le plan détaillé | des destinations, avec le chemin d'AS |
| Le meilleur chemin | le plus rapide | celui que l'on **préfère** |
| Les voisins | se trouvent tout seuls | se déclarent à la main, des deux côtés |

Dans ce tableau de `R-MONDE`, `>` marque le chemin choisi. Entre deux chemins équivalents par ailleurs, BGP garde celui qui traverse **le moins d'AS**. Et pour éviter de tourner en rond, un AS qui lit son propre numéro dans un chemin le jette.

::: info
Sur la deuxième ligne, le chemin passe par l'AS 64501, mais le *prochain saut* reste `198.18.0.2`, le routeur du second opérateur. Tous trois sont branchés sur le même commutateur : le premier opérateur indique donc directement la bonne porte au lieu de s'interposer.
:::

### Le premier voisin

Notre bloc d'adresses, d'abord. BGP n'annonce que ce que le routeur a vraiment dans sa table de routage, et aucune de nos interfaces n'est en `192.0.2.0`. On écrit donc une route :

```ios
R-ORVALLE>enable
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#ip route 192.0.2.0 255.255.255.0 Null0
R-ORVALLE(config)#end
```

::: question
`Null0` ? Nous envoyons nos propres adresses à la poubelle ?
:::

`Null0` est bien une poubelle : ce qui y entre disparaît. Mais un routeur suit toujours la ligne la plus **précise**. Cette route large ne sert que de déclaration : « ce bloc est chez moi ». Le NAT, lui, aura repris ses paquets avant. Gardez cette ligne dans un coin de votre tête, elle nous jouera un tour au chapitre 40.

Puis on déclare le voisin :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#router bgp 64500
R-ORVALLE(config-router)#bgp router-id 1.1.1.1
R-ORVALLE(config-router)#bgp log-neighbor-changes
R-ORVALLE(config-router)#neighbor 203.0.113.1 remote-as 64501
R-ORVALLE(config-router)#neighbor 203.0.113.1 description Premier operateur
R-ORVALLE(config-router)#end
```

- `router bgp 64500` : ici, le nombre n'est pas local comme celui d'OSPF, c'est **notre numéro d'AS** ;
- `neighbor … remote-as 64501` : son adresse, et son numéro. Le numéro est différent du nôtre, donc c'est un voisin **externe** (on dit **eBGP**).

```ios
R-ORVALLE#show ip bgp summary
BGP router identifier 1.1.1.1, local AS number 64500
BGP table version is 0, main routing table version 0
Neighbor        V           AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd
203.0.113.1     4        64501       0       0        0    0    0 never    Idle
```

`Idle`, `never`. Rien. Nous connaissons la méthode du chapitre 25 : on ne touche à rien avant d'avoir trouvé. Chez nous, d'abord :

```ios
R-ORVALLE#show logging | include \(179\)
*Jan  4 10:08:26.509 CET: %SEC-6-IPACCESSLOGP: list ENTREE-INTERNET denied tcp 203.0.113.1(49152) -> 203.0.113.2(179), 1 packet
*Jan  4 10:08:26.509 CET: %SEC-6-IPACCESSLOGP: list ENTREE-INTERNET denied tcp 203.0.113.1(49153) -> 203.0.113.2(179), 1 packet
```

BGP n'a pas de paquets à lui comme OSPF : il ouvre une connexion TCP ordinaire, sur le port **179**. Et notre liste `ENTREE-INTERNET`, celle du chapitre 31, a fait son travail : un inconnu venu d'Internet frappe à une porte du routeur, elle refuse et elle note. Seulement, cet inconnu-là est notre opérateur.

Et chez lui ?

```ios
R-FAI>enable
R-FAI#show logging | include BADAUTH
*Jan  4 09:08:26.515: %TCP-6-BADAUTH: No MD5 digest from 203.0.113.2:49152 to 203.0.113.1:179
```

`No MD5 digest` : il attend une empreinte calculée avec le mot de passe, et nos paquets n'en portent pas. **Deux** causes pour un symptôme, comme pour Adèle au chapitre 17. On ouvre la porte, à lui seul et pour ce seul port, puis on donne le mot de passe :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#ip access-list extended ENTREE-INTERNET
R-ORVALLE(config-ext-nacl)#35 permit tcp host 203.0.113.1 host 203.0.113.2 eq bgp
R-ORVALLE(config-ext-nacl)#end
```

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#router bgp 64500
R-ORVALLE(config-router)#neighbor 203.0.113.1 password Canard-Mecanique-64501
R-ORVALLE(config-router)#end
```

Le `35` glisse la règle entre la 30 et la 40, avant le refus final. Deux minutes plus tard :

```ios
R-ORVALLE#show ip bgp summary
BGP router identifier 1.1.1.1, local AS number 64500
BGP table version is 3, main routing table version 3
Neighbor        V           AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd
203.0.113.1     4        64501       9       6        0    0    0 00:02:10        3
```

La dernière colonne est à lire deux fois. Un **mot** (`Idle`, `Active`) signifie que la session n'est pas montée. Un **nombre** signifie qu'elle l'est, et compte les destinations reçues.

::: warning
`Active` est un faux ami : on croit lire « en activité », cela veut dire « j'essaie, et personne ne répond ». Une session BGP en bonne santé n'affiche aucun mot.
:::

### Dire au monde que l'on existe

```ios
R-ORVALLE#show ip bgp
BGP table version is 3, local router ID is 1.1.1.1
Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,
              r RIB-failure, S Stale, m multipath, b backup-path, x best-external
Origin codes: i - IGP, e - EGP, ? - incomplete

   Network          Next Hop            Metric LocPrf Weight Path
*> 198.18.2.0/24    203.0.113.1                            0 64501 64502 i
*> 198.51.100.0/24  203.0.113.1                            0 64501 64510 i
*> 203.0.113.0/24   203.0.113.1              0             0 64501 i
```

Nous savons aller partout. Mais le monde, lui, ne sait pas encore que nous existons. On le lui dit, et une minute plus tard, sur `R-MONDE` :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#router bgp 64500
R-ORVALLE(config-router)#network 192.0.2.0
R-ORVALLE(config-router)#end
```

```ios
R-MONDE#show ip bgp | include 192.0.2.0|Network
   Network          Next Hop            Metric LocPrf Weight Path
*> 192.0.2.0/24     198.18.0.1                             0 64501 64500 i
```

Relisez ce chemin : `64501 64500`. Il y a dix minutes, le musée était une adresse prêtée par un opérateur. À présent, de l'autre bout du monde, quelqu'un lit *notre* numéro.

Et nos propres paquets, par où partent-ils ?

```ios
R-ORVALLE#show ip route 198.51.100.10
Routing entry for 198.51.100.0/24
  Known via "bgp 64500", distance 20, metric 0
  Tag 64501, type external
  Last update from 203.0.113.1 00:03:10 ago
  Routing Descriptor Blocks:
  * 203.0.113.1, from 203.0.113.1, 00:03:10 ago
      Route metric is 0, traffic share count is 1
      AS Hops 2
      Route tag 64501
```

`external` : appris d'un autre AS, avec une distance administrative de 20, donc une très grande confiance. La route par défaut du chapitre 6 n'a plus de raison d'être : si l'opérateur cesse de nous annoncer un réseau, nous *voulons* le savoir au lieu de le lui envoyer à l'aveugle. On l'enlève :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#no ip route 0.0.0.0 0.0.0.0 203.0.113.1
R-ORVALLE(config)#end
```

::: info
Le vrai Internet compte environ un million de destinations. Notre routeur n'aurait pas la mémoire de les retenir. On demande alors à l'opérateur de n'annoncer que ses propres réseaux, plus une route par défaut apprise par BGP. Elle disparaît avec lui, et c'est tout ce que l'on attend d'elle.
:::

### La seconde porte

`R-SECOURS` a changé de câble. Il faut lui donner l'adresse prévue par le second opérateur, retirer l'ancienne route par défaut, et préparer le bloc et la liste :

```ios
R-SECOURS>enable
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#interface GigabitEthernet0/0
R-SECOURS(config-if)#description Second operateur
R-SECOURS(config-if)#ip address 198.19.2.2 255.255.255.252
R-SECOURS(config-if)#exit
R-SECOURS(config)#no ip route 0.0.0.0 0.0.0.0 203.0.113.1
R-SECOURS(config)#ip route 192.0.2.0 255.255.255.0 Null0
R-SECOURS(config)#ip access-list extended ENTREE-INTERNET
R-SECOURS(config-ext-nacl)#35 permit tcp host 198.19.2.1 host 198.19.2.2 eq bgp
R-SECOURS(config-ext-nacl)#exit
R-SECOURS(config)#end
```

```ios
R-SECOURS#ping 198.19.2.1
Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 198.19.2.1, timeout is 2 seconds:
!!!!!
Success rate is 100 percent (5/5), round-trip min/avg/max = 0/0/0 ms
```

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#router bgp 64500
R-SECOURS(config-router)#bgp router-id 2.2.2.2
R-SECOURS(config-router)#bgp log-neighbor-changes
R-SECOURS(config-router)#network 192.0.2.0
R-SECOURS(config-router)#neighbor 198.19.2.1 remote-as 64502
R-SECOURS(config-router)#neighbor 198.19.2.1 description Second operateur
R-SECOURS(config-router)#neighbor 198.19.2.1 password Ecrivain-a-Plume-64502
R-SECOURS(config-router)#end
```

### Se parler entre nous

Nous avons deux routeurs, et chacun ne connaît que **son** opérateur. Il faut qu'ils se racontent ce qu'ils ont appris. Entre routeurs d'un même AS, on emploie encore BGP, et on déclare le voisin avec *notre* numéro. Il est alors **interne** (**iBGP**) :

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#router bgp 64500
R-SECOURS(config-router)#neighbor 10.1.100.2 remote-as 64500
R-SECOURS(config-router)#neighbor 10.1.100.2 description R-ORVALLE
R-SECOURS(config-router)#end
```

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#router bgp 64500
R-ORVALLE(config-router)#neighbor 10.1.100.3 remote-as 64500
R-ORVALLE(config-router)#neighbor 10.1.100.3 description R-SECOURS
R-ORVALLE(config-router)#end
```

`R-SECOURS` est relié directement à l'AS 64502. `R-ORVALLE` devrait donc préférer passer par lui pour y aller. Laissons deux minutes à la session, et vérifions :

```ios
R-ORVALLE#show ip bgp 198.18.2.0
BGP routing table entry for 198.18.2.0/24, version 4
Paths: (2 available, best #1, table default)
  Advertised to non peer-group peers:
    10.1.100.3
  64501 64502
    203.0.113.1 from 203.0.113.1 (198.18.0.1)
      Origin IGP, localpref 100, valid, external, best
  64502
    198.19.2.1 (inaccessible) from 10.1.100.3 (2.2.2.2)
      Origin IGP, metric 0, localpref 100, internal
```

Le chemin court est là, `64502` tout seul. Et il est **écarté** : `(inaccessible)`. Pourquoi ?

Regardez l'adresse qui précède ce mot : `198.19.2.1`, le routeur du second opérateur. En iBGP, un routeur transmet les chemins **tels quels**, sans changer l'adresse du **prochain saut** (*next hop*). Or `R-ORVALLE` n'a jamais entendu parler de `198.19.2.1`. C'est comme si l'on vous disait : « pour la gare, demandez au monsieur du coin de la rue », dans une ville où vous n'avez jamais mis les pieds.

La correction : que chacun se présente lui-même comme prochain saut, puisque son collègue, lui, sait le joindre.

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#router bgp 64500
R-SECOURS(config-router)#neighbor 10.1.100.2 next-hop-self
R-SECOURS(config-router)#end
```

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#router bgp 64500
R-ORVALLE(config-router)#neighbor 10.1.100.3 next-hop-self
R-ORVALLE(config-router)#end
```

```ios
R-ORVALLE#show ip bgp
BGP table version is 5, local router ID is 1.1.1.1
Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,
              r RIB-failure, S Stale, m multipath, b backup-path, x best-external
Origin codes: i - IGP, e - EGP, ? - incomplete

   Network          Next Hop            Metric LocPrf Weight Path
*> 192.0.2.0/24     0.0.0.0                  0         32768 i
* i                 10.1.100.3               0    100      0 i
*>i198.18.2.0/24    10.1.100.3               0    100      0 64502 i
*                   203.0.113.1                            0 64501 64502 i
*> 198.51.100.0/24  203.0.113.1                            0 64501 64510 i
* i                 10.1.100.3               0    100      0 64502 64510 i
*> 203.0.113.0/24   203.0.113.1              0             0 64501 i
```

`*>i198.18.2.0/24  10.1.100.3` : le chemin est choisi, et il passe par `R-SECOURS`. Le petit `i` dit qu'il vient d'un voisin interne.

::: error
**Le voisin iBGP est monté, les routes arrivent, et aucune n'est utilisée.** Pas d'étoile devant la ligne, ou `(inaccessible)` dans le détail : neuf fois sur dix, il manque `next-hop-self` sur le routeur de bordure. C'est la panne la plus célèbre de BGP.
:::

### Sortir sous notre nom

Il reste un détail, et il est de taille. Notre NAT sort toujours avec l'adresse de l'interface, donc avec celle du **premier opérateur**. On lui donne une adresse à nous, prise dans `192.0.2.0/24`, et une différente sur chaque routeur pour que les deux carnets ne se mélangent pas :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#no ip nat inside source list 1 interface GigabitEthernet0/0 overload
R-ORVALLE(config)#ip nat pool MUSEE 192.0.2.1 192.0.2.1 netmask 255.255.255.0
R-ORVALLE(config)#ip nat inside source list 1 pool MUSEE overload
R-ORVALLE(config)#end
```

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#no ip nat inside source list 1 interface GigabitEthernet0/0 overload
R-SECOURS(config)#ip nat pool MUSEE 192.0.2.2 192.0.2.2 netmask 255.255.255.0
R-SECOURS(config)#ip nat inside source list 1 pool MUSEE overload
R-SECOURS(config)#end
```

```console
root@pc-reseau:~# curl -s http://198.51.100.10/
<html><body><h1>Gazette des Musees - edition du jour</h1></body></html>
```

Et dans le journal de la *Gazette des Musées* :

```console
root@srv-internet:~# tail -1 /var/log/nginx/access.log
192.0.2.1 - - [04/Jan/2027:09:15:16 +0000] "GET / HTTP/1.1" 200 72 "-" "curl/8.5.0"
```

`192.0.2.1`. C'est nous, et ce sera encore nous le jour où nous changerons d'opérateur.

### Exercice

Sur `R-MONDE`, affichez le détail de `192.0.2.0`. Combien de chemins mènent au musée ? Lequel est choisi, et est-ce parce qu'il est plus court ?

::: info
**Correction.**

```ios
R-MONDE#show ip bgp 192.0.2.0
BGP routing table entry for 192.0.2.0/24, version 6
Paths: (2 available, best #1, table default)
  Advertised to non peer-group peers:
    198.18.0.2
  64501 64500
    198.18.0.1 from 198.18.0.1 (198.18.0.1)
      Origin IGP, localpref 100, valid, external, best
  64502 64500
    198.18.0.2 from 198.18.0.2 (198.18.0.2)
      Origin IGP, localpref 100, valid, external
```

Deux chemins, un par opérateur, et **la même longueur** : deux AS chacun. Le choix s'est donc fait sur des critères de départage que personne ne maîtrise, comme le plus ancien arrivé ou le plus petit identifiant. Aujourd'hui, le monde nous répond par le premier opérateur. C'est un hasard, et un réseau ne se bâtit pas sur un hasard. Nous allons choisir au chapitre suivant.
:::

### En résumé

- Internet est un assemblage de **systèmes autonomes** ; BGP leur sert à se dire ce que chacun sait joindre, avec la liste des AS traversés.
- Un voisin se déclare des deux côtés : `neighbor … remote-as`. Numéro différent, eBGP ; même numéro, iBGP.
- BGP passe par TCP, port 179 : la liste d'accès doit le laisser entrer, pour ce voisin seulement.
- `show ip bgp summary` : un nombre à droite, la session est montée ; un mot, elle ne l'est pas.
- `network` annonce un réseau, à condition qu'il soit dans la table de routage : d'où la route vers `Null0`.
- Entre routeurs internes, `next-hop-self` sur ceux qui touchent le dehors.
