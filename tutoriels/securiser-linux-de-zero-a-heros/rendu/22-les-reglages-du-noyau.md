## Les réglages du noyau

Jusqu'ici, nous avons réglé des programmes : `sshd`, `fail2ban`, `ufw`, `apt`. Tous tournent au-dessus d'un chef d'orchestre que nous n'avons jamais touché : le **noyau** Linux (*kernel*). C'est lui qui parle au matériel, qui distribue la mémoire et le processeur entre les programmes, qui reçoit les paquets du réseau et qui décide qui a le droit d'ouvrir quel fichier. Et comme tout logiciel, il a des réglages.

Dans ce chapitre, nous allons apprendre à lire et à modifier ces réglages, à les rendre permanents, et nous verrons ceux qui comptent pour la sécurité d'un serveur. Nous fermerons aussi, enfin, une petite porte réseau dont je vous avais promis de reparler. Tout se passe sur `SRV-TILLEULS`, en tant que `root`.

### Le tableau de bord du noyau

Le noyau expose ses réglages sous forme de **fichiers**, dans un dossier un peu spécial : `/proc/sys`. Ces fichiers n'existent pas sur le disque ; c'est le noyau qui les fabrique à la volée quand on les lit, et qui change son comportement quand on y écrit. Chaque fichier contient une seule valeur, le plus souvent un nombre.

La commande `sysctl` (*system control*) est l'outil officiel pour les lire et les écrire. Elle désigne un réglage par son chemin sous `/proc/sys`, en remplaçant les `/` par des points :

```console
root@srv-tilleuls:/srv/dossiers# ls /proc/sys
fs  kernel  net  vm
root@srv-tilleuls:/srv/dossiers# cat /proc/sys/net/ipv4/ip_forward
0
root@srv-tilleuls:/srv/dossiers# sysctl net.ipv4.ip_forward
net.ipv4.ip_forward = 0
```

Les réglages sont rangés en quatre familles : `fs` pour les systèmes de fichiers, `kernel` pour le noyau lui-même, `net` pour le réseau et `vm` pour la mémoire virtuelle. Le fichier `/proc/sys/net/ipv4/ip_forward` et le réglage `net.ipv4.ip_forward` sont **la même chose**, vue de deux façons. Ici, il vaut 0 : le serveur ne fait pas suivre les paquets d'une interface à l'autre. C'est normal, ce n'est pas un routeur, et c'est rassurant : un serveur qui relaierait les paquets pourrait servir de passerelle à un attaquant pour atteindre d'autres réseaux.

### Ubuntu a déjà fait une partie du travail

Bonne nouvelle : les réglages par défaut d'Ubuntu sont déjà prudents. Prenons un exemple. Le **journal du noyau**, que l'on lit avec la commande `dmesg`, contient des informations précieuses pour un attaquant qui chercherait à exploiter une faille du noyau : des adresses mémoire, des noms de pilotes, des messages d'erreur détaillés. Voyons si Camille peut le lire :

```console
root@srv-tilleuls:/srv/dossiers# su camille -c "dmesg | head -n 3"
dmesg: read kernel buffer failed: Operation not permitted
root@srv-tilleuls:/srv/dossiers# sysctl kernel.dmesg_restrict
kernel.dmesg_restrict = 1
```

Refusé. C'est le réglage `kernel.dmesg_restrict` qui en décide : à 1, seul l'administrateur peut lire le journal du noyau. D'où vient cette valeur ? Des fichiers du dossier `/etc/sysctl.d`, que le système applique à chaque démarrage :

```console
root@srv-tilleuls:/srv/dossiers# ls /etc/sysctl.d
10-bufferbloat.conf	  10-magic-sysrq.conf	    10-zeropage.conf
10-console-messages.conf  10-map-count.conf	    99-sysctl.conf
10-ipv6-privacy.conf	  10-network-security.conf
10-kernel-hardening.conf  10-ptrace.conf
root@srv-tilleuls:/srv/dossiers# grep -v "^#" /etc/sysctl.d/10-network-security.conf | grep -v "^$"
net.ipv4.conf.default.rp_filter=2
net.ipv4.conf.all.rp_filter=2
root@srv-tilleuls:/srv/dossiers# sysctl kernel.kptr_restrict kernel.yama.ptrace_scope
kernel.kptr_restrict = 1
kernel.yama.ptrace_scope = 1
```

Chaque fichier est commenté et mérite d'être lu. Retenons-en trois :

- `10-network-security.conf` règle le **filtrage par chemin inverse** (`rp_filter`). Quand un paquet arrive, le noyau se demande : « si je devais répondre à son expéditeur, est-ce que je passerais par l'interface par laquelle il est arrivé ? » Un paquet qui arrive par une porte d'où l'on ne pourrait pas lui répondre a sans doute une adresse d'expéditeur falsifiée. La valeur 2, dite *lâche*, rejette seulement les paquets dont l'expéditeur est injoignable par **toutes** les interfaces ;
- `10-kernel-hardening.conf` règle `kernel.kptr_restrict` à 1 : les adresses mémoire du noyau sont masquées pour tout le monde sauf l'administrateur ;
- `10-ptrace.conf` règle `kernel.yama.ptrace_scope` à 1 : un programme ne peut espionner (*tracer*) que ses propres descendants. Sans cela, un programme malveillant lancé par Camille pourrait lire la mémoire de tous les autres programmes de Camille, son navigateur ou son agent SSH par exemple.

### Les redirections ICMP

Passons au réseau. Au chapitre 15, nous avons croisé ICMP, le protocole des messages de service du réseau : c'est lui qui annonce « port fermé » quand un pare-feu rejette un paquet. Parmi ses messages, la **redirection** (*ICMP redirect*) permet à un routeur de dire à une machine : « pour joindre telle adresse, ne passe plus par moi, passe directement par tel autre routeur, c'est plus court. » Utile sur un réseau bien tenu… et redoutable entre de mauvaises mains : quelqu'un qui envoie de fausses redirections peut détourner le trafic du serveur vers une machine qu'il contrôle, et le lire au passage. C'est une attaque de l'**homme du milieu** (*man in the middle*).

Deux réglages s'en occupent : `accept_redirects` (« est-ce que j'écoute les redirections ? ») et `send_redirects` (« est-ce que j'en envoie ? »). Regardons :

```console
root@srv-tilleuls:/srv/dossiers# sysctl net.ipv4.conf.all.accept_redirects net.ipv4.conf.all.send_redirects
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 1
root@srv-tilleuls:/srv/dossiers# grep -E "^IPT_SYSCTL" /etc/default/ufw
IPT_SYSCTL=/etc/ufw/sysctl.conf
root@srv-tilleuls:/srv/dossiers# grep "accept_redirects" /etc/ufw/sysctl.conf
net/ipv4/conf/all/accept_redirects=0
net/ipv4/conf/default/accept_redirects=0
net/ipv6/conf/all/accept_redirects=0
net/ipv6/conf/default/accept_redirects=0
```

Surprise : `accept_redirects` vaut déjà 0. Ce n'est pas le noyau, c'est **UFW** ! Quand il démarre, UFW applique le fichier désigné par la variable `IPT_SYSCTL` de `/etc/default/ufw`, c'est-à-dire `/etc/ufw/sysctl.conf`, qui coupe la réception des redirections. En activant UFW au chapitre 17, nous avions donc réglé ce point sans le savoir.

`send_redirects`, en revanche, vaut toujours 1. Un serveur qui n'est pas un routeur n'a aucune raison d'envoyer des redirections. Coupons-le avec l'option `-w` (*write*) de `sysctl` :

```console
root@srv-tilleuls:/srv/dossiers# sysctl -w net.ipv4.conf.all.send_redirects=0
net.ipv4.conf.all.send_redirects = 0
root@srv-tilleuls:/srv/dossiers# cat /proc/sys/net/ipv4/conf/all/send_redirects
0
```

La valeur a changé dans le noyau, et le fichier de `/proc/sys` le confirme.

::: warning
Un réglage fait avec `sysctl -w` est **perdu au prochain redémarrage** : il ne vit que dans la mémoire du noyau. C'est parfait pour un essai, mais un réglage que vous voulez garder doit être écrit dans un fichier.
:::

### Rendre un réglage permanent

Pour qu'un réglage survive au redémarrage, on l'écrit dans un fichier `.conf` du dossier `/etc/sysctl.d`. Comme pour `apt` au chapitre précédent, nous ne modifions pas les fichiers d'Ubuntu : nous créons le nôtre. Les fichiers sont lus dans l'ordre alphabétique, et le dernier qui règle une valeur a le dernier mot ; le préfixe `60-` place donc notre fichier après ceux d'Ubuntu. Nous réglons à la fois `all` (toutes les interfaces existantes) et `default` (les interfaces qui apparaîtraient plus tard). Enfin, `sysctl --system` relit tous les fichiers, exactement comme au démarrage :

```console
root@srv-tilleuls:/srv/dossiers# cat > /etc/sysctl.d/60-clinique.conf <<'EOF'
# Clinique des Tilleuls : ce serveur n'est pas un routeur
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.default.send_redirects = 0
# et il note les paquets aux adresses impossibles
net.ipv4.conf.all.log_martians = 1
net.ipv4.conf.default.log_martians = 1
EOF
root@srv-tilleuls:/srv/dossiers# sysctl --system | grep -A 4 "60-clinique"
* Applying /etc/sysctl.d/60-clinique.conf ...
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.default.send_redirects = 0
net.ipv4.conf.all.log_martians = 1
net.ipv4.conf.default.log_martians = 1
```

`sysctl --system` annonce chaque fichier qu'il applique (`* Applying ...`), puis les valeurs qu'il écrit. Les commentaires de notre fichier, eux, ne sont pas là pour le noyau : ils sont là pour la personne qui le lira dans deux ans.

Vous avez remarqué que nous avons glissé deux lignes de plus, `log_martians`. Elles méritent une section à elles seules.

### Les paquets martiens

Certaines adresses d'expéditeur sont tout simplement **impossibles** sur un câble réseau. L'adresse `127.0.0.1`, par exemple, désigne toujours la machine elle-même (c'est la boucle locale, *loopback*) : un paquet qui prétend venir de `127.0.0.1` et qui arrive par la carte réseau ment forcément. Il en va de même pour une adresse de multidiffusion ou pour `0.0.0.0`. Le noyau appelle ces paquets des **martiens** (*martians*), parce qu'ils semblent venir d'une autre planète, et il les jette sans discuter, quoi que vaille `rp_filter`.

Les jeter, c'est bien. Mais un paquet martien n'arrive jamais par hasard : c'est le signe que quelqu'un, quelque part, fabrique des paquets à la main. C'est exactement ce que fait un attaquant qui cherche à se faire passer pour une autre machine. Avec `log_martians` à 1, le noyau **note** chaque martien dans son journal.

Faisons l'expérience. Imaginons qu'un intrus ait pris pied sur `SRV-SAUVEGARDE`, le voisin de notre serveur, et qu'il y ait installé `hping3`. Cet outil permet de fabriquer des paquets sur mesure, et son option `-a` choisit l'adresse d'expéditeur, même fausse. Envoyons un ping (`-1`) qui prétend venir de `127.0.0.1` :

```console
root@srv-sauvegarde:~# hping3 -1 -c 1 -a 127.0.0.1 192.168.20.10
HPING 192.168.20.10 (eth0 192.168.20.10): icmp mode set, 28 headers + 0 data bytes

--- 192.168.20.10 hping statistic ---
1 packets transmitted, 0 packets received, 100% packet loss
round-trip min/avg/max = 0.0/0.0/0.0 ms
```

Aucune réponse, et c'est normal : le paquet n'a pas dépassé l'entrée de `SRV-TILLEULS`. Regardons le journal du noyau de notre serveur :

```console
root@srv-tilleuls:/srv/dossiers# dmesg | grep -A 1 martian
[   29.929022] IPv4: martian source 192.168.20.10 from 127.0.0.1, on dev eth0
[   29.929022] ll header: 00000000: 02 00 00 00 00 40 02 00 00 00 00 44 08 00
```

Le noyau a noté le martien : il était adressé à `192.168.20.10` (`martian source 192.168.20.10`), prétendait venir de `127.0.0.1` et est arrivé par `eth0`. La seconde ligne, `ll header`, recopie l'en-tête Ethernet du paquet : les six premiers octets sont l'adresse matérielle (MAC) de notre carte, les six suivants celle de la carte qui a **vraiment** envoyé le paquet, et `08 00` signifie « ceci est un paquet IPv4 ». Le menteur a beau maquiller son adresse IP, il a laissé son adresse MAC sur le paquet : de quoi retrouver la machine fautive sur le réseau local.

::: info
Le noyau limite le nombre de ces messages (une dizaine toutes les cinq secondes) pour qu'un attaquant ne puisse pas remplir le disque en envoyant des martiens à la chaîne. Au-delà, il note simplement combien de messages il a sautés (`net_ratelimit: 42 callbacks suppressed`).
:::

### Quand UFW a le dernier mot

Notre réglage `log_martians` a un ennemi inattendu : UFW. Souvenez-vous, au démarrage, UFW applique son propre fichier `/etc/ufw/sysctl.conf`. Et ce fichier passe **après** ceux de `/etc/sysctl.d`. Pour le vérifier sans redémarrer, demandons à UFW de se recharger, ce qui lui fait relire ce fichier :

```console
root@srv-tilleuls:/srv/dossiers# ufw reload
Firewall reloaded
root@srv-tilleuls:/srv/dossiers# sysctl net.ipv4.conf.all.log_martians
net.ipv4.conf.all.log_martians = 0
root@srv-tilleuls:/srv/dossiers# grep log_martians /etc/ufw/sysctl.conf
net/ipv4/conf/all/log_martians=0
net/ipv4/conf/default/log_martians=0
```

Notre réglage a été effacé : UFW remet `log_martians` à 0, comme le demandent les deux dernières lignes de son fichier. Au prochain redémarrage du serveur, nous aurions perdu le journal des martiens sans nous en rendre compte. C'est un piège classique, et c'est pourquoi il faut toujours vérifier un réglage **après** avoir tout redémarré, pas seulement juste après l'avoir écrit.

La solution : quand UFW règle lui-même une valeur, c'est dans son fichier qu'il faut la changer. Remplaçons les deux 0 par des 1 avec `sed`, et rechargeons :

```console
root@srv-tilleuls:/srv/dossiers# sed -i "s/log_martians=0/log_martians=1/" /etc/ufw/sysctl.conf
root@srv-tilleuls:/srv/dossiers# ufw reload
Firewall reloaded
root@srv-tilleuls:/srv/dossiers# sysctl net.ipv4.conf.all.log_martians
net.ipv4.conf.all.log_martians = 1
```

Cette fois, le réglage tient. Gardez la règle en tête : sur une machine où UFW est actif, `/etc/ufw/sysctl.conf` a le dernier mot sur `/etc/sysctl.d`.

### Les pièges de /tmp

Le dossier `/tmp` est particulier : **tout le monde** peut y écrire. Le bit *sticky* que nous avons vu au chapitre 7 empêche chacun d'effacer les fichiers des autres, mais il laisse une autre possibilité à un utilisateur malveillant : **préparer un piège**, en déposant à l'avance un fichier à l'endroit où un programme lancé par `root` va écrire. Le noyau a trois réglages pour désamorcer les pièges les plus classiques.

Le premier concerne les **liens physiques** (*hard links*), ces seconds noms qu'un fichier peut porter. Si Camille pouvait créer dans `/tmp` un second nom pour `/etc/shadow`, un script de `root` qui nettoierait ou modifierait `/tmp` toucherait, sans le savoir, au fichier des mots de passe. Essayons :

```console
root@srv-tilleuls:/srv/dossiers# su camille -c "ln /etc/shadow /tmp/ombre"
ln: failed to create hard link '/tmp/ombre' => '/etc/shadow': Operation not permitted
root@srv-tilleuls:/srv/dossiers# sysctl fs.protected_hardlinks
fs.protected_hardlinks = 1
```

Refusé, grâce à `fs.protected_hardlinks` : on ne peut créer un lien physique que vers un fichier qui nous appartient, ou que l'on a le droit de lire **et** d'écrire.

Le deuxième concerne les **liens symboliques** (*symbolic links*), ces raccourcis qui pointent vers un autre fichier. Ici, pas besoin de droits sur la cible pour créer le lien : n'importe qui peut fabriquer un raccourci vers `/etc/shadow`. Le piège consiste à le poser à l'endroit où `root` va écrire. Camille crée `/tmp/journal`, un raccourci vers le fichier des mots de passe, puis `root` écrit dans `/tmp/journal` :

```console
root@srv-tilleuls:/srv/dossiers# su camille -c "ln -s /etc/shadow /tmp/journal"
root@srv-tilleuls:/srv/dossiers# ls -l /tmp/journal
lrwxrwxrwx 1 camille camille 11 Dec 24 04:44 /tmp/journal -> /etc/shadow
root@srv-tilleuls:/srv/dossiers# echo test > /tmp/journal
bash: /tmp/journal: Permission denied
root@srv-tilleuls:/srv/dossiers# sysctl fs.protected_symlinks
fs.protected_symlinks = 1
```

Sans protection, l'écriture de `root` aurait suivi le raccourci et écrasé `/etc/shadow` : plus aucun compte n'aurait pu se connecter. C'est `fs.protected_symlinks` qui l'en empêche : dans un dossier *sticky* ouvert à tous comme `/tmp`, le noyau ne suit un lien symbolique que pour son propriétaire, ou si le lien appartient au propriétaire du dossier. Le raccourci de Camille ne sert donc qu'à Camille, qui n'a de toute façon pas le droit d'écrire dans `/etc/shadow`.

Le troisième, `fs.protected_regular`, vise un dernier piège. Imaginons qu'un script de sauvegarde, lancé par `root`, écrive chaque nuit son compte rendu dans `/tmp/rapport`. Camille (ou quelqu'un qui aurait volé son compte) crée ce fichier **avant** le passage du script :

```console
root@srv-tilleuls:/srv/dossiers# su camille -c "echo bonjour > /tmp/rapport"
root@srv-tilleuls:/srv/dossiers# ls -l /tmp/rapport
-rw-rw---- 1 camille camille 8 Dec 24 04:44 /tmp/rapport
root@srv-tilleuls:/srv/dossiers# echo secret > /tmp/rapport
bash: /tmp/rapport: Permission denied
root@srv-tilleuls:/srv/dossiers# cat /tmp/rapport
bonjour
root@srv-tilleuls:/srv/dossiers# sysctl fs.protected_regular
fs.protected_regular = 2
```

L'écriture de `root` est refusée, et le fichier piégé reste intact. Sans cette protection, le script aurait écrit dans un fichier qui appartient à Camille, qui aurait donc pu lire le rapport, ou y glisser à l'avance un contenu de son choix. La valeur 2 applique cette règle dans tous les dossiers *sticky* où d'autres que le propriétaire peuvent écrire.

::: remember
Le meilleur réflexe reste de ne jamais écrire dans `/tmp` avec un nom prévisible depuis un script lancé par `root`. La commande `mktemp` crée un fichier au nom aléatoire, que personne n'a pu préparer à l'avance.
:::

### Brouiller les cartes

Terminons ce tour du noyau par une protection que vous ne voyez jamais, mais qui travaille pour vous à chaque instant. Quand un programme démarre, le noyau lui attribue de la mémoire : un endroit pour son code, un autre pour ses données, un autre encore pour sa **pile** (*stack*), où il range ses variables de travail. Beaucoup d'attaques contre un programme vulnérable consistent à le faire sauter vers une adresse mémoire bien précise. Pour cela, l'attaquant doit **connaître** cette adresse.

Le réglage `kernel.randomize_va_space` lui complique la tâche : il demande au noyau de tirer ces emplacements au hasard à chaque démarrage d'un programme. C'est la **randomisation de l'espace d'adressage** (en anglais *ASLR*, pour *Address Space Layout Randomization*). Chaque programme peut lire sa propre carte mémoire dans le fichier `/proc/self/maps`. Lançons deux fois un petit programme qui affiche l'emplacement de sa pile, puis recommençons après avoir coupé la randomisation :

```console
root@srv-tilleuls:/srv/dossiers# sysctl kernel.randomize_va_space
kernel.randomize_va_space = 2
root@srv-tilleuls:/srv/dossiers# bash -c "grep stack /proc/self/maps"
7fff58bcd000-7fff58be2000 rw-p 00000000 00:00 0                          [stack]
root@srv-tilleuls:/srv/dossiers# bash -c "grep stack /proc/self/maps"
7ffd04c4d000-7ffd04c62000 rw-p 00000000 00:00 0                          [stack]
root@srv-tilleuls:/srv/dossiers# sysctl -w kernel.randomize_va_space=0
kernel.randomize_va_space = 0
root@srv-tilleuls:/srv/dossiers# bash -c "grep stack /proc/self/maps"
7ffffffea000-7ffffffff000 rw-p 00000000 00:00 0                          [stack]
root@srv-tilleuls:/srv/dossiers# bash -c "grep stack /proc/self/maps"
7ffffffea000-7ffffffff000 rw-p 00000000 00:00 0                          [stack]
root@srv-tilleuls:/srv/dossiers# sysctl -w kernel.randomize_va_space=2
kernel.randomize_va_space = 2
```

Avec la valeur 2 (celle d'Ubuntu), la pile change de place d'un lancement à l'autre. Avec la valeur 0, elle est toujours au même endroit, tout en haut de la mémoire : un attaquant n'aurait qu'à le lire une fois sur sa propre machine pour viser juste à tous les coups. Nous avons bien sûr remis la valeur 2 aussitôt l'essai fini.

::: warning
Vous croiserez parfois des tutoriels qui recommandent `kernel.randomize_va_space = 0` pour « faciliter le débogage ». Sur un serveur, ne le faites jamais : vous offririez à un attaquant une carte exacte de la mémoire de tous vos programmes.
:::

### Une porte à garder fermée : LLMNR

Quittons un instant le noyau pour rendre visite à `systemd-resolve`, le petit résolveur DNS de la machine. Au chapitre 15, nous avons vu qu'il n'écoute que sur `127.0.0.53`, à l'abri du réseau. Il sait pourtant parler un second protocole, qui, lui, se pratique avec tout le voisinage : **LLMNR** (*Link-Local Multicast Name Resolution*). Demandons-lui s'il s'en sert :

```console
root@srv-tilleuls:/srv/dossiers# grep LLMNR /etc/systemd/resolved.conf
#LLMNR=no
root@srv-tilleuls:/srv/dossiers# ss -ulnp | grep -c 5355
0
root@srv-tilleuls:/srv/dossiers# resolvectl status | head -n 2
Global
       Protocols: -LLMNR -mDNS -DNSOverTLS DNSSEC=no/unsupported
```

Ubuntu le livre **désactivé**. Le fichier `/etc/systemd/resolved.conf` est entièrement commenté : ses lignes montrent la valeur par défaut, ici `LLMNR=no`. Aucun programme n'écoute sur le port 5355, celui de LLMNR (`grep -c` compte zéro ligne). Et `resolvectl` résume l'état du résolveur dans la ligne `Protocols` : un `-` devant un nom veut dire « coupé », un `+` veut dire « actif ».

::: question
Si c'est déjà coupé, pourquoi en parler ?
:::

Parce que beaucoup de guides, et quelques autres distributions, l'activent « pour que les machines se trouvent toutes seules ». LLMNR permet en effet à une machine de demander à tout le réseau local « qui s'appelle `imprimante` ? » quand le DNS ne sait pas répondre, et à n'importe quelle machine de répondre « c'est moi ». Vous voyez le problème : **n'importe quelle** machine. Un attaquant présent sur le réseau peut répondre le premier à toutes ces questions et attirer vers lui des connexions destinées à d'autres, parfois avec des identifiants en prime. C'est une technique d'attaque très répandue sur les réseaux d'entreprise.

Regardons ce que changerait cette simple ligne. Nous l'activons, nous redémarrons le service, puis nous observons :

```console
root@srv-tilleuls:/srv/dossiers# sed -i "s/^#LLMNR=no/LLMNR=yes/" /etc/systemd/resolved.conf
root@srv-tilleuls:/srv/dossiers# systemctl restart systemd-resolved
root@srv-tilleuls:/srv/dossiers# ss -ulnp | grep 5355
UNCONN 0      0            0.0.0.0:5355       0.0.0.0:*    users:(("systemd-resolve",pid=457,fd=5))
UNCONN 0      0               [::]:5355          [::]:*    users:(("systemd-resolve",pid=457,fd=6))
root@srv-tilleuls:/srv/dossiers# resolvectl status | head -n 2
Global
       Protocols: +LLMNR -mDNS -DNSOverTLS DNSSEC=no/unsupported
```

Une porte de plus, ouverte sur **toutes** les adresses de la machine, et une ligne `Protocols` qui affiche maintenant `+LLMNR`. Notre serveur a un vrai DNS et n'a aucune raison de jouer à ce jeu : remettons la ligne dans son état d'origine et vérifions que la porte est bien refermée.

```console
root@srv-tilleuls:/srv/dossiers# sed -i "s/^LLMNR=yes/#LLMNR=no/" /etc/systemd/resolved.conf
root@srv-tilleuls:/srv/dossiers# systemctl restart systemd-resolved
root@srv-tilleuls:/srv/dossiers# ss -ulnp | grep -c 5355
0
root@srv-tilleuls:/srv/dossiers# resolvectl status | head -n 2
Global
       Protocols: -LLMNR -mDNS -DNSOverTLS DNSSEC=no/unsupported
```

::: remember
Une bonne valeur par défaut se vérifie, elle ne se suppose pas. Sur un serveur que vous n'avez pas installé vous-même, `resolvectl status` et `ss -ulnp` vous diront en deux secondes si quelqu'un a ouvert cette porte avant vous.
:::

### Le bilan

```console
root@srv-tilleuls:/srv/dossiers# sysctl net.ipv4.ip_forward net.ipv4.conf.all.accept_redirects net.ipv4.conf.all.send_redirects net.ipv4.conf.all.rp_filter net.ipv4.tcp_syncookies kernel.dmesg_restrict kernel.randomize_va_space fs.protected_hardlinks fs.protected_symlinks fs.protected_regular net.ipv4.conf.all.log_martians
net.ipv4.ip_forward = 0
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.all.rp_filter = 2
net.ipv4.tcp_syncookies = 1
kernel.dmesg_restrict = 1
kernel.randomize_va_space = 2
fs.protected_hardlinks = 1
fs.protected_symlinks = 1
fs.protected_regular = 2
net.ipv4.conf.all.log_martians = 1
root@srv-tilleuls:/srv/dossiers# ss -ulnp
State     Recv-Q    Send-Q       Local Address:Port        Peer Address:Port    Process
UNCONN    0         0                  0.0.0.0:123              0.0.0.0:*        users:(("chronyd",pid=447,fd=3))
UNCONN    0         0                127.0.0.1:323              0.0.0.0:*        users:(("chronyd",pid=447,fd=4))
UNCONN    0         0            127.0.0.53%lo:53               0.0.0.0:*        users:(("systemd-resolve",pid=458,fd=3))
```

Le serveur ne route pas, n'accepte ni n'envoie de redirections, filtre les adresses usurpées et note les martiens, résiste aux inondations de demandes de connexion (`tcp_syncookies`, actif par défaut, permet de tenir sous un déluge de demandes de connexion jamais terminées), cache son journal du noyau, brouille la carte mémoire de ses programmes et désamorce les trois pièges de `/tmp`. Et côté UDP, il n'écoute plus que ce qui sert : `chronyd` pour l'heure, et le résolveur DNS sur sa seule adresse locale.

::: info
Vous trouverez sur Internet de longues listes de réglages « de durcissement » à copier-coller. Méfiez-vous : certains cassent des fonctions utiles, d'autres sont déjà actifs, et d'autres encore n'existent plus dans les noyaux récents. Comme pour le reste de ce cours, ne changez un réglage que si vous savez expliquer ce qu'il fait, et vérifiez sa valeur avant et après.
:::

::: summary
- Le noyau expose ses réglages dans `/proc/sys` ; `sysctl` les lit, et `sysctl -w` les modifie jusqu'au prochain redémarrage.
- Un réglage permanent s'écrit dans un fichier de `/etc/sysctl.d` (le nôtre : `60-clinique.conf`) ; `sysctl --system` les applique tous, comme au démarrage.
- Ubuntu règle déjà `dmesg_restrict`, `kptr_restrict`, `ptrace_scope` et `rp_filter` ; UFW coupe la réception des redirections ICMP par son propre `sysctl.conf`.
- Un serveur qui n'est pas un routeur n'envoie pas de redirections (`send_redirects = 0`) et ne fait pas suivre les paquets (`ip_forward = 0`).
- `log_martians = 1` fait noter dans le journal du noyau les paquets aux adresses d'expéditeur impossibles, signe que quelqu'un fabrique des paquets ; l'en-tête Ethernet recopié trahit la vraie machine.
- Quand UFW est actif, son fichier `/etc/ufw/sysctl.conf` est appliqué après `/etc/sysctl.d` : un réglage qu'il fixe lui aussi (comme `log_martians`) se change dans son fichier.
- `fs.protected_hardlinks`, `fs.protected_symlinks` et `fs.protected_regular` désamorcent les pièges tendus dans `/tmp` ; dans un script, préférez `mktemp`.
- `kernel.randomize_va_space = 2` place la mémoire de chaque programme au hasard ; ne le mettez jamais à 0 sur un serveur.
- LLMNR permet à n'importe quelle machine du réseau de répondre à une question de nom : Ubuntu le laisse coupé (`LLMNR=no` dans `/etc/systemd/resolved.conf`), et `resolvectl status` le confirme par `-LLMNR`.
:::
