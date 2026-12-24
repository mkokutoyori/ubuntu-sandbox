# Partie 6 : Fermer les portes du réseau {.part}

::: part-intro
Les comptes sont propres, les droits sont justes, les données sensibles sont à l'abri. Pourtant, l'ordinateur d'un client peut toujours appeler la base de l'hôtel, écouter ce qui passe dans les câbles, et la base peut elle-même téléphoner à n'importe qui. Dans cette partie, nous sortons de la base : nous nous occupons du standard, des câbles, des appels sortants, puis du serveur Linux qui porte tout cela.
:::

## Un standardiste plus méfiant

Vous souvenez-vous du portable branché sur le réseau de l'hôtel, celui que nous avons promis de surveiller dès le chapitre 2 ? Il est toujours là. Au chapitre 30, nous lui avons retiré ses mots de passe : il ne peut plus entrer. Mais il peut encore frapper.

{{step:ch37-visiteur}}

`tnsping` est l'outil du chapitre 12 : il appelle le listener, attend qu'il décroche, puis raccroche. `OK` signifie que le standard de la cave **répond au client de la chambre 104**. Demain, si Oracle publie un correctif pour une faille du listener, ce client pourra l'essayer avant nous. Et ce soir, il peut proposer des mots de passe jusqu'au petit matin.

::: question
**Mais nos comptes se verrouillent après trop d'échecs, non ?**

Oui, nous l'avons réglé au chapitre 25. Et c'est presque pire : un visiteur qui ne trouve aucun mot de passe peut **verrouiller tous les comptes de l'hôtel** en se trompant exprès. Une porte devant laquelle personne ne peut se présenter reste la meilleure des portes.
:::

Dans ce chapitre, nous allons donner trois consignes au standardiste : à qui il répond, qui a le droit de lui donner des ordres, et de qui il accepte une inscription.

### La liste des invités

La première consigne ne s'écrit pas dans `listener.ora`, mais dans son voisin, `sqlnet.ora`. Ce fichier contient les règles de conversation d'Oracle Net, valables pour tous les programmes qui l'utilisent sur cette machine. Voyons ce qu'il contient :

{{step:ch37-sqlnet}}

La première ligne vous est familière : c'est elle qui dit dans quel ordre chercher un nom, dans `tnsnames.ora` puis en forme courte `machine/service`. Rien, en revanche, sur qui a le droit d'appeler.

Le réglage s'appelle *valid node checking*, « vérification des nœuds valides ». Un **nœud**, en langage de réseau, est simplement une machine. Il se compose de deux lignes :

- `TCP.VALIDNODE_CHECKING` : l'interrupteur ;
- `TCP.INVITED_NODES` : la liste des machines invitées. Toutes les autres sont refusées.

Qui doit appeler la base ? Le serveur de l'application, `srv-appli`. L'ordinateur de l'administrateur, `pc-admin`. Et… c'est tout. Ajoutons ces lignes :

{{step:ch37-on}}

`lsnrctl reload` demande au listener de relire ses fichiers sans s'arrêter : les conversations en cours ne sont pas coupées. La commande a réussi. Vérifions tout de même, depuis la chambre 104 :

{{step:ch37-on-visiteur}}

### Oh non, il entre toujours !

Aucune erreur, aucun avertissement, et le visiteur passe. Où est la faute ? Elle tient en un mot, et ce mot est `ON`.

Presque partout dans Oracle, `ON`, `TRUE` et `YES` veulent dire la même chose. Ici, non. Le listener n'attend qu'un seul mot : `yes`. Tout autre mot est pris pour un « non », et **il ne vous en dit rien**. Imaginez une alarme dont le voyant resterait éteint, sans que personne ne pense à regarder le voyant…

Corrigeons, et relisons :

{{step:ch37-yes}}

{{step:ch37-yes-visiteur}}

`TNS-12547: TNS:lost contact`, « contact perdu ». Le listener a décroché, a regardé le numéro qui s'affichait, et a raccroché sans un mot. Le visiteur ne sait même pas pourquoi. Avec `sqlplus`, il n'a pas davantage de chance, et on ne lui demande plus aucun mot de passe :

{{step:ch37-visiteur-sqlplus}}

Le même code, avec le préfixe `ORA-` puisque c'est SQL*Plus qui parle.

::: remember
Une protection n'est posée que lorsque vous avez vu quelqu'un **se faire refuser**. Une commande qui « a réussi » ne prouve rien.
:::

### Et les autres ?

L'autre moitié du contrôle est tout aussi importante. Une porte fermée à tout le monde est très sûre, et l'hôtel fait faillite. Voyons si l'application travaille encore :

{{step:ch37-appli}}

Ouf ! Et depuis le poste de l'administrateur ?

{{step:ch37-admin}}

Parfait. Reste une machine à laquelle on ne pense jamais : **le serveur lui-même**. Karim se connecte parfois directement depuis `srv-ora`. Faisons comme lui, avec l'adresse de la machine :

{{step:ch37-soi-meme}}

Refusé, chez lui ! Le listener voit arriver un appel de 192.168.60.10, ne le trouve pas sur la liste, et raccroche. Seule l'adresse `127.0.0.1`, « moi-même » en langage réseau, est toujours acceptée.

Est-ce grave ? Plus qu'il n'y paraît. Un script de sauvegarde lancé sur le serveur, avec cette adresse dans son `tnsnames.ora`, tomberait en panne cette nuit. Et rappelez-vous le chapitre 12 : l'instance *vient se présenter* au listener, en passant par le réseau, elle aussi. Si on la refuse, son service disparaît du tableau. Est-ce notre cas ?

{{step:ch37-plus-inscrite}}

Non : `READY`, l'instance est toujours inscrite. Nous devons cette chance à la première ligne. Sur Ubuntu, le fichier `/etc/hosts` donne au nom de la machine une adresse en `127` : l'instance s'est donc présentée par la porte intérieure, celle qui est toujours ouverte. Sur beaucoup d'autres serveurs, Red Hat ou Oracle Linux par exemple, le nom mène à la vraie adresse. L'instance y frappe, le listener ne lui ouvre pas, et `READY` disparaît au premier `reload`. **Mettez toujours le serveur sur sa propre liste**, et par son adresse :

{{step:ch37-liste}}

Karim entre de nouveau. Voilà une liste complète.

::: info
**Comment écrire la liste ?**

On sépare les machines par des **virgules**. Avec des espaces, Oracle ne lirait que la première, toujours sans rien dire. On peut écrire :

| Forme | Exemple |
|---|---|
| un nom | `srv-appli` |
| une adresse | `192.168.60.20` |
| un début d'adresse | `192.168.60.*` |
| un réseau entier | `192.168.60.0/24` |

Il existe aussi `TCP.EXCLUDED_NODES`, la liste des refusés. Évitez-la : on ne peut pas dresser la liste de tous les gens que l'on ne connaît pas. Et si une machine est sur les deux listes, c'est l'invitation qui gagne.
:::

### La faute qui attend son heure

Un mois passe. Bruno installe un serveur de paie, et ajoute son nom à la liste. Seulement, la machine s'appelle `srv-paie`, et il écrit `srv-paye`.

{{step:ch37-faute}}

`TNS-00584: Valid node checking configuration error`. Le listener n'est pas content. Bruno fronce les sourcils, puis fait ce que nous ferions tous : il regarde si l'hôtel tourne encore.

{{step:ch37-faute-appli}}

Tout va bien ! Il est 18 h 30, il rentre chez lui.

Tout va bien, parce que le listener a jeté la nouvelle liste **et gardé l'ancienne** en mémoire. Mais le fichier, lui, contient toujours la faute. Personne n'y pense plus, jusqu'à la nuit où le serveur redémarre après une coupure de courant. Rejouons cette nuit-là, en arrêtant puis en démarrant le listener :

{{step:ch37-panne}}

`Listener failed to start`. L'ancienne liste a disparu avec le listener, la nouvelle est illisible, et le standardiste refuse de prendre son service. À la réception :

{{step:ch37-panne-appli}}

`ORA-12541: TNS:no listener`. Il est trois heures du matin, plus aucune application ne travaille, et la cause date d'un mois. Une seule lettre !

Le journal du listener, lui, donne le nom du coupable :

{{step:ch37-faute-journal}}

Réparons, démarrons, puis demandons à l'instance de se présenter sans attendre :

{{step:ch37-reparer}}

{{step:ch37-register}}

{{step:ch37-repare-appli}}

::: error
**Après chaque modification de la liste, trois vérifications :** la réponse de `lsnrctl reload`, une machine invitée qui passe, une machine inconnue qui est refusée. Et ne rentrez jamais chez vous sur un message d'erreur que vous n'avez pas compris, même si « tout marche ».
:::

Les noms sont lisibles, mais ils dépendent d'un annuaire ; les adresses sont laides, mais elles ne dépendent de personne. Beaucoup d'administrateurs choisissent les adresses pour cette raison.

### Qui frappe à la porte ?

Le listener tient un journal. Il se trouve dans le même dossier qu'au chapitre 12, et nos refus y sont écrits :

{{step:ch37-journal}}

- `Incoming connection from 192.168.60.66 rejected` : quelqu'un a appelé, voici son adresse, on ne lui a pas répondu ;
- `12546`, `permission denied` : la raison, vue du côté du listener. Le visiteur a lu 12547, nous lisons 12546 : ne cherchez pas l'un dans la documentation de l'autre.

Comptons par machine, avec la recette Linux que vous retrouverez partout : on extrait, on trie, on compte.

{{step:ch37-compter}}

192.168.60.10, c'était nous, avant de mettre le serveur sur sa propre liste. 192.168.60.66, c'est lui. Dans la vraie vie, une adresse inconnue sur cette liste mérite un coup de téléphone à la personne qui s'occupe du réseau.

### Qui donne des ordres au standardiste ?

`lsnrctl stop` arrête le listener. Et si quelqu'un tapait cette commande depuis une autre machine ? Essayons depuis `srv-appli`, qui a les outils d'Oracle et qui est pourtant invité :

{{step:ch37-lsnrctl-distance}}

`TNS-01189: The listener could not authenticate the user`. Le listener n'obéit qu'à un utilisateur Linux du serveur, le propriétaire du programme : c'est ce que veut dire la ligne `Security ON: Local OS Authentication` de `lsnrctl status`. Il n'y a rien à faire, c'est le comportement normal depuis la version 10g.

::: warning
Vous lirez, sur de vieux sites, qu'il faut poser un « mot de passe du listener » (`PASSWORDS_LISTENER`). Ce réglage n'est plus pris en charge depuis la 12c. Si vous le trouvez dans un `listener.ora`, supprimez-le.
:::

Il reste un défaut, plus discret. Un intrus qui serait devenu `oracle` pendant cinq minutes pourrait changer les réglages du listener **sans toucher à aucun fichier**, avec la commande `set` :

{{step:ch37-set}}

Le journal est arrêté. Plus aucun refus ne sera écrit, et rien, dans les fichiers, ne le montre. On peut l'interdire avec une ligne dans `listener.ora` :

{{step:ch37-restrictions}}

`ADMIN_RESTRICTIONS_LISTENER = ON` (ici, c'est bien `ON` ! Oracle a de l'humour.) refuse désormais toute commande `set`. Pour changer un réglage, il faudra modifier le fichier puis faire un `reload`, donc laisser une trace. Remarquez aussi que la relecture a remis le journal en marche.

::: info
**`_LISTENER` à la fin d'un paramètre ?** C'est le nom du listener concerné. Une machine peut en avoir plusieurs ; si le vôtre s'appelait `LISTENER_PAIE`, le paramètre serait `ADMIN_RESTRICTIONS_LISTENER_PAIE`.
:::

### L'imposteur au standard

Troisième consigne. Souvenez-vous : une instance vient *se présenter* au listener. « Bonjour, je suis `ORCL`, je suis prête. » Et le listener la croit.

Imaginez que le visiteur installe Oracle sur son portable, et que ce soit **lui** qui appelle : « Bonjour, je suis `ORCL`, moi aussi. » Le listener croirait qu'il existe deux instances pour le même service, et enverrait la moitié des appels de la réception… vers la chambre 104. Au milieu, le portable lit tout, puis transmet à la vraie base : personne ne remarque rien. Cette attaque a un nom, *TNS poisoning*, l'empoisonnement du listener, et elle a fait beaucoup de bruit en 2012.

Depuis la 12c, Oracle s'en protège sans que nous ayons rien à faire. Le réglage s'appelle `VALID_NODE_CHECKING_REGISTRATION`, « vérifier les nœuds qui s'inscrivent » :

{{step:ch37-vncr}}

Rien après `set to` ? Le listener ne montre que ce que l'on a écrit, et nous n'avons rien écrit. La règle d'origine s'applique tout de même. C'est une seconde liste, indépendante de la première, réservée aux inscriptions, et elle connaît quatre valeurs :

| Valeur | Qui peut inscrire une base |
|---|---|
| `ON` ou `LOCAL` | seulement une instance de ce serveur (le réglage d'origine) |
| `SUBNET` | toutes les machines du même réseau |
| `OFF` | la terre entière |

Notre hôtel n'a qu'un serveur de base : `LOCAL` est le bon choix. Écrivons-le quand même noir sur blanc :

{{step:ch37-vncr-ecrire}}

::: question
**À quoi bon écrire la valeur d'origine ?**

À ce que le prochain administrateur sache que c'est un choix, et non un oubli. Un jour, quelqu'un cherchera pourquoi une base d'une autre machine ne s'inscrit pas, tombera sur un forum qui lui conseillera `OFF`, et réglera son problème en ouvrant le vôtre. La bonne réponse serait `REGISTRATION_INVITED_NODES_LISTENER`, qui invite une machine précise.
:::

### Ce que cette liste ne fait pas

Refaisons, pour finir, le tout premier geste du visiteur, celui du chapitre 23 :

{{step:ch37-nmap}}

Le port est toujours ouvert ! C'est normal : pour lire le numéro de l'appelant, le standardiste doit décrocher. La liste vit *dans* le listener. Pour que le téléphone ne sonne même plus, il faudra un gardien **devant** lui : le pare-feu de Linux, au chapitre 40. Les deux se complètent, car le jour où l'un est mal réglé, l'autre tient encore.

### À vous de jouer

1. Le serveur `srv-coffre` (192.168.60.30), qui reçoit les sauvegardes, doit pouvoir appeler la base. Invitez-le, et prouvez-le.
2. Prouvez que le visiteur est toujours refusé.
3. Vérifiez que la commande `lsnrctl set trc_level admin`, qui remplirait le disque de traces, est bien interdite.

#### Correction

**1.** On ajoute la machine à la liste, on relit la réponse du `reload`, puis on essaie :

{{step:ch37-exo-coffre}}

{{step:ch37-exo-coffre-test}}

`OK` : il est invité. (Il lui faudra un compte et un mot de passe pour aller plus loin, évidemment.)

**2.** Le contrôle que l'on oublie toujours :

{{step:ch37-exo-visiteur}}

**3.** Toute commande `set` doit être refusée, quel que soit le réglage :

{{step:ch37-exo-set}}

`TNS-12508` : « je ne connais pas cette commande ». C'est sa façon polie de dire non.

### En résumé

- Le *valid node checking* se règle dans `sqlnet.ora`, côté serveur : `TCP.VALIDNODE_CHECKING = yes`, et pas un autre mot ;
- `TCP.INVITED_NODES` dit à qui le listener répond : des virgules entre les machines, et **le serveur lui-même** sur la liste ;
- une machine refusée lit `TNS-12547` ; le journal du listener, lui, écrit `12546` et l'adresse ;
- un nom inconnu dans la liste (`TNS-00584`) ne casse rien au `reload`… et empêche le listener de démarrer la fois suivante ;
- le listener n'obéit qu'en local ; `ADMIN_RESTRICTIONS_LISTENER = ON` interdit en plus les commandes `set` ;
- `VALID_NODE_CHECKING_REGISTRATION_LISTENER = LOCAL` empêche une fausse base de s'inscrire ;
- le port reste ouvert : il manque encore un pare-feu.

| Vous cherchez… | Regardez… |
|---|---|
| qui a le droit d'appeler | `sqlnet.ora` du serveur |
| la faute d'une liste | `listener.log`, `Error while resolving host` |
| les règles du listener | `listener.ora` |
| les appels refusés | `listener.log`, mots `rejected` et `12546` |
| les ordres refusés | `listener.log`, codes `1189` et `12508` |
| la valeur d'un réglage en cours | `lsnrctl show <réglage>` |
| si une base s'est inscrite | `lsnrctl status`, mot `READY` |
