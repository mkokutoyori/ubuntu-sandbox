# Partie 4 : Le pare-feu {.part}

::: part-intro
Les comptes sont en ordre, la porte SSH est blindée. Mais SSH n'est pas la seule porte du serveur : chaque service qui écoute sur le réseau en est une, et certaines ne devraient pas être visibles depuis Internet. Dans cette partie, nous allons apprendre à décider, paquet par paquet, qui a le droit de frapper à quelle porte. Nous commencerons par comprendre comment Linux filtre le trafic, puis nous écrirons nos règles à la main avec `iptables`, avant de découvrir UFW, l'outil qui rend tout cela plus simple. Nous placerons enfin une première ligne de défense sur le routeur Cisco de la clinique, et un TP verrouillera le tout.
:::

## Comprendre le filtrage

Revenons à notre immeuble du chapitre 1. Jusqu'ici, nous avons changé les serrures (les mots de passe), distribué des badges (les clés SSH) et posté un gardien devant l'entrée principale (Fail2ban). Mais un immeuble a d'autres portes : l'entrée de service, le garage, la porte de la cave. Si l'une d'elles reste ouverte, les serrures de l'entrée principale ne servent pas à grand-chose.

Un serveur, c'est pareil. Chaque programme qui attend des connexions sur le réseau ouvre une porte, qu'on appelle un **port**. Le pare-feu est le concierge qui se tient devant toutes ces portes à la fois : il regarde chaque visiteur, et décide de le laisser passer ou non, selon une liste de consignes.

Dans ce chapitre, nous n'allons encore rien bloquer. Nous allons d'abord faire l'inventaire des portes, regarder le serveur avec les yeux d'un pirate, puis comprendre comment Linux s'y prend pour filtrer. Comprendre avant de bloquer : c'est encore et toujours notre devise.

### L'inventaire des portes

Une porte, sur le réseau, c'est un **numéro de port** associé à un protocole de transport : **TCP** pour les échanges où l'on établit d'abord une connexion (SSH, le Web, les e-mails), **UDP** pour les messages envoyés sans connexion préalable (l'heure avec NTP, les requêtes DNS). Le port 22 en TCP, c'est SSH ; le port 80 en TCP, c'est le Web ; le port 123 en UDP, c'est NTP.

Nous avons croisé la commande `ss` au chapitre 4. Demandons-lui cette fois la liste complète : `-t` pour TCP, `-u` pour UDP, `-l` pour les ports en écoute, `-n` pour afficher les numéros plutôt que les noms, et `-p` pour savoir quel programme se cache derrière chaque port :

```console
root@srv-tilleuls:/srv/dossiers# ss -tulnp
Netid   State    Recv-Q   Send-Q     Local Address:Port     Peer Address:Port   Process
udp     UNCONN   0        0                0.0.0.0:123           0.0.0.0:*       users:(("chronyd",pid=48,fd=3))
udp     UNCONN   0        0              127.0.0.1:323           0.0.0.0:*       users:(("chronyd",pid=48,fd=4))
udp     UNCONN   0        0          127.0.0.53%lo:53            0.0.0.0:*       users:(("systemd-resolve",pid=52,fd=3))
udp     UNCONN   0        0                0.0.0.0:5355          0.0.0.0:*       users:(("systemd-resolve",pid=52,fd=5))
udp     UNCONN   0        0                   [::]:5355             [::]:*       users:(("systemd-resolve",pid=52,fd=6))
tcp     LISTEN   0        4096       127.0.0.53%lo:53            0.0.0.0:*       users:(("systemd-resolve",pid=52,fd=4))
tcp     LISTEN   0        32               0.0.0.0:21            0.0.0.0:*       users:(("vsftpd",pid=64,fd=3))
tcp     LISTEN   0        511              0.0.0.0:80            0.0.0.0:*       users:(("nginx",pid=123,fd=3),("nginx",pid=122,fd=3),("nginx",pid=121,fd=3))
tcp     LISTEN   0        128              0.0.0.0:22            0.0.0.0:*       users:(("sshd",pid=46,fd=4))
tcp     LISTEN   0        128                 [::]:22               [::]:*       users:(("sshd",pid=46,fd=5))
```

Lisons ce tableau ligne par ligne. La colonne `Local Address:Port` est la plus importante : elle dit **sur quelle adresse** et **sur quel port** le programme attend.

- `chronyd` écoute en UDP sur `0.0.0.0:123` : c'est le serveur de temps, ouvert sur toutes les adresses de la machine. Il écoute aussi sur `127.0.0.1:323`, mais seulement sur l'adresse de **bouclage** (*loopback*), celle qui ne sort jamais de la machine : c'est le canal par lequel la commande `chronyc` lui parle.
- `systemd-resolve` écoute sur `127.0.0.53:53`, encore une adresse de bouclage : c'est le petit résolveur DNS local de la machine, invisible depuis le réseau. Mais il écoute aussi en UDP sur `0.0.0.0:5355` et `[::]:5355`, sur toutes les adresses cette fois : c'est **LLMNR**, un protocole qui permet aux machines d'un même réseau local de se trouver par leur nom sans serveur DNS. Pratique sur un réseau domestique, inutile sur un serveur, et nous le couperons dans la partie 5.
- `vsftpd` écoute en TCP sur `0.0.0.0:21` : un serveur **FTP**, le vieux protocole de transfert de fichiers.
- `nginx` écoute en TCP sur `0.0.0.0:80` : le serveur Web, qui affiche le portail de la clinique.
- `sshd` écoute en TCP sur `0.0.0.0:22` et `[::]:22` : notre porte blindée, en IPv4 et en IPv6.

::: info
`0.0.0.0` ne désigne pas une machine : c'est une façon de dire « toutes les adresses IPv4 que je possède ». Un service qui écoute sur `0.0.0.0` répond donc sur l'adresse de la carte réseau, celle que tout le monde peut joindre. À l'inverse, un service qui écoute sur `127.0.0.1` (ou `127.0.0.53`) n'est joignable que depuis la machine elle-même. C'est la toute première protection, et la plus solide : une porte qui n'existe pas côté rue ne peut pas être forcée.
:::

::: question
Un serveur FTP sur le serveur de la clinique ? Qui s'en sert ?
:::

Excellente question, et c'est exactement celle qu'il faut se poser devant chaque ligne de ce tableau. Le prestataire qui a installé la machine y a laissé `vsftpd`, « au cas où ». Personne ne s'en sert, et le FTP transmet les mots de passe en clair. Nous le désinstallerons dans la partie 5, consacrée aux services. En attendant, le pare-feu devra l'empêcher d'être joint depuis l'extérieur.

### Le point de vue du pirate

`ss` montre les portes vues **de l'intérieur**. Le pirate, lui, ne voit pas l'intérieur : il frappe aux portes depuis la rue, une à une, et note celles qui répondent. C'est ce qu'on appelle un **scan de ports**, et l'outil de référence s'appelle `nmap`.

Mettons-nous à la place de notre pirate, sur `PC-PIRATE`, et lançons un scan du serveur. Sans autre option, `nmap` essaie les 1000 ports TCP les plus courants :

```console
root@pc-pirate:~# nmap 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-23 23:33 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000024s latency).
Not shown: 997 closed tcp ports (reset)
PORT   STATE SERVICE
21/tcp open  ftp
22/tcp open  ssh
80/tcp open  http

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
```

Le verdict tient en trois lignes : les ports 21 (`ftp`), 22 (`ssh`) et 80 (`http`) sont `open`, ouverts. Le pirate sait désormais exactement par où entrer. La ligne `Not shown: 997 closed tcp ports (reset)` est tout aussi instructive : les 997 autres ports sont `closed`, fermés, et `nmap` le sait parce que le serveur le lui a **dit** (`reset`).

Car c'est ainsi que fonctionne TCP. Pour ouvrir une connexion, le client envoie un premier paquet, marqué **SYN** (« synchronisons-nous »). Trois réponses sont possibles :

- un service écoute sur ce port : le serveur répond **SYN-ACK** (« d'accord, synchronisons-nous »), et le port est `open` ;
- aucun service n'écoute : le noyau répond poliment **RST** (*reset*, « il n'y a personne ici »), et le port est `closed` ;
- personne ne répond du tout : le paquet s'est perdu, ou quelqu'un l'a jeté en chemin. `nmap` classe alors le port `filtered`, filtré.

Vous pouvez faire l'expérience à la main avec `nc` (*netcat*), le couteau suisse du réseau. L'option `-z` lui demande de seulement tester la connexion, sans rien envoyer, et `-v` de raconter ce qu'il fait. Essayons un port ouvert, puis un port où rien n'écoute :

```console
root@pc-pirate:~# nc -zv 192.168.20.10 21
Connection to 192.168.20.10 21 port [tcp/ftp] succeeded!
root@pc-pirate:~# nc -zv 192.168.20.10 9999
nc: connect to 192.168.20.10 port 9999 (tcp) failed: Connection refused
```

Sur le port 21, la connexion réussit (`succeeded!`) : `vsftpd` a répondu. Sur le port 9999, `Connection refused` : c'est le RST du noyau, la porte est fermée et le serveur le dit.

UDP est plus capricieux. Comme il n'y a pas de connexion, un service UDP qui reçoit une requête qu'il ne comprend pas peut très bien ne rien répondre du tout. Scannons trois ports UDP classiques, 53 (DNS), 123 (NTP) et 161 (SNMP, la supervision) :

```console
root@pc-pirate:~# nmap -sU -p 53,123,161 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-23 23:33 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000033s latency).
PORT    STATE         SERVICE
53/udp  closed        domain
123/udp open|filtered ntp
161/udp closed        snmp

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
```

Les ports 53 et 161 sont `closed` : le noyau a répondu par un message ICMP *port unreachable*, l'équivalent UDP du RST. Le port 123 est `open|filtered` : `nmap` n'a reçu aucune réponse, et ne peut pas savoir si `chronyd` a ignoré sa requête ou si un pare-feu l'a jetée. Retenez cette ambiguïté : elle explique pourquoi les scans UDP sont si lents et si peu fiables, et pourquoi on n'oublie jamais UDP en écrivant ses règles.

::: warning
Ne scannez **jamais** une machine qui ne vous appartient pas, ou pour laquelle vous n'avez pas une autorisation écrite. En France, l'article 323-1 du Code pénal que nous avons affiché dans notre bannière au chapitre 12 s'applique aussi à celui qui frappe aux portes. Dans notre laboratoire, toutes les machines sont à nous : profitons-en.
:::

### Le concierge du noyau : netfilter

Pour l'instant, il n'y a aucun concierge devant les portes du serveur : tout paquet qui arrive est remis au programme qui écoute, ou reçoit un RST si personne n'écoute. Le concierge existe pourtant déjà : il est intégré au **noyau** Linux, et il s'appelle **netfilter**.

netfilter est un ensemble de points de contrôle placés sur le chemin de chaque paquet à l'intérieur du noyau. À chaque point de contrôle, le noyau consulte une liste de règles et décide du sort du paquet. Ces listes de règles s'appellent des **chaînes** (*chains*), et pour le filtrage, il y en a trois qui nous intéressent :

- **INPUT** : les paquets qui arrivent **pour** la machine elle-même (une connexion SSH vers le serveur, une requête Web) ;
- **OUTPUT** : les paquets que la machine **envoie** (le serveur qui interroge un serveur de temps, qui télécharge une mise à jour) ;
- **FORWARD** : les paquets qui **traversent** la machine, quand elle sert de routeur entre deux réseaux. Notre serveur n'est pas un routeur : cette chaîne ne verra rien passer.

<figure><img src="figures/chaines-netfilter.svg" alt="Le trajet d'un paquet à travers les chaînes de filtrage"/><figcaption>Le trajet d'un paquet à travers les chaînes de filtrage</figcaption></figure>

Chaque chaîne est une liste de règles examinées **dans l'ordre**, de haut en bas. Une règle dit deux choses : à quels paquets elle s'applique (« les paquets TCP à destination du port 22 », « les paquets venant du réseau 192.168.10.0/24 ») et ce qu'il faut en faire, sa **cible** (*target*). Les trois cibles de base sont :

- **ACCEPT** : le paquet passe ;
- **DROP** : le paquet est jeté, sans un mot. L'expéditeur ne reçoit rien, et finit par abandonner ;
- **REJECT** : le paquet est jeté, mais l'expéditeur est prévenu (par un RST ou un message ICMP), comme si la porte était fermée.

Dès qu'une règle correspond au paquet, sa cible est appliquée, et l'examen s'arrête là. Et si aucune règle ne correspond ? Le paquet subit alors la **politique** de la chaîne (*policy*), son comportement par défaut, qui vaut ACCEPT ou DROP.

::: question
Et comment je parle à netfilter, moi ?
:::

Par une commande, `iptables`, qui écrit les règles dans le noyau et les relit. Demandons-lui de nous montrer les règles actuelles. L'option `-L` les liste (*list*), `-n` affiche les adresses et les ports en chiffres, et `-v` ajoute des compteurs :

```console
root@srv-tilleuls:/srv/dossiers# iptables -L -n -v
Chain INPUT (policy ACCEPT 3862 packets, 222K bytes)
 pkts bytes target     prot opt in     out     source               destination
  160 19063 f2b-sshd   tcp  --  *      *       0.0.0.0/0            0.0.0.0/0            multiport dports 22

Chain FORWARD (policy ACCEPT 0 packets, 0 bytes)
 pkts bytes target     prot opt in     out     source               destination

Chain OUTPUT (policy ACCEPT 3852 packets, 223K bytes)
 pkts bytes target     prot opt in     out     source               destination

Chain f2b-sshd (1 references)
 pkts bytes target     prot opt in     out     source               destination
  155 18795 RETURN     all  --  *      *       0.0.0.0/0            0.0.0.0/0
```

Les trois chaînes `INPUT`, `FORWARD` et `OUTPUT` sont là, chacune avec sa politique entre parenthèses : `policy ACCEPT`. Autrement dit, tout ce qui n'est pas explicitement interdit est permis, et comme rien n'est interdit… tout est permis.

Une seule règle existe déjà, dans la chaîne INPUT, et vous la connaissez sans le savoir : elle envoie les paquets à destination du port 22 vers une chaîne nommée `f2b-sshd`. C'est **Fail2ban** ! Au chapitre 13, quand il a banni l'adresse du pirate, c'est dans cette chaîne qu'il a écrit sa règle de rejet. Fail2ban n'est qu'un programme qui écrit des règles netfilter à notre place. Une chaîne créée par l'utilisateur, comme `f2b-sshd`, n'a pas de politique : quand on arrive au bout sans qu'aucune règle ne corresponde, on revient dans la chaîne appelante, à la règle suivante. C'est le rôle du `RETURN` explicite que Fail2ban a placé à la fin.

Les compteurs `pkts` et `bytes` disent combien de paquets, et combien d'octets, chaque règle a vus passer, et la politique a les siens dans l'en-tête de la chaîne. Ce sont de précieux outils de diagnostic : une règle dont le compteur reste à zéro est une règle qui ne sert à rien, ou qui est mal placée.

### Un concierge qui a de la mémoire

Imaginez un concierge un peu simplet, qui laisse sortir les livreurs mais ne laisse entrer personne. Un livreur sort chercher un colis au camion… et ne peut plus revenir. Un pare-feu qui ne regarde que les paquets un par un a exactement ce problème : quand le serveur se connecte à un serveur de mises à jour, la réponse arrive dans la chaîne INPUT, et si INPUT interdit tout ce qui n'est pas SSH ou le Web, la réponse est jetée.

netfilter n'est heureusement pas simplet : il a de la **mémoire**. Un module du noyau, le **suivi de connexions** (*connection tracking*, ou *conntrack*), note chaque échange qui traverse la machine. Quand un paquet arrive, conntrack sait dire s'il ouvre une nouvelle connexion (`NEW`), s'il appartient à une connexion déjà établie (`ESTABLISHED`), ou s'il est lié à une connexion existante sans en faire partie (`RELATED`, comme un message d'erreur ICMP qui concerne une connexion en cours). On dit que le filtrage est **à états** (*stateful*).

On peut consulter la mémoire du concierge avec la commande `conntrack` :

```console
root@srv-tilleuls:/srv/dossiers# conntrack -L -p tcp --dport 21
tcp      6 6 CLOSE src=203.0.113.66 dst=192.168.20.10 sport=48752 dport=21 src=192.168.20.10 dst=203.0.113.66 sport=21 dport=48752 mark=0 use=1
tcp      6 119 TIME_WAIT src=203.0.113.66 dst=192.168.20.10 sport=52110 dport=21 src=192.168.20.10 dst=203.0.113.66 sport=21 dport=52110 [ASSURED] mark=0 use=1
conntrack v1.4.7 (conntrack-tools): 2 flow entries have been shown.
```

Chaque ligne est une connexion que le noyau suit : le protocole (`tcp`), le temps qu'il lui reste à vivre dans la table en secondes, son état TCP, puis les adresses et les ports dans les deux sens. On y retrouve, par exemple, les connexions que le scan de `nmap` vient d'ouvrir et de fermer. La mention `[ASSURED]` signifie que le noyau a vu passer du trafic dans les deux sens : c'est une vraie conversation.

Grâce à cette mémoire, nous pourrons écrire une règle très simple : « laisse entrer tout ce qui fait partie d'une conversation déjà commencée ». Nous n'aurons ensuite qu'à décider quelles **nouvelles** conversations nous acceptons.

### Tout interdire, puis autoriser

Il existe deux façons d'écrire une liste de consignes pour un concierge :

1. tout laisser entrer, sauf une liste de personnes interdites (une **liste noire**) ;
2. tout interdire, sauf une liste de personnes autorisées (une **liste blanche**).

La première semble plus simple, mais elle a un défaut rédhibitoire : il faut connaître à l'avance tous les dangers. Le jour où un prestataire installe un nouveau service sans prévenir, il est immédiatement exposé. La seconde demande un peu plus de travail au départ, mais elle est sûre par construction : ce qu'on n'a pas autorisé explicitement est refusé, y compris ce dont on ignore l'existence.

En sécurité, la règle d'or est la seconde : **tout interdire par défaut, puis autoriser au cas par cas**. Pour netfilter, cela veut dire une politique DROP sur la chaîne INPUT, et des règles ACCEPT pour chaque service que l'on veut réellement offrir.

Pour notre clinique, faisons la liste. Le serveur doit :

- répondre au **Web** (port 80) pour tout le monde, puisque le portail de la clinique est public ;
- accepter **SSH** (port 22), mais seulement depuis le réseau de l'administration, `192.168.10.0/24` ;
- répondre au **ping**, pour qu'on puisse vérifier qu'il est en vie ;
- laisser entrer les **réponses** aux connexions qu'il ouvre lui-même ;
- et tout le reste doit rester dehors, FTP compris.

::: warning
Le piège classique, que chaque administrateur a fait au moins une fois : passer la politique INPUT à DROP **avant** d'avoir autorisé SSH. La commande s'exécute, la connexion SSH par laquelle vous l'avez tapée est coupée net, et il ne vous reste plus qu'à aller voir le serveur en personne… ou à appeler l'hébergeur. Dans le chapitre suivant, nous écrirons toujours les autorisations d'abord, et la politique en dernier.
:::

### En résumé

- Chaque service qui écoute sur le réseau ouvre un **port**. `ss -tulnp` les liste de l'intérieur ; un service qui n'écoute que sur `127.0.0.1` est invisible depuis le réseau.
- Un pirate découvre les ports ouverts par un **scan** (`nmap`) : `open` quand un service répond, `closed` quand le noyau répond qu'il n'y a personne, `filtered` quand rien ne répond.
- Le pare-feu de Linux s'appelle **netfilter**, et fait partie du noyau. On lui parle avec `iptables`.
- Les règles sont rangées en **chaînes** (INPUT, OUTPUT, FORWARD), examinées dans l'ordre ; la première règle qui correspond décide (**ACCEPT**, **DROP** ou **REJECT**), et la **politique** de la chaîne s'applique quand aucune ne correspond.
- Grâce au **suivi de connexions**, netfilter sait si un paquet ouvre une conversation ou appartient à une conversation déjà établie.
- La règle d'or : **tout interdire par défaut**, puis autoriser au cas par cas, et toujours autoriser SSH avant de fermer la porte.
