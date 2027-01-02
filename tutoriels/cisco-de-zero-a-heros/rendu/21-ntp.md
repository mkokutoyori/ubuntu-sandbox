## Quelle heure est-il ? NTP

Mardi, en cherchant ce qu'avait fait Basile, vous avez comparé deux journaux. L'un disait 7 h 40, l'autre 7 h 46. Lequel avait raison ? *Aucun moyen de le savoir.*

Un musée d'automates aurait dû vous mettre la puce à l'oreille : la première chose que l'on fait, le matin, c'est remonter les pendules.

### Des horloges qui divaguent

```ios
R-ORVALLE#show clock detail
*07:46:21.643 UTC Mon Jan 4 2027
Time source is No time source
R-ORVALLE#show ntp status
Clock is unsynchronized, stratum 16, no reference clock
[... 7 lignes omises ...]
```

`No time source` : ce routeur a une horloge, comme un réveil de cuisine, et personne ne l'a jamais vérifiée. L'étoile devant l'heure veut dire exactement cela : *ne me croyez pas trop*. Donnons à un commutateur une heure fausse, pour que la suite serve à quelque chose :

```ios
SW-ACCUEIL#clock set 07:40:00 4 January 2027
SW-ACCUEIL#show clock
*07:40:00.000 UTC Mon Jan 4 2027
```

### Une horloge de référence

**NTP** (*Network Time Protocol*, RFC 5905) organise les horloges en étages, les **strates**. Au sommet, une horloge atomique ou un satellite. Ceux qui la lisent sont en strate 1, ceux qui lisent ceux-là en strate 2, et ainsi de suite. Plus le nombre est petit, plus on est près de la source.

Le serveur du musée donnera l'heure aux équipements. Sous Linux, c'est le travail de **chrony** :

```console
root@srv-musee:~# sed -i 's/^pool /#pool /' /etc/chrony/chrony.conf
root@srv-musee:~# cat >> /etc/chrony/chrony.conf <<'FIN'

allow 10.0.0.0/8
local stratum 8
FIN
root@srv-musee:~# systemctl restart chrony
root@srv-musee:~# chronyc tracking | head -n 3
Reference ID    : 7F7F0101 ()
Stratum         : 8
Ref time (UTC)  : Mon Jan 04 07:46:21 2027
root@srv-musee:~# ss -lun | grep :123
UNCONN 0      0            0.0.0.0:123       0.0.0.0:*
UNCONN 0      0               [::]:123          [::]:*
```

::: info
`local stratum 8` : « même sans source extérieure, continue de donner l'heure, en te présentant modestement ». Dans votre entreprise, votre serveur suivra lui-même deux ou trois serveurs de référence sur Internet. Ici, l'important est que tout le monde soit d'accord **ensemble**.
:::

### Le fuseau, puis la source

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#clock timezone CET 1 0
R-ORVALLE(config)#clock summer-time CEST recurring last Sun Mar 2:00 last Sun Oct 3:00
R-ORVALLE(config)#service timestamps log datetime msec localtime show-timezone
R-ORVALLE(config)#service timestamps debug datetime msec localtime show-timezone
R-ORVALLE(config)#end
*Jan  4 08:46:21.643 CET: %SYS-5-CONFIG_I: Configured from console by console
```

- `clock timezone CET 1 0` : une heure d'avance sur le temps universel ;
- `clock summer-time CEST recurring …` : et une de plus l'été, aux dates européennes ;
- `service timestamps log datetime msec localtime show-timezone` : chaque ligne du journal portera la date, les millièmes, et le fuseau écrit en clair.

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#ntp server 10.1.50.20
R-ORVALLE(config)#end
*Jan  4 08:46:21.643 CET: %SYS-5-CONFIG_I: Configured from console by console
```

Quelques minutes plus tard :

```ios
R-ORVALLE#show ntp associations
  address         ref clock     st  when poll reach delay offset disp
*~10.1.50.20      10.1.50.20    8   24    64   377   0.0   -0.0   1.8
 * sys.peer, # selected, + candidate, - outlyer, x falseticker, ~ configured
R-ORVALLE#show ntp status
Clock is synchronized, stratum 9, reference is 10.1.50.20
nominal freq is 250.0000 Hz, actual freq is 250.0000 Hz, precision is 2**18
ntp uptime is 158100 (1/100 of seconds), resolution is 4001
reference time is EEE5CF0D.B0391A9F (07:55:57.688 UTC Mon Jan 4 2027)
clock offset is -0.0000 msec, root delay is 0.02 msec
root dispersion is 1.79 msec, peer dispersion is 0.90 msec
loopfilter state is 'CTRL' (Normal Controlled Loop), drift is -0.000000000 s/s
system poll interval is 64, last update was 24 sec ago.
R-ORVALLE#show clock detail
08:56:21.690 CET Mon Jan 4 2027
Time source is NTP (10.1.50.20)
```

`*` devant l'adresse : c'est elle qu'on suit. `377` dans la colonne `reach` : les huit dernières questions ont toutes reçu une réponse. Et l'étoile a disparu devant l'heure.

::: question
« Quelques minutes » ? Pour lire l'heure ?
:::

NTP ne *lit* pas l'heure, il la **mesure**. Il pose plusieurs questions, calcule le temps que met la réponse à revenir, et ne tranche que lorsqu'il est sûr de lui. Cette prudence est sa qualité.

### Une heure qu'on ne peut pas falsifier

Qui commande l'heure commande les journaux, et la validité des certificats. Un faux serveur de temps est une attaque discrète et redoutable. On demande donc au serveur de **signer** ses réponses, avec un secret partagé :

```console
root@srv-musee:~# echo '1 MD5 Echappement' >> /etc/chrony/chrony.keys
root@srv-musee:~# grep ^keyfile /etc/chrony/chrony.conf
keyfile /etc/chrony/chrony.keys
root@srv-musee:~# systemctl restart chrony
```

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#ntp authentication-key 1 md5 Echappement
R-ORVALLE(config)#ntp authenticate
R-ORVALLE(config)#ntp trusted-key 1
R-ORVALLE(config)#ntp server 10.1.50.20 key 1
R-ORVALLE(config)#end
Jan  4 08:56:21.690 CET: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-ORVALLE#show ntp associations detail | include configured|authenticated
10.1.50.20 configured, authenticated, our_master, sane, valid, stratum 8
```

`authenticated` : ces réponses viennent bien de lui.

Le commutateur qui retardait :

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#clock timezone CET 1 0
SW-ACCUEIL(config)#clock summer-time CEST recurring last Sun Mar 2:00 last Sun Oct 3:00
SW-ACCUEIL(config)#service timestamps log datetime msec localtime show-timezone
SW-ACCUEIL(config)#service timestamps debug datetime msec localtime show-timezone
SW-ACCUEIL(config)#ntp authentication-key 1 md5 Echappement
SW-ACCUEIL(config)#ntp authenticate
SW-ACCUEIL(config)#ntp trusted-key 1
SW-ACCUEIL(config)#ntp server 10.1.50.20 key 1
SW-ACCUEIL(config)#end
*Jan  4 09:00:00.093 CET: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
SW-ACCUEIL#show clock
09:21:21.807 CET Mon Jan 4 2027
SW-ACCUEIL#show ntp status
Clock is synchronized, stratum 9, reference is 10.1.50.20
[... 7 lignes omises ...]
```

Il est rentré dans le rang. Et vu du serveur :

```console
root@srv-musee:~# chronyc clients
Hostname                      NTP   Drop Int IntL Last     Cmd   Drop Int  Last
===============================================================================
10.1.100.2                     26      0   7   -   116       0      0   -     -
10.1.99.3                      16      0   6   -     4       0      0   -     -
```

::: remember
Même heure partout, même fuseau partout, et fuseau **écrit** dans les journaux. Sans cela, une enquête sur trois équipements est un roman dont on aurait mélangé les pages.
:::

::: error
**`Clock is unsynchronized`, alors que le serveur répond au `ping`.** Laissez passer dix minutes. Puis vérifiez : le port UDP 123 est-il filtré ? la clé est-elle la même des deux côtés ? l'écart est-il énorme (plus d'un quart d'heure environ) ? NTP refuse de croire à un tel saut : réglez d'abord l'horloge à la main, avec `clock set`.
:::

### Exercice

Mettez à l'heure `SW-COEUR`, `SW-ATELIER` et `R-SECOURS`, avec authentification.

::: info
**Correction.**

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#clock timezone CET 1 0
SW-COEUR(config)#clock summer-time CEST recurring last Sun Mar 2:00 last Sun Oct 3:00
SW-COEUR(config)#service timestamps log datetime msec localtime show-timezone
SW-COEUR(config)#service timestamps debug datetime msec localtime show-timezone
SW-COEUR(config)#ntp authentication-key 1 md5 Echappement
SW-COEUR(config)#ntp authenticate
SW-COEUR(config)#ntp trusted-key 1
SW-COEUR(config)#ntp server 10.1.50.20 key 1
SW-COEUR(config)#end
*Jan  4 09:21:21.807 CET: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#clock timezone CET 1 0
SW-ATELIER(config)#clock summer-time CEST recurring last Sun Mar 2:00 last Sun Oct 3:00
SW-ATELIER(config)#service timestamps log datetime msec localtime show-timezone
SW-ATELIER(config)#service timestamps debug datetime msec localtime show-timezone
SW-ATELIER(config)#ntp authentication-key 1 md5 Echappement
SW-ATELIER(config)#ntp authenticate
SW-ATELIER(config)#ntp trusted-key 1
SW-ATELIER(config)#ntp server 10.1.50.20 key 1
SW-ATELIER(config)#end
*Jan  4 09:21:21.807 CET: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#clock timezone CET 1 0
R-SECOURS(config)#clock summer-time CEST recurring last Sun Mar 2:00 last Sun Oct 3:00
R-SECOURS(config)#service timestamps log datetime msec localtime show-timezone
R-SECOURS(config)#service timestamps debug datetime msec localtime show-timezone
R-SECOURS(config)#ntp authentication-key 1 md5 Echappement
R-SECOURS(config)#ntp authenticate
R-SECOURS(config)#ntp trusted-key 1
R-SECOURS(config)#ntp server 10.1.50.20 key 1
R-SECOURS(config)#end
*Jan  4 09:21:21.807 CET: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
SW-COEUR#show ntp status
Clock is synchronized, stratum 9, reference is 10.1.50.20
nominal freq is 250.0000 Hz, actual freq is 250.0000 Hz, precision is 2**18
ntp uptime is 313500 (1/100 of seconds), resolution is 4001
reference time is EEE5D881.E126D0E5 (08:36:17.879 UTC Mon Jan 4 2027)
clock offset is -0.0005 msec, root delay is 0.02 msec
root dispersion is 4.47 msec, peer dispersion is 2.24 msec
loopfilter state is 'CTRL' (Normal Controlled Loop), drift is -0.000000008 s/s
system poll interval is 64, last update was 4 sec ago.
SW-COEUR#show clock
09:36:21.879 CET Mon Jan 4 2027
```
:::

### En résumé

- Une heure sans source n'est qu'une opinion ; l'étoile devant l'heure le rappelle.
- NTP mesure, compare et ajuste : il lui faut quelques minutes.
- Fuseau et horodatage complets : `clock timezone`, `service timestamps log datetime msec localtime show-timezone`.
- `ntp authenticate` et une clé, pour ne pas croire n'importe qui.
- On vérifie avec `show ntp status` : `synchronized`.
