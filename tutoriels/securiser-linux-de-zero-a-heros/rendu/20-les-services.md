# Partie 5 : Réduire la surface d'attaque {.part}

::: part-intro
Les comptes sont propres, SSH est blindé, le pare-feu filtre à l'entrée du serveur comme à celle du réseau. Pourtant, chaque programme qui tourne sur la machine reste une cible : il a peut-être une faille que personne n'a encore trouvée, et le jour où elle sera publiée, il faudra qu'il soit à jour. Dans cette partie, nous allons appliquer un principe tout simple : **ce qui ne tourne pas ne peut pas être attaqué, et ce qui doit tourner doit être à jour.** Nous ferons le ménage dans les services, nous apprendrons à installer les correctifs, nous réglerons quelques paramètres du noyau, et nous verrons comment les systèmes de fichiers peuvent, eux aussi, servir de garde-fou.
:::

## Les services

Reprenons notre immeuble. Le pare-feu est le concierge qui filtre les visiteurs devant chaque porte. Mais derrière chaque porte, il y a quelqu'un qui ouvre : un programme qui attend les connexions. Si ce programme est mal fichu, le concierge ne peut rien pour vous : il laisse passer le visiteur, puisque cette porte est autorisée, et le visiteur trouve la faille derrière.

La meilleure défense, c'est donc de **murer les portes inutiles**. Un programme qui ne tourne pas n'a pas de faille exploitable, ne consomme rien et n'a pas besoin d'être surveillé. Dans ce chapitre, nous allons faire l'inventaire de ce qui tourne sur `SRV-TILLEULS`, et retirer tout ce qui ne sert pas.

Toutes les commandes se tapent sur `SRV-TILLEULS`, en tant que `root`.

### Ce qui tourne

Sur Ubuntu, les programmes qui tournent en permanence en arrière-plan s'appellent des **services** (ou *démons*, de l'anglais *daemon*), et c'est **systemd** qui les gère : il les démarre au boot, les relance s'ils plantent, et les arrête à l'extinction. Chaque service est décrit par un petit fichier texte, une **unité** (*unit*), dont le nom se termine par `.service`.

La commande `systemctl list-units` liste les unités que systemd a chargées. Demandons-lui les services, et seulement ceux qui tournent :

```console
root@srv-tilleuls:~# systemctl list-units --type=service --state=running
  UNIT                        LOAD   ACTIVE SUB     DESCRIPTION
  atd.service                 loaded active running Deferred execution scheduler
  chrony.service              loaded active running chrony, an NTP client/server
  cron.service                loaded active running Regular background program processing daemon
  dbus.service                loaded active running D-Bus System Message Bus
  fail2ban.service            loaded active running Fail2Ban Service
  nginx.service               loaded active running A high performance web server and a reverse proxy server
  rsyslog.service             loaded active running System Logging Service
  ssh.service                 loaded active running OpenBSD Secure Shell server
  systemd-journald.service    loaded active running Journal Service
  systemd-logind.service      loaded active running User Login Management
  systemd-networkd.service    loaded active running Network Configuration
  systemd-resolved.service    loaded active running Network Name Resolution
  unattended-upgrades.service loaded active running Unattended Upgrades Shutdown
  vsftpd.service              loaded active running vsftpd FTP server

LOAD   = Reflects whether the unit definition was properly loaded.
ACTIVE = The high-level unit activation state, i.e. generalization of SUB.
SUB    = The low-level unit activation state, values depend on unit type.
14 loaded units listed.
```

Quatorze services. Passons-les en revue, car vous devez savoir à quoi sert chaque programme de votre serveur :

- `atd` et `cron` exécutent des tâches planifiées : une fois pour `atd`, à intervalle régulier pour `cron` ;
- `chrony` tient l'horloge à l'heure, ce qui est indispensable pour que les journaux soient lisibles ;
- `dbus` est le facteur interne du système : les programmes s'en servent pour se parler entre eux ;
- `fail2ban`, vous le connaissez : c'est notre gardien depuis le chapitre 13 ;
- `nginx` sert le site de la clinique, et `ssh` nous permet d'administrer le serveur ;
- `rsyslog` et `systemd-journald` recueillent les journaux ;
- `systemd-logind` gère les sessions des utilisateurs, `systemd-networkd` le réseau et `systemd-resolved` les noms de domaine ;
- `unattended-upgrades` attend l'extinction du serveur, pour qu'une mise à jour commencée ne soit jamais coupée au milieu ; nous le retrouverons au chapitre 21 ;
- `vsftpd`, enfin, est un serveur **FTP**, installé au tout début de l'histoire de la clinique pour échanger des fichiers.

Tous ces services ne sont pas joignables depuis le réseau. Pour savoir lesquels attendent des connexions, revenons à la commande `ss` du chapitre 15, cette fois avec l'option `-p` (*process*), qui affiche le programme qui écoute :

```console
root@srv-tilleuls:~# ss -tlnp
State     Recv-Q    Send-Q       Local Address:Port        Peer Address:Port    Process
LISTEN    0         4096         127.0.0.53%lo:53               0.0.0.0:*        users:(("systemd-resolve",pid=39,fd=4))
LISTEN    0         128                0.0.0.0:22               0.0.0.0:*        users:(("sshd",pid=44,fd=3))
LISTEN    0         511                0.0.0.0:80               0.0.0.0:*        users:(("nginx",pid=52,fd=3),("nginx",pid=51,fd=3),("nginx",pid=50,fd=3))
LISTEN    0         32                       *:21                     *:*        users:(("vsftpd",pid=47,fd=3))
LISTEN    0         128                   [::]:22                  [::]:*        users:(("sshd",pid=44,fd=4))
```

Quatre programmes écoutent en TCP : `sshd` sur le port 22, `nginx` sur le port 80, `vsftpd` sur le port 21, et `systemd-resolve` sur le port 53, mais seulement à l'adresse `127.0.0.53`, celle de la boucle locale : il ne répond qu'aux programmes de la machine elle-même. Les trois autres sont nos portes sur le réseau.

::: question
SSH et le Web sont nécessaires. Mais le FTP ? Qui s'en sert ?
:::

Plus personne. Souvenez-vous du chapitre 4 : Camille se rappelait vaguement que « le laboratoire d'analyses envoyait des fichiers par là, avant ». Renseignement pris, le laboratoire envoie ses résultats par courriel depuis des années. Au chapitre 17, nous avons supprimé la règle UFW qui ouvrait son port : le service tourne donc pour rien, derrière une porte que le pare-feu tient fermée. C'est précisément la situation dangereuse. Le jour où quelqu'un rouvrira le port « juste pour un essai », il trouvera derrière un vieux serveur dont personne ne s'occupe plus.

### La preuve par la capture

Au chapitre 4, je vous ai promis de vous montrer pourquoi le FTP est si mal vu. Voici la démonstration. Nous allons écouter le trafic avec `tcpdump`, l'outil de capture de paquets, pendant qu'une connexion FTP a lieu. Pour ne pas dépendre du pare-feu, tout se passe sur le serveur lui-même, sur l'interface de boucle locale `lo` :

- `tcpdump -i lo -c 30 -w /tmp/ftp.pcap tcp port 21 &` enregistre dans un fichier (`-w`) les 30 premiers paquets (`-c 30`) qui passent par le port 21, et tourne en arrière-plan grâce au `&` final ;
- `curl` se connecte au serveur FTP en tant que Camille, avec son mot de passe, et liste son dossier personnel ;
- enfin, `tcpdump -r` relit la capture, `-A` affiche le contenu des paquets en texte, et `grep` ne garde que les lignes intéressantes.

```console
root@srv-tilleuls:~# tcpdump -i lo -c 30 -w /tmp/ftp.pcap tcp port 21 &
[1] 55
tcpdump: listening on lo, link-type EN10MB (Ethernet), snapshot length 262144 bytes
root@srv-tilleuls:~# curl -s ftp://camille:Camille2024@127.0.0.1/
-rw-r--r--    1 1000     1001          220 Dec 23 14:00 .bash_logout
-rw-r--r--    1 1000     1001         3771 Dec 23 14:00 .bashrc
-rw-r--r--    1 1000     1001          807 Dec 23 14:00 .profile
-rw-------    1 1000     1001           28 Dec 23 14:00 .bash_history
drwx------    2 1000     1001         4096 Dec 23 14:00 .ssh
30 packets captured
30 packets received by filter
0 packets dropped by kernel
root@srv-tilleuls:~# tcpdump -r /tmp/ftp.pcap -A | grep -E "USER|PASS|230 "
reading from file /tmp/ftp.pcap, link-type EN10MB (Ethernet), snapshot length 262144
16:00:49.726000 IP localhost.35226 > localhost.ftp: Flags [P.], seq 1:15, ack 21, win 511, options [nop,nop,TS val 7231100 ecr 7231100], length 14: FTP: USER camille
.nV|.nV|USER camille
16:00:49.726000 IP localhost.35226 > localhost.ftp: Flags [P.], seq 15:33, ack 55, win 511, options [nop,nop,TS val 7231100 ecr 7231100], length 18: FTP: PASS Camille2024
.nV|.nV|PASS Camille2024
16:00:49.726000 IP localhost.ftp > localhost.35226: Flags [P.], seq 55:78, ack 33, win 511, options [nop,nop,TS val 7231100 ecr 7231100], length 23: FTP: 230 Login successful.
.nV|.nV|230 Login successful.
[1]+  Done                    tcpdump -i lo -c 30 -w /tmp/ftp.pcap tcp port 21
```

Tout y est, en toutes lettres : `USER camille`, puis `PASS Camille2024`, et la réponse du serveur, `230 Login successful`. Quiconque peut observer le réseau entre un client et ce serveur (un poste infecté sur le même réseau, un équipement compromis, un câble branché au mauvais endroit) lit le mot de passe comme nous venons de le faire. Et ce mot de passe, c'est celui du compte de Camille, celui qui a le droit d'utiliser `sudo`.

::: info
Vous vous demandez peut-être pourquoi le mot de passe de Camille fonctionne encore, alors qu'au chapitre 12 nous avons interdit les mots de passe à SSH. C'est justement le problème : `PasswordAuthentication no` est un réglage de `sshd`, pas du système. Le serveur FTP vérifie les mots de passe lui-même, par PAM, et il ne lit pas la configuration de SSH. Chaque service est une porte, avec sa propre serrure.
:::

### Arrêter un service

Regardons d'abord ce que systemd sait de `vsftpd` :

```console
root@srv-tilleuls:~# systemctl status vsftpd
● vsftpd.service - vsftpd FTP server
     Loaded: loaded (/lib/systemd/system/vsftpd.service; enabled; vendor preset: enabled)
     Active: active (running) since Wed 2026-12-23 16:00:35 UTC; 14s ago
   Main PID: 47 (vsftpd)
      Tasks: 1 (limit: 4665)
     Memory: 4.0M
        CPU: 0
     CGroup: /system.slice/vsftpd.service
             └─47 /usr/sbin/vsftpd /etc/vsftpd.conf

Dec 23 16:00:35 srv-tilleuls systemd[1]: Started vsftpd FTP server.
```

La ligne `Loaded` dit d'où vient la description du service (`/lib/systemd/system/vsftpd.service`) et, surtout, qu'il est `enabled` : **activé**, c'est-à-dire démarré automatiquement à chaque boot. `vendor preset: enabled` indique le choix par défaut d'Ubuntu, celui qui s'applique à l'installation du paquet. La ligne `Active` dit qu'il tourne en ce moment (`active (running)`).

Retenez bien la différence, car c'est le piège classique :

- **arrêter** un service (`systemctl stop`) l'arrête maintenant, mais il redémarrera au prochain boot ;
- **désactiver** un service (`systemctl disable`) l'empêche de démarrer au boot, mais ne l'arrête pas s'il tourne.

Il faut donc les deux. L'option `--now` de `disable` fait les deux à la fois. Vérifions avant et après, depuis le serveur lui-même, avec `nc` sur l'adresse de boucle locale (UFW laisse toujours passer ce trafic interne) :

```console
root@srv-tilleuls:~# nc -zv 127.0.0.1 21
Connection to 127.0.0.1 21 port [tcp/ftp] succeeded!
root@srv-tilleuls:~# systemctl disable --now vsftpd
Synchronizing state of vsftpd.service with SysV service script with /lib/systemd/systemd-sysv-install.
Executing: /lib/systemd/systemd-sysv-install disable vsftpd
Removed /etc/systemd/system/multi-user.target.wants/vsftpd.service.
root@srv-tilleuls:~# systemctl is-active vsftpd
inactive
root@srv-tilleuls:~# systemctl is-enabled vsftpd
disabled
root@srv-tilleuls:~# nc -zv 127.0.0.1 21
nc: connect to 127.0.0.1 port 21 (tcp) failed: Connection refused
```

Les deux premières lignes sont une politesse envers le passé : avant systemd, Linux démarrait ses services avec des scripts rangés dans `/etc/init.d` (le système « SysV »). Le paquet `vsftpd` en livre encore un, alors `systemctl` prévient aussi l'ancien mécanisme (`Synchronizing state…`) avant de faire son propre travail.

Puis `systemctl disable` a supprimé un **lien symbolique** dans le dossier `multi-user.target.wants`. C'est ainsi que systemd sait quoi démarrer : au boot, il atteint l'étape `multi-user.target` (« système multi-utilisateur prêt »), et démarre tout ce qui est rangé dans son dossier `.wants` (« veut »). Plus de lien, plus de démarrage. Et `nc` se voit maintenant refuser la connexion : il n'y a plus personne derrière le port 21.

### Et si Julien essayait ?

Un doute nous prend : si un simple `systemctl` suffit à éteindre un service, Julien pourrait-il éteindre le pare-feu ou le gardien ? Essayons avec son compte :

```console
julien@srv-tilleuls:~$ systemctl is-active fail2ban
active
julien@srv-tilleuls:~$ systemctl stop fail2ban
Failed to stop fail2ban.service: Interactive authentication required.
See system logs and 'systemctl status fail2ban.service' for details.
julien@srv-tilleuls:~$ systemctl disable ufw
Synchronizing state of ufw.service with SysV service script with /lib/systemd/systemd-sysv-install.
Executing: /lib/systemd/systemd-sysv-install disable ufw
Failed to reload daemon: Interactive authentication required.
update-rc.d: error: Permission denied
julien@srv-tilleuls:~$ systemctl is-active fail2ban
active
```

Julien peut **regarder** (l'état d'un service n'est pas un secret), mais pas **toucher**. Et ce n'est pas `sudo` qui l'arrête ici, puisqu'il ne l'a pas utilisé ! `systemctl` ne fait que transmettre une demande à systemd, et systemd consulte un arbitre, **polkit**, qui connaît la règle : pour changer l'état d'un service, il faut le mot de passe d'un administrateur, c'est-à-dire d'un membre du groupe `sudo`.

Assis devant l'écran du serveur, Julien verrait donc polkit lui poser la question, avec un titre en rouge : `AUTHENTICATING FOR org.freedesktop.systemd1.manage-units`, puis `Authenticating as: camille`, puis `Password:`. C'est le mot de passe de **Camille** qui est demandé, pas le sien. Ici, la commande est exécutée sans personne au clavier pour répondre, et systemd le dit franchement : `Interactive authentication required`, « il faudrait que quelqu'un s'authentifie ». Pour `disable`, Julien ne va même pas jusque-là : `systemctl` commence par l'ancien script de `/etc/init.d`, dont les liens appartiennent à root, et tout s'arrête sur `Permission denied`.

::: warning
Si cette question apparaît un jour sur votre écran alors que vous n'avez rien demandé, ne tapez surtout pas votre mot de passe par réflexe : lisez d'abord **quelle action** est demandée, et pour **quel** service.
:::

### Masquer un service

Un service désactivé peut encore être démarré à la main, ou par un autre service qui en dépendrait. Pour l'interdire tout à fait, systemd propose de le **masquer** :

```console
root@srv-tilleuls:~# systemctl mask vsftpd
Created symlink /etc/systemd/system/vsftpd.service → /dev/null.
root@srv-tilleuls:~# systemctl start vsftpd
Failed to start vsftpd.service: Unit vsftpd.service is masked.
root@srv-tilleuls:~# systemctl status vsftpd
○ vsftpd.service
     Loaded: masked (Reason: Unit vsftpd.service is masked.)
     Active: inactive (dead) since Wed 2026-12-23 16:00:49 UTC; now

Dec 23 16:00:35 srv-tilleuls systemd[1]: Started vsftpd FTP server.
Dec 23 16:00:49 srv-tilleuls systemd[1]: Stopping vsftpd FTP server...
Dec 23 16:00:49 srv-tilleuls systemd[1]: vsftpd.service: Deactivated successfully.
Dec 23 16:00:49 srv-tilleuls systemd[1]: Stopped vsftpd FTP server.
```

Masquer, c'est remplacer la description du service par un lien vers `/dev/null`, le « trou noir » de Linux. systemd ne trouve plus rien à démarrer, et le dit : `Unit vsftpd.service is masked`. La ligne `Loaded` l'annonce aussi, avec la raison. C'est la bonne solution pour un service qu'on doit garder installé, mais qui ne doit démarrer sous aucun prétexte.

### Désinstaller

Mais nous, nous n'avons plus du tout besoin du FTP. Alors autant faire le ménage complet : on démasque (sans quoi le lien vers `/dev/null` resterait derrière nous), puis on **purge** le paquet, ce qui retire le programme et ses fichiers de configuration :

```console
root@srv-tilleuls:~# systemctl unmask vsftpd
Removed /etc/systemd/system/vsftpd.service.
root@srv-tilleuls:~# apt purge -y vsftpd
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following packages will be REMOVED:
  vsftpd*
0 upgraded, 0 newly installed, 1 to remove and 82 not upgraded.
Removing vsftpd (3.0.5-0ubuntu1.1) ...
Purging configuration files for vsftpd (3.0.5-0ubuntu1.1) ...
root@srv-tilleuls:~# ls /etc/vsftpd.conf
ls: cannot access '/etc/vsftpd.conf': No such file or directory
root@srv-tilleuls:~# systemctl status vsftpd
Unit vsftpd.service could not be found.
```

Le fichier de configuration `/etc/vsftpd.conf` a disparu, et systemd ne connaît plus le service. Le code qui n'est pas sur le disque ne peut ni être attaqué, ni être réactivé par erreur.

::: warning
Avant de désinstaller un service sur un vrai serveur, assurez-vous que personne ne s'en sert ! Regardez s'il a des connexions en cours (`ss -tnp`), demandez autour de vous, et commencez éventuellement par un simple `disable --now` : si le téléphone sonne le lendemain, un `enable --now` remet tout en place.
:::

### Les services endormis

Un paquet installé n'est pas forcément un service qui tourne. Cherchons ce qui dort sur le serveur. Au chapitre 4, `dpkg -l` nous avait montré la liste des paquets ; filtrons-la sur `snmp` et `telnet`, deux noms qui doivent toujours attirer l'œil :

```console
root@srv-tilleuls:~# dpkg -l | grep -E "snmp|telnet"
ii  inetutils-telnet                 2:2.2-2                                       amd64        telnet client
ii  snmp                             5.9.1+dfsg-1ubuntu2.8                         amd64        SNMP (Simple Network Management Protocol) applications
ii  snmpd                            5.9.1+dfsg-1ubuntu2.8                         amd64        SNMP (Simple Network Management Protocol) agents
ii  snmptrapd                        5.9.1+dfsg-1ubuntu2.8                         amd64        SNMP trap daemon
root@srv-tilleuls:~# systemctl is-enabled snmpd
disabled
root@srv-tilleuls:~# systemctl is-active snmpd
inactive
root@srv-tilleuls:~# apt purge -y snmpd snmptrapd
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following packages will be REMOVED:
  snmpd* snmptrapd*
0 upgraded, 0 newly installed, 2 to remove and 80 not upgraded.
Removing snmpd (5.9.1+dfsg-1ubuntu2.8) ...
Purging configuration files for snmpd (5.9.1+dfsg-1ubuntu2.8) ...
Removing snmptrapd (5.9.1+dfsg-1ubuntu2.8) ...
Purging configuration files for snmptrapd (5.9.1+dfsg-1ubuntu2.8) ...
```

SNMP (*Simple Network Management Protocol*) sert à superviser des équipements à distance : un outil de surveillance interroge l'agent `snmpd`, qui lui répond l'état de la machine, et `snmptrapd` reçoit les alertes que les équipements lui envoient. Ces deux démons sont installés, mais ils sont `disabled` et `inactive` : ils ne démarrent pas et ne tournent pas. Ils ne font donc courir aucun risque… aujourd'hui. Mais un service qui dort peut être réveillé, par erreur ou par malveillance, et un agent SNMP mal réglé livre volontiers beaucoup d'informations sur la machine. La clinique n'a pas d'outil de supervision : nous purgeons les deux démons.

::: info
Les paquets `snmp` et `inetutils-telnet`, eux, contiennent des **clients**, pas des serveurs : un client n'ouvre aucune porte, il ne fait que frapper à celles des autres. Ils ne posent donc pas de problème de sécurité en soi, et le client `telnet` est même bien pratique pour tester un port à la main. Nous les gardons. Ce qu'il faut traquer, c'est un **serveur** telnet (`telnetd`), qui ferait circuler les mots de passe en clair exactement comme le FTP.
:::

### Les états d'une unité

Vous avez croisé trois états pour une unité : `enabled`, `disabled` et `masked`. Il en existe un quatrième, très courant, que montre la commande `systemctl list-unit-files`. Celle-ci liste les fichiers d'unité installés, avec leur état de démarrage. Regardons ceux qui concernent les mises à jour automatiques d'Ubuntu, dont nous parlerons au chapitre suivant :

```console
root@srv-tilleuls:~# systemctl list-unit-files apt-daily.service apt-daily.timer
UNIT FILE         STATE   VENDOR PRESET
apt-daily.service static  -
apt-daily.timer   enabled enabled

2 unit files listed.
root@srv-tilleuls:~# systemctl cat apt-daily.timer
# /lib/systemd/system/apt-daily.timer
[Unit]
Description=Daily apt download activities

[Timer]
OnCalendar=*-*-* 6,18:00
RandomizedDelaySec=12h
Persistent=true

[Install]
WantedBy=timers.target
```

Deux unités portent le même nom, avec deux suffixes différents :

- `apt-daily.service` est le service qui télécharge la liste des mises à jour. Il est `static` : sa description ne contient pas de section `[Install]`, il ne peut donc être ni activé ni désactivé. Il n'est pas fait pour démarrer au boot, mais pour être lancé par autre chose ;
- `apt-daily.timer` est un **minuteur** (*timer*). Il est `enabled`, et sa section `[Timer]` dit quand il se déclenche : `OnCalendar=*-*-* 6,18:00`, c'est-à-dire tous les jours (`*-*-*`) à 6 h et à 18 h, avec un délai aléatoire de 12 heures au plus (`RandomizedDelaySec`) pour que tous les serveurs du monde n'interrogent pas les dépôts d'Ubuntu à la même seconde. Quand il se déclenche, il démarre le service du même nom.

Un minuteur, c'est la façon moderne de faire ce que faisait `cron`. Pensez à les inclure dans votre inventaire : une tâche planifiée est un programme qui tourne, lui aussi.

### Le bilan

Refaisons l'inventaire du début :

```console
root@srv-tilleuls:~# systemctl list-units --type=service --state=running
  UNIT                        LOAD   ACTIVE SUB     DESCRIPTION
  atd.service                 loaded active running Deferred execution scheduler
  chrony.service              loaded active running chrony, an NTP client/server
  cron.service                loaded active running Regular background program processing daemon
  dbus.service                loaded active running D-Bus System Message Bus
  fail2ban.service            loaded active running Fail2Ban Service
  nginx.service               loaded active running A high performance web server and a reverse proxy server
  rsyslog.service             loaded active running System Logging Service
  ssh.service                 loaded active running OpenBSD Secure Shell server
  systemd-journald.service    loaded active running Journal Service
  systemd-logind.service      loaded active running User Login Management
  systemd-networkd.service    loaded active running Network Configuration
  systemd-resolved.service    loaded active running Network Name Resolution
  unattended-upgrades.service loaded active running Unattended Upgrades Shutdown

LOAD   = Reflects whether the unit definition was properly loaded.
ACTIVE = The high-level unit activation state, i.e. generalization of SUB.
SUB    = The low-level unit activation state, values depend on unit type.
13 loaded units listed.
root@srv-tilleuls:~# ss -tlnp
State     Recv-Q    Send-Q       Local Address:Port        Peer Address:Port    Process
LISTEN    0         4096         127.0.0.53%lo:53               0.0.0.0:*        users:(("systemd-resolve",pid=39,fd=4))
LISTEN    0         128                0.0.0.0:22               0.0.0.0:*        users:(("sshd",pid=44,fd=3))
LISTEN    0         511                0.0.0.0:80               0.0.0.0:*        users:(("nginx",pid=52,fd=3),("nginx",pid=51,fd=3),("nginx",pid=50,fd=3))
LISTEN    0         128                   [::]:22                  [::]:*        users:(("sshd",pid=44,fd=4))
```

Treize services au lieu de quatorze, et trois programmes qui écoutent en TCP au lieu de quatre : `sshd` et `nginx` pour le réseau, `systemd-resolve` pour la machine elle-même. Chaque programme restant a une raison d'être, que vous savez expliquer. C'est le but de cet exercice : pas un serveur vide, mais un serveur dont on connaît chaque recoin.

::: summary
- **Ce qui ne tourne pas ne peut pas être attaqué** : on retire tout service inutile, même derrière un pare-feu.
- `systemctl list-units --type=service --state=running` liste les services qui tournent ; `ss -tlnp` dit lesquels écoutent, et sur quelle adresse.
- `stop` arrête maintenant, `disable` empêche le démarrage au boot : `disable --now` fait les deux.
- Un utilisateur ordinaire peut lire l'état des services, mais **polkit** exige le mot de passe d'un administrateur pour les changer.
- `mask` interdit tout démarrage (la description est remplacée par un lien vers `/dev/null`) ; `unmask` l'annule.
- `apt purge` retire le paquet et sa configuration ; c'est la solution quand un service ne sert plus.
- Un paquet installé peut contenir un service qui dort (`disabled`, `inactive`) : il fait partie de l'inventaire.
- Une unité `static` n'a pas de section `[Install]` : elle est lancée par une autre, par exemple un **minuteur** (`.timer`).
:::
