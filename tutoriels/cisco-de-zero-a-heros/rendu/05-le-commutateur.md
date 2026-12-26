## Le commutateur, ce facteur discret

Nour vous arrête dans le couloir. « Dites, quand je clique sur la caisse, comment le câble sait-il que c'est pour le serveur et pas pour madame Montreuil ? »

Le câble ne sait rien. Mais le commutateur, lui, tient un carnet.

### Deux adresses pour une machine

Nous connaissons l'adresse IP. Chaque carte réseau en porte une seconde, gravée en usine : l'adresse **MAC**. Six octets, écrits en hexadécimal, comme `02:00:00:00:00:88`.

::: question
Pourquoi deux adresses ? Une seule ne suffisait pas ?
:::

Pensez au courrier. L'adresse IP est l'adresse postale : elle dit où vous habitez, elle change si vous déménagez, et elle sert à traverser le pays. L'adresse MAC est votre visage : elle ne change pas quand vous déménagez, et elle ne sert qu'à vous reconnaître *une fois dans la même pièce*.

Un commutateur ne s'intéresse qu'aux visages. Il ne lit jamais les adresses IP des paquets qu'il transporte. Il transporte des **trames**, des enveloppes qui portent deux adresses MAC : celle du destinataire et celle de l'expéditeur.

### Le carnet

```ios
SW-COEUR#show mac address-table
          Mac Address Table
-------------------------------------------

Vlan    Mac Address       Type        Ports
----    -----------       --------    -----
   1    0200.0000.0074    DYNAMIC     Fa0/21
   1    0200.0000.0078    DYNAMIC     Fa0/21
   1    0200.0000.007c    DYNAMIC     Fa0/21
   1    0200.0000.0080    DYNAMIC     Fa0/23
   1    0200.0000.0084    DYNAMIC     Fa0/23
   1    0200.0000.0088    DYNAMIC     Fa0/1

Total Mac Addresses for this criterion: 6
```

Voici la **table MAC** de `SW-COEUR`. Chaque ligne dit : « ce visage, je l'ai vu arriver par cette prise ».

::: info
Cisco écrit les adresses MAC par paquets de quatre chiffres séparés par des points, `0200.0000.0088`, là où Linux écrit `02:00:00:00:00:88`. C'est la même adresse : il suffit de déplacer les séparateurs.
:::

::: question
Qui a rempli ce carnet ?
:::

Personne. Le commutateur l'a rempli tout seul, en regardant passer les gens. Effaçons-le pour le prendre sur le fait :

```ios
SW-COEUR#clear mac address-table dynamic
```

Depuis `PC-RESEAU`, envoyons un unique `ping` au serveur, et regardons au passage le visage que votre poste lui connaît :

```console
root@pc-reseau:~# ping -c 1 192.168.1.20
PING 192.168.1.20 (192.168.1.20) 56(84) bytes of data.
64 bytes from 192.168.1.20: icmp_seq=1 ttl=64 time=0.087 ms

--- 192.168.1.20 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.087/0.087/0.087/0.000 ms
root@pc-reseau:~# ip neigh show 192.168.1.20
192.168.1.20 dev eth0 lladdr 02:00:00:00:00:88 REACHABLE
```

Retour sur le commutateur :

```ios
SW-COEUR#show mac address-table
          Mac Address Table
-------------------------------------------

Vlan    Mac Address       Type        Ports
----    -----------       --------    -----
   1    0200.0000.0084    DYNAMIC     Fa0/23
   1    0200.0000.0088    DYNAMIC     Fa0/1

Total Mac Addresses for this criterion: 2
```

Deux lignes. L'adresse en `0084` est votre poste, vu à travers `SW-ATELIER`, par la prise 23. L'autre est le serveur, sur la prise 1. Déroulons le film au ralenti :

<figure><img src="figures/apprentissage.svg" alt="Comment un commutateur apprend : il inonde, note l'expéditeur, puis livre"/><figcaption>Apprendre en regardant l'expéditeur, livrer en regardant le destinataire</figcaption></figure>

1. Votre poste veut parler à `192.168.1.20`, mais il ne connaît pas son visage. Il crie donc dans la pièce : « Qui est `192.168.1.20` ? » C'est une question du protocole **ARP**, envoyée à tout le monde (en **diffusion**).
2. `SW-COEUR` reçoit ce cri par la prise 23. Il regarde l'**expéditeur** et note : « ce visage est derrière la prise 23 ». Puis, comme c'est pour tout le monde, il recopie la trame sur toutes les autres prises.
3. Le serveur se reconnaît et répond : « C'est moi, voici mon visage. » `SW-COEUR` note : « ce visage est derrière la prise 1 ».
4. La réponse est adressée à votre poste. Le commutateur consulte son carnet, et la livre **par la prise 23, et par elle seule**.

À partir de là, votre conversation avec le serveur ne passe plus que par deux prises. Voilà la réponse à la question de Nour.

::: remember
Un commutateur **apprend** en lisant l'expéditeur, et **livre** en lisant le destinataire. Quand il ne connaît pas le destinataire, il envoie partout : cela s'appelle **inonder** (*flooding*).
:::

::: warning
« Quand il ne sait pas, il envoie partout. » Relisez cette phrase avec un esprit mal tourné. Le carnet a un nombre de pages limité. Que se passe-t-il si quelqu'un le remplit de faux visages, jusqu'à ce qu'il n'y ait plus de place pour les vrais ? Rendez-vous au chapitre 28.
:::

Les lignes sont marquées `DYNAMIC` : elles s'effacent d'elles-mêmes au bout de cinq minutes de silence. Un poste débranché puis rebranché ailleurs est donc retrouvé dès qu'il ouvre la bouche.

### La chasse au poste

Ce carnet est l'outil quotidien de l'administrateur. La question « où est branchée cette machine ? » revient toutes les semaines. Essayons avec le poste de Nour, dont nous connaissons l'adresse IP, `192.168.1.30`.

Première étape : son visage.

```console
root@pc-reseau:~# ping -c 1 192.168.1.30
PING 192.168.1.30 (192.168.1.30) 56(84) bytes of data.
64 bytes from 192.168.1.30: icmp_seq=1 ttl=128 time=0.117 ms

--- 192.168.1.30 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.117/0.117/0.117/0.000 ms
root@pc-reseau:~# ip neigh show 192.168.1.30
192.168.1.30 dev eth0 lladdr 02:00:00:00:00:74 REACHABLE
```

Deuxième étape : le demander au cœur du réseau.

```ios
SW-COEUR#show mac address-table address 0200.0000.0074
          Mac Address Table
-------------------------------------------

Vlan    Mac Address       Type        Ports
----    -----------       --------    -----
   1    0200.0000.0074    DYNAMIC     Fa0/21

Total Mac Addresses for this criterion: 1
```

Prise 21. Or, nous savons par CDP que `Fa0/21` mène à `SW-ACCUEIL`. Ce n'est donc pas sa prise : c'est la direction à suivre. On passe au commutateur suivant et on repose la question :

```ios
SW-ACCUEIL>enable
SW-ACCUEIL#show mac address-table address 0200.0000.0074
          Mac Address Table
-------------------------------------------

Vlan    Mac Address       Type        Ports
----    -----------       --------    -----
   1    0200.0000.0074    DYNAMIC     Fa0/1

Total Mac Addresses for this criterion: 1
```

`Fa0/1` de `SW-ACCUEIL`. Comme aucun autre commutateur ne se trouve derrière cette prise, la piste s'arrête là : c'est bien le bout du câble de Nour. En deux commandes, sans se lever.

### Étiqueter

Tant que nous y sommes, notons ce que nous savons, là où tout le monde le trouvera :

```ios
SW-ATELIER>enable
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#interface FastEthernet0/1
SW-ATELIER(config-if)#description Bureau de la directrice
SW-ATELIER(config-if)#interface FastEthernet0/2
SW-ATELIER(config-if)#description Administration du reseau
SW-ATELIER(config-if)#interface FastEthernet0/23
SW-ATELIER(config-if)#description Vers SW-COEUR
SW-ATELIER(config-if)#interface FastEthernet0/24
SW-ATELIER(config-if)#description Vers SW-ACCUEIL
SW-ATELIER(config-if)#end
*Jan  4 07:30:05.216: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
SW-ATELIER#show interfaces status | include connected 
Fa0/1     Bureau de la direc connected    1          a-full  a-100 10/100BaseTX
Fa0/2     Administration du  connected    1          a-full  a-100 10/100BaseTX
Fa0/23    Vers SW-COEUR      connected    1          a-full  a-100 10/100BaseTX
Fa0/24    Vers SW-ACCUEIL    connected    1          a-full  a-100 10/100BaseTX
```

La colonne `Name` reprend vos descriptions (abrégées, la place est comptée). Une étiquette collée sur la prise tombe ; un plan sur un tableur se périme ; une `description` voyage avec la configuration.

### Donner une adresse au commutateur

Un commutateur n'a pas besoin d'adresse IP pour travailler : nous venons de le voir, il ne les lit pas. Mais **vous**, vous aurez besoin de lui en donner une, pour l'administrer sans descendre au local technique.

Sur quelle prise la poser ? Sur aucune. Un commutateur a une interface virtuelle, une sorte de prise intérieure à laquelle il est lui-même branché :

```ios
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#interface vlan 1
SW-COEUR(config-if)#ip address 192.168.1.2 255.255.255.0
SW-COEUR(config-if)#no shutdown
*Jan  4 07:30:05.216: %LINK-3-UPDOWN: Interface Vlan1, changed state to up
*Jan  4 07:30:05.216: %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan1, changed state to up
SW-COEUR(config-if)#end
*Jan  4 07:30:05.216: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@pc-reseau:~# ping -c 2 192.168.1.2
PING 192.168.1.2 (192.168.1.2) 56(84) bytes of data.
64 bytes from 192.168.1.2: icmp_seq=1 ttl=255 time=0.058 ms
64 bytes from 192.168.1.2: icmp_seq=2 ttl=255 time=0.035 ms

--- 192.168.1.2 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.035/0.046/0.058/0.011 ms
```

`interface vlan 1` est cette prise intérieure, dans la rue numéro 1, celle de tout le monde pour l'instant. On l'appelle une **SVI** (*Switched Virtual Interface*), et nous lui donnerons au chapitre 12 un rôle bien plus important.

### Exercice

Depuis `SRV-MUSEE`, retrouvez à quelle prise de quel commutateur est branché le poste d'Adèle, `192.168.1.40`. Faites-le uniquement avec des commandes, sans regarder la figure.

::: info
**Correction.** Le visage d'abord, depuis le serveur :

```console
root@srv-musee:~# ping -c 1 192.168.1.40
PING 192.168.1.40 (192.168.1.40) 56(84) bytes of data.
64 bytes from 192.168.1.40: icmp_seq=1 ttl=128 time=0.087 ms

--- 192.168.1.40 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.087/0.087/0.087/0.000 ms
root@srv-musee:~# ip neigh show 192.168.1.40
192.168.1.40 dev eth0 lladdr 02:00:00:00:00:80 REACHABLE
```

Puis la direction, et enfin la prise :

```ios
SW-COEUR#show mac address-table address 0200.0000.0080
          Mac Address Table
-------------------------------------------

Vlan    Mac Address       Type        Ports
----    -----------       --------    -----
   1    0200.0000.0080    DYNAMIC     Fa0/23

Total Mac Addresses for this criterion: 1
```

```ios
SW-ATELIER#show mac address-table address 0200.0000.0080
          Mac Address Table
-------------------------------------------

Vlan    Mac Address       Type        Ports
----    -----------       --------    -----
   1    0200.0000.0080    DYNAMIC     Fa0/1

Total Mac Addresses for this criterion: 1
```

`Fa0/1` de `SW-ATELIER`, et la description que nous y avons posée le confirme : « Bureau de la directrice ».

Un détail. Si vous aviez envoyé le `ping` depuis *votre* poste au lieu du serveur, `SW-COEUR` aurait pu ne rien savoir du poste d'Adèle : vous êtes tous deux branchés sur `SW-ATELIER`, et sa réponse ne serait pas passée par le cœur. **Un commutateur ne connaît que ceux qui passent devant lui.**
:::

### En résumé

- L'adresse **MAC** identifie une carte réseau sur place ; l'adresse **IP** la situe dans le monde. **ARP** fait le lien entre les deux.
- La table MAC se remplit toute seule en regardant les **expéditeurs** ; elle sert à livrer aux **destinataires**.
- Destinataire inconnu, ou diffusion : la trame part par toutes les prises.
- `show mac address-table address …`, de commutateur en commutateur, retrouve n'importe quelle machine.
- L'adresse d'un commutateur se pose sur une interface virtuelle, `interface vlan …`, et ne sert qu'à l'administrer.
