## Choisir son chemin

« J'ai une question bête, dit Basile. Si nous sommes branchés aux deux opérateurs, est-ce que *eux* peuvent passer par chez nous ? »

Ce n'est pas une question bête. C'est **la** question.

### Le musée, autoroute malgré lui

Allons voir chez le second opérateur comment il compte joindre le premier :

```ios
R-FAI2>enable
R-FAI2#show ip bgp 203.0.113.0
BGP routing table entry for 203.0.113.0/24, version 6
Paths: (3 available, best #1, table default)
  Advertised to non peer-group peers:
    198.18.0.3
    198.19.2.2
  64501
    198.18.0.1 from 198.18.0.1 (198.18.0.1)
      Origin IGP, metric 0, localpref 100, valid, external, best
  64510 64501
    198.18.0.1 from 198.18.0.3 (198.18.0.3)
      Origin IGP, localpref 100, valid, external
  64500 64501
    198.19.2.2 from 198.19.2.2 (2.2.2.2)
      Origin IGP, localpref 100, valid, external
```

Trois chemins. Lisez le dernier : `64500 64501`. En français : « pour aller chez le premier opérateur, on peut **traverser le musée** ».

Ce n'est pas le chemin préféré, parce que l'autre est plus court. Mais que le point d'échange tombe en panne, et tout le trafic entre deux opérateurs s'engouffrerait dans la ligne de la billetterie. Qui a proposé cela ? Nous :

```ios
R-SECOURS#show ip bgp neighbors 198.19.2.1 advertised-routes
BGP table version is 5, local router ID is 2.2.2.2
Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,
              r RIB-failure, S Stale, m multipath, b backup-path, x best-external
Origin codes: i - IGP, e - EGP, ? - incomplete

   Network          Next Hop            Metric LocPrf Weight Path
*> 192.0.2.0/24     0.0.0.0                  0         32768 i
*>i203.0.113.0/24   10.1.100.2               0    100      0 64501 i

Total number of prefixes 2
```

La seconde ligne n'a rien à faire là. Un routeur BGP répète à ses voisins **tout ce qu'il a appris**. C'est son métier, et c'est ce que l'on attend d'un opérateur. D'un client, certainement pas.

::: warning
Cette erreur a un nom, la **fuite de routes** (*route leak*), et elle n'est pas théorique. Plusieurs fois par an, une petite entreprise ou un petit opérateur annonce par mégarde des routes qui ne sont pas les siennes, et des morceaux entiers d'Internet se mettent à passer par lui. Ses lignes saturent, et des sites connus deviennent injoignables à l'autre bout du monde.
:::

### Ne dire que ce qui est à nous

Une **liste de préfixes** (`ip prefix-list`) ressemble à une liste d'accès, mais elle juge des *annonces*, pas des paquets. Elle se lit de haut en bas, et tout ce qui n'est pas permis est refusé :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#ip prefix-list NOS-ADRESSES seq 5 permit 192.0.2.0/24
R-ORVALLE(config)#router bgp 64500
R-ORVALLE(config-router)#neighbor 203.0.113.1 prefix-list NOS-ADRESSES out
R-ORVALLE(config-router)#end
```

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#ip prefix-list NOS-ADRESSES seq 5 permit 192.0.2.0/24
R-SECOURS(config)#router bgp 64500
R-SECOURS(config-router)#neighbor 198.19.2.1 prefix-list NOS-ADRESSES out
R-SECOURS(config-router)#end
```

`permit 192.0.2.0/24`, rien d'autre, et le mot `out` : voilà ce que nous disons au dehors.

Un filtre ne s'applique pas aux annonces déjà parties. On demande à BGP de les relire, en douceur, sans couper les sessions :

```ios
R-ORVALLE#clear ip bgp * soft out
```

```ios
R-SECOURS#clear ip bgp * soft out
```

```ios
R-SECOURS#show ip bgp neighbors 198.19.2.1 advertised-routes
BGP table version is 5, local router ID is 2.2.2.2
Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,
              r RIB-failure, S Stale, m multipath, b backup-path, x best-external
Origin codes: i - IGP, e - EGP, ? - incomplete

   Network          Next Hop            Metric LocPrf Weight Path
*> 192.0.2.0/24     0.0.0.0                  0         32768 i

Total number of prefixes 1
```

Une seule ligne, la nôtre.

::: remember
Un client n'annonce **que ses propres adresses**. La liste de préfixes en sortie se pose avant même de monter la session avec un second opérateur, pas après.
:::

::: error
**`clear ip bgp *`, sans le mot `soft`.** Il coupe toutes les sessions et les remonte : plusieurs minutes sans Internet. Le mot qui sauve s'écrit en quatre lettres.
:::

### N'écouter que ce qui est raisonnable

La réciproque vaut aussi : nous n'avons aucune raison de croire tout ce que l'on nous raconte. Personne au-dehors ne peut nous apprendre où se trouvent *nos* adresses, ni des adresses privées :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#ip prefix-list ARRIVEES seq 5 deny 192.0.2.0/24 le 32
R-ORVALLE(config)#ip prefix-list ARRIVEES seq 10 deny 10.0.0.0/8 le 32
R-ORVALLE(config)#ip prefix-list ARRIVEES seq 15 permit 0.0.0.0/0 le 24
R-ORVALLE(config)#router bgp 64500
R-ORVALLE(config-router)#neighbor 203.0.113.1 prefix-list ARRIVEES in
R-ORVALLE(config-router)#neighbor 203.0.113.1 maximum-prefix 1000
R-ORVALLE(config-router)#end
```

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#ip prefix-list ARRIVEES seq 5 deny 192.0.2.0/24 le 32
R-SECOURS(config)#ip prefix-list ARRIVEES seq 10 deny 10.0.0.0/8 le 32
R-SECOURS(config)#ip prefix-list ARRIVEES seq 15 permit 0.0.0.0/0 le 24
R-SECOURS(config)#router bgp 64500
R-SECOURS(config-router)#neighbor 198.19.2.1 prefix-list ARRIVEES in
R-SECOURS(config-router)#neighbor 198.19.2.1 maximum-prefix 1000
R-SECOURS(config-router)#end
```

- `deny 192.0.2.0/24 le 32` : ce bloc et tout morceau de ce bloc. `le` signifie « jusqu'à cette longueur » (*less or equal*) ;
- `permit 0.0.0.0/0 le 24` : tout le reste, pourvu que ce ne soit pas plus petit qu'un `/24`. C'est l'usage sur Internet ;
- `maximum-prefix 1000` : au-delà de mille annonces, la session est coupée. Nous en attendons trois. Un opérateur qui nous en envoie mille a fait une erreur, et notre routeur n'a pas à en mourir.

::: info
**Et si un opérateur ment ?** BGP croit ses voisins, et un AS malveillant peut annoncer le bloc d'un autre : c'est un **détournement** (*hijack*). La parade est collective et s'appelle la **RPKI**. Le propriétaire d'un bloc publie une attestation signée : « `192.0.2.0/24` n'est annoncé que par l'AS 64500 ». Les opérateurs sérieux jettent ce qui la contredit. Le jour où vous aurez un vrai bloc, créez cette attestation : cela prend dix minutes sur le site du registre.
:::

### Choisir par où l'on sort

Les deux opérateurs savent joindre la *Gazette*. Le premier est plus rapide, c'est lui que nous voulons. Or `R-SECOURS` ne voit pas les choses ainsi :

```ios
R-SECOURS#show ip route 198.51.100.10
Routing entry for 198.51.100.0/24
  Known via "bgp 64500", distance 20, metric 0
  Tag 64502, type external
  Last update from 198.19.2.1 00:04:10 ago
  Routing Descriptor Blocks:
  * 198.19.2.1, from 198.19.2.1, 00:04:10 ago
      Route metric is 0, traffic share count is 1
      AS Hops 2
      Route tag 64502
```

Il sort par *son* opérateur. C'est logique : à longueur égale, BGP préfère un chemin appris du dehors à un chemin appris d'un collègue.

Le réglage s'appelle la **préférence locale** (*local preference*). C'est une note, 100 par défaut, que tous les routeurs de **notre** AS se partagent, et la plus haute gagne, avant même que l'on compte les AS. Une `route-map` pose cette note sur ce qui arrive :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#route-map PAR-ICI permit 10
R-ORVALLE(config-route-map)#set local-preference 200
R-ORVALLE(config-route-map)#exit
R-ORVALLE(config)#router bgp 64500
R-ORVALLE(config-router)#neighbor 203.0.113.1 route-map PAR-ICI in
R-ORVALLE(config-router)#end
```

```ios
R-ORVALLE#clear ip bgp * soft in
```

```ios
R-SECOURS#show ip bgp
BGP table version is 7, local router ID is 2.2.2.2
Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,
              r RIB-failure, S Stale, m multipath, b backup-path, x best-external
Origin codes: i - IGP, e - EGP, ? - incomplete

   Network          Next Hop            Metric LocPrf Weight Path
*> 192.0.2.0/24     0.0.0.0                  0         32768 i
* i                 10.1.100.2               0    100      0 i
*>i198.18.2.0/24    10.1.100.2               0    200      0 64501 64502 i
*                   198.19.2.1               0             0 64502 i
*>i198.51.100.0/24  10.1.100.2               0    200      0 64501 64510 i
*                   198.19.2.1                             0 64502 64510 i
*>i203.0.113.0/24   10.1.100.2               0    200      0 64501 i
*                   198.19.2.1                             0 64502 64501 i
```

Colonne `LocPrf` : 200 contre rien, c'est-à-dire 100. Le `>` est passé du côté de `10.1.100.2`. Pour décider par où le musée **sort**, une seule ligne sur un seul routeur a suffi.

### Influencer par où l'on entre

Et le chemin inverse, celui des réponses ? Là, nous ne décidons pas : chaque AS choisit selon ses propres notes. Mais on peut rendre un chemin moins séduisant. Puisque le monde préfère les chemins courts, allongeons celui dont nous ne voulons pas, en y répétant notre propre numéro :

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#route-map DETOUR permit 10
R-SECOURS(config-route-map)#set as-path prepend 64500 64500
R-SECOURS(config-route-map)#exit
R-SECOURS(config)#router bgp 64500
R-SECOURS(config-router)#neighbor 198.19.2.1 route-map DETOUR out
R-SECOURS(config-router)#end
```

```ios
R-SECOURS#clear ip bgp * soft out
```

```ios
R-MONDE#show ip bgp 192.0.2.0
BGP routing table entry for 192.0.2.0/24, version 6
Paths: (2 available, best #1, table default)
  Advertised to non peer-group peers:
    198.18.0.2
  64501 64500
    198.18.0.1 from 198.18.0.1 (198.18.0.1)
      Origin IGP, localpref 100, valid, external, best
  64502 64501 64500
    198.18.0.1 from 198.18.0.2 (198.18.0.2)
      Origin IGP, localpref 100, valid, external
```

L'un des deux chemins passait par le second opérateur, avec `64502 64500`. Il a disparu. Le second opérateur a lu `64500 64500 64500`, l'a trouvé long, et a préféré nous joindre **par l'intermédiaire du premier** : `64502 64501 64500`. Le monde entre donc par `R-ORVALLE`, et ce n'est plus un hasard.

::: question
Et pourquoi tenir à ce que l'aller et le retour passent par la même porte ?
:::

À cause du carnet du NAT et de celui du pare-feu. Chaque routeur ne connaît que **ses** conversations. Une réponse qui reviendrait par l'autre porte y trouverait un gardien qui n'a jamais entendu parler de la question. Il la jetterait, avec raison.

| Je veux… | L'outil | Qui décide ? |
|---|---|---|
| choisir ma sortie | `local-preference`, sur ce qui **entre** comme annonces | moi |
| peser sur mon entrée | `as-path prepend`, sur ce qui **sort** comme annonces | les autres |

Remarquez le croisement, qui piège tout le monde la première fois. Les paquets vont à contresens des annonces : pour sortir vers un réseau, il faut d'abord que son annonce soit entrée.

### Exercice

Le second opérateur héberge, dans `198.18.2.0/24`, la sauvegarde des photos du musée. Pour **ce seul réseau**, il est absurde de passer par le premier. Faites sortir ce trafic par `R-SECOURS`, sans rien changer au reste.

::: info
**Correction.** Une note encore plus haute, 300, mais seulement pour ce préfixe :

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#ip prefix-list CHEZ-LE-SECOND seq 5 permit 198.18.2.0/24
R-SECOURS(config)#route-map VOISINS permit 10
R-SECOURS(config-route-map)#match ip address prefix-list CHEZ-LE-SECOND
R-SECOURS(config-route-map)#set local-preference 300
R-SECOURS(config-route-map)#exit
R-SECOURS(config)#route-map VOISINS permit 20
R-SECOURS(config-route-map)#exit
R-SECOURS(config)#router bgp 64500
R-SECOURS(config-router)#neighbor 198.19.2.1 route-map VOISINS in
R-SECOURS(config-router)#end
R-SECOURS#clear ip bgp * soft in
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#end
```

La `route-map` a deux étages. Le 10 ne concerne que le réseau désigné par la liste. Le 20, vide, laisse passer tous les autres sans y toucher. Oubliez-le, et tout ce qui n'est pas cité est **refusé** : le musée perdrait d'un coup les autres routes du second opérateur.

```ios
R-ORVALLE#show ip bgp
BGP table version is 7, local router ID is 1.1.1.1
Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,
              r RIB-failure, S Stale, m multipath, b backup-path, x best-external
Origin codes: i - IGP, e - EGP, ? - incomplete

   Network          Next Hop            Metric LocPrf Weight Path
*> 192.0.2.0/24     0.0.0.0                  0         32768 i
* i                 10.1.100.3               0    100      0 i
*>i198.18.2.0/24    10.1.100.3               0    300      0 64502 i
*                   203.0.113.1                   200      0 64501 64502 i
*> 198.51.100.0/24  203.0.113.1                   200      0 64501 64510 i
*> 203.0.113.0/24   203.0.113.1              0    200      0 64501 i
```

`198.18.2.0` sort par `10.1.100.3` avec la note 300, la *Gazette* continue par le premier opérateur avec la note 200.
:::

### En résumé

- Sans filtre, un routeur BGP répète tout : un client à deux opérateurs devient un lieu de passage.
- `prefix-list … out` : n'annoncer que son bloc. `prefix-list … in` et `maximum-prefix` : ne pas tout croire.
- Après un changement de filtre, `clear ip bgp * soft`. Avec `soft`.
- `local-preference` choisit la sortie ; `as-path prepend` influence l'entrée, sans rien garantir.
- L'aller et le retour par la même porte, tant qu'il y a du NAT ou un pare-feu.
