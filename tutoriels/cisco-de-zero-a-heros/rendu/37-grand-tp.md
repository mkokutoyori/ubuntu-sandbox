## Grand TP : la dernière porte

Jeudi soir, veille d'audit. Vous relisez votre propre rapport, content de vous. Et puis vous relisez la liste des équipements.

*Sept*. Vous en avez protégé six.

Le commutateur des Réserves est resté tel que nous l'avions laissé au chapitre 26 : bien administré, et grand ouvert. Une porte, derrière la filature, donne sur la rue. Un intrus n'a jamais besoin de la porte la mieux gardée.

### Le cahier des charges

Aux Réserves, il y a un seul poste, branché sur `Fa0/1`, et une seule sortie, `Gi0/1`. Il vous faut :

1. **un seul visage** sur la prise du poste, et la prise éteinte pour tout autre ;
2. **pas de commutateur** clandestin ;
3. **pas de faux standard** ni de voleur d'adresse ;
4. sur `R-RESERVES`, côté fibre : **rien que** le tunnel, OSPF, le ping, et le trafic du musée ;
5. la preuve que l'inventaire marche encore, et que la fibre est toujours chiffrée ;
6. un dernier essai depuis la galerie ;
7. tout **enregistré**, partout.

::: question
Dans quel VLAN sont-ils, aux Réserves ?
:::

Dans le VLAN 1 : il n'y a qu'une pièce, et nous ne l'avons jamais découpée. C'est donc lui qu'il faut protéger, et c'est aussi le premier chantier de l'an prochain.

À vous. La correction commence juste en dessous.

### Correction

La prise du poste, chapitres 28 et 30 :

```ios
SW-RESERVES>enable
SW-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-RESERVES(config)#interface FastEthernet0/1
SW-RESERVES(config-if)#switchport port-security
SW-RESERVES(config-if)#switchport port-security maximum 1
SW-RESERVES(config-if)#switchport port-security mac-address sticky
SW-RESERVES(config-if)#switchport port-security violation shutdown
SW-RESERVES(config-if)#spanning-tree portfast
%Warning: portfast should only be enabled on ports connected to a single
 host. Connecting hubs, concentrators, switches, bridges, etc... to this
 interface  when portfast is enabled, can cause temporary bridging loops.
 Use with CAUTION

%Portfast has been configured on FastEthernet0/1 but will only
 have effect when the interface is in a non-trunking mode.
SW-RESERVES(config-if)#spanning-tree bpduguard enable
SW-RESERVES(config-if)#end
```

Les imposteurs, chapitre 29 :

```ios
SW-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-RESERVES(config)#ip dhcp snooping
SW-RESERVES(config)#ip dhcp snooping vlan 1
SW-RESERVES(config)#no ip dhcp snooping information option
SW-RESERVES(config)#ip arp inspection vlan 1
SW-RESERVES(config)#interface GigabitEthernet0/1
SW-RESERVES(config-if)#ip dhcp snooping trust
SW-RESERVES(config-if)#ip arp inspection trust
SW-RESERVES(config-if)#exit
SW-RESERVES(config)#interface FastEthernet0/1
SW-RESERVES(config-if)#ip dhcp snooping limit rate 15
SW-RESERVES(config-if)#end
```

`Gi0/1`, vers le routeur, est la seule prise de confiance.

::: error
Si vous vous arrêtez là, tout semble marcher… pendant quelques minutes. Puis l'inventaire tombe. Relisez l'encadré du chapitre 29 : le poste des Réserves a une adresse **fixe**, il n'est donc dans aucun registre, et DAI jette tout ce qu'il annonce.
:::

Il faut l'inscrire à la main. Son visage :

```console
root@pc-reserves:~# ip -br link show eth0
eth0             UP             02:00:00:00:00:a9 <BROADCAST,UP,MULTICAST,LOWER_UP>
```

Et sa fiche, dans une liste d'un genre particulier, réservée à ARP. Cisco écrit le même visage autrement, par groupes de quatre :

```ios
SW-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-RESERVES(config)#arp access-list POSTE-INVENTAIRE
SW-RESERVES(config-ext-nacl)#permit ip host 10.2.0.10 mac host 0200.0000.00a9
SW-RESERVES(config-ext-nacl)#exit
SW-RESERVES(config)#ip arp inspection filter POSTE-INVENTAIRE vlan 1
SW-RESERVES(config)#end
```

La preuve, en obligeant le poste à tout oublier et à reposer ses questions :

```console
root@pc-reserves:~# ip neigh flush dev eth0; ping -c 2 10.2.0.1
PING 10.2.0.1 (10.2.0.1) 56(84) bytes of data.
64 bytes from 10.2.0.1: icmp_seq=1 ttl=255 time=0.032 ms
64 bytes from 10.2.0.1: icmp_seq=2 ttl=255 time=0.019 ms

--- 10.2.0.1 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.019/0.025/0.032/0.006 ms
```

La fibre, chapitre 31 :

```ios
R-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-RESERVES(config)#ip access-list extended ENTREE-FIBRE
R-RESERVES(config-ext-nacl)#permit esp any any
R-RESERVES(config-ext-nacl)#permit udp any any eq isakmp
R-RESERVES(config-ext-nacl)#permit ospf any any
R-RESERVES(config-ext-nacl)#permit icmp any any
R-RESERVES(config-ext-nacl)#permit ip 10.1.0.0 0.0.255.255 10.2.0.0 0.0.0.255
R-RESERVES(config-ext-nacl)#deny ip any any log
R-RESERVES(config-ext-nacl)#exit
R-RESERVES(config)#interface GigabitEthernet0/2
R-RESERVES(config-if)#ip access-group ENTREE-FIBRE in
R-RESERVES(config-if)#end
```

`esp`, ce sont les paquets chiffrés ; `isakmp`, leur négociation. La cinquième ligne vous a peut-être échappé : une fois déchiffré, un paquet repasse sous les yeux de la liste, avec son adresse d'origine. Sans elle, le tunnel monte, et rien n'en sort.

### Les preuves

```console
root@pc-reserves:~# ping -c 2 10.1.99.10
PING 10.1.99.10 (10.1.99.10) 56(84) bytes of data.
64 bytes from 10.1.99.10: icmp_seq=1 ttl=61 time=0.060 ms
64 bytes from 10.1.99.10: icmp_seq=2 ttl=61 time=0.060 ms

--- 10.1.99.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.060/0.060/0.060/0.000 ms
```

```ios
R-RESERVES#show crypto ipsec sa | include pkts encaps|pkts decaps
    #pkts encaps: 46, #pkts encrypt: 46, #pkts digest: 46
    #pkts decaps: 12, #pkts decrypt: 12, #pkts verify: 12
```

Et la chaise pliante, une dernière fois :

```console
root@pc-intrus:~# nmap -p 22,23 10.1.99.1
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-04 09:08 UTC
Note: Host seems down. If it is really up, but blocking our ping probes, try -Pn
Nmap done: 1 IP address (0 hosts up) scanned in 0.05 seconds
root@pc-intrus:~# ping -c 2 -W 1 10.1.50.20
PING 10.1.50.20 (10.1.50.20) 56(84) bytes of data.
From 10.1.40.1 icmp_seq=1 Packet filtered
From 10.1.40.13 icmp_seq=2 Destination Host Unreachable

--- 10.1.50.20 ping statistics ---
2 packets transmitted, 0 received, +2 errors, 100% packet loss, time 1000ms
```

Relisez la même commande au chapitre 27. Ce jour-là, il y avait une porte SSH et une caisse. Ce soir : *Host seems down*.

Le serveur, lui, voit tout :

```console
root@srv-musee:~# snmpget -v3 -l authPriv -u veilleur -a SHA -A Pendule-Auth-27 -x AES -X Pendule-Priv-27 10.1.100.2 1.3.6.1.2.1.1.5.0
iso.3.6.1.2.1.1.5.0 = STRING: "R-ORVALLE"
root@srv-musee:~# grep -l PSECURE /var/log/reseau/*.log 2>/dev/null | head -1; echo controle-termine
/var/log/reseau/10.1.99.3.log
controle-termine
```

Le routeur répond au veilleur, et la violation du chapitre 28 est archivée, avec son heure.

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

Votre laboratoire est maintenant dans l'état de `labs/04-fin-partie-4.json`.

Vendredi, seize heures. L'homme au stylo rouge range ses papiers. Il a trouvé deux écarts, et vous les aviez déjà écrits. Il serre la main d'Adèle, puis la vôtre, un peu plus longtemps.

Dans le local technique, Adèle prend le chiffon et efface la dernière ligne du tableau blanc. Il reste une trace rouge. Elle hésite, et décide de la laisser.

### En résumé

- On protège **tous** les équipements : l'intrus choisit le moins bien gardé.
- Une machine à adresse fixe s'inscrit à la main dans une liste ARP, sinon DAI la rend muette.
- Une liste posée sur un tunnel doit laisser passer ESP, ISAKMP, **et** le trafic déchiffré.
- Une protection s'ajoute avec sa preuve, positive et négative.
