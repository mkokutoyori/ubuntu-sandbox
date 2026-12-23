## Le FortiGate et le laboratoire

Assez de théorie pour le moment : il est temps de mettre les mains dans le cambouis ! Dans ce chapitre, nous allons rencontrer le FortiGate, installer le laboratoire qui nous accompagnera pendant tout le cours, et faire le tour du propriétaire.

Rassurez-vous, « installer » est un bien grand mot : il n'y a rien à télécharger ni à configurer. Tout se passe dans votre navigateur.

### Fortinet, FortiGate, FortiOS : qui est qui ?

Trois noms reviennent sans cesse, et on les confond souvent :

- **Fortinet** est la société qui fabrique les équipements ;
- **FortiGate** est le nom de la gamme de pare-feu, du petit boîtier de bureau au châssis de centre de données ;
- **FortiOS** est le système d'exploitation qui fait tourner un FortiGate, comme Windows fait tourner un PC. C'est lui que nous allons apprendre.

Un FortiGate existe en boîtier physique, mais aussi en **machine virtuelle** (FortiGate-VM), que l'on installe sur un hyperviseur ou dans le cloud. C'est le cas de celui de notre laboratoire. Quelle que soit la forme, la configuration est strictement la même : tout ce que vous apprendrez ici s'applique à un boîtier physique.

::: info
Quand on parle de FortiOS, on cite sa version : par exemple **7.6.2**. Les commandes changent légèrement d'une version à l'autre. Ce cours suit FortiOS 7.6, la version simulée par Ubuntu Sandbox.
:::

### Importer le laboratoire

Le laboratoire de la Caisse locale est livré sous la forme d'un fichier : `00-depart.json`. Vous le trouverez dans le dossier `labs` de ce cours, à côté du PDF que vous êtes en train de lire. Ce fichier décrit tout le laboratoire : les machines, leurs câbles et leur configuration de départ.

Pour le charger :

1. ouvrez Ubuntu Sandbox dans votre navigateur ;
2. dans la barre d'outils, cliquez sur le bouton **Importer** ;
3. choisissez le fichier `00-depart.json`.

Treize équipements apparaissent sur le canevas, reliés par des câbles.

::: info
Au fil du cours, je vous donnerai d'autres fichiers du dossier `labs` : `01-reseau-de-base.json` à la fin de la partie 1, et ainsi de suite. Chacun est un **point de contrôle** : l'état exact du laboratoire à la fin de la partie. Si vous vous perdez, vous pouvez repartir du dernier.
:::

### Le tour du propriétaire

Voici ce que contient notre laboratoire :

<figure><img src="figures/campus.svg" alt="Le laboratoire de la Caisse locale de Brumevent"/><figcaption>Le laboratoire de la Caisse locale de Brumevent</figcaption></figure>

| Équipement | Rôle | Adresse |
|------|--------------|--------|
| `FGT-01` | notre **FortiGate**, au centre de tout | à configurer |
| `R-ISP` | le routeur de l'opérateur (Cisco), qui nous relie à Internet | `203.0.113.1` côté FortiGate, `198.51.100.1` côté Internet |
| `INTERNET` | un serveur qui représente « le reste du monde » | `198.51.100.10` |
| `SW-LAN` | le commutateur du réseau interne | |
| `PC-ADMIN` | le poste de l'administrateur : le vôtre | `192.168.10.10` |
| `PC-COMPTA` | le poste de la comptabilité | `192.168.10.11` |
| `SRV-WEB` | le serveur web de l'agence, dans la DMZ | `192.168.20.10` |
| `PC-SALLE` | un poste de la future salle de réunion, branché sur `port3` ; il n'a pas encore d'adresse | à venir (partie 3) |
| `FGT-02` | le FortiGate de la petite agence de **Valmont**, relié à l'opérateur ; il est neuf, nous le configurerons en partie 4 | à venir |
| `PC-VALMONT` | un poste de l'agence de Valmont | `10.50.0.10` |
| `PORTABLE` | le PC portable d'une télétravailleuse, sous Linux, chez son fournisseur d'accès. Il se connectera à l'agence avec strongSwan, le client VPN IPsec libre | `203.0.113.10` |
| `PORTABLE-WIN` | le PC portable d'un chargé de clientèle, sous Windows, chez le même fournisseur. Il se connectera avec le client VPN intégré de Windows | `203.0.113.14` |
| `SW-OPERATEUR` | le commutateur de l'opérateur. Un routeur Cisco ISR 2911 n'a que trois ports : l'agence de Valmont et les deux télétravailleurs partagent donc le port `Gi0/2` de `R-ISP`, qui porte une adresse pour chacun (`203.0.113.5`, `203.0.113.9` et `203.0.113.13`) | |

Le FortiGate possède quatre branchements utiles :

- **`wan1`**, relié à l'opérateur : c'est la porte vers Internet ;
- **`port1`**, relié au commutateur du LAN ;
- **`port2`**, relié directement au serveur web : c'est la DMZ ;
- **`port3`**, relié au poste de la future salle de réunion (nous nous en servirons plus tard).

::: question
Pourquoi des adresses en `203.0.113.x` et `198.51.100.x` ? Ce ne sont pas des adresses Internet normales !
:::

Bien vu : ce sont des adresses **réservées à la documentation** (par la norme RFC 5737). On est sûr de ne jamais les rencontrer sur le vrai Internet, donc de ne gêner personne. Quant au LAN et à la DMZ, ils utilisent des adresses **privées** (`192.168.x.x`), que vous connaissez sans doute déjà : elles ne sont pas routables sur Internet, et nous apprendrons au chapitre 8 à les *traduire*.

### Ouvrir la console du FortiGate

Double-cliquez sur `FGT-01` : le terminal s'ouvre. Vous parlez directement à FortiOS, sur sa **console**. Posons-lui d'abord la question la plus simple : qui es-tu ?

```fortios
FGT-01 # get system status
Version: FortiGate-VM64-KVM v7.6.2,build3462,250127 (GA.F)
Virus-DB: 1.00000(2020-01-01 01:00)
IPS-DB: 1.00000(2020-01-01 01:00)
APP-DB: 1.00000(2020-01-01 01:00)
IPS-Engine: 0.00000(2020-01-01 01:00)
Serial-Number: FGVMEV0084683554
License Status: Valid
VM Resources: 1 CPU/1 allowed, 1985 MB RAM/1985 MB allowed
Log hard disk: Available
Hostname: FGT-01
Operation Mode: NAT
Current virtual domain: root
Max number of virtual domains: 10
Virtual domains status: 1 in NAT mode, 0 in TP mode
Virtual domain configuration: disable
FIPS-CC mode: disable
Current HA mode: standalone
Branch point: 3462
Release Version Information: GA
FortiOS x86-64: Yes
System time: Tue Dec 22 08:30:00 2026
Last reboot reason: power cycle
```

Prenez le temps de lire ces lignes, elles sont riches d'enseignements :

- `Version` indique le modèle (`FortiGate-VM64-KVM`), la version de FortiOS (`v7.6.2`) et le numéro de build ;
- `Serial-Number` est le numéro de série : unique pour chaque FortiGate, il identifie l'équipement chez Fortinet ;
- `Operation Mode: NAT` signifie que le FortiGate fonctionne comme un **routeur** entre des réseaux distincts, et non comme un pont transparent. C'est le mode que nous utiliserons tout au long du cours ;
- `Current HA mode: standalone` : pas de haute disponibilité, un seul boîtier (nous verrons le cluster dans la partie 5) ;
- `Virus-DB`, `IPS-DB`, `APP-DB` : les bases de signatures. Elles sont à `1.00000` car notre laboratoire n'est relié à aucun service Fortinet. Retenez-le, nous y reviendrons en partie 3.
- `Current virtual domain: root` : un FortiGate peut être découpé en plusieurs pare-feu virtuels appelés **VDOM** ; nous restons dans le VDOM par défaut, `root`, jusqu'au chapitre 29 qui leur est consacré.

Et côté matériel :

```fortios
FGT-01 # get hardware status
Model name: FortiGate-VM64-KVM
ASIC version: not available
CPU: QEMU Virtual CPU version 2.5+
Number of CPUs: 1
RAM: 1993 MB
Compact Flash: 2056 MB /dev/vda
Hard disk: 30720 MB /dev/vdb
USB Flash: not available
```

Une machine virtuelle sobre : un processeur, 2 Go de mémoire, et deux disques (le premier pour le système, le second pour les journaux).

### Pas encore de réseau

Avant de continuer, vérifions quelque chose d'important. Depuis le poste `PC-ADMIN`, essayons de joindre la future passerelle, c'est-à-dire l'adresse que nous donnerons à `port1` :

```console
root@pc-admin:~# ping -c 2 192.168.10.1
PING 192.168.10.1 (192.168.10.1) 56(84) bytes of data.
From 192.168.10.10 icmp_seq=1 Destination Host Unreachable
From 192.168.10.10 icmp_seq=2 Destination Host Unreachable

--- 192.168.10.1 ping statistics ---
2 packets transmitted, 0 received, +2 errors, 100% packet loss, time 1000ms
```

`Destination Host Unreachable`, cent pour cent de pertes : normal, puisque le FortiGate n'a pas encore d'adresse sur `port1`. Voilà notre point de départ : un pare-feu sorti d'usine, qui ne sait encore rien du réseau qu'il doit protéger.

::: remember
Un FortiGate neuf ne sert à rien tant qu'on ne lui a pas dit **qui sont ses voisins** (adresses des interfaces), **où est le reste du monde** (routes) et **ce qui a le droit de passer** (politiques). Ces trois étapes sont le fil conducteur des deux premières parties.
:::

::: summary
- **Fortinet** fabrique les **FortiGate**, qui exécutent le système **FortiOS**. Notre laboratoire simule un FortiGate-VM sous FortiOS 7.6.
- Le laboratoire se charge en important `00-depart.json` dans Ubuntu Sandbox ; chaque partie fournit un point de contrôle.
- `get system status` donne la version, le numéro de série, le mode de fonctionnement (NAT) et l'état de la haute disponibilité.
- Notre FortiGate relie trois réseaux : Internet (`wan1`), le LAN (`port1`) et la DMZ (`port2`).
- Un FortiGate neuf n'a encore aucune connectivité utile : il faut lui donner des adresses, des routes et des politiques.
:::
