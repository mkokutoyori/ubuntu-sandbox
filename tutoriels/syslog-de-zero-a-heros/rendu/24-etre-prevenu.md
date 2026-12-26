## Être prévenu

La fumée dans l'atelier est arrivée à `SRV-LOGS` en moins d'une seconde. Elle est classée, datée, archivée, et même lisible dans un tableur. Pourtant, personne n'a bougé. Un journal attend qu'on vienne le lire, et lorsqu'il y a le feu, on ne lit pas : on court.

Il nous faut donc quelqu'un qui aille chercher le patron. Un facteur, par exemple.

### Engager un facteur

Sur un serveur Linux, le facteur s'appelle souvent **Postfix**. C'est un serveur de messagerie : on lui confie une lettre, et il se débrouille pour la porter. Il est déjà installé sur `SRV-LOGS`, mais il dort. Avant de le réveiller, regardons sous quel nom il signera, puis donnons-lui le bon :

```console
root@srv-logs:/var/log/machines# postconf myhostname
myhostname = Server1
root@srv-logs:/var/log/machines# postconf -e myhostname=srv-logs.mirabelle.lan
root@srv-logs:/var/log/machines# systemctl enable --now postfix
Synchronizing state of postfix.service with SysV service script with /lib/systemd/systemd-sysv-install.
Executing: /lib/systemd/systemd-sysv-install enable postfix
Created symlink /etc/systemd/system/multi-user.target.wants/postfix.service → /lib/systemd/system/postfix.service.
root@srv-logs:/var/log/machines# systemctl is-active postfix
active
```

Ce nom de `Server1` lui avait été donné à la fabrication, bien avant que la machine s'appelle `SRV-LOGS`. `postconf` lit les réglages de Postfix, et `postconf -e` (*edit*) les modifie. Un expéditeur mal nommé est la première raison pour laquelle un courriel finit à la poubelle.

Ouvrons maintenant une boîte aux lettres au patron, et envoyons-lui un mot :

```console
root@srv-logs:/var/log/machines# useradd -m patron
root@srv-logs:/var/log/machines# echo "La cafetiere est prete" | mail -s "Premier essai" patron
root@srv-logs:/var/log/machines# cat /var/mail/patron
From root@srv-logs.mirabelle.lan  Sat Jan  9 08:45:56 2027
Return-Path: <root@srv-logs.mirabelle.lan>
X-Original-To: patron
Delivered-To: patron@srv-logs.mirabelle.lan
Received: by srv-logs.mirabelle.lan (Postfix, from userid 0)
	id 7762840002; Sat,  9 Jan 2027 08:45:56 +0000 (UTC)
To: patron
Subject: Premier essai
Message-Id: <20270109084556.7762840002@srv-logs.mirabelle.lan>
Date: Sat,  9 Jan 2027 08:45:56 +0000 (UTC)
From: root <root@srv-logs.mirabelle.lan>

La cafetiere est prete
```

Sous Linux, une boîte aux lettres est un simple fichier texte, rangé dans `/var/mail`. Au-dessus de la ligne vide se trouve l'enveloppe, c'est-à-dire **l'en-tête** : qui écrit, à qui, quand, et par où la lettre est passée. En dessous, le message.

::: info
Dans notre laboratoire, la lettre ne quitte pas la machine. Dans une vraie entreprise, on indiquerait à Postfix le serveur de messagerie de la maison, avec le réglage `relayhost`, et le patron recevrait tout cela sur son téléphone. Rien d'autre ne changerait dans ce chapitre.
:::

### Le journal prend la plume

rsyslog sait écrire dans des fichiers et parler à d'autres machines. Il sait aussi envoyer des courriels, grâce au module `ommail` (*output module, mail*). Voici notre règle :

```console
root@srv-logs:/var/log/machines# cat > /etc/rsyslog.d/24-courriel.conf <<'FIN'
module(load="ommail")
template(name="Sujet" type="string" string="[%syslogseverity-text%] %HOSTNAME% %programname%")
template(name="Courriel" type="string" string="%timereported:::date-rfc3339%\n%msg%\n")

ruleset(name="courriel") {
    if $syslogseverity <= 2 then {
        action(type="ommail" mode="sendmail" mailfrom="rsyslog" mailto="patron"
               subject.template="Sujet" template="Courriel")
    }
}
FIN
```

Vous savez presque tout lire. Deux modèles, comme au chapitre 15 : l'un pour l'objet, l'autre pour le corps, où `\n` passe à la ligne. Une condition : la gravité doit valoir 2 ou moins, soit `crit`, `alert` et `emerg`. Et une action `ommail`, qui confie la lettre au programme `sendmail`. Celui-ci porte le nom du logiciel d'Eric Allman, rencontré au tout premier chapitre, mais ici c'est Postfix qui répond.

::: question
Pourquoi 2 ? Nos alertes s'arrêtaient à 3, `err`.
:::

Parce qu'un fichier ne se fatigue jamais, et qu'un humain, si. Une imprimante sans encre peut attendre demain matin ; la fumée, non. Posez-vous toujours la même question : *est-ce que je veux être réveillé pour cela ?*

La règle est rangée dans un jeu nommé `courriel`. Appelons-la tout en haut de notre tri :

```console
root@srv-logs:/var/log/machines# sed -i '/call securite/i\    call courriel' /etc/rsyslog.d/25-machines.conf
root@srv-logs:/var/log/machines# grep -A 2 ranger /etc/rsyslog.d/25-machines.conf | head -n 3
ruleset(name="ranger") {
    call courriel
    call securite
root@srv-logs:/var/log/machines# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:/var/log/machines# systemctl restart rsyslog
```

Et rallumons un peu de fumée :

```console
root@srv-web:/etc/rsyslog.tls# logger -p user.crit -t brulerie "Fumee dans l'atelier"
```

```console
root@srv-logs:/var/log/machines# tail -n 9 /var/mail/patron
From: <rsyslog>
To: <patron>
Subject: [crit] srv-web brulerie
X-Mailer: rsyslog-ommail
Message-Id: <20270109084602.77DF840004@srv-logs.mirabelle.lan>

2027-01-09T08:46:01.490000+00:00
 Fumee dans l'atelier
```

Tout tient dans l'objet : la gravité, la machine, le programme. Le patron sait à quoi s'en tenir avant même d'ouvrir le message.

### Trop d'alertes tuent l'alerte

Peu après, le torréfacteur s'emballe. Son programme, consciencieux, prévient à chaque degré :

```console
root@pc-admin:~/autorite# for i in {1..20}; do logger -p user.crit -t four "Temperature : $((240 + i)) degres"; done
```

```console
root@srv-logs:/var/log/machines# grep ^Subject: /var/mail/patron | uniq -c
      1 Subject: Premier essai
      1 Subject: [crit] srv-web brulerie
     20 Subject: [crit] pc-admin four
```

Vingt courriels en une seconde. Que fait le patron au deuxième ? Il soupire. Au dixième ? Il coupe le son. Le jour où la réserve brûlera, le son sera toujours coupé.

::: remember
Une alerte de trop est plus dangereuse qu'une alerte en moins : elle apprend à ne plus regarder.
:::

rsyslog a prévu un réglage, à ajouter à l'action. `action.execOnlyOnceEveryInterval` signifie : « n'agis qu'une fois par période de tant de secondes ». Prenons dix minutes :

```console
root@srv-logs:/var/log/machines# sed -i 's/template="Courriel")/template="Courriel"\n               action.execOnlyOnceEveryInterval="600")/' /etc/rsyslog.d/24-courriel.conf
root@srv-logs:/var/log/machines# tail -n 7 /etc/rsyslog.d/24-courriel.conf
ruleset(name="courriel") {
    if $syslogseverity <= 2 then {
        action(type="ommail" mode="sendmail" mailfrom="rsyslog" mailto="patron"
               subject.template="Sujet" template="Courriel"
               action.execOnlyOnceEveryInterval="600")
    }
}
root@srv-logs:/var/log/machines# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:/var/log/machines# systemctl restart rsyslog
```

Le four recommence…

```console
root@pc-admin:~/autorite# for i in {1..20}; do logger -p user.crit -t four "Temperature : $((260 + i)) degres"; done
```

… et, une minute plus tard, un tuyau cède dans la réserve :

```console
root@srv-web:/etc/rsyslog.tls# logger -p user.crit -t brulerie "Fuite d'eau dans la reserve"
```

Voyons la boîte du patron :

```console
root@srv-logs:/var/log/machines# grep ^Subject: /var/mail/patron | uniq -c
      1 Subject: Premier essai
      1 Subject: [crit] srv-web brulerie
     21 Subject: [crit] pc-admin four
root@srv-logs:/var/log/machines# grep Fuite /var/log/alertes.log
ecrit 2027-01-09T08:49:11.855000+00:00 recu 2027-01-09T08:49:12.856668+00:00 srv-web CRIT brulerie: Fuite d'eau dans la reserve
```

Un seul courriel de plus pour le four, au lieu de vingt. Bravo ! Et la fuite d'eau ?

Elle est bien dans `alertes.log`. Mais **aucun courriel n'est parti**. Le réglage ne fait pas la différence entre les messages. L'action venait de servir pour le four, elle s'est donc reposée dix minutes, et l'eau a coulé.

::: error
`action.execOnlyOnceEveryInterval` compte pour l'action tout entière, et non pour chaque sorte de message. Un bavard peut ainsi masquer une vraie urgence.
:::

La solution : donner au bavard sa propre action. Lui seul sera limité, et tous les autres auront la voie libre.

```console
root@srv-logs:/var/log/machines# cat > /etc/rsyslog.d/24-courriel.conf <<'FIN'
module(load="ommail")
template(name="Sujet" type="string" string="[%syslogseverity-text%] %HOSTNAME% %programname%")
template(name="Courriel" type="string" string="%timereported:::date-rfc3339%\n%msg%\n")

ruleset(name="courriel") {
    if $syslogseverity <= 2 then {
        if $programname == "four" then {
            action(type="ommail" mode="sendmail" mailfrom="rsyslog" mailto="patron"
                   subject.template="Sujet" template="Courriel"
                   action.execOnlyOnceEveryInterval="600")
        } else {
            action(type="ommail" mode="sendmail" mailfrom="rsyslog" mailto="patron"
                   subject.template="Sujet" template="Courriel")
        }
    }
}
FIN
root@srv-logs:/var/log/machines# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:/var/log/machines# systemctl restart rsyslog
```

Rejouons la même matinée :

```console
root@pc-admin:~/autorite# for i in {1..20}; do logger -p user.crit -t four "Temperature : $((280 + i)) degres"; done
```

```console
root@srv-web:/etc/rsyslog.tls# logger -p user.crit -t brulerie "L'eau monte dans la reserve"
```

```console
root@srv-logs:/var/log/machines# grep ^Subject: /var/mail/patron | uniq -c
      1 Subject: Premier essai
      1 Subject: [crit] srv-web brulerie
     22 Subject: [crit] pc-admin four
      1 Subject: [crit] srv-web brulerie
```

Un courriel pour le four, un pour l'eau. Voilà un patron bien informé, et encore de bonne humeur.

### Et si le facteur est en grève ?

Une alerte emprunte un chemin, et tout chemin peut être coupé. Arrêtons Postfix :

```console
root@srv-logs:/var/log/machines# systemctl stop postfix
```

```console
root@srv-web:/etc/rsyslog.tls# logger -p user.crit -t brulerie "Plus de courant dans la boutique"
```

Le message est-il perdu ? `mailq` (*mail queue*) montre les lettres en attente :

```console
root@srv-logs:/var/log/machines# mailq
-Queue ID-  --Size-- ----Arrival Time---- -Sender/Recipient-------
E38A040033      192 Sat Jan  9 09:02:21  rsyslog
                                         patron

-- 0 Kbytes in 1 Request.
postqueue: warning: Mail system is down -- accessing queue directly
```

La lettre patiente dans la **file d'attente** du facteur, exactement comme nos messages RELP au chapitre 19. Il suffit qu'il reprenne le travail :

```console
root@srv-logs:/var/log/machines# systemctl start postfix
root@srv-logs:/var/log/machines# mailq
Mail queue is empty
root@srv-logs:/var/log/machines# tail -n 5 /var/mail/patron
Message-Id: <20270109090226.E3C8840034@srv-logs.mirabelle.lan>

2027-01-09T09:02:21.932000+00:00
 Plus de courant dans la boutique
```

Et si vous cherchez un jour où est passé un courriel, vous savez déjà où regarder. Le facteur aussi tient un journal :

```console
root@srv-logs:/var/log/machines# tail -n 5 /var/log/mail.log
Jan  9 09:02:26 srv-logs postfix/pickup[3100]: E3C8840034: uid=104 from=<rsyslog>
Jan  9 09:02:26 srv-logs postfix/cleanup[3101]: E3C8840034: message-id=<20270109090226.E3C8840034@srv-logs.mirabelle.lan>
Jan  9 09:02:26 srv-logs postfix/qmgr[3102]: E3C8840034: from=<rsyslog@srv-logs.mirabelle.lan>, size=372, nrcpt=1 (queue active)
Jan  9 09:02:26 srv-logs postfix/local[3103]: E3C8840034: to=<patron@srv-logs.mirabelle.lan>, orig_to=<patron>, relay=local, delay=0, delays=0/0/0/0, dsn=2.0.0, status=sent (delivered to mailbox)
Jan  9 09:02:26 srv-logs postfix/qmgr[3102]: E3C8840034: removed
```

`status=sent` : la lettre est dans la boîte.

### Le bilan du matin arrive par la poste

Il nous reste une promesse à tenir. Au chapitre 21, nous voulions être prévenus **avant** que le disque ne soit plein. Notre script `bilan` s'en aperçoit chaque matin à sept heures, mais il l'écrit dans un journal que personne n'ouvre à sept heures.

Or `cron` a une habitude bien pratique : si une commande affiche quelque chose, il l'envoie par courriel. Il suffit d'afficher les mauvaises nouvelles, et elles seules. C'est le rôle de `-s` (*stderr*) : `logger` envoie le message au journal **et** l'affiche. `MAILTO`, lui, désigne le destinataire :

```console
root@srv-logs:/var/log/machines# sed -i 's/logger -p user.err/logger -s -p user.err/' /usr/local/sbin/bilan
root@srv-logs:/var/log/machines# sed -i '1i MAILTO=patron' /etc/cron.d/bilan
root@srv-logs:/var/log/machines# cat /etc/cron.d/bilan
MAILTO=patron
0 7 * * * root /usr/local/sbin/bilan
```

Lançons le bilan à la main. Tout va bien, il doit donc se taire :

```console
root@srv-logs:/var/log/machines# bilan
```

Quelqu'un dépose alors son film de vacances sur le serveur :

```console
root@srv-logs:/var/log/machines# fallocate -l 40G /var/tmp/film-de-vacances
root@srv-logs:/var/log/machines# df -h /var/log
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1        48G   41G  8.0G  84% /
root@srv-logs:/var/log/machines# bilan
<11>Jan  9 09:02:28 bilan: disque plein a 84 %
```

Attendons sept heures du matin…

```console
root@srv-logs:/var/log/machines# tail -n 16 /var/mail/patron
From: root (Cron Daemon)
To: patron
Subject: Cron <root@srv-logs> /usr/local/sbin/bilan
MIME-Version: 1.0
Content-Type: text/plain; charset=UTF-8
Content-Transfer-Encoding: 8bit
X-Cron-Env: <MAILTO=patron>
X-Cron-Env: <SHELL=/bin/sh>
X-Cron-Env: <HOME=/root>
X-Cron-Env: <PATH=/usr/bin:/bin>
X-Cron-Env: <LOGNAME=root>
Message-Id: <20270110070001.003E840036@srv-logs.mirabelle.lan>
Date: Sun, 10 Jan 2027 07:00:01 +0000 (UTC)

<11>Jan 10 07:00:01 bilan: disque plein a 84 %
```

L'objet nomme la machine et la commande, et la dernière ligne dit tout. `<11>` est la priorité que nous avons appris à calculer au chapitre 6 : 1 × 8 + 3, soit `user` et `err`.

Il reste de la place, il fait jour, et l'on sait quoi faire :

```console
root@srv-logs:/var/log/machines# rm /var/tmp/film-de-vacances
root@srv-logs:/var/log/machines# bilan
```

::: warning
Une seule panne échappe encore à ce système : celle de `SRV-LOGS` lui-même. Un mort n'envoie pas de courriel. Dans une vraie entreprise, une **autre** machine vérifie de temps en temps que le collecteur répond. Celui qui surveille doit aussi être surveillé.
:::

::: summary
- Postfix porte les courriels. Une boîte aux lettres est un fichier de `/var/mail`.
- Le module `ommail` transforme un message de journal en courriel. Un bon objet évite d'avoir à ouvrir la lettre.
- On ne réveille quelqu'un que pour ce qui mérite de le réveiller.
- `action.execOnlyOnceEveryInterval` limite une action entière. Un programme bavard mérite son action à lui.
- `mailq` montre les lettres en attente, `/var/log/mail.log` raconte leur voyage.
- `cron` envoie par courriel ce qu'une commande affiche, à l'adresse de `MAILTO`.
:::

Le lendemain, à huit heures, le téléphone du patron sonne. Ce n'est ni le four, ni l'eau, ni le disque, et ce n'est même pas un courriel. C'est une cliente. Elle voudrait savoir s'il est bien vrai que, chez Mirabelle, aujourd'hui, tout est gratuit.
