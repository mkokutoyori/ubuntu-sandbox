## Le standard : DHCP

Il reste deux postes sans adresse valable, celui de Nour et celui d'Adèle, plus tous les visiteurs présents et à venir. Vous pourriez les faire un par un. Puis recommencer au prochain ordinateur. Puis chercher qui a pris l'adresse de qui, un vendredi.

### Demander son adresse

**DHCP** (*Dynamic Host Configuration Protocol*) est le standard téléphonique du réseau. Un poste qui s'allume ne sait rien : ni qui il est, ni où il est, ni à qui parler. Alors il crie, et la conversation tient en quatre répliques :

<figure><img src="figures/dora.svg" alt="Découverte, offre, demande, accusé : les quatre messages de DHCP"/><figcaption>Quatre messages, et le poste a une adresse, un masque, une passerelle</figcaption></figure>

Les Anglais retiennent l'initiale de chaque message, *Discover, Offer, Request, Acknowledge* : **DORA**.

::: question
Pourquoi redemander (*Request*), puisqu'on vient de lui offrir une adresse ?
:::

Parce qu'il peut y avoir plusieurs standards, donc plusieurs offres. Le poste annonce à tout le monde laquelle il prend, et les autres remballent la leur. Gardez cette phrase dans un coin de votre tête : *le poste accepte l'offre de n'importe qui*. Quelqu'un s'en servira, au chapitre 29.

### Installer le standard

Le premier message est une diffusion : elle ne sort donc pas du VLAN. Cela tombe bien, `SW-COEUR` a une patte dans chacun. C'est lui qui tiendra le standard.

D'abord, ce qu'il ne faut **pas** distribuer :

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#ip dhcp excluded-address 10.1.10.1 10.1.10.10
SW-COEUR(config)#ip dhcp excluded-address 10.1.20.1 10.1.20.10
SW-COEUR(config)#ip dhcp excluded-address 10.1.40.1 10.1.40.10
SW-COEUR(config)#end
*Jan  4 07:34:46.391: %SYS-5-CONFIG_I: Configured from console by console
```

Les dix premières adresses de chaque réseau sont réservées : la passerelle, et de la marge pour une imprimante ou une borne à adresse fixe. Puis un carnet d'adresses par pièce :

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#ip dhcp pool BILLETTERIE
SW-COEUR(dhcp-config)#network 10.1.10.0 255.255.255.0
SW-COEUR(dhcp-config)#default-router 10.1.10.1
SW-COEUR(dhcp-config)#ip dhcp pool DIRECTION
SW-COEUR(dhcp-config)#network 10.1.20.0 255.255.255.0
SW-COEUR(dhcp-config)#default-router 10.1.20.1
SW-COEUR(dhcp-config)#ip dhcp pool VISITEURS
SW-COEUR(dhcp-config)#network 10.1.40.0 255.255.255.0
SW-COEUR(dhcp-config)#default-router 10.1.40.1
SW-COEUR(dhcp-config)#end
*Jan  4 07:34:46.391: %SYS-5-CONFIG_I: Configured from console by console
```

- `ip dhcp pool` ouvre un carnet, dont le nom n'est là que pour vous ;
- `network` dit quelles adresses il contient. **Et c'est aussi ce qui relie le carnet à la pièce** : le standard choisit le carnet dont le réseau correspond à l'interface par laquelle la demande est arrivée ;
- `default-router` est la passerelle à annoncer.

::: warning
Excluez **avant** de créer le carnet. Entre les deux commandes, le standard est déjà ouvert, et il pourrait donner l'adresse d'une imprimante au premier venu.
:::

### Nour décroche

Sur `PC-BILLETTERIE`, dans un PowerShell lancé en administrateur, on renonce à l'adresse fixe :

```powershell
PS C:\Users\Administrator> netsh interface ipv4 set address name="Ethernet 0" source=dhcp
PS C:\Users\Administrator> ipconfig
Windows IP Configuration

Ethernet adapter Ethernet 0:

   Connection-specific DNS Suffix  . :
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:74%2
   IPv4 Address. . . . . . . . . . . : 10.1.10.11
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 10.1.10.1

Ethernet adapter Ethernet 1:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

Ethernet adapter Ethernet 2:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

Ethernet adapter Ethernet 3:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected
```

`10.1.10.11` : la première adresse libre après les dix réservées. Et la passerelle est arrivée avec.

Sur `PC-VISITEUR`, sous Linux, demandons la version bavarde :

```console
root@pc-visiteur:~# ip address flush dev eth0
root@pc-visiteur:~# dhclient -v eth0
Internet Systems Consortium DHCP Client 4.4.1
Copyright 2004-2018 Internet Systems Consortium.
All rights reserved.
For info, please visit https://www.isc.org/software/dhcp/

Listening on LPF/eth0/02:00:00:00:00:78
Sending on   LPF/eth0/02:00:00:00:00:78
Sending on   Socket/fallback
DHCPDISCOVER on eth0 to 255.255.255.255 port 67 interval 3 (xid=0xb4ba8988)
DHCPOFFER of 10.1.40.11 from 10.1.40.1
DHCPREQUEST for 10.1.40.11 on eth0 to 255.255.255.255 port 67 (xid=0xb4ba8988)
DHCPACK of 10.1.40.11 from 10.1.40.1 (xid=0xb4ba8988)
bound to 10.1.40.11 -- renewal in 43200 seconds.
```

Les quatre répliques de DORA, en direct. Le visiteur est dans la même prise que toujours, mais il a obtenu une adresse en `10.1.40.x` : c'est le numéro de sa prise, et lui seul, qui en a décidé. **Il n'a pas choisi sa pièce.**

```ios
SW-COEUR#show ip dhcp binding
Bindings from all pools not associated with VRF:
IP address          Client-ID/              Lease expiration        Type
                    Hardware address/
                    User name
10.1.10.11          0102.0000.0000.74       Jan 05 2027 07:34 AM    Automatic
10.1.40.11          0102.0000.0000.78       Jan 05 2027 07:34 AM    Automatic
```

Le registre du standard : quelle adresse, à quelle carte réseau, jusqu'à quand. En cas d'incident, c'est ici qu'on répond à « qui avait `10.1.40.11` mardi à onze heures ? ». (L'identifiant commence par `01`, qui veut dire « Ethernet », suivi de l'adresse MAC.)

### La bonne et la mauvaise nouvelle

La bonne :

```powershell
PS C:\Users\Administrator> curl.exe -s http://10.1.50.20/
<html><body><h1>Musee des Automates - caisse et reservations</h1></body></html>
```

Nour a retrouvé sa caisse. La mauvaise, vous l'avez peut-être vue venir :

```console
root@pc-visiteur:~# curl -s http://10.1.50.20/
<html><body><h1>Musee des Automates - caisse et reservations</h1></body></html>
```

« Mais… il la voit *toujours* ! » s'étrangle Adèle.

::: question
Alors tout ça pour rien ?
:::

Au contraire. Hier, le visiteur était **dans la pièce** de la caisse, et rien au monde ne pouvait l'empêcher de lui parler. Aujourd'hui, il est dans la sienne, et pour atteindre la caisse il doit passer par une porte : `SW-COEUR`. Cette porte est grande ouverte, parce que nous venons de la percer et que nous n'y avons pas encore mis de serrure. Mais elle existe, et il n'y en a qu'une.

« Quand, la serrure ?

— Quand tout marchera. On ne verrouille pas une maison dont on n'a pas fini les couloirs, on y resterait enfermés. C'est la partie 4. En attendant, la galerie reste fermée. »

Elle griffonne sur le tableau blanc, en rouge : **SERRURE GALERIE**.

### Un standard pour plusieurs étages

Et si le standard se trouvait ailleurs, sur un serveur dans une autre pièce ? La diffusion n'y arriverait pas. On charge alors la passerelle de **relayer** la demande, avec une ligne sur l'interface du VLAN concerné :

```ios
interface vlan 10
 ip helper-address 10.1.50.20
```

C'est l'organisation habituelle des grands réseaux : un serveur DHCP central, et un relais dans chaque VLAN. Nous n'en avons pas besoin ici.

::: error
**Le poste a une adresse en `169.254.x.x`.** Il a crié, et personne n'a répondu : c'est l'adresse qu'il se donne à lui-même, faute de mieux. Vérifiez dans l'ordre : le VLAN de la prise, l'interface `vlan` du standard (`up/up` ?), le réseau du carnet, puis s'il reste des adresses libres (`show ip dhcp pool`).
:::

### Exercice

Adèle n'a pas encore d'adresse. Donnez-lui-en une. Puis réfléchissez aux visiteurs : ils passent une heure au musée, et leur adresse leur est réservée pour une journée entière. Un jour d'affluence, le carnet pourrait être vide. Réduisez leur **bail** à deux heures. (Indice : `lease` prend des jours, puis des heures.)

::: info
**Correction.**

```powershell
PS C:\Users\Administrator> netsh interface ipv4 set address name="Ethernet 0" source=dhcp
PS C:\Users\Administrator> ipconfig
Windows IP Configuration

Ethernet adapter Ethernet 0:

   Connection-specific DNS Suffix  . :
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:80%2
   IPv4 Address. . . . . . . . . . . : 10.1.20.11
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 10.1.20.1

Ethernet adapter Ethernet 1:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

Ethernet adapter Ethernet 2:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

Ethernet adapter Ethernet 3:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected
```

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#ip dhcp pool VISITEURS
SW-COEUR(dhcp-config)#lease 0 2
SW-COEUR(dhcp-config)#end
*Jan  4 07:34:46.393: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
SW-COEUR#show running-config | section dhcp
ip dhcp excluded-address 10.1.10.1 10.1.10.10
ip dhcp excluded-address 10.1.20.1 10.1.20.10
ip dhcp excluded-address 10.1.40.1 10.1.40.10
!
ip dhcp pool BILLETTERIE
 network 10.1.10.0 255.255.255.0
 default-router 10.1.10.1
!
ip dhcp pool DIRECTION
 network 10.1.20.0 255.255.255.0
 default-router 10.1.20.1
!
ip dhcp pool VISITEURS
 network 10.1.40.0 255.255.255.0
 default-router 10.1.40.1
 lease 0 2
!
```

`lease 0 2` : zéro jour, deux heures. Les postes déjà servis gardent leur ancien bail jusqu'à ce qu'ils le renouvellent, à la moitié de sa durée.
:::

### En résumé

- DHCP distribue adresse, masque et passerelle en quatre messages : **DORA**.
- On exclut d'abord les adresses fixes, puis on crée un `ip dhcp pool` par réseau.
- C'est le VLAN de la prise qui décide de l'adresse, pas le poste.
- `show ip dhcp binding` dit qui a quoi, et depuis quand : un registre précieux après un incident.
- `ip helper-address` relaie les demandes vers un serveur situé ailleurs.
- Router entre les pièces rétablit le passage pour **tout le monde** : il faudra filtrer.
