## Trier selon la gravité et le contenu

Nos tiroirs répondent à la question « que s'est-il passé sur cette machine ? ». Le patron, lui, en pose une autre chaque matin, sa tasse à la main : « **Est-ce que quelque chose est cassé ?** »

Pour lui répondre, il faudrait ouvrir tous les tiroirs, l'un après l'autre, et lire des centaines de lignes dont l'immense majorité dit que tout va bien. Dans ce chapitre, nous allons apprendre à rsyslog à faire ce tri pour nous. À la fin, `SRV-LOGS` aura deux fichiers de plus : l'un pour les messages **graves**, l'autre pour ce qui touche à la **sécurité**.

### La gravité ne se voit pas dans le fichier

Une idée vient tout de suite : puisque chaque message porte une gravité, cherchons les graves avec `grep` ! Envoyons deux messages que tout oppose, un critique et un simple détail de mise au point :

```console
root@srv-web:~# logger -p user.crit "le four a pris feu"
root@srv-web:~# logger -p user.debug "le four a pris de l'age"
```

```console
root@srv-logs:~# grep 'le four' /var/log/machines/srv-web/messages.log
Dec 23 19:23:34 srv-web root: le four a pris feu
Dec 23 19:23:34 srv-web root: le four a pris de l'age
```

Regardez bien ces deux lignes. Laquelle est la critique ?

Impossible à dire. La gravité était dans le message, dans le nombre entre chevrons du chapitre 6, mais rsyslog ne l'écrit pas dans le fichier. Une fois la ligne rangée, l'information est **perdue**. Et `grep` ne peut pas chercher ce qui n'est pas écrit.

rsyslog, lui, la connaît encore au moment où le message arrive. C'est donc à ce moment-là qu'il faut trier.

### Une condition sur la gravité

Vous connaissez déjà la structure à employer : c'est le `if … then { … }` du chapitre précédent. Il ne nous manque que la bonne propriété. Voici les plus utiles :

| Propriété | Ce qu'elle contient | Exemple |
| --- | --- | --- |
| `$hostname` | le nom de la machine, écrit dans le message | `srv-web` |
| `$fromhost-ip` | l'adresse d'où le message est arrivé | `192.168.50.20` |
| `$programname` | le nom du programme, sans son numéro | `sshd` |
| `$syslogtag` | l'étiquette entière | `sshd[105]:` |
| `$msg` | le texte du message | ` Failed password for…` |
| `$syslogseverity` | la gravité, en nombre | `3` |
| `$syslogseverity-text` | la gravité, en mot | `err` |
| `$syslogfacility-text` | la catégorie, en mot | `authpriv` |

Et rappelez-vous l'échelle du chapitre 6, qui se lit à l'envers : **0** est le plus grave (`emerg`), **7** le moins grave (`debug`). « Erreur ou pire » s'écrit donc `$syslogseverity <= 3`, avec un « inférieur ou égal ».

::: warning
C'est l'erreur classique. `$syslogseverity >= 3` a l'air de vouloir dire « grave ou plus grave », mais fait exactement l'inverse : on récolterait tous les messages sans importance, et on raterait les deux ou trois qui comptent.
:::

Où placer cette condition ? Nous avons deux endroits où des messages arrivent d'ailleurs : `25-machines.conf` pour Linux et Windows, `30-cisco.conf` pour le routeur et le commutateur. Nous pourrions l'écrire deux fois. Mais le jour où nous changerons d'avis, il faudra penser à la corriger aux deux endroits… et nous oublierons.

Faisons mieux. Un jeu de règles, un `ruleset`, est une liste de règles à laquelle on a donné un nom. Au chapitre 10, nous l'avions attaché à un port. On peut aussi **l'appeler** depuis une autre règle, avec le mot `call`. Si vous avez déjà programmé, c'est une fonction : on l'écrit une fois, on l'utilise partout.

Mettons donc tout notre rangement dans un jeu nommé `ranger` :

```console
root@srv-logs:~# cat > /etc/rsyslog.d/25-machines.conf <<'FIN'
template(name="ParMachine" type="string"
         string="/var/log/machines/%HOSTNAME:::secpath-replace%/messages.log")
ruleset(name="ranger") {
    action(type="omfile" dynaFile="ParMachine"
           dirCreateMode="0750" dirGroup="adm"
           fileCreateMode="0640" fileGroup="adm")
    if $syslogseverity <= 3 then {
        action(type="omfile" file="/var/log/alertes.log"
               fileCreateMode="0640" fileGroup="adm")
    }
}
if $fromhost-ip != "127.0.0.1" then {
    call ranger
    stop
}
FIN
```

Lisez la fin : « si le message vient d'ailleurs, appelle `ranger`, puis arrête-toi ». Et le début : `ranger` écrit le message dans le tiroir de sa machine, puis, **si** sa gravité est de 3 ou moins, l'écrit **aussi** dans `/var/log/alertes.log`.

::: question
Un même message peut donc être écrit dans deux fichiers ?
:::

Oui, et c'est voulu ! Un message traverse les règles de haut en bas, et chacune peut en garder une copie. Seul `stop` interrompt son voyage. Le fichier d'alertes sert à être prévenu ; le tiroir reste complet, pour comprendre ce qui s'est passé avant et après.

Du côté de Cisco, il ne reste presque rien :

```console
root@srv-logs:~# cat > /etc/rsyslog.d/30-cisco.conf <<'FIN'
module(load="pmciscoios")
parser(name="cisco.origine" type="pmciscoios" present.origin="on")
input(type="imudp" port="10514" ruleset="cisco")
ruleset(name="cisco" parser=["cisco.origine", "rsyslog.rfc3164"]) {
    call ranger
}
FIN
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
```

Vérifions avec trois messages de gravités différentes, puis débranchons quelques secondes `PC-ADMIN`, pour que le commutateur ait quelque chose à raconter :

```console
root@srv-web:~# logger -p user.err "Le four ne repond plus"
root@srv-web:~# logger -p user.warning "Le four est tiede"
root@srv-web:~# logger -p user.crit "Fumee dans l'atelier"
```

```console
root@pc-admin:~# ip link set eth0 down
root@pc-admin:~# sleep 3
root@pc-admin:~# ip link set eth0 up
```

```console
root@srv-logs:~# cat /var/log/alertes.log
Dec 23 19:23:35 srv-web root: Le four ne repond plus
Dec 23 19:23:35 srv-web root: Le four ne repond plus
Dec 23 19:23:35 srv-web rsyslogd: omfwd: [wrkr 0/139700000000000] remote server closed connection.  Server is srv-logs:514. This can be caused by the remote server or an interim system like a load balancer or firewall. Rsyslog will re-open the connection if configured to do so. [v8.2610.0 try https://www.rsyslog.com/e/2144 ]
Dec 23 19:23:35 srv-web root: Fumee dans l'atelier
Dec 23 19:23:40 SW-BUREAU %LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to down
Dec 23 19:23:43 SW-BUREAU %LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to up
```

L'erreur est là, le message critique aussi. Le four « tiède » n'y est pas : `warning` vaut 4. Le port du commutateur y figure également, et vous savez lire pourquoi sans rien demander à personne : dans `%LINK-3-UPDOWN`, le 3 est la gravité. Cisco, lui, a le bon goût de l'écrire dans le message.

Voilà le fichier du patron. S'il est vide, il peut finir son café tranquille.

### Les fausses alertes

Vide ? Pas tout à fait. Il y a une ligne de trop :

```text
rsyslogd: omfwd: […] remote server closed connection.
```

Personne n'a rien cassé : c'est **nous** qui venons de redémarrer rsyslog sur `SRV-LOGS`. `SRV-WEB` a vu sa connexion se fermer, et l'a signalé comme une erreur. De son point de vue, il a raison. Du nôtre, c'est une fausse alerte, et nous en aurons une à chaque modification.

::: question
Une ligne de trop, est-ce si grave ?
:::

Oui, plus qu'il n'y paraît. Un détecteur de fumée qui sonne à chaque tartine finit dans un tiroir, sans sa pile. Pour un fichier d'alertes, c'est pareil : si neuf lignes sur dix sont sans intérêt, on cesse de le lire, et on rate la dixième. Un bon fichier d'alertes est un fichier **court**.

Ajoutons donc une exception. On combine les conditions avec `and` (et), `or` (ou) et `not` (non) :

```console
root@srv-logs:~# cat > /etc/rsyslog.d/25-machines.conf <<'FIN'
template(name="ParMachine" type="string"
         string="/var/log/machines/%HOSTNAME:::secpath-replace%/messages.log")
ruleset(name="ranger") {
    action(type="omfile" dynaFile="ParMachine"
           dirCreateMode="0750" dirGroup="adm"
           fileCreateMode="0640" fileGroup="adm")
    if $syslogseverity <= 3
       and not ($programname == "rsyslogd" and $msg contains "remote server closed connection") then {
        action(type="omfile" file="/var/log/alertes.log"
               fileCreateMode="0640" fileGroup="adm")
    }
}
if $fromhost-ip != "127.0.0.1" then {
    call ranger
    stop
}
FIN
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
root@srv-logs:~# wc -l /var/log/alertes.log
6 /var/log/alertes.log
```

En français : « gravité 3 ou moins, **et pas** un message de `rsyslogd` contenant *remote server closed connection* ». La comparaison `contains` cherche un morceau de texte, à n'importe quel endroit.

Nous venons encore de redémarrer rsyslog. Si l'exception fonctionne, un seul message doit s'ajouter au fichier :

```console
root@srv-web:~# logger -p user.info "Le four chauffe"
root@srv-web:~# logger -p user.err "Le four est en panne"
```

```console
root@srv-logs:~# tail -n 1 /var/log/alertes.log
Dec 23 19:23:48 srv-web root: Le four est en panne
root@srv-logs:~# wc -l /var/log/alertes.log
7 /var/log/alertes.log
```

Une ligne de plus, et c'est la bonne. Remarquez qu'elle n'est pas doublée : le message sacrifié à la reprise, celui qui part deux fois, a été « Le four chauffe », qui n'est pas une alerte.

::: warning
Écrivez toujours l'exception la plus **étroite** possible. Il aurait été plus court d'écarter tous les messages de `rsyslogd`. Mais le jour où un expéditeur aurait eu un vrai problème, un disque plein par exemple, nous ne l'aurions jamais su. Et cet avertissement écarté n'est pas détruit : il est toujours dans le tiroir de `srv-web`.
:::

### Trier selon le contenu

La gravité est choisie par le programme qui parle, et il n'a pas toujours les mêmes soucis que nous. Un mot de passe refusé, par exemple : pour `sshd`, c'est un événement banal, de gravité `info`. Il ne figurera jamais dans `alertes.log`. Nous, nous voulons le savoir.

Pour ce deuxième fichier, il faut donc regarder **qui** parle et **ce qu'il dit**. Voici les comparaisons dont nous disposons :

| Comparaison | Elle est vraie si… |
| --- | --- |
| `==` | les deux textes sont identiques |
| `!=` | ils sont différents |
| `contains` | le premier contient le second |
| `startswith` | le premier commence par le second |
| `<`, `<=`, `>`, `>=` | pour comparer des nombres |

Ajoutez `_i` à `contains` ou à `startswith`, et la comparaison ne distingue plus les majuscules des minuscules : `contains_i "error"` trouve aussi `Error` et `ERROR`.

Que voulons-nous suivre ? Trois choses, une par famille de machines :

- sous Linux, les mots de passe refusés par `sshd` ;
- sous Windows, les échecs de connexion envoyés par notre script du chapitre 11 ;
- chez Cisco, les changements de configuration, `%SYS-5-CONFIG_I`. Qui a touché au commutateur, et quand ?

```console
root@srv-logs:~# cat > /etc/rsyslog.d/26-securite.conf <<'FIN'
ruleset(name="securite") {
    if ($programname == "sshd" and $msg contains "Failed password")
       or $programname startswith "Transfert-Echecs"
       or $syslogtag contains "CONFIG_I" then {
        action(type="omfile" file="/var/log/securite.log"
               fileCreateMode="0640" fileGroup="adm")
    }
}
FIN
```

Les parenthèses de la première ligne comptent : les deux conditions qu'elles entourent doivent être vraies ensemble. « C'est `sshd` **et** il dit *Failed password* », **ou bien** « c'est le script », **ou bien** « c'est un changement de configuration ».

Pourquoi `$syslogtag` pour Cisco ? Parce que rsyslog, qui ne connaît rien à Cisco, prend `%SYS-5-CONFIG_I:` pour le nom du programme : c'est le premier mot après le nom de la machine. Ce n'est donc pas dans `$msg` qu'il faut le chercher.

Il ne reste plus qu'à appeler ce jeu de règles depuis `ranger`. Une seule ligne à ajouter, que nous pouvons confier à `sed`, avec sa commande `a` (*append*, « ajoute après ») :

```console
root@srv-logs:~# sed -i '/name="ranger"/a\    call securite' /etc/rsyslog.d/25-machines.conf
root@srv-logs:~# sed -n 3,6p /etc/rsyslog.d/25-machines.conf
ruleset(name="ranger") {
    call securite
    action(type="omfile" dynaFile="ParMachine"
           dirCreateMode="0750" dirGroup="adm"
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
```

::: question
`securite` est défini dans le fichier `26`, mais appelé dans le fichier `25`, lu avant lui. Au chapitre précédent, un modèle défini trop tard provoquait une erreur !
:::

Bien vu. C'est une différence entre les deux : rsyslog cherche un **modèle** au moment où il lit la règle qui s'en sert, mais il ne cherche un **jeu de règles** appelé par `call` qu'une fois tous les fichiers lus. L'ordre n'a donc d'importance que pour les modèles.

Mettons le système à l'épreuve : deux mots de passe refusés, et une description changée sur le commutateur.

```console
root@pc-admin:~# sshpass -p 123456 ssh -o StrictHostKeyChecking=no stagiaire@srv-web true
Permission denied, please try again.
root@pc-admin:~# sshpass -p 123456 ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers true
Permission denied, please try again.
```

```ios
SW-BUREAU#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-BUREAU(config)#interface FastEthernet0/6
SW-BUREAU(config-if)#description Balance de l atelier
SW-BUREAU(config-if)#end
*Dec 23 19:23:50.834: %SYS-5-CONFIG_I: Configured from console by console
SW-BUREAU#copy running-config startup-config
Destination filename [startup-config]?
Building configuration...
[OK]
```

Laissons passer la tâche planifiée de Windows, et regardons :

```console
root@srv-logs:~# cat /var/log/securite.log
Dec 23 19:23:50 srv-web sshd[105]: Failed password for invalid user stagiaire from 192.168.10.20 port 32810 ssh2
Dec 23 19:23:50 SW-BUREAU %SYS-5-CONFIG_I: Configured from console by console
Dec 23 19:23:50 SRV-FICHIERS.mirabelle.lan Transfert-Echecs.ps1[5180] Echec de connexion pour Administrator via sshd.exe (evenement 1109)
```

Trois constructeurs, trois façons de parler, un seul fichier. Souvenez-vous du chapitre 12 : pour obtenir ces lignes, nous devions connaître les bons mots, les donner à `grep` et trier le résultat. Maintenant, elles nous attendent.

### Les trois fautes à connaître

Vous écrirez vos propres conditions, et vous vous tromperez. Autant reconnaître les fautes. Écrivons-les dans un fichier d'essai, **sans redémarrer** rsyslog.

La première, le mot mal orthographié :

```console
root@srv-logs:~# echo 'if $msg contain "four" then stop' > /etc/rsyslog.d/24-essai.conf
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: error during parsing file /etc/rsyslog.d/24-essai.conf, on or before line 1: syntax error on token 'contain' [v8.2610.0 try https://www.rsyslog.com/e/2207 ]
rsyslogd: could not interpret master config file '/etc/rsyslog.conf'. [v8.2610.0 try https://www.rsyslog.com/e/2207 ]
```

`syntax error on token 'contain'` : rsyslog nomme le fichier, la ligne et le mot qu'il n'a pas compris. Il manque le `s` de `contains`.

La deuxième, le signe égal tout seul :

```console
root@srv-logs:~# echo 'if $programname = "sshd" then stop' > /etc/rsyslog.d/24-essai.conf
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: error during parsing file /etc/rsyslog.d/24-essai.conf, on or before line 1: syntax error on token '=' [v8.2610.0 try https://www.rsyslog.com/e/2207 ]
rsyslogd: could not interpret master config file '/etc/rsyslog.conf'. [v8.2610.0 try https://www.rsyslog.com/e/2207 ]
```

Pour comparer, il en faut deux : `==`.

Et la troisième :

```console
root@srv-logs:~# echo 'if $programname == "SSHD" then stop' > /etc/rsyslog.d/24-essai.conf
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
```

Aucune erreur ! C'est la plus sournoise. La phrase est correcte, mais aucun programme ne s'appelle `SSHD` en majuscules : la condition ne sera jamais vraie, et rsyslog ne vous dira rien. `rsyslogd -N1` vérifie la **grammaire**, pas ce que vous vouliez dire.

::: remember
Une règle de tri n'est terminée que lorsqu'on a provoqué le message, et vu la ligne arriver dans le bon fichier. Un fichier d'alertes vide peut vouloir dire « tout va bien », ou « ma condition est fausse ».
:::

Effaçons le fichier d'essai avant de l'oublier, car il serait pris en compte au prochain redémarrage :

```console
root@srv-logs:~# rm /etc/rsyslog.d/24-essai.conf
root@srv-logs:~# ls /etc/rsyslog.d
20-ufw.conf  25-machines.conf  26-securite.conf  30-cisco.conf	50-default.conf
```

::: summary
- La gravité n'est **pas écrite** dans les fichiers : il faut trier au moment où le message arrive.
- `if $syslogseverity <= 3 then { … }` garde les erreurs et tout ce qui est pire. L'échelle est inversée : 0 est le plus grave.
- `==`, `contains` et `startswith` comparent du texte ; `and`, `or`, `not` et les parenthèses combinent les conditions.
- Un `ruleset` est un jeu de règles nommé ; `call` l'utilise depuis une autre règle, ce qui évite d'écrire deux fois la même chose.
- Un message peut être écrit dans plusieurs fichiers. Seul `stop` l'arrête.
- Un bon fichier d'alertes est court : on écarte les fausses alertes, avec des exceptions étroites.
- `rsyslogd -N1` vérifie la grammaire, pas le sens. On teste chaque règle en provoquant le message.
:::

Les bons messages sont maintenant dans les bons fichiers. Mais les lignes elles-mêmes laissent à désirer : pas d'année, pas de gravité, et une heure sans fuseau. Au prochain chapitre, nous choisirons ce que rsyslog écrit.
