## Se souvenir : les journaux

« Et si je ne l'avais pas dit ? » avait demandé Basile. Aujourd'hui, nous lui répondons.

### Une mémoire de poisson rouge

```ios
SW-ACCUEIL#show logging
Syslog logging: enabled (0 messages dropped, 0 messages rate-limited, 0 flushes, 0 overruns, xml disabled, filtering disabled)

No Active Message Discriminator.

No Inactive Message Discriminator.

    Console logging: level debugging, 53 messages logged, xml disabled,
                     filtering disabled
    Monitor logging: level debugging, 0 messages logged, xml disabled,
                     filtering disabled
    Buffer logging:  level debugging, 53 messages logged, xml disabled,
                    filtering disabled
    Exception Logging: size (4096 bytes)
    Count and timestamp logging messages: disabled
    Persistent logging: disabled

No active filter modules.
[... 53 lignes omises ...]
*Jan  4 07:44:02.005: %SSH-5-SSH2_SESSION: SSH2 Session request from 10.1.99.10 (tty = 1) using crypto cipher 'aes256-cbc', hmac 'hmac-sha1' Succeeded
*Jan  4 07:44:03.005: %SYS-5-CONFIG_I: Configured from console by console
*Jan  4 07:44:03.005: %SEC-6-IPACCESSLOGS: list ADMINISTRATEURS denied 10.1.50.20 1 packet
*Jan  4 09:00:00.093 CET: %SYS-5-CONFIG_I: Configured from console by console
```

Tout y est, et c'est bien le problème : dans **4096 octets**. Quand la mémoire est pleine, les lignes les plus anciennes disparaissent. Au redémarrage, tout disparaît. Et quelqu'un qui a les pleins pouvoirs l'efface d'une commande. Un journal qui vit dans l'appareil qu'il surveille, c'est un témoin logé chez le suspect.

Apprenons à lire une ligne, avant de l'envoyer ailleurs :

```ios
Jan  4 09:36:31.739 CET: %LINK-3-UPDOWN: Interface FastEthernet0/1, changed state to down
```

La date, le **sujet** (`LINK`), la **gravité** (`3`), l'événement (`UPDOWN`), le texte. La gravité est à l'envers de l'intuition : plus le chiffre est petit, plus c'est sérieux.

| | Niveau | En clair |
|---|---|---|
| 0, 1, 2 | `emergencies`, `alerts`, `critical` | on se lève la nuit |
| 3 | `errors` | quelque chose est cassé |
| 4 | `warnings` | quelque chose va l'être |
| 5 | `notifications` | un événement normal, mais notable |
| 6 | `informational` | pour information |
| 7 | `debugging` | tout, y compris ce que personne ne veut lire |

### Un greffier, ailleurs

Sur `SRV-MUSEE`, le service `rsyslog` peut recevoir les journaux des autres. On lui demande un fichier par équipement :

```console
root@srv-musee:~# cat > /etc/rsyslog.d/10-reseau.conf <<'FIN'
module(load="imudp")
input(type="imudp" port="514" ruleset="reseau")
template(name="ParEquipement" type="string" string="/var/log/reseau/%fromhost-ip%.log")
ruleset(name="reseau") {
    action(type="omfile" dynaFile="ParEquipement")
}
FIN
root@srv-musee:~# mkdir -p /var/log/reseau && chown syslog:adm /var/log/reseau
root@srv-musee:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-musee:~# systemctl restart rsyslog
root@srv-musee:~# ss -lun | grep :514
UNCONN 0      0            0.0.0.0:514       0.0.0.0:*
UNCONN 0      0               [::]:514          [::]:*
```

`rsyslogd -N1` relit la configuration avant de la mettre en service. (Même réflexe que `freeradius -C` : on relit, puis on redémarre.)

Côté équipements :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#logging buffered 16384 informational
R-ORVALLE(config)#logging source-interface GigabitEthernet0/1
R-ORVALLE(config)#logging trap informational
R-ORVALLE(config)#logging host 10.1.50.20
R-ORVALLE(config)#end
Jan  4 09:36:18.479 CET: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#logging buffered 16384 informational
SW-ACCUEIL(config)#logging source-interface Vlan99
SW-ACCUEIL(config)#logging trap informational
SW-ACCUEIL(config)#logging host 10.1.50.20
SW-ACCUEIL(config)#end
Jan  4 09:36:18.479 CET: %SYS-5-CONFIG_I: Configured from console by console
```

- `logging buffered 16384 informational` : une mémoire locale plus grande, quand même ;
- `logging trap informational` : j'envoie tout ce qui est de gravité 6 ou plus sérieux ;
- `logging host` : à qui ;
- `logging source-interface` : sous quelle adresse, toujours la même. Sinon, le même équipement signerait tantôt d'un nom, tantôt d'un autre.

Provoquons un événement :

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface FastEthernet0/1
SW-ACCUEIL(config-if)#shutdown
Jan  4 09:36:18.479 CET: %LINK-5-CHANGED: Interface FastEthernet0/1, changed state to administratively down
Jan  4 09:36:18.479 CET: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/1, changed state to down
SW-ACCUEIL(config-if)#no shutdown
Jan  4 09:36:18.479 CET: %LINK-3-UPDOWN: Interface FastEthernet0/1, changed state to up
Jan  4 09:36:18.479 CET: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/1, changed state to up
SW-ACCUEIL(config-if)#end
Jan  4 09:36:18.479 CET: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@srv-musee:~# ls /var/log/reseau
10.1.100.2.log	10.1.99.3.log
root@srv-musee:~# tail -n 6 /var/log/reseau/10.1.99.3.log
Jan  4 08:36:18 10.1.99.3 54: Jan  4 09:36:18.479 CET: %SYS-5-CONFIG_I: Configured from console by console
Jan  4 08:36:18 10.1.99.3 55: Jan  4 09:36:18.479 CET: %LINK-5-CHANGED: Interface FastEthernet0/1, changed state to administratively down
Jan  4 08:36:18 10.1.99.3 56: Jan  4 09:36:18.479 CET: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/1, changed state to down
Jan  4 08:36:18 10.1.99.3 57: Jan  4 09:36:18.479 CET: %LINK-3-UPDOWN: Interface FastEthernet0/1, changed state to up
Jan  4 08:36:18 10.1.99.3 58: Jan  4 09:36:18.479 CET: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/1, changed state to up
Jan  4 08:36:18 10.1.99.3 59: Jan  4 09:36:18.479 CET: %SYS-5-CONFIG_I: Configured from console by console
```

Deux heures sur chaque ligne : celle du serveur, à la réception (en temps universel), et celle de l'équipement (avec son fuseau, `CET`). Le nombre au milieu numérote les messages. S'il en manque un, vous le verrez.

::: warning
Syslog voyage par UDP, sans accusé de réception et **en clair**. Un message peut se perdre, ou se lire en chemin. Faites-le passer par le réseau d'administration, et gardez la copie locale.
:::

### « Qui a fait ça ? »

Voici la réponse à Basile. Les équipements savent noter **chaque commande de configuration**, avec le nom de son auteur :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#archive
R-ORVALLE(config-archive)#log config
R-ORVALLE(config-archive-log-cfg)#logging enable
R-ORVALLE(config-archive-log-cfg)#notify syslog contenttype plaintext
Jan  4 09:36:23.479 CET: %PARSER-5-CFGLOG_LOGGEDCMD: User:console logged command:notify syslog contenttype plaintext
R-ORVALLE(config-archive-log-cfg)#hidekeys
Jan  4 09:36:23.479 CET: %PARSER-5-CFGLOG_LOGGEDCMD: User:console logged command:hidekeys
R-ORVALLE(config-archive-log-cfg)#exit
R-ORVALLE(config-archive)#exit
R-ORVALLE(config)#end
Jan  4 09:36:23.480 CET: %SYS-5-CONFIG_I: Configured from console by console
```

`hidekeys` est indispensable : sans lui, les mots de passe que vous tapez partiraient dans le journal avec le reste.

Changez quelque chose, sous votre nom :

```console
root@pc-reseau:~# ssh 10.1.100.2
(adminreseau@10.1.100.2) Password:
Musee des Automates - acces reserve au personnel autorise
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/2
R-ORVALLE(config-if)#description Fibre des Reserves - ne pas toucher
R-ORVALLE(config-if)#end
R-ORVALLE#exit
Connection closed.
Connection to 10.1.100.2 closed.
```

```ios
R-ORVALLE#show archive log config all
   idx   sess           user@line       Logged command
     1      1      console@console |  log config
     2      1      console@console |  logging enable
     3      1      console@console |  notify syslog contenttype plaintext
     4      1      console@console |  hidekeys
     5      1      adminreseau@vty0 |  interface GigabitEthernet0/2
     6      1      adminreseau@vty0 |  description Fibre des Reserves - ne pas toucher
```

```console
root@srv-musee:~# grep CFGLOG /var/log/reseau/10.1.100.2.log
Jan  4 08:36:23 10.1.100.2 93: Jan  4 09:36:23.479 CET: %PARSER-5-CFGLOG_LOGGEDCMD: User:console logged command:notify syslog contenttype plaintext
Jan  4 08:36:23 10.1.100.2 94: Jan  4 09:36:23.479 CET: %PARSER-5-CFGLOG_LOGGEDCMD: User:console logged command:hidekeys
Jan  4 08:36:23 10.1.100.2 97: Jan  4 09:36:23.481 CET: %PARSER-5-CFGLOG_LOGGEDCMD: User:adminreseau logged command:interface GigabitEthernet0/2
Jan  4 08:36:23 10.1.100.2 98: Jan  4 09:36:23.481 CET: %PARSER-5-CFGLOG_LOGGEDCMD: User:adminreseau logged command:description Fibre des Reserves - ne pas toucher
```

`User:adminreseau logged command: …` : qui, quoi, quand, sur quelle machine, et **conservé ailleurs**. Ce n'est plus « configuré depuis la console, par la console ».

« Donc, si je recommence… », dit Basile, qui lit par-dessus votre épaule.

« Je le saurai avant que tu aies fini ta phrase. »

::: info
Une liste à parcourir sur chaque machine rend service, mais le vrai pouvoir vient d'un outil qui lit **tous** les journaux ensemble et réagit. C'est le métier d'un SIEM. Le livre *Syslog, de zéro à héros* de cette collection vous y emmène.
:::

### Les bavards

Les messages qui surgissent au milieu de vos phrases ? Laissez la console tranquille, sauf pour les choses sérieuses :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#logging console warnings
R-ORVALLE(config)#end
```

### L'opérateur a écrit

Souvenez-vous du chapitre 15 : « votre adresse a attaqué quelqu'un ». Derrière le NAT, tout le musée a la même adresse. Demandons au routeur de noter chaque traduction :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#ip nat log translations syslog
R-ORVALLE(config)#end
```

```powershell
PS C:\Users\User> Test-NetConnection 198.51.100.10 -Port 80 -InformationLevel Quiet
True
```

```console
root@srv-musee:~# grep IPNAT /var/log/reseau/10.1.100.2.log | grep ':80 '
Jan  4 08:36:28 10.1.100.2 107: Jan  4 09:36:28.482 CET: %IPNAT-6-CREATED: tcp 10.1.10.11:49152 203.0.113.2:49152 198.51.100.10:80 198.51.100.10:80
```

`10.1.10.11` est sorti sous `203.0.113.2`, port `49152`, à cette heure-là. Avec le registre des baux DHCP, on remonte jusqu'à la carte réseau. Cette ligne vaut de l'or le jour où elle manque.

::: warning
Un journal de ce genre dit qui est allé où : ce sont des **données personnelles**. On en fixe la durée de conservation, on limite qui peut le lire, et on prévient les gens. Voyez votre responsable de la protection des données avant de l'activer.
:::

```ios
R-ORVALLE#show logging | include Trap|Logging to|messages logged
    Console logging: level warnings, 101 messages logged, xml disabled,
    Monitor logging: level debugging, 3 messages logged, xml disabled,
    Buffer logging:  level informational, 107 messages logged, xml disabled,
    Trap logging: level informational, 107 message lines logged
        Logging to 10.1.50.20  (udp port 514, audit disabled,
```

### Exercice

Appliquez la même configuration (envoi, mémoire, journal des commandes) à `SW-COEUR`, `SW-ATELIER`, `R-SECOURS`, et complétez `SW-ACCUEIL`. Prouvez que cinq équipements écrivent.

::: info
**Correction.**

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#logging console warnings
SW-COEUR(config)#logging buffered 16384 informational
SW-COEUR(config)#logging source-interface Vlan99
SW-COEUR(config)#logging trap informational
SW-COEUR(config)#logging host 10.1.50.20
SW-COEUR(config)#archive
SW-COEUR(config-archive)#log config
SW-COEUR(config-archive-log-cfg)#logging enable
SW-COEUR(config-archive-log-cfg)#notify syslog contenttype plaintext
SW-COEUR(config-archive-log-cfg)#hidekeys
SW-COEUR(config-archive-log-cfg)#exit
SW-COEUR(config-archive)#exit
SW-COEUR(config)#end
```

```ios
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#logging console warnings
SW-ATELIER(config)#logging buffered 16384 informational
SW-ATELIER(config)#logging source-interface Vlan99
SW-ATELIER(config)#logging trap informational
SW-ATELIER(config)#logging host 10.1.50.20
SW-ATELIER(config)#archive
SW-ATELIER(config-archive)#log config
SW-ATELIER(config-archive-log-cfg)#logging enable
SW-ATELIER(config-archive-log-cfg)#notify syslog contenttype plaintext
SW-ATELIER(config-archive-log-cfg)#hidekeys
SW-ATELIER(config-archive-log-cfg)#exit
SW-ATELIER(config-archive)#exit
SW-ATELIER(config)#end
```

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#logging console warnings
R-SECOURS(config)#logging buffered 16384 informational
R-SECOURS(config)#logging source-interface GigabitEthernet0/1
R-SECOURS(config)#logging trap informational
R-SECOURS(config)#logging host 10.1.50.20
R-SECOURS(config)#archive
R-SECOURS(config-archive)#log config
R-SECOURS(config-archive-log-cfg)#logging enable
R-SECOURS(config-archive-log-cfg)#notify syslog contenttype plaintext
R-SECOURS(config-archive-log-cfg)#hidekeys
R-SECOURS(config-archive-log-cfg)#exit
R-SECOURS(config-archive)#exit
R-SECOURS(config)#end
```

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#logging console warnings
SW-ACCUEIL(config)#archive
SW-ACCUEIL(config-archive)#log config
SW-ACCUEIL(config-archive-log-cfg)#logging enable
SW-ACCUEIL(config-archive-log-cfg)#notify syslog contenttype plaintext
SW-ACCUEIL(config-archive-log-cfg)#hidekeys
SW-ACCUEIL(config-archive-log-cfg)#exit
SW-ACCUEIL(config-archive)#exit
SW-ACCUEIL(config)#end
```

```console
root@srv-musee:~# ls /var/log/reseau
10.1.100.2.log	10.1.100.3.log	10.1.99.1.log  10.1.99.3.log  10.1.99.4.log
```
:::

### En résumé

- Un journal gardé dans l'appareil disparaît avec lui : on l'envoie ailleurs.
- `%SUJET-GRAVITÉ-ÉVÉNEMENT` : plus le chiffre est petit, plus c'est grave.
- `logging host`, `logging trap`, `logging source-interface`, et des horloges d'accord.
- `archive` / `log config` note qui a tapé quoi ; `hidekeys` protège les secrets.
- Un journal parle de personnes : on en fixe les règles.
