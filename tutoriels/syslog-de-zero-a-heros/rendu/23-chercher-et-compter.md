# Partie 5 : Faire parler les journaux {.part}

::: part-intro
Le placard est plein, bien rangé, fermé à clé, et l'inspectrice est repartie contente. Il ne manque qu'une chose : quelqu'un qui le lise. Dans cette dernière partie, nous allons poser des questions à nos journaux. Chercher une ligne parmi des milliers, compter pour comprendre, être prévenu quand il faut l'être, puis mener une enquête du premier indice jusqu'au coupable.
:::

## Chercher et compter

Le téléphone sonne à la Brûlerie. C'est M. Fabre, un bon client : « J'ai payé la commande 1206 l'autre soir, et je n'ai toujours pas mon café ! »

Le patron se tourne vers vous. A-t-elle été payée, oui ou non ? Hier encore, on aurait fouillé la boîte à tickets. Aujourd'hui, la réponse dort dans un fichier de `SRV-LOGS`. Il reste à savoir lequel, et à quelle ligne.

### Chercher un mot

Vous connaissez `grep` depuis le chapitre 3. L'option `-r` (*recursive*) lui fait visiter tous les dossiers :

```console
root@srv-logs:~# cd /var/log/machines
root@srv-logs:/var/log/machines# grep -r 'Commande 120' .
```

Rien du tout.

::: question
La commande n'a donc jamais été payée ?
:::

Doucement ! Souvenez-vous du chapitre 21 : chaque nuit, logrotate tourne la page et **compresse** les anciennes. Or `grep` cherche des lettres, et un fichier compressé n'en contient plus aucune de lisible. Il a pourtant un frère jumeau, `zgrep`, qui décompresse à la volée :

```console
root@srv-logs:/var/log/machines# zgrep 'Commande 120' */messages.log*
srv-web/messages.log-20270107.gz:2027-01-06T09:22:52.684000+00:00 srv-web notice brulerie: Commande 1206 payee
```

La voilà, avec son jour, son heure et sa machine. M. Fabre a raison, et son café part ce matin.

L'étoile finale de `messages.log*` compte autant que le `z` : elle ramasse le journal du jour **et** tous les anciens. `zgrep` lit les deux sortes de fichiers, compressés ou non. Prenez l'habitude de l'utiliser à chaque fois.

::: warning
« Je n'ai rien trouvé » ne veut pas dire « il ne s'est rien passé ». Avant de conclure, demandez-vous toujours **où** vous avez cherché.
:::

La preuve : quelque chose manque ici, l'avez-vous remarqué ? La boutique numérote ses commandes une par une, et notre motif `120` devrait aussi ramasser la 1205. Où est-elle ? Interrogeons la boutique :

```console
root@srv-web:/etc/rsyslog.tls# zgrep -h 'Commande 120' /var/log/syslog*
Jan  6 09:22:50 srv-web brulerie: Commande 1205 payee
Jan  6 09:22:52 srv-web brulerie: Commande 1206 payee
```

Elle y est bien. C'est elle que notre collecteur avait perdue, le soir du disque plein. Un trou dans le collecteur se comble avec le journal de la machine : raison de plus pour garder les deux.

### Chercher un moment

La matinée commence bien. Trois commandes passent :

```console
root@srv-web:/etc/rsyslog.tls# for n in 1207 1208 1209; do logger -t brulerie "Commande $n payee"; done
```

Puis, quarante minutes plus tard, cela se gâte :

```console
root@srv-web:/etc/rsyslog.tls# logger -p user.warning -t brulerie "La banque met 30 secondes a repondre"
root@srv-web:/etc/rsyslog.tls# logger -p user.err -t brulerie "Commande 1210 refusee: la banque ne repond pas"
root@srv-web:/etc/rsyslog.tls# logger -t brulerie "Commande 1211 payee"
```

Le patron passe la tête par la porte : « Ça ne marche plus ! » Quoi donc ? « Je ne sais pas, *ça*. Depuis dix minutes. »

Impossible de chercher un mot : nous n'en avons pas. En revanche, nous avons une **heure**. Et c'est là que notre format de date va nous récompenser. Écrite de l'année à la seconde, une date ISO a une propriété merveilleuse : ranger les textes par ordre alphabétique, c'est les ranger par ordre chronologique. Il suffit donc de comparer des lettres.

`date` sait fabriquer la borne qu'il nous faut, `%F` pour la date et `%R` pour l'heure et les minutes :

```console
root@srv-logs:/var/log/machines# date +%FT%R
2027-01-09T08:44
root@srv-logs:/var/log/machines# date -d '10 minutes ago' +%FT%R
2027-01-09T08:34
```

Il reste à demander les lignes dont le premier mot est plus grand que cette borne. Ce travail revient à `awk`.

::: info
`awk` lit un fichier ligne par ligne et découpe chacune en mots. `$1` est le premier mot, `$2` le deuxième, et ainsi de suite. On lui écrit `condition { action }` : si la condition est vraie, il fait l'action. Sans action, il affiche la ligne. Et `-v` lui transmet une valeur venue du shell.
:::

```console
root@srv-logs:/var/log/machines# debut=$(date -d '10 minutes ago' +%FT%R)
root@srv-logs:/var/log/machines# awk -v debut=$debut '$1 >= debut' */messages.log | sort
2027-01-09T08:34:01.001000+00:00 pc-admin info systemd[1]: Started Run anacron jobs.
2027-01-09T08:34:01.001000+00:00 pc-admin info systemd[1]: anacron.service: Deactivated successfully.
2027-01-09T08:34:01.001000+00:00 srv-web info systemd[1]: Started Run anacron jobs.
2027-01-09T08:34:01.001000+00:00 srv-web info systemd[1]: anacron.service: Deactivated successfully.
2027-01-09T08:40:01.263000+00:00 srv-web err brulerie: Commande 1210 refusee: la banque ne repond pas
2027-01-09T08:40:01.263000+00:00 srv-web warning brulerie: La banque met 30 secondes a repondre
2027-01-09T08:40:01.264000+00:00 srv-web notice brulerie: Commande 1211 payee
```

Toutes les machines sont là, mélangées et dans l'ordre. « Ça », c'était la banque.

### Chercher autour

Trouver l'erreur, c'est bien. Savoir ce qui l'a précédée, c'est mieux, car la cause est rarement sur la même ligne. `-B` (*before*) et `-A` (*after*) montrent les lignes voisines :

```console
root@srv-logs:/var/log/machines# grep -B 1 -A 1 refusee srv-web/messages.log
2027-01-09T08:40:01.263000+00:00 srv-web warning brulerie: La banque met 30 secondes a repondre
2027-01-09T08:40:01.263000+00:00 srv-web err brulerie: Commande 1210 refusee: la banque ne repond pas
2027-01-09T08:40:01.264000+00:00 srv-web notice brulerie: Commande 1211 payee
```

L'histoire se lit d'elle-même : la banque ralentit, une commande est refusée, la suivante passe. Une panne brève, et qui ne vient pas de chez nous.

### Compter

Une ligne raconte un événement. Mille lignes racontent autre chose, à condition de les compter. Combien de messages de chaque gravité avons-nous reçus ? La gravité est le troisième mot de nos lignes :

```console
root@srv-logs:/var/log/machines# zcat -f */messages.log* | awk '{ n[$3]++ } END { for (g in n) print n[g], g }' | sort -rn
1734 info
463 notice
53 err
18 warning
10 09:02:58
7 08:57:13
6 09:03:01
2 09:03:08
1 09:03:28
1 08:57:22
1 08:57:16
```

Le petit programme d'`awk` mérite une explication. `n` est un carnet de comptes : à chaque ligne, on ajoute 1 à la page qui porte le nom de la gravité. `END` désigne ce qu'il faut faire une fois tout lu, ici afficher chaque page. Quant à `zcat -f`, il affiche les fichiers, compressés ou non. Enfin, `sort -rn` classe les nombres, du plus grand au plus petit.

::: question
Très bien, mais depuis quand une gravité s'appelle-t-elle `09:02:58` ?
:::

Bien vu. Ces lignes-là viennent du **tout début**, avant le chapitre 15, quand nos dates commençaient encore par le nom du mois. Dans ce vieux format, le troisième mot est une heure ! `awk` ne sait pas ce qu'il compte. Il compte ce qu'on lui montre.

Ne gardons que les lignes qui commencent par une année :

```console
root@srv-logs:/var/log/machines# zgrep -h '^20' */messages.log* | awk '{ n[$3]++ } END { for (g in n) print n[g], g }' | sort -rn
1734 info
463 notice
53 err
18 warning
```

::: remember
Un compte n'est juste que si toutes les lignes ont la même forme. Regardez toujours le résultat avec méfiance : un intrus dans la liste trahit des lignes que vous aviez oubliées.
:::

### Dessiner l'activité

Un nombre, c'est froid. Un dessin se lit d'un coup d'œil. Les treize premiers caractères d'une ligne donnent la date et l'heure, sans les minutes : `cut -c1-13` les découpe, `uniq -c` compte les répétitions, et `awk` trace un dièse pour cinq messages :

```console
root@srv-logs:/var/log/machines# zgrep -h '^20' */messages.log* | cut -c1-13 | sort | uniq -c | tail -n 12 |
  awk '{ printf "%s h %4d ", $2, $1; for (i = 0; i < $1 / 5; i++) printf "#"; print "" }'
2027-01-08T21 h   20 ####
2027-01-08T22 h   20 ####
2027-01-08T23 h   20 ####
2027-01-09T00 h   20 ####
2027-01-09T01 h   11 ###
2027-01-09T02 h   17 ####
2027-01-09T03 h   16 ####
2027-01-09T04 h    8 ##
2027-01-09T05 h    8 ##
2027-01-09T06 h   22 #####
2027-01-09T07 h   23 #####
2027-01-09T08 h   38 ########
```

Pas besoin d'un logiciel hors de prix pour voir à quoi ressemble la nuit d'une brûlerie. Pour une période plus longue, on ne lit plus les dièses un par un : demandons à la machine quelle heure bat tous les records, et qui parlait à ce moment-là :

```console
root@srv-logs:/var/log/machines# pointe=$(zgrep -h '^20' */messages.log* | cut -c1-13 | sort | uniq -c | sort -rn | awk 'NR == 1 { print $2 }')
root@srv-logs:/var/log/machines# echo $pointe
2027-01-04T09
root@srv-logs:/var/log/machines# zgrep -h "^$pointe" */messages.log* | awk '{ print $4 }' | sort | uniq -c | sort -rn | head -n 5
     76 rsyslogd:
     34 systemd[1]:
     18 systemd-logind[54]:
     13 kernel:
      9 systemd-networkd[28]:
```

La question « que s'est-il passé ? » vient de devenir « pourquoi ce programme-là, à cette heure-là ? ». Elle est bien plus facile.

::: info
`uniq` ne remarque les répétitions que si elles se **suivent**. C'est pour cela qu'on trie d'abord, avec `sort`. Le trio `sort | uniq -c | sort -rn` répond à presque toutes les questions qui commencent par « qui, le plus souvent ? ».
:::

### Le patron veut des chiffres

« Et la boutique en ligne, elle a du succès ? » Rappelez-vous le chapitre 16 : `boutique.log` reçoit toutes les visites. Promenons-nous un peu sur le site depuis `PC-ADMIN` :

```console
root@pc-admin:~/autorite# curl -s -o /dev/null http://srv-web/
root@pc-admin:~/autorite# curl -s -o /dev/null http://srv-web/prix.html
root@pc-admin:~/autorite# curl -s -o /dev/null http://srv-web/prix.html
root@pc-admin:~/autorite# curl -s -o /dev/null http://srv-web/moulin.html
root@pc-admin:~/autorite# curl -s -o /dev/null http://srv-web/
root@pc-admin:~/autorite# curl -s -o /dev/null http://srv-web/prix.html
root@pc-admin:~/autorite# curl -s -o /dev/null http://srv-web/
```

Et au même moment, à la comptabilité, on regarde quatre fois la page d'accueil :

```powershell
PS C:\Users\User> 1..4 | ForEach-Object { Invoke-WebRequest http://srv-web/ | Out-Null }
```

Sept visites d'un côté, quatre de l'autre. Comptons par adresse :

```console
root@srv-logs:/var/log/machines# awk '{ print $1 }' /var/log/boutique.log | sort | uniq -c | sort -rn
      7 192.168.10.20
      1 192.168.10.21
```

La comptabilité n'a droit qu'à **une** visite. Où sont passées les trois autres ?

Cherchons du côté de l'expéditeur. Le fichier `/etc/rsyslog.conf` de `SRV-WEB` contient, depuis toujours, une ligne à laquelle nous n'avions pas prêté attention. Regardons-la, puis changeons-la :

```console
root@srv-web:/etc/rsyslog.tls# grep Repeated /etc/rsyslog.conf
$RepeatedMsgReduction on
root@srv-web:/etc/rsyslog.tls# sed -i 's/^$RepeatedMsgReduction on/$RepeatedMsgReduction off/' /etc/rsyslog.conf
root@srv-web:/etc/rsyslog.tls# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-web:/etc/rsyslog.tls# systemctl restart rsyslog
```

`$RepeatedMsgReduction on` signifie : « si le même message arrive plusieurs fois de suite, n'écris que le premier, et dis-moi combien il y en a eu ». Où est ce « combien » ? rsyslog l'écrit dès que la série se termine. Notre redémarrage vient justement de la terminer :

```console
root@srv-logs:/var/log/machines# tail -n 1 /var/log/boutique.log
message repeated 3 times: [192.168.10.21 - - [09/Jan/2027:08:44:01 +0000] "GET / HTTP/1.1" 200 77 "-" "Mozilla/5.0 (Windows NT 10.0; Microsoft Windows 10.0.22631; en-US) PowerShell/7.6.0"]
```

Les voilà, les trois visites, sur une seule ligne. Pour un programme qui rabâche une plainte, c'est une excellente idée. Pour compter des visiteurs, c'est une catastrophe : une ligne n'est plus une visite. Vérifions que, désormais, chacune a la sienne :

```powershell
PS C:\Users\User> 1..4 | ForEach-Object { Invoke-WebRequest http://srv-web/ | Out-Null }
```

```console
root@srv-logs:/var/log/machines# tail -n 4 /var/log/boutique.log | awk '{ print $1 }' | uniq -c
      4 192.168.10.21
```

Quatre sur quatre. Le patron peut avoir ses chiffres. D'abord, les pages demandées qui n'existent pas. Dans le journal de nginx, le neuvième mot est la réponse du serveur, et le septième la page. La réponse **404** signifie « introuvable » :

```console
root@srv-logs:/var/log/machines# awk '$9 == 404 { print $7 }' /var/log/boutique.log | sort | uniq -c | sort -rn
      3 /prix.html
      1 /moulin.html
```

Trois visiteurs voulaient connaître les prix, et ils sont tombés sur une porte fermée ! Voilà une information qui vaut de l'argent. Et en proportion ? `NR` contient le nombre de lignes lues. Nous écartons la ligne `message repeated`, qui n'a pas la même forme que les autres :

```console
root@srv-logs:/var/log/machines# grep -v repeated /var/log/boutique.log |
  awk '{ n[$9]++ } END { for (code in n) printf "%s : %d visites, %d %%\n", code, n[code], 100 * n[code] / NR }'
200 : 8 visites, 66 %
404 : 4 visites, 33 %
```

Une visite sur trois finit dans le mur. Le patron note : « page des prix, *cette semaine* ».

### Laisser compter le tableur

`awk` compte les mots selon leur place. C'est commode, mais fragile : nous venons de le voir deux fois. Au chapitre 15, nous avions préparé un modèle nommé `EnJson`, où chaque valeur porte son nom, en promettant qu'il servirait un jour. Ce jour est arrivé. Ajoutons aux machines une copie en JSON :

```console
root@srv-logs:/var/log/machines# sed -i '/call securite/a\    action(type="omfile" template="EnJson" file="/var/log/journal.json"\n           fileCreateMode="0640" fileGroup="adm")' /etc/rsyslog.d/25-machines.conf
root@srv-logs:/var/log/machines# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:/var/log/machines# systemctl restart rsyslog
```

Un nouveau fichier qui grossit… vous savez ce qui l'attend. Inscrivons-le tout de suite chez logrotate :

```console
root@srv-logs:/var/log/machines# sed -i 's#^/var/log/cisco.log#&\n/var/log/journal.json#' /etc/logrotate.d/sujets
root@srv-logs:/var/log/machines# cat /etc/logrotate.d/sujets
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
/var/log/journal.json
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
```

Un peu d'animation, pour avoir de quoi lire :

```console
root@srv-web:/etc/rsyslog.tls# logger -p user.crit -t brulerie "Fumee dans l'atelier"
root@srv-web:/etc/rsyslog.tls# logger -t brulerie "Commande 1212 payee"
```

```console
root@pc-admin:~/autorite# logger -p user.err -t brulerie "L'imprimante n'a plus d'encre"
root@pc-admin:~/autorite# curl -s -o /dev/null http://srv-web/
root@pc-admin:~/autorite# curl -s -o /dev/null http://srv-web/prix.html
```

Le patron et la comptable travaillent sous Windows. Envoyons-leur le fichier :

```console
root@srv-logs:/var/log/machines# head -n 2 /var/log/journal.json
{"heure":"2027-01-09T08:44:51.449000+00:00", "machine":"srv-web", "gravite":"crit", "programme":"brulerie", "message":" Fumee dans l'atelier"}
{"heure":"2027-01-09T08:44:51.449000+00:00", "machine":"srv-web", "gravite":"err", "programme":"rsyslogd", "message":" librelp error 10008 forwarding to server srv-logs:2514 - suspending  [v8.2610.0 try https:\/\/www.rsyslog.com\/e\/2291 ]"}
root@srv-logs:/var/log/machines# sshpass -p admin scp -o StrictHostKeyChecking=no /var/log/journal.json Administrator@srv-fichiers:
Warning: Permanently added 'srv-fichiers' (ED25519) to the list of known hosts.
journal.json                                 100% 2807     2.7KB/s   00:00
```

::: info
Vous voyez passer quelques lignes `librelp error` ? Ce sont les machines qui racontent la petite coupure provoquée par notre redémarrage du collecteur. Elles ont attendu, puis renvoyé leurs messages : c'est exactement ce que nous leur avons appris au chapitre 19.
:::

::: error
Le mot de passe écrit dans la commande, c'est bon pour un laboratoire. Au travail, on utilise une clé SSH : une commande tapée reste dans l'historique, et cet historique est un fichier comme un autre.
:::

Sur `SRV-FICHIERS`, dans un PowerShell ouvert en administrateur, `ConvertFrom-Json` transforme chaque ligne en un objet dont on peut citer les champs :

```powershell
PS C:\Users\Administrator> $journal = Get-Content journal.json | ConvertFrom-Json
PS C:\Users\Administrator> $journal.Count
12
PS C:\Users\Administrator> $journal[0]
heure     : 1/9/2027 8:44:51 AM
machine   : srv-web
gravite   : crit
programme : brulerie
message   :  Fumee dans l'atelier
```

Plus de « troisième mot ». Une gravité s'appelle `gravite`. PowerShell a même reconnu une date, qu'il affiche à l'américaine. Compter devient presque une phrase :

```powershell
PS C:\Users\Administrator> $journal | Group-Object gravite -NoElement | Sort-Object Count -Descending
Count Name
----- ----
    4 info
    3 err
    3 warning
    1 crit
    1 notice
PS C:\Users\Administrator> $journal | Group-Object machine, programme -NoElement
Count Name
----- ----
    1 pc-admin, brulerie
    3 pc-admin, rsyslogd
    2 srv-web, brulerie
    2 srv-web, nginx-acces
    1 srv-web, nginx-erreurs
    3 srv-web, rsyslogd
```

Et chercher aussi. Quels soucis sérieux notre programme a-t-il signalés ?

```powershell
PS C:\Users\Administrator> $journal | Where-Object { $_.gravite -in 'err', 'crit' -and $_.programme -eq 'brulerie' } | Format-Table heure, machine, message
heure               machine  message
-----               -------  -------
1/9/2027 8:44:51 AM srv-web   Fumee dans l'atelier
1/9/2027 8:45:51 AM pc-admin  L'imprimante n'a plus d'encre
```

Il ne reste plus qu'à en faire un fichier que le tableur de la comptable saura ouvrir :

```powershell
PS C:\Users\Administrator> $journal | Export-Csv journal.csv
PS C:\Users\Administrator> Get-Content journal.csv -TotalCount 2
"heure","machine","gravite","programme","message"
"1/9/2027 8:44:51 AM","srv-web","crit","brulerie"," Fumee dans l'atelier"
```

::: summary
- `zgrep mot */messages.log*` cherche partout, y compris dans les pages compressées. `grep` tout seul les ignore en silence.
- Des dates ISO se comparent comme des mots : `awk '$1 >= "2026-12-28T08"'` suffit à choisir un moment.
- `-B` et `-A` montrent ce qui s'est passé juste avant et juste après.
- `sort | uniq -c | sort -rn` classe les plus fréquents ; `awk '{ n[$3]++ } END { … }'` tient les comptes.
- `$RepeatedMsgReduction on` résume les répétitions. À couper là où l'on veut compter.
- En JSON, chaque valeur a un nom : PowerShell la lit sans se tromper de colonne.
- Un résultat étrange n'est pas un détail à cacher, c'est une question à poser.
:::

Nous savons maintenant interroger nos journaux. Encore faut-il y penser ! La fumée dans l'atelier de tout à l'heure, par exemple : le message est bien arrivé, il est classé `crit`, il est même dans un joli tableau. Pendant ce temps, dans l'atelier, personne n'est au courant. Et si, pour une fois, c'était le journal qui venait nous chercher ?
