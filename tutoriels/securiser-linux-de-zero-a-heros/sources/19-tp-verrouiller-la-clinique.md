## TP : verrouiller la clinique

Le serveur principal a son pare-feu, le routeur filtre ce qui arrive d'Internet. Il reste une machine dont personne ne s'est occupé : `SRV-SAUVEGARDE`, le serveur qui recevra bientôt les sauvegardes de la clinique. C'est pourtant la machine la plus précieuse du réseau : le jour où tout le reste sera perdu, c'est elle qui permettra de repartir. Comme aux chapitres 9 et 14, je vous donne d'abord le cahier des charges ; essayez de le remplir seul avant de lire la correction.

### Le cahier des charges

Le docteur Martin a été très clair : « Si quelqu'un détruit nos sauvegardes, nous fermons boutique. » Voici ses consignes :

1. **`SRV-SAUVEGARDE` refuse toute connexion entrante**, sauf ce qui est expressément prévu.
2. **Deux machines seulement peuvent y ouvrir une session SSH** : le poste de Camille, `PC-ADMIN` (`192.168.10.10`), pour l'administrer, et `SRV-TILLEULS` (`192.168.20.10`), qui y déposera les sauvegardes dans la partie 6.
3. **Le poste de l'accueil ne doit pas pouvoir atteindre la sauvegarde**, mais il doit toujours accéder au site de la clinique sur `SRV-TILLEULS`.
4. **Chaque tentative refusée laisse une trace** dans les journaux du serveur de sauvegarde.
5. **Rien ne doit se perdre au redémarrage**, ni le pare-feu du serveur, ni la configuration du routeur.

Une fois le travail terminé, vous ferez le bilan en regardant la clinique avec les yeux du pirate.

::: info
Vous partez de l'état où nous a laissés le chapitre 18. Si vous avez perdu le fil, importez `14-porte-blindee.json` et refaites les chapitres 15 à 18 : chaque commande y est donnée.
:::

### Quelques indices

- Vous connaissez déjà l'outil : c'est UFW, exactement comme au chapitre 17. Seules les règles changent.
- Une règle UFW peut viser **une seule adresse**, pas seulement un réseau : `from 192.168.10.10`.
- Une règle peut porter un **commentaire**, ajouté à la fin avec le mot-clé `comment` : dans six mois, vous serez content de savoir pourquoi elle existe.
- Pour tester une porte depuis Windows, PowerShell a sa propre commande : `Test-NetConnection`, avec l'option `-Port`.
- La configuration d'un routeur Cisco existe en deux exemplaires : celle qui tourne (`running-config`) et celle qui est relue au démarrage (`startup-config`).

À vous de jouer ! Ne lisez la suite qu'une fois votre solution essayée.

### Correction

#### L'état des lieux

Toutes les commandes de cette correction se tapent en `root` sur la console de `SRV-SAUVEGARDE`, sauf mention contraire. Commençons par regarder ce qu'il expose :

{{step:ch19-etat}}

UFW dort, et `sshd` écoute sur toutes les adresses (`0.0.0.0:22` pour IPv4, `[::]:22` pour IPv6). La ligne `127.0.0.53%lo:53` est le petit résolveur DNS d'Ubuntu, `systemd-resolved` : il n'écoute que sur la boucle locale, personne ne peut l'atteindre depuis le réseau. Une seule porte à garder, donc : le port 22.

#### Les règles

Les politiques d'abord, puis une règle par machine autorisée, chacune avec son commentaire, et on allume :

{{step:ch19-regles}}

Vous l'avez remarqué : cette fois, UFW n'a posé aucune question avant de s'allumer. Au chapitre 17 non plus, d'ailleurs. Il ne le fait que si vous êtes connecté **par SSH** : il vous prévient alors que la manœuvre pourrait couper votre propre session. Ici, nous travaillons sur la console de la machine, il n'y a rien à couper.

`ufw status numbered` affiche les commentaires à droite, après un `#`. Et chaque règle n'apparaît qu'une fois, sans sa jumelle `(v6)` : une adresse source IPv4 n'a pas de sens en IPv6, UFW n'écrit donc que la règle IPv4. En IPv6, seule la politique s'applique, et elle refuse tout.

::: warning
La tentation, ici, est d'écrire simplement `ufw allow ssh`. C'est court, ça marche… et ça ouvre SSH à **toutes** les machines qui peuvent joindre le serveur : le poste de l'accueil, n'importe quel appareil branché sur le réseau des serveurs, et Internet tout entier le jour où quelqu'un retouchera l'ACL du routeur. Une règle de pare-feu doit être aussi étroite que possible. Pour un serveur de sauvegarde, cela veut dire : telle machine, tel port, rien de plus.
:::

#### Les vérifications

Une règle qu'on n'a pas testée n'est qu'une intention. Testons donc depuis chaque côté, en commençant par ceux qui doivent passer. Depuis `PC-ADMIN` :

{{step:ch19-verif-admin}}

Depuis `SRV-TILLEULS`, cette fois avec le nom de la machine plutôt que son adresse : `nc` affiche les deux.

{{step:ch19-verif-tilleuls}}

Passons à ceux qui ne doivent pas passer. Sur `PC-ACCUEIL`, dans PowerShell, `Test-NetConnection` essaie d'ouvrir une connexion TCP vers le port demandé, et dit si elle a abouti. Essayons la sauvegarde, puis le site de la clinique :

{{step:ch19-verif-accueil}}

Le résultat est riche d'enseignements :

- vers `SRV-SAUVEGARDE`, le `WARNING` et la ligne `TcpTestSucceeded : False` disent que la connexion a échoué. Comme la porte est fermée, `Test-NetConnection` a voulu savoir si la machine existait seulement : il l'a « pinguée », et elle a répondu (`PingSucceeded : True`). UFW laisse passer les pings par défaut, grâce à son fichier `before.rules` que nous avons ouvert au chapitre 17. Le serveur est donc visible, mais sa porte SSH ne s'ouvre pas : c'est exactement ce que nous voulions ;
- vers `SRV-TILLEULS`, port 80, `TcpTestSucceeded : True` : le site de la clinique répond toujours. La consigne 3 est remplie.

::: question
Pourquoi le ping de `Test-NetConnection` a-t-il réussi, alors que l'ACL du routeur refusait les pings du pirate au chapitre 18 ?
:::

Parce que l'ACL `DEPUIS-INTERNET` est appliquée sur l'interface `GigabitEthernet0/2`, celle d'Internet, et dans le sens `in`. Le poste de l'accueil est sur le réseau des postes : ses paquets entrent dans le routeur par `GigabitEthernet0/0` et n'ont jamais affaire à cette ACL. Entre les deux réseaux de la clinique, c'est le pare-feu de chaque serveur qui décide. Voilà pourquoi le routeur seul ne suffisait pas.

#### La trace

Le refus a-t-il été noté ? Le journal d'UFW est `/var/log/ufw.log` ; cherchons-y la dernière ligne qui concerne l'adresse de l'accueil :

{{step:ch19-journal}}

Vous savez lire cette ligne depuis le chapitre 17 : `[UFW BLOCK]`, un paquet jeté, venu de `192.168.10.20` (`SRC`), vers notre serveur (`DST`), en TCP, vers le port 22 (`DPT`), avec le drapeau `SYN` : une tentative d'ouverture de connexion. Remarquez le champ `TTL=127`. Windows envoie ses paquets avec une durée de vie de 128, et chaque routeur traversé la diminue de 1 : le paquet est passé par `R-TILLEULS`. La consigne 4 est remplie.

#### L'épreuve du redémarrage

Redémarrons le serveur de sauvegarde, comme le ferait une coupure de courant, et regardons si le pare-feu est revenu :

{{step:ch19-redemarrage}}

Le pare-feu est actif, avec ses deux règles et leurs commentaires, et son service est activé au démarrage (`enabled`). Reste le routeur. Au chapitre 18, nous avons terminé par `write memory` ; vérifions que la configuration enregistrée contient bien nos protections. On filtre l'affichage avec `include`, qui fait le travail de `grep` :

{{step:ch19-routeur}}

L'ACL est appliquée à l'interface d'Internet, SSH est en version 2 et les lignes d'administration sont réservées par `access-class`. Si le routeur redémarre, il relira tout cela. La consigne 5 est remplie.

::: remember
Sur un routeur Cisco, une modification prend effet immédiatement, mais elle ne survit à un redémarrage que si on l'enregistre avec `write memory` (ou `copy running-config startup-config`). Le réflexe à prendre : on modifie, on teste, puis on enregistre.
:::

### Le bilan, vu d'Internet

Mettons-nous une dernière fois à la place du pirate. Sur `PC-PIRATE`, scannons les quatre machines de la clinique, sur les ports qui l'intéressent le plus : FTP, SSH, le Web et le bureau à distance de Windows (`3389`). L'option `-Pn` demande à `nmap` de scanner même les machines qui ne répondent pas au ping, puisque le routeur refuse justement les pings :

{{step:ch19-bilan}}

Un seul port ouvert dans toute la clinique : le site Web de `SRV-TILLEULS`, celui que nous avons choisi de publier. Tout le reste est `filtered`. Comparez avec le premier scan du chapitre 15, où le pirate voyait le FTP, le SSH et le Web du serveur, sans compter les autres machines : la surface d'attaque a fondu.

::: info
Le lab `19-clinique-verrouillee.json` contient la clinique dans l'état exact où nous la laissons. Il servira de point de départ à la partie 5.
:::

### Pour aller plus loin

- Ajoutez à `SRV-SAUVEGARDE` une règle `ufw limit` à la place des deux `allow`, et observez ce qui change dans `ufw status`.
- Remplacez `ufw default deny incoming` par `ufw default reject incoming`, puis relancez `Test-NetConnection` depuis l'accueil. La réponse arrive-t-elle plus vite ? Que voit le pirate dans son scan ?
- Sur le routeur, écrivez une ACL qui empêche les postes de joindre le réseau des serveurs autrement qu'en SSH et en Web, et appliquez-la sur `GigabitEthernet0/0`. Attention à ne pas couper l'accès de Camille au routeur lui-même !

::: summary
- Chaque machine a son propre pare-feu, même derrière un routeur qui filtre : le routeur ne voit pas le trafic qui ne le traverse pas, et ses ACL ne s'appliquent qu'aux interfaces et aux sens choisis.
- Une règle est aussi **étroite** que possible : telle machine, tel port. `ufw allow ssh` ouvre à tout le monde.
- Le mot-clé `comment` documente une règle UFW ; `ufw status` l'affiche après un `#`.
- UFW ne demande confirmation avant `ufw enable` que si vous êtes connecté par SSH.
- On teste depuis **chaque côté** : ceux qui doivent passer (`nc -zv`) et ceux qui ne doivent pas passer (`Test-NetConnection -Port` sous Windows).
- Les refus sont notés dans `/var/log/ufw.log`, avec la source, la destination, le port et les drapeaux TCP.
- Un routeur Cisco ne garde ses réglages après un redémarrage que s'ils ont été enregistrés (`write memory`) ; `show startup-config` le vérifie.
:::
