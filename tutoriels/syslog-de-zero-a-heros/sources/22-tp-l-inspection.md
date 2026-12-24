## TP : l'inspection

Le patron entre, plus pâle que d'habitude, une lettre à la main :

> « C'est l'assurance. Depuis l'histoire de l'autre week-end, ils envoient quelqu'un pour vérifier nos journaux. Une inspectrice. Elle arrive demain matin, et elle a joint sa liste. »

Il pose la feuille sur votre clavier. Tout en bas, une phrase est soulignée deux fois : *« Je ne vous demanderai pas si c'est fait. Je vous demanderai de me le montrer. »*

C'est le TP de la quatrième partie. Le principe n'a pas changé : le cahier des charges, des pistes, puis la correction.

### Le cahier des charges

1. **Une durée pour chaque journal.** Le journal de la sécurité se garde un an, avec une page par mois. Les autres journaux par sujet se gardent trente jours, avec une page par jour.
2. **Une liste d'invités.** Les portes sans enveloppe de `SRV-LOGS` ne s'ouvrent qu'aux machines qui en ont besoin. Montrez qu'un inconnu reste dehors, **et** que les invités entrent toujours.
3. **Rien ne se perd.** Arrêtez le collecteur pendant une heure, devant l'inspectrice, et montrez que tout arrive quand même.
4. **Et dans six mois ?** Chaque matin, `SRV-LOGS` doit vérifier lui-même trois choses : le disque, la date du certificat et le silence des machines. Si l'une d'elles cloche, une ligne apparaît dans `alertes.log`.

*Pistes : un fichier de `/etc/logrotate.d` peut contenir plusieurs règles. `ufw`, le pare-feu d'Ubuntu, sait réserver une porte à une adresse. `openssl x509` a une option `-checkend`, qui compte en secondes. `find` a une option `-mtime`. Et `logger` permet à un script d'écrire dans les journaux, exactement comme un programme.*

### Correction

#### 1. Une durée pour chaque journal

La règle du chapitre 21 s'occupe des tiroirs, dans `/var/log/machines`. Les journaux par sujet, eux, sont directement dans `/var/log`, et personne ne s'en charge. Écrivons deux règles dans un même fichier, puis demandons une répétition générale :

{{step:ch22-regles}}

Une règle peut porter sur plusieurs fichiers : on les écrit les uns sous les autres, avant l'accolade. `monthly` avec `rotate 12` donne bien une année, `daily` avec `rotate 30` un mois.

Et pourtant, logrotate refuse ! Lisons sa plainte. Le dossier `/var/log` est ouvert en écriture à un groupe qui n'est pas `root`. Un membre de ce groupe pourrait y glisser un piège pendant que logrotate, qui a tous les droits, y déplace des fichiers. Il préfère donc s'abstenir, sauf si on lui dit **sous quelle identité** travailler, avec la directive `su`.

::: question
Mais alors, pourquoi les journaux d'Ubuntu, dans ce même dossier, tournent-ils sans problème ?
:::

Parce que cette directive est déjà écrite, dans le fichier principal :

{{step:ch22-su}}

Notre règle n'avait aucun défaut : c'est notre répétition qui était mal faite. En pleine nuit, logrotate ne lit pas `/etc/logrotate.d/sujets` tout seul ; il lit `/etc/logrotate.conf`, qui contient `su root adm` et qui appelle ensuite tous les fichiers du dossier. Testé de cette façon, plus une seule erreur.

::: remember
On teste une configuration **comme elle sera lue pour de vrai**. Un morceau essayé hors de son contexte peut échouer alors qu'il est bon, ou réussir alors qu'il est faux.
:::

#### 2. Une liste d'invités

Au chapitre 20, nous avions laissé la fenêtre ouverte : les portes `514` et `10514` acceptent des messages sans enveloppe et sans papiers. On ne peut pas les murer, car Windows et Cisco s'en servent. On peut choisir qui s'en approche.

Commençons par la liste, avant d'allumer quoi que ce soit :

{{step:ch22-invites}}

Les trois premières portes restent ouvertes à tous : SSH (`22`), l'heure du chapitre 18 (`123`) et RELP sous enveloppe (`2514`), où ce sont les certificats qui font le tri. Les suivantes sont nominatives : les deux machines Windows pour la `514`, le routeur et les deux commutateurs pour la `10514`.

::: warning
L'ordre compte ! Un pare-feu qu'on allume refuse tout ce qui n'est pas sur sa liste. Si vous travaillez à distance et que vous oubliez la porte `22`, vous venez de vous enfermer dehors.
:::

Maintenant, on allume :

{{step:ch22-parefeu}}

Retentons le coup du chapitre 20, depuis `PC-ADMIN` : un message sans papiers, puis un message en règle.

{{step:ch22-sans-papiers}}

{{step:ch22-papiers-vus}}

Le premier n'est pas entré, le second est à sa place. Et le pare-feu a noté la tentative dans son propre journal, `ufw.log` : `SRC` donne l'adresse du curieux, `DPT` la porte où il a frappé. Un refus est aussi une information.

C'est à moitié prouvé. L'inspectrice a souligné la fin de la phrase : les invités doivent toujours entrer. Provoquons un événement sur Windows, avec un mot de passe faux, et un autre sur Cisco :

{{step:ch22-visiteur}}

{{step:ch22-reglage}}

Laissons à la tâche planifiée de Windows le temps de passer :

{{step:ch22-invites-vus}}

Les deux sont là.

::: audit
Une règle de sécurité se prouve toujours **deux fois** : ce qui doit être refusé l'est, et ce qui doit passer passe. Un pare-feu qui bloque tout réussit brillamment le premier test.
:::

#### 3. Rien ne se perd

C'est la démonstration la plus spectaculaire, et vous l'avez préparée au chapitre 19. On éteint :

{{step:ch22-arret}}

La boutique, qui n'en sait rien, continue de travailler :

{{step:ch22-preuves}}

Allez prendre un café avec l'inspectrice. Une heure plus tard :

{{step:ch22-reprise}}

{{step:ch22-fin}}

{{step:ch22-compte}}

Cinq preuves envoyées, cinq preuves reçues, dans l'ordre. Regardez surtout l'heure : elles portent celle où elles ont été **écrites**, une heure avant leur arrivée. C'est la file d'attente de `SRV-WEB` qui les a gardées au chaud, et RELP qui s'est assuré qu'elles étaient bien livrées.

#### 4. Et dans six mois ?

Tout fonctionne ce matin. Mais un disque se remplit, un certificat expire, un service s'arrête, et ces trois pannes ont un point commun : elles ne font **aucun bruit**. Il faut aller les chercher.

Pour le disque, `df` suffit. Pour les machines silencieuses, `find -mtime -1` retrouve les fichiers modifiés depuis moins d'un jour. Reste le certificat. L'option `-checkend` d'`openssl` répond à la question « aura-t-il expiré dans tant de secondes ? » :

{{step:ch22-periment}}

2 592 000 secondes, ce sont trente jours ; 31 536 000, une année. Le certificat sera encore bon dans un mois, plus dans un an. Et `$?`, le code de retour de la dernière commande, vaut 0 quand tout va bien et 1 sinon : exactement ce qu'il faut à un `if`.

Assemblons le tout :

{{step:ch22-bilan}}

Lisons-le ensemble :

- `df --output=pcent` n'affiche que le pourcentage, `tail -n 1` retire le titre, et `tr -dc 0-9` efface tout ce qui n'est pas un chiffre. Il reste un nombre, que l'on peut comparer (`-ge` signifie *greater or equal*, « supérieur ou égal ») ;
- la boucle `for` ouvre chaque tiroir et y cherche un journal récent. `-size +0` écarte les fichiers vides : la rotation en crée un tout neuf chaque nuit, et il ne prouve pas que la machine a parlé ;
- `-z` est vrai quand un texte est vide. Aucun fichier récent, donc aucune nouvelle ;
- la dernière ligne s'écrit **toujours**, même quand tout va bien. Sans elle, comment distinguer un matin sans souci d'un matin où le script n'a pas tourné ?

Essayons :

{{step:ch22-essai}}

Des machines muettes ? Voyons lesquelles. Le routeur et un commutateur, qui ne parlent que lorsqu'il se passe quelque chose. Personne n'a touché à leurs câbles aujourd'hui, et leur silence est plutôt une bonne nouvelle. Un serveur Linux, au contraire, bavarde toute la journée : s'il se tait, c'est qu'il est arrivé quelque chose.

Une alerte qui se déclenche tous les matins pour rien ne sera plus lue au bout d'une semaine. Ne surveillons donc que les bavards :

{{step:ch22-bavardes}}

Entre accolades, bash déplie la liste : la boucle passe par `srv-web`, puis par `pc-admin`. Plus aucune fausse alerte.

::: question
Et les vraies ? Elles sont censées arriver dans `alertes.log`…
:::

Vérifions, puisque nous avons eu de fausses alertes sous la main :

{{step:ch22-oubli}}

Zéro ! Souvenez-vous du chapitre 13 : les règles qui rangent et qui alertent commencent par `if $fromhost-ip != "127.0.0.1"`. Elles ne s'appliquent qu'aux messages **venus d'ailleurs**. Notre collecteur surveille toute la maison, sauf lui-même. Réparons cela :

{{step:ch22-collecteur}}

Les messages des autres machines ont déjà été rangés, et arrêtés par `stop`, dans le fichier `25-machines.conf`. Seuls ceux de `SRV-LOGS` arrivent jusqu'au fichier numéro 40.

Il reste à lancer le script tous les matins à sept heures. Un fichier dans `/etc/cron.d` suffit :

{{step:ch22-cron}}

Les cinq premières colonnes disent quand (minute 0, heure 7, tous les jours, tous les mois, quel que soit le jour de la semaine), puis viennent le compte et la commande.

Et comme l'inspectrice veut voir, faisons tomber `SRV-WEB` dans le silence :

{{step:ch22-coupe}}

Deux nuits passent…

{{step:ch22-matin}}

À sept heures et quelques secondes, l'alerte est là. Au passage, les règles de la première question ont fait leur travail : les journaux par sujet ont tourné leur page, tandis que `securite.log`, mensuel, attend son tour. Voilà d'ailleurs pourquoi `alertes.log` est si court ce matin.

N'oublions pas de rendre la parole à la boutique :

{{step:ch22-rallume}}

### Le bilan de la partie 4

L'inspectrice referme son dossier. Voici ce qu'elle y a noté :

| Ce qu'on pouvait reprocher à nos journaux | Ce qui y répond | Chapitre |
| --- | --- | --- |
| Les heures ne concordent pas | `chrony`, NTP, une seule horloge de référence | 18 |
| Des messages se perdent en route | RELP et la file d'attente | 19 |
| N'importe qui peut lire, ou mentir | TLS, une autorité, des certificats | 20 |
| Le disque déborde | `logrotate`, une durée décidée | 21 |
| Des inconnus frappent aux portes | `ufw`, une liste d'invités | 22 |
| Personne ne voit que ça ne marche plus | `bilan`, tous les matins | 22 |

::: summary
- Une configuration se teste comme elle sera lue : `logrotate -d /etc/logrotate.conf`, et non le petit fichier tout seul.
- `ufw allow from … to any port …` réserve une porte à une machine. On écrit la liste **avant** d'allumer le pare-feu.
- Une règle de sécurité se prouve deux fois : par un refus et par un passage.
- `openssl x509 -checkend` dit si un certificat expire bientôt.
- Le silence d'un serveur est une panne ; celui d'un commutateur, souvent une bonne nouvelle.
- Un collecteur doit aussi se surveiller lui-même.
:::

« Dernière question », dit l'inspectrice en enfilant son manteau. « L'alerte est arrivée à sept heures dans ce fichier. C'est très bien. Mais qui l'a lue ? »
