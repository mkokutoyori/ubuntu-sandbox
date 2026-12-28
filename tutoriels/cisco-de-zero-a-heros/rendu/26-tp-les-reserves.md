## TP : les Réserves rejoignent la maison

À la filature, `R-RESERVES` et `SW-RESERVES` ont leur serrure et une bannière. Rien d'autre. Pas d'heure, pas de journal, pas de supervision, et pour les configurer il faut prendre la voiture.

« Vous avez jusqu'à midi, dit Adèle. Après, il y a une école. »

### Le cahier des charges

Amenez les deux équipements des Réserves au niveau du musée :

1. **une adresse** pour `SW-RESERVES`, `10.2.0.3`, et une passerelle ;
2. **SSH seulement**, un compte à votre nom, et l'accès réservé au VLAN d'administration ;
3. **la même heure**, authentifiée ;
4. **les journaux** vers `SRV-MUSEE`, avec le nom de l'auteur de chaque commande ;
5. **le veilleur** SNMPv3, en lecture, pour le seul serveur ;
6. **les archives** automatiques sur le routeur.

Puis prouvez-le, depuis `PC-RESEAU` et `SRV-MUSEE`. Et prouvez aussi que **`PC-RESERVES`**, lui, n'entre pas.

::: question
Le serveur est de l'autre côté de la fibre. Ça change quelque chose ?
:::

Une chose, et elle est sournoise : l'adresse **d'où** partent l'heure et les journaux. `R-RESERVES` a une patte sur la fibre et une dans la filature. Fixez-la avec `ntp source` et `logging source-interface`, pour que le serveur reconnaisse toujours le même correspondant.

À vous. La correction commence juste en dessous.

### Correction

```ios
SW-RESERVES>enable
SW-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-RESERVES(config)#interface vlan 1
SW-RESERVES(config-if)#ip address 10.2.0.3 255.255.255.0
SW-RESERVES(config-if)#no shutdown
*Jan  4 08:47:56.302: %LINK-3-UPDOWN: Interface Vlan1, changed state to up
*Jan  4 08:47:56.302: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan1, changed state to up
SW-RESERVES(config-if)#exit
SW-RESERVES(config)#ip default-gateway 10.2.0.1
SW-RESERVES(config)#end
*Jan  4 08:47:56.302: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-RESERVES(config)#ip domain-name musee-orvalle.lan
R-RESERVES(config)#crypto key generate rsa modulus 2048
The name for the keys will be: R-RESERVES.musee-orvalle.lan
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
R-RESERVES(config)#ip ssh version 2
R-RESERVES(config)#ip ssh time-out 60
R-RESERVES(config)#ip ssh authentication-retries 3
R-RESERVES(config)#username adminreseau privilege 15 secret Ressort-1902
R-RESERVES(config)#security passwords min-length 10
R-RESERVES(config)#ip access-list standard ADMINISTRATEURS
R-RESERVES(config-std-nacl)#permit 10.1.99.0 0.0.0.255
R-RESERVES(config-std-nacl)#deny any log
R-RESERVES(config-std-nacl)#exit
R-RESERVES(config)#line vty 0 4
R-RESERVES(config-line)#login local
R-RESERVES(config-line)#transport input ssh
R-RESERVES(config-line)#exec-timeout 10 0
R-RESERVES(config-line)#access-class ADMINISTRATEURS in
R-RESERVES(config-line)#exit
R-RESERVES(config)#clock timezone CET 1 0
R-RESERVES(config)#clock summer-time CEST recurring last Sun Mar 2:00 last Sun Oct 3:00
R-RESERVES(config)#service timestamps log datetime msec localtime show-timezone
R-RESERVES(config)#service timestamps debug datetime msec localtime show-timezone
R-RESERVES(config)#ntp authentication-key 1 md5 Echappement
R-RESERVES(config)#ntp authenticate
R-RESERVES(config)#ntp trusted-key 1
R-RESERVES(config)#ntp server 10.1.50.20 key 1
R-RESERVES(config)#ntp source GigabitEthernet0/1
R-RESERVES(config)#logging console warnings
R-RESERVES(config)#logging buffered 16384 informational
R-RESERVES(config)#logging source-interface GigabitEthernet0/1
R-RESERVES(config)#logging trap informational
R-RESERVES(config)#logging host 10.1.50.20
R-RESERVES(config)#archive
R-RESERVES(config-archive)#log config
R-RESERVES(config-archive-log-cfg)#logging enable
R-RESERVES(config-archive-log-cfg)#notify syslog contenttype plaintext
R-RESERVES(config-archive-log-cfg)#hidekeys
R-RESERVES(config-archive-log-cfg)#exit
R-RESERVES(config-archive)#exit
R-RESERVES(config)#access-list 10 permit host 10.1.50.20
R-RESERVES(config)#snmp-server view LECTURE iso included
R-RESERVES(config)#snmp-server group SURVEILLANTS v3 priv read LECTURE access 10
R-RESERVES(config)#snmp-server user veilleur SURVEILLANTS v3 auth sha Pendule-Auth-27 priv aes 128 Pendule-Priv-27
R-RESERVES(config)#snmp-server contact admin@musee-orvalle.lan
R-RESERVES(config)#ip scp server enable
R-RESERVES(config)#end
```

```ios
SW-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-RESERVES(config)#ip domain-name musee-orvalle.lan
SW-RESERVES(config)#crypto key generate rsa modulus 2048
The name for the keys will be: SW-RESERVES.musee-orvalle.lan
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
SW-RESERVES(config)#ip ssh version 2
SW-RESERVES(config)#ip ssh time-out 60
SW-RESERVES(config)#ip ssh authentication-retries 3
SW-RESERVES(config)#username adminreseau privilege 15 secret Ressort-1902
SW-RESERVES(config)#security passwords min-length 10
SW-RESERVES(config)#ip access-list standard ADMINISTRATEURS
SW-RESERVES(config-std-nacl)#permit 10.1.99.0 0.0.0.255
SW-RESERVES(config-std-nacl)#deny any log
SW-RESERVES(config-std-nacl)#exit
SW-RESERVES(config)#line vty 0 15
SW-RESERVES(config-line)#login local
SW-RESERVES(config-line)#transport input ssh
SW-RESERVES(config-line)#exec-timeout 10 0
SW-RESERVES(config-line)#access-class ADMINISTRATEURS in
SW-RESERVES(config-line)#exit
SW-RESERVES(config)#clock timezone CET 1 0
SW-RESERVES(config)#clock summer-time CEST recurring last Sun Mar 2:00 last Sun Oct 3:00
SW-RESERVES(config)#service timestamps log datetime msec localtime show-timezone
SW-RESERVES(config)#service timestamps debug datetime msec localtime show-timezone
SW-RESERVES(config)#ntp authentication-key 1 md5 Echappement
SW-RESERVES(config)#ntp authenticate
SW-RESERVES(config)#ntp trusted-key 1
SW-RESERVES(config)#ntp server 10.1.50.20 key 1
SW-RESERVES(config)#ntp source Vlan1
SW-RESERVES(config)#logging console warnings
SW-RESERVES(config)#logging buffered 16384 informational
SW-RESERVES(config)#logging source-interface Vlan1
SW-RESERVES(config)#logging trap informational
SW-RESERVES(config)#logging host 10.1.50.20
SW-RESERVES(config)#archive
SW-RESERVES(config-archive)#log config
SW-RESERVES(config-archive-log-cfg)#logging enable
SW-RESERVES(config-archive-log-cfg)#notify syslog contenttype plaintext
SW-RESERVES(config-archive-log-cfg)#hidekeys
SW-RESERVES(config-archive-log-cfg)#exit
SW-RESERVES(config-archive)#exit
SW-RESERVES(config)#access-list 10 permit host 10.1.50.20
SW-RESERVES(config)#snmp-server view LECTURE iso included
SW-RESERVES(config)#snmp-server group SURVEILLANTS v3 priv read LECTURE access 10
SW-RESERVES(config)#snmp-server user veilleur SURVEILLANTS v3 auth sha Pendule-Auth-27 priv aes 128 Pendule-Priv-27
SW-RESERVES(config)#snmp-server contact admin@musee-orvalle.lan
SW-RESERVES(config)#ip scp server enable
SW-RESERVES(config)#end
```

C'est long, et c'est *exactement* la même chose que pour les autres, à trois mots près. Vous l'avez sans doute collé depuis un fichier : bravo, vous venez d'inventer le **modèle de configuration**. La prochaine étape, le jour où vous aurez cinquante équipements, sera de laisser un programme le remplir à votre place.

```ios
R-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-RESERVES(config)#archive
R-RESERVES(config-archive)#path flash:reserves
R-RESERVES(config-archive)#maximum 5
R-RESERVES(config-archive)#write-memory
R-RESERVES(config-archive)#end
```

### Les preuves

La porte chiffrée est ouverte, la porte en verre est murée :

```console
root@pc-reseau:~# for ip in 10.2.0.1 10.2.0.3; do nc -vz -w 2 $ip 22; nc -vz -w 2 $ip 23; done
Connection to 10.2.0.1 22 port [tcp/ssh] succeeded!
nc: connect to 10.2.0.1 port 23 (tcp) failed: Connection refused
Connection to 10.2.0.3 22 port [tcp/ssh] succeeded!
nc: connect to 10.2.0.3 port 23 (tcp) failed: Connection refused
```

```console
root@pc-reseau:~# ssh 10.2.0.3
Warning: Permanently added '10.2.0.3' (RSA) to the list of known hosts.
(adminreseau@10.2.0.3) Password:
Musee des Automates - acces reserve au personnel autorise
SW-RESERVES#show ntp status
Clock is synchronized, stratum 9, reference is 10.1.50.20
nominal freq is 250.0000 Hz, actual freq is 250.0000 Hz, precision is 2**18
[... 5 lignes omises ...]
system poll interval is 128, last update was 68 sec ago.
SW-RESERVES#exit
Connection closed.
Connection to 10.2.0.3 closed.
```

`Clock is synchronized` : le commutateur le plus éloigné du réseau est à l'heure du musée. Et depuis le poste de l'inventaire :

```console
root@pc-reserves:~# ssh adminreseau@10.2.0.3
ssh: connect to host 10.2.0.3 port 22: Connection refused
```

Enfin, le serveur reçoit bien les journaux des sept équipements, interroge les deux nouveaux, et leur donne l'heure :

```console
root@srv-musee:~# ls /var/log/reseau
10.1.100.2.log	10.1.99.1.log  10.1.99.4.log  10.2.0.3.log
10.1.100.3.log	10.1.99.3.log  10.2.0.1.log
root@srv-musee:~# for ip in 10.2.0.1 10.2.0.3; do snmpget -v3 -l authPriv -u veilleur -a SHA -A Pendule-Auth-27 -x AES -X Pendule-Priv-27 $ip 1.3.6.1.2.1.1.5.0; done
iso.3.6.1.2.1.1.5.0 = STRING: "R-RESERVES"
iso.3.6.1.2.1.1.5.0 = STRING: "SW-RESERVES"
root@srv-musee:~# chronyc clients | grep "^10.2"
10.2.0.3                       14      0   6   -    68       0      0   -     -
10.2.0.1                       14      0   6   -     4       0      0   -     -
```

### On enregistre, partout

```ios
R-ORVALLE#write memory
Building configuration...
[OK]
```

```ios
R-SECOURS#write memory
Building configuration...
[OK]
```

```ios
R-RESERVES#write memory
Building configuration...
[OK]
```

```ios
SW-COEUR#write memory
Building configuration...
[OK]
```

```ios
SW-ACCUEIL#write memory
Building configuration...
[OK]
```

```ios
SW-ATELIER#write memory
Building configuration...
[OK]
```

```ios
SW-RESERVES#write memory
Building configuration...
[OK]
```

### Point de contrôle

Votre laboratoire est maintenant dans l'état de `labs/03-fin-partie-3.json`.

Onze heures quarante. Sans avoir bougé de votre chaise, vous savez qui se connecte, qui change quoi, à quelle heure, et comment revenir en arrière. Sur le tableau blanc, Adèle coche la ligne « administration ».

Il n'en reste qu'une, celle qu'elle a écrite en rouge : **SERRURE GALERIE**.

« Demain, dit-elle, j'aimerais que vous fassiez une chose un peu bizarre. J'aimerais que vous nous attaquiez. »

### En résumé

- Un nouvel équipement reçoit le même modèle que les autres, puis les mêmes contrôles.
- L'adresse source des journaux et de l'heure se fixe, surtout quand le serveur est loin.
- Une preuve a deux faces : ce qui doit marcher, et ce qui doit être refusé.
