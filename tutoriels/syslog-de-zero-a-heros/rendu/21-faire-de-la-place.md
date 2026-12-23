## Faire de la place

Un carnet se remplit page après page, et le jour où il est plein, on ne peut plus rien y écrire. Un disque dur fait exactement la même chose, sauf qu'il ne prévient personne.

Notre collecteur reçoit les journaux de toute la brûlerie, jour et nuit, et il n'en jette aucun. Combien de temps cela peut-il durer ?

### Où en est-on ?

Deux commandes répondent à la question. `df` regarde le disque, `du` pèse les dossiers :

```console
root@srv-logs:/etc/rsyslog.tls# cd /var/log/machines
root@srv-logs:/var/log/machines# df -h /var/log
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        48G  8.6M   48G   1% /
root@srv-logs:/var/log/machines# du -sh *
8.0K	R-MIRABELLE
8.0K	SRV-FICHIERS.mirabelle.lan
8.0K	SW-BUREAU
8.0K	SW-SERVEURS
32K	pc-admin
32K	srv-web
```

L'option `-h` signifie *human* : des kilo, des méga et des gigaoctets plutôt que de longs nombres. Nos journaux pèsent quelques kilo-octets sur un disque de 48 Go. À ce rythme, nous sommes tranquilles pour longtemps.

Seulement, un journal ne grossit pas toujours au même rythme. Un programme en panne peut écrire la même plainte mille fois par seconde, tout un week-end. Imitons-le. Plutôt que d'attendre lundi, `fallocate` donne d'un coup 40 Go au journal de `SRV-WEB` :

```console
root@srv-logs:/var/log/machines# fallocate -l 40G srv-web/messages.log
root@srv-logs:/var/log/machines# df -h /var/log
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        48G   41G  8.0G  84% /
```

### Supprimer ne suffit pas

Il faut de la place, et vite. Le coupable est connu : on le supprime.

```console
root@srv-logs:/var/log/machines# rm srv-web/messages.log
root@srv-logs:/var/log/machines# ls -l srv-web
total 0
root@srv-logs:/var/log/machines# df -h /var/log
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        48G   41G  8.0G  84% /
```

Relisez bien les deux réponses. Le dossier est **vide**. Et le disque est toujours aussi plein.

::: question
Le fichier n'existe plus, et il occupe encore 40 Go ?
:::

Oui, et ce n'est pas un bug. Imaginez une salle d'archives. Le nom d'un fichier n'est que **l'étiquette collée sur le tiroir**. `rm` arrache l'étiquette ; le tiroir, lui, n'est vidé que lorsque plus personne ne s'en sert. Or quelqu'un a encore la main dedans. `lsof` (*list open files*) donne la liste des fichiers ouverts, et `+L1` ne garde que ceux qui ont moins d'une étiquette :

```console
root@srv-logs:/var/log/machines# lsof +L1
COMMAND  PID   USER FD   TYPE DEVICE    SIZE/OFF NLINK NODE NAME
rsyslogd  94 syslog 4w    REG    8,1 42949672960     0 3458 /var/log/machines/srv-web/messages.log (deleted)
```

Voilà notre homme. `rsyslogd` a ouvert ce fichier il y a longtemps, et il ne l'a jamais refermé : l'ouvrir et le refermer à chaque message lui ferait perdre un temps fou. La colonne `NLINK` compte les étiquettes : zéro. Et `(deleted)` confirme que le nom a disparu.

Le plus grave n'est pas la place perdue. Que devient un message qui arrive maintenant ?

```console
root@srv-web:/etc/rsyslog.tls# logger -t brulerie "Il y a quelqu un ?"
```

rsyslog l'écrit consciencieusement... dans le tiroir sans étiquette. Personne ne le lira jamais. Il faut lui dire de lâcher ce fichier, et nous savons déjà parler à un programme : avec un **signal**. Au chapitre 19, `STOP` le figeait. Celui-ci s'appelle `HUP`, et rsyslog le comprend ainsi : « referme tous tes fichiers, puis rouvre-les ».

```console
root@srv-logs:/var/log/machines# ls -l srv-web
total 0
root@srv-logs:/var/log/machines# systemctl kill -s HUP rsyslog
root@srv-logs:/var/log/machines# df -h /var/log
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        48G  8.6M   48G   1% /
```

Les 40 Go sont revenus. Vérifions que `SRV-WEB` a retrouvé son journal :

```console
root@srv-web:/etc/rsyslog.tls# logger -t brulerie "Un, deux, un, deux"
```

```console
root@srv-logs:/var/log/machines# cat srv-web/messages.log
2026-12-23T19:43:26.926000+00:00 srv-web notice brulerie: Un, deux, un, deux
```

Le fichier est réapparu, avec un seul message : le tout dernier. « Il y a quelqu'un ? » est perdu.

::: error
Ne supprimez jamais le journal d'un programme qui tourne sans le prévenir. Vous ne récupérez pas la place, et vous perdez tout ce qui s'écrit ensuite, sans le moindre message d'erreur.
:::

### Et si on renomme ?

Changer l'étiquette sans l'arracher, cela donne quoi ?

```console
root@srv-logs:/var/log/machines# mv srv-web/messages.log srv-web/hier.log
```

```console
root@srv-web:/etc/rsyslog.tls# logger -t brulerie "Dans quel fichier ?"
```

```console
root@srv-logs:/var/log/machines# ls srv-web
hier.log
root@srv-logs:/var/log/machines# tail -n 1 srv-web/hier.log
2026-12-23T19:43:27.926000+00:00 srv-web notice brulerie: Dans quel fichier ?
root@srv-logs:/var/log/machines# mv srv-web/hier.log srv-web/messages.log
```

rsyslog a suivi le tiroir, pas le nom : il écrit dans `hier.log` sans rien remarquer. Et cette fois, c'est une bonne nouvelle, car **rien n'est perdu**.

Nous tenons la recette pour tourner une page proprement :

1. on **renomme** le journal ; rsyslog continue d'y écrire ;
2. on lui envoie `HUP` ; il crée un journal neuf sous l'ancien nom ;
3. on range l'ancien : on le compresse, et on jette les plus vieux.

Cela s'appelle une **rotation**. Il reste à trouver quelqu'un pour la faire chaque nuit.

### logrotate, le concierge

Ce quelqu'un est déjà installé, et nous l'avons croisé au chapitre 13 : il s'appelle `logrotate`. Il s'occupe de `/var/log/syslog`, et il ignore tout de nos tiroirs de `/var/log/machines` : c'est nous qui les avons créés. Il est temps de tenir notre promesse et de les lui présenter.

Pour envoyer le signal, rsyslog lui fournit même un petit script :

```console
root@srv-logs:/var/log/machines# cat /usr/lib/rsyslog/rsyslog-rotate
#!/bin/sh

if [ -d /run/systemd/system ]; then
    systemctl kill -s HUP rsyslog.service
fi
```

Écrivons notre règle. Un fichier par sujet, dans `/etc/logrotate.d` :

```console
root@srv-logs:/var/log/machines# cat > /etc/logrotate.d/machines <<'FIN'
/var/log/machines/*/*.log {
    daily
    rotate 30
    dateext
    compress
    delaycompress
    missingok
    notifempty
    sharedscripts
    postrotate
        /usr/lib/rsyslog/rsyslog-rotate
    endscript
}
FIN
root@srv-logs:/var/log/machines# logrotate -d /etc/logrotate.d/machines 2>&1 | grep rotations
rotating pattern: /var/log/machines/*/*.log  after 1 days (30 rotations)
```

Mot à mot :

| Mot | Ce qu'il demande |
| --- | --- |
| `/var/log/machines/*/*.log` | tous les journaux de toutes les machines |
| `daily` | une rotation par jour |
| `rotate 30` | garder trente anciens journaux, jeter le suivant |
| `dateext` | mettre la date dans le nom plutôt qu'un numéro |
| `compress` | compresser les anciens |
| `delaycompress` | mais laisser le plus récent tel quel |
| `missingok` | pas de fichier ? pas de drame |
| `notifempty` | ne pas tourner une page blanche |
| `postrotate` … `endscript` | la commande à lancer ensuite : notre `HUP` |
| `sharedscripts` | une seule fois pour tous, et non une fois par fichier |

::: question
Pourquoi `delaycompress` ?
:::

Parce qu'entre le changement de nom et le signal, rsyslog écrit encore dans l'ancien fichier. Mieux vaut ne pas le compresser sous sa plume.

L'option `-d` (*debug*) a servi de répétition générale : logrotate lit la règle, raconte ce qu'il ferait, et ne touche à rien. Prenez l'habitude de commencer par elle. Puis forçons une vraie rotation avec `-f`, sans attendre la nuit :

```console
root@srv-logs:/var/log/machines# logrotate -f /etc/logrotate.d/machines
root@srv-logs:/var/log/machines# ls -l srv-web
total 4
-rw-r----- 1 syslog adm 155 Dec 23 19:43 messages.log-20261223
```

`messages.log-20261223` : l'ancien journal porte la date du jour. Le nouveau n'existe pas encore ; rsyslog le créera au prochain message.

### Le concierge passe la nuit

Qui réveille logrotate ? Un **minuteur** de systemd :

```console
root@srv-logs:/var/log/machines# systemctl list-timers logrotate.timer
NEXT                        LEFT          LAST                        PASSED       UNIT            ACTIVATES
Thu 2026-12-24 00:00:00 UTC 4h 16min left Wed 2026-12-23 18:25:42 UTC 1h 17min ago logrotate.timer logrotate.service

1 timers listed.
Pass --all to see loaded but inactive timers, too.
```

La colonne `NEXT` donne le prochain passage : minuit. Laissons passer deux nuits.

```console
root@srv-logs:/var/log/machines# ls -l srv-web
total 48
-rw-r----- 1 syslog adm 16405 Dec 25 19:31 messages.log
-rw-r----- 1 syslog adm   118 Dec 23 19:43 messages.log-20261223.gz
-rw-r----- 1 syslog adm   670 Dec 23 23:33 messages.log-20261224.gz
-rw-r----- 1 syslog adm 19386 Dec 24 23:30 messages.log-20261225
root@srv-logs:/var/log/machines# zgrep -h 'Un, deux' srv-web/*.gz
2026-12-23T19:43:26.926000+00:00 srv-web notice brulerie: Un, deux, un, deux
```

Tout y est : le journal du jour, celui de la dernière nuit encore lisible, et les plus vieux en `.gz`. Et pas besoin de les décompresser pour y chercher quelque chose : `zgrep` est un `grep` qui sait lire les fichiers compressés.

::: warning
La date du nom est celle de la **rotation**. Un journal tourné à minuit contient donc les messages de la **veille**. Pensez-y le jour où vous chercherez ce qui s'est passé « le 24 ».
:::

### Et si le disque se remplit quand même ?

La rotation passe une fois par jour. Un programme vraiment bavard n'a pas besoin d'autant de temps. Remplissons le disque jusqu'au dernier octet pour voir ce qui arrive. `dd` recopie des zéros, et il ne s'arrêtera que faute de place :

```console
root@srv-logs:/var/log/machines# dd if=/dev/zero of=/var/log/gros.log bs=1M
dd: error writing '/var/log/gros.log': No space left on device
49144+0 records in
49143+0 records out
51530579679 bytes (52 GB, 48 GiB) copied, 0.0008677 s, 59.4 TB/s
root@srv-logs:/var/log/machines# df -h /var/log
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        48G   48G     0 100% /
```

C'est à ce moment qu'un client paie sa commande :

```console
root@srv-web:/etc/rsyslog.tls# logger -t brulerie "Commande 1205 payee"
```

```console
root@srv-logs:/var/log/machines# grep -c 1205 srv-web/messages.log
0
root@srv-logs:/var/log/machines# journalctl -u rsyslog -n 2 --no-pager
Dec 25 19:43:33 srv-logs rsyslogd[94]: file '/var/log/syslog'[3] write error - see https://www.rsyslog.com/solving-rsyslog-write-errors/ for help OS error: No space left on device [v8.2610.0 try https://www.rsyslog.com/e/2027 ]
Dec 25 19:43:33 srv-logs rsyslogd[94]: action 'action-7-builtin:omfile' (module 'builtin:omfile') message lost, could not be processed. Check for additional error messages before this one. [v8.2610.0 try https://www.rsyslog.com/e/2027 ]
```

Zéro ligne : la commande 1205 n'a pas été écrite. rsyslog s'en plaint, et sa phrase est claire : `No space left on device`, puis `message lost`. Remarquez où nous la lisons. Pas dans `/var/log/syslog`, puisqu'il ne peut plus y écrire ! C'est `journald`, avec son propre carnet, qui a gardé la trace.

Libérons la place :

```console
root@srv-logs:/var/log/machines# rm /var/log/gros.log
root@srv-logs:/var/log/machines# df -h /var/log
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        48G  8.7M   48G   1% /
```

Il n'y a rien à redémarrer. Le message suivant passe :

```console
root@srv-web:/etc/rsyslog.tls# logger -t brulerie "Commande 1206 payee"
```

```console
root@srv-logs:/var/log/machines# grep Commande srv-web/messages.log
2026-12-25T19:43:35.041000+00:00 srv-web notice brulerie: Commande 1206 payee
```

De 1205, pas de trace.

::: question
Et RELP, alors ? Il ne devait plus rien perdre !
:::

RELP garantit que le message **arrive** au collecteur, et il est bien arrivé. Le facteur a fait son travail ; c'est la boîte aux lettres qui débordait. Heureusement, `SRV-WEB` tient toujours son propre journal :

```console
root@srv-web:/etc/rsyslog.tls# grep Commande /var/log/syslog
Dec 23 18:32:39 srv-web brulerie: Commande 1187 expediee
Dec 25 19:43:33 srv-web brulerie: Commande 1205 payee
Dec 25 19:43:35 srv-web brulerie: Commande 1206 payee
```

### Ne pas en arriver là

Trois précautions valent mieux qu'une longue nuit :

- **Une partition pour `/var/log`.** Si les journaux débordent, ils ne remplissent que leur propre partition, et le reste du serveur continue de vivre.
- **Une taille maximale.** Ajoutez `maxsize 1G` à la règle, et logrotate tournera la page dès qu'un journal dépasse 1 Go, sans attendre le lendemain. Attention, il ne le voit que lorsqu'il passe : il faut alors le réveiller plus souvent, toutes les heures par exemple.
- **Une alarme.** Un disque à 80 % est un petit souci. À 100 %, c'est une panne. Quelqu'un doit être prévenu entre les deux ; nous nous en occuperons dans la dernière partie.

### Combien de temps garder ?

Nous avons écrit `rotate 30` : trente jours. Est-ce assez ?

Trop peu, et le jour où vous découvrez une intrusion vieille de deux mois, il n'y a plus rien à lire. Trop, et vous conservez sans raison des noms, des adresses et des habitudes. Car un journal parle de **personnes**, et la loi s'y intéresse.

En France, la CNIL a publié une recommandation sur ce sujet (délibération n° 2021-122 du 14 octobre 2021). Pour les journaux qui tracent qui a fait quoi, elle propose de les garder **entre six mois et un an** dans le cas général. On peut aller plus loin, mais il faut pouvoir le justifier.

::: remember
Une durée de conservation se **décide**, s'écrit quelque part et s'explique. « On garde tout, on ne sait jamais » n'est pas une durée.
:::

Pour un an, il suffirait d'écrire `rotate 365`. Vérifiez seulement, avec `du`, que le disque suivra.

::: summary
- `df -h` montre le disque, `du -sh` pèse un dossier.
- Un fichier supprimé mais encore ouvert occupe toujours sa place ; `lsof +L1` le retrouve.
- `HUP` demande à rsyslog de refermer ses fichiers et de les rouvrir.
- Une rotation : renommer, envoyer `HUP`, compresser, jeter les plus vieux. `logrotate` s'en charge chaque nuit, d'après les règles de `/etc/logrotate.d`.
- `logrotate -d` répète sans rien toucher, `-f` force.
- `zgrep` cherche dans les journaux compressés.
- Disque plein : les messages sont perdus, même avec RELP. rsyslog le dit, et c'est `journalctl` qui garde sa plainte.
- La durée de conservation est une décision, pas un oubli.
:::

Nos journaux arrivent à l'heure, sans perte, sous enveloppe, et ils ont de la place. Tout cela tient-il encore lorsqu'il faut le refaire seul, sur une machine neuve, un vendredi soir ?
