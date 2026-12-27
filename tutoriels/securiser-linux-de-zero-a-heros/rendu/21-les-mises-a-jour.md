## Les mises à jour

Imaginez une serrure dont le fabricant découvre qu'elle s'ouvre avec un simple trombone. Il fabrique une pièce de rechange, l'envoie gratuitement à tous ses clients… et publie, pour être honnête, la description du défaut. À partir de ce jour, deux sortes de portes existent : celles où la pièce a été posée, et celles où n'importe qui sachant lire peut entrer avec un trombone.

C'est exactement ainsi que vivent les logiciels. Quand une faille est découverte dans OpenSSH, dans sudo ou dans bash, l'éditeur publie un correctif **et** un avis de sécurité qui décrit le problème. Les attaquants lisent ces avis aussi bien que vous, et ils écrivent souvent leur outil d'attaque dans les jours qui suivent. Un serveur qui n'applique pas ses mises à jour n'est donc pas « un peu moins sûr » : il porte une faille **connue de tous**, la pire espèce qui soit.

Dans ce chapitre, nous allons apprendre à savoir ce qui attend une mise à jour, d'où viennent les paquets, comment les installer sans mauvaise surprise, et comment confier les correctifs de sécurité à la machine elle-même. Tout se passe sur `SRV-TILLEULS`, en tant que `root`.

### Ce que voit l'attaquant

Commençons par nous mettre à la place de l'adversaire. Avant même de demander un mot de passe ou une clé, un serveur SSH se présente : la toute première chose qu'il envoie est une ligne de texte, sa **chaîne d'identification**, qui donne la version du protocole et celle du logiciel. Demandons d'abord sa version au client `ssh` de la machine, puis lisons cette fameuse ligne en nous connectant au port 22 avec `nc`, qui affiche ce que le serveur envoie :

```console
root@srv-tilleuls:~# ssh -V
OpenSSH_8.9p1 Ubuntu-3ubuntu0.6, OpenSSL 3.0.2 15 Mar 2022
root@srv-tilleuls:~# nc -w 2 127.0.0.1 22 </dev/null | head -n 1
SSH-2.0-OpenSSH_8.9p1 Ubuntu-3ubuntu0.6
```

La ligne `SSH-2.0-OpenSSH_8.9p1 Ubuntu-3ubuntu0.6` n'apprend pas seulement qu'il s'agit d'OpenSSH 8.9 : le suffixe `3ubuntu0.6` dit **exactement** quelle révision du paquet Ubuntu tourne sur la machine. Il suffit à un attaquant de comparer ce numéro avec la liste des avis de sécurité d'Ubuntu pour savoir quels correctifs n'ont pas été appliqués. Personne n'a besoin de se connecter pour le savoir : n'importe qui peut lire cette bannière.

::: question
Ne pourrait-on pas simplement cacher ce numéro ?
:::

Ce serait soigner le thermomètre au lieu de la fièvre. Le protocole SSH exige que le serveur annonce sa version, et d'autres indices trahissent de toute façon un logiciel ancien. Retenez ce principe : **on ne cache pas une faille, on la corrige.** Voyons comment.

### D'où viennent les paquets

Sur Ubuntu, les logiciels arrivent par **paquets**, et les paquets viennent de **dépôts** (*repositories*) : des serveurs qui les mettent à disposition. La liste des dépôts que consulte la machine se trouve dans `/etc/apt/sources.list`. Affichons-la sans ses lignes de commentaires ni ses lignes vides :

```console
root@srv-tilleuls:~# grep -v "^#" /etc/apt/sources.list | grep -v "^$"
deb http://archive.ubuntu.com/ubuntu jammy main restricted
deb http://archive.ubuntu.com/ubuntu jammy-updates main restricted
deb http://archive.ubuntu.com/ubuntu jammy universe
deb http://archive.ubuntu.com/ubuntu jammy-updates universe
deb http://archive.ubuntu.com/ubuntu jammy multiverse
deb http://archive.ubuntu.com/ubuntu jammy-updates multiverse
deb http://archive.ubuntu.com/ubuntu jammy-backports main restricted universe multiverse
deb http://security.ubuntu.com/ubuntu jammy-security main restricted
deb http://security.ubuntu.com/ubuntu jammy-security universe
deb http://security.ubuntu.com/ubuntu jammy-security multiverse
```

Chaque ligne suit le même modèle : `deb`, l'adresse du dépôt, une **suite**, puis une ou plusieurs **sections**. Les suites sont les plus importantes à comprendre :

- `jammy` est la version d'Ubuntu telle qu'elle a été publiée en avril 2022 (*jammy* est le petit nom d'Ubuntu 22.04). Son contenu ne change plus jamais ;
- `jammy-updates` reçoit les corrections de bogues ordinaires, publiées après la sortie ;
- `jammy-security` reçoit les **correctifs de sécurité**. Remarquez qu'elle vient d'un autre serveur, `security.ubuntu.com`, géré directement par l'équipe de sécurité d'Ubuntu ;
- `jammy-backports` propose des versions plus récentes de certains logiciels. Rien n'y est installé si vous ne le demandez pas explicitement.

Les sections, elles, trient les paquets selon leur origine : `main` pour ceux qu'Ubuntu maintient officiellement, `universe` pour ceux de la communauté, `restricted` et `multiverse` pour les logiciels qui ne sont pas entièrement libres.

::: warning
N'ajoutez jamais un dépôt trouvé au hasard d'un forum. Un dépôt peut installer n'importe quel programme sur votre serveur, avec les droits de `root`. Ajouter un dépôt, c'est donner les clés de la maison à la personne qui le gère.
:::

### Qu'est-ce qui attend ?

Le gestionnaire de paquets `apt` ne demande pas en permanence aux dépôts ce qu'ils contiennent : il en garde une copie locale, qu'il faut rafraîchir. C'est le rôle de `apt update`. Cette commande **n'installe rien** : elle met seulement à jour la liste des paquets disponibles.

```console
root@srv-tilleuls:~# apt update
Hit:1 http://archive.ubuntu.com/ubuntu jammy InRelease
Hit:2 http://archive.ubuntu.com/ubuntu jammy-updates InRelease
Hit:3 http://archive.ubuntu.com/ubuntu jammy-backports InRelease
Hit:4 http://security.ubuntu.com/ubuntu jammy-security InRelease
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
80 packages can be upgraded. Run 'apt list --upgradable' to see them.
```

Les quatre lignes `Hit` correspondent aux quatre suites de notre fichier : `apt` a interrogé chacune d'elles. Et la dernière ligne annonce la couleur : 80 paquets ont une version plus récente que celle installée. Demandons lesquels, en ne gardant que trois exemples parlants :

```console
root@srv-tilleuls:~# apt list --upgradable 2>/dev/null | grep -E "^(openssh-server|sudo|chrony)/"
chrony/jammy-updates 4.2-2ubuntu2.1 amd64 [upgradable from: 4.2-2ubuntu2]
openssh-server/jammy-updates,jammy-security 1:8.9p1-3ubuntu0.18 amd64 [upgradable from: 1:8.9p1-3ubuntu0.6]
sudo/jammy-updates,jammy-security 1.9.9-1ubuntu2.8 amd64 [upgradable from: 1.9.9-1ubuntu2.4]
```

Chaque ligne se lit ainsi : le nom du paquet, la ou les suites qui proposent la nouvelle version, cette nouvelle version, et entre crochets la version installée. Comparez les deux premières lignes :

- `chrony` vient seulement de `jammy-updates` : c'est une correction de bogue ordinaire ;
- `openssh-server`, comme `sudo`, est proposé par `jammy-security` : c'est un **correctif de sécurité**. Notre serveur SSH, celui qui est exposé au réseau, tourne avec une révision `0.6` alors que la `0.18` existe. Douze révisions de retard !

Ubuntu fait d'ailleurs ce compte à votre place. Après chaque `apt update`, il range un résumé dans un fichier, et l'affiche à toute personne qui se connecte :

```console
root@srv-tilleuls:~# cat /var/lib/update-notifier/updates-available
Expanded Security Maintenance for Applications is not enabled.

82 updates can be applied immediately.
66 of these updates are standard security updates.
To see these additional updates run: apt list --upgradable

Enable ESM Apps to receive additional future security updates.
See https://ubuntu.com/esm or run: sudo pro status
```

C'est l'un des petits scripts du répertoire `/etc/update-motd.d` qui s'en charge. Si votre serveur vous annonce des dizaines de *standard security updates* à chaque connexion, vous savez maintenant ce que cela veut dire. La mention *Expanded Security Maintenance* désigne un service complémentaire de Canonical, l'éditeur d'Ubuntu, dont nous n'aurons pas besoin ici.

Pour voir le détail d'un paquet, `apt-cache policy` affiche toutes les versions connues, avec leur provenance :

```console
root@srv-tilleuls:~# apt-cache policy openssh-server
openssh-server:
  Installed: 1:8.9p1-3ubuntu0.6
  Candidate: 1:8.9p1-3ubuntu0.18
  Version table:
     1:8.9p1-3ubuntu0.18 500
        500 http://archive.ubuntu.com/ubuntu jammy-updates/main amd64 Packages
        500 http://security.ubuntu.com/ubuntu jammy-security/main amd64 Packages
 *** 1:8.9p1-3ubuntu0.6 100
        100 /var/lib/dpkg/status
     1:8.9p1-3 500
        500 http://archive.ubuntu.com/ubuntu jammy/main amd64 Packages
```

La ligne `Installed` donne la version installée, `Candidate` celle qu'`apt` installerait. Dans le tableau, les trois étoiles `***` marquent la version installée. Le nombre devant chaque source est une **priorité** : 500 pour un dépôt ordinaire, 100 pour `/var/lib/dpkg/status`, qui n'est pas un dépôt mais la liste de ce qui est installé sur la machine. `apt` choisit la version la plus récente parmi les sources de priorité la plus haute.

### Lire un numéro de version

Plus récent, d'accord, mais comment `apt` sait-il que `0ubuntu0.18` vient après `0ubuntu0.6`, alors que « 1 » vient avant « 6 » dans l'ordre alphabétique ? Parce qu'un numéro de version Debian a sa propre grammaire. Il se découpe en trois morceaux, `époque:version-révision` :

- l'**époque** (le `1:` devant `8.9p1`), souvent absente, sert à repartir de zéro quand un projet change sa façon de numéroter : elle l'emporte sur tout le reste ;
- la **version** est celle du projet d'origine (ici, OpenSSH 8.9p1) ;
- la **révision**, après le dernier tiret, est celle du paquet : `3ubuntu0.18` signifie « troisième version du paquet Debian, retouchée par Ubuntu, correctif numéro 18 ».

Les chiffres se comparent comme des nombres, et non caractère par caractère. La commande `dpkg --compare-versions` applique ces règles et répond par son code de retour, ce qui permet de l'utiliser avec `&&` :

```console
root@srv-tilleuls:~# dpkg --compare-versions 1:8.9p1-3ubuntu0.18 gt 1:8.9p1-3ubuntu0.6 && echo "0.18 vient après 0.6"
0.18 vient après 0.6
root@srv-tilleuls:~# dpkg --compare-versions 2.0~rc1 lt 2.0 && echo "2.0~rc1 vient avant 2.0"
2.0~rc1 vient avant 2.0
root@srv-tilleuls:~# dpkg --compare-versions 1:1.0 gt 9.9 && echo "l'époque l'emporte"
l'époque l'emporte
```

La deuxième ligne montre une règle surprenante : le tilde `~` passe **avant** tout le reste, même avant la fin du numéro. C'est ainsi qu'une version de test `2.0~rc1` (*release candidate*) vient avant la version finale `2.0`.

### Essayer avant d'appliquer

Avant de modifier un serveur de production, on aime savoir ce qui va se passer. L'option `-s` (*simulate*) d'`apt-get` déroule la mise à jour **sans rien toucher**. Chaque paquet donne une ligne `Inst` (installation) et une ligne `Conf` (configuration) ; filtrons celles d'OpenSSH :

```console
root@srv-tilleuls:~# apt-get -s upgrade | grep -E "^(Inst|Conf) openssh-server"
Inst openssh-server [1:8.9p1-3ubuntu0.6] (1:8.9p1-3ubuntu0.18 Ubuntu:22.04/jammy-updates, Ubuntu:22.04/jammy-security [amd64])
Conf openssh-server (1:8.9p1-3ubuntu0.18 Ubuntu:22.04/jammy-updates, Ubuntu:22.04/jammy-security [amd64])
```

Entre crochets, la version actuelle ; entre parenthèses, la nouvelle et les dépôts qui la fournissent. Rien n'a été installé : la simulation est sans danger, vous pouvez la lancer aussi souvent que vous voulez.

### Les mises à jour automatiques

Nous pourrions installer tout cela à la main. Mais soyons réalistes : Camille ne va pas se connecter chaque matin au serveur pour vérifier s'il y a des correctifs. Les failles, elles, ne prennent pas de vacances. La bonne pratique est donc de laisser la machine installer **elle-même** les correctifs de sécurité, et de garder pour soi les autres mises à jour.

Ubuntu fournit pour cela le paquet `unattended-upgrades` (« mises à niveau sans surveillance »), installé d'office. Il se règle par deux fichiers du dossier `/etc/apt/apt.conf.d/` :

```console
root@srv-tilleuls:~# cat /etc/apt/apt.conf.d/20auto-upgrades
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
root@srv-tilleuls:~# grep -v "^\s*//" /etc/apt/apt.conf.d/50unattended-upgrades | grep -v "^\s*$"
Unattended-Upgrade::Allowed-Origins {
	"${distro_id}:${distro_codename}";
	"${distro_id}:${distro_codename}-security";
	"${distro_id}ESMApps:${distro_codename}-apps-security";
	"${distro_id}ESM:${distro_codename}-infra-security";
};
Unattended-Upgrade::Package-Blacklist {
};
Unattended-Upgrade::DevRelease "auto";
```

Le premier fichier, `20auto-upgrades`, active le mécanisme. Ses deux lignes valent `"1"`, c'est-à-dire « tous les jours » : rafraîchir la liste des paquets (`Update-Package-Lists`), puis lancer les mises à niveau automatiques (`Unattended-Upgrade`). Mettre `"0"` les désactive.

Le second, `50unattended-upgrades`, dit **quoi** installer. La liste `Allowed-Origins` (origines autorisées) énumère les suites dont les paquets peuvent être installés sans vous : `${distro_id}` sera remplacé par `Ubuntu` et `${distro_codename}` par `jammy`. On y trouve `jammy` (qui ne change plus), `jammy-security`, et deux suites du service payant *Ubuntu Pro* (les lignes `ESM`) que la clinique n'utilise pas. Remarquez ce qui **manque** : `jammy-updates`. Par défaut, seuls les correctifs de sécurité s'installent seuls. C'est un choix prudent, que nous garderons.

Qui lance tout cela ? Souvenez-vous des minuteurs du chapitre précédent :

```console
root@srv-tilleuls:~# systemctl list-timers apt-daily.timer apt-daily-upgrade.timer
NEXT                        LEFT     LAST                        PASSED      UNIT                    ACTIVATES
Wed 2026-12-23 22:06:56 UTC 6h left  Wed 2026-12-23 13:59:59 UTC 2h 0min ago apt-daily.timer         apt-daily.service
Thu 2026-12-24 06:16:15 UTC 14h left Wed 2026-12-23 13:59:59 UTC 2h 0min ago apt-daily-upgrade.timer apt-daily-upgrade.service

2 timers listed.
Pass --all to see loaded but inactive timers, too.
```

`apt-daily.timer` rafraîchit la liste des paquets deux fois par jour, et `apt-daily-upgrade.timer` lance chaque matin, entre 6 h et 7 h, le programme `unattended-upgrade`, qui applique les règles de `50unattended-upgrades`. Les colonnes `LAST` et `PASSED` sont à `n/a` : notre serveur vient d'être démarré, les minuteurs ne se sont encore jamais déclenchés.

::: info
Pourquoi « entre 6 h et 7 h » ? L'unité demande 6 h précises, mais elle contient aussi la ligne `RandomizedDelaySec=60m` : un délai aléatoire d'une heure au plus, tiré à chaque passage, pour que tous les serveurs Ubuntu du monde ne se jettent pas sur les dépôts à la même seconde. Votre machine n'affichera donc pas la même minute que la nôtre. Pour ne pas attendre demain matin, c'est nous qui allons lancer le programme à la main, exactement comme le ferait le minuteur.
:::

### Un essai à blanc

Le programme `unattended-upgrade` accepte lui aussi une simulation, `--dry-run`. Ajoutons `-v` (*verbose*) pour qu'il raconte ce qu'il fait :

```console
root@srv-tilleuls:~# unattended-upgrade --dry-run -v
Checking if system is running on battery is skipped. Please install powermgmt-base package to check power status and skip installing updates when the system is running on battery.
Starting unattended upgrades script
Allowed origins are: o=Ubuntu,a=jammy, o=Ubuntu,a=jammy-security, o=UbuntuESMApps,a=jammy-apps-security, o=UbuntuESM,a=jammy-infra-security
Initial blacklist:
Initial whitelist (not strict):
Option --dry-run given, *not* performing real actions
Packages that will be upgraded: apache2 apparmor apt bash bind9-dnsutils bind9-host bind9-utils binutils bsdextrautils ca-certificates coreutils dbus diffutils dnsmasq dpkg fdisk file freeradius freeradius-utils freerdp2-x11 gawk gzip inetutils-telnet iputils-arping iputils-ping iputils-tracepath isc-dhcp-client kmod krb5-user libc-bin libc6 libpam-modules libpam-runtime login mount nano ncurses-bin netplan.io network-manager openssh-client openssh-server openssh-sftp-server openssl parted passwd postfix procps rsync samba sed smbclient snmp sudo sysstat systemd systemd-sysv tar unzip util-linux vim vim-tiny wget xxd zip
Writing dpkg log to /var/log/unattended-upgrades/unattended-upgrades-dpkg.log
All upgrades installed
The list of kept packages can't be calculated in dry-run mode.
```

Lisons ce compte rendu ligne à ligne :

- la première ligne signale que le paquet `powermgmt-base` est absent : sur un ordinateur portable, `unattended-upgrade` refuse de travailler sur batterie. Un serveur n'a pas de batterie, l'avertissement est sans importance ;
- `Allowed origins are` montre les origines autorisées après remplacement des variables : `o=Ubuntu,a=jammy-security` signifie « l'origine (*o*) Ubuntu, la suite (*a*, pour *archive*) jammy-security » ;
- `Initial blacklist` est vide : aucun paquet n'est exclu pour l'instant ;
- `Packages that will be upgraded` donne la liste de ce qui serait installé. On y trouve `openssh-server` et `sudo`, mais pas `chrony` : sa nouvelle version ne vient que de `jammy-updates`, qui n'est pas autorisée.

### Garder la main sur certains paquets

Parmi les paquets de la liste figure `systemd`, le chef d'orchestre de la machine. Sa mise à jour est sans risque la plupart du temps, mais il arrive qu'elle demande un redémarrage pour être complète, et Camille préfère s'en occuper elle-même, un dimanche, quand la clinique est fermée. La liste `Package-Blacklist` sert précisément à cela : les paquets qu'elle nomme ne sont **jamais** installés automatiquement.

Plutôt que de modifier `50unattended-upgrades`, qui appartient au paquet, nous créons notre propre fichier, `51clinique`. `apt` lit tous les fichiers du dossier dans l'ordre alphabétique, et une liste déclarée dans deux fichiers voit ses éléments s'additionner :

```console
root@srv-tilleuls:~# cat > /etc/apt/apt.conf.d/51clinique <<'EOF'
Unattended-Upgrade::Package-Blacklist {
    "systemd";
};
EOF
root@srv-tilleuls:~# unattended-upgrade --dry-run -v | grep -E "blacklist|will be upgraded"
Initial blacklist: systemd
Packages that will be upgraded: apache2 apparmor apt bash bind9-dnsutils bind9-host bind9-utils binutils bsdextrautils ca-certificates coreutils dbus diffutils dnsmasq dpkg fdisk file freeradius freeradius-utils freerdp2-x11 gawk gzip inetutils-telnet iputils-arping iputils-ping iputils-tracepath isc-dhcp-client kmod krb5-user libc-bin libc6 libpam-modules libpam-runtime login mount nano ncurses-bin netplan.io network-manager openssh-client openssh-server openssh-sftp-server openssl parted passwd postfix procps rsync samba sed smbclient snmp sudo sysstat tar unzip util-linux vim vim-tiny wget xxd zip
```

`Initial blacklist: systemd`, et `systemd` a disparu de la liste. Mais regardez bien : `systemd-sysv` aussi ! Chaque élément de la liste noire est une **expression régulière** comparée au **début** du nom du paquet. `systemd` attrape donc tous les paquets dont le nom commence par `systemd`. Pour viser un seul paquet, il faudrait écrire `"systemd$"`, le `$` marquant la fin du nom.

Cette liste ne concerne que `unattended-upgrade` : un `apt upgrade` lancé à la main mettrait `systemd` à jour comme le reste. Pour retenir un paquet **dans tous les cas**, il existe `apt-mark hold` (*hold* : retenir) :

```console
root@srv-tilleuls:~# apt-mark hold rsyslog
rsyslog set on hold.
root@srv-tilleuls:~# apt-mark showhold
rsyslog
root@srv-tilleuls:~# apt-mark unhold rsyslog
Canceled hold on rsyslog.
```

Tant qu'un paquet est retenu, `apt upgrade` le laisse de côté et le signale sous le titre `The following packages have been kept back`. C'est utile quand une nouvelle version casse un logiciel dont la clinique dépend. Mais un paquet retenu ne reçoit plus non plus ses correctifs de sécurité : `apt-mark showhold` rappelle ce qui attend, et `unhold` le libère. Nous venons de le faire, car nous n'avons aucune raison de retenir `rsyslog`.

::: remember
Ne modifiez pas les fichiers de configuration fournis par un paquet quand vous pouvez ajouter le vôtre à côté. Lors d'une mise à jour du paquet, votre fichier reste intact, et vous retrouvez d'un coup d'œil tout ce que **vous** avez changé.
:::

### Pour de bon

Lançons maintenant `unattended-upgrade` pour de vrai, sans option, comme le ferait le minuteur :

```console
root@srv-tilleuls:~# unattended-upgrade
root@srv-tilleuls:~# echo $?
0
root@srv-tilleuls:~# tail -n 3 /var/log/unattended-upgrades/unattended-upgrades.log
2026-12-23 16:00:51,726 INFO All upgrades installed
2026-12-23 16:00:51,726 INFO Package systemd is blacklisted.
2026-12-23 16:00:51,726 INFO Package systemd-sysv is blacklisted.
root@srv-tilleuls:~# ssh -V
OpenSSH_8.9p1 Ubuntu-3ubuntu0.18, OpenSSL 3.0.2 15 Mar 2022
```

Le programme n'affiche rien : sans `-v`, il travaille en silence, ce qui est la moindre des choses pour un programme lancé au petit matin. Son code de retour, 0, dit que tout s'est bien passé. Le récit complet est dans son journal, `/var/log/unattended-upgrades/unattended-upgrades.log`, dont les trois dernières lignes confirment l'installation et signalent les deux paquets mis de côté. Enfin, `ssh -V` le prouve : OpenSSH est passé à la révision `0.18`. Le trombone n'ouvre plus la porte.

Le journal de `unattended-upgrade` n'est pas le seul témoin. Toute installation faite par `apt` (à la main ou non) est consignée dans `/var/log/apt/history.log`, avec la date, la commande et les versions avant et après :

```console
root@srv-tilleuls:~# grep -c "^Commandline: /usr/bin/unattended-upgrade$" /var/log/apt/history.log
62
root@srv-tilleuls:~# grep "^Upgrade: openssh-server" /var/log/apt/history.log
Upgrade: openssh-server:amd64 (1:8.9p1-3ubuntu0.6, 1:8.9p1-3ubuntu0.18)
```

62 mises à jour, faites une par une : `unattended-upgrade` procède par petites étapes, pour pouvoir s'interrompre proprement si on éteint la machine en pleine mise à jour. Le jour où un service se comporte bizarrement, ce fichier est le premier à consulter : « qu'est-ce qui a changé cette nuit ? »

### Le reste, à la main

Que reste-t-il à mettre à jour ?

```console
root@srv-tilleuls:~# apt list --upgradable 2>/dev/null
Listing... Done
apparmor/jammy-updates 3.0.4-2ubuntu2.5 amd64 [upgradable from: 3.0.4-2ubuntu2.4]
base-files/jammy-updates 12ubuntu4.7 amd64 [upgradable from: 12ubuntu4]
chrony/jammy-updates 4.2-2ubuntu2.1 amd64 [upgradable from: 4.2-2ubuntu2]
dmidecode/jammy-updates 3.3-3ubuntu0.2 amd64 [upgradable from: 3.3-3]
dnsmasq/jammy-updates 2.91-0ubuntu0.22.04.2 all [upgradable from: 2.90-0ubuntu0.22.04.4]
e2fsprogs/jammy-updates 1.46.5-2ubuntu1.2 amd64 [upgradable from: 1.46.5-2ubuntu1.1]
ethtool/jammy-updates 1:5.16-1ubuntu0.2 amd64 [upgradable from: 1:5.16-1]
ifupdown/jammy-updates 0.8.36+nmu1ubuntu3.1 amd64 [upgradable from: 0.8.36+nmu1ubuntu3]
iptables/jammy-updates 1.8.7-1ubuntu5.2 amd64 [upgradable from: 1.8.7-1ubuntu5]
isc-dhcp-client/jammy-updates 4.4.1-2.3ubuntu2.4 amd64 [upgradable from: 4.4.1-2.3ubuntu2.3]
ldap-utils/jammy-updates 2.5.20+dfsg-0ubuntu0.22.04.1 amd64 [upgradable from: 2.5.18+dfsg-0ubuntu0.22.04.2]
lshw/jammy-updates 02.19.git.2021.06.19.996aaad9c7-2ubuntu0.22.04.1 amd64 [upgradable from: 02.19.git.2021.06.19.996aaad9c7-2build1]
lvm2/jammy-updates 2.03.11-2.1ubuntu5 amd64 [upgradable from: 2.03.11-2.1ubuntu4]
nano/jammy-updates 6.2-1ubuntu0.3 amd64 [upgradable from: 6.2-1ubuntu0.2]
ncat/jammy-updates 7.91+dfsg1+really7.80+dfsg1-2ubuntu0.1 amd64 [upgradable from: 7.91+dfsg1+really7.80+dfsg1-2build1]
netplan.io/jammy-updates 0.107.1-3ubuntu0.22.04.5 amd64 [upgradable from: 0.106.1-7ubuntu0.22.04.4]
nfs-common/jammy-updates 1:2.6.1-1ubuntu1.2 amd64 [upgradable from: 1:2.6.1-1ubuntu1]
nfs-kernel-server/jammy-updates 1:2.6.1-1ubuntu1.2 amd64 [upgradable from: 1:2.6.1-1ubuntu1]
nftables/jammy-updates 1.0.2-1ubuntu3.1 amd64 [upgradable from: 1.0.2-1ubuntu2]
systemd/jammy-updates,jammy-security 249.11-0ubuntu3.23 amd64 [upgradable from: 249.11-0ubuntu3]
systemd-sysv/jammy-updates,jammy-security 249.11-0ubuntu3.23 amd64 [upgradable from: 249.11-0ubuntu3]
tcpdump/jammy-updates 4.99.1-3ubuntu0.2 amd64 [upgradable from: 4.99.1-3build2]
unzip/jammy-updates 6.0-26ubuntu3.2 amd64 [upgradable from: 6.0-26ubuntu3.1]
xfsprogs/jammy-updates 5.13.0-1ubuntu2.2 amd64 [upgradable from: 5.13.0-1ubuntu2]
```

Les corrections de bogues de `jammy-updates`, qui ne sont pas autorisées à s'installer seules, et nos deux paquets `systemd`, que nous avons exclus. C'est le moment de s'en occuper, en connaissance de cause. La commande `apt upgrade` installe tout ce qui peut l'être ; elle affiche d'abord ce qu'elle va faire, puis **demande confirmation**. Répondez `Y` (ou appuyez simplement sur Entrée, puisque la majuscule désigne la réponse par défaut) :

```console
root@srv-tilleuls:~# apt upgrade
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
Calculating upgrade... Done
The following packages will be upgraded:
  apparmor base-files chrony dmidecode dnsmasq e2fsprogs ethtool ifupdown
  iptables isc-dhcp-client ldap-utils lshw lvm2 nano ncat netplan.io
  nfs-common nfs-kernel-server nftables systemd systemd-sysv tcpdump unzip
  xfsprogs
24 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.
Do you want to continue? [Y/n] Y
Preparing to unpack .../apparmor_3.0.4-2ubuntu2.5_amd64.deb ...
Unpacking apparmor (3.0.4-2ubuntu2.5) over (3.0.4-2ubuntu2.4) ...
Preparing to unpack .../base-files_12ubuntu4.7_amd64.deb ...
Unpacking base-files (12ubuntu4.7) over (12ubuntu4) ...
Preparing to unpack .../chrony_4.2-2ubuntu2.1_amd64.deb ...
Unpacking chrony (4.2-2ubuntu2.1) over (4.2-2ubuntu2) ...
Preparing to unpack .../dmidecode_3.3-3ubuntu0.2_amd64.deb ...
Unpacking dmidecode (3.3-3ubuntu0.2) over (3.3-3) ...
Preparing to unpack .../dnsmasq_2.91-0ubuntu0.22.04.2_all.deb ...
Unpacking dnsmasq (2.91-0ubuntu0.22.04.2) over (2.90-0ubuntu0.22.04.4) ...
Preparing to unpack .../e2fsprogs_1.46.5-2ubuntu1.2_amd64.deb ...
Unpacking e2fsprogs (1.46.5-2ubuntu1.2) over (1.46.5-2ubuntu1.1) ...
Preparing to unpack .../ethtool_1%3a5.16-1ubuntu0.2_amd64.deb ...
Unpacking ethtool (1:5.16-1ubuntu0.2) over (1:5.16-1) ...
Preparing to unpack .../ifupdown_0.8.36+nmu1ubuntu3.1_amd64.deb ...
Unpacking ifupdown (0.8.36+nmu1ubuntu3.1) over (0.8.36+nmu1ubuntu3) ...
Preparing to unpack .../iptables_1.8.7-1ubuntu5.2_amd64.deb ...
Unpacking iptables (1.8.7-1ubuntu5.2) over (1.8.7-1ubuntu5) ...
Preparing to unpack .../isc-dhcp-client_4.4.1-2.3ubuntu2.4_amd64.deb ...
Unpacking isc-dhcp-client (4.4.1-2.3ubuntu2.4) over (4.4.1-2.3ubuntu2.3) ...
Preparing to unpack .../ldap-utils_2.5.20+dfsg-0ubuntu0.22.04.1_amd64.deb ...
Unpacking ldap-utils (2.5.20+dfsg-0ubuntu0.22.04.1) over (2.5.18+dfsg-0ubuntu0.22.04.2) ...
Preparing to unpack .../lshw_02.19.git.2021.06.19.996aaad9c7-2ubuntu0.22.04.1_amd64.deb ...
Unpacking lshw (02.19.git.2021.06.19.996aaad9c7-2ubuntu0.22.04.1) over (02.19.git.2021.06.19.996aaad9c7-2build1) ...
Preparing to unpack .../lvm2_2.03.11-2.1ubuntu5_amd64.deb ...
Unpacking lvm2 (2.03.11-2.1ubuntu5) over (2.03.11-2.1ubuntu4) ...
Preparing to unpack .../nano_6.2-1ubuntu0.3_amd64.deb ...
Unpacking nano (6.2-1ubuntu0.3) over (6.2-1ubuntu0.2) ...
Preparing to unpack .../ncat_7.91+dfsg1+really7.80+dfsg1-2ubuntu0.1_amd64.deb ...
Unpacking ncat (7.91+dfsg1+really7.80+dfsg1-2ubuntu0.1) over (7.91+dfsg1+really7.80+dfsg1-2build1) ...
Preparing to unpack .../netplan.io_0.107.1-3ubuntu0.22.04.5_amd64.deb ...
Unpacking netplan.io (0.107.1-3ubuntu0.22.04.5) over (0.106.1-7ubuntu0.22.04.4) ...
Preparing to unpack .../nfs-common_1%3a2.6.1-1ubuntu1.2_amd64.deb ...
Unpacking nfs-common (1:2.6.1-1ubuntu1.2) over (1:2.6.1-1ubuntu1) ...
Preparing to unpack .../nfs-kernel-server_1%3a2.6.1-1ubuntu1.2_amd64.deb ...
Unpacking nfs-kernel-server (1:2.6.1-1ubuntu1.2) over (1:2.6.1-1ubuntu1) ...
Preparing to unpack .../nftables_1.0.2-1ubuntu3.1_amd64.deb ...
Unpacking nftables (1.0.2-1ubuntu3.1) over (1.0.2-1ubuntu2) ...
Preparing to unpack .../systemd_249.11-0ubuntu3.23_amd64.deb ...
Unpacking systemd (249.11-0ubuntu3.23) over (249.11-0ubuntu3) ...
Preparing to unpack .../systemd-sysv_249.11-0ubuntu3.23_amd64.deb ...
Unpacking systemd-sysv (249.11-0ubuntu3.23) over (249.11-0ubuntu3) ...
Preparing to unpack .../tcpdump_4.99.1-3ubuntu0.2_amd64.deb ...
Unpacking tcpdump (4.99.1-3ubuntu0.2) over (4.99.1-3build2) ...
Preparing to unpack .../unzip_6.0-26ubuntu3.2_amd64.deb ...
Unpacking unzip (6.0-26ubuntu3.2) over (6.0-26ubuntu3.1) ...
Preparing to unpack .../xfsprogs_5.13.0-1ubuntu2.2_amd64.deb ...
Unpacking xfsprogs (5.13.0-1ubuntu2.2) over (5.13.0-1ubuntu2) ...
Setting up apparmor (3.0.4-2ubuntu2.5) ...
Setting up base-files (12ubuntu4.7) ...
Setting up chrony (4.2-2ubuntu2.1) ...
Setting up dmidecode (3.3-3ubuntu0.2) ...
Setting up dnsmasq (2.91-0ubuntu0.22.04.2) ...
Setting up e2fsprogs (1.46.5-2ubuntu1.2) ...
Setting up ethtool (1:5.16-1ubuntu0.2) ...
Setting up ifupdown (0.8.36+nmu1ubuntu3.1) ...
Setting up iptables (1.8.7-1ubuntu5.2) ...
Setting up isc-dhcp-client (4.4.1-2.3ubuntu2.4) ...
Setting up ldap-utils (2.5.20+dfsg-0ubuntu0.22.04.1) ...
Setting up lshw (02.19.git.2021.06.19.996aaad9c7-2ubuntu0.22.04.1) ...
Setting up lvm2 (2.03.11-2.1ubuntu5) ...
Setting up nano (6.2-1ubuntu0.3) ...
Setting up ncat (7.91+dfsg1+really7.80+dfsg1-2ubuntu0.1) ...
Setting up netplan.io (0.107.1-3ubuntu0.22.04.5) ...
Setting up nfs-common (1:2.6.1-1ubuntu1.2) ...
Setting up nfs-kernel-server (1:2.6.1-1ubuntu1.2) ...
Setting up nftables (1.0.2-1ubuntu3.1) ...
Setting up systemd (249.11-0ubuntu3.23) ...
Setting up systemd-sysv (249.11-0ubuntu3.23) ...
Setting up tcpdump (4.99.1-3ubuntu0.2) ...
Setting up unzip (6.0-26ubuntu3.2) ...
Setting up xfsprogs (5.13.0-1ubuntu2.2) ...
```

`24 upgraded` : 24 paquets mis à jour, chacun décompressé (`Unpacking`) puis configuré (`Setting up`). Les services concernés ont été redémarrés au passage pour utiliser leur nouvelle version.

Et le redémarrage de la machine ? La plupart des mises à jour s'en passent. Mais un nouveau noyau, ou une bibliothèque que tous les programmes utilisent, ne sert à rien tant que l'ancien exemplaire reste chargé en mémoire. Dans ce cas, le paquet dépose un fichier `/var/run/reboot-required`, et le message d'accueil se termine par `*** System restart required ***`. Ne laissez pas traîner cette ligne pendant des mois. Les mises à jour automatiques savent aussi redémarrer seules, à l'heure que vous choisissez, si vous ajoutez à votre fichier `51clinique` :

```
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:00";
```

Par défaut, elles ne redémarrent jamais rien : pour une clinique qui reçoit des urgences la nuit, cette décision vous revient.

::: warning
Vous verrez souvent conseiller `apt upgrade -y`, qui répond « oui » à l'avance. C'est pratique dans un script, mais à la main, prenez l'habitude de **lire** la liste avant d'accepter. Le jour où elle annoncera `1 to remove`, vous serez content de l'avoir lue.
:::

### Le bilan

```console
root@srv-tilleuls:~# apt list --upgradable
Listing... Done
root@srv-tilleuls:~# systemctl --version | head -n 1
systemd 249 (249.11-0ubuntu3.23)
root@srv-tilleuls:~# systemctl is-active chrony nginx ssh
active
active
active
```

Plus rien n'attend, `systemd` est à jour lui aussi, et les services tournent. Le serveur est à jour aujourd'hui ; grâce aux mises à jour automatiques, il le restera pour ce qui compte le plus, les correctifs de sécurité. Il vous reste une habitude à prendre : passer de temps en temps sur la machine, lancer `apt list --upgradable`, et installer à la main ce qui a été laissé de côté.

::: info
Un logiciel installé **hors des dépôts** n'est pas surveillé par ce mécanisme. C'est le cas du `nginx` de la clinique : `apt-cache policy nginx` vous montrera qu'aucun dépôt configuré ne propose sa version `1.24.0-1~jammy`. `apt` ne la mettra donc jamais à jour. Tout logiciel ajouté à la main devient **votre** responsabilité : notez-le quelque part, et surveillez ses avis de sécurité vous-même.
:::

::: summary
- Une faille corrigée est une faille **publiée** : un serveur qui ne se met pas à jour porte une faille connue de tous.
- Les dépôts sont listés dans `/etc/apt/sources.list` ; la suite `jammy-security` porte les correctifs de sécurité, `jammy-updates` les corrections ordinaires.
- `apt update` rafraîchit la liste des paquets sans rien installer ; `apt list --upgradable` montre ce qui attend ; `apt-cache policy` détaille les versions et leur provenance.
- Un numéro de version se lit `époque:version-révision` ; `dpkg --compare-versions` applique les règles de comparaison, où `~` passe avant tout.
- `apt-get -s upgrade` simule une mise à jour ; `apt upgrade` l'applique après confirmation.
- `unattended-upgrades` installe seul ce que permet `Allowed-Origins` (par défaut, la sécurité) ; `Package-Blacklist` en exclut des paquets, par expression régulière ; `--dry-run -v` montre ce qu'il ferait.
- `apt-mark hold` retient un paquet, même pour un `apt upgrade` manuel ; `apt-mark showhold` liste les paquets retenus, `unhold` les libère.
- Tout ce qu'`apt` installe est consigné dans `/var/log/apt/history.log`, et `unattended-upgrade` tient son propre journal dans `/var/log/unattended-upgrades/`.
:::
