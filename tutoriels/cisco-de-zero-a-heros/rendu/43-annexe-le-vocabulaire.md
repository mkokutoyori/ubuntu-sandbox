## Annexe B : le vocabulaire

Chaque mot, en une phrase, avec le chapitre où nous l'avons rencontré. Les expressions du livre (*la pièce, la porte, la doublure*) vous serviront le jour où il faudra l'expliquer à quelqu'un d'autre.

| Le mot | En clair | Chap. |
|---|---|---|
| **AAA** | qui êtes-vous, qu'avez-vous le droit de faire, qu'avez-vous fait : trois questions posées à un serveur central | 20 |
| **ACL** (liste d'accès) | une liste de règles lues de haut en bas ; la première qui correspond décide, et tout ce qui n'est pas permis est refusé | 31 |
| **ARP** | la question criée dans la pièce : « qui a cette adresse IP ? » | 5 |
| **AS** (système autonome) | un réseau indépendant, maître chez lui, qui porte un numéro unique sur Internet | 38 |
| **BGP** | le protocole par lequel les AS se disent ce qu'ils savent joindre, et par qui l'on passe | 38 |
| **BPDU** | le message par lequel les commutateurs élisent une racine et repèrent les boucles | 10 |
| **CDP** | la manie qu'ont les équipements Cisco de crier leur nom à leurs voisins | 2 |
| **Console** | la porte physique d'un équipement, celle qui marche quand plus rien ne marche | 2 |
| **DAI** | le garde qui vérifie que celui qui répond à une question ARP ne ment pas | 29 |
| **DHCP** | le standard qui distribue adresses, masques et passerelles | 13 |
| **DHCP snooping** | le garde qui n'accepte de standard que sur les prises de confiance | 29 |
| **Diffusion** (*broadcast*) | une trame adressée à tout le monde dans la pièce | 5 |
| **Distance administrative** | la confiance accordée à la source d'une route ; la plus petite gagne | 14 |
| **EtherChannel** | plusieurs câbles qui n'en font qu'un | 11 |
| **HSRP** | un routeur imaginaire, joué à tour de rôle par deux vrais | 16 |
| **Fuite de routes** (*route leak*) | annoncer par mégarde des réseaux qui ne sont pas les siens, et devenir un lieu de passage | 39 |
| **Masque** | l'endroit où l'on coupe une adresse entre la rue et le numéro | 1 |
| **Masque générique** (*wildcard*) | le masque à l'envers : `0` doit correspondre, `255` peu importe | 14 |
| **NAT / PAT** | remplacer l'adresse privée par la publique, et garder un ticket de vestiaire | 15 |
| **NTP** | mettre toutes les horloges d'accord | 21 |
| **OSPF** | des routeurs qui se racontent leurs liaisons et en déduisent la même carte | 14 |
| **Passerelle** | la machine à qui l'on confie ce qui sort de la rue | 1 |
| **Portfast** | « ici, il n'y a qu'un poste : n'attends pas » | 10 |
| **Préférence locale** (*local preference*) | la note, partagée par nos routeurs, qui décide par où l'on sort ; la plus haute gagne | 39 |
| **Prochain saut** (*next hop*) | le routeur à qui confier le paquet ensuite | 38 |
| **Port-security** | combien de visages, et lesquels, ont le droit de se présenter à cette prise | 28 |
| **RADIUS** | le registre central des comptes, consulté par tous les équipements | 20 |
| **Racine** (*root bridge*) | le commutateur à partir duquel on dessine l'arbre sans boucle | 10 |
| **Réseau à plat** | une seule pièce pour tout le monde | 1 |
| **SNMP** | la façon dont un superviseur interroge les équipements, et dont ils l'appellent à l'aide | 23 |
| **SSH** | la porte d'administration à distance, chiffrée | 18 |
| **SVI** | l'interface virtuelle d'un commutateur dans un VLAN : la porte de la pièce | 12 |
| **Syslog** | le journal, et la façon de l'envoyer ailleurs | 22 |
| **Table de routage** | le panneau indicateur du routeur ; la ligne la plus précise gagne | 6 |
| **Table MAC** | le carnet où le commutateur note quel visage est derrière quelle prise | 5 |
| **Trunk** | un câble qui transporte plusieurs VLAN, chaque trame portant son étiquette | 9 |
| **VLAN** | une pièce dans le commutateur | 8 |
| **VLAN natif** | la pièce où tombent les trames sans étiquette ; elle doit être vide | 9 |
| **VPN** | un couloir privé à travers la rue de tout le monde | 35 |
| **Zone** (pare-feu) | un groupe d'interfaces de même confiance ; rien ne passe d'une zone à l'autre sans règle | 32 |

### Les masques courants

| Court | Long | Générique | Adresses utilisables | On le rencontre… |
|---|---|---|---|---|
| `/16` | `255.255.0.0` | `0.0.255.255` | 65 534 | pour résumer un site entier |
| `/24` | `255.255.255.0` | `0.0.0.255` | 254 | dans une pièce |
| `/29` | `255.255.255.248` | `0.0.0.7` | 6 | chez l'opérateur, ou en transit |
| `/30` | `255.255.255.252` | `0.0.0.3` | 2 | entre deux routeurs |
| `/32` | `255.255.255.255` | `0.0.0.0` | 1 | pour désigner une seule machine |

### Les ports à connaître

| Port | Protocole | À quoi il sert | Chap. |
|---|---|---|---|
| 22 | TCP | SSH, l'administration chiffrée | 18 |
| 23 | TCP | Telnet, l'administration **en clair** : à éteindre | 18 |
| 67, 68 | UDP | DHCP, le standard et ses clients | 13 |
| 80, 443 | TCP | le web, en clair et chiffré | 1 |
| 123 | UDP | NTP, l'heure | 21 |
| 161, 162 | UDP | SNMP, les questions et les alertes | 23 |
| 179 | TCP | BGP, la conversation entre opérateurs | 38 |
| 514 | UDP | syslog, le journal | 22 |
| 1812, 1813 | UDP | RADIUS, l'identité et la comptabilité | 20 |
| 500, 4500 | UDP | IKE, la négociation d'un VPN | 35 |
