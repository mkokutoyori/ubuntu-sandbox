# Partie 3 : Ranger {.part}

::: part-intro
Tous les journaux de la Brûlerie arrivent enfin au même endroit. Le problème, c'est qu'ils y arrivent en vrac. Dans cette troisième partie, nous allons apprendre à rsyslog à ranger : un tiroir par machine, des étagères selon la gravité, une étiquette lisible sur chaque ligne. Nous irons aussi chercher les journaux qui échappent encore à syslog, comme ceux du serveur web. Et nous finirons, bien sûr, par un TP.
:::

## Un tiroir par machine

Entrez dans la réserve de la Brûlerie. Les sacs de café y sont rangés par origine, chacun sur son étagère, avec une étiquette. Imaginez qu'on vide tout dans une seule grande caisse : le café serait toujours là, aucun grain ne manquerait, et pourtant plus personne ne pourrait travailler. C'est exactement ce que nous avons fait avec nos journaux.

```console
root@srv-logs:~# wc -l /var/log/syslog
235 /var/log/syslog
root@srv-logs:~# grep -c srv-web /var/log/syslog
57
root@srv-logs:~# grep -c srv-logs /var/log/syslog
131
```

La commande `wc -l` compte les lignes d'un fichier, et `grep -c` compte celles qui contiennent un texte. Voyez comme `srv-web` est noyé dans la masse : la plus grosse part des lignes vient de `srv-logs` lui-même, qui n'a pourtant rien de passionnant à raconter.

Dans ce chapitre, chaque machine va recevoir son propre dossier.

### Un nom de fichier à trou

Nous savons déjà écrire une règle qui dépose des messages dans un fichier. Avec huit machines, nous pourrions en écrire huit, une par nom. Mais il faudrait en ajouter une à chaque nouvel ordinateur, et le jour où nous oublierions, ses messages partiraient dans la caisse commune.

rsyslog propose bien mieux : un nom de fichier **avec un trou dedans**.

```text
/var/log/machines/%HOSTNAME%/messages.log
```

Vous connaissez ce trou : `HOSTNAME` est le champ « nom de la machine » du message, celui que nous avons disséqué au chapitre 6. À chaque message qui arrive, rsyslog remplace `%HOSTNAME%` par ce que contient le champ. Un message de `srv-web` va dans `/var/log/machines/srv-web/messages.log`, un message de `pc-admin` dans `/var/log/machines/pc-admin/messages.log`, et ainsi de suite.

Un texte à trous de ce genre s'appelle un **modèle** (*template*). Les morceaux entre `%` s'appellent des **propriétés** : ce sont les informations que rsyslog connaît sur le message. Créons une règle qui s'en sert, sur `SRV-LOGS` :

```console
root@srv-logs:~# cat > /etc/rsyslog.d/40-machines.conf <<'FIN'
template(name="ParMachine" type="string"
         string="/var/log/machines/%HOSTNAME%/messages.log")
if $fromhost-ip != "127.0.0.1" then {
    action(type="omfile" dynaFile="ParMachine"
           dirCreateMode="0750" dirGroup="adm"
           fileCreateMode="0640" fileGroup="adm")
    stop
}
FIN
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
```

Prenons-la morceau par morceau :

- `template(…)` définit le modèle et lui donne un nom, `ParMachine`. À lui seul, il ne fait rien : c'est une définition, comme on déclare une variable en programmation ;
- `if $fromhost-ip != "127.0.0.1" then { … }` ne laisse entrer que les messages venus **d'ailleurs**. `fromhost-ip` est l'adresse de la machine qui nous a remis le message. Pour ceux que `SRV-LOGS` produit lui-même, c'est `127.0.0.1`, l'adresse par laquelle une machine se parle à elle-même ;
- `dynaFile="ParMachine"` remplace le `file="…"` que nous connaissions : au lieu d'un nom fixe, on donne le nom d'un modèle ;
- `dirCreateMode`, `fileCreateMode`, `dirGroup` et `fileGroup` fixent les droits des dossiers et des fichiers que rsyslog va créer. Avec `0750`, `0640` et le groupe `adm`, seuls `syslog`, `root` et les administrateurs peuvent lire. Sans ces réglages, une `action(…)` crée des fichiers lisibles par tout le monde ;
- `stop` arrête là le voyage du message. Il ne descendra pas jusqu'aux règles suivantes.

::: question
Dans une condition, on écrit `$fromhost-ip` avec un dollar, et dans un modèle, `%HOSTNAME%` avec des pourcents. Pourquoi ?
:::

Parce que ce sont deux endroits différents. Un modèle est du **texte** : il faut un signe pour dire à rsyslog où commence et où finit le trou. Une condition est du **code** : le dollar y annonce une propriété, comme il annonce une variable dans un script du shell. Derrière, ce sont les mêmes informations.

Vérifions. Un message depuis `PC-ADMIN`, un autre depuis `SRV-WEB` :

```console
root@pc-admin:~# logger "un message pour mon tiroir"
```

```console
root@srv-web:~# logger "un message pour mon tiroir"
```

Et sur `SRV-LOGS` :

```console
root@srv-logs:~# ls -l /var/log/machines
total 8
drwxr-x--- 2 syslog adm 4096 Dec 23 21:51 pc-admin
drwxr-x--- 2 syslog adm 4096 Dec 23 21:51 srv-web
root@srv-logs:~# grep 'mon tiroir' /var/log/machines/*/messages.log
/var/log/machines/pc-admin/messages.log:Dec 23 21:51:07 pc-admin root: un message pour mon tiroir
/var/log/machines/pc-admin/messages.log:Dec 23 21:51:07 pc-admin root: un message pour mon tiroir
/var/log/machines/srv-web/messages.log:Dec 23 21:51:07 srv-web root: un message pour mon tiroir
/var/log/machines/srv-web/messages.log:Dec 23 21:51:07 srv-web root: un message pour mon tiroir
```

Magnifique ! Personne n'a créé ces dossiers à la main : rsyslog les a fabriqués en recevant le premier message de chaque machine. Branchez demain une neuvième machine, elle aura son tiroir toute seule.

::: question
Pourquoi chaque message est-il rangé deux fois ?
:::

Parce que nous venons de redémarrer rsyslog sur `SRV-LOGS`. Souvenez-vous de la fin du chapitre 9 : quand la connexion a été coupée, l'expéditeur préfère envoyer un message deux fois plutôt que pas du tout. Seul le **premier** message envoyé après le redémarrage est doublé, les suivants arrivent normalement. Vous reverrez ce doublon à chaque fois que nous modifierons la configuration du collecteur.

Et `/var/log/syslog`, que devient-il ?

```console
root@srv-logs:~# grep -c tiroir /var/log/syslog
0
root@srv-logs:~# logger "et moi ?"
root@srv-logs:~# tail -n 1 /var/log/syslog
Dec 23 21:51:10 srv-logs root: et moi ?
```

Zéro : les messages des autres machines n'y entrent plus, grâce à `stop`. Le fichier redevient ce qu'il est sur n'importe quel serveur Ubuntu, le journal de la machine elle-même.

::: info
Les anciennes lignes, elles, ne bougent pas. rsyslog décide où ranger un message **au moment où il arrive** ; il ne retourne jamais fouiller dans ce qu'il a déjà écrit.
:::

### L'ordre des fichiers compte

Il reste les équipements Cisco. Au chapitre 10, nous leur avons donné leur propre port et leur propre jeu de règles, `cisco`, qui écrit dans `/var/log/cisco.log`. Leurs messages ne passent donc pas par la règle que nous venons d'écrire. Donnons-leur le même modèle :

```console
root@srv-logs:~# cat > /etc/rsyslog.d/30-cisco.conf <<'FIN'
module(load="pmciscoios")
parser(name="cisco.origine" type="pmciscoios" present.origin="on")
input(type="imudp" port="10514" ruleset="cisco")
ruleset(name="cisco" parser=["cisco.origine", "rsyslog.rfc3164"]) {
    action(type="omfile" dynaFile="ParMachine"
           dirCreateMode="0750" dirGroup="adm"
           fileCreateMode="0640" fileGroup="adm")
}
FIN
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd:  Could not find template 1 'ParMachine' - action disabled [v8.2610.0 try https://www.rsyslog.com/e/3003 ]
rsyslogd: error during parsing file /etc/rsyslog.d/30-cisco.conf, on or before line 5: errors occurred in file '/etc/rsyslog.d/30-cisco.conf' around line 5 [v8.2610.0 try https://www.rsyslog.com/e/2207 ]
```

Aïe. `rsyslogd -N1` a fait son travail et nous évite une mauvaise surprise : `Could not find template 1 'ParMachine'`. Le modèle est introuvable. Pourtant, nous l'avons bien écrit !

Souvenez-vous de la dernière ligne de `/etc/rsyslog.conf` : `$IncludeConfig /etc/rsyslog.d/*.conf`. rsyslog lit ces fichiers **dans l'ordre alphabétique**. Il a donc lu `30-cisco.conf` avant `40-machines.conf`, et il est tombé sur un nom dont personne ne lui avait encore parlé. Un modèle doit être défini **avant** d'être utilisé.

La solution tient en une commande : renommer le fichier.

```console
root@srv-logs:~# cd /etc/rsyslog.d
root@srv-logs:/etc/rsyslog.d# mv 40-machines.conf 25-machines.conf
root@srv-logs:/etc/rsyslog.d# ls
20-ufw.conf  25-machines.conf  30-cisco.conf  50-default.conf
root@srv-logs:/etc/rsyslog.d# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:/etc/rsyslog.d# systemctl restart rsyslog
root@srv-logs:/etc/rsyslog.d# cd
```

Plus d'erreur. Voilà à quoi servent les nombres au début de ces noms : ils ne sont pas décoratifs, ils fixent l'ordre de lecture. Remarquez aussi que `25` reste avant `50-default.conf`. Heureusement : si notre règle passait après, les messages seraient déjà écrits dans `/var/log/syslog` au moment où `stop` les arrête.

::: remember
Dans `/etc/rsyslog.d`, les fichiers sont lus dans l'ordre alphabétique, et les règles s'appliquent dans cet ordre. On place d'abord les définitions, puis les règles les plus précises, puis les règles générales.
:::

Provoquons un message sur `SW-BUREAU`, en donnant une description au port d'une imprimante :

```ios
SW-BUREAU#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-BUREAU(config)#interface FastEthernet0/5
SW-BUREAU(config-if)#description Imprimante du bureau
SW-BUREAU(config-if)#end
*Dec 23 21:51:10.619: %SYS-5-CONFIG_I: Configured from console by console
SW-BUREAU#copy running-config startup-config
Destination filename [startup-config]?
Building configuration...
[OK]
```

```console
root@srv-logs:~# ls /var/log/machines
pc-admin  srv-web  SW-BUREAU
root@srv-logs:~# cat /var/log/machines/SW-BUREAU/messages.log
Dec 23 21:51:10 SW-BUREAU %SYS-5-CONFIG_I: Configured from console by console
```

Le commutateur a son tiroir, et son nom vient de `logging origin-id hostname`, le réglage du chapitre 10. Nos efforts de l'époque sont récompensés : sans lui, le dossier s'appellerait `192.168.10.2`.

### Un nom, cela se falsifie

Arrêtons-nous un instant, car nous venons de faire quelque chose d'un peu imprudent. Relisez le modèle :

```text
/var/log/machines/%HOSTNAME%/messages.log
```

Qui choisit la valeur de `HOSTNAME` ? L'**expéditeur** du message. Autrement dit, nous laissons n'importe quelle machine du réseau écrire un morceau d'un chemin de fichier sur notre serveur. Que se passe-t-il si elle prétend s'appeler `../../../tmp/surprise` ? Pour Linux, `..` veut dire « le dossier du dessus ». Essayons, depuis `PC-ADMIN`, avec un message RFC 5424 écrit à la main. La commande `nc` (*netcat*) envoie sur le réseau le texte qu'on lui donne, ici en UDP (`-u`), et s'arrête au bout d'une seconde (`-w1`) ; `date -Is` écrit l'heure au format du chapitre 6 :

```console
root@pc-admin:~# echo "<13>1 $(date -Is) ../../../tmp/surprise essai - - - coucou" | nc -u -w1 srv-logs 514
```

```console
root@srv-logs:~# ls /tmp/surprise
ls: cannot access '/tmp/surprise': No such file or directory
root@srv-logs:~# grep blocked /var/log/syslog
Dec 23 21:51:11 srv-logs rsyslogd: omfile: dynafile path traversal blocked: '/var/log/machines/../../../tmp/surprise/messages.log' resolves outside base '/var/log/machines' [v8.2610.0 try https://www.rsyslog.com/e/2207 ]
```

Ouf ! rsyslog a vu le piège. Il a remarqué que le chemin sortait de `/var/log/machines`, la partie du modèle qui se trouve avant le trou, et il a refusé d'écrire (*path traversal blocked*). Il l'a même signalé dans son journal.

::: warning
Cette protection n'existe que dans les versions récentes de rsyslog. Un serveur plus ancien aurait suivi le chemin sans sourciller, et écrit partout où le compte `syslog` en a le droit. Et même ici, le message est perdu : nous ne l'avons rangé nulle part.
:::

Mieux vaut donc nettoyer le nom nous-mêmes. Une propriété accepte des options, après deux points. `secpath-replace` remplace chaque `/` par un `_`, pour que le nom ne puisse plus désigner qu'un seul dossier :

```console
root@srv-logs:~# sed -i 's/%HOSTNAME%/%HOSTNAME:::secpath-replace%/' /etc/rsyslog.d/25-machines.conf
root@srv-logs:~# grep string= /etc/rsyslog.d/25-machines.conf
         string="/var/log/machines/%HOSTNAME:::secpath-replace%/messages.log")
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
```

::: question
Pourquoi **trois** fois deux points ?
:::

La forme complète est `%propriété:début:fin:options%`. Le début et la fin servent à ne garder qu'une partie du texte, par exemple les trois premiers caractères. Nous voulons tout le nom : nous laissons ces deux cases vides, et il ne reste que leurs séparateurs.

Recommençons l'attaque, avec un second nom vicieux, `..` tout court, qui ne contient pas de barre oblique :

```console
root@pc-admin:~# echo "<13>1 $(date -Is) ../../../tmp/surprise essai - - - coucou" | nc -u -w1 srv-logs 514
root@pc-admin:~# echo "<13>1 $(date -Is) .. essai - - - coucou" | nc -u -w1 srv-logs 514
```

```console
root@srv-logs:~# ls -A /var/log/machines
_.  .._.._.._tmp_surprise  pc-admin  srv-web  SW-BUREAU
root@srv-logs:~# cat /var/log/machines/_./messages.log
Dec 23 21:51:14 .. essai coucou
```

Les deux messages sont là, chacun dans un dossier au nom bizarre mais inoffensif. L'option s'occupe aussi des noms `.` et `..`, dont elle remplace le premier point. L'option `-A` de `ls` était nécessaire pour les voir tous : Linux cache les noms qui commencent par un point.

Et c'est tant mieux qu'ils soient visibles : un tiroir nommé `.._.._.._tmp_surprise` dans une brûlerie où aucune machine ne s'appelle ainsi, c'est un signal. Nous savons d'où il vient ; faisons le ménage :

```console
root@srv-logs:~# rm -r /var/log/machines/_. /var/log/machines/.._*
root@srv-logs:~# ls -A /var/log/machines
pc-admin  srv-web  SW-BUREAU
```

::: remember
Tout ce que contient un message a été écrit par quelqu'un d'autre. Dès qu'une propriété sert à fabriquer un nom de fichier, on lui ajoute `secpath-replace`.
:::

Il reste une faiblesse que `secpath-replace` ne corrige pas : une machine peut toujours prétendre s'appeler `srv-web` et déposer de faux messages dans son tiroir. Pour s'en prémunir, on peut ranger selon `%FROMHOST-IP%`, l'adresse d'où le message est vraiment arrivé. Mais « 192.168.50.20 » est moins parlant que « srv-web », et une adresse peut changer. La vraie réponse est de demander aux machines de **prouver** leur identité, avec des certificats : ce sera l'un des sujets de la partie 4.

### L'enquête, version rangée

Un visiteur essaie deux mots de passe, sur deux serveurs :

```console
root@pc-admin:~# sshpass -p 123456 ssh -o StrictHostKeyChecking=no stagiaire@srv-web true
Permission denied, please try again.
root@pc-admin:~# sshpass -p 123456 ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers true
Permission denied, please try again.
```

Attendons le passage de la tâche planifiée de `SRV-FICHIERS`, puis cherchons :

```console
root@srv-logs:~# ls /var/log/machines
pc-admin  SRV-FICHIERS.mirabelle.lan  srv-web  SW-BUREAU
root@srv-logs:~# grep -h 'Failed password\|Transfert-Echecs' /var/log/machines/*/messages.log | sort
Dec 23 21:51:16 SRV-FICHIERS.mirabelle.lan Transfert-Echecs.ps1[5176] Echec de connexion pour Administrator via sshd.exe (evenement 1100)
Dec 23 21:51:16 srv-web sshd[105]: Failed password for invalid user stagiaire from 192.168.10.20 port 58990 ssh2
```

Le tiroir de `SRV-FICHIERS` est apparu avec son premier message. Et notre méthode du chapitre 12 marche toujours : dans le shell, `*` signifie « tous les dossiers », donc `/var/log/machines/*/messages.log` désigne les journaux de toutes les machines à la fois. Si vous ne vous intéressez qu'à l'une d'elles, vous ouvrez son tiroir. Si vous cherchez une histoire qui en traverse plusieurs, vous les ouvrez toutes. Nous avons gagné sur les deux tableaux.

::: info
`%HOSTNAME%` n'est pas le seul trou possible. `%PROGRAMNAME%` est le nom du programme : `/var/log/machines/%HOSTNAME:::secpath-replace%/%PROGRAMNAME:::secpath-replace%.log` donnerait un fichier `sshd.log`, un fichier `cron.log`, etc., dans le dossier de chaque machine. `%$YEAR%`, `%$MONTH%` et `%$DAY%` sont la date du jour. Attention seulement à ne pas trop en faire : un placard aux deux cents tiroirs n'est pas mieux rangé qu'une caisse.
:::

Un dernier point, avant de refermer le chapitre. Ces nouveaux fichiers vont grossir, jour après jour, et **personne ne les coupe**. Les fichiers habituels d'Ubuntu, comme `/var/log/syslog`, sont découpés chaque semaine par un programme nommé `logrotate`, mais il ne connaît pas nos tiroirs. Rien ne presse avec huit machines ; nous le lui apprendrons dans la partie 4.

::: summary
- Un **modèle** (`template`) est un texte à trous. Les trous sont des **propriétés** du message, entre `%` : `%HOSTNAME%`, `%PROGRAMNAME%`…
- `action(type="omfile" dynaFile="modèle")` écrit dans un fichier dont le nom dépend du message. rsyslog crée les dossiers et les fichiers qui manquent ; `dirCreateMode`, `fileCreateMode`, `dirGroup` et `fileGroup` fixent leurs droits.
- Dans une condition, une propriété s'écrit avec un dollar : `if $fromhost-ip != "127.0.0.1" then { … }`.
- **`stop`** arrête le traitement d'un message : les règles suivantes ne le voient pas.
- Les fichiers de `/etc/rsyslog.d` sont lus par ordre alphabétique. Un modèle doit être défini **avant** d'être utilisé, d'où l'importance du nombre au début du nom.
- `HOSTNAME` est choisi par l'**expéditeur** ; `FROMHOST-IP` est l'adresse d'où le message est arrivé.
- Une propriété qui entre dans un nom de fichier prend toujours l'option **`secpath-replace`** : `%HOSTNAME:::secpath-replace%`.
:::
