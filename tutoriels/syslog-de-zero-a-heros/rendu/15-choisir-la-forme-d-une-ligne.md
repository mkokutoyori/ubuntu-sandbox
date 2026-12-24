## Choisir la forme d'une ligne

Depuis le chapitre 3, nous lisons des lignes qui ont toutes la même allure :

```text
Dec 23 15:34:48 srv-web root: Fumee dans l'atelier
```

La date, la machine, le programme, le message. Nous n'avons jamais choisi cette forme : nous l'avons trouvée en arrivant. Elle a pourtant de vrais défauts, et nous avons déjà tout ce qu'il faut pour les corriger.

### Le procès d'une vieille ligne

Que manque-t-il à cette ligne ?

- **L'année.** Le 23 décembre, d'accord, mais de quelle année ? La question fait sourire aujourd'hui. Elle fait moins rire le jour où l'on ressort une vieille sauvegarde.
- **Le fuseau horaire.** 15:34 à Paris, ou 15:34 en temps universel ? Rien ne le dit.
- **La gravité.** Nous l'avons découvert au chapitre précédent : une fois la ligne écrite, elle est perdue.

Il y a un quatrième défaut, plus discret. Pour mettre bout à bout les journaux de plusieurs machines, nous comptons sur `sort`. Or `sort` trie par ordre alphabétique :

```console
root@srv-logs:~# printf 'Mar 30 08:00:00 srv-web demarrage\nApr  2 09:00:00 srv-web panne\n' | sort
Apr  2 09:00:00 srv-web panne
Mar 30 08:00:00 srv-web demarrage
```

Avril avant mars ! `sort` ne sait pas que `Apr` et `Mar` sont des mois. Pour lui, ce sont des mots, et A vient avant M.

D'où vient donc cette forme ? D'une ligne du fichier de configuration d'Ubuntu :

```console
root@srv-logs:~# grep Template /etc/rsyslog.conf
$ActionFileDefaultTemplate RSYSLOG_TraditionalFileFormat
```

*Traditional file format*, « le format de fichier traditionnel ». Et regardez le nom de ce réglage : `Template`, un **modèle**. Nous en avons déjà écrit un, `ParMachine`, pour fabriquer un nom de fichier. Un modèle est un texte à trous, et rien n'interdit de s'en servir pour fabriquer… une ligne.

### Notre première ligne

Donnons à nos modèles leur propre fichier, `22-formes.conf`. Le nombre est petit pour une bonne raison, vue au chapitre 13 : un modèle doit être défini avant d'être utilisé.

```console
root@srv-logs:~# cat > /etc/rsyslog.d/22-formes.conf <<'FIN'
template(name="Ligne" type="string"
         string="%TIMESTAMP:::date-rfc3339% %HOSTNAME% %syslogseverity-text% %syslogtag%%msg:::sp-if-no-1st-sp%%msg:::drop-last-lf%\n")
FIN
```

Vous reconnaissez les trous entre `%`, et la forme `%propriété:début:fin:options%`. Dans l'ordre :

| Morceau | Ce qu'il écrit |
| --- | --- |
| `%TIMESTAMP:::date-rfc3339%` | la date, sous la forme `2026-12-23T15:45:08+00:00` |
| `%HOSTNAME%` | le nom de la machine |
| `%syslogseverity-text%` | la gravité, en mot |
| `%syslogtag%` | l'étiquette : le programme et son numéro |
| `%msg:::sp-if-no-1st-sp%` | une espace, si le message n'en a pas déjà une au début |
| `%msg:::drop-last-lf%` | le message, sans retour à la ligne final |
| `\n` | le retour à la ligne |

::: question
Pourquoi `%msg%` apparaît-il deux fois ? Le message ne va-t-il pas être écrit en double ?
:::

Non. L'option `sp-if-no-1st-sp` (*space if no first space*) n'écrit pas le message : elle n'écrit **que** l'espace manquante, ou rien du tout. Certains programmes envoient ` Failed password`, avec une espace au début, d'autres non ; sans cette précaution, on lirait parfois `root:Fumee`. Vous n'avez pas à l'inventer : tous les modèles de rsyslog finissent par ces deux morceaux, recopiez-les.

::: warning
N'oubliez pas le `\n`. Sans lui, rsyslog écrirait tous les messages à la suite les uns des autres, sur une seule ligne interminable.
:::

La date mérite qu'on s'y arrête. `rfc3339` est la forme que nous avions rencontrée dans les messages RFC 5424, au chapitre 6 : l'année, le mois, le jour, un `T`, l'heure, puis l'écart avec le temps universel. `+00:00` veut dire « aucun écart ». En partant du plus grand, l'année, pour aller vers le plus petit, la seconde, l'ordre alphabétique devient aussi l'ordre du temps. `sort` ne se trompera plus.

Il reste à dire à nos règles de s'en servir, avec le paramètre `template`. Il y a trois actions à modifier ; `sed` les corrige d'un coup :

```console
root@srv-logs:~# cd /etc/rsyslog.d
root@srv-logs:/etc/rsyslog.d# sed -i 's/type="omfile"/type="omfile" template="Ligne"/' 25-machines.conf 26-securite.conf
root@srv-logs:/etc/rsyslog.d# grep omfile 25-machines.conf 26-securite.conf
25-machines.conf:    action(type="omfile" template="Ligne" dynaFile="ParMachine"
25-machines.conf:        action(type="omfile" template="Ligne" file="/var/log/alertes.log"
26-securite.conf:        action(type="omfile" template="Ligne" file="/var/log/securite.log"
root@srv-logs:/etc/rsyslog.d# cd
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
```

L'action des tiroirs porte maintenant deux modèles : `dynaFile="ParMachine"` fabrique le **nom du fichier**, `template="Ligne"` fabrique la **ligne** qu'on y écrit.

Essayons, avec un message de chaque famille :

```console
root@srv-web:~# logger -p user.debug "le four a pris de l'age"
root@srv-web:~# logger -p user.crit "le four a pris feu"
```

```ios
SW-BUREAU#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-BUREAU(config)#interface FastEthernet0/6
SW-BUREAU(config-if)#no description
SW-BUREAU(config-if)#end
*Jan  4 09:08:38.464: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@srv-logs:~# tail -n 1 /var/log/machines/srv-web/messages.log
2027-01-04T09:08:38+00:00 srv-web crit root: le four a pris feu
root@srv-logs:~# tail -n 1 /var/log/alertes.log
2027-01-04T09:08:38+00:00 srv-web crit root: le four a pris feu
root@srv-logs:~# tail -n 1 /var/log/securite.log
2027-01-04T09:08:38.464+00:00 SW-BUREAU notice %SYS-5-CONFIG_I: Configured from console by console
```

Voilà des lignes qui se suffisent à elles-mêmes ! L'année, le fuseau, la gravité, tout y est. Remarquez l'heure de `SW-BUREAU`, avec ses millièmes de seconde : c'est son réglage d'usine, `datetime msec`, que nous avions croisé au chapitre 4. `rfc3339` garde la précision que l'expéditeur a donnée, sans en inventer.

Et la question restée sans réponse au début du chapitre 14, « laquelle de ces lignes est la critique ? », se règle désormais avec un simple `grep` :

```console
root@srv-logs:~# grep -h ' crit ' /var/log/machines/*/messages.log
2027-01-04T09:08:38+00:00 srv-web crit root: le four a pris feu
```

::: info
Les lignes déjà écrites gardent leur ancienne forme : dans un même fichier, les deux se côtoient. Quand on change de forme sur un serveur en service, on le fait donc de préférence au moment où les fichiers sont neufs. Et nous n'avons pas touché à `/var/log/syslog` ni à `/var/log/auth.log` de `SRV-LOGS` : beaucoup de programmes les lisent, et s'attendent à la forme traditionnelle.
:::

### Deux heures pour un message

Voici une question qui a l'air bête : à quelle heure ce message a-t-il eu lieu ?

Il y a en fait **deux** réponses. L'heure à laquelle l'expéditeur l'a **écrit**, et l'heure à laquelle `SRV-LOGS` l'a **reçu**. rsyslog connaît les deux :

- `timereported` est l'heure inscrite dans le message par l'expéditeur. `TIMESTAMP` en est un autre nom ;
- `timegenerated` est l'heure de `SRV-LOGS` au moment de la réception.

Montrons les deux dans le fichier d'alertes. Nous allons en profiter pour écrire le modèle autrement. La forme `string`, sur une seule ligne, devient vite illisible ; la forme `list` place un morceau par ligne, `property` pour un trou et `constant` pour du texte :

```console
root@srv-logs:~# cat >> /etc/rsyslog.d/22-formes.conf <<'FIN'
template(name="Alerte" type="list") {
    constant(value="ecrit ")
    property(name="timereported" dateFormat="rfc3339")
    constant(value=" recu ")
    property(name="timegenerated" dateFormat="rfc3339")
    constant(value=" ")
    property(name="hostname")
    constant(value=" ")
    property(name="syslogseverity-text" caseConversion="upper")
    constant(value=" ")
    property(name="syslogtag")
    property(name="msg" spIfNo1stSp="on")
    property(name="msg" dropLastLf="on")
    constant(value="\n")
}
FIN
```

C'est plus long, mais on voit tout. Les options y ont un nom clair : `caseConversion="upper"` met la gravité en majuscules, `spIfNo1stSp` et `dropLastLf` sont nos deux précautions de tout à l'heure. Aux deux formes correspond le même résultat ; prenez celle que vous relirez le plus facilement.

```console
root@srv-logs:~# sed -i 's/template="Ligne" file=/template="Alerte" file=/' /etc/rsyslog.d/25-machines.conf
root@srv-logs:~# grep Alerte /etc/rsyslog.d/25-machines.conf
        action(type="omfile" template="Alerte" file="/var/log/alertes.log"
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
```

Maintenant, l'expérience. `PC-ADMIN` envoie une alerte, puis on débranche son câble. Il en écrit une seconde, seul dans son coin. Vingt secondes plus tard, on le rebranche :

```console
root@pc-admin:~# logger -p user.err "tout est branche"
```

```console
root@pc-admin:~# ip link set eth0 down
root@pc-admin:~# logger -p user.err "je suis debranche"
root@pc-admin:~# sleep 20
root@pc-admin:~# ip link set eth0 up
```

Laissons-lui une minute pour se remettre, et comparons :

```console
root@srv-logs:~# grep branche /var/log/alertes.log
ecrit 2027-01-04T09:08:40+00:00 recu 2027-01-04T09:08:40.464677+00:00 pc-admin ERR root: tout est branche
ecrit 2027-01-04T09:08:40+00:00 recu 2027-01-04T09:08:40.464744+00:00 pc-admin ERR root: tout est branche
ecrit 2027-01-04T09:08:45+00:00 recu 2027-01-04T09:09:15.467034+00:00 pc-admin ERR root: je suis debranche
```

Pour le premier message, les deux heures se confondent. (Il est en double, vous savez pourquoi.) Pour le second, il s'est écoulé **trente secondes** entre l'écriture et la réception. Le message attendait dans la file de `PC-ADMIN`, que nous avons installée au chapitre 9.

::: question
Laquelle faut-il croire ?
:::

Pour savoir **quand** les choses se sont passées, l'heure d'écriture : la panne a eu lieu quand le câble a été débranché, pas quand la nouvelle nous est parvenue. Mais cette heure vient de l'expéditeur, comme son nom, et il peut se tromper, ou mentir. L'heure de réception, elle, vient de **notre** horloge.

L'écart entre les deux est instructif. Trente secondes une fois, après une panne, c'est une file qui se vide. Mais une machine dont **tous** les messages arrivent avec une heure de décalage a tout simplement une horloge déréglée. Nous apprendrons à les régler dans la partie 4.

### Des lignes pour les machines

Nos lignes sont faites pour être lues par des humains. Un programme, lui, doit deviner : où s'arrête le nom de la machine ? où commence le message ? Si nous voulons un jour confier nos journaux à un outil de recherche, mieux vaut lui donner des informations étiquetées.

Il existe pour cela une forme que presque tous les outils savent lire, le **JSON**. Chaque information y est précédée de son nom. rsyslog sait en écrire :

```console
root@srv-logs:~# cat >> /etc/rsyslog.d/22-formes.conf <<'FIN'
template(name="EnJson" type="list" option.jsonf="on") {
    property(outname="heure" name="timereported" dateFormat="rfc3339" format="jsonf")
    property(outname="machine" name="hostname" format="jsonf")
    property(outname="gravite" name="syslogseverity-text" format="jsonf")
    property(outname="programme" name="programname" format="jsonf")
    property(outname="message" name="msg" format="jsonf")
}
FIN
```

`outname` est le nom que portera l'information, à notre goût. `option.jsonf` et `format="jsonf"` demandent à rsyslog de s'occuper lui-même des accolades, des guillemets et des virgules.

Branchons-le un moment, dans un fichier à part, avec un message contenant exprès des guillemets :

```console
root@srv-logs:~# sed -i '/call securite/a\    action(type="omfile" template="EnJson" file="/var/log/tout.json")' /etc/rsyslog.d/25-machines.conf
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
```

```console
root@srv-web:~# logger -p user.info 'Le four chauffe'
root@srv-web:~# logger -p user.err 'Le four affiche "E12" et s arrete'
```

```console
root@srv-logs:~# tail -n 1 /var/log/tout.json
{"heure":"2027-01-04T09:10:05+00:00", "machine":"srv-web", "gravite":"err", "programme":"root", "message":" Le four affiche \"E12\" et s arrete"}
```

Cinq étiquettes, cinq informations. Les guillemets **du message** sont précédés d'une barre oblique inverse, `\"`, pour qu'on ne les confonde pas avec ceux du JSON. C'est le genre de détail qui rend fou quand on l'écrit à la main ; `jsonf` y pense pour nous.

Pour l'instant, personne n'est là pour lire ce fichier, et il contiendrait une seconde copie de chaque message. Débranchons l'action, mais gardons le modèle : il ne coûte rien, et il resservira dans la partie 5.

```console
root@srv-logs:~# sed -i '/EnJson/d' /etc/rsyslog.d/25-machines.conf
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
root@srv-logs:~# rm /var/log/tout.json
```

::: info
Quelle forme choisir ? Pour des yeux : une ligne courte, la date d'abord, et peu de colonnes. Pour un programme : du JSON. Dans les deux cas, gardez toujours la date complète avec son fuseau, le nom de la machine et la gravité. On peut retirer plus tard une information de trop ; on ne peut pas inventer celle qu'on n'a pas écrite.
:::

::: summary
- La forme traditionnelle d'une ligne n'a ni année, ni fuseau, ni gravité, et `sort` y range avril avant mars.
- Un modèle peut fabriquer une ligne. On le donne à une action avec `template="…"`.
- `date-rfc3339` écrit une date complète, dont l'ordre alphabétique est aussi l'ordre du temps.
- Un modèle `type="string"` tient sur une ligne ; un modèle `type="list"` place un morceau par ligne. Les deux finissent par un `\n`.
- `timereported` est l'heure de l'expéditeur, `timegenerated` celle de la réception. Un écart signale une panne passée, ou une horloge fausse.
- Le JSON étiquette chaque information : c'est la forme qu'attendent les outils.
:::

Tout ce que nous rangeons depuis deux parties a un point commun : ces messages ont été confiés à syslog par le programme qui parlait. Mais tous les programmes ne le font pas. La boutique en ligne, par exemple, écrit la liste de ses visiteurs dans son propre fichier, et `SRV-LOGS` n'en voit pas une ligne. Au prochain chapitre, nous irons la chercher.
