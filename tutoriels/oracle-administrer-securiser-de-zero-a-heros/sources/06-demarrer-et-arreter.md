## Démarrer et arrêter la base

Aujourd'hui, nous allons éteindre la lumière. Puis la rallumer, lentement, étape par étape, pour comprendre ce qui se passe à chacune.

Savoir démarrer une base, ce n'est pas seulement connaître le mot `STARTUP`. C'est savoir, quand elle refuse de démarrer, **à quelle étape** elle s'est arrêtée, et donc où chercher la panne.

### Arrêter proprement

{{step:ch6-arret-immediate}}

Trois lignes, trois étapes, dans l'ordre où l'on ferme un restaurant : on ferme la salle (`closed`), on verrouille la réserve (`dismounted`), on éteint la cuisine (`shut down`).

Pendant ce temps, à la réception, l'écran des arrivées tombe en panne. Voici ce que voit l'application :

{{step:ch6-application-ferme}}

::: error
`ORA-01034: ORACLE not available` : l'instance n'est pas démarrée. C'est l'un des messages les plus fréquents, et l'un des plus simples : ou bien la base est arrêtée, ou bien vous ne parlez pas à la bonne (vérifiez `ORACLE_SID`).
:::

Quant à la suite de l'affichage, elle est amusante à décortiquer. Notre petit script continuait sans se douter de rien : SQL*Plus, refusé à la porte, lui a redemandé un nom d'utilisateur, a pris les lignes suivantes du script pour des réponses, et a fini par renoncer après trois essais. La leçon : une application bien faite **vérifie** qu'elle est connectée avant de continuer.

#### Quatre façons d'arrêter

`SHUTDOWN` accepte quatre options, de la plus polie à la plus brutale :

| Commande | Ce qu'elle fait | L'image |
|----------|-----------------|---------|
| `SHUTDOWN NORMAL` | attend que tout le monde se déconnecte de lui-même | on attend que le dernier client ait fini son café |
| `SHUTDOWN TRANSACTIONAL` | attend la fin des transactions en cours, puis déconnecte | on laisse finir le plat, mais pas de dessert |
| `SHUTDOWN IMMEDIATE` | annule les transactions en cours et déconnecte tout le monde | « On ferme ! », et on aide les gens à sortir |
| `SHUTDOWN ABORT` | coupe tout, immédiatement | quelqu'un a tiré sur la prise |

::: warning
Le mot par défaut, si vous tapez seulement `SHUTDOWN`, est `NORMAL`. Il suffit d'une seule personne partie déjeuner sans se déconnecter pour que l'arrêt attende… indéfiniment. En pratique, on utilise presque toujours `SHUTDOWN IMMEDIATE`.
:::

### Démarrer, en trois temps

La base est arrêtée. Au lieu de taper `STARTUP` et d'attendre, avançons d'un cran à la fois.

#### Premier temps : NOMOUNT

{{step:ch6-nomount}}

Oracle a lu ses paramètres, réservé la mémoire et lancé les processus. La cuisine est allumée. L'état de l'instance est `STARTED`.

Mais la porte de la réserve est fermée : Oracle ne sait même pas encore de quelle base il s'agit. Il répond quand on l'interroge sur l'instance (`V$INSTANCE`), et refuse quand on l'interroge sur la base (`V$DATABASE`).

#### Deuxième temps : MOUNT

{{step:ch6-mount}}

Oracle a ouvert le fichier de contrôle : il connaît désormais le nom de la base et la liste de ses fichiers. On dit que la base est **montée**. C'est l'état dans lequel on fait les grosses réparations, car les fichiers sont connus mais personne n'y touche.

Pour lire une table, en revanche, il faudra patienter.

::: error
`ORA-01219: database or pluggable database not open: queries allowed on fixed tables or views only` : la base est montée, pas ouverte. Les « vues fixes » dont parle le message, ce sont nos vues `V$`. Voilà donc la différence annoncée au chapitre précédent : `V$DATABASE` répond déjà, `HOTEL.CLIENTS` et `DBA_USERS` pas encore.
:::

#### Troisième temps : OPEN

{{step:ch6-open}}

Oracle a ouvert les fichiers de données et les journaux, vérifié que tout est cohérent, et laissé entrer le public.

Résumons ces trois temps dans un tableau. Je vous conseille de le garder sous la main, car c'est votre meilleur outil de diagnostic :

| État | Ce qu'Oracle vient d'ouvrir | S'il n'y arrive pas, cherchez… |
|------|-----------------------------|--------------------------------|
| `STARTED` (nomount) | le fichier de paramètres | un paramètre faux, pas assez de mémoire |
| `MOUNTED` (mount) | le fichier de contrôle | un fichier de contrôle absent ou abîmé |
| `OPEN` (open) | les fichiers de données et les journaux | un fichier de données absent ou abîmé |

::: remember
Une base qui ne démarre pas s'arrête toujours à un étage précis. `SELECT status FROM v$instance;` vous dit lequel, et donc quel fichier regarder.
:::

Au quotidien, bien sûr, un simple `STARTUP` enchaîne les trois étapes.

### Ouvrir, mais pas à tout le monde

Vous devez faire une grosse opération de maintenance. Il faut que la base soit ouverte, mais que les utilisateurs restent dehors. C'est la **session restreinte** :

{{step:ch6-restrict}}

Karim est refusé, avec un message clair. Seuls les comptes qui ont le privilège `RESTRICTED SESSION`, autrement dit les administrateurs, peuvent entrer. C'est la pancarte « Réouverture à 14 heures » sur la porte du restaurant.

::: warning
Activer la restriction n'expulse pas ceux qui sont **déjà** à table ! Elle empêche seulement les nouveaux d'entrer. Pour faire sortir quelqu'un, il faut fermer sa session, ce que nous apprendrons au chapitre 13.
:::

### Ouvrir en lecture seule

Autre variante : la base est ouverte, tout le monde peut lire, personne ne peut écrire. Pratique le temps d'un inventaire, ou pour laisser consulter une copie sans craindre qu'on la modifie.

{{step:ch6-lecture-seule}}

Même `SYS`, le maître absolu, se voit refuser la suppression. Il a bien fallu arrêter et redémarrer normalement pour retrouver l'écriture.

### Quand quelqu'un tire sur la prise

Il reste le cas que tout le monde redoute : la coupure de courant. Pas besoin d'attendre l'orage, `SHUTDOWN ABORT` fait la même chose.

{{step:ch6-abort}}

Vous remarquez l'absence de politesses : ni « closed », ni « dismounted ». Et au redémarrage… tout semble normal. Que s'est-il passé entre-temps ? Pour le savoir, ouvrons le **journal d'alerte**, le journal de bord dans lequel Oracle note tous les événements importants de sa vie :

{{step:ch6-alert}}

Lisez les dernières lignes : au démarrage qui a suivi le `SHUTDOWN ABORT`, Oracle a effectué une **récupération après panne** (*crash recovery*). C'est notre réparateur `SMON`, avec le journal tenu par `LGWR` : il a refait ce qui était validé, et annulé ce qui ne l'était pas. Aux arrêts précédents, qui étaient propres, il n'y a rien de tel : rien n'était à réparer.

::: question
Alors `SHUTDOWN ABORT` n'est pas grave ?
:::

Oracle s'en remet, oui, et c'est rassurant : c'est exactement ce qui se passera si le courant se coupe. Mais le redémarrage est plus long, et vous comptez sur des journaux intacts. Gardez cette commande pour les cas où `IMMEDIATE` ne répond plus.

### Et si le serveur redémarre ?

Quand on redémarre la machine, Oracle ne se relance pas forcément tout seul. Le fichier `/etc/oratab` dresse la liste des bases du serveur, avec à la fin de chaque ligne un `Y` ou un `N` : faut-il démarrer cette base automatiquement ? Les scripts `dbstart` et `dbshut`, fournis par Oracle, lisent ce fichier. Reste à demander à Linux de les appeler au démarrage, avec un service `systemd`. C'est l'administrateur système qui s'en charge… et s'il n'y en a pas, c'est encore vous !

### En résumé

- `SHUTDOWN IMMEDIATE` est l'arrêt de tous les jours ; `NORMAL` peut attendre très longtemps ; `ABORT` équivaut à une coupure de courant.
- Une base démarre en trois temps : **NOMOUNT** (paramètres, mémoire, processus), **MOUNT** (fichier de contrôle), **OPEN** (fichiers de données et journaux).
- `V$INSTANCE.STATUS` dit à quel étage elle se trouve : `STARTED`, `MOUNTED` ou `OPEN`.
- La session restreinte laisse entrer les seuls administrateurs ; `OPEN READ ONLY` interdit toute écriture.
- Après un arrêt brutal, Oracle répare tout seul au démarrage, grâce au journal.
