## Le laboratoire de la clinique

Assez parlé, place à la pratique ! Dans ce chapitre, nous allons ouvrir le laboratoire qui nous accompagnera pendant tout le cours, faire le tour du propriétaire et vérifier que tout le monde se parle. Pas encore de sécurité ici : c'est un chapitre d'installation, comme quand on déballe un meuble en kit et qu'on vérifie qu'il ne manque aucune vis avant de commencer le montage.

Prenez le temps de le faire sérieusement. Un laboratoire mal installé, c'est la certitude de passer plus tard une heure à chercher pourquoi votre pare-feu bloque tout… alors que le câble n'était tout simplement pas branché.

### Ouvrir le laboratoire

Le laboratoire de départ est fourni avec ce cours, dans le dossier `labs`, sous le nom `00-clinique.json`. C'est un fichier de topologie : il décrit les machines, leurs câbles et leur configuration. Pour l'ouvrir :

1. lancez Ubuntu Sandbox dans votre navigateur ;
2. cliquez sur le bouton **Import** de la barre d'outils ;
3. choisissez le fichier `00-clinique.json`.

Huit équipements apparaissent sur le plan de travail, reliés par sept câbles. Si vous voyez moins de huit machines, ou si une fenêtre d'avertissement s'est ouverte pendant l'import, ne continuez pas : téléchargez de nouveau le fichier, il a sans doute été abîmé en route.

::: info
Le simulateur ne sauvegarde pas tout seul ce que vous faites. Si vous voulez reprendre plus tard là où vous en êtes, utilisez le bouton **Export** pour enregistrer votre travail dans un fichier, que vous rouvrirez ensuite avec **Import**. Et si vous avez tout cassé (ça arrivera, en sécurité on finit toujours par s'enfermer dehors au moins une fois), pas de panique : réimportez `00-clinique.json` et vous repartez d'un réseau tout neuf. Au début de chaque partie, je vous indiquerai aussi un fichier qui contient le laboratoire tel qu'il doit être à ce moment du cours.
:::

### Le plan du réseau

Voici le réseau de la clinique tel que vous venez de l'ouvrir :

| Équipement | Type | Rôle | Adresse |
|------------|------|------|---------|
| `R-TILLEULS` | routeur Cisco | relie les postes, les serveurs et Internet | `192.168.10.1`, `192.168.20.1` et `203.0.113.1` |
| `SW-POSTES` | commutateur Cisco | réseau des postes de travail | `192.168.10.2` |
| `SW-SERVEURS` | commutateur Cisco | réseau des serveurs | `192.168.20.2` |
| `PC-ADMIN` | poste Linux (Ubuntu) | **votre** poste d'administrateur | `192.168.10.10` |
| `PC-ACCUEIL` | poste Windows 11 | le poste de l'accueil | `192.168.10.20` |
| `SRV-TILLEULS` | serveur Linux (Ubuntu) | **le** serveur de la clinique, celui que nous allons sécuriser | `192.168.20.10` |
| `SRV-SAUVEGARDE` | serveur Linux (Ubuntu) | le futur serveur de sauvegarde | `192.168.20.20` |
| `PC-PIRATE` | poste Linux | l'attaquant, quelque part sur Internet | `203.0.113.66` |

Le réseau est découpé en trois morceaux, trois **sous-réseaux** :

- celui des **postes**, `192.168.10.0/24`, où se trouvent votre poste et celui de l'accueil ;
- celui des **serveurs**, `192.168.20.0/24`, où vivent les deux serveurs Linux ;
- et un petit morceau d'**Internet**, `203.0.113.0/24`, où rôde `PC-PIRATE`.

Le routeur `R-TILLEULS` est assis au milieu, avec un pied dans chacun : c'est lui qui fait passer les paquets d'un sous-réseau à l'autre. Dans une vraie clinique, c'est la « box » ou le routeur fourni par l'opérateur qui joue ce rôle.

::: question
Le pirate est branché directement sur le routeur de la clinique ? Ce n'est pas très réaliste !
:::

Bien vu. Dans la réalité, entre la clinique et l'attaquant, il y aurait des dizaines de routeurs appartenant à des opérateurs différents, sur plusieurs continents. Mais pour nous, cela ne change rien : ce qui compte, c'est que les paquets de l'attaquant arrivent par la porte `GigabitEthernet0/2` du routeur, celle qui mène à Internet. Le reste du trajet, nous ne le contrôlons de toute façon pas.

::: info
Les adresses `203.0.113.0/24` ne sont pas choisies au hasard : elles sont réservées à la documentation et aux exemples par la RFC 5737. Elles n'appartiennent à personne sur le vrai Internet, ce qui garantit que nos exemples ne visent aucune machine réelle.
:::

Retenez surtout le nom de `SRV-TILLEULS`. C'est sur lui que nous allons passer l'essentiel du cours. Pour l'instant, c'est un serveur Ubuntu qui fait tourner le site web de la clinique et qui garde les dossiers des patients, installé « vite fait » il y a quelques années. À la fin du cours, ce sera une forteresse.

### Ouvrir un terminal

Pour travailler sur une machine, il suffit de **double-cliquer** dessus : un terminal s'ouvre. Commençons par votre poste, `PC-ADMIN`, et demandons-lui qui il est et quelles adresses il possède :

```console
root@pc-admin:~# hostname
pc-admin
root@pc-admin:~# ip -br address
lo               UNKNOWN        127.0.0.1/8 ::1/128
eth0             UP             192.168.10.10/24 fe80::ff:fe00:38/64
eth1             DOWN
eth2             DOWN
eth3             DOWN
```

La commande `hostname` affiche le nom de la machine, et `ip -br address` (*brief*, « en bref ») la liste de ses interfaces réseau, une par ligne, avec leur état et leurs adresses. On y lit trois choses :

- `lo` est l'interface de **bouclage** (*loopback*), une interface virtuelle qui permet à la machine de se parler à elle-même, à l'adresse `127.0.0.1`. Toutes les machines en ont une ;
- `eth0` est la carte réseau branchée sur le commutateur. Elle est `UP` (en service) et porte l'adresse `192.168.10.10/24` ; l'adresse qui commence par `fe80::` est une adresse IPv6 que la machine s'est attribuée toute seule, nous ne nous en servirons pas ;
- les autres cartes (`eth1`, `eth2`…) existent mais ne sont reliées à rien, d'où leur état `DOWN`.

Remarquez l'invite : `root@pc-admin:~#`. Elle vous dit que vous êtes connecté en tant que `root`, l'administrateur de la machine, sur la machine `pc-admin`, dans votre dossier personnel (le `~`). Le `#` final est réservé à `root` ; un utilisateur ordinaire a un `$`. Gardez toujours un œil sur ce petit caractère : en sécurité, savoir **qui** on est au moment de taper une commande, c'est essentiel.

### Tout le monde se parle ?

Vérifions maintenant que votre poste peut joindre le serveur de la clinique. L'outil de base pour cela s'appelle `ping` : il envoie un petit paquet à une machine et attend qu'elle réponde, un peu comme on crie « ohé ! » dans une grotte pour entendre l'écho. L'option `-c 2` lui demande de n'envoyer que deux paquets (sinon il continue jusqu'à ce qu'on l'arrête) :

```console
root@pc-admin:~# ping -c 2 srv-tilleuls
PING srv-tilleuls (192.168.20.10) 56(84) bytes of data.
64 bytes from 192.168.20.10 (192.168.20.10): icmp_seq=1 ttl=63 time=0.070 ms
64 bytes from 192.168.20.10 (192.168.20.10): icmp_seq=2 ttl=63 time=0.070 ms

--- srv-tilleuls ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.070/0.070/0.070/0.000 ms
```

Deux paquets envoyés, deux réponses reçues, `0% packet loss` : le serveur répond. Remarquez que nous l'avons appelé par son **nom**, `srv-tilleuls`, et que `ping` a trouvé tout seul son adresse, `192.168.20.10`. C'est le routeur de la clinique qui sert d'annuaire aux machines du réseau ; nous y reviendrons.

::: info
La valeur `ttl=63` vous indique au passage que le paquet a traversé **un** routeur. Chaque paquet part avec un compteur (64 pour Linux), que chaque routeur diminue de un : c'est la preuve que le serveur est bien dans un autre sous-réseau que votre poste.
:::

### Le routeur

Le routeur Cisco ne parle pas la même langue que Linux. Double-cliquez sur `R-TILLEULS` : vous tombez sur son interface en ligne de commande, l'**IOS**. Tapez `enable` pour passer en mode privilégié (l'invite se termine alors par `#`), puis demandez-lui l'état de ses interfaces :

```ios
R-TILLEULS>enable
R-TILLEULS#show ip interface brief
Interface                  IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0         192.168.10.1    YES manual up                    up
GigabitEthernet0/1         192.168.20.1    YES manual up                    up
GigabitEthernet0/2         203.0.113.1     YES manual up                    up
```

Les trois interfaces que nous utilisons sont `up` / `up` : la première colonne dit que l'interface est activée, la seconde que le câble est branché et que le lien fonctionne. Les autres sont `administratively down` : elles ont été volontairement désactivées, ce qui est une excellente habitude (une prise réseau inutilisée, c'est une porte de plus).

Nous reviendrons sur ce routeur dans la partie 4, pour lui apprendre à filtrer ce qui vient d'Internet. Pour l'instant, il laisse tout passer, dans les deux sens. Tout.

### Le poste de l'accueil

Le poste de l'accueil est une machine Windows 11. Quand vous double-cliquez dessus, c'est **PowerShell**, le terminal moderne de Windows, qui s'ouvre. Ses commandes ont une syntaxe différente de Linux, mais certaines vous sembleront familières :

```powershell
PS C:\Users\User> hostname
PC-ACCUEIL
PS C:\Users\User> ipconfig
Windows IP Configuration

Ethernet adapter Ethernet 0:

   Connection-specific DNS Suffix  . :
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:3c%2
   IPv4 Address. . . . . . . . . . . : 192.168.10.20
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 192.168.10.1

Ethernet adapter Ethernet 1:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

Ethernet adapter Ethernet 2:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

Ethernet adapter Ethernet 3:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected
```

Le poste s'appelle bien `PC-ACCUEIL` et a l'adresse `192.168.10.20`, avec le routeur comme passerelle par défaut (*Default Gateway*). Vérifions qu'il joint le serveur ; la commande PowerShell équivalente à `ping` s'appelle `Test-Connection` :

```powershell
PS C:\Users\User> Test-Connection srv-tilleuls -Count 2
   Destination: srv-tilleuls

Ping Source           Address                   Latency BufferSize Status
                                                   (ms)        (B)
---- ------           -------                   ------- ---------- ------
   1 PC-ACCUEIL       192.168.20.10                   1         32 Success
   2 PC-ACCUEIL       192.168.20.10                   1         32 Success
```

`Success` : le poste de l'accueil voit le serveur. Nous ne ferons pas grand-chose sur ce poste dans ce cours (c'est un cours sur Linux, après tout), mais il nous servira de « client » ordinaire : celui qui doit **continuer** à fonctionner pendant que nous verrouillons tout.

### Le site de la clinique

Le serveur fait tourner le site web de la clinique. Sur votre poste, la commande `curl` permet d'afficher une page web dans le terminal, sans navigateur ; l'option `-s` (*silent*) lui demande de ne pas afficher de barre de progression :

```console
root@pc-admin:~# curl -s http://srv-tilleuls
<html><body><h1>Clinique veterinaire des Tilleuls - dossiers des patients</h1></body></html>
```

C'est du HTML brut, sans mise en forme, mais c'est bien la page d'accueil de la clinique. Le site est très simple pour l'instant : ce qui nous intéresse, ce n'est pas son contenu, c'est de pouvoir vérifier à tout moment qu'il fonctionne encore. Chaque fois que nous serrerons une vis, nous referons ce test : une sécurité qui casse le site de la clinique, c'est une sécurité qui sera désactivée par le premier collègue venu.

::: remember
Après **chaque** modification de sécurité, vérifiez que ce qui doit marcher marche toujours. Sinon, ce n'est pas de la sécurité, c'est une panne.
:::

### Et de l'autre côté…

Allons faire un tour sur `PC-PIRATE`. Double-cliquez dessus et regardez son adresse :

```console
root@pc-pirate:~# ip -br address show eth0
eth0             UP             203.0.113.66/24 fe80::ff:fe00:48/64
root@pc-pirate:~# ping -c 2 192.168.20.10
PING 192.168.20.10 (192.168.20.10) 56(84) bytes of data.
64 bytes from 192.168.20.10: icmp_seq=1 ttl=63 time=0.037 ms
64 bytes from 192.168.20.10: icmp_seq=2 ttl=63 time=0.037 ms

--- 192.168.20.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.037/0.037/0.037/0.000 ms
```

L'attaquant a une adresse « Internet », `203.0.113.66`, et il joint sans difficulté le serveur de la clinique. Remarquez qu'il a dû utiliser l'**adresse** du serveur : le nom `srv-tilleuls` n'a de sens qu'à l'intérieur de la clinique, l'attaquant ne le connaît pas. Ce n'est pas une protection pour autant : comme nous l'avons vu au chapitre précédent, les robots essaient toutes les adresses, une par une, sans avoir besoin de connaître le moindre nom.

Le décor est planté. Dans le prochain chapitre, nous allons apprendre à nous déplacer dans un système Linux, avant de partir, au chapitre 4, à la recherche de tout ce qui cloche sur ce serveur.

::: summary
- Le laboratoire de départ s'ouvre avec le bouton **Import**, à partir du fichier `labs/00-clinique.json`, et compte huit machines et sept câbles.
- Le réseau est découpé en trois sous-réseaux : les postes (`192.168.10.0/24`), les serveurs (`192.168.20.0/24`) et Internet (`203.0.113.0/24`), reliés par le routeur Cisco `R-TILLEULS`.
- `SRV-TILLEULS` est le serveur à sécuriser ; `PC-PIRATE` joue l'attaquant.
- On ouvre un terminal en double-cliquant sur une machine. L'invite indique la machine et l'utilisateur ; elle finit par `#` pour `root` et par `$` pour un utilisateur ordinaire.
- `ping` (Linux) et `Test-Connection` (PowerShell) vérifient qu'une machine répond ; `curl` affiche une page web dans le terminal.
- Après chaque modification de sécurité, on vérifie que ce qui doit fonctionner fonctionne encore.
:::
