## Les journaux d'une machine Linux

Le laboratoire est prêt, les machines se parlent : il est temps d'ouvrir enfin un journal. Nous commençons par Linux, et ce n'est pas un hasard. C'est sous Unix que syslog est né, et c'est un serveur Linux qui jouera plus tard le rôle de collecteur. Comprendre comment une machine Linux range **ses propres** journaux, c'est donc comprendre, en petit, ce que fera le collecteur pour tout le parc.

Dans ce chapitre, nous allons visiter le dossier où dorment les journaux, décortiquer une ligne, écrire nous-mêmes dans le journal, découvrir le service qui fait le tri, jouer (un peu) les pirates pour voir ce qu'ils laissent derrière eux, et enfin rencontrer le second journal de Linux, celui de systemd.

Toutes les commandes de ce chapitre se tapent sur `SRV-WEB`, le serveur de la boutique, sauf mention contraire. Double-cliquez dessus pour ouvrir son terminal.

### Le dossier /var/log

Sous Linux, les journaux vivent presque tous au même endroit : le dossier `/var/log`. Le `var` vient de *variable* : c'est la partie du disque réservée aux fichiers qui grossissent et changent sans cesse pendant que la machine tourne, et les journaux en sont l'exemple parfait. Allons voir ce qu'il contient :

```console
root@srv-web:~# ls /var/log
apache2   boot.log  freeradius	lastlog  syslog
apt	  btmp	    journal	nginx	 unattended-upgrades
auth.log  chrony    kern.log	private  wtmp
```

Les noms en couleur sont des dossiers, les autres des fichiers. Inutile de tout retenir ; voici ceux qui vont nous occuper :

| Fichier | Ce qu'on y trouve |
|---------|-------------------|
| `syslog` | le journal « fourre-tout » : presque tous les messages de la machine |
| `auth.log` | tout ce qui touche à l'authentification : connexions, mots de passe, `sudo` |
| `kern.log` | les messages du noyau Linux (le cœur du système) |
| `nginx/` | les journaux propres au serveur web de la boutique |
| `journal/` | le journal de systemd, dans un format binaire (nous y viendrons) |

Les autres (`wtmp`, `btmp`, `lastlog`) sont des fichiers binaires qui tiennent le registre des connexions des utilisateurs ; on ne les lit pas avec un éditeur, mais avec des commandes dédiées comme `last`. Les dossiers `apache2`, `chrony` ou `freeradius` appartiennent à d'autres logiciels installés sur la machine.

::: question
Et c'est qui, qui écrit dans tous ces fichiers ?
:::

Excellente question, à laquelle nous allons répondre dans quelques minutes. Commençons par regarder **ce** qui y est écrit.

### Anatomie d'une ligne

Affichons les trois dernières lignes du fichier `syslog` avec la commande `tail` (« la queue », en anglais), qui affiche la fin d'un fichier ; l'option `-n 3` lui demande les trois dernières lignes :

```console
root@srv-web:~# tail -n 3 /var/log/syslog
Jan  4 08:05:00 srv-web systemd[1]: Reached target Timer Units.
Jan  4 08:05:00 srv-web systemd[1]: Reached target Multi-User System.
Jan  4 08:05:00 srv-web chronyd[65]: Invalid host 2.debian.pool.ntp.org
```

Prenons la dernière ligne et coupons-la en morceaux :

| Morceau | Exemple | Signification |
|---------|---------|---------------|
| date et heure | `Jan  4 08:05:00` | le moment où l'événement a eu lieu (chez vous, ce sera la date du jour) |
| machine | `srv-web` | le nom de la machine qui l'a écrit |
| programme | `systemd` | le programme qui parle |
| PID | `[1]` | le numéro du processus qui parle |
| message | `Reached target Multi-User System.` | ce qui s'est passé, en langage (presque) humain |

Le programme qui parle ici est **systemd**, le premier programme lancé au démarrage de Linux, celui qui démarre tous les autres : son numéro de processus (son PID, pour *Process IDentifier*) est toujours `1`. Son message dit qu'il a atteint l'étape « système multi-utilisateur » du démarrage : en clair, la machine a fini de démarrer.

::: warning
Regardez bien la date : il n'y a **pas d'année** ! Ni de fuseau horaire, ni de fraction de seconde. C'est le format hérité des années 1980, celui que décrit la RFC 3164, et c'est encore celui qu'Ubuntu écrit par défaut dans ses fichiers. Sur une seule machine, ce n'est pas bien grave. Mais quand nous rassemblerons les journaux de machines qui ne sont pas réglées sur la même heure, ou quand il faudra comparer un incident du 31 décembre et un autre du 2 janvier, ce petit défaut va nous jouer des tours. Nous verrons dans la partie 4 comment écrire des dates complètes.
:::

### Écrire soi-même dans le journal

Le meilleur moyen de comprendre un journal, c'est d'y écrire. Linux fournit pour cela une petite commande, `logger`, qui envoie le message de votre choix au service de journalisation, exactement comme le ferait un vrai programme :

```console
root@srv-web:~# logger "Livraison de cafe vert prevue jeudi"
root@srv-web:~# tail -n 1 /var/log/syslog
Jan  4 08:05:02 srv-web root: Livraison de cafe vert prevue jeudi
```

La première commande n'affiche rien, c'est normal : `logger` a confié votre message au système et s'est tu. La seconde montre qu'il est bien arrivé, en dernière ligne de `syslog`, avec la date, le nom de la machine… et `root` à la place du nom du programme. Faute de mieux, `logger` signe vos messages avec votre nom d'utilisateur.

On peut choisir cette signature avec l'option `-t` (comme *tag*, « étiquette ») :

```console
root@srv-web:~# logger -t brulerie "Torrefaction du lot 42 terminee"
root@srv-web:~# tail -n 1 /var/log/syslog
Jan  4 08:05:02 srv-web brulerie: Torrefaction du lot 42 terminee
```

Désormais, le message est signé `brulerie`. Cette étiquette n'a rien d'anodin : c'est grâce à elle que l'on pourra, plus tard, retrouver tous les messages d'un même programme, ou les ranger dans un fichier à part.

::: info
Vous vous demandez peut-être pourquoi il n'y a pas de numéro de processus entre crochets après `brulerie`. Tout simplement parce que `logger` ne l'envoie que si on le lui demande, avec l'option `--id`. Le PID n'est donc pas obligatoire dans une ligne de journal : c'est le programme qui décide de le mettre ou non.
:::

### Qui range quoi ? rsyslog et ses règles

Revenons à la question restée en suspens : qui écrit dans tous ces fichiers ? Ce n'est pas `logger`, ni `systemd`, ni `sshd`. Aucun programme n'écrit directement dans `/var/log/syslog`. Tous **envoient** leurs messages à un service unique, chargé de les recevoir et de les ranger : le **démon syslog**. Sur Ubuntu, il s'appelle **rsyslog**. Vérifions qu'il tourne :

```console
root@srv-web:~# systemctl status rsyslog
● rsyslog.service - System Logging Service
     Loaded: loaded (/lib/systemd/system/rsyslog.service; enabled; vendor preset: enabled)
     Active: active (running) since Mon 2027-01-04 08:05:00 UTC; 2s ago
TriggeredBy: ● syslog.socket
       Docs: man:rsyslogd(8)
             man:rsyslog.conf(5)
             https://www.rsyslog.com/doc/
   Main PID: 62 (rsyslogd)
      Tasks: 1 (limit: 4665)
     Memory: 4.3M
        CPU: 0
     CGroup: /system.slice/rsyslog.service
             └─62 /usr/sbin/rsyslogd -n -iNONE

Jan 04 08:05:00 srv-web systemd[1]: Starting System Logging Service...
Jan 04 08:05:00 srv-web rsyslogd[62]: imuxsock: Acquired UNIX socket '/run/systemd/journal/syslog' (fd 3) from systemd.  [v8.2610.0]
Jan 04 08:05:00 srv-web rsyslogd[62]: rsyslogd's groupid changed to 111
Jan 04 08:05:00 srv-web rsyslogd[62]: rsyslogd's userid changed to 104
Jan 04 08:05:00 srv-web rsyslogd[62]: [origin software="rsyslogd" swVersion="8.2610.0" x-pid="62" x-info="https://www.rsyslog.com"] start
Jan 04 08:05:00 srv-web systemd[1]: Started System Logging Service.
```

Le service est `active (running)` : il tourne, sous la forme du programme `rsyslogd` (le `d` final signifie *daemon*, « démon » : c'est ainsi qu'on appelle sous Unix les programmes qui travaillent en arrière-plan, sans fenêtre ni terminal). En bas, ses dernières lignes de journal : au démarrage, il a récupéré la prise par laquelle arrivent les messages (`imuxsock: Acquired UNIX socket`), puis il a abandonné les pouvoirs de `root` pour ceux d'un utilisateur ordinaire, `syslog`, par prudence.

Voilà justement qui explique les droits des fichiers de journaux :

```console
root@srv-web:~# ls -l /var/log/syslog /var/log/auth.log /var/log/kern.log
-rw-r----- 1 syslog adm  301 Jan  4 08:05 /var/log/auth.log
-rw-r----- 1 syslog adm 1979 Jan  4 08:05 /var/log/kern.log
-rw-r----- 1 syslog adm 7894 Jan  4 08:05 /var/log/syslog
```

Les fichiers appartiennent à l'utilisateur `syslog`, celui sous lequel tourne `rsyslogd`, qui seul peut y écrire (`rw-`), et au groupe `adm` (comme *administration*), dont les membres peuvent les lire (`r--`). Les autres utilisateurs de la machine (`---`) n'y ont pas accès : un journal contient des informations sensibles, et on ne le laisse pas à la portée du premier venu.

Mais comment `rsyslogd` décide-t-il qu'un message va dans `syslog`, dans `auth.log` ou dans `kern.log` ? Grâce à des **règles**, écrites dans le fichier `/etc/rsyslog.d/50-default.conf`. Affichons-les, sans les lignes de commentaires (qui commencent par `#`) ni les lignes vides :

```console
root@srv-web:~# grep -v '^#' /etc/rsyslog.d/50-default.conf | grep -v '^$'
auth,authpriv.*			/var/log/auth.log
*.*;auth,authpriv.none		-/var/log/syslog
kern.*				-/var/log/kern.log
mail.*				-/var/log/mail.log
mail.err			/var/log/mail.err
*.emerg				:omusrmsg:*
```

Chaque ligne est une règle, en deux colonnes : **à gauche, quels messages ; à droite, où les mettre**. La colonne de gauche s'appelle le **sélecteur**. Elle s'écrit `catégorie.gravité`, car chaque message syslog porte deux étiquettes, posées par le programme qui l'envoie :

- une **catégorie**, appelée *facility* : de quelle partie du système vient le message. Il y en a une vingtaine, aux noms parfois un peu datés : `kern` pour le noyau, `auth` et `authpriv` pour l'authentification, `mail` pour la messagerie, `cron` pour les tâches planifiées, `daemon` pour les services, `user` pour les programmes ordinaires, et huit catégories laissées libres, de `local0` à `local7` ;
- une **gravité**, appelée *severity* (ou *priority*) : à quel point c'est grave. Il y a huit niveaux, du plus grave au plus anodin : `emerg`, `alert`, `crit`, `err`, `warning`, `notice`, `info` et `debug`.

Nous détaillerons ces deux étiquettes au chapitre 6. Pour l'instant, lisons simplement les règles :

| Règle | Traduction |
|-------|------------|
| `auth,authpriv.*  /var/log/auth.log` | les messages d'authentification, de toute gravité (`*`), vont dans `auth.log` |
| `*.*;auth,authpriv.none  -/var/log/syslog` | tous les messages, **sauf** (`none`) ceux d'authentification, vont dans `syslog` |
| `kern.*  -/var/log/kern.log` | les messages du noyau vont dans `kern.log` |
| `mail.*  -/var/log/mail.log` | ceux de la messagerie dans `mail.log` |
| `mail.err  /var/log/mail.err` | les erreurs de messagerie, en plus, dans `mail.err` |
| `*.emerg  :omusrmsg:*` | les urgences s'affichent sur le terminal de **tous** les utilisateurs connectés |

::: info
Le tiret devant certains noms de fichiers est une vieille habitude héritée du syslog d'origine, où il demandait de ne pas forcer l'écriture sur le disque après chaque ligne. Ne vous en préoccupez pas : il ne change pas **où** vont les messages.
:::

Remarquez que les règles ne s'excluent pas : un message du noyau va à la fois dans `kern.log` (troisième règle) **et** dans `syslog` (deuxième règle). rsyslog lit toutes les règles, et applique toutes celles qui correspondent.

`logger` sait poser les deux étiquettes, avec l'option `-p` (*priority*). Par défaut, il envoie ses messages en `user.notice`. Envoyons-en un en catégorie `auth`, gravité `warning`, et vérifions où il arrive :

```console
root@srv-web:~# logger -t brulerie -p auth.warning "Badge refuse a la porte de l'atelier"
root@srv-web:~# tail -n 1 /var/log/auth.log
Jan  4 08:05:02 srv-web brulerie: Badge refuse a la porte de l'atelier
root@srv-web:~# grep -c atelier /var/log/syslog
0
```

Le message est bien dans `auth.log`, et `grep -c` (qui **c**ompte les lignes contenant un mot) nous répond `0` pour `syslog` : la règle `auth,authpriv.none` l'en a exclu. C'est exactement ce que disaient les règles.

::: remember
Les programmes n'écrivent pas eux-mêmes dans `/var/log` : ils envoient leurs messages au démon syslog (`rsyslogd`), qui les range selon ses **règles**. Chaque règle associe un **sélecteur** `catégorie.gravité` à une **destination**.
:::

### Le journal des connexions : auth.log

Le fichier `auth.log` mérite qu'on s'y arrête : c'est le premier fichier qu'ouvre un administrateur qui soupçonne une intrusion. Pour voir ce qu'un visiteur indélicat y laisse, nous allons jouer les pirates. Depuis votre poste `PC-ADMIN`, essayons d'entrer sur `SRV-WEB` par SSH, le protocole d'administration à distance, d'abord avec un compte qui n'existe pas (`admin`), puis avec le compte de Margot, qui gère la boutique, mais en devinant mal son mot de passe :

```console
root@pc-admin:~# sshpass -p admin ssh -o StrictHostKeyChecking=no admin@srv-web hostname
Warning: Permanently added 'srv-web' (ED25519) to the list of known hosts.
Permission denied, please try again.
root@pc-admin:~# echo $?
5
root@pc-admin:~# sshpass -p margot2024 ssh margot@srv-web hostname
Permission denied, please try again.
root@pc-admin:~# echo $?
5
```

::: info
`sshpass` est un petit outil qui tape le mot de passe à la place de l'utilisateur quand `ssh` le demande. Il nous évite ici de le saisir à la main, ce qui rend l'exercice reproductible. N'utilisez jamais `sshpass` en production : un mot de passe écrit dans une commande se retrouve dans l'historique du shell, et parfois… dans les journaux ! Si vous préférez taper `ssh admin@srv-web` et saisir de faux mots de passe vous-même, faites-le : les traces seront les mêmes.
:::

Deux échecs, et pour chacun le même petit message : `Permission denied, please try again.`. Le code de retour `5` est celui que `sshpass` rend quand le mot de passe est refusé. Du côté du client, c'est tout ce qu'on voit. Retournons sur `SRV-WEB`, et regardons ce que le serveur SSH (le démon `sshd`) a noté :

```console
root@srv-web:~# grep sshd /var/log/auth.log
Jan  4 08:05:00 srv-web sshd[72]: Server listening on 0.0.0.0 port 22.
Jan  4 08:05:00 srv-web sshd[72]: Server listening on :: port 22.
Jan  4 08:05:02 srv-web sshd[79]: Invalid user admin from 192.168.10.20 port 54264
Jan  4 08:05:02 srv-web sshd[79]: pam_unix(sshd:auth): check pass; user unknown
Jan  4 08:05:02 srv-web sshd[79]: pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=192.168.10.20
Jan  4 08:05:02 srv-web sshd[79]: Failed password for invalid user admin from 192.168.10.20 port 54264 ssh2
Jan  4 08:05:02 srv-web sshd[79]: Connection closed by invalid user admin 192.168.10.20 port 54264 [preauth]
Jan  4 08:05:02 srv-web sshd[80]: pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=192.168.10.20  user=margot
Jan  4 08:05:02 srv-web sshd[80]: Failed password for margot from 192.168.10.20 port 54274 ssh2
Jan  4 08:05:02 srv-web sshd[80]: Connection closed by authenticating user margot 192.168.10.20 port 54274 [preauth]
```

Le serveur a tout vu, et il est bavard ! Lisons ces lignes dans l'ordre :

- `Invalid user admin from 192.168.10.20 port …` : quelqu'un a tenté d'entrer avec un compte qui **n'existe pas** sur la machine, depuis l'adresse `192.168.10.20` (votre poste) ;
- `Failed none for invalid user admin` : avant de proposer un mot de passe, tout client SSH demande poliment s'il peut entrer **sans** rien (la méthode `none`). Le serveur refuse, bien sûr, et ne prend la peine de le noter que pour les comptes inconnus ;
- les lignes `pam_unix(sshd:auth)` viennent de PAM, le module de Linux qui vérifie les mots de passe : `check pass; user unknown` (ce compte n'existe pas), puis `authentication failure`, avec l'adresse de l'appelant (`rhost`) et, quand le compte existe, son nom (`user=margot`) ;
- `Failed password for invalid user admin` puis `Failed password for margot` : un mot de passe a été refusé, pour un compte inexistant puis pour un compte bien réel ;
- `Connection closed by … [preauth]` : le visiteur a raccroché avant d'avoir pu s'authentifier (*preauth*, « avant l'authentification »).

::: warning
Notez la différence entre `invalid user admin` et `margot`. Dans le premier cas, l'intrus tâtonne. Dans le second, il **connaît** un nom de compte existant : c'est beaucoup plus inquiétant. Un administrateur averti surveille de près les échecs sur des comptes réels.
:::

C'est le moment de poser notre première vraie question à un journal : « combien de mots de passe ont été refusés sur ce serveur ? » :

```console
root@srv-web:~# grep -c "Failed password" /var/log/auth.log
2
```

Deux. Sur un serveur exposé à Internet, ce nombre se compte en milliers par jour, et c'est précisément pour repérer ces attaques par force brute que des outils comme *fail2ban* lisent `auth.log` en permanence.

### L'autre journal : journald et journalctl

Il nous reste à lever un dernier mystère. Sur une Ubuntu moderne, les messages ne vont pas directement des programmes à `rsyslogd`. Ils passent d'abord par un autre service, **systemd-journald**, qui tient son propre journal, dans un format binaire, dans le dossier `/var/log/journal`. C'est lui qui transmet ensuite une copie de chaque message à `rsyslogd`, qui les range dans ses fichiers texte. Vous vous souvenez de la ligne `imuxsock: Acquired UNIX socket '/run/systemd/journal/syslog'`, dans l'état de rsyslog ? C'est cette prise, ouverte par systemd, que journald utilise pour lui passer les messages.

<figure><img src="figures/journald-rsyslog.svg" alt="Le chemin d'un message sur Ubuntu : des programmes à systemd-journald, puis à rsyslogd"/><figcaption>Le chemin d'un message sur Ubuntu : des programmes à systemd-journald, puis à rsyslogd</figcaption></figure>

::: question
Deux journaux pour la même chose ? Mais c'est du gaspillage !
:::

Un peu, oui, et chacun a ses partisans. Le journal de systemd est très pratique pour interroger **une** machine : il sait filtrer par service, par gravité, par démarrage, sans un seul `grep`. Mais il est binaire, propre à Linux, et il ne sait pas, à lui seul, envoyer les messages à un collecteur syslog sur le réseau. rsyslog, lui, écrit du texte que tout le monde sait lire, et c'est un champion du transport et du tri : c'est lui que nous utiliserons pour centraliser. Sur nos serveurs Ubuntu, les deux cohabitent, et il est utile de savoir se servir des deux.

On lit le journal de systemd avec la commande `journalctl`. Sans option, elle affiche tout, depuis le plus ancien message ; l'option `-n` limite l'affichage aux derniers :

```console
root@srv-web:~# journalctl -n 5
Jan 04 08:05:02 srv-web sshd[79]: Failed password for invalid user admin from 192.168.10.20 port 54264 ssh2
Jan 04 08:05:02 srv-web sshd[79]: Connection closed by invalid user admin 192.168.10.20 port 54264 [preauth]
Jan 04 08:05:02 srv-web sshd[80]: pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=192.168.10.20  user=margot
Jan 04 08:05:02 srv-web sshd[80]: Failed password for margot from 192.168.10.20 port 54274 ssh2
Jan 04 08:05:02 srv-web sshd[80]: Connection closed by authenticating user margot 192.168.10.20 port 54274 [preauth]
```

On y retrouve, sans surprise, la fin de notre tentative d'intrusion. Là où `journalctl` devient vraiment intéressant, c'est avec ses filtres. L'option `-t` sélectionne les messages par étiquette, comme notre `brulerie` :

```console
root@srv-web:~# journalctl -t brulerie
Jan 04 08:05:02 srv-web brulerie[77]: Torrefaction du lot 42 terminee
Jan 04 08:05:02 srv-web brulerie[78]: Badge refuse a la porte de l'atelier
```

::: question
Hé, il y a un numéro entre crochets cette fois ! Vous aviez dit que `logger` ne l'envoyait pas !
:::

Bien vu ! C'est l'une des forces de journald : il ne se contente pas de croire ce que le programme lui raconte. Au moment où le message arrive, il demande au noyau Linux **qui** l'a envoyé, et note lui-même le numéro du processus. Le fichier `syslog`, lui, contient le texte tel que `logger` l'a écrit, sans numéro.

L'option `-u` (comme *unit*) affiche les messages d'un service. Voici par exemple ceux du serveur SSH, qui s'appelle `ssh` sous Ubuntu :

```console
root@srv-web:~# journalctl -u ssh
Jan 04 08:05:00 srv-web systemd[1]: Starting OpenBSD Secure Shell server...
Jan 04 08:05:00 srv-web systemd[1]: Started OpenBSD Secure Shell server.
Jan 04 08:05:00 srv-web sshd[72]: Server listening on 0.0.0.0 port 22.
Jan 04 08:05:00 srv-web sshd[72]: Server listening on :: port 22.
Jan 04 08:05:02 srv-web sshd[79]: Invalid user admin from 192.168.10.20 port 54264
Jan 04 08:05:02 srv-web sshd[79]: pam_unix(sshd:auth): check pass; user unknown
Jan 04 08:05:02 srv-web sshd[79]: pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=192.168.10.20
Jan 04 08:05:02 srv-web sshd[79]: Failed password for invalid user admin from 192.168.10.20 port 54264 ssh2
Jan 04 08:05:02 srv-web sshd[79]: Connection closed by invalid user admin 192.168.10.20 port 54264 [preauth]
Jan 04 08:05:02 srv-web sshd[80]: pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=192.168.10.20  user=margot
Jan 04 08:05:02 srv-web sshd[80]: Failed password for margot from 192.168.10.20 port 54274 ssh2
Jan 04 08:05:02 srv-web sshd[80]: Connection closed by authenticating user margot 192.168.10.20 port 54274 [preauth]
```

On y voit son démarrage, puis toute notre tentative d'intrusion, sans avoir eu à fouiller `auth.log`.

L'option `-p` (comme *priority*) ne garde que les messages d'une gravité donnée **ou plus grave**, et `-b` (comme *boot*) ceux du démarrage en cours. Pour la tester, envoyons d'abord une vraie erreur (gravité `err`), dans l'une des catégories libres, `local0`, puis demandons tout ce qui, depuis que la machine a démarré, mérite au moins un avertissement :

```console
root@srv-web:~# logger -t brulerie -p local0.err "Four numero 2 en surchauffe"
root@srv-web:~# journalctl -p warning -b
Jan 04 08:05:00 srv-web systemd-sysv-generator[50]: SysV service '/etc/init.d/init.ohasd' lacks a native systemd unit file. Automatically generating a unit file for compatibility. Please update package to include a native systemd unit file, in order to make it more safe and robust.
Jan 04 08:05:00 srv-web chronyd[65]: Invalid host 2.debian.pool.ntp.org
Jan 04 08:05:02 srv-web brulerie[78]: Badge refuse a la porte de l'atelier
Jan 04 08:05:02 srv-web brulerie[81]: Four numero 2 en surchauffe
```

On retrouve nos deux messages : le badge refusé (`warning`) et la surchauffe du four (`err`, plus grave encore). Rien d'autre depuis le démarrage : la machine se porte bien.

Enfin, comme tout journal grossit, il est bon de savoir combien de place il occupe :

```console
root@srv-web:~# journalctl --disk-usage
Archived and active journals take up 8.0M in the file system.
```

### Tout ne passe pas par syslog

Une dernière remarque avant de conclure. Certains programmes tiennent leurs journaux **eux-mêmes**, dans leurs propres fichiers, sans passer ni par journald ni par rsyslog. C'est le cas de nginx, le serveur web de la boutique, qui note chaque page servie dans `/var/log/nginx/access.log`, avec l'adresse du visiteur, l'heure, la page demandée, la réponse (`200` : tout va bien) et le logiciel du visiteur :

```console
root@srv-web:~# cat /var/log/nginx/access.log
192.168.10.20 - - [04/Jan/2027:08:05:02 +0000] "GET / HTTP/1.1" 200 77 "-" "curl/8.5.0"
```

On y reconnaît la visite que nous avons faite au chapitre précédent depuis `PC-ADMIN` (`192.168.10.20`), avec `curl`. Ces fichiers-là échappent à rsyslog : pour les centraliser, il faudra demander à rsyslog d'aller les lire. Nous verrons comment dans la partie 3.

::: summary
- Sous Linux, les journaux sont rangés dans `/var/log` : `syslog` (presque tout), `auth.log` (l'authentification), `kern.log` (le noyau), et des dossiers propres à certains logiciels comme `nginx/`.
- Une ligne de journal se lit ainsi : **date**, **machine**, **programme**`[PID]`, **message**. Dans les fichiers d'Ubuntu, la date n'a ni année ni fuseau horaire.
- `logger` écrit dans le journal ; `-t` choisit l'étiquette, `-p` la catégorie et la gravité (`user.notice` par défaut).
- Les programmes n'écrivent pas eux-mêmes dans `/var/log` : le démon **rsyslog** reçoit les messages et les range selon ses **règles** (`/etc/rsyslog.d/50-default.conf`), qui associent un **sélecteur** `catégorie.gravité` à une destination.
- `auth.log` garde la trace de toutes les tentatives de connexion, réussies ou non : `Invalid user`, `Failed password`, avec l'adresse de l'appelant.
- **systemd-journald** reçoit les messages en premier, les garde dans un journal binaire et en transmet une copie à rsyslog. On l'interroge avec `journalctl` : `-n` (les derniers), `-t` (une étiquette), `-u` (un service), `-p` (une gravité minimale), `-b` (le démarrage en cours).
- Certains programmes, comme nginx, tiennent leurs propres fichiers de journaux, hors de syslog.
:::
