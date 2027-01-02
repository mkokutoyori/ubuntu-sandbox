## Le laboratoire

Firmin vous ouvre le local technique, une ancienne réserve sans fenêtre où ronronne une armoire de fer. « Voilà la bête, dit-il. La nuit, elle clignote. »

Nous allons ouvrir la même armoire, mais dans votre navigateur.

### Importer le laboratoire

Le laboratoire est livré sous la forme d'un fichier : `00-depart.json`. Vous le trouverez dans le dossier `labs` de ce cours, à côté du PDF que vous êtes en train de lire. Ce fichier décrit tout : les machines, leurs câbles, leur configuration de départ.

Pour le charger :

1. ouvrez Ubuntu Sandbox dans votre navigateur ;
2. dans la barre d'outils, cliquez sur le bouton **Importer** ;
3. choisissez le fichier `00-depart.json`.

Dix-sept équipements apparaissent sur le canevas. Pour travailler sur l'un d'eux, **double-cliquez** dessus : son terminal s'ouvre.

::: info
Au fil du cours, je vous donnerai d'autres fichiers du dossier `labs` : `01-fin-partie-1.json` à la fin de la première partie, et ainsi de suite. Chacun est un **point de contrôle** : l'état exact du laboratoire à cet instant. Si vous vous perdez, repartez du dernier. Et entre deux séances, le bouton **Enregistrer** garde votre propre laboratoire dans le navigateur.
:::

### Le tour du propriétaire

<figure><img src="figures/musee.svg" alt="Le câblage du musée : trois commutateurs, deux routeurs, l'opérateur, et le site des Réserves"/><figcaption>Le câblage du musée, tel que vous le trouvez</figcaption></figure>

#### Les commutateurs du musée

Un **commutateur** (*switch*) relie les machines d'un même bâtiment. Le musée en a trois :

- `SW-COEUR`, dans l'armoire. Les deux autres s'y raccrochent, et le serveur y est branché ;
- `SW-ACCUEIL`, derrière la billetterie : la caisse, et les prises de la galerie ;
- `SW-ATELIER`, au premier étage : le bureau d'Adèle, le vôtre, et l'atelier de Basile.

Suivez les câbles du doigt. Il y en a **deux** entre le cœur et l'accueil, et un câble relie directement l'accueil à l'atelier. Ce triangle n'est pas une erreur : c'est une sécurité. Ou une catastrophe, selon la façon dont on s'en occupe ; nous verrons cela au chapitre 10.

#### Les routeurs

Un **routeur** relie des réseaux différents entre eux. Le musée en a deux, côte à côte : `R-ORVALLE`, le titulaire, et `R-SECOURS`, sa doublure. Tous deux ont une patte vers `SW-COEUR` et une patte vers l'opérateur.

#### L'opérateur et Internet

`R-FAI` et `SW-OPERATEUR` sont chez le fournisseur d'accès, et `SRV-INTERNET` joue le rôle du reste du monde. Ils sont déjà configurés, et **nous n'y toucherons jamais** : dans la vraie vie non plus, on n'a pas la main sur les équipements de son opérateur.

#### Les Réserves

À quelques kilomètres, dans une ancienne filature, le musée garde les automates qui ne sont pas exposés. `R-RESERVES`, `SW-RESERVES` et `PC-RESERVES` forment ce petit site. Il a son propre accès à Internet, et une **fibre** louée à la ville le relie directement au musée.

#### Les postes

| Machine | Qui | Système | Adresse aujourd'hui |
|---|---|---|---|
| `PC-RESEAU` | vous | Linux | `192.168.1.10` |
| `SRV-MUSEE` | la caisse et les réservations | Linux | `192.168.1.20` |
| `PC-BILLETTERIE` | Nour | Windows | `192.168.1.30` |
| `PC-DIRECTION` | Adèle | Windows | `192.168.1.40` |
| `PC-VISITEUR` | la prise de la galerie | Linux | `192.168.1.50` |
| `PC-INTRUS` | personne, pour l'instant | Linux | éteint |
| `PC-RESERVES` | l'inventaire des Réserves | Linux | `10.2.0.10` |

`PC-INTRUS` attend son heure. Il l'aura dans la partie 4.

::: question
Pourquoi des adresses en `203.0.113.x` et `198.51.100.x` ?
:::

Parce que ces blocs sont **réservés à la documentation** (RFC 5737) : on est sûr de ne jamais les rencontrer sur le vrai Internet, donc de ne déranger personne. Ils joueront pour nous le rôle des adresses publiques. Les `192.168.x.x` et les `10.x.x.x`, elles, sont de vraies adresses **privées** (RFC 1918), les mêmes que chez vous : n'importe qui peut les employer à l'intérieur de ses murs, et aucune ne circule sur Internet.

### Deux boîtes dans une armoire

Regardons de plus près ces fameuses machines. Double-cliquez sur `R-ORVALLE`. Le terminal qui s'ouvre joue le rôle du **câble console**, ce câble souvent bleu ciel que l'on branche directement entre son portable et l'équipement. C'est le seul moyen de parler à une machine qui n'a encore aucune adresse.

```ios
R-ORVALLE>show ip interface brief
Interface                  IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0         unassigned      YES unset  administratively down down
GigabitEthernet0/1         unassigned      YES unset  administratively down down
GigabitEthernet0/2         unassigned      YES unset  administratively down down
```

Trois **interfaces**, c'est-à-dire trois prises : `GigabitEthernet0/0`, `0/1` et `0/2`. Aucune n'a d'adresse (`unassigned`), et toutes sont `administratively down`, « éteintes sur ordre ». Un routeur Cisco neuf garde tous ses volets fermés, et c'est à vous de les ouvrir un par un.

```ios
R-ORVALLE>show version
Cisco IOS Software, C2900 Software (C2900-UNIVERSALK9-M), Version 15.7(3)M5

ROM: System Bootstrap, Version 15.0(1r)M15

R-ORVALLE uptime is 0 minutes
System returned to ROM by power-on
System image file is "flash:c2900-universalk9-mz.SPA.157-3.M5.bin"

Technology Package License Information for Module:'c2900'

-----------------------------------------------------------------
Technology    Technology-package           Technology-package
              Current       Type           Next reboot
-----------------------------------------------------------------
ipbase        ipbasek9      Permanent      ipbasek9
security      securityk9    Permanent      securityk9
uc            None          None           None
data          None          None           None

Cisco CISCO2911/K9 (revision 1.0) with 491520K/32768K bytes of memory.
Processor board ID FTX8249DR19
3 Gigabit Ethernet interfaces
DRAM configuration is 64 bits wide with parity enabled.
255K bytes of non-volatile configuration memory.

Configuration register is 0x2102
```

`show version` est la carte d'identité de la machine. On y lit le modèle (un `CISCO2911`), la version du système (`15.7(3)M5`), le temps écoulé depuis le démarrage, et l'inventaire de ses prises. C'est la première commande à taper devant un équipement inconnu, et c'est la première chose que demandera un auditeur : une version ancienne a des failles connues et publiées.

Passons au commutateur, `SW-COEUR` :

```ios
SW-COEUR>show interfaces status
Port      Name               Status       Vlan       Duplex  Speed Type
Fa0/1                        connected    1          a-full  a-100 10/100BaseTX
Fa0/2                        notconnect   1            auto   auto 10/100BaseTX
Fa0/3                        notconnect   1            auto   auto 10/100BaseTX
[... 16 lignes omises ...]
Fa0/20                       notconnect   1            auto   auto 10/100BaseTX
Fa0/21                       connected    1          a-full  a-100 10/100BaseTX
Fa0/22                       connected    1          a-full  a-100 10/100BaseTX
Fa0/23                       connected    1          a-full  a-100 10/100BaseTX
Fa0/24                       notconnect   1            auto   auto 10/100BaseTX
Gi0/1                        notconnect   1            auto   auto 10/100/1000BaseTX
Gi0/2                        notconnect   1            auto   auto 10/100/1000BaseTX
```

Le contraste est frappant. Le commutateur a vingt-six prises, et celles où un câble est branché sont déjà `connected`. **Personne n'a rien allumé.** C'est ce qui explique le réseau de Basile : un routeur neuf ne fait rien tant qu'on ne lui dit rien, un commutateur neuf fait tout tant qu'on ne lui dit rien.

::: remember
Un routeur Cisco sort du carton **fermé** ; un commutateur Cisco sort du carton **ouvert**. Le premier attend vos ordres, le second se passe de votre avis.
:::

Dernière colonne à remarquer, `Vlan` : toutes les prises portent le numéro `1`. Ce petit `1` est la rue unique où tout le monde habite. Nous le ferons disparaître au chapitre 8.

### Des voisins bavards

Vous avez une armoire, des câbles, et un doute : où va celui-ci ? On peut le suivre à la main derrière les meubles. On peut aussi demander à l'équipement :

```ios
SW-COEUR>show cdp neighbors
Capability Codes: R - Router, T - Trans Bridge, B - Source Route Bridge
                  S - Switch, H - Host, I - IGMP, r - Repeater

Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID
SW-ACCUEIL       Fas 0/21          175        S           Cisco Cat Fas 0/21
SW-ACCUEIL       Fas 0/22          175        S           Cisco Cat Fas 0/22
SW-ATELIER       Fas 0/23          175        S           Cisco Cat Fas 0/23

Total cdp entries displayed : 3
```

**CDP** (*Cisco Discovery Protocol*) est une petite manie des équipements Cisco : toutes les soixante secondes, chacun crie son nom sur toutes ses prises. Il suffit d'écouter pour dessiner le réseau. La ligne `SW-ATELIER  Fas 0/23 … Fas 0/23` se lit : « ma prise 23 est reliée à la prise 23 de SW-ATELIER ».

::: warning
C'est merveilleux pour vous, et tout aussi merveilleux pour quelqu'un qui aurait branché son portable dans la galerie : CDP crie aussi de ce côté-là, avec le nom, le modèle et la version. Nous le ferons taire là où il n'a rien à faire, dans la partie 4.
:::

### Exercice

Demandez à `SW-ACCUEIL` qui sont ses voisins, et vérifiez le triangle de la figure. Pourquoi les routeurs n'apparaissent-ils nulle part, alors que `SW-COEUR` leur est relié ?

::: info
**Correction.**

```ios
SW-ACCUEIL>show cdp neighbors
Capability Codes: R - Router, T - Trans Bridge, B - Source Route Bridge
                  S - Switch, H - Host, I - IGMP, r - Repeater

Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID
SW-COEUR         Fas 0/21          175        S           Cisco Cat Fas 0/21
SW-COEUR         Fas 0/22          175        S           Cisco Cat Fas 0/22
SW-ATELIER       Fas 0/24          175        S           Cisco Cat Fas 0/24

Total cdp entries displayed : 3
```

Deux câbles vers le cœur, un vers l'atelier : le triangle est bien là. Quant aux routeurs, leurs volets sont fermés. Une prise éteinte n'envoie rien, pas même son nom ; du point de vue du commutateur, il n'y a personne au bout du câble. CDP ne dessine que ce qui est vivant.
:::

### En résumé

- Le laboratoire s'importe depuis `labs/00-depart.json`, et chaque fin de partie a son point de contrôle.
- Un **commutateur** relie les machines d'un même lieu ; un **routeur** relie des réseaux différents.
- Le câble **console** est la porte d'entrée d'un équipement sans adresse.
- `show version` donne l'identité, `show ip interface brief` (routeur) et `show interfaces status` (commutateur) donnent l'état des prises.
- `show cdp neighbors` dessine le réseau à votre place.
