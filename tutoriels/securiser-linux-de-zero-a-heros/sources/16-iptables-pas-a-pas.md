## iptables pas à pas

Au chapitre précédent, nous avons fait l'inventaire des portes du serveur et dressé la liste de ce qu'il doit accepter. Il est temps de donner ses consignes au concierge. Nous allons écrire les règles une par une, à la main, avec la commande `iptables`, en vérifiant à chaque étape ce qui se passe. C'est la façon la plus lente de configurer un pare-feu, et c'est précisément pour cela qu'on commence par elle : une fois que vous aurez compris ce que fait chaque règle, les outils plus simples du chapitre suivant n'auront plus de secret pour vous.

Toutes les commandes de ce chapitre se tapent sur `SRV-TILLEULS`, en tant que `root` (ou avec `sudo`), sauf mention contraire.

### Anatomie d'une commande iptables

Une commande `iptables` se lit comme une phrase. Prenons celle-ci, que nous allons taper dans un instant :

```
iptables -A INPUT -p tcp --dport 80 -j ACCEPT
```

- `-A INPUT` : ajoute (*append*) une règle à la fin de la chaîne INPUT ;
- `-p tcp` : pour les paquets du protocole TCP ;
- `--dport 80` : dont le port de destination (*destination port*) est 80 ;
- `-j ACCEPT` : saute (*jump*) vers la cible ACCEPT, c'est-à-dire laisse passer.

Les critères se cumulent : un paquet doit les remplir **tous** pour que la règle s'applique. Voici les plus courants, que nous allons utiliser :

| Option | Signification | Exemple |
|---|---|---|
| `-p` | le protocole | `-p tcp`, `-p udp`, `-p icmp` |
| `-s` | l'adresse source, ou un réseau | `-s 192.168.10.0/24` |
| `-d` | l'adresse de destination | `-d 192.168.20.10` |
| `-i` | l'interface par laquelle le paquet arrive | `-i eth0`, `-i lo` |
| `--dport` | le port de destination (avec `-p tcp` ou `-p udp`) | `--dport 22` |
| `-m` | charge un module de critères supplémentaires | `-m conntrack --ctstate ESTABLISHED` |

### Première règle : la machine se parle à elle-même

Avant de penser à l'extérieur, pensons à l'intérieur. Nous l'avons vu avec `ss` : plusieurs services ne parlent qu'à la machine elle-même, sur l'interface de bouclage `lo` (le résolveur DNS local, le canal de `chronyc`). Si nous fermons tout, ces conversations internes seront coupées, et des choses étranges se produiront. Première règle, donc : tout ce qui arrive par `lo` est accepté.

{{step:ch16-boucle}}

La commande `iptables -A` elle-même ne dit rien : avec `iptables`, pas de nouvelles, bonnes nouvelles, il ne parle que pour signaler une erreur. Pour vérifier, j'ai ajouté une seconde commande. `iptables -S` (*list rules*) réaffiche les règles d'une chaîne sous la forme exacte des commandes qui les recréeraient, et `tail -n 1` n'en garde que la dernière : celle que nous venons d'ajouter. Je ferai de même pour chaque règle de ce chapitre.

### Deuxième règle : les conversations déjà commencées

Souvenez-vous de la mémoire du concierge, le suivi de connexions. Nous allons lui demander de laisser entrer tout paquet qui fait partie d'une conversation déjà établie (`ESTABLISHED`) ou qui lui est liée (`RELATED`). Le module qui donne accès à cette mémoire s'appelle `conntrack`, et le critère `--ctstate` :

{{step:ch16-etabli}}

Remarquez que `iptables` réécrit la liste des états dans son ordre à lui, `RELATED,ESTABLISHED`, quel que soit l'ordre dans lequel nous l'avons tapée. Cette règle a deux effets précieux. D'abord, toutes les réponses aux connexions que le serveur ouvre lui-même (une mise à jour, une requête NTP) pourront rentrer, sans qu'on ait à les prévoir une à une. Ensuite, elle protège la session SSH par laquelle vous êtes peut-être en train de taper ces commandes : elle est établie, donc elle passera, quoi qu'il arrive aux règles suivantes.

::: info
On place cette règle tout en haut, et ce n'est pas un hasard : l'immense majorité des paquets qui arrivent sur un serveur appartiennent à des conversations en cours. En les acceptant dès la deuxième règle, le noyau n'a pas à parcourir toute la liste pour chacun d'eux.
:::

### Le ping, SSH et le Web

Passons aux nouvelles conversations. Le ping utilise le protocole **ICMP** : la demande est un message de type `echo-request`, la réponse un `echo-reply`. La réponse sortira par OUTPUT, qui accepte tout ; il suffit donc d'accepter les demandes qui entrent :

{{step:ch16-ping}}

Ici encore, `iptables` a traduit à sa façon : `echo-request` est devenu `8`, le numéro de ce type de message ICMP, et il a ajouté `-m icmp`, le module qui sait lire l'en-tête ICMP. C'est la même règle.

Pour SSH, nous voulons le port 22, mais seulement depuis le réseau de l'administration. Le critère `-s` restreint la source :

{{step:ch16-ssh}}

C'est la même consigne que la ligne `AllowUsers camille@192.168.10.* julien@192.168.10.*` que nous avons écrite dans la configuration de `sshd` au chapitre 12. Ce n'est pas un doublon inutile, c'est de la **défense en profondeur** : si un jour quelqu'un modifie la configuration de `sshd` par erreur, le pare-feu tiendra encore. Et un paquet arrêté par le pare-feu n'atteint jamais `sshd` : il ne laisse même pas de ligne dans le journal d'authentification.

Enfin, le portail Web de la clinique est public : le port 80 est ouvert à tous.

{{step:ch16-web}}

Là aussi, `iptables` a ajouté `-m tcp`, le module qui lit les ports TCP : `--dport` n'est qu'un raccourci pour lui.

Faisons le point. L'option `--line-numbers` numérote les règles, ce qui nous servira bientôt :

{{step:ch16-liste}}

Nos cinq règles sont là, à la suite de celle de Fail2ban, dans l'ordre où nous les avons écrites. La colonne `opt` n'a rien à nous dire, et sans l'option `-n`, `iptables` traduit les numéros en noms quand il les connaît : `ssh` pour le port 22, `http` pour le port 80, `icmp echo-request` pour le type 8. Notez la règle numéro 2 : elle accepte `all` depuis `anywhere` vers `anywhere`, ce qui fait froid dans le dos… mais c'est l'affichage qui nous trompe. Sans l'option `-v`, `iptables` n'affiche pas l'interface, et cette règle ne concerne que `lo`. Gardez le réflexe d'ajouter `-v` dès qu'une règle vous surprend.

### On ferme la porte

Les autorisations sont en place, SSH compris. Nous pouvons maintenant changer la politique de la chaîne INPUT : tout ce qui n'a pas été accepté par une règle sera jeté. L'option `-P` (*policy*) s'en charge :

{{step:ch16-fermer}}

L'en-tête de la chaîne affiche maintenant `policy DROP`. Le serveur est passé en liste blanche.

::: warning
Relisez l'avertissement de la fin du chapitre 15 : cette commande, tapée avant la règle SSH, vous aurait coupé du serveur. Sur une machine distante, prenez l'habitude de vous garder une issue de secours : une seconde session SSH ouverte à côté, ou une tâche planifiée qui remet la politique à ACCEPT dans cinq minutes si vous ne l'annulez pas.
:::

### Vérifions, des deux côtés

Un pare-feu se vérifie toujours depuis l'extérieur. Retournons sur `PC-PIRATE` et relançons le scan du chapitre 15, suivi d'une tentative sur le port FTP et d'une visite du portail :

{{step:ch16-pirate}}

Le paysage a changé du tout au tout. `nmap` ne voit plus qu'un seul port ouvert, le 80 ; les 999 autres sont `filtered`, et la raison est donnée : `no-response`. Le serveur ne répond plus rien, pas même un RST : il est devenu un mur. Le FTP n'est plus joignable (`nc` abandonne au bout des deux secondes que nous lui avons accordées avec `-w 2`), et le portail Web, lui, répond toujours.

::: question
SSH n'apparaît plus du tout dans le scan. Est-ce que nous ne l'avons pas cassé ?
:::

Pour le pirate, il n'existe plus : son adresse ne fait pas partie de `192.168.10.0/24`. Vérifions depuis le poste de Camille, `PC-ADMIN`, qui est dans le bon réseau :

{{step:ch16-admin}}

La bannière s'affiche, la commande s'exécute, et le ping revient. Pour Camille, rien n'a changé ; pour le pirate, la moitié du serveur a disparu.

### Garder une trace des refus

Un concierge qui refoule des visiteurs sans jamais rien noter n'est pas très utile le jour où il faut comprendre ce qui s'est passé. netfilter possède une cible spéciale, **LOG**, qui écrit une ligne dans le journal du noyau pour chaque paquet qui la traverse, puis laisse le paquet continuer son chemin vers la règle suivante. Placée tout à la fin de la chaîne, juste avant la politique, elle note donc tous les paquets qui vont être jetés.

Un pirate qui scanne un serveur envoie des milliers de paquets en quelques secondes. Si chacun produit une ligne de journal, le disque se remplit et les lignes intéressantes se noient dans la masse. On limite donc le débit avec le module `limit` : au plus 5 lignes par minute, avec une réserve de 10 pour les rafales. L'option `--log-prefix` ajoute une étiquette au début de chaque ligne, pour les retrouver facilement :

{{step:ch16-journaliser}}

La liste affiche les réglages de la règle : `limit: avg 5/min burst 10` pour le débit, puis `LOG flags 0 level 4`. Le niveau 4 est le niveau *warning* (avertissement) des journaux système, celui que la cible LOG utilise par défaut ; l'option `--log-level` permet d'en choisir un autre.

Le pirate retente sa chance sur le port FTP, et nous allons lire ce que le noyau a noté. Ces lignes arrivent dans `/var/log/kern.log`, le journal du noyau :

{{step:ch16-refus}}

{{step:ch16-lire-refus}}

C'est un peu dense, mais tout y est. Décortiquons la ligne :

| Champ | Signification |
|---|---|
| `[ 7251.167057]` | l'instant, en secondes depuis le démarrage du noyau |
| `INPUT-REFUSE:` | notre étiquette |
| `IN=eth0 OUT=` | entré par `eth0`, il n'est ressorti nulle part |
| `MAC=…` | l'en-tête Ethernet : adresse MAC de destination, de source, puis `08:00` (IPv4) |
| `SRC=203.0.113.66` | l'adresse du pirate |
| `DST=192.168.20.10` | notre serveur |
| `LEN=60 TTL=63 ID=… DF` | la taille du paquet, sa durée de vie, son numéro, « ne pas fragmenter » |
| `PROTO=TCP SPT=… DPT=21` | TCP, depuis un port quelconque du pirate vers le port 21 |
| `SYN` | c'est une demande d'ouverture de connexion |

Le `TTL=63` mérite un mot : les systèmes Linux envoient leurs paquets avec une durée de vie de 64, et chaque routeur traversé la diminue de 1. Le paquet du pirate a donc traversé exactement un routeur, `R-TILLEULS`, avant d'arriver.

### Lire les compteurs

Les compteurs que nous avons découverts au chapitre 15 prennent tout leur sens maintenant. Affichons-les, avec `-v` et les numéros de ligne :

{{step:ch16-compteurs}}

L'en-tête de la chaîne dit combien de paquets la politique a jetés depuis qu'elle est en place. Chaque règle a ses propres compteurs : la règle des connexions établies est celle qui travaille le plus, et c'est normal. Une règle qui reste à zéro pendant des semaines mérite qu'on se demande à quoi elle sert.

### L'ordre compte

La règle la plus importante de ce chapitre tient en une phrase : **la première règle qui correspond décide**. Faisons-en l'expérience. Imaginons que nous voulions interdire au pirate l'accès au portail Web. Ajoutons naïvement une règle à la fin de la chaîne, puis essayons depuis `PC-PIRATE` :

{{step:ch16-mauvais-ordre}}

{{step:ch16-toujours-la}}

Le portail répond toujours ! La règle est pourtant bien écrite, et elle est bien là, en huitième position. Mais elle est rangée **après** la règle qui accepte le port 80 pour tout le monde : le paquet du pirate correspond à celle-ci d'abord, il est accepté, et l'examen s'arrête là. Notre interdiction n'est jamais lue.

Supprimons-la avec `-D` (*delete*), qui accepte soit la règle complète, soit son numéro, et insérons-la avec `-I` (*insert*) en tête de chaîne, en position 1 :

{{step:ch16-bon-ordre}}

{{step:ch16-plus-la}}

Cette fois, le pirate se heurte au mur : `curl` abandonne au bout des trois secondes que nous lui avons accordées avec `-m 3`, et son code de retour, 28, signifie précisément « délai dépassé ». Nous n'allons pas garder cette règle : dans une vraie clinique, le pirate changerait d'adresse dès le lendemain, et bloquer des adresses une par une est le travail de Fail2ban, pas le nôtre. Retirons-la par son numéro :

{{step:ch16-nettoyer}}

### Et IPv6 ?

Nous avons soigneusement fermé les portes IPv4… mais `ss` nous a montré que `sshd` écoute aussi en IPv6 (`[::]:22`). Or les règles d'`iptables` ne concernent **que** IPv4. IPv6 a son propre jeu de chaînes, que l'on gère avec une commande jumelle, `ip6tables`, qui s'utilise exactement de la même façon.

Un serveur qui a une adresse IPv6 sans règles `ip6tables` a laissé grande ouverte une porte qu'on croyait fermée. Appliquons le même principe :

{{step:ch16-ipv6}}

Deux différences avec IPv4. D'abord, la règle `-p ipv6-icmp` accepte **tout** le trafic ICMPv6, pas seulement le ping : en IPv6, c'est par ICMPv6 que les machines découvrent leurs voisines (l'équivalent d'ARP en IPv4), et le bloquer couperait purement et simplement le réseau. Ensuite, il n'y a pas de règle pour SSH : le réseau de l'administration de la clinique n'utilise qu'IPv4, il n'y a donc aucune raison d'ouvrir SSH en IPv6.

Dans la liste, `::/0` est l'équivalent IPv6 de `0.0.0.0/0`, « n'importe quelle adresse », et vous remarquerez que le nom `ipv6-icmp`, trop long pour sa colonne, déborde sur la suivante : c'est ainsi que l'affiche le vrai `ip6tables`.

### Survivre au redémarrage

Les règles que nous venons d'écrire vivent dans la mémoire du noyau. Si le serveur redémarre, elles disparaissent, et le serveur se retrouve aussi ouvert qu'avant. Il faut donc les enregistrer dans un fichier, et les recharger à chaque démarrage. Sur Debian et Ubuntu, c'est le rôle du paquet `iptables-persistent` :

{{step:ch16-installer}}

`apt` a installé deux paquets : `iptables-persistent`, et `netfilter-persistent`, dont il dépend. Le second est le service qui recharge les règles au démarrage ; le premier lui apporte le savoir-faire pour IPv4 et IPv6.

::: info
Sur une vraie machine, l'installation vous pose deux questions dans une fenêtre bleue : *Save current IPv4 rules?* et *Save current IPv6 rules?* Répondez `Oui` aux deux. Le simulateur répond oui pour vous.
:::

Les règles actuelles ont été enregistrées dans le dossier `/etc/iptables`, dans deux fichiers au format de la commande `iptables-save` :

{{step:ch16-fichiers}}

Le fichier se lit facilement : `*filter` ouvre la table de filtrage, chaque ligne `:CHAÎNE POLITIQUE [paquets:octets]` déclare une chaîne, chaque ligne `-A` est une règle écrite exactement comme nous l'avons tapée, et `COMMIT` valide le tout.

::: warning
Ce fichier est une **photographie** prise au moment de l'enregistrement. Chaque fois que vous modifiez vos règles, enregistrez-les à nouveau avec `netfilter-persistent save`, sinon le prochain redémarrage ramènera l'ancienne version.
:::

Faisons le test pour de vrai : redémarrons le serveur, et regardons ce qu'il reste.

{{step:ch16-redemarrer}}

Tout est revenu : la politique DROP et nos règles, à leur place. Et Fail2ban, qui a redémarré avec le serveur, repart avec des compteurs à zéro.

::: info
Le fichier `rules.v4` contient aussi la chaîne `f2b-sshd` de Fail2ban, puisqu'elle était dans le noyau au moment de l'enregistrement. Au premier bannissement après un redémarrage, Fail2ban tentera de créer sa chaîne, constatera qu'elle existe déjà, et ajoutera tout de même un second renvoi vers elle en tête de la chaîne INPUT. C'est sans gravité (un paquet traverse deux fois une chaîne qui ne le concerne pas), mais ne soyez pas surpris de voir la règle en double dans `iptables -L`.
:::

### En résumé

- Une règle `iptables` se lit comme une phrase : une **chaîne** (`-A INPUT`), des **critères** (`-p`, `-s`, `-i`, `--dport`, `-m …`), une **cible** (`-j`).
- On commence par `lo` et les connexions **établies**, on autorise ensuite chaque service, et on passe la politique à **DROP** en dernier.
- On vérifie toujours **depuis l'extérieur** : `nmap` voit `filtered` ce que le pare-feu jette en silence.
- La cible **LOG**, limitée par le module `limit`, laisse une trace des refus dans `/var/log/kern.log`.
- **La première règle qui correspond décide** : `-I` insère à une position donnée, `-D` supprime, `--line-numbers` numérote.
- IPv6 a ses propres règles, avec **`ip6tables`**, et on n'y bloque jamais ICMPv6.
- `iptables-persistent` enregistre les règles dans `/etc/iptables/rules.v4` et `rules.v6` ; après chaque modification, `netfilter-persistent save`.
