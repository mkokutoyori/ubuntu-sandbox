## Le laboratoire des Moulins

Vous savez maintenant ce que voit un espion. Avant de lui couper l'herbe sous le pied, faisons le tour du propriétaire : quatre moulins, quatre marques, un petit Internet au milieu. Et au passage, un gros travail nous attend : les passerelles des quatre moulins sortent du carton. Elles n'ont ni adresse, ni route, ni rien.

À la fin de ce chapitre, elles sauront toutes se joindre à travers Internet. Aucun tunnel encore : on ne creuse pas avant d'avoir trouvé le terrain.

### Importer le laboratoire

Le laboratoire est livré sous la forme d'un fichier : `00-depart.json`. Vous le trouverez dans le dossier `labs` de ce cours, à côté du PDF que vous êtes en train de lire. Ce fichier décrit tout : les machines, leurs câbles, leur configuration de départ.

Pour le charger :

1. ouvrez Ubuntu Sandbox dans votre navigateur ;
2. dans la barre d'outils, cliquez sur le bouton **Importer** ;
3. choisissez le fichier `00-depart.json`.

Vingt équipements apparaissent sur le canevas. Prenez votre temps, nous allons les présenter.

::: info
Au fil du cours, je vous donnerai d'autres fichiers du dossier `labs` : `01-fin-partie-1.json` à la fin de la première partie, et ainsi de suite. Chacun est un **point de contrôle** : l'état exact du laboratoire à la fin de la partie. Si vous vous perdez, repartez du dernier. Et entre deux séances, le bouton **Enregistrer** de la barre d'outils garde votre propre laboratoire dans le navigateur.
:::

### Le tour du propriétaire

<figure><img src="figures/moulins.svg" alt="Le laboratoire : quatre moulins, un hôtel, et les opérateurs au milieu"/><figcaption>Quatre moulins, un hôtel, et les opérateurs au milieu</figcaption></figure>

#### Les quatre moulins

| Site | Passerelle | Marque | Adresse publique | Réseau du site | Derrière elle |
|---|---|---|---|---|---|
| Tréval | `FGT-TREVAL` | FortiGate | `203.0.113.2` | `10.10.0.0/24` | `PC-DIRECTION` (Windows), `SRV-ERP` (Linux) |
| Kermaric | `R-KERMARIC` | Cisco | `203.0.113.10` | `10.20.0.0/24` | `PC-KERMARIC` (Windows) |
| Ancelin | `R-ANCELIN` | Huawei | `203.0.113.14` | `10.30.0.0/24` | `PC-ANCELIN` (Linux) |
| Brézac | `GW-BREZAC` | Linux | `203.0.113.18` | `10.40.0.0/24` | `SRV-LABO` (Linux) |

Une **passerelle** (*gateway*), c'est l'équipement qui se tient à la porte du site : une patte dans le réseau du moulin, une patte dans Internet. C'est elle, et elle seule, qui parlera IPsec. Les postes derrière elle ne sauront rien de ce qui se trame.

Une règle toute simple pour ne pas se perdre : dans chaque réseau de moulin, la passerelle porte toujours l'adresse en `.1`, et les autres machines `.10` ou `.20`.

#### L'hôtel

`NOMADE-WIN` est le portable de Solène, `NOMADE-LNX` celui de Yannick. Tous deux sont derrière `BOX-HOTEL`, qui fait ce que font toutes les box du monde : partager une unique adresse publique, `203.0.113.6`, entre tous ses clients. L'hôtel est déjà configuré. Vous n'avez pas la main sur la box d'un hôtel dans la vraie vie, et nous n'y toucherons pas non plus.

#### Internet

`R-OUEST`, `R-NORD` et `R-EST` jouent les opérateurs. Ils se rejoignent sur `COEUR`, le concentrateur bavard du chapitre précédent, où `ECOUTE` tend l'oreille. Eux aussi sont configurés, et eux non plus ne nous appartiennent pas : on ne demande pas à son opérateur de changer ses routes parce qu'on a envie d'un tunnel.

::: remember
Dans tout ce livre, nous ne toucherons **jamais** aux routeurs des opérateurs, ni à la box de l'hôtel. Un tunnel se construit aux deux bouts, avec l'Internet que l'on a.
:::

::: question
Pourquoi des adresses en `203.0.113.x` et `198.18.x.x` ? On ne dirait pas de vraies adresses.
:::

Bien vu. Le bloc `203.0.113.0/24` est **réservé à la documentation** (RFC 5737), et `198.18.0.0/15` aux bancs d'essai (RFC 2544). On est sûr de ne jamais les rencontrer sur le vrai Internet, donc de ne déranger personne. Pour nous, elles joueront le rôle des adresses publiques. Les `10.x.x.x` et `192.168.x.x`, en revanche, sont de vraies adresses privées, les mêmes que chez vous.

Remarquez aussi le masque des liaisons entre un opérateur et un moulin : `/30`, soit `255.255.255.252`. Quatre adresses, dont deux utilisables : une pour l'opérateur, une pour le moulin. Tréval a la `.2`, son opérateur la `.1`. C'est petit, mais à deux, on n'a pas besoin de plus.

### Cinq mondes, cinq dialectes

Pour travailler sur une machine, **double-cliquez** dessus : son terminal s'ouvre. Commençons par une vieille connaissance :

```console
root@ecoute:~# hostname
ecoute
root@ecoute:~# ip -br address
lo               UNKNOWN        127.0.0.1/8 ::1/128
eth0             UP             198.18.0.9/24 fe80::ff:fe00:c/64
eth1             DOWN
eth2             DOWN
eth3             DOWN
```

`hostname` donne le nom de la machine, et `ip -br address` (*brief*, « en bref ») la liste de ses cartes réseau, une par ligne. `eth0` est allumée (`UP`) et porte l'adresse `198.18.0.9`. Les autres n'ont pas de câble (`DOWN`), et `lo` est la boucle locale, par laquelle la machine se parle à elle-même. L'adresse qui commence par `fe80` est une adresse IPv6 que la carte s'est donnée toute seule. Nous n'en aurons pas besoin.

Linux, vous connaissez. Passons aux quatre passerelles. L'exercice sera quatre fois le même, et c'est tout l'intérêt : **mêmes idées, mots différents**. Sur chacune, il faut :

1. donner une adresse à la patte « Internet » ;
2. donner une adresse à la patte « moulin » ;
3. indiquer la **route par défaut** : tout ce que tu ne connais pas, donne-le à l'opérateur ;
4. enregistrer.

### Kermaric, en Cisco

Ouvrez `R-KERMARIC`. Un routeur Cisco vous accueille avec un `>`, ce qui signifie « tu peux regarder, mais pas toucher ». La commande `enable` donne les pleins pouvoirs, et l'invite devient `#` :

```ios
R-KERMARIC>enable
R-KERMARIC#show ip interface brief
Interface                  IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0         unassigned      YES unset  administratively down down
GigabitEthernet0/1         unassigned      YES unset  administratively down down
GigabitEthernet0/2         unassigned      YES unset  administratively down down
```

Trois interfaces, sans adresse (`unassigned`), et éteintes (`administratively down`) : chez Cisco, un routeur neuf garde tous ses volets fermés, et c'est à vous de les ouvrir un par un. Retenez-le, c'est le piège numéro un du débutant.

Allons-y :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#interface GigabitEthernet0/0
R-KERMARIC(config-if)#description Vers l'operateur
R-KERMARIC(config-if)#ip address 203.0.113.10 255.255.255.252
R-KERMARIC(config-if)#no shutdown
*Dec 28 07:34:40.000: %LINK-3-UPDOWN: Interface GigabitEthernet0/0, changed state to up
*Dec 28 07:34:40.000: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/0, changed state to up
R-KERMARIC(config-if)#exit
R-KERMARIC(config)#interface GigabitEthernet0/1
R-KERMARIC(config-if)#description Moulin de Kermaric
R-KERMARIC(config-if)#ip address 10.20.0.1 255.255.255.0
R-KERMARIC(config-if)#no shutdown
*Dec 28 07:34:40.000: %LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to up
*Dec 28 07:34:40.000: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to up
R-KERMARIC(config-if)#exit
R-KERMARIC(config)#ip route 0.0.0.0 0.0.0.0 203.0.113.9
R-KERMARIC(config)#end
*Dec 28 07:34:40.000: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
```

Décortiquons :

- `configure terminal` entre en mode configuration : l'invite devient `(config)#`, et chaque ligne tapée prend effet **immédiatement** ;
- `interface GigabitEthernet0/0` descend dans une interface, l'invite devient `(config-if)#` ;
- `description` est un simple commentaire. Mettez-en partout : dans deux ans, la personne qui cherchera à comprendre, ce sera vous ;
- `ip address` donne l'adresse et le masque, écrit en toutes lettres ;
- `no shutdown` ouvre le volet. Littéralement : « ne sois pas éteinte ». Les lignes qui commencent par `*` sont le journal du routeur, qui annonce que l'interface s'allume ;
- `ip route 0.0.0.0 0.0.0.0 203.0.113.9` est la route par défaut : « n'importe quelle adresse, avec n'importe quel masque, passe par l'opérateur » ;
- `end` remonte tout en haut, et `write memory` enregistre.

::: warning
Chez Cisco, sans `write memory`, la configuration ne vit que dans la mémoire vive : une coupure de courant, et tout est à refaire. Demandez à Gaspard, qui a un jour « débranché la boîte qui clignotait » pour brancher la machine à café.
:::

Vérifions :

```ios
R-KERMARIC#show ip interface brief
Interface                  IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0         203.0.113.10    YES manual up                    up
GigabitEthernet0/1         10.20.0.1       YES manual up                    up
GigabitEthernet0/2         unassigned      YES unset  administratively down down
R-KERMARIC#ping 203.0.113.9
Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 203.0.113.9, timeout is 2 seconds:
.!!!!
Success rate is 80 percent (4/5), round-trip min/avg/max = 0/0/0 ms
```

Deux interfaces `up/up` : la première colonne dit que le câble est là, la seconde que l'interface fonctionne. Puis `ping` interroge l'opérateur, avec la concision légendaire de Cisco : un `!` par réponse reçue, un `.` par silence.

::: question
Quatre sur cinq ? Le premier s'est perdu ?
:::

Oui, et c'est normal. Avant d'envoyer son premier paquet à `203.0.113.9`, le routeur doit découvrir l'adresse matérielle de son voisin, avec le protocole **ARP**. Le temps de poser la question et de recevoir la réponse, le premier `ping` est abandonné. Relancez la commande : vous aurez cinq points d'exclamation. Gardez ce petit phénomène en mémoire, car un tunnel se comporte exactement de la même façon : le premier paquet, celui qui déclenche la négociation, est souvent sacrifié.

### Ancelin, en Huawei

Ouvrez `R-ANCELIN`. Les chevrons, `<R-ANCELIN>`, disent que vous êtes dans la **vue utilisateur** : le « regarder sans toucher » de Huawei. Pour configurer, on passe dans la **vue système**, et les chevrons deviennent des crochets :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]interface GigabitEthernet0/0/0
[R-ANCELIN-GigabitEthernet0/0/0]description Vers l'operateur
[R-ANCELIN-GigabitEthernet0/0/0]ip address 203.0.113.14 30
[R-ANCELIN-GigabitEthernet0/0/0]quit
[R-ANCELIN]interface GigabitEthernet0/0/1
[R-ANCELIN-GigabitEthernet0/0/1]description Moulin d'Ancelin
[R-ANCELIN-GigabitEthernet0/0/1]ip address 10.30.0.1 24
[R-ANCELIN-GigabitEthernet0/0/1]quit
[R-ANCELIN]ip route-static 0.0.0.0 0 203.0.113.13
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

Si vous avez l'impression d'avoir déjà lu cela, c'est normal. VRP, le système des routeurs Huawei, ressemble à celui de Cisco comme un cousin de province : même silhouette, autre accent.

- `system-view` au lieu de `configure terminal` ;
- `quit` au lieu de `exit` ;
- le masque peut s'écrire en abrégé, `30` au lieu de `255.255.255.252`. Vos doigts vous remercient ;
- `ip route-static` au lieu de `ip route` ;
- `save` au lieu de `write memory`. Le routeur demande un nom de fichier et propose `vrpcfg.zip` : appuyez simplement sur Entrée.

Et pas de `no shutdown` : chez Huawei, les volets sont ouverts à la livraison.

```vrp
<R-ANCELIN>display ip interface brief
*down: administratively down
^down: standby
(l): loopback
(s): spoofing
The number of interface that is UP in Physical is 2
The number of interface that is DOWN in Physical is 2
The number of interface that is UP in Protocol is 2
The number of interface that is DOWN in Protocol is 2

Interface                         IP Address/Mask      Physical   Protocol
GigabitEthernet0/0/0              203.0.113.14/30      up         up
GigabitEthernet0/0/1              10.30.0.1/24         up         up
GigabitEthernet0/0/2              unassigned           down       down
GigabitEthernet0/0/3              unassigned           down       down
<R-ANCELIN>ping -c 3 203.0.113.13
PING 203.0.113.13: 56  data bytes, press CTRL_C to break
Request timeout
Reply from 203.0.113.13: bytes=56 Sequence=2 ttl=255 time=0 ms
Reply from 203.0.113.13: bytes=56 Sequence=3 ttl=255 time=0 ms

--- 203.0.113.13 ping statistics ---
3 packet(s) transmitted, 2 packet(s) received, 33% packet loss
```

`display` au lieu de `show` : c'est le mot que vous taperez le plus souvent. Et là encore, le premier `ping` attend l'ARP, et répond `Request timeout`.

### Tréval, en FortiGate

`FGT-TREVAL` n'est pas un simple routeur, c'est un **pare-feu**. Il sait faire la même chose, mais il range ses affaires autrement : sa configuration est un arbre, avec des tiroirs (`config`), des dossiers (`edit`), et des réglages (`set`).

```fortios
FGT-TREVAL # config system interface
FGT-TREVAL (interface) # edit "wan1"
FGT-TREVAL (wan1) # set mode static
FGT-TREVAL (wan1) # set ip 203.0.113.2 255.255.255.252
FGT-TREVAL (wan1) # set allowaccess ping
FGT-TREVAL (wan1) # set alias "Operateur"
FGT-TREVAL (wan1) # next
FGT-TREVAL (interface) # edit "port1"
FGT-TREVAL (port1) # set ip 10.10.0.1 255.255.255.0
FGT-TREVAL (port1) # set allowaccess ping https ssh
FGT-TREVAL (port1) # set alias "Moulin de Treval"
FGT-TREVAL (port1) # next
FGT-TREVAL (interface) # end
FGT-TREVAL # config router static
FGT-TREVAL (static) # edit 1
new entry '1' added
FGT-TREVAL (1) # set gateway 203.0.113.1
FGT-TREVAL (1) # set device "wan1"
FGT-TREVAL (1) # next
The destination is set to 0.0.0.0/0 which means all IP addresses.
FGT-TREVAL (static) # end
```

- `config system interface` ouvre le tiroir des interfaces ;
- `edit "wan1"` ouvre le dossier de l'interface `wan1`, celle qui regarde Internet. `port1` regarde le moulin ;
- `set ip` donne l'adresse et le masque ;
- `set allowaccess` énumère ce que l'on a le droit de demander **au pare-feu lui-même** sur cette interface. Côté Internet, seulement `ping`. Côté moulin, on ajoute `https` et `ssh`, pour pouvoir l'administrer ;
- `next` referme le dossier, `end` referme le tiroir ;
- `config router static` contient les routes. Une route sans destination est la route par défaut, et le FortiGate prend la peine de vous le signaler.

::: info
Pas de commande pour enregistrer ? Non : FortiOS enregistre tout seul, au moment du `next` ou du `end`. Le revers de la médaille : tant que vous n'avez pas refermé le dossier, rien n'est appliqué. Et si vous tapez `abort` au lieu de `end`, tout ce que vous venez de saisir est oublié.
:::

```fortios
FGT-TREVAL # get router info routing-table static
Routing table for VRF=0

S*      0.0.0.0/0 [10/0] via 203.0.113.1, wan1, [1/0]
FGT-TREVAL # execute ping 203.0.113.1
PING 203.0.113.1 (203.0.113.1): 56 data bytes
64 bytes from 203.0.113.1: icmp_seq=0 ttl=255 time=0.0 ms
64 bytes from 203.0.113.1: icmp_seq=1 ttl=255 time=0.0 ms
64 bytes from 203.0.113.1: icmp_seq=2 ttl=255 time=0.0 ms
64 bytes from 203.0.113.1: icmp_seq=3 ttl=255 time=0.0 ms
64 bytes from 203.0.113.1: icmp_seq=4 ttl=255 time=0.0 ms

--- 203.0.113.1 ping statistics ---
5 packets transmitted, 5 packets received, 0% packet loss
round-trip min/avg/max = 0.0/0.0/0.0 ms
```

`S*` : une route statique (`S`), qui sert de route par défaut (`*`). Et cinq réponses sur cinq : le FortiGate, lui, fait patienter son premier paquet pendant l'ARP au lieu de l'abandonner.

::: warning
Contrairement aux trois autres, un FortiGate **refuse par défaut** tout ce qui le traverse. Pour l'instant, `PC-DIRECTION` peut parler *au* FortiGate, mais rien ne passe *à travers* lui. Il faudra lui écrire des **politiques**, et nous le ferons en même temps que son premier tunnel. Derrière un pare-feu, un tunnel « monté mais muet » est bien souvent un tunnel sans politique.
:::

### Brézac, en Linux

La passerelle de Brézac est un simple serveur Linux à deux cartes réseau. Pas de boîtier à trois mille euros : le laboratoire de Brézac a toujours aimé faire les choses lui-même. Regardons l'état des lieux :

```console
root@GW-BREZAC:~# ip -br address
lo               UNKNOWN        127.0.0.1/8 ::1/128
eth0             UP             fe80::ff:fe00:76/64
eth1             UP             fe80::ff:fe00:77/64
eth2             DOWN
eth3             DOWN
root@GW-BREZAC:~# cat /etc/netplan/01-netcfg.yaml
network:
  version: 2
  renderer: networkd
  ethernets:
    eth0:
      dhcp4: true
    eth1:
      dhcp4: true
    eth2:
      dhcp4: true
    eth3:
      dhcp4: true
```

Sur Ubuntu, les adresses sont décrites dans un fichier du dossier `/etc/netplan`. Celui-ci demande une adresse automatique (`dhcp4: true`) sur chaque carte, et personne ne répond. Remplaçons-le :

```console
root@GW-BREZAC:~# hostnamectl set-hostname gw-brezac
root@gw-brezac:~# cat > /etc/netplan/01-netcfg.yaml <<'EOF'
network:
  version: 2
  ethernets:
    eth0:
      addresses: [203.0.113.18/30]
      routes:
        - to: default
          via: 203.0.113.17
    eth1:
      addresses: [10.40.0.1/24]
EOF
root@gw-brezac:~# netplan apply
root@gw-brezac:~# ip -br address
lo               UNKNOWN        127.0.0.1/8 ::1/128
eth0             UP             203.0.113.18/30 fe80::ff:fe00:76/64
eth1             UP             10.40.0.1/24 fe80::ff:fe00:77/64
eth2             DOWN
eth3             DOWN
root@gw-brezac:~# ip route
default via 203.0.113.17 dev eth0 proto static
10.40.0.0/24 dev eth1 proto kernel scope link src 10.40.0.1
203.0.113.16/30 dev eth0 proto kernel scope link src 203.0.113.18
```

`cat > fichier <<'EOF'` écrit dans le fichier tout ce qui suit, jusqu'à la ligne `EOF`. Puis `netplan apply` applique. Le fichier est au format YAML, où **l'alignement a un sens** : respectez les espaces, et n'utilisez jamais de tabulation.

Reste une chose, propre à Linux. Un serveur ordinaire qui reçoit un paquet destiné à quelqu'un d'autre le jette : il n'est pas facteur. Pour qu'il relaie les paquets d'une carte à l'autre, il faut le lui demander :

```console
root@gw-brezac:~# sysctl net.ipv4.ip_forward
net.ipv4.ip_forward = 0
root@gw-brezac:~# echo 'net.ipv4.ip_forward = 1' > /etc/sysctl.d/90-passerelle.conf
root@gw-brezac:~# sysctl -p /etc/sysctl.d/90-passerelle.conf
net.ipv4.ip_forward = 1
```

`net.ipv4.ip_forward` valait `0`, il vaut maintenant `1`. Le petit fichier dans `/etc/sysctl.d` rend le réglage permanent : il sera relu à chaque démarrage.

::: error
Tunnel monté, clés négociées, aucun message d'erreur… et rien ne passe. Sur une passerelle Linux, dans la moitié des cas, c'est `ip_forward` qui est resté à `0`. Collez ce mot sur votre écran, nous en reparlerons dans la partie 4.
:::

### Et les postes ?

Les postes des moulins sont déjà réglés. Passons dire bonjour à celui de Maëlle Tréval, `PC-DIRECTION`, sous Windows :

```powershell
PS C:\Users\User> ipconfig
Windows IP Configuration

Ethernet adapter Ethernet 0:

   Connection-specific DNS Suffix  . :
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:38%2
   IPv4 Address. . . . . . . . . . . : 10.10.0.10
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 10.10.0.1
[... 15 lignes omises ...]
```

Il a son adresse, `10.10.0.10`, et sa passerelle par défaut, `10.10.0.1` : le FortiGate. Est-il joignable ?

```powershell
PS C:\Users\User> ping -n 2 10.10.0.1
Pinging 10.10.0.1 with 32 bytes of data:
Reply from 10.10.0.1: bytes=32 time=<1ms TTL=64
Reply from 10.10.0.1: bytes=32 time=<1ms TTL=64

Ping statistics for 10.10.0.1:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Parfait. Vous parlez désormais cinq dialectes. Voici de quoi vous y retrouver, et ce tableau s'allongera tout au long du livre :

| La question | Cisco | Huawei | FortiGate | Linux | Windows |
|---|---|---|---|---|---|
| Qui a quelle adresse ? | `show ip interface brief` | `display ip interface brief` | `get system interface physical` | `ip -br address` | `ipconfig` |
| Quelles routes ? | `show ip route` | `display ip routing-table` | `get router info routing-table all` | `ip route` | `route print` |
| Tu m'entends ? | `ping` | `ping` | `execute ping` | `ping -c 4` | `ping` |
| Passer en configuration | `configure terminal` | `system-view` | `config …` | un éditeur | PowerShell |
| Enregistrer | `write memory` | `save` | rien à faire | rien à faire | rien à faire |

### Tout le monde se voit ?

Le moment de vérité. Depuis Brézac, interrogeons d'un coup les trois autres passerelles, plus le casier FTP. Une petite boucle fait le travail :

```console
root@gw-brezac:~# for ip in 203.0.113.2 203.0.113.10 203.0.113.14 203.0.113.22; do echo "$ip : $(ping -c 2 -q $ip | grep packets)"; done
203.0.113.2 : 2 packets transmitted, 2 received, 0% packet loss, time 1000ms
203.0.113.10 : 2 packets transmitted, 2 received, 0% packet loss, time 1000ms
203.0.113.14 : 2 packets transmitted, 2 received, 0% packet loss, time 1000ms
203.0.113.22 : 2 packets transmitted, 2 received, 0% packet loss, time 1000ms
```

Zéro perte partout. Relisez cette ligne avec gourmandise : un Linux vient de saluer un FortiGate, un Cisco et un Huawei à travers Internet. Les **adresses publiques** se joignent, et c'est la seule condition pour construire un tunnel.

::: remember
Avant de chercher pourquoi un tunnel ne monte pas, vérifiez que les deux passerelles se joignent. Un `ping` d'adresse publique à adresse publique. Dix secondes, et la moitié des hypothèses est éliminée.
:::

### Et pourtant…

Les passerelles se voient. Les postes aussi, alors ? Depuis Ancelin, appelons le laboratoire de Brézac. D'abord la passerelle, pour nous assurer que tout va bien chez nous, puis le lointain :

```console
root@pc-ancelin:~# ping -c 2 10.30.0.1
PING 10.30.0.1 (10.30.0.1) 56(84) bytes of data.
64 bytes from 10.30.0.1: icmp_seq=1 ttl=255 time=0.003 ms
64 bytes from 10.30.0.1: icmp_seq=2 ttl=255 time=0.002 ms

--- 10.30.0.1 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.002/0.002/0.003/0.000 ms
root@pc-ancelin:~# ping -c 2 10.40.0.10
PING 10.40.0.10 (10.40.0.10) 56(84) bytes of data.

--- 10.40.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

La passerelle répond. Le laboratoire, non : `100% packet loss`. Où le paquet s'est-il perdu ? Suivons-le. `PC-ANCELIN` l'a donné à `R-ANCELIN`, qui ne connaît pas `10.40.0.0/24` et l'a passé à son opérateur, comme on le lui a appris. Demandons donc à l'opérateur, `R-EST`, ce qu'il en pense :

```ios
R-EST>show ip route 10.40.0.10
% Network not in table
```

*Network not in table* : « jamais entendu parler ». L'opérateur jette le paquet, et il a bien raison. `10.40.0.10` est une adresse privée. Il en existe des milliers dans le monde, dans des milliers d'entreprises ; laquelle voulez-vous ?

C'est très exactement le problème que le tunnel résoudra. Au lieu de donner à l'opérateur un paquet pour `10.40.0.10`, adresse qu'il ignore, `R-ANCELIN` lui donnera une enveloppe pour `203.0.113.18`, adresse qu'il connaît. Le paquet pour `10.40.0.10` sera **dedans**.

### Vérifier que l'oreille fonctionne

Dernier réglage : notre poste d'observation. `ECOUTE` va nous servir de juge pendant tout le livre. Chaque fois que nous prétendrons avoir protégé quelque chose, nous irons lui demander ce qu'il a vu. Vérifions qu'il entend bien les passerelles. On lance le magnétophone, en ne gardant que les `ping` (le protocole **ICMP**) :

```console
root@ecoute:~# tcpdump -i eth0 -n icmp -w ping.pcap &
[1] 59
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

Tréval appelle Brézac :

```fortios
FGT-TREVAL # execute ping 203.0.113.18
PING 203.0.113.18 (203.0.113.18): 56 data bytes
64 bytes from 203.0.113.18: icmp_seq=0 ttl=62 time=0.0 ms
64 bytes from 203.0.113.18: icmp_seq=1 ttl=62 time=0.0 ms
64 bytes from 203.0.113.18: icmp_seq=2 ttl=62 time=0.0 ms
64 bytes from 203.0.113.18: icmp_seq=3 ttl=62 time=0.0 ms
64 bytes from 203.0.113.18: icmp_seq=4 ttl=62 time=0.0 ms

--- 203.0.113.18 ping statistics ---
5 packets transmitted, 5 packets received, 0% packet loss
round-trip min/avg/max = 0.0/0.0/0.0 ms
```

Et l'oreille raconte :

```console
root@ecoute:~# kill %1
root@ecoute:~# 10 packets captured
10 packets received by filter
0 packets dropped by kernel
tcpdump -n -r ping.pcap | head -n 4
reading from file ping.pcap, link-type EN10MB (Ethernet), snapshot length 262144
07:39:46.501101 IP 203.0.113.2 > 203.0.113.18: ICMP echo request, id 2, seq 0, length 64
07:39:46.501105 IP 203.0.113.18 > 203.0.113.2: ICMP echo reply, id 2, seq 0, length 64
07:39:46.501109 IP 203.0.113.2 > 203.0.113.18: ICMP echo request, id 2, seq 1, length 64
07:39:46.501112 IP 203.0.113.18 > 203.0.113.2: ICMP echo reply, id 2, seq 1, length 64
[1]+  Done                    tcpdump -i eth0 -n icmp -w ping.pcap
```

`203.0.113.2` demande (*echo request*), `203.0.113.18` répond (*echo reply*). Tout est là, en clair. Quand nous aurons fini notre travail, il n'y aura plus rien à lire sur cet écran. C'est ainsi que nous saurons que nous avons gagné.

### Exercice

Une énigme, pour vérifier que vous avez bien tout en tête. Relancez le magnétophone sur `ECOUTE` :

```console
root@ecoute:~# tcpdump -i eth0 -n icmp -w enigme.pcap &
[1] 60
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

Puis, depuis `SRV-LABO`, à Brézac, appelez l'adresse **publique** de Tréval :

```console
root@srv-labo:~# ping -c 2 203.0.113.2
PING 203.0.113.2 (203.0.113.2) 56(84) bytes of data.

--- 203.0.113.2 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Aucune réponse. Pourtant, `203.0.113.2` est une adresse publique, l'opérateur sait où la trouver, et le FortiGate répond aux `ping`. Avant de regarder la capture, cherchez :

1. le paquet de `SRV-LABO` arrive-t-il jusqu'à Tréval ?
2. si oui, pourquoi la réponse ne revient-elle pas ?
3. que verra-t-on, selon vous, dans la capture : rien, des demandes, ou des demandes et des réponses ?

#### Correction

```console
root@ecoute:~# kill %1
root@ecoute:~# 2 packets captured
2 packets received by filter
0 packets dropped by kernel
tcpdump -n -r enigme.pcap
reading from file enigme.pcap, link-type EN10MB (Ethernet), snapshot length 262144
07:40:46.501159 IP 10.40.0.10 > 203.0.113.2: ICMP echo request, id 1, seq 1, length 64
07:40:47.501165 IP 10.40.0.10 > 203.0.113.2: ICMP echo request, id 1, seq 2, length 64
[1]+  Done                    tcpdump -i eth0 -n icmp -w enigme.pcap
```

**Des demandes, et aucune réponse.** Regardez l'adresse de l'expéditeur : `10.40.0.10`. `GW-BREZAC` a relayé le paquet tel quel, avec son adresse privée. L'opérateur ne regarde que la **destination** : elle est publique, il livre. Le FortiGate reçoit donc bien la demande, et répond poliment… à `10.40.0.10`. Et là, c'est l'opérateur de Tréval qui jette la réponse : jamais entendu parler.

Un voyage aller sans retour. C'est la panne la plus déroutante qui soit, parce que chacun peut jurer, preuves à l'appui, que « de mon côté, ça marche ».

::: question
Mais le portable de Yannick a aussi une adresse privée, et lui, il arrive à parler au casier !
:::

Parce que la box de l'hôtel fait du **NAT** : elle remplace l'adresse privée par la sienne avant d'envoyer, et fait l'opération inverse au retour. Nos quatre passerelles n'en font pas. Dans une vraie entreprise, elles en feraient, pour que les postes puissent naviguer sur le Web. Ici, je l'ai laissé de côté exprès : nous voulons relier des moulins, pas regarder des vidéos. Et le NAT et IPsec, vous le verrez, forment un couple orageux.

::: remember
Un `ping` qui échoue ne dit pas si c'est l'aller ou le retour qui a échoué. Une capture au milieu du chemin, si.
:::

::: summary
- Le laboratoire compte **quatre moulins**, chacun derrière une passerelle d'une marque différente, un hôtel derrière un NAT, et trois opérateurs que nous ne touchons jamais.
- `ECOUTE`, branchée au cœur du réseau, voit passer tout ce que s'échangent les moulins.
- Quatre dialectes, une seule idée : une adresse côté Internet, une adresse côté moulin, une route par défaut, on enregistre.
- Les pièges de chacun : `no shutdown` et `write memory` chez Cisco, `save` chez Huawei, les politiques chez FortiGate, `ip_forward` sous Linux.
- Les passerelles se joignent par leurs **adresses publiques** ; les réseaux privés, eux, ne se joignent pas : aucun opérateur ne connaît leur route.
- Un `ping` perdu peut l'être à l'aller **ou au retour** : c'est la capture qui tranche.
:::
