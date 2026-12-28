## La corde de rappel : sauvegarder et revenir en arrière

Il y a deux sortes d'administrateurs réseau : ceux qui se sont déjà coupés de l'équipement qu'ils configuraient à distance, et ceux à qui cela va arriver.

Ce chapitre s'adresse aux deux.

### Garder des copies, sans y penser

`write memory` n'enregistre qu'**une** version, et écrase la précédente. Demandons au routeur de garder une copie à chaque fois :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#archive
R-ORVALLE(config-archive)#path flash:orvalle
R-ORVALLE(config-archive)#maximum 5
R-ORVALLE(config-archive)#write-memory
R-ORVALLE(config-archive)#exit
R-ORVALLE(config)#end
```

```ios
R-ORVALLE#write memory
Building configuration...
[OK]
R-ORVALLE#show archive
The maximum archive configurations allowed is 5.
There are currently 1 archive configuration saved.
 The next archive file will be named flash:orvalle-2
 Archive #  Name
   1        flash:orvalle-1 <- Most Recent
```

`write-memory`, avec un trait d'union, veut dire « à chaque enregistrement » ; `maximum 5` garde les cinq dernières.

### Qu'est-ce qui a changé ?

Imaginons que Basile soit repassé. (Il jure que non.)

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/2
R-ORVALLE(config-if)#description Prise libre
R-ORVALLE(config-if)#ip ospf cost 500
R-ORVALLE(config-if)#exit
R-ORVALLE(config)#ip route 198.51.100.0 255.255.255.0 10.0.0.2
R-ORVALLE(config)#end
```

Plus rien ne va, et tout a l'air normal. Au lieu de relire deux cents lignes, on demande la **différence** :

```ios
R-ORVALLE#show archive config differences flash:orvalle-1 system:running-config
!Contextual Config Diffs:
interface GigabitEthernet0/2
- description Fibre des Reserves - ne pas toucher
interface GigabitEthernet0/2
+ description Prise libre
interface GigabitEthernet0/2
+ ip ospf cost 500
+ip route 198.51.100.0 255.255.255.0 10.0.0.2
```

`-` ce qui a disparu, `+` ce qui est apparu. C'est une des commandes les plus utiles de ce livre : la question « qu'est-ce qui a changé ? » résout la moitié des pannes.

Et pour revenir en arrière :

```ios
R-ORVALLE#configure replace flash:orvalle-1 force
Total number of passes: 1
Rollback Done
```

```ios
R-ORVALLE#show running-config interface GigabitEthernet0/2
Building configuration...

Current configuration : 121 bytes
!
interface GigabitEthernet0/2
 description Fibre des Reserves - ne pas toucher
 ip address 10.0.0.1 255.255.255.252
end
R-ORVALLE#show ip route static
[... 12 lignes omises ...]
S*    0.0.0.0/0 [1/0] via 203.0.113.1
      10.0.0.0/8 is variably subnetted, 6 subnets, 5 masks
S        10.1.0.0/16 [1/0] via 10.1.100.1
```

La description, le coût, la fausse route : tout est rentré dans l'ordre, sans redémarrer.

::: warning
`configure replace` **remplace**. À ne pas confondre avec `copy flash:orvalle-1 running-config`, qui **ajoute** : ce qui a été écrit en trop resterait en place. C'est l'une des confusions les plus coûteuses du métier.
:::

### Une copie hors de la maison

Une sauvegarde rangée dans l'appareil brûle avec lui. On l'emporte, par SSH :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#ip scp server enable
R-ORVALLE(config)#end
```

```console
root@pc-reseau:~# mkdir -p sauvegardes
root@pc-reseau:~# scp -O 10.1.100.2:running-config sauvegardes/r-orvalle.cfg
(adminreseau@10.1.100.2) Password:
running-config                               100% 3555     3.5KB/s   00:00
```

```console
root@pc-reseau:~# ls -l sauvegardes
total 4
-rw-r--r-- 1 root root 3555 Jan  4 08:37 r-orvalle.cfg
root@pc-reseau:~# grep hostname sauvegardes/r-orvalle.cfg
hostname R-ORVALLE
```

::: remember
Une sauvegarde de configuration contient des secrets, des adresses et le plan du réseau : c'est un document **confidentiel**. On la range où peu de gens vont, et on vérifie de temps en temps qu'elle se relit. Une sauvegarde jamais relue n'est qu'un espoir.
:::

### Travailler sans filet, avec une corde

Vous devez modifier l'interface par laquelle vous êtes connecté. Si vous vous trompez, vous coupez la branche où vous êtes assis. La parade est vieille comme IOS :

```ios
R-ORVALLE#reload in 5
Reload scheduled in 5 minutes by console
Reload reason: Reload Command
```

« Si je ne dis rien d'ici cinq minutes, redémarre. » Et comme je n'ai **rien enregistré**, il redémarrera dans l'état d'avant. Maintenant, l'erreur :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/1
R-ORVALLE(config-if)#shutdown
R-ORVALLE(config-if)#end
```

```console
root@pc-reseau:~# ping -c 2 10.1.100.2
PING 10.1.100.2 (10.1.100.2) 56(84) bytes of data.
From 10.1.99.1 icmp_seq=1 Destination Host Unreachable
From 10.1.99.1 icmp_seq=2 Destination Host Unreachable

--- 10.1.100.2 ping statistics ---
2 packets transmitted, 0 received, +2 errors, 100% packet loss, time 1000ms
```

Plus personne. À trente kilomètres de là, vous seriez en train de chercher vos clés de voiture. Au lieu de cela, vous allez vous faire un café.

```console
root@pc-reseau:~# ping -c 2 10.1.100.2
PING 10.1.100.2 (10.1.100.2) 56(84) bytes of data.
64 bytes from 10.1.100.2: icmp_seq=1 ttl=254 time=0.043 ms
64 bytes from 10.1.100.2: icmp_seq=2 ttl=254 time=0.043 ms

--- 10.1.100.2 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.043/0.043/0.043/0.000 ms
```

```ios
R-ORVALLE>enable
R-ORVALLE#show version | include uptime|returned
R-ORVALLE uptime is 2 minutes
System returned to ROM by reload at 09:42:00 CET Mon Jan 4 2027
R-ORVALLE#show running-config interface GigabitEthernet0/1
Building configuration...

Current configuration : 218 bytes
!
interface GigabitEthernet0/1
 description Reseau du musee
 ip address 10.1.100.2 255.255.255.248
 standby 1 ip 10.1.100.6
 standby 1 priority 110
 standby 1 preempt
 standby 1 track 1 decrement 20
 ip nat inside
end
```

`returned to ROM by reload` : le routeur s'est relevé tout seul, et l'interface est ouverte. Votre SSH fonctionne :

```console
root@pc-reseau:~# ssh 10.1.100.2 show clock
(adminreseau@10.1.100.2) Password:
*09:44:02.077 CET Mon Jan 4 2027
```

::: question
A-t-on perdu quelque chose ?
:::

Oui : tout ce qui n'était pas enregistré. Par exemple, l'autorisation de copie par SSH que nous venions de donner. On la remet, et cette fois on enregistre :

```ios
R-ORVALLE#show running-config | include scp
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#ip scp server enable
R-ORVALLE(config)#end
R-ORVALLE#write memory
Building configuration...
[OK]
```

::: remember
La corde de rappel, dans l'ordre : `write memory`, `reload in 10`, la modification risquée, une vérification, puis `reload cancel`, et enfin `write memory`. **Ne jamais enregistrer avant d'avoir annulé le minuteur** : on graverait l'erreur dans la pierre.
:::

```ios
R-ORVALLE#reload in 5
Reload scheduled in 5 minutes by console
Reload reason: Reload Command
R-ORVALLE#show reload
Reload scheduled in 5 minutes by console
Reload reason: Reload Command
R-ORVALLE#reload cancel
***
*** --- SHUTDOWN ABORTED ---
***
R-ORVALLE#show reload
No reload is scheduled.
```

::: warning
L'erreur symétrique existe : tout s'est bien passé, on est content, on part déjeuner… et on a oublié `reload cancel`. Le routeur redémarre à 12 h 10, en plein service. Mettez une alarme à votre téléphone en même temps que le minuteur.
:::

### Exercice

Activez l'archivage sur `SW-ACCUEIL`, enregistrez, et rapatriez sa configuration sur votre poste à côté de celle du routeur.

::: info
**Correction.**

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#archive
SW-ACCUEIL(config-archive)#path flash:accueil
SW-ACCUEIL(config-archive)#maximum 5
SW-ACCUEIL(config-archive)#write-memory
SW-ACCUEIL(config-archive)#exit
SW-ACCUEIL(config)#ip scp server enable
SW-ACCUEIL(config)#end
```

```ios
SW-ACCUEIL#write memory
Building configuration...
[OK]
SW-ACCUEIL#show archive
The maximum archive configurations allowed is 5.
There are currently 1 archive configuration saved.
 The next archive file will be named flash:accueil-2
 Archive #  Name
   1        flash:accueil-1 <- Most Recent
```

```console
root@pc-reseau:~# scp -O 10.1.99.3:running-config sauvegardes/sw-accueil.cfg
(adminreseau@10.1.99.3) Password:
running-config                               100% 3843     3.8KB/s   00:00
root@pc-reseau:~# grep hostname sauvegardes/*.cfg
sauvegardes/r-orvalle.cfg:hostname R-ORVALLE
sauvegardes/sw-accueil.cfg:hostname SW-ACCUEIL
```

Deux fichiers de texte. Rangez-les dans un outil de gestion de versions comme Git, automatisez la copie chaque nuit, et vous aurez l'histoire complète de votre réseau, ligne par ligne.
:::

### En résumé

- `archive` garde les versions précédentes ; `show archive config differences` dit ce qui a changé.
- `configure replace` revient en arrière ; `copy … running-config` ne fait qu'ajouter.
- Une copie hors de l'équipement, protégée, et relue.
- `reload in` avant un geste risqué, `reload cancel` après l'avoir vérifié, `write memory` en dernier.
