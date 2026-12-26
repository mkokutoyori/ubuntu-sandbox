## Le laboratoire de la Brûlerie

Assez parlé, place à la pratique ! Dans ce chapitre, nous allons ouvrir le laboratoire qui nous accompagnera pendant tout le cours, faire le tour du propriétaire et vérifier que tout le monde se parle. Aucune notion de journal ici : c'est un chapitre d'installation, comme quand on déballe un meuble en kit et qu'on vérifie qu'il ne manque aucune vis avant de commencer le montage.

Prenez le temps de le faire sérieusement. Un laboratoire mal installé, c'est la certitude de passer plus tard une heure à chercher pourquoi un message n'arrive pas… alors que le câble n'était tout simplement pas branché.

### Ouvrir le laboratoire

Le laboratoire de départ est fourni avec ce cours, dans le dossier `labs`, sous le nom `00-brulerie.json`. C'est un fichier de topologie : il décrit les machines, leurs câbles et leur configuration. Pour l'ouvrir :

1. lancez Ubuntu Sandbox dans votre navigateur ;
2. cliquez sur le bouton **Import** de la barre d'outils ;
3. choisissez le fichier `00-brulerie.json`.

Huit équipements apparaissent sur le plan de travail, reliés par sept câbles. Si vous voyez moins de huit machines, ou si une fenêtre d'avertissement s'est ouverte pendant l'import, ne continuez pas : téléchargez de nouveau le fichier, il a sans doute été abîmé en route.

::: info
Le simulateur ne sauvegarde pas tout seul ce que vous faites. Si vous voulez reprendre plus tard là où vous en êtes, utilisez le bouton **Export** pour enregistrer votre travail dans un fichier, que vous rouvrirez ensuite avec **Import**. Et si vous vous êtes perdu en route, pas de panique : réimportez `00-brulerie.json` et vous repartez d'un réseau tout propre.
:::

Le dossier `labs` contient aussi quatre laboratoires **de reprise**. Chacun est le réseau tel que vous l'aurez à la fin d'une partie, avec ses réglages et ses journaux :

| Fichier | Pour commencer |
|---------|----------------|
| `07-fin-de-la-partie-1.json` | la partie 2, au chapitre 8 |
| `12-fin-de-la-partie-2.json` | la partie 3, au chapitre 13 |
| `17-fin-de-la-partie-3.json` | la partie 4, au chapitre 18 |
| `22-fin-de-la-partie-4.json` | la partie 5, au chapitre 23 |

Ils servent à deux choses : sauter une partie que vous connaissez déjà, ou réparer un laboratoire devenu incompréhensible. L'horloge de chacun reprend au moment où il a été enregistré. Un seul détail à connaître : sur le routeur et les commutateurs, tapez `enable` avant votre première commande, car leurs consoles viennent de s'ouvrir.

### Le plan du réseau

Voici le réseau de la Brûlerie Mirabelle tel que vous venez de l'ouvrir :

| Équipement | Type | Rôle | Adresse |
|------------|------|------|---------|
| `R-MIRABELLE` | routeur Cisco | relie les bureaux et les serveurs | `192.168.10.1` et `192.168.50.1` |
| `SW-BUREAU` | commutateur Cisco | réseau des bureaux | `192.168.10.2` |
| `SW-SERVEURS` | commutateur Cisco | réseau des serveurs | `192.168.50.2` |
| `PC-ADMIN` | poste Linux (Ubuntu) | **votre** poste d'administrateur | `192.168.10.20` |
| `PC-COMPTA` | poste Windows 11 | le poste de la comptabilité | `192.168.10.21` |
| `SRV-LOGS` | serveur Linux (Ubuntu) | le futur collecteur de journaux | `192.168.50.10` |
| `SRV-WEB` | serveur Linux (Ubuntu) | la boutique en ligne | `192.168.50.20` |
| `SRV-FICHIERS` | Windows Server 2022 | le serveur de fichiers | `192.168.50.30` |

Le réseau est coupé en deux morceaux, deux **sous-réseaux** : celui des bureaux, `192.168.10.0/24`, et celui des serveurs, `192.168.50.0/24`. Le routeur `R-MIRABELLE` est assis entre les deux, avec un pied dans chacun : c'est lui qui fait passer les paquets d'un côté à l'autre. Chaque sous-réseau a son commutateur, sur lequel sont branchées les machines.

::: question
Pourquoi séparer les bureaux et les serveurs ? Tout aurait tenu dans un seul réseau !
:::

C'est vrai, et à la Brûlerie, avec huit machines, on aurait pu s'en passer. Mais c'est une habitude saine, que vous retrouverez dans presque toutes les entreprises : les serveurs, qui rendent des services à tout le monde, vivent à part des postes de travail, sur lesquels on clique sur des pièces jointes douteuses. Et pour nous, c'est une aubaine : les messages syslog devront **traverser un routeur** pour arriver au collecteur, exactement comme dans un vrai réseau.

Retenez surtout le nom de `SRV-LOGS`. Pour l'instant, c'est un serveur Ubuntu qui ne fait rien de particulier. À la fin de la partie 2, ce sera la pièce maîtresse du réseau : le serveur qui reçoit et range les journaux de toutes les autres machines.

### Ouvrir un terminal

Pour travailler sur une machine, il suffit de **double-cliquer** dessus : un terminal s'ouvre. Commençons par votre poste, `PC-ADMIN`, et demandons-lui qui il est et quelles adresses il possède :

{{step:ch02-pc-admin}}

La commande `hostname` affiche le nom de la machine, et `ip -br address` (*brief*, « en bref ») la liste de ses interfaces réseau, une par ligne, avec leur état et leurs adresses. On y lit trois choses :

- `lo` est l'interface de **bouclage** (*loopback*), une interface virtuelle qui permet à la machine de se parler à elle-même, à l'adresse `127.0.0.1`. Toutes les machines en ont une ;
- `eth0` est la carte réseau branchée sur le commutateur. Elle est `UP` (en service) et porte l'adresse `192.168.10.20/24` ; l'adresse qui commence par `fe80::` est une adresse IPv6 que la machine s'est attribuée toute seule, nous ne nous en servirons pas ;
- les autres cartes (`eth1`, `eth2`…) existent mais ne sont reliées à rien, d'où leur état `DOWN`.

::: info
Remarquez l'invite : `root@pc-admin:~#`. Elle vous dit que vous êtes connecté en tant que `root`, l'administrateur de la machine, sur la machine `pc-admin`, dans votre dossier personnel (le `~`). Le `#` final est réservé à `root` ; un utilisateur ordinaire a un `$`. Dans ce cours, nous travaillerons presque toujours en `root` sur les machines Linux : configurer un service de journalisation est une affaire d'administrateur.
:::

### Tout le monde se parle ?

Vérifions maintenant que votre poste joint le futur collecteur, de l'autre côté du routeur. L'outil pour cela, vous le connaissez sans doute déjà, c'est `ping` :

{{step:ch02-ping-srv-logs}}

Deux paquets envoyés, deux réponses reçues : `0% packet loss`, le chemin est bon. Remarquez au passage deux détails :

- nous avons tapé un **nom**, `srv-logs`, et pas une adresse. La machine a trouvé toute seule que ce nom correspondait à `192.168.50.10` : à la Brûlerie, c'est le routeur qui sert d'annuaire (de **serveur DNS**) à tout le réseau. Nous utiliserons beaucoup les noms dans ce cours, c'est plus parlant que les adresses ;
- la valeur `ttl=63`. Le **TTL** (*Time To Live*) est un compteur que chaque routeur traversé diminue de un. La machine d'en face a envoyé sa réponse avec un TTL de 64, nous l'avons reçue avec 63 : il y avait **un** routeur entre nous. C'est bien `R-MIRABELLE`.

Faites de même vers le poste de la comptabilité, qui est dans le même sous-réseau que vous :

{{step:ch02-ping-pc-compta}}

Cette fois, le TTL vaut `128` : la réponse vient d'une machine Windows (qui démarre ses compteurs à 128 et non à 64), et elle n'a traversé aucun routeur.

### Le routeur

Double-cliquez maintenant sur `R-MIRABELLE`. Vous voilà sur la **console** du routeur, le port sur lequel on branche un câble pour l'administrer quand on est à côté de lui. Les commandes de Cisco IOS se tapent dans différents **modes** ; à l'ouverture, vous êtes en mode **utilisateur** (l'invite se termine par `>`), où l'on ne peut pas faire grand-chose. La commande `enable` fait passer en mode **privilégié** (l'invite se termine par `#`), d'où l'on peut tout consulter :

{{step:ch02-routeur}}

La commande `show ip interface brief` est l'équivalent Cisco de notre `ip -br address` : une interface par ligne, avec son adresse et deux colonnes d'état. `Status` dit si l'interface est allumée (`up`) ou éteinte par l'administrateur (`administratively down`), `Protocol` si elle échange réellement des trames avec la machine d'en face. Les deux interfaces utiles, `GigabitEthernet0/0` côté bureaux et `GigabitEthernet0/1` côté serveurs, sont `up` et `up` : tout va bien. La troisième n'est reliée à rien et a été laissée éteinte.

::: warning
Sur un équipement Cisco, **l'ordre des modes compte**. Une commande `show` tapée en mode utilisateur peut vous répondre `% Invalid input detected`, non pas parce qu'elle est fausse, mais parce que vous n'avez pas encore tapé `enable`. Regardez toujours la fin de l'invite avant de vous inquiéter.
:::

Les deux commutateurs, `SW-BUREAU` et `SW-SERVEURS`, fonctionnent de la même façon que le routeur : même console, mêmes modes, mêmes commandes `show`. Nous y reviendrons au moment de leur faire envoyer leurs journaux.

### Les machines Windows

Double-cliquez enfin sur `PC-COMPTA`. Sous Windows, le terminal s'ouvre sur l'**invite de commandes** ; tapez `powershell` pour passer dans PowerShell, le terminal moderne de Windows, que nous utiliserons dans tout le cours. L'invite devient `PS C:\Users\User>` : `PS` pour PowerShell, puis le dossier dans lequel vous vous trouvez.

{{step:ch02-windows}}

`hostname` fonctionne comme sous Linux, et `ipconfig` est la commande historique de Windows pour afficher les adresses : on retrouve, sur la carte `Ethernet 0`, l'adresse `192.168.10.21`, le masque et la **passerelle par défaut**, le routeur. Les trois autres cartes sont débranchées (`Media disconnected`).

Pour tester le réseau, PowerShell a son propre `ping`, qui s'appelle `Test-Connection` :

{{step:ch02-windows-ping}}

Le poste de la comptabilité joint lui aussi le futur collecteur. Le serveur de fichiers, `SRV-FICHIERS`, se manipule exactement de la même manière.

### La boutique en ligne

Dernière vérification, et non des moindres pour le patron : la boutique en ligne. Elle tourne sur `SRV-WEB`, grâce à **nginx**, un serveur web très répandu. Depuis votre poste, demandons-lui sa page d'accueil avec `curl`, un petit client web en ligne de commande :

{{step:ch02-boutique}}

La boutique répond. Nous savons maintenant que :

- les huit machines sont allumées et correctement adressées ;
- les bureaux joignent les serveurs à travers le routeur ;
- les noms des machines sont connus de tout le réseau ;
- la boutique en ligne fonctionne.

C'est le point de départ idéal. Au chapitre suivant, nous ouvrirons enfin les journaux d'une machine Linux.

::: summary
- Le laboratoire de départ s'ouvre avec le bouton **Import**, à partir du fichier `labs/00-brulerie.json` ; on enregistre son travail avec **Export**.
- Le réseau de la Brûlerie compte deux sous-réseaux, les **bureaux** (`192.168.10.0/24`) et les **serveurs** (`192.168.50.0/24`), reliés par le routeur Cisco `R-MIRABELLE`.
- `SRV-LOGS` (`192.168.50.10`) deviendra le collecteur de journaux de tout le parc.
- On ouvre un terminal en double-cliquant sur une machine. Sous Linux, `ip -br address` affiche les adresses ; sur un équipement Cisco, `enable` puis `show ip interface brief` ; sous Windows, `ipconfig` dans PowerShell.
- `ping` (et `Test-Connection` sous Windows) vérifie qu'une machine en joint une autre ; le **TTL** de la réponse dit combien de routeurs ont été traversés.
:::
