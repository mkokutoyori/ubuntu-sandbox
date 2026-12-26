# Partie 4 : Attaquer, puis défendre {.part}

::: part-intro
Un cadenas se juge avec un passe-partout, pas avec un regard. Dans cette partie, nous nous asseyons à la place de l'intrus, nous essayons, nous constatons, et nous refermons. Une attaque, une défense, une preuve.
:::

## Dans la peau de l'intrus

« J'aimerais que vous nous attaquiez. » Adèle a signé une feuille, une vraie, avec une date, une liste d'adresses et une heure de fin.

::: warning
Cette feuille n'est pas un détail du récit. Tester un réseau sans l'**accord écrit** de son propriétaire est un délit, même « pour rendre service », même sans rien casser. Tout ce qui suit se fait dans le laboratoire, ou sur un réseau dont vous avez l'autorisation.
:::

Vous prenez une chaise pliante et vous vous installez dans la galerie, sous l'écrivain à plume, là où un garçon de treize ans s'est assis avant vous. Sur la troisième prise, `PC-INTRUS`.

### Premier geste : se brancher

```console
root@pc-intrus:~# ip -br addr show eth0
eth0             UP             fe80::ff:fe00:7c/64
root@pc-intrus:~# dhclient -v eth0 2>&1 | tail -2
DHCPACK of 10.1.40.11 from 10.1.40.1 (xid=0xe1759b30)
bound to 10.1.40.11 -- renewal in 3600 seconds.
root@pc-intrus:~# ip -br addr show eth0
eth0             UP             10.1.40.11/24 fe80::ff:fe00:7c/64
```

Un câble, une commande, et le réseau vous accueille. Depuis la partie 2, vous arrivez dans la pièce des visiteurs, et non plus au milieu de la caisse. C'est déjà beaucoup. Est-ce assez ?

### Deuxième geste : faire le tour de la pièce

```console
root@pc-intrus:~# nmap -sn 10.1.40.0/24
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-04 09:02 UTC
Nmap scan report for _gateway (10.1.40.1)
Host is up (0.000023s latency).
MAC Address: 02:00:00:00:00:26 (Unknown)

Nmap scan report for pc-intrus (10.1.40.11)
Host is up.

Nmap done: 256 IP addresses (2 hosts up) scanned in 12.80 seconds
```

`nmap -sn` frappe aux 254 portes de la rue. Ici, une seule répond : la passerelle. (`_gateway`, « passerelle » en anglais, est le surnom qu'Ubuntu donne à l'adresse par laquelle il sort de son réseau ; personne ne l'a configuré.) Essayons plutôt ce qu'il y a **derrière** elle :

```console
root@pc-intrus:~# nmap -F 10.1.40.1
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-04 09:02 UTC
Nmap scan report for _gateway (10.1.40.1)
Host is up (0.000023s latency).
Not shown: 99 closed tcp ports (reset)
PORT   STATE SERVICE
22/tcp open  ssh
MAC Address: 02:00:00:00:00:26 (Unknown)

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
root@pc-intrus:~# nmap -p 22,80,1812 10.1.50.20
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-04 09:02 UTC
Nmap scan report for 10.1.50.20
Host is up (0.000056s latency).
PORT     STATE  SERVICE
22/tcp   open   ssh
80/tcp   open   http
1812/tcp closed unknown

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
```

Trois informations, en quelques secondes :

- la passerelle, qui est aussi le cœur du réseau, montre sa porte SSH à toute la galerie ;
- le serveur du musée aussi ;
- et il fait tourner un site web. Lequel ?

```console
root@pc-intrus:~# curl -s http://10.1.50.20/ | head -1
<html><body><h1>Musee des Automates - caisse et reservations</h1></body></html>
```

::: question
Mais… les VLAN ne devaient-ils pas empêcher ça ?
:::

Non, et c'est *le* malentendu du métier. Un VLAN sépare les pièces ; le routage, au chapitre 12, a percé une porte entre elles, **pour tout le monde**. Une porte sans serrure n'est pas une protection, c'est un couloir. C'est ce que disait, en rouge, le tableau blanc : `SERRURE GALERIE`.

### Troisième geste : se taire et écouter

Un bon intrus fait peu de bruit. Il pose une oreille, attend une demi-minute, et relit :

```console
root@pc-intrus:~# tcpdump -i eth0 -w ecoute.pcap &
[1] 68
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@pc-intrus:~# kill %1; sleep 1
21 packets captured
21 packets received by filter
0 packets dropped by kernel
[1]+  Done                    tcpdump -i eth0 -w ecoute.pcap
root@pc-intrus:~# tcpdump -n -e -r ecoute.pcap "ether dst 01:80:c2:00:00:00" | head -2
reading from file ecoute.pcap, link-type EN10MB (Ethernet), snapshot length 262144
09:03:00.011117 02:00:00:00:00:42 > 01:80:c2:00:00:00, 802.3, length 39: LLC, dsap STP (0x42) Individual, ssap STP (0x42) Command, ctrl 0x03: STP 802.1w, Rapid STP, Flags [Learn, Forward], bridge-id 8028.02:00:00:00:00:ec.8002, length 36
09:03:02.011257 02:00:00:00:00:42 > 01:80:c2:00:00:00, 802.3, length 39: LLC, dsap STP (0x42) Individual, ssap STP (0x42) Command, ctrl 0x03: STP 802.1w, Rapid STP, Flags [Learn, Forward], bridge-id 8028.02:00:00:00:00:ec.8002, length 36
```

```console
root@pc-intrus:~# tcpdump -n -v -r ecoute.pcap -c 1 "ether host 01:00:0c:cc:cc:cc"
reading from file ecoute.pcap, link-type EN10MB (Ethernet), snapshot length 262144
09:03:28.013035 DTPv1, length 26
	Domain (0x0001) TLV, length 5,
	Status (0x0002) TLV, length 5, 0x2
	DTP type (0x0003) TLV, length 5, 0x20
	Neighbor (0x0004) TLV, length 10, 02:00:00:00:00:42
```

Le commutateur est bavard. Les premières lignes viennent de **spanning-tree** : il nous dit qui commande. Les suivantes viennent de **DTP**, le protocole qui propose de transformer une prise en trunk. À la place d'un visiteur, c'est une invitation : *et si je répondais oui ?*

### Quatrième geste : changer de visage

Une adresse MAC est imprimée dans la carte. Imprimée… au crayon :

```console
root@pc-intrus:~# ip link set eth0 down; macchanger -r eth0 | tail -1; ip link set eth0 up
New MAC:       8e:4d:b7:78:e2:a3 (unknown)
root@pc-intrus:~# dhclient eth0 2>/dev/null; ip -br addr show eth0
eth0             UP             10.1.40.12/24 fe80::ff:fe00:7c/64
```

```console
root@pc-intrus:~# ip link set eth0 down; macchanger -p eth0 | tail -1; ip link set eth0 up
New MAC:       02:00:00:00:01:28 (unknown)
root@pc-intrus:~# dhclient eth0 2>/dev/null; ip -br addr show eth0
eth0             UP             10.1.40.13/24 fe80::ff:fe00:7c/64
```

Un visage neuf, et le réseau vous sert une adresse neuve, sans sourciller. Tout ce qui repose sur « je reconnais cette adresse MAC » repose sur la bonne foi de celui qui la présente.

On peut aller plus loin : présenter non pas un visage, mais dix mille à la minute. Le carnet du commutateur, lui, a une taille :

```ios
SW-ACCUEIL>enable
SW-ACCUEIL#show mac address-table count | include Total|40 
40            3
Total Mac Addresses for this criterion: 13
```

Quand il est plein, il ne sait plus où livrer, et il fait ce qu'il fait toujours dans le doute (chapitre 5) : il **inonde**. Le commutateur redevient une simple multiprise, et chacun reçoit le courrier des autres. L'attaque s'appelle l'*inondation MAC*, et elle tient en une ligne.

### Le rapport de l'intrus

Vous rendez votre chaise pliante, et un tableau :

| Ce que j'ai trouvé | Ce que je pourrais en faire | Chapitre |
|---|---|---|
| n'importe quel visage est accepté | saturer le carnet, me faire passer pour un autre | 28 |
| n'importe qui peut répondre aux postes | jouer le standard, ou la passerelle | 29 |
| les prises parlent spanning-tree et DTP | devenir la racine, ou un trunk | 30 |
| la galerie voit la caisse et l'administration | m'y promener | 31 |
| aucun contrôle vers et depuis Internet | faire sortir ce que je trouve | 32 |
| la porte des équipements est visible | essayer des mots de passe, l'inonder | 33 |
| les routeurs croient leurs voisins sur parole | leur donner une fausse carte | 34 |
| les Réserves parlent en clair | écouter la fibre | 35 |

Adèle lit la feuille jusqu'en bas, puis la relit.

« Par quoi commence-t-on ?

— Par la prise. »

### Exercice

Sans toucher à rien, répondez à la place de l'intrus : parmi ces huit lignes, laquelle demande **le moins** de compétences, et laquelle fait **le plus** de dégâts ? Les deux réponses, ensemble, donnent l'ordre des travaux.

::: info
**Correction.** La plus facile : se promener jusqu'à la caisse, il suffit d'un navigateur. La plus coûteuse : jouer la passerelle, car tout le trafic de la pièce passe alors par l'intrus. On classe toujours un risque selon ces deux axes, la *facilité* et la *conséquence* ; un auditeur ne fait rien d'autre, avec un tableau plus joli.
:::

### En résumé

- On n'attaque que ce que l'on a l'autorisation **écrite** d'attaquer.
- Un VLAN sépare, il ne filtre pas : le routage ouvre une porte à tout le monde.
- Une prise d'accès ordinaire en dit long à qui sait se taire.
- Une adresse MAC se change en une commande. Ce n'est pas une identité.
