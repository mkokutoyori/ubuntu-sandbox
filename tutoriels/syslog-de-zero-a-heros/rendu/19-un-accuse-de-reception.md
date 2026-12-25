## Demander un accusé de réception

Le facteur glisse une lettre dans la boîte de la Brûlerie. Pour lui, le travail est terminé : la lettre est **remise**. Mais est-elle **lue** ? Si la boîte prend feu avant que quelqu'un ne l'ouvre, le facteur ne le saura jamais, et l'expéditeur non plus.

TCP est ce facteur. Au chapitre 9, nous l'avons choisi parce qu'il est sérieux ; au chapitre 12, nous avons découvert qu'il ne promet pas tout. Voyons jusqu'où va exactement sa promesse.

### La boîte qui brûle

Il nous faut un rsyslog trop occupé pour ouvrir son courrier. Un disque très lent ferait l'affaire. Nous allons tricher et le **figer**, avec un signal que tout processus Linux comprend, `STOP` :

```console
root@srv-logs:~# systemctl kill -s STOP rsyslog
root@srv-logs:~# ps -o pid,stat,cmd -C rsyslogd
    PID STAT CMD
    100 Ts   /usr/sbin/rsyslogd -n -iNONE
```

Le `T` de la colonne `STAT` signifie « arrêté ». Le programme est toujours là, ses connexions aussi, mais il ne fait plus rien. Pendant ce temps, la boutique travaille :

```console
root@srv-web:~# logger -t brulerie "Colis 1 expedie"
root@srv-web:~# logger -t brulerie "Colis 2 expedie"
root@srv-web:~# logger -t brulerie "Colis 3 expedie"
root@srv-web:~# ss -tn | grep ':514 '
ESTAB 0      0      192.168.50.20:41870 192.168.50.10:514
```

Aucune erreur, et `Send-Q` vaut `0` : rien n'attend d'être envoyé. Pour `SRV-WEB`, l'affaire est réglée. Pourtant, chez `SRV-LOGS` :

```console
root@srv-logs:~# ss -tn | grep 192.168.50.20
ESTAB 162    0      192.168.50.10:514  192.168.50.20:41870
root@srv-logs:~# grep -c Colis /var/log/machines/srv-web/messages.log
0
```

Voici la boîte aux lettres. `Recv-Q` contient **162** octets, nos trois messages, et le journal n'en contient aucun.

::: question
Alors qui a répondu à `SRV-WEB` que tout était bien arrivé ?
:::

Le **système**, pas rsyslog. C'est Linux qui tient les connexions TCP : il reçoit les octets, les range dans une zone de mémoire, et en accuse réception aussitôt. Libre au programme de venir les chercher quand il voudra. D'habitude, cela prend un millième de seconde, et personne ne remarque cette étape.

Mettons maintenant le feu à la boîte. Le signal `KILL` termine un programme sur-le-champ, sans lui laisser le temps de ranger ses affaires :

```console
root@srv-logs:~# systemctl kill -s KILL rsyslog
```

`systemd` a vu mourir son service et l'a relancé tout seul. Où sont nos trois colis ?

```console
root@srv-logs:~# systemctl is-active rsyslog
active
root@srv-logs:~# grep -c Colis /var/log/machines/srv-web/messages.log
0
```

Le service est `active`, et le compte est à **zéro**. Les trois messages sont perdus. Ils ne sont pas dans la file d'attente de `SRV-WEB` non plus : pourquoi les aurait-il gardés, puisqu'on lui avait dit qu'ils étaient arrivés ?

::: remember
L'accusé de réception de TCP vient du **système** d'en face. Il ne dit rien du **programme**.
:::

### Le recommandé

À la poste, il existe une solution : la lettre recommandée. L'expéditeur garde une copie, et ne la jette que le jour où il reçoit l'avis signé **par le destinataire**.

L'auteur de rsyslog a inventé la même chose pour les journaux. Son protocole s'appelle **RELP** (*Reliable Event Logging Protocol*). Il circule à l'intérieur d'une connexion TCP ordinaire, et ajoute deux règles :

1. chaque message porte un **numéro** ;
2. l'expéditeur garde le message tant que le rsyslog d'en face n'a pas répondu « numéro tant, bien reçu ».

RELP n'est pas livré avec rsyslog sur Ubuntu. Il se trouve dans un paquet à part, qu'il faut installer des **deux** côtés :

```console
root@srv-logs:~# apt install -y rsyslog-relp
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following additional packages will be installed:
  librelp0
The following NEW packages will be installed:
  librelp0 rsyslog-relp
0 upgraded, 2 newly installed, 0 to remove and 78 not upgraded.
Selecting previously unselected package librelp0.
Preparing to unpack .../librelp0_1.10.0-1ubuntu2_amd64.deb ...
Unpacking librelp0 (1.10.0-1ubuntu2) ...
Selecting previously unselected package rsyslog-relp.
Preparing to unpack .../rsyslog-relp_8.2610.0-1ubuntu1_amd64.deb ...
Unpacking rsyslog-relp (8.2610.0-1ubuntu1) ...
Setting up librelp0 (1.10.0-1ubuntu2) ...
Setting up rsyslog-relp (8.2610.0-1ubuntu1) ...
```

```console
root@srv-web:~# apt install -y rsyslog-relp | tail -n 1
Setting up rsyslog-relp (8.2610.0-1ubuntu1) ...
```

Côté collecteur, vous connaissez la recette : un module d'entrée, une porte.

```console
root@srv-logs:~# cat > /etc/rsyslog.d/23-relp.conf <<'FIN'
module(load="imrelp")
input(type="imrelp" port="2514")
FIN
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
root@srv-logs:~# ss -tln | grep 2514
LISTEN 0      5            0.0.0.0:2514      0.0.0.0:*
LISTEN 0      5               [::]:2514         [::]:*
```

`imrelp` est le cousin de `imtcp`. RELP n'a pas de porte officielle ; `2514` est celle que l'on rencontre dans la plupart des exemples, parce qu'elle rappelle 514. Et rien à changer au rangement : nos tiroirs du chapitre 13 trient les messages selon leur origine, pas selon la porte qu'ils ont prise.

Côté boutique, il suffit de remplacer `omfwd` par `omrelp` :

```console
root@srv-web:~# cat > /etc/rsyslog.d/90-centralisation.conf <<'FIN'
module(load="omrelp")
*.* action(type="omrelp" target="srv-logs" port="2514"
           queue.type="LinkedList" queue.filename="vers-srv-logs"
           queue.saveOnShutdown="on" action.resumeRetryCount="-1")
FIN
root@srv-web:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-web:~# systemctl restart rsyslog
root@srv-web:~# ss -tn | grep 2514
ESTAB 0      0      192.168.50.20:43728 192.168.50.10:2514
```

La file d'attente du chapitre 9 est toujours là, mot pour mot. Elle garde les messages quand le collecteur est **absent** ; RELP, lui, s'occupe de ceux qui sont **en chemin**. Les deux se complètent. Une seule ligne a disparu, `protocol="tcp"` : RELP passe toujours par TCP.

### Écouter la conversation

Vérifions que l'accusé de réception existe bien. Nous connaissons `tcpdump` depuis le chapitre 8 :

```console
root@srv-logs:~# tcpdump -n -A -c 2 -i eth0 tcp port 2514 > /tmp/relp.txt 2>/dev/null &
[1] 110
```

```console
root@srv-web:~# logger -t brulerie "Le facteur est passe"
```

```console
root@srv-logs:~# grep -a -o -E '[0-9]+ (syslog|rsp) .*' /tmp/relp.txt
12 syslog 75 <13>2027-01-04T09:22:10.501000+00:00 srv-web brulerie: Le facteur est passe
12 rsp 6 200 OK
[1]+  Done                    tcpdump -n -A -c 2 -i eth0 tcp port 2514 > /tmp/relp.txt 2>/dev/null
```

Tout le protocole tient dans ces deux lignes :

- `12` est le numéro du message ; `syslog` dit ce qu'il contient, `75` compte ses caractères, et la suite est le message lui-même ;
- `12 rsp 6 200 OK` est la réponse (*response*), avec le **même numéro**. L'expéditeur peut enfin jeter sa copie.

::: info
Le collecteur ne renvoie pas forcément chaque accusé avant que le message suivant ne parte. `SRV-WEB` peut avoir jusqu'à 128 messages en attente de réponse : c'est la **fenêtre** de RELP. Sans elle, il faudrait un aller-retour par message, et tout irait très lentement.
:::

### La boîte brûle encore

Rejouons l'accident à l'identique. On fige :

```console
root@srv-logs:~# systemctl kill -s STOP rsyslog
root@srv-logs:~# ps -o pid,stat,cmd -C rsyslogd
    PID STAT CMD
    109 Ts   /usr/sbin/rsyslogd -n -iNONE
```

Deux colis partent :

```console
root@srv-web:~# logger -t brulerie "Colis 4 expedie"
root@srv-web:~# logger -t brulerie "Colis 5 expedie"
```

On constate qu'ils sont dans la boîte, puis on y met le feu :

```console
root@srv-logs:~# ss -tn | grep 192.168.50.20
ESTAB      168    0      192.168.50.10:2514 192.168.50.20:43728
root@srv-logs:~# systemctl kill -s KILL rsyslog
```

```console
root@srv-logs:~# systemctl is-active rsyslog
active
root@srv-logs:~# grep -c Colis /var/log/machines/srv-web/messages.log
0
```

Zéro, comme la première fois. Mais cette fois, `SRV-WEB` n'a jamais reçu ses deux `200 OK`. Il a donc toujours ses copies. Il s'apercevra de l'accident en envoyant le message suivant :

```console
root@srv-web:~# logger -t brulerie "Colis 6 expedie"
```

```console
root@srv-logs:~# grep Colis /var/log/machines/srv-web/messages.log
2027-01-04T09:22:12.501000+00:00 srv-web notice brulerie: Colis 4 expedie
2027-01-04T09:22:12.501000+00:00 srv-web notice brulerie: Colis 5 expedie
2027-01-04T09:22:14.501000+00:00 srv-web notice brulerie: Colis 6 expedie
```

Quatre, cinq, six. Rien ne manque, et l'heure écrite sur chaque ligne est bien celle de l'expédition. Le journal de `SRV-WEB` raconte la scène :

```console
root@srv-web:~# grep 'rsyslogd:.*relp' /var/log/syslog | tail -n 3
Jan  4 09:22:14 srv-web rsyslogd: librelp error 10007[connection broken] forwarding to server srv-logs:2514 - suspending  [v8.2610.0 try https://www.rsyslog.com/e/2291 ]
Jan  4 09:22:14 srv-web rsyslogd: action 'action-7-omrelp' suspended (module 'omrelp'), retry 0. There should be messages before this one giving the reason for suspension. [v8.2610.0 try https://www.rsyslog.com/e/2007 ]
Jan  4 09:22:15 srv-web rsyslogd: action 'action-7-omrelp' resumed (module 'omrelp') [v8.2610.0 try https://www.rsyslog.com/e/2359 ]
```

La connexion est rompue (*connection broken*), l'action est suspendue ; une seconde plus tard elle reprend, et tout ce qui n'avait pas été confirmé repart.

::: question
Et si le feu prend juste **après** que rsyslog a rangé le message, mais **avant** qu'il n'ait envoyé son `200 OK` ?
:::

Alors `SRV-WEB`, qui n'a rien reçu, renverra le message, et il sera écrit **deux fois**. C'est inévitable : l'expéditeur ne peut pas distinguer « jamais arrivé » de « arrivé, mais la réponse s'est perdue ». Dans le doute, RELP préfère répéter. On dit qu'il livre chaque message **au moins une fois**.

::: warning
Quand vous compterez des événements après une panne, pensez aux doublons. Deux lignes identiques à la même microseconde ne sont pas deux clients : c'est le même message, livré deux fois.
:::

### Ce que RELP ne promet pas

`200 OK` signifie : « moi, rsyslog, je l'ai pris en charge ». Le message est alors dans la file de travail du collecteur, et cette file est **en mémoire**. Dans la fraction de seconde qui sépare la réponse de l'écriture sur le disque, une coupure de courant peut encore l'emporter.

| Où est le message ? | UDP | TCP | RELP |
| --- | --- | --- | --- |
| perdu sur le réseau | perdu | renvoyé | renvoyé |
| dans la boîte aux lettres du système | perdu | **perdu** | renvoyé |
| dans la file de rsyslog, en mémoire | perdu | perdu | **perdu** |
| sur le disque | sauvé | sauvé | sauvé |

Ne cherchez pas le zéro absolu : chaque étape réduit le risque, aucune ne le supprime. Pour des journaux, RELP et une file d'attente sur le disque suffisent à dormir tranquille.

::: question
Et les équipements Cisco ? Et Windows ?
:::

Ils ne parlent pas RELP. Les premiers continueront en UDP, et nos scripts Windows en TCP. Ce n'est pas un drame : on choisit le transport selon la valeur du message et selon ce que la machine sait faire.

`PC-ADMIN`, lui, est sous Linux. Il a droit au même traitement :

```console
root@pc-admin:~# apt install -y rsyslog-relp | tail -n 1
Setting up rsyslog-relp (8.2610.0-1ubuntu1) ...
root@pc-admin:~# cat > /etc/rsyslog.d/90-centralisation.conf <<'FIN'
module(load="omrelp")
*.* action(type="omrelp" target="srv-logs" port="2514"
           queue.type="LinkedList" queue.filename="vers-srv-logs"
           queue.saveOnShutdown="on" action.resumeRetryCount="-1")
FIN
root@pc-admin:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@pc-admin:~# systemctl restart rsyslog
```

```console
root@pc-admin:~# logger -t brulerie "Bien recu, merci"
```

```console
root@srv-logs:~# tail -n 1 /var/log/machines/pc-admin/messages.log
2027-01-04T09:22:20.504000+00:00 pc-admin notice brulerie: Bien recu, merci
root@srv-logs:~# ss -tn | grep ':2514 '
ESTAB 0      0      192.168.50.10:2514 192.168.50.20:48152
ESTAB 0      0      192.168.50.10:2514 192.168.10.20:41500
```

Deux abonnés au recommandé : `192.168.50.20`, la boutique, et `192.168.10.20`, le poste d'administration.

::: summary
- TCP garantit que le message a atteint le **système** d'en face, pas le programme.
- `Recv-Q`, dans `ss -tn`, montre ce qui est arrivé et que personne n'a encore lu.
- **RELP** numérote les messages et attend la réponse de rsyslog lui-même : `200 OK`.
- Il faut le paquet `rsyslog-relp` des deux côtés, `imrelp` chez celui qui reçoit et `omrelp` chez celui qui envoie.
- RELP livre **au moins une fois** : jamais de trou, parfois un doublon.
- La file d'attente et RELP se complètent : l'une pour l'absence du collecteur, l'autre pour le trajet.
:::

Nos messages arrivent, et nous en avons la preuve. Mais relisez ce que `tcpdump` nous a montré tout à l'heure : « Le facteur est passe », en toutes lettres. Nous avons lu ce message sans mot de passe, sans autorisation, sans que personne ne s'en aperçoive. Nous étions administrateurs, et chez nous. Et si ce n'était pas le cas ? Il est temps de mettre nos lettres sous enveloppe.
