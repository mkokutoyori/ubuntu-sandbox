## TP : le grand ménage du lundi

Dix-sept heures. Adèle passe la tête dans le local technique : « Alors ? »

Deux équipements sur sept ont reçu leur configuration de base. Les cinq autres laissent encore entrer n'importe qui, avec les pleins pouvoirs, et Alice, Bob, Carl et Dave y ont toujours leur fauteuil. Demain mardi, jour de fermeture, nous aurons le réseau pour nous. Raison de plus pour ne pas le laisser ouvert cette nuit.

C'est le moment de travailler seul. Voici le cahier des charges.

### Le cahier des charges

**1. La configuration de référence.** Tous les équipements du musée doivent recevoir la même : `SW-ACCUEIL`, `SW-ATELIER`, `R-SECOURS`, `R-RESERVES` et `SW-RESERVES`. Aucun compte fantôme, pas de traduction des fautes de frappe, les mots de passe brouillés, `enable secret`, la bannière, et la console réglée.

**2. Une adresse pour chaque commutateur du musée.** `SW-ACCUEIL` prend `192.168.1.3` et `SW-ATELIER` prend `192.168.1.4`.

**3. Des étiquettes.** Chaque prise de `SW-COEUR`, de `SW-ACCUEIL` et de `SW-RESERVES` où un câble est branché doit dire où il va.

**4. De la mémoire.** Tout est enregistré, partout, y compris sur `R-ORVALLE` que nous avons modifié depuis.

**5. Des preuves.** Depuis `PC-RESEAU`, en une seule commande, montrez que la passerelle, les trois commutateurs et le serveur répondent.

::: question
Un commutateur a besoin d'une passerelle, lui aussi ?
:::

Bonne question, et c'est le petit piège du TP. Pour répondre à une machine de sa propre rue, non. Pour répondre à quelqu'un qui vient d'ailleurs, oui, comme n'importe quel poste. La commande est `ip default-gateway`, en configuration globale. Prenez l'habitude de la mettre dès maintenant : dans la partie 2, vos commutateurs ne seront plus dans la même rue que tout le monde.

Deux aides, et je vous laisse :

- vous avez gardé la configuration de référence dans un fichier texte ? **Collez-la** ;
- `interface range FastEthernet0/21 - 22` ouvre le tiroir de plusieurs prises à la fois.

À vous. La correction commence juste en dessous.

### Correction

#### Les commutateurs du musée

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#no ip domain-lookup
SW-ACCUEIL(config)#no username alice
SW-ACCUEIL(config)#no username bob
SW-ACCUEIL(config)#no username carl
SW-ACCUEIL(config)#no username dave
SW-ACCUEIL(config)#service password-encryption
SW-ACCUEIL(config)#enable secret Automate-1874
SW-ACCUEIL(config)#banner motd #Musee des Automates - acces reserve au personnel autorise#
SW-ACCUEIL(config)#line console 0
SW-ACCUEIL(config-line)#logging synchronous
SW-ACCUEIL(config-line)#exec-timeout 10 0
SW-ACCUEIL(config-line)#exit
SW-ACCUEIL(config)#interface vlan 1
SW-ACCUEIL(config-if)#ip address 192.168.1.3 255.255.255.0
SW-ACCUEIL(config-if)#no shutdown
*Jan  4 07:30:14.017: %LINK-3-UPDOWN: Interface Vlan1, changed state to up
*Jan  4 07:30:14.017: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan1, changed state to up
SW-ACCUEIL(config-if)#exit
SW-ACCUEIL(config)#ip default-gateway 192.168.1.1
SW-ACCUEIL(config)#interface FastEthernet0/1
SW-ACCUEIL(config-if)#description Billetterie
SW-ACCUEIL(config-if)#interface range FastEthernet0/2 - 3
SW-ACCUEIL(config-if-range)#description Prises de la galerie
SW-ACCUEIL(config-if-range)#interface range FastEthernet0/21 - 22
SW-ACCUEIL(config-if-range)#description Vers SW-COEUR
SW-ACCUEIL(config-if-range)#interface FastEthernet0/24
SW-ACCUEIL(config-if)#description Vers SW-ATELIER
SW-ACCUEIL(config-if)#end
*Jan  4 07:30:14.017: %SYS-5-CONFIG_I: Configured from console by console
SW-ACCUEIL#write memory
Building configuration...
[OK]
```

```ios
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#no ip domain-lookup
SW-ATELIER(config)#no username alice
SW-ATELIER(config)#no username bob
SW-ATELIER(config)#no username carl
SW-ATELIER(config)#no username dave
SW-ATELIER(config)#service password-encryption
SW-ATELIER(config)#enable secret Automate-1874
SW-ATELIER(config)#banner motd #Musee des Automates - acces reserve au personnel autorise#
SW-ATELIER(config)#line console 0
SW-ATELIER(config-line)#logging synchronous
SW-ATELIER(config-line)#exec-timeout 10 0
SW-ATELIER(config-line)#exit
SW-ATELIER(config)#interface vlan 1
SW-ATELIER(config-if)#ip address 192.168.1.4 255.255.255.0
SW-ATELIER(config-if)#no shutdown
*Jan  4 07:30:14.017: %LINK-3-UPDOWN: Interface Vlan1, changed state to up
*Jan  4 07:30:14.017: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan1, changed state to up
SW-ATELIER(config-if)#exit
SW-ATELIER(config)#ip default-gateway 192.168.1.1
SW-ATELIER(config)#end
*Jan  4 07:30:14.017: %SYS-5-CONFIG_I: Configured from console by console
SW-ATELIER#write memory
Building configuration...
[OK]
```

La première moitié est identique, au caractère près. C'est tout l'intérêt : dans six mois, quand un équipement se comportera bizarrement, vous saurez que ce n'est pas *cette* partie-là qui diffère.

#### Les routeurs et les Réserves

```ios
R-SECOURS>enable
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#no ip domain-lookup
R-SECOURS(config)#no username alice
R-SECOURS(config)#no username bob
R-SECOURS(config)#no username carl
R-SECOURS(config)#no username dave
R-SECOURS(config)#service password-encryption
R-SECOURS(config)#enable secret Automate-1874
R-SECOURS(config)#banner motd #Musee des Automates - acces reserve au personnel autorise#
R-SECOURS(config)#line console 0
R-SECOURS(config-line)#logging synchronous
R-SECOURS(config-line)#exec-timeout 10 0
R-SECOURS(config-line)#exit
R-SECOURS(config)#end
*Jan  4 07:30:14.017: %SYS-5-CONFIG_I: Configured from console by console
R-SECOURS#write memory
Building configuration...
[OK]
```

```ios
R-RESERVES#enable
R-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-RESERVES(config)#no ip domain-lookup
R-RESERVES(config)#no username alice
R-RESERVES(config)#no username bob
R-RESERVES(config)#no username carl
R-RESERVES(config)#no username dave
R-RESERVES(config)#service password-encryption
R-RESERVES(config)#enable secret Automate-1874
R-RESERVES(config)#banner motd #Musee des Automates - acces reserve au personnel autorise#
R-RESERVES(config)#line console 0
R-RESERVES(config-line)#logging synchronous
R-RESERVES(config-line)#exec-timeout 10 0
R-RESERVES(config-line)#exit
R-RESERVES(config)#end
*Jan  4 07:30:14.017: %SYS-5-CONFIG_I: Configured from console by console
R-RESERVES#write memory
Building configuration...
[OK]
```

```ios
SW-RESERVES>enable
SW-RESERVES#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-RESERVES(config)#no ip domain-lookup
SW-RESERVES(config)#no username alice
SW-RESERVES(config)#no username bob
SW-RESERVES(config)#no username carl
SW-RESERVES(config)#no username dave
SW-RESERVES(config)#service password-encryption
SW-RESERVES(config)#enable secret Automate-1874
SW-RESERVES(config)#banner motd #Musee des Automates - acces reserve au personnel autorise#
SW-RESERVES(config)#line console 0
SW-RESERVES(config-line)#logging synchronous
SW-RESERVES(config-line)#exec-timeout 10 0
SW-RESERVES(config-line)#exit
SW-RESERVES(config)#interface GigabitEthernet0/1
SW-RESERVES(config-if)#description Vers R-RESERVES
SW-RESERVES(config-if)#interface FastEthernet0/1
SW-RESERVES(config-if)#description Poste des Reserves
SW-RESERVES(config-if)#end
*Jan  4 07:30:14.017: %SYS-5-CONFIG_I: Configured from console by console
SW-RESERVES#write memory
Building configuration...
[OK]
```

`R-SECOURS` n'a toujours aucune adresse, et c'est normal : la doublure n'entre en scène qu'au chapitre 16. Mais elle a sa serrure. Un équipement qui ne sert à rien *pour l'instant* est exactement celui qu'on oublie de protéger.

#### Les étiquettes du cœur

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#interface FastEthernet0/1
SW-COEUR(config-if)#description SRV-MUSEE
SW-COEUR(config-if)#interface range FastEthernet0/21 - 22
SW-COEUR(config-if-range)#description Vers SW-ACCUEIL
SW-COEUR(config-if-range)#interface FastEthernet0/23
SW-COEUR(config-if)#description Vers SW-ATELIER
SW-COEUR(config-if)#interface GigabitEthernet0/1
SW-COEUR(config-if)#description Vers R-ORVALLE
SW-COEUR(config-if)#interface GigabitEthernet0/2
SW-COEUR(config-if)#description Vers R-SECOURS
SW-COEUR(config-if)#end
*Jan  4 07:30:14.017: %SYS-5-CONFIG_I: Configured from console by console
SW-COEUR#write memory
Building configuration...
[OK]
```

```ios
R-ORVALLE#write memory
Building configuration...
[OK]
```

#### Les preuves

```console
root@pc-reseau:~# for ip in 192.168.1.1 192.168.1.2 192.168.1.3 192.168.1.4 192.168.1.20; do echo "$ip : $(ping -c 2 -q $ip | grep packets)"; done
192.168.1.1 : 2 packets transmitted, 2 received, 0% packet loss, time 1000ms
192.168.1.2 : 2 packets transmitted, 2 received, 0% packet loss, time 1000ms
192.168.1.3 : 2 packets transmitted, 2 received, 0% packet loss, time 1000ms
192.168.1.4 : 2 packets transmitted, 2 received, 0% packet loss, time 1000ms
192.168.1.20 : 2 packets transmitted, 2 received, 0% packet loss, time 1000ms
```

Une boucle, cinq adresses, cinq fois `0% packet loss`. Et pour vérifier qu'un fantôme ne s'est pas caché quelque part, on demande à chaque machine :

```ios
SW-ATELIER#show running-config | include username|enable
enable secret 5 $1$97377efa$NpOU71zTYg.IacgPnDG2s0
```

Une seule ligne, le secret. Si vous voyez encore un `username`, vous savez qui a laissé la porte ouverte.

::: error
**`Success rate is 0 percent` vers un commutateur, alors que tout est branché ?** Trois suspects, dans l'ordre : l'interface `vlan 1` est restée éteinte (`no shutdown`), le masque est faux, ou deux équipements portent la même adresse. `show ip interface brief` règle les deux premiers cas d'un coup d'œil.
:::

### Point de contrôle

Votre laboratoire est maintenant dans l'état de `labs/01-fin-partie-1.json`.

Adèle relit le tableau blanc, et coche elle-même la première ligne. « Un nom, une serrure, une mémoire. Et la caisse ?

— La caisse est toujours visible depuis la galerie. Demain, on construit les murs. »

### En résumé

- La configuration de référence se **colle**, elle ne se retape pas : c'est ainsi que sept machines restent identiques.
- Un équipement en réserve se protège comme les autres.
- Un commutateur a besoin d'une passerelle (`ip default-gateway`) dès qu'on l'administre depuis un autre réseau.
- Un travail n'est fini que lorsqu'il est enregistré **et** vérifié.
