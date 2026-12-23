## Observer le pare-feu : sessions, traces et journaux

Un pare-feu qui ne marche pas est un pare-feu qu'on ne sait pas observer. Dans ce chapitre, nous allons apprendre trois outils qui répondent chacun à une question différente :

| Outil | Question |
|-------|----------|
| `diagnose debug flow` | **Pourquoi** ce paquet a-t-il été accepté ou refusé ? |
| `diagnose sniffer packet` | **Que voit** réellement l'interface ? |
| les **journaux** (*logs*) | **Que s'est-il passé** hier ? |

### Suivre la décision d'un paquet : `debug flow`

Notre poste d'administration tente de joindre le serveur web de la DMZ, et ça ne marche pas : nous n'avons écrit aucune politique `port1 → port2`. Le diagnostic le plus puissant de FortiOS est le **debug flow** : il montre, étape par étape, ce que le FortiGate pense de chaque paquet.

On commence par **armer** la trace, avec un filtre pour ne voir que la conversation qui nous intéresse (sinon, on est noyé) :

{{step:ch9-flow-armer}}

Puis on génère le trafic, depuis le poste :

{{step:ch9-flow-trafic-refuse}}

Le `curl` n'affiche rien : il a expiré. Voyons pourquoi :

{{step:ch9-flow-trace-refuse}}

::: info
Sur un vrai FortiGate, la trace s'affiche en direct dans la console, au moment où le trafic passe. Dans notre simulateur, la trace s'accumule et on l'affiche en retapant `diagnose debug enable`. Le contenu des lignes est le même.
:::

Lisez ces lignes comme un journal de bord :

- `received a packet(proto=6, 192.168.10.10:{{var:PORT_REFUSE}}->192.168.20.10:80) … from port1` : un paquet TCP arrive par `port1` ;
- `find a route: … via port2` : le routage trouve l'interface de sortie ;
- `Denied by forward policy check (policy 0)` : **verdict**. La politique 0, c'est le refus implicite : aucune politique ne correspondait.

Nous avons trouvé la cause, sans deviner. Écrivons la politique manquante :

{{step:ch9-politique-dmz}}

Notez que cette politique est précise : seul `LAN-Postes` vers le seul `SRV-WEB-prive`, et seulement trois services. Le LAN n'a pas besoin d'autre chose pour consulter le site interne.

On réarme une trace propre (on remet à zéro, puis on repose le même filtre) et on retente :

{{step:ch9-flow-rearmer}}

{{step:ch9-flow-trafic-permis}}

Cette fois le serveur répond. Et le diagnostic ?

{{step:ch9-flow-trace-permis}}

Le verdict a changé : `Allowed by Policy-4`. Si nous n'avions pas réarmé la trace, l'ancien refus s'y trouverait encore avant le succès, et nous aurions pu lire un vieux verdict : il faut toujours **repartir d'une trace propre** (`diagnose debug reset`).

On n'oublie pas de **tout désarmer** quand on a fini :

{{step:ch9-flow-arret}}

::: warning
Laisser un `debug flow` actif sur un boîtier en production le ralentit, et noie la console. La règle : un filtre précis, un nombre limité de paquets (`trace start 20`), et on coupe dès qu'on a la réponse.
:::

### Regarder passer les paquets : le sniffer

Le `debug flow` montre la *pensée* du FortiGate. Le **sniffer** montre la *réalité* : les paquets qui traversent les interfaces, comme un `tcpdump`. Il répond à la question : « le paquet est-il seulement arrivé ? est-il reparti ? ».

Générons un ping, puis relisons-le. (Sur un vrai boîtier, on lance le sniffer **d'abord**, puis le trafic, et les paquets défilent en direct ; le simulateur, lui, garde les derniers paquets en mémoire et vous les montre après coup.)

{{step:ch9-trafic-sniffer}}

{{step:ch9-sniffer}}

La syntaxe est `diagnose sniffer packet <interface> '<filtre>' <niveau> <nombre>` :

- l'interface : `any` pour toutes, ou un nom (`port1`) ;
- le filtre : la syntaxe des filtres BPF, la même que `tcpdump` (`'icmp'`, `'host 192.168.20.10 and port 80'`) ;
- le niveau de détail : `4` affiche les en-têtes **et le nom de l'interface** ;
- le nombre de paquets à capturer avant de s'arrêter.

Lisons la capture : la requête entre par `port1` (`192.168.10.10 -> 192.168.20.10`), ressort par `port2`, la réponse fait le chemin inverse. Quatre paquets pour un ping : exactement ce qu'on attend d'un pare-feu qui route.

::: remember
**Sniffer** : « est-ce que ça arrive ? ». **Debug flow** : « qu'est-ce que le pare-feu en fait ? ». Quand un flux ne passe pas, on commence par le sniffer côté entrée, puis le debug flow, puis le sniffer côté sortie.
:::

### Les journaux : la mémoire du pare-feu

Le debug est éphémère. Pour garder une trace, il y a les **journaux** (*logs*). Nous avons mis `logtraffic all` sur nos politiques : chaque session y est donc enregistrée. Interrogeons-les :

{{step:ch9-journaux}}

La commande `execute log filter category 0` sélectionne les journaux de **trafic** (la catégorie 0) ; `execute log display` les affiche. Chaque entrée est une suite de `clé=valeur`. Les plus utiles :

| Champ | Signification |
|-------|---------------|
| `srcip`, `dstip`, `srcport`, `dstport` | la conversation |
| `srcintf`, `dstintf` | les interfaces traversées |
| `policyid`, `policyname` | **la politique qui a décidé** |
| `action` | `accept`, `deny`, `close`… |
| `trandisp`, `tranip`, `tranport` | la traduction appliquée (`snat` ou `dnat`) |
| `sentbyte`, `rcvdbyte` | volume émis et reçu |

Chaque ligne se lit comme une phrase : « le poste 192.168.10.10 a joint 192.168.20.10 en TCP/80, la politique 4 *LAN-vers-DMZ* l'a autorisé, 396 octets sont partis ». C'est la matière première de toute enquête, et la preuve qu'un auditeur demandera.

::: info
Dans ce cours, les journaux sont stockés sur le disque de notre boîtier virtuel. En production, on les envoie en général à un serveur central (**syslog**) ou à un outil dédié (FortiAnalyzer) : un attaquant qui prend le pare-feu peut effacer ses journaux locaux, pas ceux qu'il a déjà envoyés ailleurs. Nous y reviendrons en partie 8.
:::

### Exercices

1. Écrivez les commandes qui suivent la décision du pare-feu pour les seuls paquets HTTPS de `PC-COMPTA` (`192.168.10.11`). Quelle commande n'oubliez-vous surtout pas ensuite ?
2. Le sniffer montre la requête qui entre par `port1`, puis la même qui sort par `wan1`, et rien d'autre. Où est le problème ?
3. Un utilisateur se plaint d'une coupure survenue « hier vers dix-sept heures ». Lequel des trois outils de ce chapitre vous est utile ? Pourquoi pas les deux autres ?

::: summary
- `diagnose debug flow` suit la **décision** d'un paquet : routage, politique appliquée, traduction. `Denied … (policy 0)` signale un refus implicite.
- On l'arme avec un **filtre précis**, on génère le trafic, on lit, puis on **désarme** (`diagnose debug reset`).
- `diagnose sniffer packet` montre les paquets réels qui traversent les interfaces (filtres BPF, niveau 4 pour voir les interfaces).
- Les **journaux** (`execute log display`) conservent l'historique : qui, quoi, quelle politique, quelle traduction.
- Méthode : sniffer en entrée, debug flow, sniffer en sortie.
:::
