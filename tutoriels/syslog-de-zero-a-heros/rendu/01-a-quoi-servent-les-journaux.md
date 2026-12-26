# Partie 1 : Premiers pas avec les journaux {.part}

::: part-intro
Avant de centraliser quoi que ce soit, il faut savoir lire. Dans cette première partie, nous allons découvrir à quoi servent les journaux, installer notre laboratoire, puis apprendre comment chacun des trois mondes de notre réseau (Linux, Cisco et Windows) tient les siens. Nous finirons par regarder un message syslog de très, très près : à l'octet près.
:::

## Mais à quoi servent les journaux ?

Une machine ne parle pas. Elle ne vous dira jamais spontanément « tiens, mon disque est presque plein » ou « quelqu'un essaie de deviner le mot de passe de l'administrateur depuis une heure ». En revanche, elle **écrit**. Beaucoup. Tout le temps. Chaque démarrage de service, chaque connexion, chaque câble débranché, chaque erreur laisse une petite ligne de texte quelque part.

Ces lignes, ce sont les **journaux** (en anglais, les *logs*). Ils sont la mémoire de vos machines, et souvent la **seule** trace de ce qui s'est passé pendant que vous dormiez.

Dans ce premier chapitre, pas de commande compliquée : nous allons comprendre ce qu'est un journal, à quoi il sert, pourquoi il ne suffit pas de les laisser chacun dans son coin, et comment est né le protocole qui donne son nom à ce cours, **syslog**.

### Le journal de bord

Le mot anglais *log* a une histoire amusante. Sur les voiliers d'autrefois, pour mesurer la vitesse du navire, on jetait à la mer un morceau de bois (un *log*, une bûche) attaché à une corde munie de nœuds régulièrement espacés. En comptant les nœuds qui filaient pendant un temps donné, on obtenait la vitesse du bateau (c'est d'ailleurs pour cela qu'on la mesure encore aujourd'hui en… nœuds). Le résultat était noté dans un registre, le *log book*, ou en français le **journal de bord**.

Peu à peu, ce registre a accueilli bien plus que la vitesse : le cap, la météo, les incidents, les avaries, les décisions du capitaine. Si le navire s'échouait, c'est ce journal qu'on ouvrait pour comprendre ce qui s'était passé.

Vos machines tiennent exactement le même genre de registre. Voici par exemple les dernières lignes du journal d'un serveur Linux de notre futur laboratoire :

```console
root@srv-web:~# tail -n 6 /var/log/syslog
Jan  4 08:05:00 srv-web systemd[1]: Started Unattended Upgrades Shutdown.
Jan  4 08:05:00 srv-web systemd[1]: Started Download data for packages that failed at package install time.
Jan  4 08:05:00 srv-web systemd[1]: Started Check to see whether there is a new version of Ubuntu available.
Jan  4 08:05:00 srv-web systemd[1]: Reached target Timer Units.
Jan  4 08:05:00 srv-web systemd[1]: Reached target Multi-User System.
Jan  4 08:05:00 srv-web chronyd[65]: Invalid host 2.debian.pool.ntp.org
```

Ne cherchez pas encore à tout comprendre ; remarquez simplement que **chaque ligne raconte un événement**, et qu'elle commence toujours de la même façon : une **date**, le **nom de la machine**, le **programme** qui parle, puis enfin le **message** lui-même. Nous décortiquerons tout cela au chapitre 3.

::: question
Mais qui lit tout ça ? Il y a des centaines de lignes !
:::

Des milliers, même, sur un serveur un peu occupé. Et vous avez raison : personne ne lit les journaux comme on lit un roman, du début à la fin. On les **interroge**, comme on interroge un témoin : « qu'as-tu vu entre trois heures et trois heures dix ? », « combien de fois quelqu'un s'est-il trompé de mot de passe ? », « quand ce câble a-t-il été débranché pour la dernière fois ? ». Tout l'art, que nous allons apprendre ensemble, consiste à poser les bonnes questions aux bons journaux.

### Quatre bonnes raisons de lire ses journaux

#### Dépanner

C'est la raison numéro un. Quand quelque chose ne marche pas, la machine a très souvent écrit **pourquoi**. Un service qui refuse de démarrer indique quel fichier de configuration le gêne, et à quelle ligne. Un routeur dont une interface tombe écrit l'heure exacte de la chute. Lire les journaux avant de toucher à quoi que ce soit, c'est comme écouter le patient avant de l'opérer.

#### Surveiller la sécurité

Un intrus laisse des traces. Des connexions refusées par dizaines, un compte qui se connecte à quatre heures du matin depuis une adresse inconnue, une configuration de routeur modifiée alors que personne n'était au bureau : tout cela se lit dans les journaux, à condition de les regarder.

#### Prouver

Les journaux sont aussi des **preuves**. Ils permettent de montrer à un auditeur que les sauvegardes ont bien tourné chaque nuit, de dater précisément un incident pour un assureur, ou de reconstituer qui a fait quoi après une erreur de manipulation. Certaines réglementations imposent même de conserver certaines traces pendant une durée minimale.

#### Anticiper

Enfin, les journaux annoncent souvent les pannes avant qu'elles n'arrivent : un disque qui commence à renvoyer des erreurs de lecture, une interface qui « rebondit » (elle tombe et remonte plusieurs fois par heure), un service qui redémarre en boucle. Ce sont des **signaux faibles** ; celui qui les lit répare le lundi ce qui aurait cassé le samedi.

::: remember
Un journal est le registre des événements d'une machine. On ne le lit pas, on l'**interroge** : pour dépanner, pour surveiller, pour prouver et pour anticiper.
:::

### Le problème : chacun garde ses journaux pour soi

Jusqu'ici, tout va bien : chaque machine écrit ses journaux. Mais regardez de plus près où elle les écrit.

- Un **serveur Linux** les range dans des fichiers, sur son propre disque, dans le dossier `/var/log`.
- Un **routeur Cisco** les garde dans un petit tampon en **mémoire vive** (quelques kilo-octets). S'il redémarre, son tampon se vide : les messages qui expliquaient **pourquoi** il a redémarré disparaissent avec lui !
- Un **poste Windows** les range dans ses propres « journaux d'événements », dans un format binaire que seuls les outils de Windows savent lire.

Cela pose trois problèmes sérieux.

Le premier, c'est la **dispersion**. Le jour de l'incident, il faut se connecter à chaque machine, l'une après l'autre, avec à chaque fois des commandes différentes, et essayer de recoller les morceaux. Avec trois machines, c'est pénible ; avec trois cents, c'est impossible.

Le deuxième, c'est la **fragilité**. Un journal stocké sur la machine qui a un problème est exposé au même problème qu'elle : le routeur qui redémarre perd sa mémoire, le disque qui meurt emporte ses fichiers.

Le troisième, c'est la **sécurité**. La première chose que fait un intrus un peu soigneux, une fois installé sur une machine, c'est d'effacer ses traces… dans les journaux de cette machine. S'ils ne sont **que** là, il n'en restera rien.

::: question
Et si on envoyait une copie de chaque message, au moment où il est écrit, vers une autre machine ?
:::

Bravo, vous venez d'inventer la **centralisation des journaux** ! C'est précisément l'idée : chaque machine continue d'écrire ses journaux chez elle, mais elle en envoie aussi une copie, en temps réel, à un **serveur de journaux** (on dit aussi un **collecteur**). Le routeur peut bien redémarrer et l'intrus effacer ce qu'il veut sur le serveur web : la copie, elle, est déjà ailleurs, en sécurité, rangée avec celles de toutes les autres machines.

Il ne reste qu'un détail à régler : pour que des machines aussi différentes qu'un routeur Cisco, un serveur Linux et un poste Windows puissent toutes envoyer leurs messages au même collecteur, il leur faut une **langue commune**.

### Syslog, la langue commune

Cette langue commune existe depuis plus de quarante ans, et elle s'appelle **syslog**.

Au début des années 1980, à l'université de Berkeley, Eric Allman travaille sur *Sendmail*, un logiciel de messagerie. Pour suivre ce que fait son programme, il écrit un petit service chargé de recevoir les messages des programmes, de les trier et de les ranger dans des fichiers : le **démon syslog**. L'idée est si simple et si pratique que les autres programmes du système l'adoptent, puis les autres systèmes Unix, puis… à peu près tout ce qui possède une prise réseau : routeurs, commutateurs, pare-feu, imprimantes, onduleurs.

Pendant près de vingt ans, syslog vit sans texte officiel : chacun l'implémente en imitant les autres. Ce n'est qu'en 2001 qu'un document vient enfin décrire « ce qu'on observe sur le terrain » : la **RFC 3164**. Elle ne crée rien, elle constate. Puis en 2009 vient la **RFC 5424**, qui définit cette fois un vrai standard, plus précis et plus moderne, accompagné de textes qui décrivent comment transporter les messages sur le réseau.

::: info
Une **RFC** (*Request For Comments*) est un document publié par l'IETF, l'organisme qui normalise les protocoles d'Internet. Toutes ne sont pas des standards : certaines, comme la RFC 3164, sont simplement « informatives » et décrivent l'existant. Nous croiserons dans ce cours les deux formats de message, l'ancien (3164) et le nouveau (5424), car les deux circulent toujours sur les réseaux d'aujourd'hui.
:::

Syslog, c'est en réalité trois choses à la fois, et il est utile de bien les distinguer dès maintenant :

1. un **format de message** : à quoi ressemble une ligne de journal, quels champs elle contient et dans quel ordre ;
2. un **protocole de transport** : comment ces messages voyagent d'une machine à une autre sur le réseau (traditionnellement en UDP, sur le port **514**) ;
3. un **logiciel** : le service qui reçoit les messages et décide quoi en faire. Sous Linux, le plus répandu aujourd'hui s'appelle **rsyslog**, et c'est lui que nous utiliserons.

Le reste du cours suit exactement cet ordre : nous apprendrons d'abord à **lire** les messages là où ils naissent (partie 1), puis à les **transporter** vers un collecteur (partie 2), à les **ranger** (partie 3), à **fiabiliser** tout cela (partie 4) et enfin à les **exploiter** (partie 5).

::: summary
- Les **journaux** (*logs*) sont le registre des événements d'une machine : démarrages, connexions, erreurs, changements d'état.
- On les lit pour **dépanner**, **surveiller la sécurité**, **prouver** et **anticiper** les pannes.
- Laissés sur chaque machine, ils sont **dispersés**, **fragiles** et **effaçables** : d'où l'idée de les **centraliser** sur un collecteur.
- **Syslog** est la langue commune qui permet à des machines très différentes d'envoyer leurs journaux au même collecteur. C'est à la fois un format de message (RFC 3164, puis RFC 5424), un transport (UDP 514 à l'origine) et un logiciel (rsyslog sous Linux).
:::
