## TP : verrouiller la clinique

Le serveur principal a son pare-feu, le routeur filtre ce qui arrive d'Internet. Il reste une machine dont personne ne s'est occupé : `SRV-SAUVEGARDE`, le serveur qui recevra bientôt les sauvegardes de la clinique. C'est pourtant la machine la plus précieuse du réseau : le jour où tout le reste sera perdu, c'est elle qui permettra de repartir. Comme aux chapitres 9 et 14, je vous donne d'abord le cahier des charges ; essayez de le remplir seul avant de lire la correction.

### Le cahier des charges

Le docteur Martin a été très clair : « Si quelqu'un détruit nos sauvegardes, nous fermons boutique. » Voici ses consignes :

1. **`SRV-SAUVEGARDE` refuse toute connexion entrante**, sauf ce qui est expressément prévu.
2. **Deux machines seulement peuvent y ouvrir une session SSH** : le poste de Camille, `PC-ADMIN` (`192.168.10.10`), pour l'administrer, et `SRV-TILLEULS` (`192.168.20.10`), qui y déposera les sauvegardes dans la partie 6.
3. **Le poste de l'accueil ne doit pas pouvoir atteindre la sauvegarde**, mais il doit toujours accéder au site de la clinique sur `SRV-TILLEULS`.
4. **Chaque tentative refusée laisse une trace** dans les journaux du serveur de sauvegarde.
5. **Rien ne doit se perdre au redémarrage**, ni le pare-feu du serveur, ni la configuration du routeur.

Une fois le travail terminé, vous ferez le bilan en regardant la clinique avec les yeux du pirate.

::: info
Vous partez de l'état où nous a laissés le chapitre 18. Si vous avez perdu le fil, importez `14-porte-blindee.json` et refaites les chapitres 15 à 18 : chaque commande y est donnée.
:::

### Quelques indices

- Vous connaissez déjà l'outil : c'est UFW, exactement comme au chapitre 17. Seules les règles changent.
- Une règle UFW peut viser **une seule adresse**, pas seulement un réseau : `from 192.168.10.10`.
- Une règle peut porter un **commentaire**, ajouté à la fin avec le mot-clé `comment` : dans six mois, vous serez content de savoir pourquoi elle existe.
- Pour tester une porte depuis Windows, PowerShell a sa propre commande : `Test-NetConnection`, avec l'option `-Port`.
- La configuration d'un routeur Cisco existe en deux exemplaires : celle qui tourne (`running-config`) et celle qui est relue au démarrage (`startup-config`).

À vous de jouer ! Ne lisez la suite qu'une fois votre solution essayée.

### Correction

#### L'état des lieux

Toutes les commandes de cette correction se tapent en `root` sur la console de `SRV-SAUVEGARDE`, sauf mention contraire. Commençons par regarder ce qu'il expose :

```console
root@srv-sauvegarde:~# ufw status
Status: inactive
root@srv-sauvegarde:~# ss -tln
State    Recv-Q   Send-Q     Local Address:Port     Peer Address:Port  Process
LISTEN   0        4096       127.0.0.53%lo:53            0.0.0.0:*
LISTEN   0        128              0.0.0.0:22            0.0.0.0:*
LISTEN   0        128                 [::]:22               [::]:*
```

UFW dort, et `sshd` écoute sur toutes les adresses (`0.0.0.0:22` pour IPv4, `[::]:22` pour IPv6). La ligne `127.0.0.53%lo:53` est le petit résolveur DNS d'Ubuntu, `systemd-resolved` : il n'écoute que sur la boucle locale, personne ne peut l'atteindre depuis le réseau. Une seule porte à garder, donc : le port 22.

#### Les règles

Les politiques d'abord, puis une règle par machine autorisée, chacune avec son commentaire, et on allume :

```console
root@srv-sauvegarde:~# ufw default deny incoming
Default incoming policy changed to 'deny'
(be sure to update your rules accordingly)
root@srv-sauvegarde:~# ufw default allow outgoing
Default outgoing policy changed to 'allow'
(be sure to update your rules accordingly)
root@srv-sauvegarde:~# ufw allow from 192.168.10.10 to any port 22 proto tcp comment 'PC-ADMIN'
Rules updated
root@srv-sauvegarde:~# ufw allow from 192.168.20.10 to any port 22 proto tcp comment 'SRV-TILLEULS sauvegardes'
Rules updated
root@srv-sauvegarde:~# ufw enable
Firewall is active and enabled on system startup
root@srv-sauvegarde:~# ufw status numbered
Status: active

     To                         Action      From
     --                         ------      ----
[ 1] 22/tcp                     ALLOW IN    192.168.10.10              # PC-ADMIN
[ 2] 22/tcp                     ALLOW IN    192.168.20.10              # SRV-TILLEULS sauvegardes
```

Vous l'avez remarqué : cette fois, UFW n'a posé aucune question avant de s'allumer. Au chapitre 17 non plus, d'ailleurs. Il ne le fait que si vous êtes connecté **par SSH** : il vous prévient alors que la manœuvre pourrait couper votre propre session. Ici, nous travaillons sur la console de la machine, il n'y a rien à couper.

`ufw status numbered` affiche les commentaires à droite, après un `#`. Et chaque règle n'apparaît qu'une fois, sans sa jumelle `(v6)` : une adresse source IPv4 n'a pas de sens en IPv6, UFW n'écrit donc que la règle IPv4. En IPv6, seule la politique s'applique, et elle refuse tout.

::: warning
La tentation, ici, est d'écrire simplement `ufw allow ssh`. C'est court, ça marche… et ça ouvre SSH à **toutes** les machines qui peuvent joindre le serveur : le poste de l'accueil, n'importe quel appareil branché sur le réseau des serveurs, et Internet tout entier le jour où quelqu'un retouchera l'ACL du routeur. Une règle de pare-feu doit être aussi étroite que possible. Pour un serveur de sauvegarde, cela veut dire : telle machine, tel port, rien de plus.
:::

#### Les vérifications

Une règle qu'on n'a pas testée n'est qu'une intention. Testons donc depuis chaque côté, en commençant par ceux qui doivent passer. Depuis `PC-ADMIN` :

```console
root@pc-admin:~# nc -zv -w 2 192.168.20.20 22
Connection to 192.168.20.20 22 port [tcp/ssh] succeeded!
```

Depuis `SRV-TILLEULS`, cette fois avec le nom de la machine plutôt que son adresse : `nc` affiche les deux.

```console
root@srv-tilleuls:~# nc -zv -w 2 srv-sauvegarde 22
Connection to srv-sauvegarde (192.168.20.20) 22 port [tcp/ssh] succeeded!
```

Passons à ceux qui ne doivent pas passer. Sur `PC-ACCUEIL`, dans PowerShell, `Test-NetConnection` essaie d'ouvrir une connexion TCP vers le port demandé, et dit si elle a abouti. Essayons la sauvegarde, puis le site de la clinique :

```powershell
PS C:\Users\Administrator> Test-NetConnection 192.168.20.20 -Port 22
WARNING: TCP connect to (192.168.20.20 : 22) failed

ComputerName           : 192.168.20.20
RemoteAddress          : 192.168.20.20
RemotePort             : 22
InterfaceAlias         : Ethernet 0
SourceAddress          : 192.168.10.20
PingSucceeded          : True
PingReplyDetails (RTT) : 0 ms
TcpTestSucceeded       : False
PS C:\Users\Administrator> Test-NetConnection srv-tilleuls -Port 80
ComputerName     : srv-tilleuls
RemoteAddress    : 192.168.20.10
RemotePort       : 80
InterfaceAlias   : Ethernet 0
SourceAddress    : 192.168.10.20
TcpTestSucceeded : True
```

Le résultat est riche d'enseignements :

- vers `SRV-SAUVEGARDE`, le `WARNING` et la ligne `TcpTestSucceeded : False` disent que la connexion a échoué. Comme la porte est fermée, `Test-NetConnection` a voulu savoir si la machine existait seulement : il l'a « pinguée », et elle a répondu (`PingSucceeded : True`). UFW laisse passer les pings par défaut, grâce à son fichier `before.rules` que nous avons ouvert au chapitre 17. Le serveur est donc visible, mais sa porte SSH ne s'ouvre pas : c'est exactement ce que nous voulions ;
- vers `SRV-TILLEULS`, port 80, `TcpTestSucceeded : True` : le site de la clinique répond toujours. La consigne 3 est remplie.

::: question
Pourquoi le ping de `Test-NetConnection` a-t-il réussi, alors que l'ACL du routeur refusait les pings du pirate au chapitre 18 ?
:::

Parce que l'ACL `DEPUIS-INTERNET` est appliquée sur l'interface `GigabitEthernet0/2`, celle d'Internet, et dans le sens `in`. Le poste de l'accueil est sur le réseau des postes : ses paquets entrent dans le routeur par `GigabitEthernet0/0` et n'ont jamais affaire à cette ACL. Entre les deux réseaux de la clinique, c'est le pare-feu de chaque serveur qui décide. Voilà pourquoi le routeur seul ne suffisait pas.

#### La trace

Le refus a-t-il été noté ? Le journal d'UFW est `/var/log/ufw.log` ; cherchons-y la dernière ligne qui concerne l'adresse de l'accueil :

```console
root@srv-sauvegarde:~# grep 'SRC=192.168.10.20' /var/log/ufw.log | tail -n 1
Dec 23 16:00:58 srv-sauvegarde kernel: [ 7261.924889] [UFW BLOCK] IN=eth0 OUT= MAC=02:00:00:00:00:44:02:00:00:00:00:02:08:00 SRC=192.168.10.20 DST=192.168.20.20 LEN=60 TOS=0x00 PREC=0x00 TTL=127 ID=19239 DF PROTO=TCP SPT=49153 DPT=22 WINDOW=65535 RES=0x00 SYN URGP=0
```

Vous savez lire cette ligne depuis le chapitre 17 : `[UFW BLOCK]`, un paquet jeté, venu de `192.168.10.20` (`SRC`), vers notre serveur (`DST`), en TCP, vers le port 22 (`DPT`), avec le drapeau `SYN` : une tentative d'ouverture de connexion. Remarquez le champ `TTL=127`. Windows envoie ses paquets avec une durée de vie de 128, et chaque routeur traversé la diminue de 1 : le paquet est passé par `R-TILLEULS`. La consigne 4 est remplie.

#### L'épreuve du redémarrage

Redémarrons le serveur de sauvegarde, comme le ferait une coupure de courant, et regardons si le pare-feu est revenu :

```console
root@srv-sauvegarde:~# reboot
root@srv-sauvegarde:~# ufw status
Status: active

To                         Action      From
--                         ------      ----
22/tcp                     ALLOW       192.168.10.10              # PC-ADMIN
22/tcp                     ALLOW       192.168.20.10              # SRV-TILLEULS sauvegardes
root@srv-sauvegarde:~# systemctl is-enabled ufw
enabled
```

Le pare-feu est actif, avec ses deux règles et leurs commentaires, et son service est activé au démarrage (`enabled`). Reste le routeur. Au chapitre 18, nous avons terminé par `write memory` ; vérifions que la configuration enregistrée contient bien nos protections. On filtre l'affichage avec `include`, qui fait le travail de `grep` :

```ios
R-TILLEULS#show startup-config | include access-group|access-class|ip ssh version
 ip access-group DEPUIS-INTERNET in
ip ssh version 2
 access-class ADMINISTRATION in
```

L'ACL est appliquée à l'interface d'Internet, SSH est en version 2 et les lignes d'administration sont réservées par `access-class`. Si le routeur redémarre, il relira tout cela. La consigne 5 est remplie.

::: remember
Sur un routeur Cisco, une modification prend effet immédiatement, mais elle ne survit à un redémarrage que si on l'enregistre avec `write memory` (ou `copy running-config startup-config`). Le réflexe à prendre : on modifie, on teste, puis on enregistre.
:::

### Le bilan, vu d'Internet

Mettons-nous une dernière fois à la place du pirate. Sur `PC-PIRATE`, scannons les quatre machines de la clinique, sur les ports qui l'intéressent le plus : FTP, SSH, le Web et le bureau à distance de Windows (`3389`). L'option `-Pn` demande à `nmap` de scanner même les machines qui ne répondent pas au ping, puisque le routeur refuse justement les pings :

```console
root@pc-pirate:~# nmap -Pn -p 21,22,80,3389 192.168.20.10 192.168.20.20 192.168.10.10 192.168.10.20
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-23 16:01 UTC
Nmap scan report for 192.168.20.10
Host is up (0.0000050s latency).
PORT     STATE    SERVICE
21/tcp   filtered ftp
22/tcp   filtered ssh
80/tcp   open     http
3389/tcp filtered ms-wbt-server

Nmap scan report for 192.168.20.20
Host is up (0.0000010s latency).
PORT     STATE    SERVICE
21/tcp   filtered ftp
22/tcp   filtered ssh
80/tcp   filtered http
3389/tcp filtered ms-wbt-server

Nmap scan report for 192.168.10.10
Host is up (0.0000010s latency).
PORT     STATE    SERVICE
21/tcp   filtered ftp
22/tcp   filtered ssh
80/tcp   filtered http
3389/tcp filtered ms-wbt-server

Nmap scan report for 192.168.10.20
Host is up (0.0000010s latency).
PORT     STATE    SERVICE
21/tcp   filtered ftp
22/tcp   filtered ssh
80/tcp   filtered http
3389/tcp filtered ms-wbt-server

Nmap done: 4 IP addresses (4 hosts up) scanned in 1.40 seconds
```

Un seul port ouvert dans toute la clinique : le site Web de `SRV-TILLEULS`, celui que nous avons choisi de publier. Tout le reste est `filtered`. Comparez avec le premier scan du chapitre 15, où le pirate voyait le FTP, le SSH et le Web du serveur, sans compter les autres machines : la surface d'attaque a fondu.

::: info
Le lab `19-clinique-verrouillee.json` contient la clinique dans l'état exact où nous la laissons. Il servira de point de départ à la partie 5.
:::

### Pour aller plus loin

- Ajoutez à `SRV-SAUVEGARDE` une règle `ufw limit` à la place des deux `allow`, et observez ce qui change dans `ufw status`.
- Remplacez `ufw default deny incoming` par `ufw default reject incoming`, puis relancez `Test-NetConnection` depuis l'accueil. La réponse arrive-t-elle plus vite ? Que voit le pirate dans son scan ?
- Sur le routeur, écrivez une ACL qui empêche les postes de joindre le réseau des serveurs autrement qu'en SSH et en Web, et appliquez-la sur `GigabitEthernet0/0`. Attention à ne pas couper l'accès de Camille au routeur lui-même !

::: summary
- Chaque machine a son propre pare-feu, même derrière un routeur qui filtre : le routeur ne voit pas le trafic qui ne le traverse pas, et ses ACL ne s'appliquent qu'aux interfaces et aux sens choisis.
- Une règle est aussi **étroite** que possible : telle machine, tel port. `ufw allow ssh` ouvre à tout le monde.
- Le mot-clé `comment` documente une règle UFW ; `ufw status` l'affiche après un `#`.
- UFW ne demande confirmation avant `ufw enable` que si vous êtes connecté par SSH.
- On teste depuis **chaque côté** : ceux qui doivent passer (`nc -zv`) et ceux qui ne doivent pas passer (`Test-NetConnection -Port` sous Windows).
- Les refus sont notés dans `/var/log/ufw.log`, avec la source, la destination, le port et les drapeaux TCP.
- Un routeur Cisco ne garde ses réglages après un redémarrage que s'ils ont été enregistrés (`write memory`) ; `show startup-config` le vérifie.
:::
