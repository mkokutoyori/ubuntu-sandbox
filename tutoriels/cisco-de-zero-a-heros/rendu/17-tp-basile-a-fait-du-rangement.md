## TP : Basile a fait du rangement

Mercredi, neuf heures cinq. Le musée ouvre dans moins d'une heure, et trois personnes vous attendent devant le local technique.

« Je suis chez les visiteurs ! » dit Nour. « Mon poste a une adresse en 40.

— Moi, je n'ai plus rien du tout, dit Adèle.

— Et moi, ajoutez-vous après avoir essayé votre propre poste, j'ai la caisse, mais pas Internet. »

La quatrième personne se tient un peu en retrait, et regarde ses chaussures. « J'ai voulu aider, dit Basile. Hier soir. Tu avais tapé le mot de passe devant moi, alors… j'ai fait du rangement. »

### Jouer le rôle de Basile

Pour que l'exercice ait un sens, il faut que le réseau soit vraiment en panne. Collez ces commandes **sans les lire de trop près** : si vous avez suivi la partie 2, vous comprendriez tout de suite, et ce serait dommage.

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface FastEthernet0/1
SW-ACCUEIL(config-if)#switchport access vlan 40
SW-ACCUEIL(config-if)#end
*Jan  4 07:39:47.182: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#interface FastEthernet0/23
SW-COEUR(config-if)#switchport trunk allowed vlan 10,40,50,99
SW-COEUR(config-if)#interface vlan 20
SW-COEUR(config-if)#shutdown
*Jan  4 07:39:47.182: %LINK-5-CHANGED: Interface Vlan20, changed state to administratively down
*Jan  4 07:39:47.182: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan20, changed state to down
SW-COEUR(config-if)#end
*Jan  4 07:39:47.182: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#no access-list 1
R-ORVALLE(config)#access-list 1 permit 10.1.0.0 0.0.15.255
R-ORVALLE(config)#end
*Jan  4 07:39:47.182: %SYS-5-CONFIG_I: Configured from console by console
```

### Les symptômes

Chez Nour, on rend l'adresse et on en redemande une :

```powershell
PS C:\Users\Administrator> ipconfig /release
Windows IP Configuration

No operation can be performed on Ethernet 1 while it has its media disconnected.
No operation can be performed on Ethernet 2 while it has its media disconnected.
No operation can be performed on Ethernet 3 while it has its media disconnected.

Ethernet adapter Ethernet 0:

   Connection-specific DNS Suffix  . :
   Default Gateway . . . . . . . . . :
PS C:\Users\Administrator> ipconfig /renew
Windows IP Configuration

Ethernet adapter Ethernet 0:
   Connection-specific DNS Suffix  . :
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:74%2
   IPv4 Address. . . . . . . . . . . : 10.1.40.12
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 10.1.40.1
PS C:\Users\Administrator> ipconfig
Windows IP Configuration

Ethernet adapter Ethernet 0:

   Connection-specific DNS Suffix  . :
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:74%2
   IPv4 Address. . . . . . . . . . . : 10.1.40.12
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 10.1.40.1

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

Chez Adèle, la passerelle elle-même ne répond plus :

```powershell
PS C:\Users\User> ping -n 2 10.1.20.1
Pinging 10.1.20.1 with 32 bytes of data:
Request timed out.
Request timed out.

Ping statistics for 10.1.20.1:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

Et chez vous :

```console
root@pc-reseau:~# ping -c 2 -q 10.1.50.20
PING 10.1.50.20 (10.1.50.20) 56(84) bytes of data.

--- 10.1.50.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.053/0.053/0.053/0.000 ms
root@pc-reseau:~# ping -c 2 -q 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

### Votre mission

Trois plaintes. Peut-être trois pannes, peut-être davantage, peut-être moins. Trouvez les causes, réparez, prouvez, **enregistrez**.

Une règle : interdiction de regarder les commandes de Basile. Et une méthode, que nous développerons au chapitre 25 : **ne changez rien avant d'avoir trouvé**. Demandez-vous à chaque fois :

1. Ce poste est-il dans la bonne pièce ?
2. Sa pièce va-t-elle jusqu'au carrefour ?
3. Le carrefour a-t-il une porte dans cette pièce ?
4. Et au-delà, qui décide de laisser sortir ?

À vous. La correction commence juste en dessous.

### Correction

#### Nour, chez les visiteurs

Son poste a *bien* reçu une adresse : DHCP fonctionne. Mais c'est une adresse de la pièce 40, et au chapitre 13 nous avons appris que **c'est la prise qui décide**. Allons voir la prise.

```ios
SW-ACCUEIL#show vlan brief | include 10 |40 
10   BILLETTERIE                      active
40   VISITEURS                        active    Fa0/1, Fa0/2, Fa0/3
```

`Fa0/1` est rangée chez les visiteurs, et `BILLETTERIE` est vide.

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#interface FastEthernet0/1
SW-ACCUEIL(config-if)#switchport access vlan 10
SW-ACCUEIL(config-if)#end
*Jan  4 07:40:57.689: %SYS-5-CONFIG_I: Configured from console by console
```

```powershell
PS C:\Users\Administrator> ipconfig /release
Windows IP Configuration

No operation can be performed on Ethernet 1 while it has its media disconnected.
No operation can be performed on Ethernet 2 while it has its media disconnected.
No operation can be performed on Ethernet 3 while it has its media disconnected.

Ethernet adapter Ethernet 0:

   Connection-specific DNS Suffix  . :
   Default Gateway . . . . . . . . . :
PS C:\Users\Administrator> ipconfig /renew
Windows IP Configuration

Ethernet adapter Ethernet 0:
   Connection-specific DNS Suffix  . :
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:74%2
   IPv4 Address. . . . . . . . . . . : 10.1.10.11
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 10.1.10.1
PS C:\Users\Administrator> curl.exe -s http://10.1.50.20/
<html><body><h1>Musee des Automates - caisse et reservations</h1></body></html>
```

Une de moins. Remarquez au passage que cette « panne » a mis la billetterie dans le réseau des visiteurs pendant une nuit. Ce n'est plus seulement une panne : c'est un incident de sécurité.

#### Adèle, enfermée

Sa prise est dans le bon VLAN, le 20. Le problème est donc plus loin. On suit le chemin, et on interroge le carrefour sur deux points à la fois :

```ios
SW-COEUR#show ip interface brief | include Vlan
Vlan1                  unassigned      YES unset  administratively down down
Vlan10                 10.1.10.1       YES manual up                    up
Vlan20                 10.1.20.1       YES manual administratively down down
Vlan40                 10.1.40.1       YES manual up                    up
Vlan50                 10.1.50.1       YES manual up                    up
Vlan99                 10.1.99.1       YES manual up                    up
Vlan100                10.1.100.1      YES manual up                    up
SW-COEUR#show interfaces trunk
Port        Mode             Encapsulation  Status        Native vlan
Po1         on               802.1q         trunking      999
Fa0/23      on               802.1q         trunking      999

Port        Vlans allowed on trunk
Po1         10,20,40,50,99
Fa0/23      10,40,50,99

Port        Vlans allowed and active in management domain
Po1         10,20,40,50,99
Fa0/23      10,40,50,99

Port        Vlans in spanning tree forwarding state and not pruned
Po1         10,20,40,50,99
Fa0/23      10,40,50,99
```

**Deux** causes pour un seul symptôme :

- `Vlan20 … administratively down` : quelqu'un a fermé la porte de la pièce ;
- `Fa0/23  10,40,50,99` : le `20` manque dans la liste des VLAN admis sur le trunk de l'atelier.

::: warning
Voilà pourquoi on ne s'arrête pas à la première anomalie. Celui qui rallume `Vlan20` et s'en va, content de lui, revient dix minutes plus tard. **Une panne n'est réparée que lorsque l'utilisateur travaille.**
:::

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#interface vlan 20
SW-COEUR(config-if)#no shutdown
*Jan  4 07:41:57.694: %LINK-3-UPDOWN: Interface Vlan20, changed state to up
*Jan  4 07:41:57.694: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan20, changed state to up
SW-COEUR(config-if)#interface FastEthernet0/23
SW-COEUR(config-if)#switchport trunk allowed vlan add 20
SW-COEUR(config-if)#end
*Jan  4 07:41:57.694: %SYS-5-CONFIG_I: Configured from console by console
```

Le mot important est `add`. Sans lui, `switchport trunk allowed vlan 20` **remplacerait** la liste par le seul 20, et couperait d'un coup tous les autres. Ce mot oublié a mis plus d'une entreprise à l'arrêt.

```powershell
PS C:\Users\User> ping -n 4 10.1.50.20
Pinging 10.1.50.20 with 32 bytes of data:
Reply from 10.1.50.20: bytes=32 time<1ms TTL=63
Reply from 10.1.50.20: bytes=32 time<1ms TTL=63
Reply from 10.1.50.20: bytes=32 time<1ms TTL=63
Reply from 10.1.50.20: bytes=32 time<1ms TTL=63

Ping statistics for 10.1.50.20:
    Packets: Sent = 4, Received = 4, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

#### Vous, sans Internet

La caisse répond, donc le carrefour va bien. Nour, elle, a Internet : l'opérateur, le routeur et la route par défaut vont bien aussi. Qu'est-ce qui vous distingue de Nour, **au moment de sortir** ? L'adresse. Et qui regarde l'adresse, à la sortie ? Le NAT.

```ios
R-ORVALLE#show running-config | include ip nat inside source
ip nat inside source list 1 interface GigabitEthernet0/0 overload
R-ORVALLE#show access-lists 1
Standard IP access list 1
    10 permit 10.1.0.0, wildcard bits 0.0.15.255
```

`10.1.0.0`, avec un masque générique `0.0.15.255` : la liste désigne les adresses de `10.1.0.0` à `10.1.15.255`. La pièce 10 y est. La 20, la 40, la 50 et la vôtre, la 99, n'y sont pas. Ces postes sortaient donc sans être traduits, et leurs réponses se perdaient, comme au chapitre 6.

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#no access-list 1
R-ORVALLE(config)#access-list 1 permit 10.1.0.0 0.0.255.255
R-ORVALLE(config)#end
*Jan  4 07:42:57.699: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@pc-reseau:~# ping -c 2 -q 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.043/0.043/0.043/0.000 ms
```

::: question
On retape toute la liste ?
:::

Sur une liste numérotée classique, `no access-list 1` l'efface **entièrement**. Avec une seule ligne, c'est sans conséquence. Avec quarante, c'est une très mauvaise idée, et le chapitre 31 vous montrera les listes nommées, qui s'éditent ligne par ligne.

#### Rien d'autre ?

On vérifie aussi ce dont personne ne s'est plaint, par exemple les Réserves :

```ios
R-RESERVES#ping 10.1.50.20 source GigabitEthernet0/1
Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 10.1.50.20, timeout is 2 seconds:
Packet sent with a source address of 10.2.0.1
!!!!!
Success rate is 100 percent (5/5), round-trip min/avg/max = 0/0/0 ms
```

Et on enregistre, sur les six équipements :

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

### La morale

Neuf heures quarante. Nour vend ses premiers billets, Adèle lit ses courriels, et Basile vous a apporté un café.

« Comment as-tu su que c'était moi ? demande-t-il.

— Tu me l'as dit.

— Et si je ne l'avais pas dit ? »

Bonne question. *Vous ne l'auriez jamais su.* Le journal des équipements dit « configuré depuis la console, par la console ». Pas de nom, pas d'heure fiable, et rien n'est conservé quelque part. Quatre personnes connaissent désormais le mot de passe `Automate-1874`, et il donne à chacune **tous** les pouvoirs.

Le réseau est construit. Il n'est pas encore administré.

### Point de contrôle

Votre laboratoire est maintenant dans l'état de `labs/02-fin-partie-2.json`.

### En résumé

- On suit le chemin du paquet : la prise, le trunk, la porte, la sortie.
- Un symptôme peut avoir plusieurs causes ; on vérifie avec l'utilisateur, pas avec la commande.
- `switchport trunk allowed vlan add` ajoute ; sans `add`, on remplace.
- Un mot de passe partagé, c'est la certitude de ne jamais savoir qui a fait quoi.
