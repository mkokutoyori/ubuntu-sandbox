## Prendre le pouls : SNMP

Les journaux racontent ce qui **est arrivé**. Mais personne n'écrit au journal « je vais bien ». Pour savoir qu'une liaison se remplit doucement, ou qu'une prise accumule les erreurs, il faut *aller demander*, régulièrement.

« Comme Firmin et sa ronde », dit Adèle. Exactement comme Firmin.

### Des questions numérotées

**SNMP** (*Simple Network Management Protocol*) permet à un superviseur d'interroger les équipements. Chaque information a un numéro, un **OID**, rangé dans un immense arbre commun à tous les constructeurs. `1.3.6.1.2.1.1.5.0`, c'est « comment t'appelles-tu ? », sur un routeur Cisco comme sur une imprimante.

Les vieilles versions, 1 et 2c, se contentent d'un mot de passe en clair appelé **communauté**. Par habitude, c'est souvent `public`. Essayons :

```console
root@srv-musee:~# snmpget -v2c -c public 10.1.100.2 1.3.6.1.2.1.1.5.0
Timeout: No Response from 10.1.100.2.
```

Pas de réponse, et c'est très bien : rien n'est configuré, donc rien ne parle. Gardez cette commande pour vos audits, elle réserve des surprises.

::: remember
SNMPv2c est le Telnet de la supervision : tout en clair, mot de passe compris. Nous n'emploierons que la **version 3**, qui identifie et chiffre.
:::

### Un veilleur, avec le strict nécessaire

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#access-list 10 permit host 10.1.50.20
R-ORVALLE(config)#snmp-server view LECTURE iso included
R-ORVALLE(config)#snmp-server group SURVEILLANTS v3 priv read LECTURE access 10
R-ORVALLE(config)#snmp-server user veilleur SURVEILLANTS v3 auth sha Pendule-Auth-27 priv aes 128 Pendule-Priv-27
R-ORVALLE(config)#snmp-server location Local technique, rez-de-chaussee
R-ORVALLE(config)#snmp-server contact admin@musee-orvalle.lan
R-ORVALLE(config)#end
```

De bas en haut :

- `snmp-server user veilleur …` : un utilisateur, avec **deux** secrets, l'un pour prouver qui il est (SHA), l'autre pour chiffrer (AES) ;
- `snmp-server group SURVEILLANTS v3 priv` : un groupe qui **exige** le chiffrement (`priv`), et qui n'a qu'une vue de lecture ;
- `access 10` : et seulement depuis le serveur.

Aucune vue d'écriture. Car SNMP sait aussi **modifier** un équipement, et presque personne n'en a besoin.

```ios
R-ORVALLE#show snmp user
User name: veilleur
Engine ID: 800000090300020000000020
storage-type: nonvolatile        active
Authentication Protocol: SHA
Privacy Protocol: AES128
Group-name: SURVEILLANTS
R-ORVALLE#show snmp group
groupname: SURVEILLANTS
security model: v3 priv
readview: LECTURE
writeview: <no writeview specified>
notifyview: <no notifyview specified>
row status: active   access-list: 10
```

::: info
La ligne `snmp-server user` n'apparaît pas dans `show running-config` : ses secrets sont transformés avec l'identifiant propre à la machine, puis rangés à part. D'où `show snmp user`, et d'où la nécessité de recréer l'utilisateur quand on remplace un équipement.
:::

### La ronde

```console
root@srv-musee:~# snmpget -v3 -l authPriv -u veilleur -a SHA -A Pendule-Auth-27 -x AES -X Pendule-Priv-27 10.1.100.2 1.3.6.1.2.1.1.5.0
iso.3.6.1.2.1.1.5.0 = STRING: "R-ORVALLE"
```

```console
root@srv-musee:~# snmpwalk -v3 -l authPriv -u veilleur -a SHA -A Pendule-Auth-27 -x AES -X Pendule-Priv-27 10.1.100.2 1.3.6.1.2.1.2.2.1.2
iso.3.6.1.2.1.2.2.1.2.1 = STRING: "GigabitEthernet0/0"
iso.3.6.1.2.1.2.2.1.2.2 = STRING: "GigabitEthernet0/1"
iso.3.6.1.2.1.2.2.1.2.3 = STRING: "GigabitEthernet0/2"
root@srv-musee:~# snmpwalk -v3 -l authPriv -u veilleur -a SHA -A Pendule-Auth-27 -x AES -X Pendule-Priv-27 10.1.100.2 1.3.6.1.2.1.2.2.1.8
iso.3.6.1.2.1.2.2.1.8.1 = INTEGER: 1
iso.3.6.1.2.1.2.2.1.8.2 = INTEGER: 1
iso.3.6.1.2.1.2.2.1.8.3 = INTEGER: 1
```

`snmpwalk` parcourt toute une branche : les noms des interfaces, puis leur état (`1` pour allumée, `2` pour éteinte). Un superviseur comme Zabbix, LibreNMS ou Centreon fait cela toutes les cinq minutes, trace des courbes, et vous écrit quand l'une d'elles dérape.

### Et les curieux ?

Un mauvais secret :

```console
root@srv-musee:~# snmpget -v3 -l authPriv -u veilleur -a SHA -A mauvais-secret -x AES -X Pendule-Priv-27 10.1.100.2 1.3.6.1.2.1.1.5.0
snmpget: Authentication failure (incorrect password, community or key)
```

Le bon secret, mais sans chiffrer :

```console
root@srv-musee:~# snmpget -v3 -l authNoPriv -u veilleur -a SHA -A Pendule-Auth-27 10.1.100.2 1.3.6.1.2.1.1.5.0
Error in packet
Reason: authorizationError (access denied to that object)
```

Les bons secrets, en chiffrant, mais depuis une autre machine, *la vôtre* :

```console
root@pc-reseau:~# snmpget -v3 -l authPriv -u veilleur -a SHA -A Pendule-Auth-27 -x AES -X Pendule-Priv-27 10.1.100.2 1.3.6.1.2.1.1.5.0
Timeout: No Response from 10.1.100.2.
```

Trois portes, trois refus. Le dernier est le plus discret : l'équipement ne répond même pas.

### Quand l'équipement appelle

Faire sa ronde toutes les cinq minutes laisse quatre minutes cinquante d'ignorance. Un équipement peut aussi **appeler de lui-même** : c'est une *trap*.

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#access-list 10 permit host 10.1.50.20
SW-ACCUEIL(config)#snmp-server view LECTURE iso included
SW-ACCUEIL(config)#snmp-server group SURVEILLANTS v3 priv read LECTURE access 10
SW-ACCUEIL(config)#snmp-server user veilleur SURVEILLANTS v3 auth sha Pendule-Auth-27 priv aes 128 Pendule-Priv-27
SW-ACCUEIL(config)#snmp-server enable traps snmp linkdown linkup
SW-ACCUEIL(config)#snmp-server host 10.1.50.20 version 3 priv veilleur
SW-ACCUEIL(config)#end
```

Le serveur doit savoir déchiffrer ces appels. En SNMPv3, la clé dépend de l'identifiant de la machine qui parle :

```ios
SW-ACCUEIL#show snmp engineID
Local SNMP engineID: 800000090300020000000040
```

```console
root@srv-musee:~# cat > /etc/snmp/snmptrapd.conf <<'FIN'
createUser -e 0x800000090300020000000040 veilleur SHA Pendule-Auth-27 AES Pendule-Priv-27
authUser log veilleur priv
FIN
root@srv-musee:~# systemctl enable --now snmptrapd
Synchronizing state of snmptrapd.service with SysV service script with /lib/systemd/systemd-sysv-install.
Executing: /lib/systemd/systemd-sysv-install enable snmptrapd
Created symlink /etc/systemd/system/multi-user.target.wants/snmptrapd.service → /lib/systemd/system/snmptrapd.service.
root@srv-musee:~# systemctl is-active snmptrapd
active
```

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface FastEthernet0/1
SW-ACCUEIL(config-if)#shutdown
SW-ACCUEIL(config-if)#end
```

```console
root@srv-musee:~# grep snmptrapd /var/log/syslog | tail -n 2
Jan  4 08:36:49 srv-musee snmptrapd[119]: NET-SNMP version 5.9.1
Jan  4 08:36:49 srv-musee snmptrapd[119]: <UNKNOWN> [UDP: [10.1.99.3]:161->[10.1.50.20]:162]: Trap , iso.3.6.1.2.1.1.3.0 = Timeticks: (0) 0:00:00.00, iso.3.6.1.6.3.1.1.4.1.0 = OID: iso.3.6.1.6.3.1.1.5.3, iso.3.6.1.2.1.2.2.1.1.1 = INTEGER: 1, iso.3.6.1.2.1.2.2.1.7.1 = INTEGER: 2, iso.3.6.1.2.1.2.2.1.8.1 = INTEGER: 2
```

C'est cette alerte qui, demain, fera sonner votre téléphone.

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface FastEthernet0/1
SW-ACCUEIL(config-if)#no shutdown
Jan  4 09:36:52.256 CET: %LINK-3-UPDOWN: Interface FastEthernet0/1, changed state to up
SW-ACCUEIL(config-if)#end
```

### Exercice

Installez le veilleur sur `SW-COEUR`, `SW-ATELIER` et `R-SECOURS`, puis demandez leur nom aux cinq équipements en une seule commande.

::: info
**Correction.**

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#access-list 10 permit host 10.1.50.20
SW-COEUR(config)#snmp-server view LECTURE iso included
SW-COEUR(config)#snmp-server group SURVEILLANTS v3 priv read LECTURE access 10
SW-COEUR(config)#snmp-server user veilleur SURVEILLANTS v3 auth sha Pendule-Auth-27 priv aes 128 Pendule-Priv-27
SW-COEUR(config)#end
```

```ios
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#access-list 10 permit host 10.1.50.20
SW-ATELIER(config)#snmp-server view LECTURE iso included
SW-ATELIER(config)#snmp-server group SURVEILLANTS v3 priv read LECTURE access 10
SW-ATELIER(config)#snmp-server user veilleur SURVEILLANTS v3 auth sha Pendule-Auth-27 priv aes 128 Pendule-Priv-27
SW-ATELIER(config)#end
```

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#access-list 10 permit host 10.1.50.20
R-SECOURS(config)#snmp-server view LECTURE iso included
R-SECOURS(config)#snmp-server group SURVEILLANTS v3 priv read LECTURE access 10
R-SECOURS(config)#snmp-server user veilleur SURVEILLANTS v3 auth sha Pendule-Auth-27 priv aes 128 Pendule-Priv-27
R-SECOURS(config)#end
```

```console
root@srv-musee:~# for ip in 10.1.99.1 10.1.99.3 10.1.99.4 10.1.100.2 10.1.100.3; do snmpget -v3 -l authPriv -u veilleur -a SHA -A Pendule-Auth-27 -x AES -X Pendule-Priv-27 $ip 1.3.6.1.2.1.1.5.0; done
iso.3.6.1.2.1.1.5.0 = STRING: "SW-COEUR"
iso.3.6.1.2.1.1.5.0 = STRING: "SW-ACCUEIL"
iso.3.6.1.2.1.1.5.0 = STRING: "SW-ATELIER"
iso.3.6.1.2.1.1.5.0 = STRING: "R-ORVALLE"
iso.3.6.1.2.1.1.5.0 = STRING: "R-SECOURS"
```

Cinq équipements, cinq noms. Un superviseur ne fait pas autre chose, mais il n'oublie jamais et ne dort pas.
:::

### En résumé

- Les journaux disent ce qui arrive ; SNMP mesure ce qui **est**.
- Version 3 uniquement, avec `priv` : identité et chiffrement.
- Lecture seule, et depuis le serveur de supervision seulement.
- Les *traps* préviennent tout de suite ; la ronde rattrape ce qu'elles manquent.
- Essayez `public` chez vous. Aujourd'hui.
