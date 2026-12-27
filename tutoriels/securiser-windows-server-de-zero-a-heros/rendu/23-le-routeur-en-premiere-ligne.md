## Le routeur en première ligne

Le patron est passé devant la baie. « Et cette boîte-là, avec les trois câbles, elle est sécurisée ? » Silence dans la pièce. Depuis le début du livre, nous n'avons parlé que du serveur. Le routeur, lui, fait passer tout le monde, dans tous les sens, sans rien demander.

Imaginez un immeuble. Nous avons posé une excellente serrure sur la porte de l'appartement 10. La porte de la rue, elle, est grande ouverte, et les autres appartements ont une serrure moyenne. C'est ce que nous allons corriger.

### Ce que le pare-feu Windows ne protège pas

Le pare-feu de `SRV-ARPEGE` protège `SRV-ARPEGE`. Et le reste du cabinet ? Installons-nous chez le pirate et regardons les autres machines :

```console
root@pc-pirate:~# ping -c 1 -W 1 192.168.10.10
PING 192.168.10.10 (192.168.10.10) 56(84) bytes of data.
64 bytes from 192.168.10.10: icmp_seq=1 ttl=127 time=0.038 ms

--- 192.168.10.10 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.038/0.038/0.038/0.000 ms
root@pc-pirate:~# nmap -Pn 192.168.20.20
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-11 12:02 UTC
Nmap scan report for 192.168.20.20
Host is up (0.000024s latency).
Not shown: 998 closed tcp ports (reset)
PORT     STATE SERVICE
22/tcp   open  ssh
1521/tcp open  oracle-tns

Nmap done: 1 IP address (1 host up) scanned in 0.00 seconds
root@pc-pirate:~# nmap -Pn 203.0.113.1
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-11 12:02 UTC
Nmap scan report for _gateway (203.0.113.1)
Host is up (0.0000010s latency).
Not shown: 999 closed tcp ports (reset)
PORT   STATE SERVICE
23/tcp open  telnet
MAC Address: 02:00:00:00:00:03 (Unknown)

Nmap done: 1 IP address (1 host up) scanned in 0.00 seconds
```

Trois mauvaises nouvelles :

- `PC-ADMIN`, le poste qui a toutes les clés, répond au ping depuis Internet ;
- `SRV-SAUVEGARDE` offre son SSH au monde entier, et le port 1521, une base de données dont personne ne nous avait parlé ;
- le routeur lui-même a un port ouvert : 23, Telnet. Une administration à distance **en clair**, mot de passe compris.

::: question
**Pourquoi ne pas installer un pare-feu sur chaque machine ?**

Il en faut un aussi. Mais une imprimante, une caméra ou un vieux boîtier n'en ont pas. Et chaque machine ajoutée demain sera une machine de plus à régler sans se tromper. Le routeur voit passer **tout** ce qui change de réseau : une règle posée là protège d'un coup tout ce qui se trouve derrière.
:::

### Faire connaissance

Double-cliquez sur `R-ARPEGE`. L'invite se termine par `>` : on peut regarder un peu. `enable` ouvre le mode d'administration, et l'invite se termine alors par `#`.

```ios
R-ARPEGE>enable
R-ARPEGE#show ip interface brief
Interface                  IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0         192.168.10.1    YES manual up                    up
GigabitEthernet0/1         192.168.20.1    YES manual up                    up
GigabitEthernet0/2         203.0.113.1     YES manual up                    up
R-ARPEGE#show running-config | include username|secret|access|line|transport
username alice secret 5 $1$5a3bb267$GMxzH3cixF6IBk2wvBsiA1
username bob secret 5 $1$b46a6ab6$mOIfvoax7TqBCSzdcnncZ.
username carl secret 5 $1$9e421dba$7DehpKiTNXGDP3RxcTmwi/
username dave secret 5 $1$d282c41a$cdLE1LSI3zOsXfoyQcdtv/
```

Aucun mot de passe n'a été demandé pour `enable`. Notez-le, nous y reviendrons.

Les trois interfaces d'abord, elles serviront à chaque étape :

| Interface | Regarde vers | Réseau |
|-----------|--------------|--------|
| `GigabitEthernet0/0` | les bureaux | `192.168.10.0` |
| `GigabitEthernet0/1` | les serveurs | `192.168.20.0` |
| `GigabitEthernet0/2` | Internet | `203.0.113.0` |

Et quatre comptes : `alice`, `bob`, `carl` et `dave`. Personne ne porte ces noms au cabinet. L'installateur d'il y a dix ans, peut-être ? Le chapitre 5 nous a appris quoi faire d'un compte sans propriétaire. Chaque chose en son temps : d'abord la porte de la rue.

### Une liste d'accès, comment ça marche

Sur un routeur Cisco, le filtre s'appelle une **liste d'accès**, ou ACL (*Access Control List*). C'est une feuille d'instructions donnée au portier :

- il la lit **de haut en bas**, et s'arrête à la **première ligne** qui correspond ;
- si aucune ligne ne correspond, c'est non. Une ligne invisible, `deny ip any any`, termine toutes les listes ;
- une liste ne fait **rien** tant qu'elle n'est pas accrochée à une interface, dans un sens. `in` : ce qui **entre dans le routeur** par cette interface. `out` : ce qui en **sort**.

Placez-vous dans le routeur pour choisir le sens. Ce qui vient d'Internet **entre** par `GigabitEthernet0/2`. Filtrer en `in`, c'est refuser dès le paillasson, avant même que le routeur cherche où livrer le paquet.

Une ligne s'écrit toujours dans le même ordre : `permit` ou `deny`, le protocole, **d'où**, **vers où**, et parfois un port. Les réseaux s'écrivent avec un masque **à l'envers** : dans `192.168.0.0 0.0.255.255`, un `0` veut dire « doit être identique » et un `255` « peu importe ». `any` désigne tout le monde, et `host` une seule adresse.

::: info
Le pare-feu Windows et le routeur ne raisonnent pas pareil. Sous Windows, l'ordre des règles ne compte pas, et un blocage l'emporte toujours sur une autorisation. Sur le routeur, seul l'**ordre** compte. Retenez cette différence, elle va nous jouer un tour dans dix minutes.
:::

### Première liste : ce qui vient d'Internet

Le cabinet ne publie rien. Aucun site web, aucun service. La liste est donc courte :

```ios
R-ARPEGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ARPEGE(config)#ip access-list extended DEPUIS-INTERNET
R-ARPEGE(config-ext-nacl)#remark Rien n entre sans avoir ete demande
R-ARPEGE(config-ext-nacl)#deny ip 192.168.0.0 0.0.255.255 any log
R-ARPEGE(config-ext-nacl)#permit tcp any 192.168.0.0 0.0.255.255 established
R-ARPEGE(config-ext-nacl)#permit icmp any 192.168.0.0 0.0.255.255 echo-reply
R-ARPEGE(config-ext-nacl)#deny ip any any log
R-ARPEGE(config-ext-nacl)#exit
R-ARPEGE(config)#interface GigabitEthernet0/2
R-ARPEGE(config-if)#ip access-group DEPUIS-INTERNET in
R-ARPEGE(config-if)#end
*Jan 11 12:02:10.084: %SYS-5-CONFIG_I: Configured from console by console
R-ARPEGE#show access-lists DEPUIS-INTERNET
Extended IP access list DEPUIS-INTERNET
    remark Rien n entre sans avoir ete demande
    10 deny ip 192.168.0.0 0.0.255.255 any log
    20 permit tcp any 192.168.0.0 0.0.255.255 established
    30 permit icmp any 192.168.0.0 0.0.255.255 echo-reply
    40 deny ip any any log
```

Ligne par ligne :

- **10** : un paquet qui arrive d'Internet en se disant `192.168.…` ment. Ces adresses n'existent que chez nous. Dehors, l'imposteur ;
- **20** : `established` laisse passer les paquets TCP qui **répondent**. Sans cette ligne, on pourrait poser des questions à Internet, mais jamais entendre la réponse ;
- **30** : la même chose pour le ping ;
- **40** : tout le reste est refusé, et `log` l'écrit au journal. La ligne invisible aurait refusé aussi, mais sans rien dire.

```console
root@pc-pirate:~# ping -c 1 -W 1 192.168.20.10
PING 192.168.20.10 (192.168.20.10) 56(84) bytes of data.
From 203.0.113.1 icmp_seq=1 Packet filtered

--- 192.168.20.10 ping statistics ---
1 packets transmitted, 0 received, +1 errors, 100% packet loss, time 0ms
root@pc-pirate:~# nmap -Pn -p 22,1521 192.168.20.20
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-11 12:02 UTC
Nmap scan report for 192.168.20.20
Host is up (0.0000010s latency).
PORT     STATE    SERVICE
22/tcp   filtered ssh
1521/tcp filtered oracle-tns

Nmap done: 1 IP address (1 host up) scanned in 2.10 seconds
root@pc-pirate:~# nmap -Pn -p 22,23,80 203.0.113.1
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-11 12:02 UTC
Nmap scan report for _gateway (203.0.113.1)
Host is up (0.0000010s latency).
PORT   STATE    SERVICE
22/tcp filtered ssh
23/tcp filtered telnet
80/tcp filtered http
MAC Address: 02:00:00:00:00:03 (Unknown)

Nmap done: 1 IP address (1 host up) scanned in 1.20 seconds
```

`filtered` partout, et le ping reçoit un poli « paquet filtré », signé du routeur. Le routeur s'est protégé lui-même au passage : son Telnet n'est plus visible non plus, car la liste s'applique aussi aux paquets qui lui sont **destinés**.

Il a tout noté :

```ios
R-ARPEGE#show access-lists DEPUIS-INTERNET
Extended IP access list DEPUIS-INTERNET
    remark Rien n entre sans avoir ete demande
    10 deny ip 192.168.0.0 0.0.255.255 any log
    20 permit tcp any 192.168.0.0 0.0.255.255 established
    30 permit icmp any 192.168.0.0 0.0.255.255 echo-reply
    40 deny ip any any log (11 matches)
R-ARPEGE#show logging | include DEPUIS-INTERNET
*Jan 11 12:02:15.084: %SEC-6-IPACCESSLOGDP: list DEPUIS-INTERNET denied icmp 203.0.113.66 -> 192.168.20.10 (8/0), 1 packet
*Jan 11 12:02:15.084: %SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203.0.113.66(44488) -> 192.168.20.20(22), 1 packet
*Jan 11 12:02:15.084: %SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203.0.113.66(44488) -> 192.168.20.20(1521), 1 packet
*Jan 11 12:02:17.084: %SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203.0.113.66(44490) -> 192.168.20.20(22), 1 packet
*Jan 11 12:02:17.084: %SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203.0.113.66(44490) -> 192.168.20.20(1521), 1 packet
*Jan 11 12:02:17.084: %SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203.0.113.66(59965) -> 203.0.113.1(22), 1 packet
*Jan 11 12:02:17.084: %SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203.0.113.66(59965) -> 203.0.113.1(23), 1 packet
*Jan 11 12:02:17.084: %SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203.0.113.66(59965) -> 203.0.113.1(80), 1 packet
*Jan 11 12:02:17.284: %SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203.0.113.66(59967) -> 203.0.113.1(22), 1 packet
*Jan 11 12:02:17.284: %SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203.0.113.66(59967) -> 203.0.113.1(23), 1 packet
*Jan 11 12:02:17.284: %SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203.0.113.66(59967) -> 203.0.113.1(80), 1 packet
```

`(… matches)` compte les paquets arrêtés par chaque ligne. Et chaque ligne du journal donne l'expéditeur, la destination, et entre parenthèses les ports. Quelqu'un frappe à la porte 22 du serveur de sauvegarde : nous le savons maintenant.

Le cabinet, lui, peut-il encore sortir ?

```powershell
PS C:\Users\User> Test-NetConnection 203.0.113.66 -Port 22 -WarningAction SilentlyContinue | Format-List RemoteAddress,TcpTestSucceeded
RemoteAddress    : 203.0.113.66
TcpTestSucceeded : True
```

Oui. `PC-ADMIN` ouvre une connexion **vers** Internet, et la réponse rentre par la ligne 20.

::: warning
`established` n'a pas de mémoire. Le routeur regarde si le paquet **a l'air** d'une réponse, à ses drapeaux TCP, sans vérifier que quelqu'un avait posé la question. Un pirate peut donc fabriquer un paquet qui passe. Il n'ouvrira pas de connexion avec, mais il pourra chatouiller une machine. Voilà pourquoi le pare-feu du serveur garde son poste : deux portiers valent mieux qu'un.
:::

### Deuxième liste : les bureaux

Les menaces ne viennent pas toutes de dehors. Si le poste de Marie attrape un virus, celui-ci sera **dans** le réseau des bureaux. Que doit pouvoir atteindre ce réseau, côté serveurs ? Le chapitre 15 y a répondu : les partages (445), le bureau à distance (3389), et WSUS (8530) pour les mises à jour. Le poste d'administration garde tous les accès, et lui seul peut parler au routeur en SSH.

```ios
R-ARPEGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ARPEGE(config)#ip access-list extended DEPUIS-BUREAUX
R-ARPEGE(config-ext-nacl)#permit ip host 192.168.10.10 192.168.20.0 0.0.0.255
R-ARPEGE(config-ext-nacl)#permit tcp host 192.168.10.10 host 192.168.10.1 eq 22
R-ARPEGE(config-ext-nacl)#deny ip any 192.168.20.0 0.0.0.255 log
R-ARPEGE(config-ext-nacl)#permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 445
R-ARPEGE(config-ext-nacl)#permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 3389
R-ARPEGE(config-ext-nacl)#permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 8530
R-ARPEGE(config-ext-nacl)#permit icmp 192.168.10.0 0.0.0.255 host 192.168.20.10 echo
R-ARPEGE(config-ext-nacl)#exit
R-ARPEGE(config)#interface GigabitEthernet0/0
R-ARPEGE(config-if)#ip access-group DEPUIS-BUREAUX in
R-ARPEGE(config-if)#end
*Jan 11 12:02:17.285: %SYS-5-CONFIG_I: Configured from console by console
```

Tout y est. Marie décroche son téléphone avant même que nous ayons posé le clavier.

```powershell
PS C:\Users\User> 445,3389,8530 | ForEach-Object { Test-NetConnection 192.168.20.10 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
       445            False
      3389            False
      8530            False
```

::: question
**Les trois autorisations sont pourtant écrites. Qu'est-ce qui cloche ?**

Relisez comme le portier : de haut en bas, en vous arrêtant à la première ligne qui correspond. Cherchez avant de lire la suite.
:::

```ios
R-ARPEGE#show access-lists DEPUIS-BUREAUX
Extended IP access list DEPUIS-BUREAUX
    10 permit ip host 192.168.10.10 192.168.20.0 0.0.0.255
    20 permit tcp host 192.168.10.10 host 192.168.10.1 eq 22
    30 deny ip any 192.168.20.0 0.0.0.255 log (6 matches)
    40 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 445
    50 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 3389
    60 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 8530
    70 permit icmp 192.168.10.0 0.0.0.255 host 192.168.20.10 echo
R-ARPEGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ARPEGE(config)#ip access-list extended DEPUIS-BUREAUX
R-ARPEGE(config-ext-nacl)#no 30
R-ARPEGE(config-ext-nacl)#100 deny ip any 192.168.20.0 0.0.0.255 log
R-ARPEGE(config-ext-nacl)#110 permit tcp 192.168.10.0 0.0.0.255 any eq www
R-ARPEGE(config-ext-nacl)#120 permit tcp 192.168.10.0 0.0.0.255 any eq 443
R-ARPEGE(config-ext-nacl)#end
*Jan 11 12:02:17.285: %SYS-5-CONFIG_I: Configured from console by console
R-ARPEGE#show access-lists DEPUIS-BUREAUX
Extended IP access list DEPUIS-BUREAUX
    10 permit ip host 192.168.10.10 192.168.20.0 0.0.0.255
    20 permit tcp host 192.168.10.10 host 192.168.10.1 eq 22
    40 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 445
    50 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 3389
    60 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 8530
    70 permit icmp 192.168.10.0 0.0.0.255 host 192.168.20.10 echo
    100 deny ip any 192.168.20.0 0.0.0.255 log
    110 permit tcp 192.168.10.0 0.0.0.255 any eq www
    120 permit tcp 192.168.10.0 0.0.0.255 any eq 443
```

La ligne 30 refusait **tout** ce qui va vers les serveurs. Les autorisations venaient après : le portier ne les lisait jamais. Le compteur du premier affichage le prouve : des refus sur la ligne 30, et aucun nombre en face des suivantes.

Les numéros vont de dix en dix, et c'est fait exprès. On retire la ligne 30 avec `no 30`, et on la repose en **100**, après les autorisations. Les lignes 110 et 120 permettent ensuite au cabinet de naviguer sur le web. Comme le refus vers les serveurs est placé **avant**, elles n'ouvrent rien de ce côté-là.

```powershell
PS C:\Users\User> 445,3389,8530,5986 | ForEach-Object { Test-NetConnection 192.168.20.10 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
       445             True
      3389             True
      8530             True
      5986            False
PS C:\Users\User> Test-NetConnection 192.168.20.20 -Port 22 -WarningAction SilentlyContinue | Format-List RemoteAddress,TcpTestSucceeded
RemoteAddress    : 192.168.20.20
TcpTestSucceeded : False
```

Partages, bureau à distance et mises à jour fonctionnent. L'administration à distance (5986) et le serveur de sauvegarde restent fermés à Marie, qui n'en a pas besoin. Elle nous a remerciés d'avoir réparé la panne. Nous n'avons pas précisé qui l'avait causée.

::: remember
Du plus précis au plus général. Et après chaque modification, on **essaie** depuis une machine concernée : le routeur ne vous dira jamais qu'une ligne ne sert à rien.
:::

### Troisième liste : les serveurs

Voici la liste que tout le monde oublie. Un serveur reçoit des questions, et il y répond. Pourquoi irait-il se promener sur Internet ?

Le jour où un pirate s'installe sur un serveur, son programme doit **sortir** : recevoir des ordres, envoyer les fichiers volés. Au chapitre 17, c'est bien vers l'extérieur que `clients.csv` s'était échappé.

```ios
R-ARPEGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ARPEGE(config)#ip access-list extended DEPUIS-SERVEURS
R-ARPEGE(config-ext-nacl)#permit tcp 192.168.20.0 0.0.0.255 192.168.10.0 0.0.0.255 established
R-ARPEGE(config-ext-nacl)#permit icmp 192.168.20.0 0.0.0.255 192.168.10.0 0.0.0.255 echo-reply
R-ARPEGE(config-ext-nacl)#permit tcp host 192.168.20.10 any eq 443
R-ARPEGE(config-ext-nacl)#deny ip any any log
R-ARPEGE(config-ext-nacl)#exit
R-ARPEGE(config)#interface GigabitEthernet0/1
R-ARPEGE(config-if)#ip access-group DEPUIS-SERVEURS in
R-ARPEGE(config-if)#end
*Jan 11 12:02:17.286: %SYS-5-CONFIG_I: Configured from console by console
R-ARPEGE#show access-lists DEPUIS-SERVEURS
Extended IP access list DEPUIS-SERVEURS
    10 permit tcp 192.168.20.0 0.0.0.255 192.168.10.0 0.0.0.255 established
    20 permit icmp 192.168.20.0 0.0.0.255 192.168.10.0 0.0.0.255 echo-reply
    30 permit tcp host 192.168.20.10 any eq 443
    40 deny ip any any log
```

Les serveurs peuvent répondre aux bureaux, et c'est tout. Une seule sortie : `SRV-ARPEGE` peut ouvrir des connexions HTTPS (443), pour aller chercher les correctifs et les signatures antivirus.

::: info
Cette porte 443 est un compromis. Le routeur ne sait pas distinguer Microsoft d'un site de pirate : il ne lit que des adresses et des numéros. Les grandes entreprises placent là un **proxy**, qui vérifie aussi le nom des sites visités.
:::

Essayons de nous échapper depuis le serveur :

```powershell
PS C:\Users\Administrator> Test-NetConnection 203.0.113.66 -Port 22 -WarningAction SilentlyContinue | Format-List RemoteAddress,TcpTestSucceeded
RemoteAddress    : 203.0.113.66
TcpTestSucceeded : False
PS C:\Users\Administrator> 22,445 | ForEach-Object { Test-NetConnection 192.168.10.10 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
        22            False
       445            False
PS C:\Users\Administrator> Test-NetConnection 192.168.20.20 -Port 22 -WarningAction SilentlyContinue | Format-List RemoteAddress,TcpTestSucceeded
RemoteAddress    : 192.168.20.20
TcpTestSucceeded : True
```

Ni Internet, ni les postes des bureaux. En revanche, `SRV-SAUVEGARDE` répond toujours. Le routeur n'y est pour rien : les deux serveurs sont sur le **même réseau** et se parlent directement, par le commutateur. Un routeur ne filtre que ce qui le traverse.

```ios
R-ARPEGE#show logging | include DEPUIS-SERVEURS
*Jan 11 12:02:17.286: %SEC-6-IPACCESSLOGDP: list DEPUIS-SERVEURS denied icmp 192.168.20.10 -> 203.0.113.66 (8/0), 1 packet
*Jan 11 12:02:17.286: %SEC-6-IPACCESSLOGP: list DEPUIS-SERVEURS denied tcp 192.168.20.10(49152) -> 203.0.113.66(22), 1 packet
*Jan 11 12:02:17.286: %SEC-6-IPACCESSLOGDP: list DEPUIS-SERVEURS denied icmp 192.168.20.10 -> 192.168.10.10 (8/0), 1 packet
*Jan 11 12:02:17.286: %SEC-6-IPACCESSLOGP: list DEPUIS-SERVEURS denied tcp 192.168.20.10(49153) -> 192.168.10.10(22), 1 packet
*Jan 11 12:02:17.286: %SEC-6-IPACCESSLOGDP: list DEPUIS-SERVEURS denied icmp 192.168.20.10 -> 192.168.10.10 (8/0), 1 packet
*Jan 11 12:02:17.286: %SEC-6-IPACCESSLOGP: list DEPUIS-SERVEURS denied tcp 192.168.20.10(49154) -> 192.168.10.10(445), 1 packet
```

Un serveur qui tente soudain de sortir est l'un des meilleurs signaux d'alarme qui soient. Vous verrez peut-être aussi des lignes vers `192.168.20.1`, port 53 : ce sont des demandes de noms (DNS), adressées à un routeur qui n'a jamais su y répondre. Rien de méchant : juste un réglage oublié que le journal vient de nous montrer.

### Protéger le portier

Reste le routeur lui-même. Qui le contrôle peut effacer nos trois listes en trois secondes. Commençons par les comptes :

```ios
R-ARPEGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ARPEGE(config)#no username alice
R-ARPEGE(config)#no username bob
R-ARPEGE(config)#no username carl
R-ARPEGE(config)#no username dave
R-ARPEGE(config)#enable secret Un-aiguillage-bien-garde-7
R-ARPEGE(config)#username adm-tech privilege 15 secret La-cle-du-local-technique-9
R-ARPEGE(config)#service password-encryption
R-ARPEGE(config)#end
*Jan 11 12:02:17.286: %SYS-5-CONFIG_I: Configured from console by console
R-ARPEGE#show running-config | include username|secret
enable secret 5 $1$24da9369$uMwSzMII7QoVpzMhqqmcp0
username adm-tech privilege 15 secret 5 $1$e5d5921f$Y5378bo19tg9CksZJ6/9a0
```

- les quatre inconnus sont partis ;
- `enable secret` met enfin un mot de passe sur le mode d'administration ;
- `adm-tech` a son compte, avec un mot de passe **différent** de celui de Windows. Privilège 15 : le maximum ;
- `service password-encryption` brouille les mots de passe qui traîneraient en clair dans la configuration. C'est un cache-misère contre les regards par-dessus l'épaule. `secret`, lui, garde une vraie empreinte.

Ensuite, remplaçons Telnet par SSH, et choisissons **qui** peut s'y connecter :

```ios
R-ARPEGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ARPEGE(config)#ip domain-name arpege.lan
R-ARPEGE(config)#crypto key generate rsa modulus 2048
The name for the keys will be: R-ARPEGE.arpege.lan
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
R-ARPEGE(config)#ip ssh version 2
R-ARPEGE(config)#ip ssh server algorithm kex ecdh-sha2-nistp256
R-ARPEGE(config)#ip ssh server algorithm mac hmac-sha2-256 hmac-sha2-512
R-ARPEGE(config)#ip ssh server algorithm hostkey rsa-sha2-512 rsa-sha2-256
R-ARPEGE(config)#ip ssh server algorithm encryption aes256-ctr aes128-ctr
R-ARPEGE(config)#ip access-list standard ADMINISTRATION
R-ARPEGE(config-std-nacl)#permit host 192.168.10.10
R-ARPEGE(config-std-nacl)#deny any log
R-ARPEGE(config-std-nacl)#line vty 0 4
R-ARPEGE(config-line)#login local
R-ARPEGE(config-line)#transport input ssh
R-ARPEGE(config-line)#access-class ADMINISTRATION in
R-ARPEGE(config-line)#exec-timeout 10 0
R-ARPEGE(config-line)#end
*Jan 11 12:02:17.286: %SYS-5-CONFIG_I: Configured from console by console
R-ARPEGE#show ip ssh
SSH Enabled - version 2.0
Authentication timeout: 120 secs; Authentication retries: 3
Minimum expected Diffie Hellman key size : 1024 bits
Hostkey RSA key size is 2048 bits
Hostkey Algorithms:rsa-sha2-512,rsa-sha2-256
Encryption Algorithms:aes256-ctr,aes128-ctr
MAC Algorithms:hmac-sha2-256,hmac-sha2-512
KEX Algorithms:ecdh-sha2-nistp256
```

Le routeur a besoin d'un nom de domaine et d'une paire de clés pour chiffrer. Les quatre lignes `ip ssh server algorithm` écartent les algorithmes d'un autre âge : un client SSH récent refuserait d'ailleurs de s'en servir. Puis `line vty 0 4` désigne les cinq accès à distance du routeur :

- `login local` exige un compte ;
- `transport input ssh` interdit Telnet ;
- `access-class ADMINISTRATION in` n'écoute que `PC-ADMIN` ;
- `exec-timeout 10 0` raccroche après dix minutes de silence.

```powershell
PS C:\Users\User> ssh -o StrictHostKeyChecking=accept-new adm-tech@192.168.10.1 "show clock"
Warning: Permanently added '192.168.10.1' (RSA) to the list of known hosts.
(adm-tech@192.168.10.1) Password:
*12:02:17.287 UTC Mon Jan 11 2027
```

```powershell
PS C:\Users\User> 22,23 | ForEach-Object { Test-NetConnection 192.168.10.1 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
        22            False
        23            False
```

Le technicien entre, chiffré, depuis son poste. Depuis celui de la comptabilité, rien.

### Se taire

Un routeur bavarde beaucoup. Il annonce son modèle et sa version à ses voisins par CDP, il peut servir une page web d'administration, et il explique poliment ses refus. Côté Internet, moins on en dit, mieux on se porte :

```ios
R-ARPEGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ARPEGE(config)#no ip http server
R-ARPEGE(config)#no ip http secure-server
R-ARPEGE(config)#no ip source-route
R-ARPEGE(config)#interface GigabitEthernet0/2
R-ARPEGE(config-if)#no cdp enable
R-ARPEGE(config-if)#no ip proxy-arp
R-ARPEGE(config-if)#no ip unreachables
R-ARPEGE(config-if)#end
*Jan 11 12:02:17.287: %SYS-5-CONFIG_I: Configured from console by console
R-ARPEGE#show running-config interface GigabitEthernet0/2
Building configuration...

Current configuration : 183 bytes
!
interface GigabitEthernet0/2
 description Internet
 ip address 203.0.113.1 255.255.255.0
 ip access-group DEPUIS-INTERNET in
 no ip unreachables
 no ip proxy-arp
 no cdp enable
end
R-ARPEGE#show cdp interface | include GigabitEthernet
GigabitEthernet0/0 is up, line protocol is up
GigabitEthernet0/1 is up, line protocol is up
```

`show cdp interface` ne montre plus l'interface d'Internet. Et avec `no ip unreachables`, le pirate n'a même plus droit à une réponse :

```console
root@pc-pirate:~# ping -c 1 -W 1 192.168.20.10
PING 192.168.20.10 (192.168.20.10) 56(84) bytes of data.

--- 192.168.20.10 ping statistics ---
1 packets transmitted, 0 received, 100% packet loss, time 0ms
root@pc-pirate:~# nc -zv -w 2 203.0.113.1 22
nc: connect to 203.0.113.1 port 22 (tcp) timed out: Operation now in progress
```

Plus de « paquet filtré » : du silence. Ses balayages dureront plus longtemps, et il ne saura pas ce qui l'arrête.

### Enregistrer, deux fois

Sur un routeur, chaque commande agit **tout de suite**, mais elle disparaît à la première coupure de courant. La configuration active s'appelle `running-config`. Celle du prochain démarrage, `startup-config`. Il faut copier l'une vers l'autre :

```ios
R-ARPEGE#write memory
Building configuration...
[OK]
R-ARPEGE#show startup-config | include access-group|access-class
 ip access-group DEPUIS-BUREAUX in
 ip access-group DEPUIS-SERVEURS in
 ip access-group DEPUIS-INTERNET in
 access-class ADMINISTRATION in
```

::: warning
Cet oubli est un classique, et il se paie des mois plus tard : une coupure de courant, et le routeur redémarre sans ses listes. Tout **marche**, et c'est bien le problème : personne ne remarque que la porte est rouverte.
:::

La seconde copie va ailleurs, pour le jour où le routeur tombera en panne :

```powershell
PS C:\Users\User> ssh -o StrictHostKeyChecking=accept-new adm-tech@192.168.10.1 "show running-config" > $HOME\r-arpege.txt
PS C:\Users\User> (Get-Content $HOME\r-arpege.txt | Select-String "access-group").Line
 ip access-group DEPUIS-BUREAUX in
 ip access-group DEPUIS-SERVEURS in
 ip access-group DEPUIS-INTERNET in
```

Ce fichier contient des empreintes de mots de passe et le plan de nos défenses : il se range avec la même prudence que le reste.

### Est-ce que tout marche encore ?

Un rempart qui empêche les gens de travailler ne tient pas une semaine. Refaisons le tour, machine par machine. L'administration :

```powershell
PS C:\Users\User> 22,445,3389,5986,8530 | ForEach-Object { Test-NetConnection 192.168.20.10 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
        22             True
       445             True
      3389             True
      5986             True
      8530             True
PS C:\Users\User> ping -n 1 192.168.20.20
Pinging 192.168.20.20 with 32 bytes of data:
Reply from 192.168.20.20: bytes=32 time<1ms TTL=63

Ping statistics for 192.168.20.20:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

```powershell
PS C:\Users\User> mstsc /v:192.168.20.10
Windows Security
Enter your credentials
User name: adm-tech
Password:
PowerShell 7.6.0
PS C:\Users\adm-tech> hostname
SRV-ARPEGE
PS C:\Users\adm-tech> logoff
```

Le serveur, ses mises à jour et notre contrôle habituel :

```powershell
PS C:\Users\Administrator> Update-MpSignature
PS C:\Users\Administrator> pwsh -File C:\Administration\controle.ps1
Controle du 01/11/2027 12:02:19
Dernier correctif     : KB5073457
Protection active     : True
Age des signatures    : 0 jour(s)
Exclusions            :
Services modifies     :
Ports modifies        :
Regles modifiees      :
Demarrage auto        :
```

`SRV-SAUVEGARDE`, qui doit toujours pouvoir lire le partage :

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'get clients.csv /tmp/clients.csv'
getting file \clients.csv of size 94 as /tmp/clients.csv (940000.0 KiloBytes/sec) (average inf KiloBytes/sec)
```

Et enfin le pirate :

```console
root@pc-pirate:~# nmap -Pn 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-11 12:02 UTC
Nmap scan report for 192.168.20.10
Host is up.
All 1000 scanned ports on 192.168.20.10 are in ignored states.
Not shown: 1000 filtered tcp ports (no-response)

Nmap done: 1 IP address (1 host up) scanned in 201.00 seconds
root@pc-pirate:~# nmap -Pn 192.168.20.20
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-11 12:02 UTC
Nmap scan report for 192.168.20.20
Host is up.
All 1000 scanned ports on 192.168.20.20 are in ignored states.
Not shown: 1000 filtered tcp ports (no-response)

Nmap done: 1 IP address (1 host up) scanned in 201.00 seconds
root@pc-pirate:~# nmap -Pn 203.0.113.1
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-11 12:02 UTC
Nmap scan report for _gateway (203.0.113.1)
Host is up (0.0000010s latency).
All 1000 scanned ports on _gateway (203.0.113.1) are in ignored states.
Not shown: 1000 filtered tcp ports (no-response)
MAC Address: 02:00:00:00:00:03 (Unknown)

Nmap done: 1 IP address (1 host up) scanned in 21.00 seconds
```

Trois machines, trois mille ports, trois fois rien. Voici le tableau à coller dans la baie :

| Depuis | Vers | Autorisé |
|--------|------|----------|
| Internet | le cabinet | les réponses, rien d'autre |
| les bureaux | `SRV-ARPEGE` | partages, bureau à distance, WSUS, ping |
| les bureaux | Internet | web |
| `PC-ADMIN` | les serveurs et le routeur | tout côté serveurs, SSH côté routeur |
| les serveurs | les bureaux | les réponses |
| `SRV-ARPEGE` | Internet | HTTPS, pour les mises à jour |

Le patron repasse. « Alors, la boîte ? » Elle filtre, elle note, et elle ne parle plus aux inconnus. Il paraît que c'est aussi ce qu'il recommande à ses clients.

Mais le routeur et le serveur écrivent maintenant beaucoup de choses, et personne ne les lit. C'est justement le sujet du prochain chapitre.

### À vous de jouer

**1. La ligne qui ne sert à rien.** Sophie vous demande si `PC-COMPTA` pourrait joindre le serveur de sauvegarde en SSH, juste pour un essai. Un collègue ajoute la ligne qu'il faut, à la fin de la liste :

```ios
R-ARPEGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ARPEGE(config)#ip access-list extended DEPUIS-BUREAUX
R-ARPEGE(config-ext-nacl)#130 permit tcp host 192.168.10.20 host 192.168.20.20 eq 22
R-ARPEGE(config-ext-nacl)#end
*Jan 11 12:02:29.846: %SYS-5-CONFIG_I: Configured from console by console
```

Et rien ne change :

```powershell
PS C:\Users\User> Test-NetConnection 192.168.20.20 -Port 22 -WarningAction SilentlyContinue | Format-List RemoteAddress,TcpTestSucceeded
RemoteAddress    : 192.168.20.20
TcpTestSucceeded : False
```

La ligne est pourtant juste : bonne source, bonne destination, bon port. Lisez la liste, trouvez pourquoi, et faites en sorte que l'essai passe. Ensuite, retirez tout.

**2. Qui a dit non ?** Deux essais échouent, l'un depuis `PC-COMPTA`, l'autre depuis `PC-ADMIN` :

```powershell
PS C:\Users\User> 5986 | ForEach-Object { Test-NetConnection 192.168.20.10 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
      5986            False
```

```powershell
PS C:\Users\User> 135 | ForEach-Object { Test-NetConnection 192.168.20.10 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
       135            False
```

Nous avons maintenant **deux** gardes : le routeur et le pare-feu de Windows. Pour chaque essai, lequel des deux a refusé ? Trouvez une preuve, pas une impression.

### Correction

**1. La ligne qui ne sert à rien.**

```ios
R-ARPEGE#show access-lists DEPUIS-BUREAUX
Extended IP access list DEPUIS-BUREAUX
    10 permit ip host 192.168.10.10 192.168.20.0 0.0.0.255 (46 matches)
    20 permit tcp host 192.168.10.10 host 192.168.10.1 eq 22 (62 matches)
    40 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 445 (4 matches)
    50 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 3389 (4 matches)
    60 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 8530 (4 matches)
    70 permit icmp 192.168.10.0 0.0.0.255 host 192.168.20.10 echo (4 matches)
    100 deny ip any 192.168.20.0 0.0.0.255 log (5 matches)
    110 permit tcp 192.168.10.0 0.0.0.255 any eq www
    120 permit tcp 192.168.10.0 0.0.0.255 any eq 443
    130 permit tcp host 192.168.10.20 host 192.168.20.20 eq 22
```

Un routeur lit de haut en bas et s'arrête à la **première** ligne qui correspond. La ligne 100 interdit tout le réseau des serveurs ; elle est lue avant la 130, qui ne le sera jamais. Le compteur le montre : la 100 compte des correspondances, la 130 n'en affiche aucune. Il faut passer devant :

```ios
R-ARPEGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ARPEGE(config)#ip access-list extended DEPUIS-BUREAUX
R-ARPEGE(config-ext-nacl)#no 130
R-ARPEGE(config-ext-nacl)#95 permit tcp host 192.168.10.20 host 192.168.20.20 eq 22
R-ARPEGE(config-ext-nacl)#end
*Jan 11 12:02:29.846: %SYS-5-CONFIG_I: Configured from console by console
```

```powershell
PS C:\Users\User> Test-NetConnection 192.168.20.20 -Port 22 -WarningAction SilentlyContinue | Format-List RemoteAddress,TcpTestSucceeded
RemoteAddress    : 192.168.20.20
TcpTestSucceeded : True
```

Au chapitre 12, l'ordre des règles de Windows ne changeait rien. Ici, il change tout. C'est la différence entre les deux gardes, et la source de bien des soirées perdues.

L'essai est fini, le serveur de sauvegarde retrouve sa tranquillité :

```ios
R-ARPEGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ARPEGE(config)#ip access-list extended DEPUIS-BUREAUX
R-ARPEGE(config-ext-nacl)#no 95
R-ARPEGE(config-ext-nacl)#end
*Jan 11 12:02:29.847: %SYS-5-CONFIG_I: Configured from console by console
R-ARPEGE#show access-lists DEPUIS-BUREAUX
Extended IP access list DEPUIS-BUREAUX
    10 permit ip host 192.168.10.10 192.168.20.0 0.0.0.255 (46 matches)
    20 permit tcp host 192.168.10.10 host 192.168.10.1 eq 22 (62 matches)
    40 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 445 (4 matches)
    50 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 3389 (4 matches)
    60 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 8530 (4 matches)
    70 permit icmp 192.168.10.0 0.0.0.255 host 192.168.20.10 echo (4 matches)
    100 deny ip any 192.168.20.0 0.0.0.255 log (6 matches)
    110 permit tcp 192.168.10.0 0.0.0.255 any eq www
    120 permit tcp 192.168.10.0 0.0.0.255 any eq 443
```

**2. Qui a dit non ?** Chaque garde tient son carnet. Celui du routeur d'abord :

```ios
R-ARPEGE#show logging | include 5986|\(135\)
*Jan 11 12:02:29.846: %SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203.0.113.66(37114) -> 203.0.113.1(5986), 1 packet
*Jan 11 12:02:29.847: %SEC-6-IPACCESSLOGP: list DEPUIS-BUREAUX denied tcp 192.168.10.20(49164) -> 192.168.20.10(5986), 1 packet
```

La première ligne est un vieux souvenir du pirate, venu d'Internet. La seconde nous intéresse : l'essai de `PC-COMPTA` y est, refusé par le routeur : le paquet n'a jamais atteint le serveur. Celui de `PC-ADMIN` n'y est pas, car la première ligne de notre liste laisse passer ce poste vers les serveurs. Cherchons-le chez Windows :

```powershell
PS C:\Users\Administrator> Select-String -Path C:\Windows\System32\LogFiles\Firewall\pfirewall.log -Pattern "192.168.10.10 192.168.20.10 \d+ 135 " | Select-Object -Last 1 -ExpandProperty Line
2027-01-11 12:02:29 DROP TCP 192.168.10.10 192.168.20.10 49168 135 60 S 3259921452 0 65535 - - - RECEIVE
```

`DROP` : c'est le pare-feu de Windows qui a refusé. Du côté du poste, les deux pannes se ressemblent parfaitement ; `TcpTestSucceeded` vaut `False` dans les deux cas. Sans les carnets, vous auriez une chance sur deux de modifier le mauvais appareil, et de passer l'après-midi à vous demander pourquoi rien ne bouge.

::: summary
- Le pare-feu d'une machine ne protège qu'elle. Le routeur filtre **tout ce qui change de réseau**, mais rien de ce qui reste dans le même.
- Une ACL se lit **de haut en bas**, s'arrête à la première ligne qui correspond, et se termine par un refus invisible. Elle n'agit qu'une fois accrochée à une interface, en `in` ou en `out`.
- `established` laisse rentrer les réponses, sans mémoire : il ne remplace pas le pare-feu du serveur.
- Les autorisations précises d'abord, le refus général ensuite. Les numéros de ligne permettent de corriger : `no 30`, puis `100 deny …`.
- On filtre aussi ce qui **sort** des serveurs : c'est par là que partent les fichiers volés.
- Le routeur se protège comme un serveur : comptes nommés, `enable secret`, SSH seul, `access-class`, services inutiles éteints.
- `write memory` après chaque changement, une copie ailleurs, et un essai depuis **chaque** machine.
:::
