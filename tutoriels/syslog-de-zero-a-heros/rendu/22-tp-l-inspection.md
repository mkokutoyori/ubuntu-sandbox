## TP : l'inspection

Le patron entre, plus pâle que d'habitude, une lettre à la main :

> « C'est l'assurance. Depuis l'histoire de l'autre week-end, ils envoient quelqu'un pour vérifier nos journaux. Une inspectrice. Elle arrive demain matin, et elle a joint sa liste. »

Il pose la feuille sur votre clavier. Tout en bas, une phrase est soulignée deux fois : *« Je ne vous demanderai pas si c'est fait. Je vous demanderai de me le montrer. »*

C'est le TP de la quatrième partie. Le principe n'a pas changé : le cahier des charges, des pistes, puis la correction.

### Le cahier des charges

1. **Une durée pour chaque journal.** Le journal de la sécurité se garde un an, avec une page par mois. Les autres journaux par sujet se gardent trente jours, avec une page par jour.
2. **Une liste d'invités.** Les portes sans enveloppe de `SRV-LOGS` ne s'ouvrent qu'aux machines qui en ont besoin. Montrez qu'un inconnu reste dehors, **et** que les invités entrent toujours.
3. **Rien ne se perd.** Arrêtez le collecteur pendant une heure, devant l'inspectrice, et montrez que tout arrive quand même.
4. **Et dans six mois ?** Chaque matin, `SRV-LOGS` doit vérifier lui-même trois choses : le disque, la date du certificat et le silence des machines. Si l'une d'elles cloche, une ligne apparaît dans `alertes.log`.

*Pistes : un fichier de `/etc/logrotate.d` peut contenir plusieurs règles. `ufw`, le pare-feu d'Ubuntu, sait réserver une porte à une adresse. `openssl x509` a une option `-checkend`, qui compte en secondes. `find` a une option `-mtime`. Et `logger` permet à un script d'écrire dans les journaux, exactement comme un programme.*

### Correction

#### 1. Une durée pour chaque journal

La règle du chapitre 21 s'occupe des tiroirs, dans `/var/log/machines`. Les journaux par sujet, eux, sont directement dans `/var/log`, et personne ne s'en charge. Écrivons deux règles dans un même fichier, puis demandons une répétition générale :

```console
root@srv-logs:/var/log/machines# cd
root@srv-logs:~# cat > /etc/logrotate.d/sujets <<'FIN'
/var/log/securite.log
{
    monthly
    rotate 12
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

/var/log/alertes.log
/var/log/boutique.log
/var/log/cables.log
/var/log/cisco.log
{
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
root@srv-logs:~# logrotate -d /etc/logrotate.d/sujets 2>&1 | grep error | head -n 1
error: skipping "/var/log/securite.log" because parent directory has insecure permissions (It's world writable or writable by group which is not "root") Set "su" directive in config file to tell logrotate which user/group should be used for rotation.
```

Une règle peut porter sur plusieurs fichiers : on les écrit les uns sous les autres, avant l'accolade. `monthly` avec `rotate 12` donne bien une année, `daily` avec `rotate 30` un mois.

Et pourtant, logrotate refuse ! Lisons sa plainte. Le dossier `/var/log` est ouvert en écriture à un groupe qui n'est pas `root`. Un membre de ce groupe pourrait y glisser un piège pendant que logrotate, qui a tous les droits, y déplace des fichiers. Il préfère donc s'abstenir, sauf si on lui dit **sous quelle identité** travailler, avec la directive `su`.

::: question
Mais alors, pourquoi les journaux d'Ubuntu, dans ce même dossier, tournent-ils sans problème ?
:::

Parce que cette directive est déjà écrite, dans le fichier principal :

```console
root@srv-logs:~# grep '^su' /etc/logrotate.conf
su root adm
root@srv-logs:~# logrotate -d /etc/logrotate.conf 2>&1 | grep -A 1 'pattern: /var/log/securite.log'
rotating pattern: /var/log/securite.log
 monthly (12 rotations)
root@srv-logs:~# logrotate -d /etc/logrotate.conf 2>&1 | grep -c error
0
```

Notre règle n'avait aucun défaut : c'est notre répétition qui était mal faite. En pleine nuit, logrotate ne lit pas `/etc/logrotate.d/sujets` tout seul ; il lit `/etc/logrotate.conf`, qui contient `su root adm` et qui appelle ensuite tous les fichiers du dossier. Testé de cette façon, plus une seule erreur.

::: remember
On teste une configuration **comme elle sera lue pour de vrai**. Un morceau essayé hors de son contexte peut échouer alors qu'il est bon, ou réussir alors qu'il est faux.
:::

#### 2. Une liste d'invités

Au chapitre 20, nous avions laissé la fenêtre ouverte : les portes `514` et `10514` acceptent des messages sans enveloppe et sans papiers. On ne peut pas les murer, car Windows et Cisco s'en servent. On peut choisir qui s'en approche.

Commençons par la liste, avant d'allumer quoi que ce soit :

```console
root@srv-logs:~# ufw allow 22/tcp
Rules updated
Rules updated (v6)
root@srv-logs:~# ufw allow 123/udp
Rules updated
Rules updated (v6)
root@srv-logs:~# ufw allow 2514/tcp
Rules updated
Rules updated (v6)
root@srv-logs:~# ufw allow from 192.168.50.30 to any port 514 proto tcp
Rules updated
root@srv-logs:~# ufw allow from 192.168.10.21 to any port 514 proto tcp
Rules updated
root@srv-logs:~# ufw allow from 192.168.50.1 to any port 10514 proto udp
Rules updated
root@srv-logs:~# ufw allow from 192.168.10.2 to any port 10514 proto udp
Rules updated
root@srv-logs:~# ufw allow from 192.168.50.2 to any port 10514 proto udp
Rules updated
```

Les trois premières portes restent ouvertes à tous : SSH (`22`), l'heure du chapitre 18 (`123`) et RELP sous enveloppe (`2514`), où ce sont les certificats qui font le tri. Les suivantes sont nominatives : les deux machines Windows pour la `514`, le routeur et les deux commutateurs pour la `10514`.

::: warning
L'ordre compte ! Un pare-feu qu'on allume refuse tout ce qui n'est pas sur sa liste. Si vous travaillez à distance et que vous oubliez la porte `22`, vous venez de vous enfermer dehors.
:::

Maintenant, on allume :

```console
root@srv-logs:~# ufw enable
Firewall is active and enabled on system startup
root@srv-logs:~# ufw status
Status: active

To                         Action      From
--                         ------      ----
22/tcp                     ALLOW       Anywhere
123/udp                    ALLOW       Anywhere
2514/tcp                   ALLOW       Anywhere
514/tcp                    ALLOW       192.168.50.30
514/tcp                    ALLOW       192.168.10.21
10514/udp                  ALLOW       192.168.50.1
10514/udp                  ALLOW       192.168.10.2
10514/udp                  ALLOW       192.168.50.2
22/tcp (v6)                ALLOW       Anywhere (v6)
123/udp (v6)               ALLOW       Anywhere (v6)
2514/tcp (v6)              ALLOW       Anywhere (v6)
```

Retentons le coup du chapitre 20, depuis `PC-ADMIN` : un message sans papiers, puis un message en règle.

```console
root@pc-admin:~/autorite# logger -n srv-logs -T -P 514 --rfc3164 -t brulerie "Encore sans papiers"
logger: failed to connect to srv-logs port 514
root@pc-admin:~/autorite# logger -t brulerie "Avec papiers"
```

```console
root@srv-logs:~# grep -r 'papiers' /var/log/machines --include=messages.log
/var/log/machines/pc-admin/messages.log:2026-12-25T20:34:53.745000+00:00 pc-admin notice brulerie: Avec papiers
root@srv-logs:~# tail -n 1 /var/log/ufw.log
Dec 25 20:34:56 srv-logs kernel: [177566.651603] [UFW BLOCK] IN=eth0 OUT= MAC=02:00:00:00:00:40:02:00:00:00:00:02:08:00 SRC=192.168.10.20 DST=192.168.50.10 LEN=60 TOS=0x00 PREC=0x00 TTL=63 ID=21189 DF PROTO=TCP SPT=36506 DPT=514 WINDOW=65535 RES=0x00 SYN URGP=0
```

Le premier n'est pas entré, le second est à sa place. Et le pare-feu a noté la tentative dans son propre journal, `ufw.log` : `SRC` donne l'adresse du curieux, `DPT` la porte où il a frappé. Un refus est aussi une information.

C'est à moitié prouvé. L'inspectrice a souligné la fin de la phrase : les invités doivent toujours entrer. Provoquons un événement sur Windows, avec un mot de passe faux, et un autre sur Cisco :

```console
root@pc-admin:~/autorite# sshpass -p 123456 ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers true
Permission denied, please try again.
```

```ios
SW-BUREAU#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-BUREAU(config)#end
Dec 25 20:34:58.747: %SYS-5-CONFIG_I: Configured from console by console
```

Laissons à la tâche planifiée de Windows le temps de passer :

```console
root@srv-logs:~# tail -q -n 1 /var/log/machines/{SW-BUREAU,SRV-FICHIERS*}/messages.log
2026-12-25T20:34:58.747+00:00 SW-BUREAU notice %SYS-5-CONFIG_I: Configured from console by console
2026-12-25T20:34:58.747000+00:00 SRV-FICHIERS.mirabelle.lan warning Transfert-Echecs.ps1[7500] Echec de connexion pour Administrator via sshd.exe (evenement 4604)
```

Les deux sont là.

::: audit
Une règle de sécurité se prouve toujours **deux fois** : ce qui doit être refusé l'est, et ce qui doit passer passe. Un pare-feu qui bloque tout réussit brillamment le premier test.
:::

#### 3. Rien ne se perd

C'est la démonstration la plus spectaculaire, et vous l'avez préparée au chapitre 19. On éteint :

```console
root@srv-logs:~# systemctl stop rsyslog
```

La boutique, qui n'en sait rien, continue de travailler :

```console
root@srv-web:/etc/rsyslog.tls# for i in 1 2 3 4 5; do logger -t brulerie "Preuve $i"; done
```

Allez prendre un café avec l'inspectrice. Une heure plus tard :

```console
root@srv-logs:~# systemctl start rsyslog
```

```console
root@srv-web:/etc/rsyslog.tls# logger -t brulerie "Fin de la demonstration"
```

```console
root@srv-logs:~# grep 'Preuve\|demonstration' /var/log/machines/srv-web/messages.log
2026-12-25T20:40:58.756000+00:00 srv-web notice brulerie: Preuve 1
2026-12-25T20:40:58.756000+00:00 srv-web notice brulerie: Preuve 2
2026-12-25T20:40:58.756000+00:00 srv-web notice brulerie: Preuve 3
2026-12-25T20:40:58.756000+00:00 srv-web notice brulerie: Preuve 4
2026-12-25T20:40:58.756000+00:00 srv-web notice brulerie: Preuve 5
2026-12-25T21:40:58.866000+00:00 srv-web notice brulerie: Fin de la demonstration
```

Cinq preuves envoyées, cinq preuves reçues, dans l'ordre. Regardez surtout l'heure : elles portent celle où elles ont été **écrites**, une heure avant leur arrivée. C'est la file d'attente de `SRV-WEB` qui les a gardées au chaud, et RELP qui s'est assuré qu'elles étaient bien livrées.

#### 4. Et dans six mois ?

Tout fonctionne ce matin. Mais un disque se remplit, un certificat expire, un service s'arrête, et ces trois pannes ont un point commun : elles ne font **aucun bruit**. Il faut aller les chercher.

Pour le disque, `df` suffit. Pour les machines silencieuses, `find -mtime -1` retrouve les fichiers modifiés depuis moins d'un jour. Reste le certificat. L'option `-checkend` d'`openssl` répond à la question « aura-t-il expiré dans tant de secondes ? » :

```console
root@srv-logs:~# openssl x509 -checkend 2592000 -noout -in /etc/rsyslog.tls/srv-logs.crt
Certificate will not expire
root@srv-logs:~# echo $?
0
root@srv-logs:~# openssl x509 -checkend 31536000 -noout -in /etc/rsyslog.tls/srv-logs.crt
Certificate will expire
root@srv-logs:~# echo $?
1
```

2 592 000 secondes, ce sont trente jours ; 31 536 000, une année. Le certificat sera encore bon dans un mois, plus dans un an. Et `$?`, le code de retour de la dernière commande, vaut 0 quand tout va bien et 1 sinon : exactement ce qu'il faut à un `if`.

Assemblons le tout :

```console
root@srv-logs:~# cat > /usr/local/sbin/bilan <<'FIN'
#!/bin/bash
plein=$(df --output=pcent /var/log | tail -n 1 | tr -dc 0-9)
if [ "$plein" -ge 80 ]; then
    logger -p user.err -t bilan "disque plein a $plein %"
fi

if ! openssl x509 -checkend 2592000 -noout -in /etc/rsyslog.tls/srv-logs.crt > /dev/null; then
    logger -p user.err -t bilan "le certificat expire dans moins de 30 jours"
fi

for tiroir in /var/log/machines/*; do
    recents=$(find "$tiroir" -name 'messages.log*' -size +0 -mtime -1)
    if [ -z "$recents" ]; then
        logger -p user.err -t bilan "plus de nouvelles de $(basename "$tiroir")"
    fi
done

logger -t bilan "verification terminee, disque a $plein %"
FIN
root@srv-logs:~# chmod +x /usr/local/sbin/bilan
```

Lisons-le ensemble :

- `df --output=pcent` n'affiche que le pourcentage, `tail -n 1` retire le titre, et `tr -dc 0-9` efface tout ce qui n'est pas un chiffre. Il reste un nombre, que l'on peut comparer (`-ge` signifie *greater or equal*, « supérieur ou égal ») ;
- la boucle `for` ouvre chaque tiroir et y cherche un journal récent. `-size +0` écarte les fichiers vides : la rotation en crée un tout neuf chaque nuit, et il ne prouve pas que la machine a parlé ;
- `-z` est vrai quand un texte est vide. Aucun fichier récent, donc aucune nouvelle ;
- la dernière ligne s'écrit **toujours**, même quand tout va bien. Sans elle, comment distinguer un matin sans souci d'un matin où le script n'a pas tourné ?

Essayons :

```console
root@srv-logs:~# bilan
root@srv-logs:~# grep bilan /var/log/syslog | tail -n 5
Dec 25 21:41:58 srv-logs bilan: plus de nouvelles de R-MIRABELLE
Dec 25 21:41:58 srv-logs bilan: plus de nouvelles de SW-SERVEURS
Dec 25 21:41:58 srv-logs bilan: verification terminee, disque a 1 %
```

Des machines muettes ? Voyons lesquelles. Le routeur et un commutateur, qui ne parlent que lorsqu'il se passe quelque chose. Personne n'a touché à leurs câbles aujourd'hui, et leur silence est plutôt une bonne nouvelle. Un serveur Linux, au contraire, bavarde toute la journée : s'il se tait, c'est qu'il est arrivé quelque chose.

Une alerte qui se déclenche tous les matins pour rien ne sera plus lue au bout d'une semaine. Ne surveillons donc que les bavards :

```console
root@srv-logs:~# sed -i 's#machines/\*#machines/{srv-web,pc-admin}#' /usr/local/sbin/bilan
root@srv-logs:~# grep tiroir /usr/local/sbin/bilan | head -n 1
for tiroir in /var/log/machines/{srv-web,pc-admin}; do
root@srv-logs:~# bilan
root@srv-logs:~# grep bilan /var/log/syslog | tail -n 1
Dec 25 21:41:58 srv-logs bilan: verification terminee, disque a 1 %
```

Entre accolades, bash déplie la liste : la boucle passe par `srv-web`, puis par `pc-admin`. Plus aucune fausse alerte.

::: question
Et les vraies ? Elles sont censées arriver dans `alertes.log`…
:::

Vérifions, puisque nous avons eu de fausses alertes sous la main :

```console
root@srv-logs:~# grep -c bilan /var/log/alertes.log
0
```

Zéro ! Souvenez-vous du chapitre 13 : les règles qui rangent et qui alertent commencent par `if $fromhost-ip != "127.0.0.1"`. Elles ne s'appliquent qu'aux messages **venus d'ailleurs**. Notre collecteur surveille toute la maison, sauf lui-même. Réparons cela :

```console
root@srv-logs:~# cat > /etc/rsyslog.d/40-collecteur.conf <<'FIN'
if $syslogseverity <= 3 then {
    action(type="omfile" template="Alerte" file="/var/log/alertes.log"
           fileCreateMode="0640" fileGroup="adm")
}
FIN
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
```

Les messages des autres machines ont déjà été rangés, et arrêtés par `stop`, dans le fichier `25-machines.conf`. Seuls ceux de `SRV-LOGS` arrivent jusqu'au fichier numéro 40.

Il reste à lancer le script tous les matins à sept heures. Un fichier dans `/etc/cron.d` suffit :

```console
root@srv-logs:~# echo '0 7 * * * root /usr/local/sbin/bilan' > /etc/cron.d/bilan
```

Les cinq premières colonnes disent quand (minute 0, heure 7, tous les jours, tous les mois, quel que soit le jour de la semaine), puis viennent le compte et la commande.

Et comme l'inspectrice veut voir, faisons tomber `SRV-WEB` dans le silence :

```console
root@srv-web:/etc/rsyslog.tls# systemctl stop rsyslog
```

Deux nuits passent…

```console
root@srv-logs:~# date
Sun Dec 27 21:42:03 UTC 2026
root@srv-logs:~# cat /var/log/alertes.log
ecrit 2026-12-27T07:00:54.401000+00:00 recu 2026-12-27T07:00:54.401000+00:00 srv-logs ERR bilan: plus de nouvelles de srv-web
root@srv-logs:~# ls /var/log/*.log-*
/var/log/alertes.log-20261227	/var/log/cables.log-20261227
/var/log/boutique.log-20261227	/var/log/cisco.log-20261227
```

À sept heures et quelques secondes, l'alerte est là. Au passage, les règles de la première question ont fait leur travail : les journaux par sujet ont tourné leur page, tandis que `securite.log`, mensuel, attend son tour. Voilà d'ailleurs pourquoi `alertes.log` est si court ce matin.

N'oublions pas de rendre la parole à la boutique :

```console
root@srv-web:/etc/rsyslog.tls# systemctl start rsyslog
root@srv-web:/etc/rsyslog.tls# systemctl is-active rsyslog
active
```

### Le bilan de la partie 4

L'inspectrice referme son dossier. Voici ce qu'elle y a noté :

| Ce qu'on pouvait reprocher à nos journaux | Ce qui y répond | Chapitre |
| --- | --- | --- |
| Les heures ne concordent pas | `chrony`, NTP, une seule horloge de référence | 18 |
| Des messages se perdent en route | RELP et la file d'attente | 19 |
| N'importe qui peut lire, ou mentir | TLS, une autorité, des certificats | 20 |
| Le disque déborde | `logrotate`, une durée décidée | 21 |
| Des inconnus frappent aux portes | `ufw`, une liste d'invités | 22 |
| Personne ne voit que ça ne marche plus | `bilan`, tous les matins | 22 |

::: summary
- Une configuration se teste comme elle sera lue : `logrotate -d /etc/logrotate.conf`, et non le petit fichier tout seul.
- `ufw allow from … to any port …` réserve une porte à une machine. On écrit la liste **avant** d'allumer le pare-feu.
- Une règle de sécurité se prouve deux fois : par un refus et par un passage.
- `openssl x509 -checkend` dit si un certificat expire bientôt.
- Le silence d'un serveur est une panne ; celui d'un commutateur, souvent une bonne nouvelle.
- Un collecteur doit aussi se surveiller lui-même.
:::

« Dernière question », dit l'inspectrice en enfilant son manteau. « L'alerte est arrivée à sept heures dans ce fichier. C'est très bien. Mais qui l'a lue ? »
