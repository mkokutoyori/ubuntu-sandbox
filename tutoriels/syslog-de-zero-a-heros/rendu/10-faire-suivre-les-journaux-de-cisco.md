## Faire suivre les journaux de Cisco

`SRV-LOGS` reçoit maintenant les journaux de nos trois machines Linux. Restent les équipements réseau : le routeur `R-MIRABELLE` et les deux commutateurs, `SW-BUREAU` et `SW-SERVEURS`. Ce sont pourtant eux qui voient passer tout le trafic de la Brûlerie, et leurs messages sont précieux : un câble débranché, une interface qui tombe, une configuration modifiée en pleine nuit...

Pas de rsyslog sur un équipement Cisco. Mais vous connaissez déjà l'outil qui va faire le travail : au chapitre 4, `show logging` nous a montré quatre destinations pour les messages d'IOS, et la dernière, `Trap`, est justement celle qui les envoie à un serveur syslog. Il ne lui manque qu'une chose : l'adresse de ce serveur.

### Le compteur de la destination Trap

Commençons par regarder où en est cette destination sur le routeur. La session que nous avions ouverte au chapitre 4 est toujours là, en mode privilégié :

```ios
R-MIRABELLE#show logging | include Trap
    Trap logging: level informational, 11 message lines logged
```

La destination `Trap` laisse passer les messages jusqu'au niveau `informational` (6), et elle les compte depuis le démarrage du routeur, même sans serveur à qui les envoyer : ce sont ceux qu'elle **aurait** envoyés. Notez ce nombre, il va nous resservir dans un instant.

### Un serveur pour le routeur : logging host

La commande qui donne un serveur à la destination `Trap` s'appelle `logging host`, suivie de l'adresse du serveur. Nous donnons l'adresse IP de `SRV-LOGS`, et non son nom : un équipement réseau doit pouvoir envoyer ses journaux même quand la résolution de noms est en panne, et c'est justement dans ces moments-là qu'on en a le plus besoin.

Avant de taper la commande, posons un micro sur le câble de `SRV-LOGS`, comme aux chapitres précédents. Nous ne voulons que le premier paquet du routeur : `-c 1` arrête la capture après un paquet, et le filtre `udp port 514 and host 192.168.50.1` ne retient que les datagrammes syslog qui viennent du routeur (ou qui vont vers lui). La capture tourne en arrière-plan et s'écrit dans un fichier :

```console
root@srv-logs:~# tcpdump -n -A -c 1 -i eth0 udp port 514 and host 192.168.50.1 > /tmp/routeur.txt 2>/dev/null &
[1] 121
```

À vous de jouer, sur `R-MIRABELLE` :

```ios
R-MIRABELLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-MIRABELLE(config)#logging host 192.168.50.10
R-MIRABELLE(config)#end
R-MIRABELLE#show logging | include Trap|Logging to|lines logged
    Trap logging: level informational, 12 message lines logged
        Logging to 192.168.50.10  (udp port 514, audit disabled,
              1 message lines logged,
```

Trois choses ont changé dans `show logging` :

- le compteur de la destination `Trap` a gagné un message : le `end` qui a quitté la configuration en a produit un, le fameux `%SYS-5-CONFIG_I` ;
- une nouvelle ligne, `Logging to 192.168.50.10`, annonce le serveur, et le transport utilisé : **UDP, port 514**. La documentation de Cisco le confirme, quand on ne précise rien, IOS envoie en UDP vers le port standard, 514 ;
- ce serveur a son propre compteur, qui a déjà un message à son actif : ce même `CONFIG_I`, le premier message de `R-MIRABELLE` à partir pour `SRV-LOGS`.

### Le message du routeur à la loupe

Allons voir ce que le micro a entendu, et ce que `SRV-LOGS` en a fait :

```console
root@srv-logs:~# cat /tmp/routeur.txt
08:12:30.226760 IP 192.168.50.1.49153 > 192.168.50.10.514: SYSLOG local7.notice, length: 99
E....#@.@.]...2...2
.....k..<189>12: 000002: *Jan  4 2027 08:12:30.226 UTC: %SYS-5-CONFIG_I: Configured from console by console
[1]+  Done                    tcpdump -n -A -c 1 -i eth0 udp port 514 and host 192.168.50.1 > /tmp/routeur.txt 2>/dev/null
root@srv-logs:~# grep _gateway /var/log/syslog
Jan  4 08:12:30 _gateway 12: 000002: *Jan  4 2027 08:12:30.226 UTC: %SYS-5-CONFIG_I: Configured from console by console
```

Le message a bien traversé le réseau : un datagramme UDP parti de `192.168.50.1`, l'adresse du routeur sur le réseau des serveurs, vers le port 514 de `SRV-LOGS`. Et `tcpdump` a décodé son PRI : `local7.notice`. C'est la catégorie `local7` que je vous avais annoncée au chapitre 6, la catégorie par défaut des équipements Cisco, avec la gravité `notice` (5) du `CONFIG_I`. Le calcul donne 23 × 8 + 5 = 189, et c'est bien `<189>` qui ouvre le message.

Découpons le reste, après les en-têtes illisibles :

| Champ | Valeur | Sens |
|---|---|---|
| PRI | `<189>` | `local7` (23) × 8 + `notice` (5) = 189 |
| Compteur | `12:` | le numéro de ce message parmi ceux de la destination `Trap` |
| Numéro de séquence | `000002:` | le numéro que nous avons activé au chapitre 4 avec `service sequence-numbers` |
| Horodatage | `*Jan  4 2027 …` | la date complète, avec l'année et le fuseau, réglée au chapitre 4 ; l'astérisque est toujours là |
| Message | `%SYS-5-CONFIG_I: …` | le message lui-même, tel que vous le connaissez |

Le premier nombre, `12`, est le même que celui de la ligne `Trap logging` : 12 messages comptés. Ce n'est pas une coïncidence. La documentation de Cisco l'appelle le *syslog message counter*, « un compteur des lignes de messages syslog envoyées », activé par défaut. Chaque message qui part vers un serveur porte donc son propre numéro, compté par la destination `Trap`.

::: question
Mais... où est le nom de la machine ?
:::

Nulle part ! Comparez avec le message de `SRV-WEB` au chapitre précédent : PRI, horodatage, **nom de la machine**, étiquette, texte. Ici, juste après le PRI, vient un nombre ; l'horodatage n'arrive qu'en troisième position, et le nom de la machine manque. Ce n'est ni le format de la RFC 3164, ni celui de la RFC 5424. C'est un format propre à Cisco. Souvenez-vous du chapitre 6 : syslog est né sans norme, et chacun l'a implanté à sa façon. Cisco est l'un de ces « chacun ».

Voyez maintenant la ligne que `SRV-LOGS` a écrite dans `/var/log/syslog`. rsyslog a fait de son mieux avec ce message qu'il ne comprend pas tout à fait. Il l'a lu comme un message au format BSD :

- il n'a pas trouvé d'horodatage juste après le PRI : il a donc pris l'heure de **réception** ;
- il n'a pas trouvé de nom de machine : il a mis à la place un nom qu'il a trouvé pour l'**adresse de l'expéditeur** du datagramme, et ce nom est... `_gateway` ;
- et il a pris le premier mot venu pour l'étiquette du programme : `12:`, notre compteur !

::: question
`_gateway` ? Aucune de nos machines ne s'appelle comme ça !
:::

C'est vrai. Pour mettre un nom sur `192.168.50.1`, rsyslog a interrogé le résolveur de la machine, `systemd-resolved`. L'annuaire de la brûlerie ne connaît pas de nom pour cette adresse, mais `systemd-resolved`, lui, sait une chose : c'est l'adresse de la **passerelle par défaut** de `SRV-LOGS`. Il répond alors par un nom qu'il réserve à cet usage, `_gateway` (« passerelle »). Vous rencontrerez ce nom sur n'importe quel Ubuntu récent, dans les journaux comme dans la sortie de `traceroute`.

Le message est arrivé, c'est l'essentiel. Mais il est mal rangé : une étiquette qui change à chaque message, une date en double, et un surnom passe-partout en guise de nom. Nous allons arranger tout cela.

### Provoquer un événement

Avant cela, vérifions que les messages du routeur partent bien tout seuls. Faisons-lui produire un vrai événement, avec la manipulation du chapitre 4 : allumer puis éteindre l'interface `GigabitEthernet0/2`, celle qui n'est reliée à rien.

```ios
R-MIRABELLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-MIRABELLE(config)#interface GigabitEthernet0/2
R-MIRABELLE(config-if)#no shutdown
000003: *Jan  4 2027 08:12:31.226 UTC: %LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down
R-MIRABELLE(config-if)#shutdown
R-MIRABELLE(config-if)#end
```

La console n'affiche que le `LINK-3-UPDOWN` : depuis le chapitre 4, elle ne montre plus que les avertissements et ce qui est plus grave. Mais chaque destination a son propre seuil, et celui de la destination `Trap` est `informational`. Regardons les trois dernières lignes venues du routeur :

```console
root@srv-logs:~# grep _gateway /var/log/syslog | tail -n 3
Jan  4 08:12:31 _gateway 13: 000003: *Jan  4 2027 08:12:31.226 UTC: %LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down
Jan  4 08:12:31 _gateway 14: 000004: *Jan  4 2027 08:12:31.226 UTC: %LINK-5-CHANGED: Interface GigabitEthernet0/2, changed state to administratively down
Jan  4 08:12:31 _gateway 15: 000005: *Jan  4 2027 08:12:31.226 UTC: %SYS-5-CONFIG_I: Configured from console by console
```

Les trois messages sont arrivés : la tentative d'allumer l'interface, son extinction, et la configuration modifiée. Leurs compteurs se suivent, sans trou.

### Signer ses messages : logging origin-id

Premier défaut à corriger : le message ne dit pas qui l'envoie. Pour l'instant, `SRV-LOGS` s'en sort avec l'adresse du routeur et le surnom `_gateway`. Mais ce surnom ne vaut que pour lui : vue d'un autre réseau, la passerelle est une autre adresse, voire une autre machine. Qui se souviendra, dans six mois, que ce `_gateway`-là est `R-MIRABELLE` ?

La commande `logging origin-id` demande au routeur d'ajouter une **origine** au début de chaque message envoyé vers un serveur. La documentation propose quatre choix : le nom de l'équipement (`hostname`), l'adresse IPv4 (`ip`) ou IPv6 (`ipv6`) de l'interface de sortie, ou un texte libre (`string`). Nous voulons le nom :

```ios
R-MIRABELLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-MIRABELLE(config)#logging origin-id hostname
R-MIRABELLE(config)#end
R-MIRABELLE#show running-config | include origin-id
logging origin-id hostname
```

```console
root@srv-logs:~# tail -n 1 /var/log/syslog
Jan  4 08:12:32 _gateway 16: R-MIRABELLE: 000006: *Jan  4 2027 08:12:32.226 UTC: %SYS-5-CONFIG_I: Configured from console by console
```

Le nom `R-MIRABELLE` est maintenant **dans** le message, juste après le compteur. Remarquez qu'il n'apparaît que dans les messages envoyés au serveur : la documentation précise que l'origine n'est jamais ajoutée aux destinations locales (console, moniteur, tampon), où elle ne servirait à rien.

En revanche, rsyslog continue d'écrire `_gateway` dans la colonne de la machine. Il ne sait toujours pas lire ce format, et il ne devine pas que le mot qui suit le compteur est un nom de machine. Patience.

### Choisir la gravité : logging trap

Le seuil de la destination `Trap` se règle avec `logging trap`, exactement comme celui de la console avec `logging console`. Pour voir son effet, réglons-le sur `warnings` (4), puis refaisons notre manipulation de l'interface :

```ios
R-MIRABELLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-MIRABELLE(config)#logging trap warnings
R-MIRABELLE(config)#interface GigabitEthernet0/2
R-MIRABELLE(config-if)#no shutdown
000007: *Jan  4 2027 08:12:33.227 UTC: %LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down
R-MIRABELLE(config-if)#shutdown
R-MIRABELLE(config-if)#end
R-MIRABELLE#show logging | include Trap
    Trap logging: level warnings, 17 message lines logged
```

```console
root@srv-logs:~# grep R-MIRABELLE /var/log/syslog | tail -n 2
Jan  4 08:12:32 _gateway 16: R-MIRABELLE: 000006: *Jan  4 2027 08:12:32.226 UTC: %SYS-5-CONFIG_I: Configured from console by console
Jan  4 08:12:33 _gateway 17: R-MIRABELLE: 000007: *Jan  4 2027 08:12:33.227 UTC: %LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down
```

Des trois messages de l'interface, un seul est arrivé : le `LINK-3-UPDOWN`, de gravité 3, assez grave pour passer le nouveau seuil. Le `LINK-5-CHANGED` et le `CONFIG_I`, de gravité 5, sont restés dans le tampon du routeur. Et regardez le compteur : il est passé directement au numéro suivant, sans trou. Normal, il ne compte que les messages qui **partent** vers le serveur.

Ce réglage était pour l'exemple. Revenons au seuil par défaut, `informational`, avec la forme `no` de la commande, qui annule un réglage :

```ios
R-MIRABELLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-MIRABELLE(config)#no logging trap
R-MIRABELLE(config)#end
R-MIRABELLE#show logging | include Trap
    Trap logging: level informational, 18 message lines logged
```

::: info
Pourquoi pas `debugging`, pour tout recevoir ? Parce que le débogage d'un routeur peut produire des milliers de messages par seconde. Envoyés sur le réseau, ils encombreraient les liens que le routeur est justement chargé de faire fonctionner, et ils noieraient les messages importants dans le journal. Le seuil `informational` est un bon compromis : on garde tout, sauf le débogage.
:::

### Au tour des commutateurs

Les deux commutateurs parlent IOS, eux aussi : les mêmes commandes leur conviennent. Leurs sessions sont restées ouvertes depuis les chapitres 4 et 7. Commençons par `SW-BUREAU` :

```ios
SW-BUREAU#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-BUREAU(config)#logging host 192.168.50.10
SW-BUREAU(config)#logging origin-id hostname
SW-BUREAU(config)#end
*Jan  4 08:12:34.227: %SYS-5-CONFIG_I: Configured from console by console
```

Puis `SW-SERVEURS` :

```ios
SW-SERVEURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-SERVEURS(config)#logging host 192.168.50.10
SW-SERVEURS(config)#logging origin-id hostname
SW-SERVEURS(config)#end
*Jan  4 08:12:34.227: %SYS-5-CONFIG_I: Configured from console by console
```

Leur console, à eux, n'a pas été calmée : elle affiche encore le `CONFIG_I`. Voyons ce qui est arrivé sur `SRV-LOGS`, et faisons le compte des lignes par machine, comme au chapitre précédent :

```console
root@srv-logs:~# grep -E 'SW-(BUREAU|SERVEURS):' /var/log/syslog
Jan  4 08:12:34 192.168.10.2 15: SW-BUREAU: *Jan  4 08:12:34.227: %SYS-5-CONFIG_I: Configured from console by console
Jan  4 08:12:34 192.168.50.2 18: SW-SERVEURS: *Jan  4 08:12:34.227: %SYS-5-CONFIG_I: Configured from console by console
root@srv-logs:~# awk '{print $4}' /var/log/syslog | sort | uniq -c
      1 192.168.10.2
      1 192.168.50.2
      7 _gateway
     10 pc-admin
    114 srv-logs
     37 srv-web
```

Chaque commutateur a envoyé son message, avec son nom en origine. Deux différences avec le routeur, qui ne doivent pas vous étonner : pas d'année, pas de fuseau horaire, et pas de numéro de séquence. Ces réglages-là, nous ne les avons faits que sur le routeur, au chapitre 4. Notez aussi que chaque équipement a son propre compteur.

`SW-BUREAU`, lui, n'est pas sur le réseau des serveurs : son message est parti de `192.168.10.2`, a traversé `R-MIRABELLE`, et a été routé jusqu'à `SRV-LOGS`. Le décompte final montre le chemin parcouru : `SRV-LOGS` reçoit maintenant les journaux de six machines. Trois s'appellent par leur nom, les machines Linux. Les trois équipements Cisco, eux, n'ont pas cette chance : deux sont réduits à leur adresse IP, et le routeur à son surnom de passerelle. Il est temps d'apprendre à rsyslog à les lire correctement.

### Un analyseur pour Cisco : pmciscoios

Quand un message arrive, rsyslog le fait lire par un **analyseur** (*parser*), un module qui le découpe en morceaux : la date, la machine, l'étiquette, le texte. Par défaut, il en essaie deux, dans l'ordre : celui de la RFC 5424, puis celui de la RFC 3164. Nous l'avons vu, ce dernier accepte le message de Cisco, mais il le découpe de travers.

rsyslog fournit un troisième analyseur, fait exprès pour ce format : **pmciscoios** (*parser module Cisco IOS*). Sa documentation commence par cet aveu : le format de Cisco est si différent du format syslog des RFC que la chaîne d'analyseurs par défaut ne sait pas le traiter.

Ce module ne s'utilise pas n'importe comment. Il ne sait lire **que** des messages de Cisco : il est hors de question de le placer devant les messages de nos machines Linux. On lui réserve donc un port d'écoute à lui, comme le recommandent les exemples de la documentation : le port 10514. Et les messages reçus sur ce port seront traités par un **jeu de règles** à part, un *ruleset*, qui ne s'occupe que d'eux. Voici la configuration complète :

```
module(load="pmciscoios")
parser(name="cisco.origine" type="pmciscoios" present.origin="on")
input(type="imudp" port="10514" ruleset="cisco")
ruleset(name="cisco" parser="cisco.origine") {
    action(type="omfile" file="/var/log/cisco.log")
}
```

Lisons-la ligne par ligne :

| Ligne | Rôle |
|---|---|
| `module(load="pmciscoios")` | charge le module d'analyse de Cisco |
| `parser(name="cisco.origine" …)` | crée un analyseur `pmciscoios` nommé `cisco.origine` ; `present.origin="on"` lui dit que nos messages portent une origine |
| `input(type="imudp" port="10514" ruleset="cisco")` | ouvre un nouveau port UDP, 10514, et confie ce qu'il reçoit au jeu de règles `cisco` |
| `ruleset(name="cisco" parser="cisco.origine") {` | le jeu de règles `cisco`, dont les messages sont lus par notre analyseur |
| `action(type="omfile" file="/var/log/cisco.log")` | sa seule règle : écrire chaque message dans `/var/log/cisco.log` |

::: question
Pourquoi faut-il dire à l'analyseur que l'origine est présente ? Il ne peut pas le voir tout seul ?
:::

Non, et sa documentation l'explique : dans le format de Cisco, rien ne distingue de façon sûre une origine d'un autre champ, du moins pas sans un coût important à chaque message. C'est donc à vous de le lui dire. Un analyseur avec `present.origin="on"` range le mot qui suit le compteur dans la colonne de la machine ; c'est exactement ce que nous voulions.

Les règles du jeu `cisco` sont enfermées entre ses accolades : les messages qui arrivent sur le port 10514 ne passent **que** par elles. Ils n'iront donc pas dans `/var/log/syslog`, et c'est voulu : les journaux du réseau auront leur propre fichier.

Écrivons tout cela dans un nouveau fichier de `/etc/rsyslog.d`, vérifions, redémarrons, et cherchons le nouveau port :

```console
root@srv-logs:~# cat > /etc/rsyslog.d/30-cisco.conf <<'FIN'
module(load="pmciscoios")
parser(name="cisco.origine" type="pmciscoios" present.origin="on")
input(type="imudp" port="10514" ruleset="cisco")
ruleset(name="cisco" parser="cisco.origine") {
    action(type="omfile" file="/var/log/cisco.log")
}
FIN
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
root@srv-logs:~# ss -ulnp | grep 10514
UNCONN 0      0            0.0.0.0:10514      0.0.0.0:*    users:(("rsyslogd",pid=136,fd=8))
UNCONN 0      0               [::]:10514         [::]:*    users:(("rsyslogd",pid=136,fd=9))
```

`rsyslogd` écoute maintenant sur deux ports UDP : le 514 pour tout le monde, le 10514 pour Cisco.

### Changer de port

Il faut maintenant dire aux équipements d'envoyer vers ce nouveau port. La commande `logging host` accepte pour cela la précision `transport udp port`. Mais d'abord, retirons l'ancienne destination avec `no logging host` : la documentation précise que cette forme coupe **tout** envoi vers la machine indiquée. Puis déclarons-la de nouveau, avec le bon port. Sur `SW-BUREAU`, vérifions le résultat :

```ios
SW-BUREAU#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-BUREAU(config)#no logging host 192.168.50.10
SW-BUREAU(config)#logging host 192.168.50.10 transport udp port 10514
SW-BUREAU(config)#end
*Jan  4 08:12:35.227: %SYS-5-CONFIG_I: Configured from console by console
SW-BUREAU#show logging | include Logging to
        Logging to 192.168.50.10  (udp port 10514, audit disabled,
```

Le transport annoncé est maintenant `udp port 10514`. Même chose sur `SW-SERVEURS` :

```ios
SW-SERVEURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-SERVEURS(config)#no logging host 192.168.50.10
SW-SERVEURS(config)#logging host 192.168.50.10 transport udp port 10514
SW-SERVEURS(config)#end
*Jan  4 08:12:35.227: %SYS-5-CONFIG_I: Configured from console by console
```

Et sur `SRV-LOGS`, ouvrons le nouveau fichier :

```console
root@srv-logs:~# cat /var/log/cisco.log
Jan  4 08:12:35 SW-BUREAU %SYS-5-CONFIG_I: Configured from console by console
Jan  4 08:12:35 SW-SERVEURS %SYS-5-CONFIG_I: Configured from console by console
```

Comparez avec les lignes de tout à l'heure ! Le nom de la machine est à sa place, l'étiquette est le mnémonique du message, `%SYS-5-CONFIG_I:`, et le compteur a disparu : l'analyseur l'a lu pour le sauter, sans le garder. Quant à l'heure, c'est celle que le commutateur a écrite dans son message, et plus celle de la réception ; l'astérisque a été ignoré au passage. Ces lignes-là ressemblent enfin à celles d'une machine Linux.

### Le message qui disparaît

Au tour du routeur, avec les mêmes commandes :

```ios
R-MIRABELLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-MIRABELLE(config)#no logging host 192.168.50.10
R-MIRABELLE(config)#logging host 192.168.50.10 transport udp port 10514
R-MIRABELLE(config)#end
R-MIRABELLE#show logging | include Logging to
        Logging to 192.168.50.10  (udp port 10514, audit disabled,
```

Le `end` a produit son `CONFIG_I`, qui est parti vers le port 10514. Allons le chercher :

```console
root@srv-logs:~# cat /var/log/cisco.log
Jan  4 08:12:35 SW-BUREAU %SYS-5-CONFIG_I: Configured from console by console
Jan  4 08:12:35 SW-SERVEURS %SYS-5-CONFIG_I: Configured from console by console
root@srv-logs:~# grep 'any parser' /var/log/syslog
Jan  4 08:12:36 srv-logs rsyslogd: Error: one message could not be processed by any parser, message is being discarded (start of raw msg: '<189>19: R-MIRABELLE: 000011: *Jan  4 2027 08:12:36.227 UTC:') [v8.2610.0 try https://www.rsyslog.com/e/2160 ]
```

Le fichier `cisco.log` ne contient que les deux lignes des commutateurs. Le message du routeur n'y est pas ! Heureusement, rsyslog ne l'a pas jeté en silence : il l'a signalé dans son propre journal, et le `grep` sur `any parser` nous a mis dessus. Le message n'a pu être traité par **aucun analyseur** (*could not be processed by any parser*), et il a été abandonné (*is being discarded*). rsyslog nous en montre même le début, et c'est là qu'est la clé :

```
<189>19: R-MIRABELLE: 000011: *Jan  4 2027 …
```

Vous voyez la différence avec les commutateurs ? Après l'origine, `pmciscoios` attend la date. Or le routeur y place d'abord son **numéro de séquence**, `000011:`, que nous avons activé au chapitre 4. L'analyseur ne sait pas quoi en faire : ce n'est pas une date, il abandonne. Et comme il est le seul analyseur de ce jeu de règles, personne d'autre n'essaie de lire le message.

::: warning
Retenez cette leçon : un analyseur qui ne reconnaît pas un message ne le corrige pas, il le **refuse**. Avec un seul analyseur dans la chaîne, un message mal formé est perdu, avec pour seule trace une ligne d'erreur dans le journal de rsyslog. Après chaque changement de format, sur un émetteur comme sur le collecteur, vérifiez que les messages arrivent bien.
:::

### Un filet de sécurité

Une première parade consiste à donner au jeu de règles une **liste** d'analyseurs, entre crochets : rsyslog les essaie dans l'ordre, et le premier qui accepte le message l'emporte. Plaçons derrière le nôtre l'analyseur de la RFC 3164, celui de tout à l'heure, qui accepte à peu près n'importe quoi. Son nom est `rsyslog.rfc3164` :

```console
root@srv-logs:~# cat > /etc/rsyslog.d/30-cisco.conf <<'FIN'
module(load="pmciscoios")
parser(name="cisco.origine" type="pmciscoios" present.origin="on")
input(type="imudp" port="10514" ruleset="cisco")
ruleset(name="cisco" parser=["cisco.origine", "rsyslog.rfc3164"]) {
    action(type="omfile" file="/var/log/cisco.log")
}
FIN
root@srv-logs:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-logs:~# systemctl restart rsyslog
```

Le routeur, de son côté, n'a rien à changer. Il suffit de lui faire produire un message, en entrant et en sortant du mode de configuration :

```ios
R-MIRABELLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-MIRABELLE(config)#end
```

```console
root@srv-logs:~# tail -n 1 /var/log/cisco.log
Jan  4 08:12:37 _gateway 20: R-MIRABELLE: 000012: *Jan  4 2027 08:12:37.227 UTC: %SYS-5-CONFIG_I: Configured from console by console
```

Le message n'est plus perdu, il est dans `cisco.log`... mais vous reconnaissez ce découpage : c'est celui du début du chapitre, avec `_gateway` en guise de nom et le compteur en guise d'étiquette. Le filet a rattrapé le message, sans pouvoir le lire correctement. C'est mieux que rien, et il mérite de rester en place : le jour où un équipement enverra un format inattendu, son message sera mal rangé, mais il sera là.

### Renoncer au numéro de séquence

La vraie solution est du côté du routeur : il faut qu'il envoie le format que `pmciscoios` sait lire. Retirons donc le numéro de séquence, avec la forme `no` de la commande du chapitre 4 :

```ios
R-MIRABELLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-MIRABELLE(config)#no service sequence-numbers
R-MIRABELLE(config)#end
R-MIRABELLE#show running-config | include ^service
service timestamps debug datetime msec
service timestamps log datetime msec localtime show-timezone year
```

```console
root@srv-logs:~# tail -n 1 /var/log/cisco.log
Jan  4 08:12:38 R-MIRABELLE %SYS-5-CONFIG_I: Configured from console by console
```

Cette fois, la ligne du routeur est parfaite : son nom, l'heure de son message, son mnémonique.

::: question
Mais au chapitre 4, vous nous aviez dit que ce numéro servirait à repérer les messages perdus en route !
:::

C'est vrai, et c'est bien dommage de s'en priver. Mais il nous reste un moyen, et vous l'avez sous les yeux depuis le début du chapitre : les compteurs de `show logging`. Le routeur compte les messages qu'il envoie à chaque serveur. Le collecteur, lui, peut compter ceux qu'il a reçus. Si les deux nombres diffèrent, des messages se sont perdus en route. Essayons, après avoir enregistré la configuration de nos trois équipements :

```ios
R-MIRABELLE#write memory
Building configuration...
[OK]
```

```ios
SW-BUREAU#write memory
Building configuration...
[OK]
```

```ios
SW-SERVEURS#write memory
Building configuration...
[OK]
```

Voici le compteur du routeur pour `SRV-LOGS`, depuis que nous l'avons déclaré sur le port 10514 :

```ios
R-MIRABELLE#show logging | include Logging to|lines logged
    Trap logging: level informational, 21 message lines logged
        Logging to 192.168.50.10  (udp port 10514, audit disabled,
              3 message lines logged,
```

Trois messages envoyés. Et du côté de `SRV-LOGS` ?

```console
root@srv-logs:~# grep -c R-MIRABELLE /var/log/cisco.log
2
root@srv-logs:~# awk '{print $4}' /var/log/cisco.log | sort | uniq -c
      1 R-MIRABELLE
      1 SW-BUREAU
      1 SW-SERVEURS
      1 _gateway
```

Deux lignes seulement pour le routeur (le `grep -c` compte aussi celle qui a été mal découpée, puisque le nom `R-MIRABELLE` figure dans son texte). Il en manque une : c'est le message abandonné tout à l'heure, faute d'analyseur. Les compteurs l'ont repéré, sans numéro de séquence.

::: info
Et TCP ? IOS sait envoyer ses journaux en TCP, avec `logging host … transport tcp`, vers le port 601 par défaut. Mais un message envoyé en TCP doit être **délimité**, puisque la connexion transporte un flot continu d'octets : le collecteur doit savoir où finit un message et où commence le suivant. La documentation de rsyslog signale qu'IOS n'utilise aucune délimitation, et que le réglage qu'elle prévoit pour les délimiteurs inhabituels ne peut rien y faire. Nous resterons donc en UDP pour les équipements Cisco.
:::

Un dernier coup d'œil à la configuration du routeur résume ce chapitre :

```ios
R-MIRABELLE#show running-config | include ^logging|^service
service timestamps debug datetime msec
service timestamps log datetime msec localtime show-timezone year
logging buffered 16384 informational
logging console warnings
logging origin-id hostname
logging host 192.168.50.10 transport udp port 10514
```

`logging origin-id hostname` et `logging host 192.168.50.10 transport udp port 10514` ont rejoint les réglages du chapitre 4. Ni `logging trap`, revenu à sa valeur par défaut, ni `service sequence-numbers` n'apparaissent plus.

::: summary
- Un équipement Cisco envoie ses journaux à un serveur grâce à la destination **`Trap`**. On lui donne un serveur avec **`logging host <adresse>`** : UDP, port 514, par défaut. Son seuil se règle avec **`logging trap`** (`informational` par défaut).
- Les messages partent en catégorie **`local7`**. Leur format est propre à Cisco : PRI, **compteur** des messages envoyés, éventuellement numéro de séquence, horodatage, puis le message `%FACILITY-GRAVITÉ-MNÉMONIQUE`. **Pas de nom de machine** par défaut.
- **`logging origin-id hostname`** ajoute le nom de l'équipement au début des messages envoyés aux serveurs, et seulement à ceux-là.
- L'analyseur RFC 3164 de rsyslog accepte ces messages, mais il les découpe de travers : l'adresse IP (ou `_gateway`, si l'expéditeur est la passerelle par défaut) au lieu du nom, le compteur au lieu de l'étiquette.
- L'analyseur **pmciscoios** lit le format de Cisco. On lui réserve un port (10514) et un **jeu de règles** : `parser(… type="pmciscoios" present.origin="on")`, `input(… ruleset="cisco")`, `ruleset(name="cisco" parser=…)`.
- Un message qu'aucun analyseur ne reconnaît est **abandonné**, et rsyslog le signale dans son journal (*could not be processed by any parser*). Une liste d'analyseurs, avec `rsyslog.rfc3164` en dernier, sert de filet de sécurité.
- `pmciscoios` n'accepte pas le numéro de séquence de `service sequence-numbers`. Pour repérer les pertes, on compare le compteur de `show logging` au nombre de lignes reçues par le collecteur.
:::
