# Partie 4 : Faire confiance {.part}

::: part-intro
Le placard est plein, trié, étiqueté. Mais un journal n'a de valeur que si l'on peut s'y fier. Les machines sont-elles d'accord sur l'heure ? Un message envoyé est-il vraiment arrivé ? Quelqu'un peut-il le lire en chemin, ou en glisser un faux ? Et que se passera-t-il le jour où le disque sera plein ? Cette partie répond à ces quatre questions, l'une après l'autre.
:::

## Mettre les horloges d'accord

Dans l'atelier de la Brûlerie, il y a une pendule au-dessus du torréfacteur et une autre dans la boutique. Depuis toujours, celle de la boutique avance. Tout le monde le sait, tout le monde corrige de tête, et cela ne gêne personne… jusqu'au jour où l'on cherche à savoir si la livraison est arrivée avant ou après la coupure de courant.

Nos huit machines ont chacune leur pendule. Et nous, nous passons notre temps à mettre leurs journaux bout à bout.

### Sept minutes d'avance

Déréglons `SRV-WEB` pour voir. Nous arrêtons d'abord `chrony`, le programme chargé de l'horloge, dont nous reparlerons très vite, puis nous avançons l'heure de sept minutes :

```console
root@srv-web:~# systemctl stop chrony
root@srv-web:~# date -s '+7 minutes'
Mon Jan  4 09:17:45 UTC 2027
```

Racontons maintenant une histoire toute simple, à deux voix. Une minute s'écoule entre chaque message.

```console
root@pc-admin:~# logger -p user.err "on sonne a la porte"
```

```console
root@srv-web:~# logger -p user.err "la porte est ouverte"
```

```console
root@pc-admin:~# logger -p user.err "la porte est refermee"
```

On sonne, la porte s'ouvre, la porte se referme. Demandons à `SRV-LOGS` de nous raconter la scène, dans l'ordre de l'heure écrite :

```console
root@srv-logs:~# grep porte /var/log/alertes.log | sort | cut -d' ' -f 2,5-
2027-01-04T09:11:45+00:00 pc-admin ERR root: on sonne a la porte
2027-01-04T09:13:45+00:00 pc-admin ERR root: la porte est refermee
2027-01-04T09:19:45+00:00 srv-web ERR root: la porte est ouverte
```

On sonne, la porte se referme… puis elle s'ouvre, six minutes plus tard. L'histoire n'a plus aucun sens, et pourtant aucune ligne ne ment sur ce qui s'est passé : c'est seulement l'heure qui est fausse. Imaginez la même confusion au milieu d'une vraie enquête, avec un intrus à la place du visiteur.

Heureusement, nous avions pris une précaution au chapitre 15 : noter **deux** heures dans les alertes.

```console
root@srv-logs:~# grep porte /var/log/alertes.log
ecrit 2027-01-04T09:11:45+00:00 recu 2027-01-04T09:11:45.473933+00:00 pc-admin ERR root: on sonne a la porte
ecrit 2027-01-04T09:19:45+00:00 recu 2027-01-04T09:12:45.475392+00:00 srv-web ERR root: la porte est ouverte
ecrit 2027-01-04T09:13:45+00:00 recu 2027-01-04T09:13:45.476837+00:00 pc-admin ERR root: la porte est refermee
```

La ligne du milieu se trahit : écrite à **09:19:45**, reçue à **09:12:45**. Un message arrivé avant d'avoir été écrit, voilà qui n'existe pas. Quand l'heure d'écriture est en avance sur l'heure de réception, l'horloge de l'expéditeur avance, il n'y a pas d'autre explication.

::: remember
Un retard à l'arrivée peut venir d'une file d'attente. Une **avance**, elle, vient toujours d'une horloge.
:::

### À qui demander l'heure ?

Remettre `SRV-WEB` à l'heure à la main serait facile. Mais une horloge d'ordinateur dérive : quelques secondes par semaine, parfois plus. Il faudrait recommencer sans cesse, sur huit machines.

La solution est la même que dans la vie : on ne règle pas sa montre au hasard, on la règle sur une horloge de confiance. Les machines le font toutes seules, grâce au protocole **NTP** (*Network Time Protocol*). Chacune interroge régulièrement un **serveur de temps**, mesure l'écart, et corrige.

Mais ce serveur, d'où tient-il son heure ? D'un autre serveur, qui la tient lui-même d'un autre, jusqu'à une horloge atomique ou un récepteur GPS. La distance à cette horloge s'appelle la **strate** (*stratum*) :

| Strate | Qui |
| --- | --- |
| 0 | l'horloge atomique elle-même |
| 1 | le serveur branché dessus |
| 2 | celui qui interroge un serveur de strate 1 |
| … | et ainsi de suite, un de plus à chaque étape |
| 16 | « je ne suis pas à l'heure », tout simplement |

Où en est notre collecteur ?

```console
root@srv-logs:~# timedatectl
               Local time: Mon 2027-01-04 09:10:45 UTC
           Universal time: Mon 2027-01-04 09:10:45 UTC
                 RTC time: Mon 2027-01-04 09:10:45
                Time zone: Etc/UTC (UTC, +0000)
System clock synchronized: no
              NTP service: active
          RTC in local TZ: no
```

`System clock synchronized: no`. Le service fonctionne, `active`, mais il ne règle rien du tout. Pourquoi ? Regardons sa configuration, puis demandons-lui des nouvelles avec `chronyc`, la commande qui parle à `chrony` :

```console
root@srv-logs:~# grep ^pool /etc/chrony/chrony.conf
pool 2.debian.pool.ntp.org iburst
root@srv-logs:~# chronyc activity
200 OK
0 sources online
0 sources offline
0 sources doing burst (return to online)
0 sources doing burst (return to offline)
8 sources with unknown address
```

La ligne `pool` donne le nom d'un groupe de serveurs publics, sur Internet, prêts à donner l'heure à qui la demande. `iburst` signifie : « au démarrage, pose plusieurs questions à la suite, pour être à l'heure en quelques secondes ». Seulement voilà, notre laboratoire n'a pas d'accès à Internet, et ce nom ne mène nulle part : `sources with unknown address`, « sources dont l'adresse est inconnue ».

### SRV-LOGS donne l'heure

Sans Internet, qui aura l'heure juste ? Personne. Mais relisez ce qui nous gênait tout à l'heure : ce n'était pas que l'heure fût fausse, c'était que les machines ne fussent **pas d'accord**. Pour mettre des journaux bout à bout, il suffit qu'elles aient toutes la même.

Désignons donc une pendule officielle. `SRV-LOGS` est tout trouvé, puisque toutes les machines lui parlent déjà :

```console
root@srv-logs:~# sed -i 's/^pool /#pool /' /etc/chrony/chrony.conf
root@srv-logs:~# cat >> /etc/chrony/chrony.conf <<'FIN'
local stratum 8
allow 192.168.0.0/16
FIN
root@srv-logs:~# systemctl restart chrony
```

- le `#` devant `pool` transforme la ligne en commentaire : inutile d'interroger ce qui ne répond pas ;
- `local stratum 8` veut dire : « si tu n'as personne à qui demander l'heure, donne la tienne, et annonce la strate 8 » ;
- `allow 192.168.0.0/16` autorise les machines de l'entreprise à poser la question. Sans elle, `chrony` ne répond à personne.

::: question
Pourquoi 8, et pas 1 ? Autant se donner de l'importance !
:::

Justement non. Le jour où quelqu'un branchera un vrai serveur de temps sur le réseau, il annoncera une strate plus petite, 2 ou 3, et les machines le préféreront d'elles-mêmes. Un chiffre élevé est une forme de modestie : « prenez mon heure faute de mieux ».

```console
root@srv-logs:~# chronyc tracking | head -n 2
Reference ID    : 7F7F0101 ()
Stratum         : 8
root@srv-logs:~# ss -lun | grep :123
UNCONN 0      0            0.0.0.0:123        0.0.0.0:*
```

Strate 8, et la porte **123**, celle de NTP, est ouverte en UDP. `7F7F0101` est la façon qu'a `chrony` de dire « ma référence, c'est moi ».

::: info
Dans une entreprise reliée à Internet, on garde la ligne `pool` et l'on ajoute quand même `local stratum 8` : le jour où la liaison tombe, les machines restent d'accord entre elles.
:::

### Les machines Linux

Chez les clients, une seule ligne à changer : à la place du groupe de serveurs publics, le nom de notre collecteur. Commençons par le mauvais élève.

```console
root@srv-web:~# sed -i 's/^pool .*/server srv-logs iburst/' /etc/chrony/chrony.conf
root@srv-web:~# grep ^server /etc/chrony/chrony.conf
server srv-logs iburst
root@srv-web:~# systemctl start chrony
```

Laissons-lui quelques secondes, et demandons-lui qui il écoute :

```console
root@srv-web:~# chronyc sources
MS Name/IP address         Stratum Poll Reach LastRx Last sample
===============================================================================
^* 192.168.50.10                 8   6    37     7    +60ns[   -0ns] +/-   18us
```

Le `^*` en début de ligne est tout ce qui compte. `^` désigne un serveur, `*` celui que la machine a **choisi**. Un `?` à la place de l'étoile voudrait dire « il ne répond pas, ou pas encore ». Suit la strate du serveur, 8, et à la fin de la ligne l'écart mesuré : quelques **milliardièmes** de seconde (`ns`).

::: warning
Un réseau de laboratoire est parfait. Sur un vrai réseau local, attendez-vous plutôt à quelques dizaines ou centaines de **microsecondes** (`us`). C'est encore mille fois mieux que ce dont nous avons besoin.
:::

Et les sept minutes d'avance ?

```console
root@srv-web:~# grep chronyd /var/log/syslog | tail -n 3
Jan  4 09:20:51 srv-web chronyd[156]: Selected source 192.168.50.10 (srv-logs)
Jan  4 09:13:51 srv-web chronyd[156]: System clock wrong by -419.999955 seconds
Jan  4 09:13:51 srv-web chronyd[156]: System clock was stepped by -419.999955 seconds
```

Lisez bien ces trois lignes : elles sont dans l'ordre du fichier, et pourtant l'heure **recule** de sept minutes entre la première et la deuxième. `chrony` a trouvé 420 secondes d'écart, et il a sauté (*stepped*) à la bonne heure. Un `sort` sur ce fichier mélangerait tout.

::: question
Une horloge qui recule, c'est dangereux ! Et si cela arrivait en pleine journée ?
:::

`chrony` y a pensé. Tout tient dans une ligne de son fichier de configuration :

```console
root@srv-web:~# grep makestep /etc/chrony/chrony.conf
makestep 1 3
```

Il n'a le droit de sauter que lors de ses **trois premières** mesures après le démarrage, et seulement si l'écart dépasse **une** seconde. Ensuite, il ne saute plus jamais : il accélère ou ralentit très légèrement l'horloge jusqu'à rattraper l'écart, et l'heure ne recule pas.

Voyons si `SRV-WEB` raconte maintenant les choses au bon moment :

```console
root@srv-web:~# logger -p user.err "la porte grince"
```

```console
root@srv-logs:~# tail -n 1 /var/log/alertes.log
ecrit 2027-01-04T09:14:02+00:00 recu 2027-01-04T09:14:02.477886+00:00 srv-web ERR root: la porte grince
```

Écrite et reçue à la même seconde. Il reste une vieille dette à régler. Au chapitre 6, un message au format RFC 5424 avouait `isSynced="0"`, « mon horloge n'est réglée sur personne ». Et aujourd'hui ?

```console
root@srv-web:~# timedatectl | grep synchronized
System clock synchronized: yes
root@srv-web:~# logger --rfc5424 -s "je suis a l'heure"
<13>1 2027-01-04T09:14:04.477000+00:00 srv-web root - - [timeQuality tzKnown="1" isSynced="1" syncAccuracy="4518"] je suis a l'heure
```

`isSynced="1"` ! La machine annonce même la précision qu'elle garantit, `syncAccuracy`, en microsecondes. Faisons-en profiter `PC-ADMIN` :

```console
root@pc-admin:~# sed -i 's/^pool .*/server srv-logs iburst/' /etc/chrony/chrony.conf
root@pc-admin:~# systemctl restart chrony
```

### Les équipements Cisco

Chez Cisco, une ligne suffit aussi, suivie de `write memory` : sans elle, le réglage disparaîtrait à la première coupure de courant. Sur le commutateur du bureau :

```ios
SW-BUREAU#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-BUREAU(config)#ntp server 192.168.50.10
SW-BUREAU(config)#end
*Jan  4 09:14:04.478: %SYS-5-CONFIG_I: Configured from console by console
SW-BUREAU#write memory
Building configuration...
[OK]
SW-BUREAU#show clock detail
*09:14:04.478 UTC Mon Jan 4 2027
Time source is No time source
```

L'astérisque est toujours là, et `Time source is No time source` le confirme. C'est normal : un équipement Cisco prend son temps. Il pose plusieurs questions, une par minute environ, avant d'accorder sa confiance. Profitons-en pour régler les deux autres :

```ios
SW-SERVEURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-SERVEURS(config)#ntp server 192.168.50.10
SW-SERVEURS(config)#end
*Jan  4 09:14:04.478: %SYS-5-CONFIG_I: Configured from console by console
SW-SERVEURS#write memory
Building configuration...
[OK]
```

```ios
R-MIRABELLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-MIRABELLE(config)#ntp server 192.168.50.10
R-MIRABELLE(config)#end
R-MIRABELLE#write memory
Building configuration...
[OK]
```

Un café, sept minutes de patience, et on revient :

```ios
SW-BUREAU#show clock detail
09:21:04.491 UTC Mon Jan 4 2027
Time source is NTP (192.168.50.10)
SW-BUREAU#show ntp associations
  address         ref clock     st  when poll reach delay offset disp
*~192.168.50.10   192.168.50.10 8   36    64   177   0.0    0.0  64.3
 * sys.peer, # selected, + candidate, - outlyer, x falseticker, ~ configured
```

L'astérisque a disparu de l'horloge. (Celui de la seconde commande n'a rien à voir : `*~` signifie « c'est lui que j'ai choisi, et c'est vous qui me l'avez indiqué ».) Même effet dans les journaux :

```ios
SW-BUREAU#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-BUREAU(config)#end
Jan  4 09:21:04.491: %SYS-5-CONFIG_I: Configured from console by console
SW-BUREAU#show logging | include CONFIG_I
*Jan  4 08:05:00.000: %SYS-5-CONFIG_I: Configured from memory by console
*Jan  4 08:12:34.227: %SYS-5-CONFIG_I: Configured from console by console
*Jan  4 08:12:35.227: %SYS-5-CONFIG_I: Configured from console by console
*Jan  4 08:57:16.432: %SYS-5-CONFIG_I: Configured from console by console
*Jan  4 09:03:08.449: %SYS-5-CONFIG_I: Configured from console by console
*Jan  4 09:08:38.458: %SYS-5-CONFIG_I: Configured from console by console
*Jan  4 09:14:04.478: %SYS-5-CONFIG_I: Configured from console by console
Jan  4 09:21:04.491: %SYS-5-CONFIG_I: Configured from console by console
```

Toutes les anciennes lignes portent l'astérisque, la dernière ne l'a plus. Désormais, son absence est une **garantie** : l'heure de cette ligne vaut celle du collecteur. Et le jour où il reviendra, vous saurez que l'équipement a perdu son serveur de temps.

### Les machines Windows

Windows a lui aussi un service de temps, `W32Time`. C'est lui qui se plaignait, au chapitre 5, de ne pas joindre `time.windows.com`. Sur `SRV-FICHIERS` :

```powershell
PS C:\Users\Administrator> w32tm /query /source
Local CMOS Clock
```

*Local CMOS Clock*, l'horloge de sa propre carte mère. Donnons-lui mieux :

```powershell
PS C:\Users\Administrator> w32tm /config /manualpeerlist:srv-logs /syncfromflags:manual /update
The command completed successfully.
PS C:\Users\Administrator> Restart-Service w32time
```

`/manualpeerlist` est la liste des serveurs à interroger, `/syncfromflags:manual` lui demande de s'en tenir à cette liste, et `/update` prévient le service. La même chose sur `PC-COMPTA`, dans une fenêtre ouverte en administrateur :

```powershell
PS C:\Users\Administrator> w32tm /config /manualpeerlist:srv-logs /syncfromflags:manual /update
The command completed successfully.
PS C:\Users\Administrator> Restart-Service w32time
```

Une minute plus tard, sur `SRV-FICHIERS` :

```powershell
PS C:\Users\Administrator> w32tm /query /source
srv-logs
PS C:\Users\Administrator> w32tm /query /status | Select-String Stratum
Stratum: 9 (secondary reference - syncd by (S)NTP)
```

Strate 9 : une de plus que `SRV-LOGS`. Le compte est bon.

::: info
Dans une entreprise dotée d'un domaine Windows, on ne touche pas aux postes un par un : ils prennent l'heure de leur contrôleur de domaine, et c'est lui seul que l'on règle.
:::

### Le dernier regard

Qui demande l'heure à `SRV-LOGS` ? Il tient la liste :

```console
root@srv-logs:~# chronyc clients
Hostname                      NTP   Drop Int IntL Last     Cmd   Drop Int  Last
===============================================================================
192.168.50.20                  12      0   6   -    41       0      0   -     -
192.168.10.20                  12      0   6   -    24       0      0   -     -
192.168.10.2                    8      0   6   -    32       0      0   -     -
192.168.50.2                    8      0   6   -    32       0      0   -     -
192.168.50.1                    8      0   6   -    32       0      0   -     -
192.168.50.30                   2      0   -   -    60       0      0   -     -
192.168.10.21                   2      0   -   -    60       0      0   -     -
```

Sept clients, sept lignes : les trois équipements Cisco, les deux Linux et les deux Windows. La colonne `Last` donne le nombre de secondes écoulées depuis leur dernière question. Une machine absente de cette liste est une machine dont il ne faut pas croire l'heure.

::: warning
Une heure commune ne suffit pas si chacun l'écrit dans son **fuseau**. Toutes les machines de la Brûlerie sont réglées en temps universel, `UTC`, et nous n'y toucherons pas : pas d'heure d'été, donc pas d'heure qui existe deux fois à l'automne. Si vous devez garder l'heure locale, écrivez toujours le décalage à côté, comme le fait notre modèle `Ligne` avec son `+00:00`.
:::

::: summary
- Une horloge fausse mélange l'**ordre** des événements, sans qu'aucune ligne ne mente.
- Un message reçu **avant** d'avoir été écrit trahit une horloge en avance.
- **NTP** règle les horloges sur un serveur de temps ; la **strate** dit à quelle distance il est de l'horloge de référence.
- Sur le serveur : `local stratum 8` et `allow`. Sur un client Linux : `server srv-logs iburst`. Chez Cisco : `ntp server`. Sous Windows : `w32tm /config`.
- `^*` dans `chronyc sources`, l'astérisque qui disparaît chez Cisco, `isSynced="1"` : trois façons de dire « je suis à l'heure ».
- Tout le monde en **UTC**, et le décalage toujours écrit.
:::

Nos machines sont enfin d'accord sur l'heure. Mais sont-elles sûres d'être **entendues** ? Au chapitre 12, nous avons laissé une question en suspens : TCP nous dit que l'autre machine est là, pas que rsyslog a rangé le message. Il est temps de demander un accusé de réception.
