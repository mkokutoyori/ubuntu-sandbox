## Le laboratoire

Ouvrez Ubuntu Sandbox dans votre navigateur, cliquez sur **Import**, et choisissez le fichier `labs/00-fruitiere.json`. Quelques secondes plus tard, la Fruitière apparaît, câblée et allumée.

<figure><img src="figures/reseau.svg" alt="Le réseau de la Fruitière : les bureaux, la salle des serveurs, Internet, et une machine sans câble, AC-RACINE"/><figcaption>Le réseau de la Fruitière. Cherchez l'intrus : une machine n'a pas de câble, et ce n'est pas un oubli.</figcaption></figure>

### Qui est qui

| Machine | Ce que c'est | Adresse |
| --- | --- | --- |
| `PC-ADMIN` | votre poste, sous Linux | 192.168.50.10 |
| `PC-BLANCHE` | le poste de la présidente, sous Windows | 192.168.50.20 |
| `SRV-AC` | un serveur neuf et vide : la future autorité émettrice | 192.168.60.10 |
| `SRV-WEB` | la boutique en ligne, et bientôt l'espace des artisans | 192.168.60.20 |
| `SRV-DOMAINE` | un serveur Windows, pour plus tard | 192.168.60.30 |
| `R-COMBELUNE` | le routeur de la Fruitière, et son DNS | .1 partout |
| `R-ALPAGE` | le routeur du chalet d'alpage | 203.0.113.20 |
| `PC-CLIENT` | un client, quelque part sur Internet | 203.0.113.50 |
| `PC-FAUSSAIRE` | devinez | 203.0.113.66 |
| `AC-RACINE` | un ordinateur portable **sans aucun câble** | aucune |

Double-cliquez sur `PC-ADMIN` : un terminal s'ouvre, et vous êtes `root`. Tapez :

```console
root@pc-admin:~# hostname
pc-admin
root@pc-admin:~# ip -br addr show eth0
eth0             UP             192.168.50.10/24 fe80::ff:fe00:55/64
root@pc-admin:~# openssl version
OpenSSL 3.0.2 15 Mar 2022 (Library: OpenSSL 3.0.2 15 Mar 2022)
```

La troisième ligne est importante. `openssl` est **le** couteau suisse de ce livre : il fabrique des clés, lit des certificats, signe, vérifie, et se comporte même en serveur quand on le lui demande. Il est installé sur à peu près toutes les machines Linux de la planète. Sa réputation d'outil hargneux est méritée ; nous l'apprivoiserons commande après commande.

Les machines ont des noms, et le routeur sait les traduire en adresses :

```console
root@pc-admin:~# ping -c 1 srv-web
PING srv-web (192.168.60.20) 56(84) bytes of data.
64 bytes from 192.168.60.20 (192.168.60.20): icmp_seq=1 ttl=63 time=0.070 ms

--- srv-web ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.070/0.070/0.070/0.000 ms
root@pc-admin:~# dig +short pki.combelune.example
192.168.60.10
```

`pki.combelune.example` est un deuxième nom de `SRV-AC`. Il ne sert encore à rien, mais il sera imprimé dans **tous** les certificats que nous fabriquerons. Autant le choisir une bonne fois.

::: info
`.example` est un domaine réservé pour la documentation : personne ne peut l'acheter, donc aucun exemple de ce livre ne tombera par accident sur un vrai site. Même chose pour les adresses en `203.0.113.x`, qui jouent ici le rôle d'Internet.
:::

::: info
Dans les sorties imprimées ici, l'horloge du laboratoire marque le début de janvier 2027. Elle n'avance que lorsque l'on travaille, alors que l'histoire de la Fruitière, elle, court sur des mois. Ne vous étonnez donc pas de lire « lundi, 7 h 10 » dans le récit et « 5 janvier, 17 heures » dans le terminal.
:::

### La boutique, telle que la voit un client

Ouvrez maintenant le terminal de `PC-CLIENT` :

```console
root@pc-client:~# curl http://boutique.combelune.example/
<html><body><h1>Fruitiere de Combelune - la boutique</h1></body></html>
```

La boutique répond. Regardez l'adresse : `http://`, sans `s`. Le client n'a **aucun** moyen de savoir si cette page vient de Combelune ou d'un malin placé sur le trajet. Pour l'instant, il y croit parce que c'est écrit dessus. Comme sur l'étiquette.

### L'ermite

Il reste une machine à visiter. Ouvrez `AC-RACINE` :

```console
root@ac-racine:~# ip -br link show eth0
eth0             DOWN           02:00:00:00:00:69 <NO-CARRIER,BROADCAST,UP,MULTICAST>
root@ac-racine:~# ping -c 1 192.168.60.10
ping: connect: Network is unreachable
```

`DOWN`, `NO-CARRIER`, `Network is unreachable`. Pas de câble, pas d'adresse, pas de réseau du tout. C'est voulu : cette machine contiendra bientôt l'objet le plus précieux de la Fruitière, et le moyen le plus sûr de ne pas se faire voler quelque chose par le réseau est encore de ne pas y être.

::: question
Mais alors, comment fait-on pour lui donner des fichiers, et en récupérer ?
:::

Dans la vraie vie : avec une clé USB, tenue par quelqu'un que l'on connaît. Dans le laboratoire : avec le **presse-papiers**. Quand je vous dirai « portez ce fichier sur la clé USB », vous afficherez le fichier avec `cat` dans un terminal, vous le copierez, et vous le collerez dans le terminal d'en face. Un certificat n'est que du texte, il passe très bien par là.

Vous serez donc, physiquement, le seul lien entre la racine et le reste du monde. C'est exactement ainsi que cela se passe dans les vraies cérémonies, le costume en moins.

::: remember
Une seule règle pour ce laboratoire : **ne branchez jamais `AC-RACINE`**. Le simulateur vous laisserait faire. Anselme, non.
:::

### Se déplacer d'une machine à l'autre

Depuis `PC-ADMIN`, vous pouvez copier des fichiers vers les deux serveurs Linux avec `scp`, et y lancer une commande avec `ssh` : votre clé y est déjà autorisée. Vous pouvez aussi, tout simplement, ouvrir le terminal de chaque machine. Avant chaque commande, l'invite vous dit où vous êtes : `root@pc-admin`, `root@srv-ac`, et ainsi de suite. Prenez l'habitude de la lire. La moitié des catastrophes d'administration système commencent par une commande juste, tapée sur la mauvaise machine.

::: summary
- Le lab de départ est `labs/00-fruitiere.json` ; les autres fichiers du dossier sont des points de reprise.
- `openssl` est l'outil principal de ce livre.
- `AC-RACINE` n'a pas de réseau et n'en aura jamais. La « clé USB », c'est votre presse-papiers.
:::
