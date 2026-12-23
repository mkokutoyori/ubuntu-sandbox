## TP : le placard du patron

Le patron entre dans votre bureau sans frapper, ce qui n'est pas bon signe. Mais il sourit, ce qui l'est.

> « On me dit que tu sais ranger. Alors j'ai trois souhaits. **Un** : je veux un fichier avec les visites de la boutique, et rien d'autre. Mon neveu a un programme de statistiques, il lui faut le fichier exactement comme nginx l'écrit. **Deux** : si la boutique tombe, je veux le savoir. **Trois** : quelqu'un débranche des câbles dans l'atelier. Je veux la liste, avec l'heure, une ligne par câble, et sans charabia. »

À vous de jouer ! Tout se passe sur `SRV-LOGS`. Vous avez déjà tous les outils :

- pour le premier souhait, un jeu de règles et un modèle. Le message reçu ressemble à `nginx-acces: 192.168.10.20 - - […]`, et l'on ne veut que la partie écrite par nginx ;
- pour le deuxième, commencez par **provoquer** la panne, et regardez ce que le collecteur fait déjà ;
- pour le troisième, relisez les lignes `%LINK-3-UPDOWN` du chapitre 14.

::: info
Prenez l'habitude d'un fichier par sujet dans `/etc/rsyslog.d`, d'un `rsyslogd -N1` avant chaque redémarrage, et d'un essai après. Quand vous pensez avoir fini, ou si vous êtes bloqué, la correction vous attend juste après.
:::

### Correction

#### 1. Les visites, et rien d'autre

Le neveu veut la ligne **exactement** comme nginx l'écrit. Il nous faut donc un modèle qui ne contienne que le message : ni date, ni machine, ni gravité.

```console
root@srv-logs:~# cat > /etc/rsyslog.d/27-boutique.conf <<'FIN'
template(name="Brut" type="string" string="%msg:2:$:drop-last-lf%\n")
ruleset(name="boutique") {
    if $programname == "nginx-acces" then {
        action(type="omfile" template="Brut" file="/var/log/boutique.log"
               fileCreateMode="0640" fileGroup="adm")
    }
}
FIN
root@srv-logs:~# sed -i '/call securite/a\    call boutique' /etc/rsyslog.d/25-machines.conf
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
```

La difficulté se cache dans `%msg:2:$:drop-last-lf%`. Nous avions croisé la forme `%propriété:début:fin:options%` au chapitre 13, sans utiliser le début ni la fin. Les voici : « du **2**ᵉ caractère jusqu'à la fin », que l'on note `$`. Pourquoi le deuxième ? Parce que `msg` commence par une espace, celle qui suit les deux-points de l'étiquette. Le programme du neveu n'aurait pas apprécié.

Quelques visites, et on vérifie :

```console
root@pc-admin:~# curl -s -o /dev/null http://srv-web/
root@pc-admin:~# curl -s -o /dev/null http://srv-web/
root@pc-admin:~# curl -s -o /dev/null http://srv-web/moulin.html
```

```console
root@srv-logs:~# tail -n 2 /var/log/boutique.log
192.168.10.20 - - [23/Dec/2026:18:54:51 +0000] "GET / HTTP/1.1" 200 77 "-" "curl/8.5.0"
192.168.10.20 - - [23/Dec/2026:18:54:51 +0000] "GET /moulin.html HTTP/1.1" 404 153 "-" "curl/8.5.0"
root@srv-logs:~# awk '{print $7}' /var/log/boutique.log | sort | uniq -c | sort -rn
      3 /
      1 /moulin.html
```

Au caractère près, ce sont les lignes d'`access.log`. Un `awk` prévu pour nginx fonctionne sans rien changer : la page est redevenue le septième mot.

::: question
Trois visites de la page d'accueil ? Nous n'en avons fait que deux !
:::

Bien observé. C'est encore le doublon du redémarrage. Dans un journal qu'on lit, une ligne en double ne gêne personne ; dans un fichier que l'on **compte**, elle fausse le total. Rappelez-le au neveu : ces chiffres donnent une bonne idée de la fréquentation, pas une comptabilité au centime.

#### 2. Si la boutique tombe

Le plus tentant serait d'écrire tout de suite une règle. Mais quel message chercher ? Cassons plutôt la boutique, pour voir. Une faute de frappe dans la configuration de nginx fera l'affaire, c'est la cause la plus courante :

```console
root@srv-web:~# echo 'servre { }' > /etc/nginx/conf.d/promo.conf
root@srv-web:~# systemctl restart nginx
Job for nginx.service failed because the control process exited with error code.
See "systemctl status nginx.service" and "journalctl -xeu nginx.service" for details.
```

```console
root@pc-admin:~# curl http://srv-web/
curl: (7) Failed to connect to srv-web port 80 after 0 ms: Couldn't connect to server
```

La boutique est fermée. Et sur `SRV-LOGS` ?

```console
root@srv-logs:~# tail -n 1 /var/log/alertes.log
ecrit 2026-12-23T18:54:53+00:00 recu 2026-12-23T18:54:53.742322+00:00 srv-web ERR systemd[1]: Failed to start A high performance web server and a reverse proxy server.
```

L'alerte est **déjà là**. Ce n'est pas nginx qui parle, c'est `systemd`, le programme qui démarre tous les autres (chapitre 3) : il n'a pas réussi à lancer un service, et pour lui c'est une erreur. Notre règle « gravité 3 ou moins » a fait le travail. Le deuxième souhait ne demande donc aucune ligne de configuration, et il vaut pour **tous** les services, sur toutes les machines Linux.

Cette ligne dit que la boutique est tombée, mais pas pourquoi. Pour cela, on ouvre le tiroir :

```console
root@srv-logs:~# grep nginx /var/log/machines/srv-web/messages.log | grep -v nginx-acces | tail -n 5
2026-12-23T18:54:53+00:00 srv-web warning nginx-erreurs: 2026/12/23 18:54:53 [emerg] 0#0: unknown directive "servre" in /etc/nginx/conf.d/promo.conf:1
2026-12-23T18:54:53+00:00 srv-web info nginx[113]: nginx: [emerg] unknown directive "servre" in /etc/nginx/conf.d/promo.conf:1
2026-12-23T18:54:53+00:00 srv-web info nginx[113]: nginx: configuration file /etc/nginx/nginx.conf test failed
2026-12-23T18:54:53+00:00 srv-web notice systemd[1]: nginx.service: Control process exited, code=exited, status=1/FAILURE
2026-12-23T18:54:53+00:00 srv-web warning systemd[1]: nginx.service: Failed with result 'exit-code'.
```

`unknown directive "servre" in /etc/nginx/conf.d/promo.conf:1`. Le fichier, la ligne, et le mot fautif : quelqu'un a écrit `servre` au lieu de `server`. Remarquez que cette explication est de gravité `info` : systemd note ainsi tout ce qu'un service écrit à l'écran. Elle ne pouvait pas figurer dans les alertes.

::: remember
Les deux fichiers se complètent. **L'alerte dit que** quelque chose est cassé, **le tiroir dit pourquoi**. Voilà la raison de tout garder dans les tiroirs, même les messages sans gravité.
:::

Réparons avant que les clients ne s'impatientent :

```console
root@srv-web:~# rm /etc/nginx/conf.d/promo.conf
root@srv-web:~# systemctl restart nginx
root@srv-web:~# systemctl is-active nginx
active
```

#### 3. La liste des câbles

« Une ligne par câble, et sans charabia. » Le commutateur envoie deux messages quand un port tombe : `%LINK-3-UPDOWN` pour le câble, `%LINEPROTO-5-UPDOWN` pour ce qui passe dedans. Un seul nous suffit. Et le charabia, c'est justement cette étiquette, dont nous nous servons pour trier, mais que nous n'écrirons pas :

```console
root@srv-logs:~# cat > /etc/rsyslog.d/28-cables.conf <<'FIN'
template(name="Cable" type="string"
         string="%TIMESTAMP:::date-rfc3339% %HOSTNAME%%msg:::drop-last-lf%\n")
ruleset(name="cables") {
    if $syslogtag contains "LINK-3-UPDOWN" then {
        action(type="omfile" template="Cable" file="/var/log/cables.log"
               fileCreateMode="0640" fileGroup="adm")
    }
}
FIN
root@srv-logs:~# sed -i '/call securite/a\    call cables' /etc/rsyslog.d/25-machines.conf
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
```

Il n'y a pas d'espace entre `%HOSTNAME%` et `%msg…%` dans le modèle : elle est déjà au début du message.

```console
root@pc-admin:~# ip link set eth0 down
root@pc-admin:~# sleep 8
root@pc-admin:~# ip link set eth0 up
```

```console
root@srv-logs:~# cat /var/log/cables.log
2026-12-23T18:54:57.742+00:00 SW-BUREAU Interface FastEthernet0/2, changed state to down
2026-12-23T18:55:05.742+00:00 SW-BUREAU Interface FastEthernet0/2, changed state to up
```

Une heure, un appareil, un port, un état. Le port `FastEthernet0/2` de `SW-BUREAU` a perdu son câble pendant huit secondes. Reste à savoir ce qui y est branché. Vous le savez : c'est `PC-ADMIN`, et la coupable, c'est l'administration système.

### Le bilan de la partie 3

Faisons visiter le placard :

```console
root@srv-logs:~# ls /etc/rsyslog.d
20-ufw.conf	25-machines.conf  27-boutique.conf  30-cisco.conf
22-formes.conf	26-securite.conf  28-cables.conf    50-default.conf
root@srv-logs:~# grep call /etc/rsyslog.d/25-machines.conf
    call securite
    call cables
    call boutique
    call ranger
root@srv-logs:~# ls /var/log/*s.log /var/log/securite.log /var/log/boutique.log
/var/log/alertes.log   /var/log/cables.log
/var/log/boutique.log  /var/log/securite.log
```

| Fichier de `SRV-LOGS` | Ce qu'il contient | Chapitre |
| --- | --- | --- |
| `/var/log/machines/…/messages.log` | tout, machine par machine | 13 |
| `/var/log/alertes.log` | ce qui est cassé | 14 |
| `/var/log/securite.log` | mots de passe refusés, configurations modifiées | 14 |
| `/var/log/boutique.log` | les visites, comme nginx les écrit | 17 |
| `/var/log/cables.log` | les câbles, sans charabia | 17 |

Et tout cela tient dans un seul jeu de règles, `ranger`, qui se lit comme une recette : appelle `securite`, appelle `cables`, appelle `boutique`, range dans le tiroir, garde les alertes. Ajouter un sujet, c'est ajouter un petit fichier et une ligne `call`.

::: summary
- On **provoque** une panne avant d'écrire la règle qui doit la détecter. Parfois, elle existe déjà.
- `%msg:2:$%` garde le message à partir de son deuxième caractère.
- L'alerte dit **que** c'est cassé, le tiroir dit **pourquoi**.
- Les doublons d'après redémarrage faussent les comptages.
- Un sujet, un fichier dans `/etc/rsyslog.d`, un `ruleset`, un `call`.
:::

Le placard est rangé, étiqueté, et le patron est content. Mais posons-nous une question désagréable : peut-on lui **faire confiance** ? Nos messages traversent le réseau en clair. N'importe qui peut en envoyer de faux, au nom de n'importe qui. L'horloge des équipements dérive. Et ces fichiers grossissent sans que personne ne les coupe. Un journal auquel on ne peut pas se fier ne vaut pas grand-chose le jour où l'on en a vraiment besoin. C'est tout l'objet de la partie 4.
