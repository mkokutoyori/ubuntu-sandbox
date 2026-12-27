## La serrure de la galerie : les listes d'accès

Voici la ligne rouge du tableau blanc. Un visiteur doit pouvoir lire la Gazette. Il ne doit pas voir la caisse, ni le bureau d'Adèle, ni vos équipements.

### Une liste, lue de haut en bas

Vous connaissez déjà les listes d'accès : au chapitre 18, l'une d'elles choisissait qui a le droit de sonner à la porte SSH. C'était une liste **standard** : elle ne regarde que l'expéditeur. Il nous faut une liste **étendue**, qui regarde l'expéditeur, le destinataire et le sujet.

Trois lois, et tout le reste en découle :

1. on lit **de haut en bas** ;
2. la **première** règle qui correspond décide, et on arrête de lire ;
3. tout en bas, il y a une règle invisible : `deny ip any any`. **Ce qui n'est pas permis est interdit.**

### Où la poser ?

::: question
Il y a trois commutateurs et trois routeurs. Où met-on la liste ?
:::

Une liste étendue se pose **au plus près de l'expéditeur** : inutile de promener un paquet à travers le musée pour le jeter à l'arrivée. Tout ce qui sort de la galerie passe par la porte de la pièce, `interface Vlan40`, sur `SW-COEUR`. C'est là, à l'entrée (`in`) :

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#ip access-list extended ISOLER-VISITEURS
SW-COEUR(config-ext-nacl)#deny ip 10.1.40.0 0.0.0.255 10.1.10.0 0.0.0.255
SW-COEUR(config-ext-nacl)#deny ip 10.1.40.0 0.0.0.255 10.1.20.0 0.0.0.255
SW-COEUR(config-ext-nacl)#deny ip 10.1.40.0 0.0.0.255 10.1.99.0 0.0.0.255
SW-COEUR(config-ext-nacl)#deny ip 10.1.40.0 0.0.0.255 10.1.50.0 0.0.0.255
SW-COEUR(config-ext-nacl)#permit ip any any
SW-COEUR(config-ext-nacl)#exit
SW-COEUR(config)#interface vlan 40
SW-COEUR(config-if)#ip access-group ISOLER-VISITEURS in
SW-COEUR(config-if)#end
```

```ios
SW-COEUR#show ip access-lists ISOLER-VISITEURS
Extended IP access list ISOLER-VISITEURS
    10 deny ip 10.1.40.0 0.0.0.255 10.1.10.0 0.0.0.255
    20 deny ip 10.1.40.0 0.0.0.255 10.1.20.0 0.0.0.255
    30 deny ip 10.1.40.0 0.0.0.255 10.1.99.0 0.0.0.255
    40 deny ip 10.1.40.0 0.0.0.255 10.1.50.0 0.0.0.255
    50 permit ip any any
```

Le masque est écrit à l'envers, comme pour OSPF au chapitre 14 : `0.0.0.255` veut dire « les trois premiers nombres comptent, le dernier peu importe ». Et la dernière ligne est indispensable : sans elle, la règle invisible couperait aussi Internet.

Vous voyez les numéros, de dix en dix ? Ils permettent de glisser une règle au bon endroit plus tard : `15 deny …` se rangera entre `10` et `20`. Une liste *nommée* se retouche, ligne par ligne.

### Les deux faces de la preuve

Ce qui doit passer :

```console
root@pc-visiteur:~# dhclient eth0 2>/dev/null
root@pc-visiteur:~# ping -c 2 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.
64 bytes from 198.51.100.10: icmp_seq=1 ttl=61 time=0.052 ms
64 bytes from 198.51.100.10: icmp_seq=2 ttl=61 time=0.048 ms

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.048/0.050/0.052/0.002 ms
root@pc-visiteur:~# curl -s -m 3 http://198.51.100.10/ | head -1
<html><body><h1>Gazette des Musees - edition du jour</h1></body></html>
```

Ce qui ne doit pas passer :

```console
root@pc-visiteur:~# ping -c 2 10.1.99.10
PING 10.1.99.10 (10.1.99.10) 56(84) bytes of data.
From 10.1.40.1 icmp_seq=1 Packet filtered
From 10.1.40.1 icmp_seq=2 Packet filtered

--- 10.1.99.10 ping statistics ---
2 packets transmitted, 0 received, +2 errors, 100% packet loss, time 1000ms
root@pc-visiteur:~# ping -c 2 10.1.50.20
PING 10.1.50.20 (10.1.50.20) 56(84) bytes of data.
From 10.1.40.1 icmp_seq=1 Packet filtered
From 10.1.40.1 icmp_seq=2 Packet filtered

--- 10.1.50.20 ping statistics ---
2 packets transmitted, 0 received, +2 errors, 100% packet loss, time 1000ms
```

`Packet filtered`, répond la porte. Et elle compte :

```ios
SW-COEUR#show ip access-lists ISOLER-VISITEURS | include matches
    30 deny ip 10.1.40.0 0.0.0.255 10.1.99.0 0.0.0.255 (2 matches)
    40 deny ip 10.1.40.0 0.0.0.255 10.1.50.0 0.0.0.255 (2 matches)
    50 permit ip any any (8 matches)
```

Chaque règle a son compteur. Une règle dont le compteur reste vide pendant six mois est soit inutile, soit mal écrite. Dans les deux cas, elle mérite une visite.

::: warning
L'ordre est tout. Mettez `permit ip any any` en première ligne, et les quatre refus en dessous ne seront **jamais lus**. La liste a l'air sévère, elle laisse tout passer, et personne ne s'en aperçoit : rien ne tombe en panne.
:::

### Exercice

Regardez maintenant de l'autre côté : Internet. Sur `R-ORVALLE`, écrivez une liste pour ce qui **entre** par `Gi0/0` : seulement les réponses à ce que nous avons demandé. Et une règle contre les menteurs : un paquet qui vient d'Internet et prétend être en `10.x.x.x`.

::: info
**Correction.**

```ios
R-ORVALLE>enable
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#ip access-list extended ENTREE-INTERNET
R-ORVALLE(config-ext-nacl)#permit icmp any any echo-reply
R-ORVALLE(config-ext-nacl)#permit icmp any any unreachable
R-ORVALLE(config-ext-nacl)#permit udp any eq domain any
R-ORVALLE(config-ext-nacl)#permit tcp any any established
R-ORVALLE(config-ext-nacl)#deny ip 10.0.0.0 0.255.255.255 any
R-ORVALLE(config-ext-nacl)#deny ip any any log
R-ORVALLE(config-ext-nacl)#exit
R-ORVALLE(config)#interface GigabitEthernet0/0
R-ORVALLE(config-if)#ip access-group ENTREE-INTERNET in
R-ORVALLE(config-if)#end
```

`established` reconnaît les paquets TCP qui *répondent*. Le ping, lui, se reconnaît à `echo-reply`, et le DNS à son port de départ, `53`. On sort toujours ?

```console
root@pc-reseau:~# ping -c 2 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.
64 bytes from 198.51.100.10: icmp_seq=1 ttl=61 time=0.071 ms
64 bytes from 198.51.100.10: icmp_seq=2 ttl=61 time=0.048 ms

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.048/0.059/0.071/0.011 ms
```

Et si, depuis Internet, quelqu'un se déguise en votre propre poste, `10.1.99.10` ?

```console
root@srv-internet:~# ip addr add 10.1.99.10/32 dev lo
root@srv-internet:~# ping -c 3 -W 1 -I 10.1.99.10 203.0.113.2
PING 203.0.113.2 (203.0.113.2) from 10.1.99.10 : 56(84) bytes of data.

--- 203.0.113.2 ping statistics ---
3 packets transmitted, 0 received, 100% packet loss, time 2000ms
root@srv-internet:~# ip addr del 10.1.99.10/32 dev lo
```

```ios
R-ORVALLE#show ip access-lists ENTREE-INTERNET | include established|deny ip
    40 permit tcp any any established
    50 deny ip 10.0.0.0 0.255.255.255 any (3 matches)
    60 deny ip any any log
```

Trois paquets, trois refus : le déguisement s'arrête à la porte.
:::

Cette liste a pourtant un défaut. `established` ne se **souvient** de rien : elle regarde un drapeau dans le paquet, et un drapeau, cela se peint. Il nous faut un gardien qui ait de la mémoire. C'est le chapitre suivant.

### En résumé

- De haut en bas, la première règle qui correspond décide, et tout le reste est refusé.
- Liste étendue : au plus près de l'expéditeur.
- On prouve ce qui passe **et** ce qui ne passe pas, puis on lit les compteurs.
- Une liste nommée se modifie ligne par ligne, grâce aux numéros.
- Aucun paquet venu d'Internet ne peut honnêtement porter une adresse de chez vous.
