# Partie 2 : Centraliser {.part}

::: part-intro
Vous savez lire les journaux de chaque machine. Mais lors de l'enquête du lundi matin, il vous a fallu ouvrir trois terminaux, sur trois machines, pour reconstituer une seule histoire. Dans cette deuxième partie, nous allons faire venir tous les journaux de la Brûlerie au même endroit : le serveur `SRV-LOGS`. Nous commencerons par lui apprendre à écouter, puis nous ferons parler, une à une, les machines Linux, les équipements Cisco et les postes Windows.
:::

## Un serveur pour les recevoir tous

Souvenez-vous de l'enquête du chapitre précédent. Pour savoir ce qui s'était passé pendant le week-end, il a fallu lire `auth.log` sur `SRV-WEB`, le journal `Security` sur `SRV-FICHIERS` et la mémoire du commutateur `SW-BUREAU`. Trois machines, trois commandes différentes, trois horloges à comparer. Avec huit machines, c'est faisable. Avec deux cents, c'est un cauchemar.

Il y a pire. Un visiteur qui a réussi à entrer sur une machine peut **effacer ses traces** : il lui suffit de vider le journal de cette machine. Si une copie de chaque ligne est déjà partie ailleurs, sur un serveur où il n'a aucun compte, il arrive trop tard.

C'est tout l'intérêt de la **centralisation** : chaque machine continue d'écrire ses journaux chez elle, mais elle en envoie aussi une copie, par le réseau, à un serveur dont c'est le métier. Ce serveur, à la Brûlerie, ce sera `SRV-LOGS`.

### Qui parle à qui ?

La RFC 5424, que vous avez rencontrée au chapitre 6, donne un nom à chacun des rôles. Voici le plus simple des schémas qu'elle propose, dans sa section 4.1 :

```
+----------+         +-----+         +---------+
|Originator|---->----|Relay|---->----|Collector|
+----------+         +-----+         +---------+
```

- L'**émetteur** (*originator*) est la machine qui produit le message : `SRV-WEB`, le routeur, un poste de travail.
- Le **collecteur** (*collector*) est celui qui reçoit les messages et les range : notre futur `SRV-LOGS`.
- Le **relais** (*relay*) est un intermédiaire qui reçoit des messages et les fait suivre, par exemple pour traverser un pare-feu ou pour regrouper ceux d'un site distant avant de les envoyer au siège.

Le relais est facultatif : un émetteur peut parler directement au collecteur. C'est ce que nous allons faire dans toute cette partie. Une même machine peut aussi tenir plusieurs rôles : `SRV-LOGS` produit ses propres messages, il est donc à la fois émetteur et collecteur.

### SRV-LOGS est-il prêt ?

Un collecteur doit **écouter** : attendre que quelqu'un lui parle, sur un port réseau bien précis. Pour syslog, ce port est le **514**, et le transport historique est **UDP**. La RFC 5426, qui décrit syslog sur UDP, l'impose dans sa section 3.3 : tout récepteur syslog doit savoir accepter des messages sur le port UDP 514.

Regardons ce qu'écoute `SRV-LOGS` aujourd'hui. La commande `ss` affiche les connexions et les ports ouverts de la machine. Ses options se lisent comme une phrase : `-u` pour UDP (ou `-t` pour TCP), `-l` pour ne garder que les ports en écoute, `-n` pour afficher les numéros plutôt que les noms, et `-p` pour savoir quel programme se cache derrière chaque port.

```console
root@srv-logs:~# ss -ulnp
State     Recv-Q    Send-Q       Local Address:Port        Peer Address:Port    Process
UNCONN    0         0                  0.0.0.0:123              0.0.0.0:*        users:(("chronyd",pid=41,fd=3))
UNCONN    0         0                127.0.0.1:323              0.0.0.0:*        users:(("chronyd",pid=41,fd=4))
UNCONN    0         0            127.0.0.53%lo:53               0.0.0.0:*        users:(("systemd-resolve",pid=45,fd=3))
UNCONN    0         0                  0.0.0.0:5355             0.0.0.0:*        users:(("systemd-resolve",pid=45,fd=5))
UNCONN    0         0                  0.0.0.0:51556            0.0.0.0:*        users:(("systemd-resolve",pid=45,fd=7))
UNCONN    0         0                     [::]:5355                [::]:*        users:(("systemd-resolve",pid=45,fd=6))
root@srv-logs:~# ss -tlnp
State     Recv-Q    Send-Q       Local Address:Port        Peer Address:Port    Process
LISTEN    0         128                0.0.0.0:22               0.0.0.0:*        users:(("sshd",pid=40,fd=3))
LISTEN    0         4096         127.0.0.53%lo:53               0.0.0.0:*        users:(("systemd-resolve",pid=45,fd=4))
LISTEN    0         128                   [::]:22                  [::]:*        users:(("sshd",pid=40,fd=4))
```

Chaque ligne est une oreille ouverte. Lisez la quatrième colonne, l'adresse et le port locaux, puis la dernière, le programme :

- `chronyd` écoute le port 123 : c'est le service qui met la machine à l'heure (NTP).
- `systemd-resolve` écoute le port 53, celui du DNS, et le port 5355, qui sert à trouver les machines voisines par leur nom.
- `sshd` attend les connexions SSH sur le port 22, en TCP.

Et le port 514 ? Personne. `rsyslogd` tourne bien sur `SRV-LOGS`, mais il ne reçoit que les messages de la machine elle-même, ceux que lui passe systemd-journald par une prise locale, comme nous l'avons vu au chapitre 3. Le réseau, il ne l'entend pas.

### Un essai à l'aveugle

Faisons quand même l'essai, pour voir ce qui se passe quand on parle à un serveur qui n'écoute pas. Et pour ne rien rater, nous allons poser un micro sur le câble de `SRV-LOGS` : `tcpdump`, l'outil qui capture les paquets qui passent par une interface réseau.

Sur `SRV-LOGS`, lancez la capture **en arrière-plan** :

```console
root@srv-logs:~# tcpdump -n -c 2 -i eth0 'udp port 514 or icmp' > /tmp/essai.txt 2>/dev/null &
[1] 56
```

Décortiquons cette ligne, elle est un peu chargée :

- `-n` affiche les adresses en chiffres ; `-c 2` arrête la capture après deux paquets ; `-i eth0` écoute l'interface réseau du serveur.
- `'udp port 514 or icmp'` est un filtre : nous ne voulons voir que le trafic syslog et les messages ICMP, ceux par lesquels les machines se signalent des erreurs.
- `> /tmp/essai.txt` range les paquets capturés dans un fichier, et `2>/dev/null` jette les messages d'information de tcpdump.
- Le `&` final lance le tout en arrière-plan. Le shell nous rend la main tout de suite et affiche le numéro de la tâche (`[1]`) et celui du processus.

Maintenant, sur `PC-ADMIN`, envoyons un message à `SRV-LOGS`. L'option `-n` de `logger` donne le nom du serveur à qui l'envoyer ; sans elle, le message reste sur la machine, comme au chapitre 3. Juste après, `echo $?` affiche le **code de retour** de `logger` : `0` si tout s'est bien passé, autre chose sinon.

```console
root@pc-admin:~# logger -n srv-logs "Bonjour SRV-LOGS, ici PC-ADMIN"
root@pc-admin:~# echo $?
0
```

`logger` n'a rien dit, et son code de retour vaut `0`. Tout s'est bien passé, donc ? Retournons sur `SRV-LOGS` voir ce que le micro a entendu, et si le message a été écrit quelque part :

```console
root@srv-logs:~# cat /tmp/essai.txt
19:22:51.316493 IP 192.168.10.20.36206 > 192.168.50.10.514: SYSLOG user.notice, length: 126
19:22:51.316493 IP 192.168.50.10 > 192.168.10.20: ICMP 192.168.50.10 udp port 514 unreachable, length 162
[1]+  Done                    tcpdump -n -c 2 -i eth0 'udp port 514 or icmp' > /tmp/essai.txt 2>/dev/null
root@srv-logs:~# grep -c 'ici PC-ADMIN' /var/log/syslog
0
```

Le micro a tout entendu, et c'est passionnant :

1. La première ligne est notre message : un paquet UDP parti de `192.168.10.20` (`PC-ADMIN`), d'un port choisi au hasard, vers le port **514** de `192.168.50.10` (`SRV-LOGS`). tcpdump l'a même reconnu : `SYSLOG user.notice`, la catégorie et la gravité par défaut de `logger`.
2. La deuxième ligne est la réponse de `SRV-LOGS` : un message ICMP **port unreachable**. Traduction : « il n'y a personne au port 514 ici ».
3. La dernière ligne vient du shell : la capture, qui s'est arrêtée après ses deux paquets, est terminée (`Done`).

Et le `grep -c` répond `0` : le message n'a été écrit dans aucun journal.

::: question
Mais alors, pourquoi `logger` a-t-il répondu `0`, comme si tout allait bien ?
:::

Parce qu'en UDP, **envoyer** un message, ce n'est pas le **remettre**. UDP ne connaît ni connexion ni accusé de réception : `logger` a confié son paquet au réseau, le paquet est bien parti, et pour lui la mission est accomplie. Quand la réponse ICMP est revenue, `logger` avait déjà terminé son travail ; personne ne l'a lue.

La RFC 5426 ne s'en cache pas. Sa section 4.1 le dit en toutes lettres :

> *This transport mapping does not provide any mechanism to detect and correct loss of datagrams.*

Autrement dit : syslog sur UDP ne prévoit **aucun** moyen de savoir qu'un message s'est perdu, ni de le renvoyer.

::: warning
Retenez bien cette expérience : un `logger -n` qui répond `0` prouve seulement que le message **est parti**. Pour savoir s'il **est arrivé**, il n'y a qu'une façon de faire : aller le chercher chez le destinataire.
:::

### Ouvrir les oreilles de rsyslog

Pour que `rsyslogd` écoute le réseau, il faut lui ajouter des **modules d'entrée**. Ils existent déjà, et la configuration livrée avec Ubuntu les prévoit, en commentaire. Cherchons-les dans `/etc/rsyslog.conf` ; l'option `-n` de `grep` affiche les numéros de ligne, et `-B1` ajoute la ligne qui précède chaque résultat :

```console
root@srv-logs:~# grep -n -B1 'imudp\|imtcp' /etc/rsyslog.conf
16-# provides UDP syslog reception
17:#module(load="imudp")
18:#input(type="imudp" port="514")
--
20-# provides TCP syslog reception
21:#module(load="imtcp")
22:#input(type="imtcp" port="514")
```

Deux paires de lignes, toutes deux désactivées par un `#` :

- `module(load="imudp")` charge le module **imudp** (*input module UDP*), qui sait recevoir des messages syslog en UDP. `input(type="imudp" port="514")` lui demande ensuite d'ouvrir le port 514.
- `imtcp`, juste en dessous, fait la même chose en TCP. Nous y reviendrons tout à l'heure.

Commençons par UDP. Il suffit d'ôter le `#` au début des lignes 17 et 18. Vous pourriez le faire avec un éditeur de texte, mais `sed` le fait en une commande : l'adresse entre barres obliques choisit les lignes qui contiennent `load="imudp"` ou `type="imudp"`, et `s/^#//` y remplace le `#` du début de ligne par rien du tout.

```console
root@srv-logs:~# sed -i '/load="imudp"\|type="imudp"/s/^#//' /etc/rsyslog.conf
root@srv-logs:~# grep -n 'imudp' /etc/rsyslog.conf
17:module(load="imudp")
18:input(type="imudp" port="514")
```

Les deux lignes ont perdu leur `#`. Avant de redémarrer le service, prenez une bonne habitude : **faites vérifier la configuration**. Si vous redémarrez `rsyslogd` avec un fichier mal écrit, c'est toute la journalisation de la machine qui risque de s'arrêter, et vous ne le saurez pas, puisque ce sont justement les journaux qui auraient dû vous le dire ! L'option `-N1` demande à `rsyslogd` de lire et de vérifier sa configuration, sans rien démarrer :

```console
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
```

Pas une seule erreur entre la première et la dernière ligne : la configuration est correcte. Redémarrons `rsyslog`, et regardons de nouveau les ports UDP en écoute, en ne gardant que ceux de `rsyslogd` :

```console
root@srv-logs:~# systemctl restart rsyslog
root@srv-logs:~# ss -ulnp | grep rsyslogd
UNCONN 0      0            0.0.0.0:514        0.0.0.0:*    users:(("rsyslogd",pid=57,fd=4))
UNCONN 0      0               [::]:514           [::]:*    users:(("rsyslogd",pid=57,fd=5))
```

Cette fois, `rsyslogd` a deux oreilles sur le port 514 :

- `0.0.0.0:514` signifie « le port 514, sur toutes les adresses IPv4 de la machine » ;
- `[::]:514` signifie la même chose en IPv6.

Le mot `UNCONN` (*unconnected*) en début de ligne n'a rien d'inquiétant : UDP ne connaît pas de connexion, une prise UDP en écoute est donc toujours « non connectée ».

### Le premier message

Retournons sur `PC-ADMIN`, et renvoyons exactement le même message :

```console
root@pc-admin:~# logger -n srv-logs "Bonjour SRV-LOGS, ici PC-ADMIN"
root@pc-admin:~# echo $?
0
```

Toujours pas un mot de `logger`, et toujours le même `0`. Mais regardez sur `SRV-LOGS` :

```console
root@srv-logs:~# tail -n 1 /var/log/syslog
Dec 23 19:22:52 pc-admin root Bonjour SRV-LOGS, ici PC-ADMIN
```

Le voilà ! Notre premier message centralisé est arrivé dans `/var/log/syslog`, celui du serveur. Observez bien la deuxième colonne, celle du nom de machine : elle ne dit pas `srv-logs` mais **`pc-admin`**. Au chapitre 6, nous avons vu que rsyslog ajoute lui-même le nom de la machine aux messages produits localement. Un message venu du réseau, lui, porte déjà le nom de son émetteur, et rsyslog le garde. C'est heureux : dans un journal où écrivent toutes les machines, cette colonne devient la plus précieuse de toutes.

::: question
Au chapitre 3, la même commande sans `-n` écrivait `root:`, avec deux-points. Ici, il n'y a que `root`. Pourquoi ?
:::

Bonne remarque ! Elle va nous donner l'occasion de regarder le message tel qu'il circule sur le câble.

### Le datagramme à la loupe

Reposons notre micro sur `SRV-LOGS`, avec une option de plus : `-A`, qui affiche le **contenu** de chaque paquet, caractère par caractère. Cette fois, un seul paquet nous suffit (`-c 1`).

```console
root@srv-logs:~# tcpdump -n -A -c 1 -i eth0 udp port 514 > /tmp/datagramme.txt 2>/dev/null &
[1] 58
```

Sur `PC-ADMIN`, envoyons un message un peu plus riche, avec une catégorie, une gravité et une étiquette de notre choix. Le four numéro 2 de la Brûlerie chauffe un peu trop :

```console
root@pc-admin:~# logger -n srv-logs -p local0.warning -t torrefaction "Four 2 : 231 degres"
root@pc-admin:~# echo $?
0
```

Et sur `SRV-LOGS`, lisons ce que le micro a capturé, puis la dernière ligne du journal :

```console
root@srv-logs:~# cat /tmp/datagramme.txt
19:22:53.316819 IP 192.168.10.20.47891 > 192.168.50.10.514: SYSLOG local0.warning, length: 124
E...K.@.?.2H..
...2
.......b<132>1 2026-12-23T19:22:53.316000+00:00 pc-admin torrefaction - - [timeQuality tzKnown="1" isSynced="0"] Four 2 : 231 degres
[1]+  Done                    tcpdump -n -A -c 1 -i eth0 udp port 514 > /tmp/datagramme.txt 2>/dev/null
root@srv-logs:~# tail -n 1 /var/log/syslog
Dec 23 19:22:53 pc-admin torrefaction Four 2 : 231 degres
```

Ne vous laissez pas impressionner par les caractères bizarres juste après la ligne du paquet : ce sont les en-têtes IP et UDP, qui ne sont pas du texte, et que `-A` affiche quand même comme s'ils en étaient. Chaque octet illisible devient un point, sauf ceux qui valent 10 : c'est le code du saut de ligne, et `-A` le respecte. Or 10, il y en a dans les deux adresses, 192.168.**10**.20 et 192.168.50.**10** : d'où les deux retours à la ligne. Ce qui nous intéresse vient juste après. Vous le reconnaissez ? C'est un message au **format moderne**, celui de la RFC 5424, exactement comme au chapitre 6 :

| Champ | Valeur | Sens |
|---|---|---|
| PRI | `<132>` | `local0` (16) × 8 + `warning` (4) = 132 |
| Version | `1` | format RFC 5424 |
| Horodatage | `2026-12-20T…+00:00` | complet, avec l'année et le fuseau |
| Machine | `pc-admin` | l'émetteur, écrit par lui-même |
| Programme | `torrefaction` | notre étiquette `-t` |
| Processus, identifiant | `- -` | vides |
| Données structurées | `[timeQuality …]` | la qualité de l'horloge |
| Texte | `Four 2 : 231 degres` | le message |

Voilà la réponse à notre question : **vers le réseau, `logger` parle RFC 5424 par défaut**. Or ce format n'a pas d'étiquette à l'ancienne, avec ses deux-points ; il a un champ « programme ». Pour écrire sa ligne dans le fichier, rsyslog reconstruit une étiquette à partir de ce champ, et il ne lui ajoute pas de deux-points.

Pour s'en convaincre, demandons à `logger` d'envoyer l'ancien format BSD, celui de la RFC 3164, avec l'option `--rfc3164` :

```console
root@pc-admin:~# logger -n srv-logs --rfc3164 -t compta "Facture 2024-118 envoyee"
root@pc-admin:~# echo $?
0
```

```console
root@srv-logs:~# tail -n 1 /var/log/syslog
Dec 23 19:22:54 pc-admin compta: Facture 2024-118 envoyee
```

Cette fois, l'étiquette `compta:` porte bien ses deux-points : ils font partie du message BSD lui-même, et rsyslog les recopie tels quels.

::: info
Le format choisi par l'émetteur se voit donc jusque dans le fichier du collecteur. Ce n'est pas grave en soi, mais c'est bon à savoir le jour où vous chercherez `torrefaction:` avec `grep` et que vous ne trouverez rien !
:::

### Et TCP ?

L'essai à l'aveugle nous l'a montré : en UDP, un message peut se perdre sans que personne ne s'en aperçoive. **TCP** fait exactement l'inverse. Avant d'envoyer quoi que ce soit, il établit une connexion avec le destinataire ; chaque morceau envoyé est acquitté, et un morceau perdu est renvoyé. Si personne n'écoute en face, l'émetteur le sait immédiatement.

`logger` sait parler TCP : c'est l'option `-T`. Essayons :

```console
root@pc-admin:~# logger -T -n srv-logs "Bonjour par TCP"
logger: failed to resolve name srv-logs port syslog-conn: Servname not supported for ai_socktype
root@pc-admin:~# echo $?
1
```

Raté, et pas pour la raison qu'on attendait : `logger` n'a même pas essayé de joindre `SRV-LOGS`. Il dit ne pas réussir à trouver le **port** `syslog-conn`.

Quand on ne lui donne pas de numéro de port, `logger` demande un **nom de service** au système : `syslog` en UDP, et `syslog-conn` en TCP. Le système traduit ces noms en numéros grâce au fichier `/etc/services`. Sa page de manuel précise même que ce port est « souvent 601 » : c'est le numéro que l'IANA a attribué à `syslog-conn`, pour un protocole décrit par la RFC 3195. Que contient `/etc/services` sur `PC-ADMIN` ?

```console
root@pc-admin:~# grep -w syslog /etc/services
shell		514/tcp		cmd syslog	# no passwords used
syslog		514/udp
syslog-tls	6514/tcp			# Syslog over TLS [RFC5425]
```

Pas de `syslog-conn` du tout, d'où l'erreur. En revanche, on y trouve deux choses intéressantes :

- `syslog 514/udp` : c'est la ligne qui a permis à notre `logger -n` de trouver le port 514 en UDP.
- `shell 514/tcp` : en TCP, le port 514 appartient à un **autre** service, `rsh`, un ancêtre de SSH qui ne vérifiait pas les mots de passe (le commentaire le dit : *no passwords used*).

Ne cherchez pas de logique profonde là-dedans. Syslog sur TCP s'est répandu sans norme pendant des années, et chacun a choisi son port. La RFC 6587, publiée en 2012 pour décrire cet usage après coup, le reconnaît sans détour dans sa section 3.3 : le choix le plus courant a été

> *TCP/514, which is actually allocated to another protocol*

c'est-à-dire « le port TCP 514, qui est en réalité attribué à un autre protocole ». Dans la pratique, c'est bien **514 en TCP** que vous rencontrerez le plus souvent. Donnons donc le port nous-mêmes, avec `-P` :

```console
root@pc-admin:~# logger -T -P 514 -n srv-logs "Bonjour par TCP"
logger: failed to connect to srv-logs port 514
root@pc-admin:~# echo $?
1
```

Cette fois, `logger` a bien essayé, et il **sait** qu'il a échoué : code de retour `1`. Personne n'écoute en TCP sur `SRV-LOGS`, la connexion a été refusée, et l'émetteur en est averti. C'est toute la différence avec l'essai à l'aveugle en UDP.

Ouvrons la seconde oreille de `rsyslogd`. Même méthode que pour UDP, en une seule fois : on décommente, on vérifie, on redémarre, et on regarde les ports TCP en écoute.

```console
root@srv-logs:~# sed -i '/load="imtcp"\|type="imtcp"/s/^#//' /etc/rsyslog.conf
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
root@srv-logs:~# ss -tlnp | grep rsyslogd
LISTEN 0      25           0.0.0.0:514       0.0.0.0:*    users:(("rsyslogd",pid=59,fd=6))
LISTEN 0      25              [::]:514          [::]:*    users:(("rsyslogd",pid=59,fd=7))
```

Deux prises en écoute (`LISTEN`), en IPv4 et en IPv6. Le `25` de la troisième colonne est la longueur de la **file d'attente** : le nombre de connexions qui peuvent patienter le temps que `rsyslogd` les accepte. Le module `imtcp` la calcule à partir du nombre maximal de sessions qu'il accepte (200 par défaut) : 200 ÷ 10 + 5 = 25. Celle de `sshd`, tout à l'heure, était de 128.

Le moment de vérité :

```console
root@pc-admin:~# logger -T -P 514 -n srv-logs "Bonjour par TCP"
root@pc-admin:~# echo $?
0
```

```console
root@srv-logs:~# tail -n 1 /var/log/syslog
Dec 23 19:22:55 pc-admin root Bonjour par TCP
```

Code de retour `0`, et cette fois il veut vraiment dire quelque chose : la connexion a été établie, le message a été remis à `rsyslogd`, et il est dans le journal.

::: info
Sur une connexion TCP, les messages se suivent dans un flot continu d'octets : il n'y a plus de paquet pour marquer où finit l'un et où commence l'autre. La RFC 6587 décrit deux façons de les séparer. Par défaut, `logger` termine chaque message par un saut de ligne ; avec l'option `--octet-count`, il fait précéder chaque message de sa longueur. `rsyslogd` comprend les deux.
:::

### Toutes les machines, un seul serveur

`SRV-LOGS` écoute maintenant tout le réseau, et pas seulement `PC-ADMIN`. Envoyons un message depuis `SRV-WEB`, en catégorie `auth`, celle des authentifications :

```console
root@srv-web:~# logger -n srv-logs -p auth.warning -t enquete "Bonjour depuis SRV-WEB"
root@srv-web:~# echo $?
0
```

Où va-t-il atterrir, sur `SRV-LOGS` ? Rappelez-vous les règles du fichier `50-default.conf`, vues au chapitre 3 : la catégorie `auth` va dans `auth.log`, et elle est exclue de `syslog`. Ces règles ne se soucient pas de savoir d'où vient un message : celui de `SRV-WEB` les suit comme les autres.

Vérifions-le, et comptons au passage les lignes que chaque machine a déposées dans les deux journaux. La commande est un petit enchaînement à la mode de Linux : `grep -h` garde les lignes des deux machines, `awk '{print $4}'` n'en garde que la quatrième colonne (le nom de machine), `sort` les trie, et `uniq -c` compte les répétitions :

```console
root@srv-logs:~# tail -n 1 /var/log/auth.log
Dec 23 19:22:56 srv-web enquete Bonjour depuis SRV-WEB
root@srv-logs:~# grep -h 'srv-web\|pc-admin' /var/log/syslog /var/log/auth.log | awk '{print $4}' | sort | uniq -c
      4 pc-admin
      1 srv-web
```

Le message de `SRV-WEB` est bien dans `auth.log`. Et le décompte donne quatre lignes pour `PC-ADMIN` (nos messages UDP, le four, la facture et le message TCP) et une pour `SRV-WEB`. Les journaux de plusieurs machines sont désormais réunis dans les mêmes fichiers : c'est exactement ce que nous cherchions.

::: warning
Ouvrir le port 514, c'est permettre à **n'importe quelle** machine du réseau d'écrire dans les journaux de `SRV-LOGS`. Et elle choisit elle-même le nom qu'elle écrit dans son message : rien n'empêche `PC-ADMIN` de prétendre être `SRV-WEB`. Pour l'instant, notre réseau est un petit monde de confiance ; nous verrons plus loin dans ce cours comment trier les messages selon leur véritable expéditeur, et comment les protéger.
:::

### Et le pare-feu ?

Dernière vérification, que vous ne devez jamais oublier sur un vrai serveur : un pare-feu. S'il est actif, il faut aussi lui ouvrir le port 514, en UDP comme en TCP, sinon les messages seront rejetés avant même d'atteindre `rsyslogd`. Celui de `SRV-LOGS`, `ufw`, n'est pas activé :

```console
root@srv-logs:~# ufw status
Status: inactive
```

Nous n'avons donc rien à faire de ce côté-là. Mais si un jour vos messages n'arrivent pas, alors que `rsyslogd` écoute bien et que `tcpdump` voit passer les paquets, c'est l'une des premières choses à vérifier.

::: summary
- **Centraliser**, c'est envoyer une copie de chaque message à un serveur dédié : tout est au même endroit, et un intrus qui efface les journaux d'une machine n'efface pas la copie.
- La RFC 5424 distingue l'**émetteur** (*originator*), le **relais** (*relay*) et le **collecteur** (*collector*).
- `ss -ulnp` et `ss -tlnp` montrent les ports en écoute et le programme qui les tient. Par défaut, `rsyslogd` n'écoute pas le réseau.
- Un collecteur syslog écoute le **port 514** en UDP (RFC 5426). Dans rsyslog, c'est le module **imudp** ; on le charge avec `module(load="imudp")` et on ouvre le port avec `input(type="imudp" port="514")`.
- Avant de redémarrer rsyslog, on vérifie sa configuration avec **`rsyslogd -N1`**.
- En **UDP**, un message envoyé n'est pas un message remis : `logger -n` répond `0` même si personne n'écoute. Pour savoir si un message est arrivé, on va le chercher chez le destinataire, ou on observe le réseau avec `tcpdump`.
- `logger -n` envoie par défaut au format **RFC 5424** ; rsyslog en tire une étiquette sans deux-points. Avec `--rfc3164`, il envoie l'ancien format BSD.
- En **TCP** (`logger -T`, module **imtcp**), l'émetteur sait si le message a été remis. Le port d'usage est **514**, même si `/etc/services` l'attribue à `rsh` ; `logger` cherche par défaut le service `syslog-conn`, absent d'Ubuntu, d'où l'option `-P 514`.
- Les messages reçus suivent les mêmes règles que les messages locaux : un message `auth` venu du réseau va dans `auth.log`. La colonne du nom de machine dit qui l'a envoyé.
:::
