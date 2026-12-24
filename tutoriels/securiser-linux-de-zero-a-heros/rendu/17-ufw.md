## UFW, le pare-feu simplifié

Au chapitre précédent, vous avez écrit votre pare-feu à la main, règle après règle. C'était long, mais vous savez maintenant ce qu'est une chaîne, une politique, une cible et un état de connexion. Bonne nouvelle : vous n'aurez plus à tout taper de cette façon. Ubuntu fournit un outil qui écrit les règles `iptables` à votre place, à partir de phrases presque en français (enfin, en anglais) : **UFW**, pour *Uncomplicated Firewall*, « le pare-feu pas compliqué ».

UFW n'est pas un second pare-feu. Il n'y a toujours qu'un seul concierge dans le noyau, Netfilter ; UFW est simplement un secrétaire qui rédige les consignes du concierge à votre place. Tout ce que vous avez appris reste donc vrai, et nous allons d'ailleurs ouvrir le capot pour regarder ce qu'il écrit.

Toutes les commandes se tapent sur `SRV-TILLEULS`, en tant que `root`, sauf mention contraire.

### Faire connaissance

UFW est installé d'office sur Ubuntu Server, mais il dort :

```console
root@srv-tilleuls:/srv/dossiers# ufw status
Status: inactive
root@srv-tilleuls:/srv/dossiers# ufw --version
ufw 0.36.1
Copyright 2008-2021 Canonical Ltd.
```

`inactive` : il n'a rien écrit dans le noyau pour l'instant. Ses réglages de base se trouvent dans le fichier `/etc/default/ufw`. Affichons-le sans ses commentaires :

```console
root@srv-tilleuls:/srv/dossiers# grep -v "^#" /etc/default/ufw | grep -v "^$"
IPV6=yes
DEFAULT_INPUT_POLICY="DROP"
DEFAULT_OUTPUT_POLICY="ACCEPT"
DEFAULT_FORWARD_POLICY="DROP"
DEFAULT_APPLICATION_POLICY="SKIP"
MANAGE_BUILTINS=no
IPT_SYSCTL=/etc/ufw/sysctl.conf
IPT_MODULES=""
```

Vous reconnaissez le vocabulaire : la politique d'entrée (`INPUT`) est **DROP**, celle de sortie (`OUTPUT`) **ACCEPT**, et celle des paquets que la machine relaierait pour d'autres (`FORWARD`) **DROP**. C'est exactement le choix que nous avons fait à la main : tout refuser en entrée sauf ce qu'on autorise, tout laisser sortir. `IPV6=yes` signifie que chaque règle sera écrite deux fois, une pour IPv4 et une pour IPv6 : vous n'aurez plus à doubler vos règles vous-même.

### Faire place nette

Avant de confier le pare-feu à UFW, il faut retirer ce que nous avons installé au chapitre précédent. Deux secrétaires qui écrivent dans le même cahier, c'est la garantie de consignes contradictoires. Nous allons donc :

1. désinstaller `iptables-persistent`, qui rechargerait nos anciennes règles au démarrage ;
2. vider la chaîne INPUT (pour IPv4 et IPv6) et remettre sa politique à ACCEPT, pour partir d'une page blanche ;
3. redémarrer Fail2ban, qui avait placé un renvoi vers sa chaîne `f2b-sshd` dans INPUT et que nous venons d'effacer.

```console
root@srv-tilleuls:/srv/dossiers# apt purge -y iptables-persistent netfilter-persistent
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following packages will be REMOVED:
  iptables-persistent* netfilter-persistent*
0 upgraded, 0 newly installed, 2 to remove and 78 not upgraded.
Removing iptables-persistent (1.0.16) ...
Purging configuration files for iptables-persistent (1.0.16) ...
Removing netfilter-persistent (1.0.16) ...
Purging configuration files for netfilter-persistent (1.0.16) ...
root@srv-tilleuls:/srv/dossiers# iptables -P INPUT ACCEPT
root@srv-tilleuls:/srv/dossiers# iptables -F INPUT
root@srv-tilleuls:/srv/dossiers# ip6tables -P INPUT ACCEPT
root@srv-tilleuls:/srv/dossiers# ip6tables -F INPUT
root@srv-tilleuls:/srv/dossiers# systemctl restart fail2ban
root@srv-tilleuls:/srv/dossiers# iptables -S INPUT
-P INPUT ACCEPT
```

`apt purge` (et non `remove`) supprime aussi les fichiers de configuration du paquet : le dossier `/etc/iptables` est parti avec lui. La chaîne INPUT est vide, avec une politique ACCEPT : pendant quelques instants, le serveur est grand ouvert. Ne traînons pas.

::: info
Vous remarquez que la chaîne INPUT ne contient pas le renvoi vers `f2b-sshd`, alors que nous venons de redémarrer Fail2ban. Ce n'est pas un oubli : Fail2ban ne crée sa chaîne et son renvoi qu'**au premier bannissement**, pas au démarrage. Tant que personne n'a été banni, il n'y a rien à filtrer, donc rien à écrire.
:::

### Les politiques par défaut

Première décision, la même qu'au chapitre précédent : que faire d'un paquet qu'aucune règle n'a prévu ?

```console
root@srv-tilleuls:/srv/dossiers# ufw default deny incoming
Default incoming policy changed to 'deny'
(be sure to update your rules accordingly)
root@srv-tilleuls:/srv/dossiers# ufw default allow outgoing
Default outgoing policy changed to 'allow'
(be sure to update your rules accordingly)
```

Avec UFW, on ne parle plus de chaînes INPUT et OUTPUT mais de trafic **entrant** (*incoming*) et **sortant** (*outgoing*). Les valeurs possibles sont `allow` (laisser passer), `deny` (jeter en silence, c'est-à-dire DROP) et `reject` (refuser en prévenant l'expéditeur, c'est-à-dire REJECT). UFW nous rappelle au passage de vérifier nos règles : changer une politique peut fermer une porte qu'on croyait ouverte.

Ces deux valeurs sont d'ailleurs celles qu'UFW utilise déjà par défaut. Les taper quand même est une bonne habitude : votre configuration ne dépend plus de ce que contenait le fichier au moment de l'installation.

### Ouvrir les portes nécessaires

Notre liste n'a pas changé depuis le chapitre 15 : SSH depuis le réseau de l'administration seulement, et le Web pour tout le monde. La syntaxe d'UFW se lit comme une phrase :

```console
root@srv-tilleuls:/srv/dossiers# ufw allow from 192.168.10.0/24 to any port 22 proto tcp
Rules updated
root@srv-tilleuls:/srv/dossiers# ufw allow http
Rules updated
Rules updated (v6)
root@srv-tilleuls:/srv/dossiers# ufw show added
Added user rules (see 'ufw status' for running firewall):
ufw allow from 192.168.10.0/24 to any port 22 proto tcp
ufw allow 80/tcp
```

La première règle se lit « autorise, depuis 192.168.10.0/24, vers n'importe quelle adresse de la machine, le port 22 en TCP ». La seconde est plus courte : `http` est le nom du service, qu'UFW traduit en `80/tcp` grâce au fichier `/etc/services`. Remarquez la différence de réponse :

- pour la règle SSH, une seule ligne `Rules updated` : la source est un réseau IPv4, la règle n'a donc pas de sens en IPv6 ;
- pour le Web, deux lignes, `Rules updated` puis `Rules updated (v6)` : la règle est valable depuis n'importe où, UFW l'écrit pour les deux versions d'IP.

`Rules updated` (« règles mises à jour ») signifie qu'UFW a noté la règle dans ses fichiers, mais ne l'a pas encore appliquée : il est toujours inactif. La commande `ufw show added` liste les règles enregistrées, sous la forme des commandes qui les recréeraient. C'est pratique pour vérifier ce qu'on a tapé avant d'allumer quoi que ce soit.

### Allumer UFW

Le moment est venu :

```console
root@srv-tilleuls:/srv/dossiers# ufw enable
Firewall is active and enabled on system startup
root@srv-tilleuls:/srv/dossiers# ufw status verbose
Status: active
Logging: on (low)
Default: deny (incoming), allow (outgoing), disabled (routed)
New profiles: skip

To                         Action      From
--                         ------      ----
22/tcp                     ALLOW IN    192.168.10.0/24
80/tcp                     ALLOW IN    Anywhere
80/tcp (v6)                ALLOW IN    Anywhere (v6)
```

« Le pare-feu est actif et sera activé au démarrage » : pas besoin d'`iptables-persistent`, UFW s'en charge lui-même. `ufw status verbose` résume la situation :

- `Logging: on (low)` : la journalisation des refus est active, au niveau bas (nous y reviendrons) ;
- `Default: deny (incoming), allow (outgoing), disabled (routed)` : nos deux politiques, et le relais de paquets désactivé, puisque ce serveur n'est pas un routeur ;
- la liste des règles, une ligne par règle et par version d'IP, avec la colonne `From` qui dit d'où le trafic est autorisé.

::: warning
Nous avons tapé `ufw enable` directement sur la console du serveur. Si vous le tapez **à travers une connexion SSH**, UFW vous pose d'abord une question :

```
Command may disrupt existing ssh connections. Proceed with operation (y|n)?
```

« Cette commande peut couper les connexions SSH existantes. » Il vous demande si vous avez bien pensé à autoriser SSH avant de fermer toutes les portes. Si ce n'est pas le cas, répondez `n`, ajoutez la règle, puis recommencez. Répondre `y` sans règle pour SSH, c'est scier la branche sur laquelle on est assis.
:::

### Sous le capot

UFW a écrit des règles `iptables`. Allons voir lesquelles :

```console
root@srv-tilleuls:/srv/dossiers# iptables -S INPUT
-P INPUT DROP
-A INPUT -j ufw-before-logging-input
-A INPUT -j ufw-before-input
-A INPUT -j ufw-after-input
-A INPUT -j ufw-after-logging-input
-A INPUT -j ufw-reject-input
-A INPUT -j ufw-track-input
root@srv-tilleuls:/srv/dossiers# iptables -S ufw-user-input
-N ufw-user-input
-A ufw-user-input -s 192.168.10.0/24 -p tcp -m tcp --dport 22 -j ACCEPT
-A ufw-user-input -p tcp -m tcp --dport 80 -j ACCEPT
root@srv-tilleuls:/srv/dossiers# grep "echo-request" /etc/ufw/before.rules
-A ufw-before-input -p icmp --icmp-type echo-request -j ACCEPT
-A ufw-before-forward -p icmp --icmp-type echo-request -j ACCEPT
```

La chaîne INPUT ne contient plus nos règles, mais six renvois vers des chaînes créées par UFW, toujours dans le même ordre :

| Chaîne | Rôle |
|---|---|
| `ufw-before-logging-input` | journaliser avant tout (vide au niveau `low`) |
| `ufw-before-input` | les règles de base : `lo`, connexions établies, ICMP, DHCP… |
| `ufw-after-input` | les règles de fin : ignorer sans bruit quelques services très bavards |
| `ufw-after-logging-input` | journaliser ce qui va être refusé |
| `ufw-reject-input` | appliquer la politique `reject`, si vous l'avez choisie |
| `ufw-track-input` | suivre les nouvelles connexions quand la politique est `allow` |

Et vos règles à vous ? Elles sont dans `ufw-user-input`, que `ufw-before-input` appelle à sa toute fin. On y retrouve, écrites en `iptables`, nos deux autorisations.

Les règles de `ufw-before-input` ne viennent pas de nulle part : elles sont écrites dans le fichier `/etc/ufw/before.rules`, que vous pouvez lire et modifier. C'est là qu'on trouve, par exemple, l'autorisation du ping, comme le montre la dernière commande. UFW accepte donc le ping par défaut, sans que vous ayez rien demandé, pour les mêmes raisons que nous l'avions fait à la main : un serveur qui ne répond pas au ping est pénible à dépanner, et cela ne le protège guère.

::: question
**Pourquoi ne pas tout mettre dans `ufw-user-input` ?**

Parce que `ufw-user-input` est réécrite à chaque commande `ufw allow` ou `ufw delete`. Les fichiers `before.rules` et `after.rules` contiennent ce qui doit être là **quoi qu'il arrive**, et ils ne bougent que si vous les modifiez vous-même. C'est la même idée que l'ordre de nos règles au chapitre précédent : d'abord les évidences, ensuite les choix.
:::

### Vérifier depuis l'extérieur

Comme toujours, on ne croit pas un pare-feu sur parole. Depuis `PC-PIRATE` :

```console
root@pc-pirate:~# ping -c 1 192.168.20.10
PING 192.168.20.10 (192.168.20.10) 56(84) bytes of data.
64 bytes from 192.168.20.10: icmp_seq=1 ttl=63 time=0.037 ms

--- 192.168.20.10 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.037/0.037/0.037/0.000 ms
root@pc-pirate:~# nc -zv -w 2 192.168.20.10 22
nc: connect to 192.168.20.10 port 22 (tcp) timed out: Operation now in progress
root@pc-pirate:~# curl -s -o /dev/null -w "%{http_code}\n" http://192.168.20.10
200
```

Le ping passe (c'est voulu, nous venons de le voir), le port 22 ne répond pas (la tentative de connexion expire : le paquet a été jeté en silence), et la page Web s'affiche normalement (le code HTTP 200 signifie « tout va bien »).

Et depuis le poste de Camille, sur le réseau de l'administration :

```console
user@pc-admin:~$ ssh camille@srv-tilleuls hostname
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
srv-tilleuls
```

La connexion SSH fonctionne toujours. Notre règle laisse entrer ce réseau-là, et lui seul.

### Les journaux d'UFW

La tentative de `PC-PIRATE` sur le port 22 a été refusée, et UFW l'a noté. Ses traces arrivent dans un fichier qui lui est réservé, `/var/log/ufw.log` :

```console
root@srv-tilleuls:/srv/dossiers# tail -n 1 /var/log/ufw.log
Dec 24 05:54:30 srv-tilleuls kernel: [    7.000355] [UFW BLOCK] IN=eth0 OUT= MAC=02:00:00:00:00:40:02:00:00:00:00:02:08:00 SRC=203.0.113.66 DST=192.168.20.10 LEN=60 TOS=0x00 PREC=0x00 TTL=63 ID=63522 DF PROTO=TCP SPT=51124 DPT=22 WINDOW=65535 RES=0x00 SYN URGP=0
root@srv-tilleuls:/srv/dossiers# cat /etc/rsyslog.d/20-ufw.conf
# Log kernel generated UFW log messages to file
:msg,contains,"[UFW " /var/log/ufw.log

# Uncomment the following to stop logging anything that matches the last rule.
# Doing this will stop logging kernel generated UFW log messages to the file
# normally containing kern.* messages (eg, /var/log/kern.log)
#& stop
```

La ligne a exactement la forme de celles que nous avions obtenues au chapitre précédent avec la cible LOG : `IN=eth0` (l'interface d'arrivée), `SRC=203.0.113.66` (l'adresse du pirate), `DPT=22` (le port visé), `SYN` (une demande de connexion). Seul le préfixe change : `[UFW BLOCK]`.

Comment cette ligne, écrite par le noyau, arrive-t-elle dans ce fichier plutôt que dans `/var/log/kern.log` ? Grâce au petit fichier `/etc/rsyslog.d/20-ufw.conf`, installé par UFW. Il demande à rsyslog : « tout message qui contient `[UFW ` va dans `/var/log/ufw.log` ». Vous retrouverez donc aussi ces lignes dans `kern.log`, sauf si vous décommentez la ligne `& stop`, qui arrête le message après son premier rangement.

::: info
Le niveau de journalisation se règle avec `ufw logging`, suivi de `low`, `medium`, `high` ou `full`. Au niveau `low`, UFW note les paquets refusés par la **politique**, avec une limite de débit pour ne pas remplir le disque. Les niveaux supérieurs notent aussi les paquets acceptés, puis tout : utiles pour un dépannage ponctuel, à ne jamais laisser en production.
:::

### Limiter plutôt qu'autoriser

UFW sait faire une chose que nous n'avions pas faite à la main : **limiter** le nombre de connexions. Avec `limit` au lieu de `allow`, une même adresse qui tente d'ouvrir 6 connexions ou plus en 30 secondes voit les suivantes refusées, tant qu'elle insiste. C'est un petit frère de Fail2ban, qui agit dans le noyau, sans lire les journaux. Appliquons-le à notre règle SSH :

```console
root@srv-tilleuls:/srv/dossiers# ufw limit from 192.168.10.0/24 to any port 22 proto tcp
Rule updated
root@srv-tilleuls:/srv/dossiers# ufw status numbered
Status: active

     To                         Action      From
     --                         ------      ----
[ 1] 22/tcp                     LIMIT IN    192.168.10.0/24
[ 2] 80/tcp                     ALLOW IN    Anywhere
[ 3] 80/tcp (v6)                ALLOW IN    Anywhere (v6)
```

`Rule updated` : la règle existait déjà avec la même source, le même port et le même protocole, UFW a simplement changé son action. La colonne `Action` affiche maintenant `LIMIT IN`. Fail2ban reste en place : il bannit les adresses qui se trompent de mot de passe, `limit` freine celles qui frappent trop vite, même avec une clé.

`ufw status numbered` numérote les règles. Nous allons en avoir besoin.

### Supprimer une règle

Imaginons qu'on vous demande d'ouvrir le FTP « pour un essai ». Vous ajoutez la règle :

```console
root@srv-tilleuls:/srv/dossiers# ufw allow 21/tcp
Rule added
Rule added (v6)
root@srv-tilleuls:/srv/dossiers# ufw status numbered
Status: active

     To                         Action      From
     --                         ------      ----
[ 1] 22/tcp                     LIMIT IN    192.168.10.0/24
[ 2] 80/tcp                     ALLOW IN    Anywhere
[ 3] 21/tcp                     ALLOW IN    Anywhere
[ 4] 80/tcp (v6)                ALLOW IN    Anywhere (v6)
[ 5] 21/tcp (v6)                ALLOW IN    Anywhere (v6)
```

Remarquez l'ordre des numéros : les règles IPv4 d'abord, puis les règles IPv6. L'essai terminé, on supprime la règle par son numéro. UFW demande confirmation en affichant la règle concernée :

```console
root@srv-tilleuls:/srv/dossiers# ufw delete 3
Deleting:
 allow 21/tcp
Proceed with operation (y|n)? y
Rule deleted
root@srv-tilleuls:/srv/dossiers# ufw status numbered
Status: active

     To                         Action      From
     --                         ------      ----
[ 1] 22/tcp                     LIMIT IN    192.168.10.0/24
[ 2] 80/tcp                     ALLOW IN    Anywhere
[ 3] 80/tcp (v6)                ALLOW IN    Anywhere (v6)
[ 4] 21/tcp (v6)                ALLOW IN    Anywhere (v6)
```

UFW a supprimé la règle numéro 3, et **seulement elle** : la règle `21/tcp (v6)` est toujours là, et les numéros ont changé. C'est un piège classique. Supprimer par numéro, c'est supprimer une ligne de la liste, pas une règle « dans toutes les versions d'IP ».

Pour supprimer une règle dans ses deux versions d'un coup, on la désigne par son texte, en faisant précéder la règle d'origine du mot `delete` :

```console
root@srv-tilleuls:/srv/dossiers# ufw delete allow 21/tcp
Could not delete non-existent rule
Rule deleted (v6)
root@srv-tilleuls:/srv/dossiers# ufw status
Status: active

To                         Action      From
--                         ------      ----
22/tcp                     LIMIT       192.168.10.0/24
80/tcp                     ALLOW       Anywhere
80/tcp (v6)                ALLOW       Anywhere (v6)
```

UFW répond pour chaque version d'IP. `Could not delete non-existent rule` (« impossible de supprimer une règle qui n'existe pas ») concerne la version IPv4, que nous avions déjà supprimée par son numéro. `Rule deleted (v6)` concerne la version IPv6. Plus de FTP, ni en IPv4 ni en IPv6.

::: warning
Après chaque suppression par numéro, réaffichez `ufw status numbered` avant d'en supprimer une autre : les numéros se décalent. Supprimer « la 4 » deux fois de suite, ce n'est pas supprimer la 4 et la 5.
:::

### Au redémarrage

UFW a noté dans `/etc/ufw/ufw.conf` qu'il doit démarrer avec la machine. Vérifions-le pour de bon :

```console
root@srv-tilleuls:/srv/dossiers# grep ^ENABLED /etc/ufw/ufw.conf
ENABLED=yes
root@srv-tilleuls:/srv/dossiers# reboot
root@srv-tilleuls:/srv/dossiers# ufw status
Status: active

To                         Action      From
--                         ------      ----
22/tcp                     LIMIT       192.168.10.0/24
80/tcp                     ALLOW       Anywhere
80/tcp (v6)                ALLOW       Anywhere (v6)
root@srv-tilleuls:/srv/dossiers# iptables -S INPUT
-P INPUT DROP
-A INPUT -j ufw-before-logging-input
-A INPUT -j ufw-before-input
-A INPUT -j ufw-after-input
-A INPUT -j ufw-after-logging-input
-A INPUT -j ufw-reject-input
-A INPUT -j ufw-track-input
```

Après le redémarrage, UFW est actif, avec les mêmes règles, et la chaîne INPUT contient de nouveau ses six renvois. Nous n'avons rien eu à enregistrer : chaque commande `ufw` écrit immédiatement ses fichiers dans `/etc/ufw`.

### En résumé

- UFW **écrit des règles `iptables`** à votre place : il n'y a toujours qu'un seul pare-feu, Netfilter.
- Les politiques se règlent avec `ufw default deny incoming` et `ufw default allow outgoing`.
- Une règle se lit comme une phrase : `ufw allow from 192.168.10.0/24 to any port 22 proto tcp`. Sans source précise, UFW l'écrit pour IPv4 **et** IPv6.
- `ufw enable` allume le pare-feu et l'active au démarrage. À travers SSH, il demande confirmation : **autorisez SSH avant**.
- Vos règles vivent dans `ufw-user-input`, entourées des règles de `/etc/ufw/before.rules` et `after.rules`, qui acceptent notamment le ping.
- Les refus arrivent dans `/var/log/ufw.log`, avec le préfixe `[UFW BLOCK]`.
- `ufw limit` freine les adresses qui ouvrent trop de connexions.
- `ufw delete NUMÉRO` ne supprime qu'**une ligne**. `ufw delete allow …` supprime la règle dans ses deux versions.
