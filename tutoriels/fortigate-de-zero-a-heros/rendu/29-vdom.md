## Les VDOM : plusieurs pare-feu en un

La filiale d'assurance de la banque, trois personnes, s'installe au rez-de-chaussée du siège. Elle a son propre directeur, son propre prestataire informatique, et une exigence : « Nos règles ne regardent que nous. » De son côté, la banque ne veut pas que le prestataire de la filiale puisse lire, et encore moins modifier, les siennes.

Acheter un second pare-feu ? Pour trois personnes, ce serait cher. FortiOS propose mieux : découper le boîtier en plusieurs pare-feu indépendants, les **domaines virtuels**, ou **VDOM** (*Virtual Domains*).

### Ce qui se partage, ce qui se sépare

Imaginez un immeuble. Le bâtiment, l'électricité et le toit sont communs ; mais chaque appartement a sa porte, sa clé, ses meubles et ses habitudes.

| Commun à tout le boîtier (`config global`) | Propre à chaque VDOM (`config vdom`) |
|--------------------------------------------|--------------------------------------|
| le nom, l'heure, la version de FortiOS | les politiques et les objets |
| les interfaces (à qui on les attribue) | la table de routage |
| les comptes d'administration | les sessions et le NAT |
| la supervision, la haute disponibilité | les utilisateurs, les VPN, les journaux |

Il y a toujours au moins un VDOM : `root`. Vous l'utilisez depuis le chapitre 2 sans le savoir !

### Découper

```fortios
FGT-SRG # config system global
FGT-SRG (global) # set vdom-mode multi-vdom
FGT-SRG (global) # end
FGT-SRG # get system status | grep irtual
Current virtual domain: root
Max number of virtual domains: 10
Virtual domains status: 1 in NAT mode, 0 in TP mode
Virtual domain configuration: enable
```

::: warning
Sur un vrai boîtier, cette commande vous **déconnecte** : reconnectez-vous, et rien n'a disparu, toute votre configuration se trouve dans `root`. Ce qui change, c'est la façon d'entrer. Désormais il faut dire **où** l'on travaille : `config global`, ou `config vdom` puis `edit <nom>`. Une commande tapée au mauvais endroit est l'erreur numéro un des débutants avec les VDOM.
:::

Créons celui de la filiale. Comme partout dans FortiOS, éditer ce qui n'existe pas le crée :

```fortios
FGT-SRG # config vdom
FGT-SRG (vdom) # edit FILIALE
new entry 'FILIALE' added
FGT-SRG (FILIALE) # end
```

::: error
Attention aux fautes de frappe ! `edit FILIALLE` ne vous répondra pas « inconnu » : il créera un second VDOM, vide, et vous chercherez longtemps pourquoi vos règles ont disparu. La ligne `new entry … added` est votre seul avertissement.
:::

Puis attribuons-lui une interface. C'est un réglage **global**, car les interfaces appartiennent à l'immeuble :

```fortios
FGT-SRG # config global
FGT-SRG (global) # config system interface
FGT-SRG (interface) # edit "port3"
FGT-SRG (port3) # set vdom "FILIALE"
FGT-SRG (port3) # set mode static
FGT-SRG (port3) # set ip 10.80.10.1 255.255.255.0
FGT-SRG (port3) # set allowaccess ping ssh
FGT-SRG (port3) # next
FGT-SRG (interface) # end
FGT-SRG (global) # end
```

```console
root@pc-filiale:~# ping -c 2 10.80.10.1
PING 10.80.10.1 (10.80.10.1) 56(84) bytes of data.
64 bytes from 10.80.10.1: icmp_seq=1 ttl=64 time=0.003 ms
64 bytes from 10.80.10.1: icmp_seq=2 ttl=64 time=0.002 ms

--- 10.80.10.1 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.002/0.002/0.003/0.000 ms
root@pc-filiale:~# ping -c 2 198.51.100.50
PING 198.51.100.50 (198.51.100.50) 56(84) bytes of data.

--- 198.51.100.50 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Le poste de la filiale joint sa passerelle, et c'est tout. Le nouveau VDOM est un pare-feu neuf : aucune route, aucune politique, donc aucun trafic.

### Relier deux VDOM

Seul `root` a des liens vers les opérateurs. Il faut donc un câble entre les deux pare-feu. Un câble… virtuel, évidemment, qu'on appelle un **vdom-link** :

```fortios
FGT-SRG # config global
FGT-SRG (global) # config system vdom-link
FGT-SRG (vdom-link) # edit "VL-FIL"
new entry 'VL-FIL' added
FGT-SRG (VL-FIL) # next
FGT-SRG (vdom-link) # end
FGT-SRG (global) # config system interface
FGT-SRG (interface) # edit "VL-FIL0"
new entry 'VL-FIL0' added
FGT-SRG (VL-FIL0) # set vdom "root"
FGT-SRG (VL-FIL0) # set ip 10.255.0.1 255.255.255.252
FGT-SRG (VL-FIL0) # set allowaccess ping
FGT-SRG (VL-FIL0) # next
FGT-SRG (interface) # edit "VL-FIL1"
new entry 'VL-FIL1' added
FGT-SRG (VL-FIL1) # set vdom "FILIALE"
FGT-SRG (VL-FIL1) # set ip 10.255.0.2 255.255.255.252
FGT-SRG (VL-FIL1) # set allowaccess ping
FGT-SRG (VL-FIL1) # next
FGT-SRG (interface) # end
FGT-SRG (global) # end
```

Créer le lien `VL-FIL` fait apparaître **deux** interfaces, `VL-FIL0` et `VL-FIL1` : les deux bouts du câble. On en donne un à chaque VDOM, avec un petit réseau `/30` entre les deux, comme avec un opérateur.

À partir de là, oubliez que tout se passe dans un seul boîtier. Raisonnez comme avec deux pare-feu posés l'un à côté de l'autre. Celui de la filiale a besoin d'une route par défaut et d'une politique de sortie :

```fortios
FGT-SRG # config vdom
FGT-SRG (vdom) # edit FILIALE
FGT-SRG (FILIALE) # config router static
FGT-SRG (static) # edit 1
new entry '1' added
FGT-SRG (1) # set gateway 10.255.0.1
FGT-SRG (1) # set device "VL-FIL1"
FGT-SRG (1) # next
The destination is set to 0.0.0.0/0 which means all IP addresses.
FGT-SRG (static) # end
FGT-SRG (FILIALE) # config firewall policy
FGT-SRG (policy) # edit 1
new entry '1' added
FGT-SRG (1) # set name "Filiale-vers-Siege"
FGT-SRG (1) # set srcintf "port3"
FGT-SRG (1) # set dstintf "VL-FIL1"
FGT-SRG (1) # set srcaddr "all"
FGT-SRG (1) # set dstaddr "all"
FGT-SRG (1) # set service "HTTP" "HTTPS" "DNS" "PING"
FGT-SRG (1) # set schedule "always"
FGT-SRG (1) # set action accept
FGT-SRG (1) # set logtraffic all
FGT-SRG (1) # next
FGT-SRG (policy) # end
FGT-SRG (FILIALE) # end
```

Et celui du siège a besoin d'une route **de retour** vers la filiale, et d'une politique qui laisse passer ce trafic vers Internet :

```fortios
FGT-SRG # config vdom
FGT-SRG (vdom) # edit root
FGT-SRG (root) # config router static
FGT-SRG (static) # edit 2
new entry '2' added
FGT-SRG (2) # set dst 10.80.10.0 255.255.255.0
FGT-SRG (2) # set gateway 10.255.0.2
FGT-SRG (2) # set device "VL-FIL0"
FGT-SRG (2) # next
FGT-SRG (static) # end
FGT-SRG (root) # config firewall address
FGT-SRG (address) # edit "NET-FILIALE"
new entry 'NET-FILIALE' added
FGT-SRG (NET-FILIALE) # set subnet 10.80.10.0 255.255.255.0
FGT-SRG (NET-FILIALE) # next
FGT-SRG (address) # end
FGT-SRG (root) # config firewall policy
FGT-SRG (policy) # edit 20
new entry '20' added
FGT-SRG (20) # set name "Filiale-vers-Internet"
FGT-SRG (20) # set srcintf "VL-FIL0"
FGT-SRG (20) # set dstintf "wan1" "wan2"
FGT-SRG (20) # set srcaddr "NET-FILIALE"
FGT-SRG (20) # set dstaddr "all"
FGT-SRG (20) # set service "HTTP" "HTTPS" "DNS" "PING"
FGT-SRG (20) # set schedule "always"
FGT-SRG (20) # set action accept
FGT-SRG (20) # set nat enable
FGT-SRG (20) # set ippool enable
FGT-SRG (20) # set poolname "SORTIE-SIEGE"
FGT-SRG (20) # set logtraffic all
FGT-SRG (20) # next
FGT-SRG (policy) # end
FGT-SRG (root) # end
```

::: question
Deux politiques pour un seul paquet ?
:::

Oui ! Le paquet traverse deux pare-feu, il est contrôlé deux fois. La filiale décide ce que ses employés ont le droit de faire ; la banque décide ce que la filiale a le droit de faire. Chacun est maître chez soi.

```console
root@pc-filiale:~# curl -s -m 5 "http://198.51.100.50/"; echo "[code=$?]"
<html><body><h1>Un site sur Internet</h1></body></html>
[code=0]
root@pc-filiale:~# ping -c 2 10.70.10.10
PING 10.70.10.10 (10.70.10.10) 56(84) bytes of data.

--- 10.70.10.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

La filiale a Internet, mais ne joint pas le poste du siège : aucune politique de `root` ne le permet.

### Se déplacer sans se perdre

Pour une vérification rapide, inutile d'entrer et de sortir. `sudo` exécute une commande dans le domaine de votre choix :

```fortios
FGT-SRG # sudo FILIALE get router info routing-table static
Routing table for VRF=0

S*      0.0.0.0/0 [10/0] via 10.255.0.1, VL-FIL1, [1/0]
FGT-SRG # sudo root get router info routing-table static
Routing table for VRF=0

S       203.0.113.0/24 [254/0] is a summary, Null

S       10.80.10.0/24 [10/0] via 10.255.0.2, VL-FIL0, [1/0]
```

Deux tables de routage indépendantes. Deux VDOM pourraient même utiliser les **mêmes** adresses sans se gêner : c'est ainsi qu'un hébergeur loge vingt clients qui ont tous choisi `192.168.1.0/24`.

Les journaux aussi sont séparés, et chaque ligne porte le nom de son domaine (`vd="FILIALE"`) :

```fortios
FGT-SRG # config vdom
FGT-SRG (vdom) # edit FILIALE
FGT-SRG (FILIALE) # execute log filter reset
FGT-SRG (FILIALE) # execute log filter category traffic
FGT-SRG (FILIALE) # execute log display
2 logs found.
2 logs returned.
100.0% of logs has been searched.

1: date=2026-12-23 time=12:49:36 eventtime=1798026576919346400 logid="0000000013" type="traffic" subtype="forward" level="notice" vd="FILIALE" devname="FGT-SRG" devid="FGVMEV0025224903" sessionid=1 srcip=10.80.10.10 srcport=48922 srcintf="port3" dstip=198.51.100.50 dstport=80 dstintf="VL-FIL1" proto=6 policyid=1 policyname="Filiale-vers-Siege" service="HTTP" trandisp="noop" action="close" duration=1 sentbyte=396 rcvdbyte=560 sentpkt=6 rcvdpkt=5
2: date=2026-12-23 time=12:50:36 eventtime=1798026636919348000 logid="0000000013" type="traffic" subtype="forward" level="notice" vd="FILIALE" devname="FGT-SRG" devid="FGVMEV0025224903" sessionid=2 srcip=10.80.10.10 srcport=3 srcintf="port3" dstip=10.70.10.10 dstport=8 dstintf="VL-FIL1" proto=1 policyid=1 policyname="Filiale-vers-Siege" service="PING" trandisp="noop" action="timeout" duration=61 sentbyte=168 rcvdbyte=0 sentpkt=2 rcvdpkt=0
FGT-SRG (FILIALE) # end
```

### Mettre des limites

Un immeuble où un locataire peut vider la citerne n'est pas bien géré. Si un poste de la filiale est infecté et ouvre des milliers de connexions, c'est tout le boîtier qui en souffre, banque comprise. On fixe donc des **quotas** :

```fortios
FGT-SRG # config global
FGT-SRG (global) # config system vdom-property
FGT-SRG (vdom-property) # edit "FILIALE"
FGT-SRG (FILIALE) # set session 200
FGT-SRG (FILIALE) # set firewall-policy 20
FGT-SRG (FILIALE) # next
FGT-SRG (vdom-property) # end
FGT-SRG (global) # show system vdom-property
config system vdom-property
    edit "root"
    next
    edit "FILIALE"
        set session 200
        set firewall-policy 20
    next
end
FGT-SRG (global) # end
```

200 sessions et 20 politiques au maximum : bien assez pour trois personnes, et trop peu pour étouffer le voisin.

### Déléguer l'administration

Reste le prestataire de la filiale. Son compte ne sera valable que dans **son** VDOM :

```fortios
FGT-SRG # config global
FGT-SRG (global) # config system admin
FGT-SRG (admin) # edit "admin.filiale"
new entry 'admin.filiale' added
FGT-SRG (admin.filiale) # set accprofile "prof_admin"
FGT-SRG (admin.filiale) # set vdom "FILIALE"
FGT-SRG (admin.filiale) # set password Filiale-2026!
FGT-SRG (admin.filiale) # next
FGT-SRG (admin) # end
FGT-SRG (global) # end
```

Voyons ce qu'il voit, depuis le réseau de la filiale :

```console
root@pc-filiale:~# sshpass -p 'Filiale-2026!' ssh -o StrictHostKeyChecking=accept-new admin.filiale@10.80.10.1 "show firewall policy"
config firewall policy
    edit 1
        set name "Filiale-vers-Siege"
        set uuid 425951d8-8f9d-7513-924b-f97c3c22a186
        set srcintf "port3"
        set dstintf "VL-FIL1"
        set action accept
        set srcaddr "all"
        set dstaddr "all"
        set schedule "always"
        set service "HTTP" "HTTPS" "DNS" "PING"
        set logtraffic all
    next
end
```

Une seule politique, la sienne. Celles du siège n'existent pas à ses yeux.

::: audit
Un VDOM est une **séparation des responsabilités** qui se vérifie. Trois preuves : la liste des comptes et leur VDOM (`show system admin`), l'attribution des interfaces (`show system interface`), et surtout un **test** : se connecter avec le compte délégué et constater ce qu'il ne voit pas. Attention au profil `super_admin` : il ignore les VDOM et voit tout.
:::

### Supprimer un VDOM

Et si la filiale déménage ?

```fortios
FGT-SRG # config vdom
FGT-SRG (vdom) # delete FILIALE
The entry is used by other 3 entries
Command fail. Return code -23
FGT-SRG (vdom) # end
```

FortiOS refuse : des éléments s'en servent encore. Il faut d'abord défaire ce que nous avons fait, dans l'ordre inverse : le compte, les interfaces et le lien virtuel. C'est agaçant, et c'est très bien ainsi : on ne supprime pas un pare-feu par distraction.

À ce stade, le laboratoire est dans l'état du point de contrôle `23-siege-vdom.json`.

### Exercices

1. Vous tapez `show firewall policy` juste après vous être connecté, et le FortiGate ne montre rien de ce que vous attendiez. Pourquoi ?
2. La filiale doit consulter un serveur du siège, `10.70.10.30`, en HTTPS. Combien de politiques faut-il écrire, et où ?
3. Un VDOM par VLAN vous paraît-il une bonne idée ? Comparez avec les zones du chapitre 21.

::: summary
- Un **VDOM** est un pare-feu complet dans le pare-feu : ses politiques, ses routes, ses sessions, ses journaux.
- `config global` pour ce qui est commun, `config vdom` puis `edit <nom>` pour le reste ; `sudo <vdom> <commande>` pour un coup d'œil.
- Deux VDOM se relient par un **vdom-link** : il faut une route et une politique **de chaque côté**.
- `vdom-property` fixe des quotas pour qu'un domaine n'épuise pas les ressources des autres.
- Un administrateur peut être limité à un VDOM ; seul un `super_admin` voit tout.
:::
