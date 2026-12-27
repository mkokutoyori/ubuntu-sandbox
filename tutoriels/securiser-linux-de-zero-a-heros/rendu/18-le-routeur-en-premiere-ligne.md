## Le routeur Cisco en première ligne

Le serveur de la clinique a maintenant son propre pare-feu. C'est indispensable, mais ce n'est pas suffisant. Pensez à une maison : avoir une bonne serrure sur la porte de chaque chambre ne dispense pas de fermer la porte d'entrée. Toutes les machines de la clinique ne sont pas aussi bien protégées que `SRV-TILLEULS`, et toutes les connexions venues d'Internet passent par un seul endroit : le routeur `R-TILLEULS`. C'est là que nous allons poser une deuxième barrière.

Cette idée porte un nom : la **défense en profondeur**. On empile plusieurs protections indépendantes, pour qu'une erreur dans l'une d'elles ne suffise pas à tout ouvrir.

### Ce qu'Internet voit aujourd'hui

Plaçons-nous du côté de `PC-PIRATE` et regardons ce qu'il voit au-delà du serveur que nous avons protégé :

```console
root@pc-pirate:~# nmap -Pn 192.168.20.20
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-23 16:00 UTC
Nmap scan report for 192.168.20.20
Host is up (0.000024s latency).
Not shown: 999 closed tcp ports (reset)
PORT   STATE SERVICE
22/tcp open  ssh

Nmap done: 1 IP address (1 host up) scanned in 0.00 seconds
root@pc-pirate:~# nmap -Pn -p 22 192.168.10.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-23 16:00 UTC
Nmap scan report for 192.168.10.10
Host is up (0.000036s latency).
PORT   STATE SERVICE
22/tcp open  ssh

Nmap done: 1 IP address (1 host up) scanned in 0.00 seconds
```

Le serveur de sauvegarde, `SRV-SAUVEGARDE`, n'a pas de pare-feu : son port SSH est ouvert à tout Internet. Et le poste de Camille, `PC-ADMIN`, est lui aussi joignable directement. Le routeur relaie tout ce qu'on lui confie, dans un sens comme dans l'autre. Il n'a aucune raison de faire autrement : on ne lui a rien demandé.

Connectons-nous au routeur pour voir ses interfaces. Si vous n'avez jamais manipulé un routeur Cisco, pas d'inquiétude : nous n'utiliserons que quelques commandes, et je les expliquerai une par une. `enable` donne accès aux commandes d'administration, `show` affiche un état sans rien modifier.

```ios
R-TILLEULS#enable
R-TILLEULS#show ip interface brief
Interface                  IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0         192.168.10.1    YES manual up                    up
GigabitEthernet0/1         192.168.20.1    YES manual up                    up
GigabitEthernet0/2         203.0.113.1     YES manual up                    up
R-TILLEULS#show running-config interface GigabitEthernet0/2
Building configuration...

Current configuration : 95 bytes
!
interface GigabitEthernet0/2
 description Internet
 ip address 203.0.113.1 255.255.255.0
end
```

Trois interfaces : `GigabitEthernet0/0` vers les postes, `GigabitEthernet0/1` vers les serveurs, et `GigabitEthernet0/2` vers Internet. C'est sur cette dernière que nous allons travailler. Sa configuration ne contient qu'une description et une adresse : aucun filtre.

### Les listes de contrôle d'accès

Sur un routeur Cisco, le filtrage se fait avec des **listes de contrôle d'accès**, ou ACL (*Access Control Lists*). Le principe vous est familier : une liste de règles lues dans l'ordre, et la première qui correspond décide. Deux différences avec `iptables` méritent votre attention :

- une ACL ne filtre rien tant qu'elle n'est pas **appliquée** à une interface, dans un sens donné (`in` pour ce qui entre dans le routeur par cette interface, `out` pour ce qui en sort) ;
- toute ACL se termine par une règle invisible, `deny ip any any` : ce qui n'est pas explicitement permis est refusé.

Il existe des ACL **standard**, qui ne regardent que l'adresse source, et des ACL **étendues**, qui regardent la source, la destination, le protocole et les ports. Pour filtrer ce qui vient d'Internet, il nous faut une ACL étendue. Nous lui donnons un nom parlant, `DEPUIS-INTERNET`.

Les adresses s'écrivent avec un **masque générique** (*wildcard mask*), l'inverse d'un masque de réseau : un bit à 0 doit correspondre, un bit à 1 peut prendre n'importe quelle valeur. `192.168.0.0 0.0.255.255` désigne donc toutes les adresses qui commencent par `192.168`. Deux raccourcis : `any` (n'importe quelle adresse) et `host 192.168.20.10` (cette adresse et elle seule).

Voici ce que nous voulons laisser entrer depuis Internet, et dans quel ordre :

1. **rien qui prétende venir de chez nous** : un paquet qui arrive d'Internet avec une adresse source en `192.168.x.x` est forcément falsifié, puisque ces adresses n'existent pas sur Internet ;
2. le **Web** vers `SRV-TILLEULS`, et le ping vers lui ;
3. les **réponses** aux connexions ouvertes depuis la clinique : le mot-clé `established` laisse passer les segments TCP qui portent le drapeau ACK ou RST, c'est-à-dire ceux qui ne commencent pas une conversation ;
4. les réponses aux pings envoyés depuis la clinique (`echo-reply`) ;
5. **tout le reste est refusé**, et noté (`log`).

```ios
R-TILLEULS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-TILLEULS(config)#ip access-list extended DEPUIS-INTERNET
R-TILLEULS(config-ext-nacl)#remark Trafic qui arrive d Internet
R-TILLEULS(config-ext-nacl)#deny ip 192.168.0.0 0.0.255.255 any
R-TILLEULS(config-ext-nacl)#permit tcp any host 192.168.20.10 eq www
R-TILLEULS(config-ext-nacl)#permit icmp any host 192.168.20.10 echo
R-TILLEULS(config-ext-nacl)#permit tcp any 192.168.0.0 0.0.255.255 established
R-TILLEULS(config-ext-nacl)#permit icmp any 192.168.0.0 0.0.255.255 echo-reply
R-TILLEULS(config-ext-nacl)#deny ip any any log
R-TILLEULS(config-ext-nacl)#exit
R-TILLEULS(config)#interface GigabitEthernet0/2
R-TILLEULS(config-if)#ip access-group DEPUIS-INTERNET in
R-TILLEULS(config-if)#end
*Dec 23 16:00:37.122: %SYS-5-CONFIG_I: Configured from console by console
R-TILLEULS#show access-lists
Extended IP access list DEPUIS-INTERNET
    remark Trafic qui arrive d Internet
    10 deny ip 192.168.0.0 0.0.255.255 any
    20 permit tcp any host 192.168.20.10 eq www
    30 permit icmp any host 192.168.20.10 echo
    40 permit tcp any 192.168.0.0 0.0.255.255 established
    50 permit icmp any 192.168.0.0 0.0.255.255 echo-reply
    60 deny ip any any log
```

`ip access-group DEPUIS-INTERNET in`, dans l'interface tournée vers Internet, applique la liste à tout ce qui entre par là. Dans l'affichage, le routeur a numéroté les lignes de 10 en 10, ce qui laisse de la place pour en insérer plus tard, et il a gardé le nom `www` : un routeur Cisco affiche le nom des ports qu'il connaît, et le numéro des autres.

::: info
`established` n'est pas un suivi de connexions : le routeur ne se souvient de rien. Il regarde seulement les drapeaux du segment TCP. Un attaquant qui envoie un segment avec le drapeau ACK passera donc cette ligne. Il ne pourra pas ouvrir de connexion pour autant (la machine visée répondra par un RST), mais c'est une différence importante avec le `ctstate ESTABLISHED` d'`iptables`, qui lui se souvient de chaque conversation. C'est l'une des raisons pour lesquelles le pare-feu du serveur reste indispensable.
:::

### Ce qu'Internet voit maintenant

Retour sur `PC-PIRATE` :

```console
root@pc-pirate:~# curl -s -o /dev/null -w "%{http_code}\n" http://192.168.20.10
200
root@pc-pirate:~# ping -c 1 -W 1 192.168.20.20
PING 192.168.20.20 (192.168.20.20) 56(84) bytes of data.
From 203.0.113.1 icmp_seq=1 Packet filtered

--- 192.168.20.20 ping statistics ---
1 packets transmitted, 0 received, +1 errors, 100% packet loss, time 0ms
root@pc-pirate:~# nc -zv -w 2 192.168.20.20 22
nc: connect to 192.168.20.20 port 22 (tcp) failed: No route to host
root@pc-pirate:~# nmap -Pn 192.168.20.20
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-23 16:00 UTC
Nmap scan report for 192.168.20.20
Host is up (0.0000010s latency).
All 1000 scanned ports on 192.168.20.20 are in ignored states.
Not shown: 998 filtered tcp ports (no-response), 2 filtered tcp ports (admin-prohibited)

Nmap done: 1 IP address (1 host up) scanned in 65.10 seconds
```

Le site Web répond toujours (code 200). Le serveur de sauvegarde, lui, a disparu :

- le ping reçoit une réponse du routeur, `Packet filtered` : « paquet filtré » ;
- `nc` échoue avec `No route to host`, pour la même raison ;
- `nmap` ne trouve plus aucun port, ni ouvert ni fermé : les 1000 ports sont « dans des états ignorés », c'est-à-dire filtrés.

Remarquez la différence avec le DROP silencieux de notre serveur : le routeur Cisco **prévient** l'expéditeur, avec un message ICMP « communication administrativement interdite ». C'est son comportement par défaut. Le pirate apprend qu'un filtre existe, mais il ne passe pas.

`nmap` donne deux raisons pour les ports filtrés : la plupart n'ont reçu aucune réponse (`no-response`), quelques-uns ont reçu le message d'interdiction (`admin-prohibited`). Le routeur limite en effet le nombre de messages ICMP qu'il envoie par seconde, pour ne pas être lui-même noyé sous les réponses.

Le routeur compte les paquets que chaque ligne a décidés :

```ios
R-TILLEULS#show access-lists DEPUIS-INTERNET
Extended IP access list DEPUIS-INTERNET
    remark Trafic qui arrive d Internet
    10 deny ip 192.168.0.0 0.0.255.255 any
    20 permit tcp any host 192.168.20.10 eq www (6 matches)
    30 permit icmp any host 192.168.20.10 echo
    40 permit tcp any 192.168.0.0 0.0.255.255 established
    50 permit icmp any 192.168.0.0 0.0.255.255 echo-reply
    60 deny ip any any log (2002 matches)
```

Les quelques connexions Web sont passées par la ligne 20, et les milliers de tentatives de `nmap` sont tombées sur la ligne 60.

Et la clinique, peut-elle encore parler à Internet ? Depuis le serveur de sauvegarde :

```console
root@srv-sauvegarde:~# ping -c 1 -W 1 203.0.113.66
PING 203.0.113.66 (203.0.113.66) 56(84) bytes of data.
64 bytes from 203.0.113.66: icmp_seq=1 ttl=63 time=0.037 ms

--- 203.0.113.66 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.037/0.037/0.037/0.000 ms
root@srv-sauvegarde:~# nc -zv -w 2 203.0.113.66 22
Connection to 203.0.113.66 22 port [tcp/ssh] succeeded!
```

Oui : le ping revient grâce à la ligne `echo-reply`, et la connexion TCP aboutit grâce à `established`. Le filtre ne gêne que ce qui **arrive** d'Internet sans y avoir été invité.

### Protéger le routeur lui-même

Un routeur est une machine comme une autre : il s'administre, et il faut donc le protéger. Pour l'instant, il n'a ni mot de passe ni accès à distance. Configurons un accès SSH réservé au réseau de l'administration :

- `enable secret` protège le mode privilégié par un mot de passe, conservé sous forme d'empreinte ;
- `username admin privilege 15 secret …` crée un compte local ;
- `crypto key generate rsa modulus 2048` crée la clé d'hôte du serveur SSH du routeur ;
- `ip ssh version 2` interdit la vieille version 1 du protocole ;
- l'ACL standard `ADMINISTRATION` désigne le réseau des postes d'administration ;
- dans `line vty 0 4` (les cinq « lignes virtuelles » par lesquelles on se connecte à distance), `login local` demande un compte local, `transport input ssh` refuse Telnet, et `access-class ADMINISTRATION in` n'accepte que les connexions venues des adresses permises par l'ACL.

```ios
R-TILLEULS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-TILLEULS(config)#enable secret Tilleuls-Routeur-2024
R-TILLEULS(config)#username admin privilege 15 secret Camille-Admin-2024
R-TILLEULS(config)#crypto key generate rsa modulus 2048
The name for the keys will be: R-TILLEULS.tilleuls.lan
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
R-TILLEULS(config)#ip ssh version 2
R-TILLEULS(config)#ip access-list standard ADMINISTRATION
R-TILLEULS(config-std-nacl)#permit 192.168.10.0 0.0.0.255
R-TILLEULS(config-std-nacl)#exit
R-TILLEULS(config)#line vty 0 4
R-TILLEULS(config-line)#login local
R-TILLEULS(config-line)#transport input ssh
R-TILLEULS(config-line)#access-class ADMINISTRATION in
R-TILLEULS(config-line)#end
*Dec 23 16:00:39.523: %SYS-5-CONFIG_I: Configured from console by console
R-TILLEULS#show ip ssh
SSH Enabled - version 2.0
Authentication timeout: 120 secs; Authentication retries: 3
Minimum expected Diffie Hellman key size : 1024 bits
Hostkey RSA key size is 2048 bits
Hostkey Algorithms:x509v3-ssh-rsa,ssh-rsa
Encryption Algorithms:aes128-ctr,aes192-ctr,aes256-ctr,aes128-cbc,3des-cbc,aes192-cbc,aes256-cbc
MAC Algorithms:hmac-sha1,hmac-sha1-96
KEX Algorithms:diffie-hellman-group-exchange-sha1,diffie-hellman-group14-sha1
```

Essayons depuis le poste de Camille :

```console
user@pc-admin:~$ ssh admin@192.168.10.1 "show clock"
Unable to negotiate with 192.168.10.1 port 22: no matching key exchange method found. Their offer: diffie-hellman-group-exchange-sha1,diffie-hellman-group14-sha1
```

Refusé, et pas par le routeur : c'est le client SSH de `PC-ADMIN` qui ne veut pas de ce que le routeur propose. La ligne `KEX Algorithms` de `show ip ssh` l'explique : les deux méthodes d'échange de clés qu'offre le routeur reposent sur SHA-1, une fonction de hachage cassée, qu'OpenSSH n'accepte plus par défaut. Les lignes `MAC Algorithms` montrent le même problème pour le contrôle d'intégrité.

::: warning
Sur Internet, vous trouverez souvent la « solution » qui consiste à réautoriser ces vieux algorithmes côté client (`-o KexAlgorithms=+diffie-hellman-group14-sha1`). C'est le monde à l'envers : on affaiblit le poste d'administration pour ménager un équipement mal réglé. La bonne réponse est de régler le routeur.
:::

Demandons au routeur de n'offrir que des algorithmes modernes : l'échange de clés sur courbe elliptique `ecdh-sha2-nistp256`, l'intégrité `hmac-sha2`, des signatures RSA avec SHA-2 et le chiffrement AES en mode compteur. Puis enregistrons la configuration avec `write memory`, sans quoi elle serait perdue au prochain redémarrage :

```ios
R-TILLEULS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-TILLEULS(config)#ip ssh server algorithm kex ecdh-sha2-nistp256
R-TILLEULS(config)#ip ssh server algorithm mac hmac-sha2-256 hmac-sha2-512
R-TILLEULS(config)#ip ssh server algorithm hostkey rsa-sha2-512 rsa-sha2-256
R-TILLEULS(config)#ip ssh server algorithm encryption aes256-ctr aes128-ctr
R-TILLEULS(config)#end
*Dec 23 16:00:39.524: %SYS-5-CONFIG_I: Configured from console by console
R-TILLEULS#show ip ssh
SSH Enabled - version 2.0
Authentication timeout: 120 secs; Authentication retries: 3
Minimum expected Diffie Hellman key size : 1024 bits
Hostkey RSA key size is 2048 bits
Hostkey Algorithms:rsa-sha2-512,rsa-sha2-256
Encryption Algorithms:aes256-ctr,aes128-ctr
MAC Algorithms:hmac-sha2-256,hmac-sha2-512
KEX Algorithms:ecdh-sha2-nistp256
R-TILLEULS#write memory
Building configuration...
[OK]
```

Nouvel essai :

```console
user@pc-admin:~$ ssh admin@192.168.10.1 "show clock"
(admin@192.168.10.1) Password:
*16:00:39.525 UTC Wed Dec 23 2026
```

Camille s'est connectée et a lancé `show clock` à distance, avec son mot de passe. Vérifions que l'ACL `ADMINISTRATION` a bien travaillé, et que la configuration des lignes est en place :

```ios
R-TILLEULS#show access-lists ADMINISTRATION
Standard IP access list ADMINISTRATION
    10 permit 192.168.10.0, wildcard bits 0.0.0.255 (4 matches)
R-TILLEULS#show running-config | include access-class|transport input
 access-class ADMINISTRATION in
 transport input ssh
```

Enfin, depuis Internet, le port SSH du routeur ne répond même pas : l'ACL `DEPUIS-INTERNET` s'applique aussi aux paquets destinés au routeur lui-même.

```console
root@pc-pirate:~# nc -zv -w 2 203.0.113.1 22
nc: connect to 203.0.113.1 port 22 (tcp) failed: No route to host
```

### En résumé

- La **défense en profondeur** empile des protections indépendantes : le routeur filtre pour tout le réseau, chaque serveur filtre pour lui-même.
- Une **ACL** est une liste lue dans l'ordre, terminée par un `deny ip any any` invisible ; elle n'agit qu'une fois **appliquée** à une interface avec `ip access-group … in` ou `out`.
- Les ACL **étendues** filtrent sur la source, la destination, le protocole et les ports ; les adresses s'écrivent avec un **masque générique** (`0.0.255.255`), ou `any` et `host`.
- On refuse d'abord les adresses **falsifiées**, on autorise les services publiés, puis les réponses (`established`, `echo-reply`).
- `established` lit des drapeaux TCP, sans mémoire : ce n'est pas le suivi de connexions d'`iptables`.
- Un routeur Cisco refuse en le disant (ICMP « administrativement interdit ») : `Packet filtered` pour `ping`, `No route to host` pour une connexion TCP.
- Le routeur se protège lui-même : `enable secret`, comptes locaux, SSH seul (`transport input ssh`), réservé à l'administration (`access-class`), avec des algorithmes modernes (`ip ssh server algorithm`), et `write memory` pour tout garder.
