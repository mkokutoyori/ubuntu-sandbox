## Protéger le protecteur

Un château dont le gardien dort debout n'est pas un château. Nos filtres surveillent ce qui **traverse** le routeur. Qui surveille ce qui lui est **adressé** ?

### Éteindre ce qui ne sert pas

Chaque service allumé est une porte. On fait la liste, et l'on ferme :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#no ip http server
R-ORVALLE(config)#no ip http secure-server
R-ORVALLE(config)#no cdp run
R-ORVALLE(config)#no service pad
R-ORVALLE(config)#no ip source-route
R-ORVALLE(config)#service tcp-keepalives-in
R-ORVALLE(config)#service tcp-keepalives-out
R-ORVALLE(config)#login block-for 60 attempts 4 within 30
R-ORVALLE(config)#login quiet-mode access-class ADMINISTRATEURS
R-ORVALLE(config)#login on-failure log
R-ORVALLE(config)#login delay 2
R-ORVALLE(config)#end
```

- le site web d'administration : nous avons SSH ;
- CDP : utile entre nos équipements, mais du côté de l'opérateur, ce routeur n'a personne à qui se présenter ;
- `ip source-route` : une vieille option qui laisse l'expéditeur choisir lui-même la route de son paquet. Non merci ;
- `tcp-keepalives` : les connexions mortes sont fermées, au lieu d'occuper une ligne virtuelle.

Les quatre dernières lignes méritent mieux qu'une puce.

### La patience a des limites

Quelqu'un essaie des mots de passe, l'un après l'autre. Un programme en essaie mille à la minute. `login block-for 60 attempts 4 within 30` lui répond : *plus de quatre échecs en trente secondes, et je ferme la porte pendant une minute*.

```ios
R-ORVALLE#show login
A login delay of 2 seconds is applied.
Quiet-Mode access list ADMINISTRATEURS is applied.

Router enabled to watch for login Attacks.
If more than 4 login failures occur in 30 seconds
or less, logins will be disabled for 60 seconds.

Router presently in Normal-Mode.
Current Watch Window
    Time remaining: 0 seconds
    Login failures for current window: 0
Total login failures: 0
```

Essayons, depuis le seul endroit d'où l'on puisse encore sonner, votre propre poste, avec un mauvais mot de passe :

```console
root@pc-reseau:~# for i in 1 2 3 4 5; do ssh 10.1.100.2 exit 2>&1 | tail -1; done
adminreseau@10.1.100.2: Permission denied (publickey,keyboard-interactive,password).
adminreseau@10.1.100.2: Permission denied (publickey,keyboard-interactive,password).
adminreseau@10.1.100.2: Permission denied (publickey,keyboard-interactive,password).
adminreseau@10.1.100.2: Permission denied (publickey,keyboard-interactive,password).
adminreseau@10.1.100.2: Permission denied (publickey,keyboard-interactive,password).
```

```ios
R-ORVALLE#show login
A login delay of 2 seconds is applied.
Quiet-Mode access list ADMINISTRATEURS is applied.

Router presently in Quiet-Mode.
Will remain in Quiet-Mode for 60 more secs.
Permitted List: ADMINISTRATEURS
```

`Quiet-Mode` : le routeur se tait. Mais…

::: question
Et moi ? Si quelqu'un s'amuse à échouer exprès, je suis enfermé dehors ?
:::

C'est à cela que sert `quiet-mode access-class` : pendant le silence, la liste `ADMINISTRATEURS` garde le droit d'entrer. Sans elle, un attaquant pourrait vous interdire votre propre routeur, sans connaître un seul mot de passe.

```console
root@pc-reseau:~# ssh 10.1.100.2 show clock
(adminreseau@10.1.100.2) Password:
*10:05:58.246 CET Mon Jan 4 2027
```

### D'où viens-tu vraiment ?

Au chapitre 31, une règle jetait les paquets d'Internet déguisés en `10.x.x.x`. **uRPF** généralise l'idée, sans liste à tenir à jour. Pour chaque paquet reçu, le routeur se demande : *si je devais répondre à cet expéditeur, est-ce que je répondrais par ici ?* Sinon, l'expéditeur ment.

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/0
R-ORVALLE(config-if)#ip verify unicast source reachable-via rx allow-default
R-ORVALLE(config-if)#end
```

```ios
R-ORVALLE#show ip interface GigabitEthernet0/0 | include verif
  IP verify source reachable-via RX, allow default
   0 verification drops
   0 suppressed verification drops
```

::: error
Du côté d'Internet, `allow-default` est indispensable. Pour les adresses du monde entier, notre seule route est la route par défaut ; sans ce mot, uRPF la juge insuffisante, et **toutes** les réponses d'Internet sont jetées. Une protection parfaite : plus rien n'entre.
:::

### Le cerveau du routeur

Un routeur est très rapide pour *transmettre*, car il a des circuits pour cela. Mais pour *répondre*, à un ping par exemple, il réfléchit avec son processeur, le même qui calcule les routes. Un visiteur désœuvré l'occupe :

```console
root@pc-visiteur:~# dhclient eth0 2>/dev/null
root@pc-visiteur:~# ping -q -s 1000 -c 30 -i 0.2 10.1.100.2
PING 10.1.100.2 (10.1.100.2) 1000(1028) bytes of data.

--- 10.1.100.2 ping statistics ---
30 packets transmitted, 30 received, 0% packet loss, time 5800ms
rtt min/avg/max/mdev = 0.355/0.355/0.355/0.000 ms
```

Trente gros pings, trente réponses. Et s'il y en avait trente mille ? Le **CoPP**, *Control Plane Policing*, met un débit maximal sur ce qui s'adresse au routeur lui-même :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#access-list 150 permit icmp any any
R-ORVALLE(config)#class-map match-all PINGS
R-ORVALLE(config-cmap)#match access-group 150
R-ORVALLE(config-cmap)#exit
R-ORVALLE(config)#policy-map PROTEGER-CPU
R-ORVALLE(config-pmap)#class PINGS
R-ORVALLE(config-pmap-c)#police 8000 conform-action transmit exceed-action drop
R-ORVALLE(config-pmap-c)#exit
R-ORVALLE(config-pmap)#exit
R-ORVALLE(config)#control-plane
R-ORVALLE(config-cp)#service-policy input PROTEGER-CPU
R-ORVALLE(config-cp)#end
```

Vous reconnaissez la recette du pare-feu : une classe, une politique. Seul l'endroit change : `control-plane`, le cerveau. Même visiteur, même commande :

```console
root@pc-visiteur:~# ping -q -s 1000 -c 30 -i 0.2 10.1.100.2
PING 10.1.100.2 (10.1.100.2) 1000(1028) bytes of data.

--- 10.1.100.2 ping statistics ---
30 packets transmitted, 7 received, 76.6667% packet loss, time 5800ms
rtt min/avg/max/mdev = 0.355/0.355/0.355/0.000 ms
```

```ios
R-ORVALLE#show policy-map control-plane
 Control Plane

  Service-policy input: PROTEGER-CPU

    Class-map: PINGS (match-all)
      police 8000 conform-action transmit exceed-action drop
        conformed 7 packets, 7196 bytes
        exceeded 23 packets, 23644 bytes
```

Le nécessaire passe, l'excès est jeté. Et quand le calme revient, vous pouvez toujours prendre des nouvelles :

```console
root@pc-reseau:~# ping -c 3 10.1.100.2
PING 10.1.100.2 (10.1.100.2) 56(84) bytes of data.
64 bytes from 10.1.100.2: icmp_seq=1 ttl=254 time=0.043 ms
64 bytes from 10.1.100.2: icmp_seq=2 ttl=254 time=0.043 ms
64 bytes from 10.1.100.2: icmp_seq=3 ttl=254 time=0.043 ms

--- 10.1.100.2 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.043/0.043/0.043/0.000 ms
```

::: warning
On commence doucement, avec le ping, et on **mesure**. Un plafond trop bas posé sur OSPF ou sur SSH ferait à votre réseau ce que l'attaquant n'avait pas réussi.
:::

### Exercice

Vous êtes l'attaquant. Votre cible a `login block-for`, mais **pas** `quiet-mode access-class`. Écrivez votre plan en une phrase. Que voit l'administrateur ?

::: info
**Correction.** « J'échoue cinq fois, toutes les minutes. » Je n'ai rien deviné, je ne suis pas entré, et plus personne n'entre. L'administrateur voit un routeur qui marche et une porte SSH qui se ferme au nez. Le remède d'urgence, c'est la console ; le vrai remède, c'est la ligne manquante. Une protection peut toujours devenir une arme : demandez-vous **qui** peut la déclencher.
:::

### En résumé

- Un service inutile s'éteint.
- `login block-for` décourage les devineurs ; `quiet-mode access-class` vous garde une entrée.
- uRPF jette les paquets dont l'expéditeur ne peut pas venir de là. Côté Internet, avec `allow-default`.
- CoPP plafonne ce qui s'adresse au routeur lui-même, et ses compteurs disent ce qui a été jeté.
