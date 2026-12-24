## Faire suivre les journaux de Linux

À la fin du chapitre précédent, `SRV-LOGS` écoutait tout le réseau, en UDP comme en TCP. Mais chaque message qu'il a reçu, c'est nous qui l'avons envoyé, à la main, avec `logger -n`. Or une machine en service écrit des centaines de lignes par jour : `sshd` à chaque connexion, `cron` à chaque tâche, le noyau à chaque incident. Personne ne va les retaper une à une !

Le travail doit se faire tout seul. Et il y a sur chaque machine Linux un programme tout désigné pour s'en charger : `rsyslogd` lui-même. C'est déjà lui qui reçoit tous les messages de la machine et qui les range dans les fichiers de `/var/log`. Nous allons lui demander d'en envoyer, en plus, une copie à `SRV-LOGS`.

Pour cela, rsyslog dispose d'un **module de sortie** intégré à son programme : **omfwd** (*output module forward*, « module de sortie qui fait suivre »). Les modules d'entrée du chapitre précédent, `imudp` et `imtcp`, faisaient entrer les messages dans rsyslog ; `omfwd`, lui, les fait sortir vers une autre machine.

### Où écrire la règle ?

Au chapitre 3, nous avons lu les règles de rsyslog dans le fichier `50-default.conf`. Ce fichier n'est pas dans `/etc/rsyslog.conf`, mais dans un répertoire à part. Regardons ce répertoire sur `SRV-WEB`, et la ligne du fichier principal qui va le lire :

{{step:ch09-repertoire}}

La ligne 59 de `/etc/rsyslog.conf` dit à rsyslog : « lis aussi tous les fichiers en `.conf` du répertoire `/etc/rsyslog.d` ». Il les lit dans l'ordre alphabétique, comme `ls` les affiche : `20-ufw.conf` (les règles du pare-feu), puis `50-default.conf`. Le nombre en tête du nom ne sert qu'à choisir cet ordre.

C'est l'endroit idéal pour nos propres règles. Plutôt que de modifier les fichiers livrés avec Ubuntu, nous allons créer **notre** fichier, `90-centralisation.conf`. Le jour où vous vous demanderez ce que vous avez changé sur cette machine, il sera là, bien visible ; et pour annuler la centralisation, il suffira de le supprimer.

### Une arobase, et c'est parti

Une règle de rsyslog, vous le savez depuis le chapitre 3, se compose d'un **sélecteur** et d'une **action**. Voici la nôtre :

```
*.* @srv-logs
```

- Le sélecteur `*.*` signifie « toutes les catégories, toutes les gravités » : tous les messages, sans exception.
- L'action `@srv-logs` signifie « envoie-les en UDP à la machine `srv-logs` ». Le `@` désigne UDP ; sans numéro de port, rsyslog utilise le 514.

Écrivons cette ligne dans notre fichier, faisons vérifier la configuration (vous avez gardé la bonne habitude, n'est-ce pas ?) et redémarrons rsyslog :

{{step:ch09-udp}}

Rien de plus. Allons voir sur `SRV-LOGS` si quelque chose est arrivé de `SRV-WEB` :

{{step:ch09-udp-vu}}

Nous n'avons encore rien envoyé, et pourtant des lignes de `srv-web` sont déjà là ! Ce sont les messages du redémarrage de `rsyslogd` sur `SRV-WEB`, et celui de `systemd` qui annonce que le service a démarré. À peine lancé, rsyslog a appliqué sa nouvelle règle à ses propres messages. Vous voyez au passage que la règle ne trie pas les programmes : `rsyslogd`, `systemd`, n'importe lequel, tout ce qui passe par rsyslog part vers `SRV-LOGS`.

### Le message relayé à la loupe

Comme au chapitre précédent, posons un micro sur le câble de `SRV-LOGS`, avec l'option `-A` qui affiche le contenu du paquet :

{{step:ch09-ecoute-relais}}

Sur `SRV-WEB`, notez bien qu'il n'y a **pas** d'option `-n` : `logger` confie simplement son message au rsyslog de la machine, comme au chapitre 3. Puis regardons la fin du journal local :

{{step:ch09-commande}}

Le message est dans le journal de `SRV-WEB`, comme d'habitude : faire suivre une copie ne supprime pas l'original. Et sur `SRV-LOGS` ?

{{step:ch09-relais-vu}}

Le message a traversé le réseau tout seul : un paquet UDP de `192.168.50.20` (`SRV-WEB`) vers le port 514 de `SRV-LOGS`. Lisons ce que contient le paquet, après les en-têtes illisibles :

| Champ | Valeur | Sens |
|---|---|---|
| PRI | `<13>` | `user` (1) × 8 + `notice` (5) = 13 |
| Horodatage | `Dec 20 …` | le mois, le jour, l'heure, sans l'année |
| Machine | `srv-web` | l'émetteur |
| Étiquette | `brulerie:` | avec ses deux-points |
| Texte | `Commande 1187 expediee` | le message |

Vous le reconnaissez : c'est l'**ancien format BSD**, celui de la RFC 3164, et non le format moderne qu'envoyait `logger -n` au chapitre précédent. Quand on ne lui précise rien, rsyslog fait suivre ses messages dans ce format traditionnel, que tous les collecteurs du monde savent lire. C'est pour cela que l'étiquette `brulerie:` garde ses deux-points jusque dans le journal de `SRV-LOGS`.

Remarquez aussi l'heure : c'est celle à laquelle le message a été **produit** sur `SRV-WEB`, et non celle de son arrivée. Le collecteur la recopie telle quelle.

::: question
C'est bien beau, mais nous voilà revenus à UDP. Si `SRV-LOGS` n'écoute plus, nos messages vont se perdre sans bruit, comme lors de l'essai à l'aveugle ?
:::

Exactement. Passons donc à TCP, et profitons-en pour être plus sélectifs.

### Choisir ce qu'on envoie, et comment

Tous les messages n'ont pas la même valeur. Ceux qu'un intrus voudra effacer en priorité, ce sont les traces de ses connexions : la catégorie `auth`, et sa cousine `authpriv`. Le sélecteur `auth,authpriv.*`, que vous avez déjà croisé dans `50-default.conf`, les désigne toutes les deux, à toutes les gravités.

Côté action, deux arobases au lieu d'une désignent **TCP** : `@@srv-logs`. Nous ajoutons le port, `:514`, pour que la règle se lise sans rien sous-entendre. Écrivons cette nouvelle règle **à la place** de la précédente (le `>` de `echo` remplace le contenu du fichier), et regardons les connexions TCP de la machine vers un port 514 :

{{step:ch09-tcp}}

Aucune connexion ! rsyslog est pourtant redémarré, sans erreur. Mais il est économe : il n'ouvre sa connexion vers `SRV-LOGS` qu'au moment où il a quelque chose à y envoyer. Et pour l'instant, aucun message `auth` n'est passé. Donnons-lui-en un, avec un second message, ordinaire celui-là, pour comparer :

{{step:ch09-badge}}

Cette fois, la connexion est là, à l'état `ESTAB` (*established*, établie). Lisez-la de gauche à droite : elle part d'un port choisi au hasard sur `SRV-WEB` vers le port 514 de `SRV-LOGS`, et elle appartient bien à `rsyslogd`. Côté `SRV-LOGS` :

{{step:ch09-badge-vu}}

Le badge est arrivé dans `auth.log`, rangé par les règles de `SRV-LOGS` comme au chapitre précédent. Quant au message ordinaire, il n'a pas fait le voyage : le `0` de `grep -c` le confirme. Il ne correspondait pas au sélecteur `auth,authpriv.*`, il est donc resté sur `SRV-WEB`.

### La syntaxe moderne : action()

Le `@` que nous venons d'utiliser vient de l'ancêtre de rsyslog, `sysklogd`, qui ne connaissait que UDP ; rsyslog lui a ajouté le `@@` du TCP. Cette écriture est pratique pour une règle simple, mais on ne peut pas lui ajouter grand-chose. rsyslog propose une écriture plus moderne, plus bavarde mais beaucoup plus riche : l'**action** `action()`, dont on donne chaque réglage sous la forme `nom="valeur"`.

| Réglage | Valeur | Sens |
|---|---|---|
| `type` | `"omfwd"` | le module de sortie à utiliser |
| `target` | `"srv-logs"` | la machine destinataire |
| `port` | `"514"` | son port |
| `protocol` | `"tcp"` | le transport, `"udp"` par défaut |

Revenons à « tous les messages », en TCP cette fois, et dans la syntaxe moderne. Pour écrire un fichier de plusieurs lignes sans éditeur, nous utilisons `cat` avec un **document en ligne** : tout ce qui suit `<<'FIN'`, jusqu'à la ligne `FIN`, est envoyé à `cat`, qui l'écrit dans le fichier.

{{step:ch09-action}}

La connexion est ouverte aussitôt, cette fois. Vous devinez pourquoi : avec le sélecteur `*.*`, les messages de démarrage de rsyslog lui-même sont à envoyer, et il n'a pas attendu.

### Quand SRV-LOGS tombe

TCP nous a promis que l'émetteur saurait quand le destinataire ne répond plus. Mettons-le à l'épreuve : arrêtons rsyslog sur `SRV-LOGS`, comme le ferait une panne ou une mise à jour.

{{step:ch09-panne}}

Que devient la connexion, côté `SRV-WEB` ?

{{step:ch09-close-wait}}

Elle existe toujours, mais son état a changé : `CLOSE-WAIT`. Une connexion TCP se ferme en deux moitiés, une par sens. `SRV-LOGS` a fermé la sienne : il a envoyé un paquet qui dit « je n'ai plus rien à dire ». Le système de `SRV-WEB` l'a bien reçu ; c'est le `1` de la deuxième colonne, l'information qui attend que le programme la lise. Mais `rsyslogd` ne lit jamais cette connexion, il ne fait qu'y écrire. Il ne s'apercevra de rien avant son prochain envoi. Provoquons-le, avec deux messages, puis lisons ce que `rsyslogd` a écrit à son propre sujet :

{{step:ch09-pannes}}

Cinq lignes, qui racontent toute l'histoire :

1. Au moment d'envoyer `Panne 1`, `omfwd` vérifie la connexion et découvre que le serveur l'a fermée (*remote server closed connection*). Il précise que rsyslog la rouvrira s'il est configuré pour.
2. Il n'a plus aucun serveur qui fonctionne (*no working target servers*) : il **suspend** l'action.
3. Le cœur de rsyslog enregistre la suspension.
4. Il tente aussitôt de se reconnecter, et se heurte à un refus : personne n'écoute plus sur le port 514 (*Connection refused*).
5. L'action reste suspendue, et rsyslog annonce l'heure de la prochaine tentative : dans 30 secondes.

Remettons `SRV-LOGS` en route :

{{step:ch09-retour}}

Attendons que les 30 secondes soient passées, puis envoyons un message depuis `SRV-WEB` :

{{step:ch09-retour-1}}

{{step:ch09-retour-vu}}

`Retour 1` est bien arrivé : rsyslog s'est reconnecté tout seul. Mais où sont `Panne 1` et `Panne 2` ? Nulle part. Ils ont été écrits dans le journal de `SRV-WEB`, mais ils n'atteindront jamais `SRV-LOGS`.

::: warning
TCP garantit qu'un message envoyé est bien reçu, ou que l'émetteur sait qu'il ne l'a pas été. Il ne garde rien de côté pour plus tard. Pendant que l'action était suspendue, rsyslog n'avait nulle part où mettre les messages à envoyer : il les a abandonnés. Pour les conserver, il faut une **file d'attente**.
:::

::: info
Si vous cherchez une trace de ces messages dans `/var/spool/rsyslog`, vous n'y trouverez rien, et c'est normal : ce dossier reste vide tant qu'aucune action n'a de file d'attente. Il va se remplir dans la section suivante.
:::

### Une file d'attente pour ne rien perdre

Une file d'attente, c'est une salle d'attente pour messages : ils y patientent jusqu'à ce que l'action puisse les envoyer. Par défaut, une action de rsyslog n'a pas de file à elle. Donnons-lui-en une, avec quatre réglages de plus :

| Réglage | Sens |
|---|---|
| `queue.type="LinkedList"` | donne à l'action sa propre file d'attente, en mémoire |
| `queue.filename="vers-srv-logs"` | autorise la file à déborder sur le disque, dans des fichiers qui portent ce nom |
| `queue.saveOnShutdown="on"` | si rsyslog s'arrête, il écrit sur le disque ce qui est encore en mémoire |
| `action.resumeRetryCount="-1"` | réessaie sans jamais abandonner |

Remarquez que l'action tient sur trois lignes : tant que la parenthèse d'`action(` n'est pas refermée, rsyslog continue de lire sur les lignes suivantes. Nous en profitons pour aligner les réglages, c'est plus lisible.

{{step:ch09-file}}

Et ces fichiers, où rsyslog les range-t-il ? Dans son **répertoire de travail**, que la ligne `$WorkDirectory` du fichier principal fixe à `/var/spool/rsyslog`. Recommençons la panne :

{{step:ch09-panne-2}}

{{step:ch09-pannes-2}}

Deux messages en souffrance, et pourtant le répertoire de travail est vide. Normal : la file est en mémoire, et elle a encore beaucoup de place. Elle n'utilise le disque que lorsqu'elle déborde... ou lorsque rsyslog doit s'arrêter. Car la mémoire d'un programme disparaît avec lui : si rsyslog s'arrêtait sur `SRV-WEB` avant le retour de `SRV-LOGS`, nos deux messages seraient perdus. C'est là qu'intervient `queue.saveOnShutdown`. Vérifions, en arrêtant rsyslog sur `SRV-WEB`, comme le ferait un redémarrage de la machine :

{{step:ch09-arret}}

Grâce à `queue.saveOnShutdown`, deux nouveaux venus sont apparus, tous deux nommés d'après notre `queue.filename` :

- `vers-srv-logs.da-engine` est une petite fiche qui note la façon dont la file est rangée sur le disque ;
- `vers-srv-logs.segq` est un répertoire : c'est là que dorment nos messages.

Jetons un œil à l'intérieur :

{{step:ch09-segments}}

Un **segment** qui contient les messages, et un fichier `state` qui note où en est la lecture. Remarquez leur propriétaire : `syslog`, et non `root`. Vous avez vu passer, au début de ce chapitre, les lignes *rsyslogd's userid changed* : sitôt démarré, `rsyslogd` abandonne les pouvoirs de `root` pour ceux de l'utilisateur `syslog`, et c'est sous ce nom qu'il crée ses fichiers. Les droits `rw-------` les réservent à lui seul : des journaux en attente peuvent contenir des informations sensibles.

Fin de la panne. `SRV-LOGS` d'abord, puis `SRV-WEB`, à qui nous faisons écrire un dernier message :

{{step:ch09-reprise}}

{{step:ch09-reprise-web}}

{{step:ch09-reprise-vu}}

Rien n'a été perdu ! `Panne 3` et `Panne 4` ont attendu sur le disque de `SRV-WEB`, rsyslog les a relus à son redémarrage, et les a envoyés dès que `SRV-LOGS` a répondu, dans l'ordre, avant `Retour 2`.

::: warning
Tout repose sur un arrêt **propre**. `systemctl stop rsyslog` et `reboot` préviennent rsyslog, qui prend le temps d'écrire sa file. Le bouton d'alimentation du simulateur, lui, revient à arracher la prise : personne n'est prévenu, et ce qui était en mémoire est perdu. Le dossier `/var/spool/rsyslog` sera vide au rallumage. De même, si vous débranchez `SRV-LOGS` au lieu d'arrêter son rsyslog, `SRV-WEB` croit un moment que la connexion tient toujours, et les premiers messages partent dans le vide. Nous verrons dans la partie 4 comment s'en protéger.
:::

::: info
rsyslog préfère un message en double à un message perdu. Si le collecteur tombe au beau milieu d'un envoi, rsyslog ne peut pas savoir si le dernier message est arrivé ; à la reprise, il le renvoie. Ne vous étonnez donc pas de trouver, de temps en temps, une ligne en double sur `SRV-LOGS` juste après une panne.
:::

### Au tour de PC-ADMIN

`SRV-WEB` n'est pas la seule machine Linux de la Brûlerie. Donnons exactement la même règle à `PC-ADMIN` :

{{step:ch09-pc-admin}}

{{step:ch09-pc-admin-test}}

{{step:ch09-bilan}}

Le message de `PC-ADMIN` est arrivé, sans `-n` cette fois. Et le décompte des lignes de `/var/log/syslog` par machine le montre : `SRV-LOGS` reçoit maintenant les journaux de trois machines, la sienne comprise.

::: warning
Ne posez **jamais** cette règle sur `SRV-LOGS` lui-même ! Il s'enverrait ses propres messages... mais aussi tous ceux qu'il reçoit des autres, qu'il recevrait de nouveau, qu'il renverrait encore, et ainsi de suite. Une boucle sans fin qui remplirait son disque en un rien de temps.
:::

::: summary
- Pour qu'une machine Linux envoie **elle-même** ses journaux au collecteur, on ajoute une règle à son rsyslog. Le module de sortie **omfwd** fait suivre les messages vers une autre machine.
- Les règles personnelles se rangent dans leur propre fichier de **`/etc/rsyslog.d`**, lu grâce à la ligne `$IncludeConfig` de `/etc/rsyslog.conf`, dans l'ordre alphabétique.
- Dans la syntaxe historique, **`@machine`** fait suivre en **UDP**, **`@@machine:port`** en **TCP**. Le sélecteur choisit ce qui part : `*.*` pour tout, `auth,authpriv.*` pour les authentifications.
- La syntaxe moderne s'écrit **`action(type="omfwd" target="…" port="…" protocol="…")`**.
- La copie envoyée n'enlève rien au journal local. rsyslog la fait suivre par défaut dans le **format traditionnel** (RFC 3164), étiquette et deux-points compris.
- En TCP, rsyslog n'ouvre sa connexion qu'au premier message à envoyer. Quand le collecteur tombe, la connexion reste en **`CLOSE-WAIT`** jusqu'au prochain envoi ; l'action est alors **suspendue**, et réessayée régulièrement.
- Sans file d'attente, les messages émis pendant une panne sont **perdus**. Avec `queue.type="LinkedList"`, `queue.filename`, `queue.saveOnShutdown="on"` et `action.resumeRetryCount="-1"`, ils attendent en mémoire, sur le disque si rsyslog s'arrête (dans `/var/spool/rsyslog`), et partent au retour du collecteur.
:::
