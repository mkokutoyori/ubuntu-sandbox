## TP : le samedi noir

« Un secours qu'on n'a pas essayé n'est pas un secours. » Vous l'avez écrit vous-même sur le tableau blanc, et Adèle l'a lu.

Mardi, jour de fermeture. Le musée est vide, et vous avez la permission de tout débrancher. Trois pannes, l'une après l'autre. Pour chacune, avant de taper, **écrivez ce que vous attendez**.

Le point de départ :

```console
root@pc-reseau:~# curl -s -m 5 http://198.51.100.10/
<html><body><h1>Gazette des Musees - edition du jour</h1></body></html>
root@pc-reseau:~# traceroute -n -m 2 198.51.100.10
traceroute to 198.51.100.10 (198.51.100.10), 2 hops max, 60 byte packets
 1  10.1.99.1  0.028 ms  0.028 ms  0.028 ms
 2  10.1.100.2  0.029 ms  0.029 ms  0.029 ms
```

La deuxième étape, `10.1.100.2`, nous dit que le musée sort par `R-ORVALLE`. (La liste `ENTREE-INTERNET` rend muettes les étapes suivantes, c'est pourquoi nous nous arrêtons là.)

### Première panne : elle est chez l'opérateur

C'est la plus sournoise. Notre câble est intact, c'est *derrière* le premier opérateur que tout s'effondre. Sur son routeur :

```ios
R-FAI#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-FAI(config)#interface GigabitEthernet0/2
R-FAI(config-if)#shutdown
*Jan  4 09:19:16.569: %BGP-5-ADJCHANGE: neighbor 198.18.0.2 Down
*Jan  4 09:19:16.569: %BGP-5-ADJCHANGE: neighbor 198.18.0.3 Down
*Jan  4 09:19:16.569: %LINK-5-CHANGED: Interface GigabitEthernet0/2, changed state to administratively down
*Jan  4 09:19:16.569: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/2, changed state to down
R-FAI(config-if)#end
*Jan  4 09:19:16.569: %SYS-5-CONFIG_I: Configured from console by console
```

Chez nous, cinq secondes plus tard :

```ios
R-ORVALLE#show ip interface brief | include 0/0
GigabitEthernet0/0         203.0.113.2     YES manual up                    up
R-ORVALLE#show standby brief
                     P indicates configured to preempt.
                     |
Interface   Grp  Pri P State    Active          Standby         Virtual IP
Gi0/1       1    110 P Active   local           10.1.100.3      10.1.100.6
```

Tout est vert. L'interface est `up`, HSRP ne bronche pas, et le `track` du chapitre 16 ne voit rien : il ne surveille que **notre** bout de câble. Avec la route par défaut d'autrefois, le musée serait en train d'envoyer ses paquets dans un trou. Mais aujourd'hui :

```ios
R-ORVALLE#show ip route 198.51.100.10
Routing entry for 198.51.100.0/24
  Known via "bgp 64500", distance 200, metric 0
  Tag 64502, type internal
  Last update from 10.1.100.3 00:00:05 ago
  Routing Descriptor Blocks:
  * 10.1.100.3, from 10.1.100.3, 00:00:05 ago
      Route metric is 0, traffic share count is 1
      AS Hops 2
      Route tag 64502
```

L'opérateur nous a dit « je ne sais plus aller là », et `R-ORVALLE` a aussitôt pris l'autre chemin, `internal`, par son collègue. Ce que HSRP ne pouvait pas voir, BGP l'a raconté.

Alors, c'est gagné ?

```console
root@pc-reseau:~# curl -s -m 5 http://198.51.100.10/ || echo "pas de reponse"
pas de reponse
```

Non ! L'aller part bien. Et le retour ? Demandons au monde :

```ios
R-MONDE#show ip bgp summary
BGP router identifier 198.18.0.3, local AS number 64510
BGP table version is 6, main routing table version 6
Neighbor        V           AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd
198.18.0.1      4        64501      26      26        4    0    0 00:11:25        3
198.18.0.2      4        64502      29      27        6    0    0 00:11:25        3
R-MONDE#show ip bgp | include Network|192.0.2.0
   Network          Next Hop            Metric LocPrf Weight Path
*> 192.0.2.0/24     198.18.0.1                             0 64501 64500 i
```

`R-MONDE` compte toujours le premier opérateur parmi ses voisins, et lui envoie nos réponses. Entre eux, il y a un commutateur, dont le voyant est resté vert. Il ne peut constater la mort de son voisin que par le **silence**. BGP laisse, par défaut, **180 secondes** de silence avant de conclure.

Comptez trois minutes, le temps d'un café.

```console
root@pc-reseau:~# curl -s -m 5 http://198.51.100.10/
<html><body><h1>Gazette des Musees - edition du jour</h1></body></html>
root@pc-reseau:~# traceroute -n -m 3 198.51.100.10
traceroute to 198.51.100.10 (198.51.100.10), 3 hops max, 60 byte packets
 1  10.1.99.1  0.028 ms  0.028 ms  0.028 ms
 2  10.1.100.2  0.029 ms  0.029 ms  0.029 ms
 3  10.1.100.3  0.030 ms  0.030 ms  0.030 ms
```

Étape 2, `R-ORVALLE` ; étape 3, `R-SECOURS` ; et la *Gazette* répond. Personne n'a touché à rien.

```ios
R-FAI#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-FAI(config)#interface GigabitEthernet0/2
R-FAI(config-if)#no shutdown
*Jan  4 09:22:51.586: %LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to up
*Jan  4 09:22:51.586: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/2, changed state to up
R-FAI(config-if)#end
*Jan  4 09:22:51.586: %SYS-5-CONFIG_I: Configured from console by console
```

::: remember
Une bascule a **deux** sens. L'aller dépend de nous, le retour dépend des autres. On mesure toujours avec une vraie conversation, jamais avec une table de routage.
:::

### Réduire le silence

Les 180 secondes entre les deux opérateurs ne sont pas à nous. Celles entre **nous** et eux, si. Notre câble traverse lui aussi un commutateur, `SW-OPERATEUR` : si la pelleteuse revient, l'opérateur mettra trois minutes à s'apercevoir de notre absence. On raccourcit : un bonjour toutes les 10 secondes, et 30 secondes de silence au plus.

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#router bgp 64500
R-ORVALLE(config-router)#neighbor 203.0.113.1 timers 10 30
R-ORVALLE(config-router)#neighbor 10.1.100.3 timers 10 30
R-ORVALLE(config-router)#end
```

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#router bgp 64500
R-SECOURS(config-router)#neighbor 198.19.2.1 timers 10 30
R-SECOURS(config-router)#neighbor 10.1.100.2 timers 10 30
R-SECOURS(config-router)#end
```

Les deux voisins retiennent la plus petite des deux valeurs, et ils la négocient en ouvrant la session. Il faut donc, cette fois, la rouvrir pour de bon. C'est mardi, profitons-en :

```ios
R-ORVALLE#clear ip bgp *
```

```ios
R-SECOURS#clear ip bgp *
```

Quelques minutes plus tard, deux nombres dans la dernière colonne, les deux voisins sont revenus :

```ios
R-ORVALLE#show ip bgp summary
BGP router identifier 1.1.1.1, local AS number 64500
BGP table version is 15, main routing table version 15
Neighbor        V           AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd
203.0.113.1     4        64501      19      17       11    0    0 00:02:20        3
10.1.100.3      4        64500      18      21       15    0    0 00:02:20        2
```

::: info
On peut descendre bien en dessous de la seconde avec **BFD**, un protocole dont c'est le seul métier : se dire bonjour très vite. Beaucoup d'opérateurs le proposent. Demandez-le à la signature du contrat.
:::

### Deuxième panne : la pelleteuse

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/0
R-ORVALLE(config-if)#shutdown
R-ORVALLE(config-if)#end
```

```console
root@pc-reseau:~# curl -s -m 5 http://198.51.100.10/
<html><body><h1>Gazette des Musees - edition du jour</h1></body></html>
root@pc-reseau:~# traceroute -n -m 2 198.51.100.10
traceroute to 198.51.100.10 (198.51.100.10), 2 hops max, 60 byte packets
 1  10.1.99.1  0.028 ms  0.028 ms  0.028 ms
 2  10.1.100.3  0.029 ms  0.029 ms  0.029 ms
```

Quarante-cinq secondes, et cela répond. Deux mécanismes ont travaillé ensemble. À l'intérieur, le `track` a fait entrer la doublure en scène : l'étape 2 est `10.1.100.3`. À l'extérieur, le monde a changé de chemin :

```ios
R-MONDE#show ip bgp | include Network|192.0.2.0
   Network          Next Hop            Metric LocPrf Weight Path
*> 192.0.2.0/24     198.18.0.2                             0 64502 64500 64500 64500 i
```

Voilà `64502 64500 64500 64500`, le chemin que nous avions rallongé exprès. Il est long, il n'est pas beau, et il est le seul. C'est exactement ce que l'on demande à un secours.

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/0
R-ORVALLE(config-if)#no shutdown
Jan  4 10:27:56.612 CET: %LINK-3-UPDOWN: Interface GigabitEthernet0/0, changed state to up
R-ORVALLE(config-if)#end
```

### Troisième panne : à vous

Cette fois, c'est `R-ORVALLE` qui perd son câble **intérieur**, celui qui va vers `SW-COEUR`.

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/1
R-ORVALLE(config-if)#shutdown
R-ORVALLE(config-if)#end
```

On attend quarante-cinq secondes, sûr de soi :

```console
root@pc-reseau:~# curl -s -m 5 http://198.51.100.10/ || echo "pas de reponse"
pas de reponse
```

Attendez une heure si vous voulez : cela ne reviendra pas.

Votre mission : trouver pourquoi, réparer **sans rebrancher le câble**, et prouver. Posez-vous les questions dans l'ordre. Qui est en scène ? Le paquet sort-il ? Sous quelle adresse ? Et par où revient la réponse ?

À vous. La correction commence juste en dessous.

### Correction

```ios
R-SECOURS#show standby brief
                     P indicates configured to preempt.
                     |
Interface   Grp  Pri P State    Active          Standby         Virtual IP
Gi0/1       1    100 P Active   local           unknown         10.1.100.6
R-SECOURS#show ip route 198.51.100.10
Routing entry for 198.51.100.0/24
  Known via "bgp 64500", distance 20, metric 0
  Tag 64502, type external
  Last update from 198.19.2.1 00:00:25 ago
  Routing Descriptor Blocks:
  * 198.19.2.1, from 198.19.2.1, 00:00:25 ago
      Route metric is 0, traffic share count is 1
      AS Hops 2
      Route tag 64502
R-SECOURS#show ip nat translations
Pro  Inside global          Inside local           Outside local          Outside global
tcp  192.0.2.2:45168        10.1.99.10:45168       198.51.100.10:80       198.51.100.10:80
```

La doublure est en scène, elle a une route vers la *Gazette* par son opérateur, et son carnet de NAT montre bien notre demande, sortie sous le nom de `192.0.2.2`. L'aller est parfait. Suivons la réponse :

```ios
R-MONDE#show ip route 192.0.2.2
Routing entry for 192.0.2.0/24
  Known via "bgp 64510", distance 20, metric 0
  Tag 64501, type external
  Last update from 198.18.0.1 00:03:55 ago
  Routing Descriptor Blocks:
  * 198.18.0.1, from 198.18.0.1, 00:03:55 ago
      Route metric is 0, traffic share count is 1
      AS Hops 2
      Route tag 64501
```

Le monde l'envoie à `198.18.0.1`, le **premier** opérateur, qui la remet à `R-ORVALLE`. Et `R-ORVALLE`, qu'en fait-il ?

```ios
R-ORVALLE#show ip route 192.0.2.2
Routing entry for 192.0.2.0/24
  Known via "static", distance 1, metric 0 (connected)
  Routing Descriptor Blocks:
  * directly connected, via Null0
      Route metric is 0, traffic share count is 1
```

`directly connected, via Null0`. À la poubelle.

Tout s'explique. `R-ORVALLE` a perdu le musée, mais pas son opérateur. Il continue donc de proclamer au monde « `192.0.2.0/24`, c'est chez moi ! », parce que nous lui avons écrit une route vers `Null0` qui, elle, ne tombe jamais en panne. Il attire tout notre courrier, et il le brûle.

C'est l'angle mort du chapitre 16, mais retourné : là-bas, le titulaire gardait la scène alors qu'il avait perdu le dehors. Ici, il garde l'adresse alors qu'il a perdu le dedans.

Le remède est du même bois : n'affirmer « c'est chez moi » que **tant que c'est vrai**. On accroche la route à l'état du câble intérieur, sur les deux routeurs, car la panne peut frapper l'un comme l'autre :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#track 2 interface GigabitEthernet0/1 line-protocol
R-ORVALLE(config-track)#exit
R-ORVALLE(config)#no ip route 192.0.2.0 255.255.255.0 Null0
R-ORVALLE(config)#ip route 192.0.2.0 255.255.255.0 Null0 track 2
R-ORVALLE(config)#end
```

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#track 2 interface GigabitEthernet0/1 line-protocol
R-SECOURS(config-track)#exit
R-SECOURS(config)#no ip route 192.0.2.0 255.255.255.0 Null0
R-SECOURS(config)#ip route 192.0.2.0 255.255.255.0 Null0 track 2
R-SECOURS(config)#end
```

Câble coupé, l'objet 2 est `down`, la route vers `Null0` disparaît, BGP n'a plus rien à annoncer et retire son annonce. Le monde n'a plus qu'un seul chemin :

```console
root@pc-reseau:~# curl -s -m 5 http://198.51.100.10/
<html><body><h1>Gazette des Musees - edition du jour</h1></body></html>
root@pc-reseau:~# traceroute -n -m 2 198.51.100.10
traceroute to 198.51.100.10 (198.51.100.10), 2 hops max, 60 byte packets
 1  10.1.99.1  0.028 ms  0.028 ms  0.028 ms
 2  10.1.100.3  0.029 ms  0.029 ms  0.029 ms
```

On rebranche, on laisse quatre minutes aux routeurs pour se retrouver (un voisin perdu n'est rappelé que toutes les deux minutes), et on vérifie que tout reprend sa place :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/1
R-ORVALLE(config-if)#no shutdown
Jan  4 10:34:06.643 CET: %LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to up
R-ORVALLE(config-if)#end
```

```console
root@pc-reseau:~# curl -s -m 5 http://198.51.100.10/
<html><body><h1>Gazette des Musees - edition du jour</h1></body></html>
root@pc-reseau:~# traceroute -n -m 2 198.51.100.10
traceroute to 198.51.100.10 (198.51.100.10), 2 hops max, 60 byte packets
 1  10.1.99.1  0.028 ms  0.028 ms  0.028 ms
 2  10.1.100.2  0.029 ms  0.029 ms  0.029 ms
```

::: remember
Une annonce est une **promesse** : « envoyez-moi ces paquets, je m'en occupe ». Un routeur qui ne peut plus la tenir doit se taire.
:::

### On relit et on enregistre

```ios
R-ORVALLE#show running-config | section router bgp
router bgp 64500
 bgp router-id 1.1.1.1
 bgp log-neighbor-changes
 network 192.0.2.0
 neighbor 10.1.100.3 remote-as 64500
 neighbor 10.1.100.3 description R-SECOURS
 neighbor 10.1.100.3 next-hop-self
 neighbor 10.1.100.3 timers 10 30
 neighbor 203.0.113.1 remote-as 64501
 neighbor 203.0.113.1 description Premier operateur
 neighbor 203.0.113.1 password 7 08024D40080B015A3F0E0F052422353D36787447524652
 neighbor 203.0.113.1 prefix-list NOS-ADRESSES out
 neighbor 203.0.113.1 prefix-list ARRIVEES in
 neighbor 203.0.113.1 maximum-prefix 1000
 neighbor 203.0.113.1 route-map PAR-ICI in
 neighbor 203.0.113.1 timers 10 30
!
```

Vingt lignes, et chacune a une raison que vous savez dire à voix haute. Le mot de passe n'apparaît pas en clair : c'est `service password-encryption`, du chapitre 4. (Le type 7 se défait en une seconde, souvenez-vous. Il protège d'un regard par-dessus l'épaule, pas d'un fichier volé.)

```ios
R-ORVALLE#write memory
Building configuration...
[OK]
```

```ios
R-SECOURS#write memory
Building configuration...
[OK]
```

### Point de contrôle

Votre laboratoire est maintenant dans l'état de `labs/06-fin-partie-5.json`.

Le samedi suivant, à onze heures, une équipe de la voirie a rouvert le trottoir pour finir le travail. Nour a vendu deux cent douze billets. Elle a appris la coupure le lundi, dans la *Gazette*.

### En résumé

- HSRP voit notre câble ; BGP voit ce qu'il y a derrière. Il faut les deux.
- Une panne franche bascule vite ; un **silence** attend la minuterie, 180 secondes par défaut. `neighbor … timers 10 30` la raccourcit.
- Tester l'aller **et** le retour, avec une vraie conversation.
- Une route vers `Null0` ne meurt jamais : on l'accroche à un `track` pour cesser d'annoncer ce que l'on ne sait plus servir.
