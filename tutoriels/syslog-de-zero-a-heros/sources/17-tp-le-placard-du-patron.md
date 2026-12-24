## TP : le placard du patron

Le patron entre dans votre bureau sans frapper, ce qui n'est pas bon signe. Mais il sourit, ce qui l'est.

> « On me dit que tu sais ranger. Alors j'ai trois souhaits. **Un** : je veux un fichier avec les visites de la boutique, et rien d'autre. Mon neveu a un programme de statistiques, il lui faut le fichier exactement comme nginx l'écrit. **Deux** : si la boutique tombe, je veux le savoir. **Trois** : quelqu'un débranche des câbles dans l'atelier. Je veux la liste, avec l'heure, une ligne par câble, et sans charabia. »

À vous de jouer ! Tout se passe sur `SRV-LOGS`. Vous avez déjà tous les outils :

- pour le premier souhait, un jeu de règles et un modèle. Le message reçu ressemble à `nginx-acces: 192.168.10.20 - - […]`, et l'on ne veut que la partie écrite par nginx ;
- pour le deuxième, commencez par **provoquer** la panne, et regardez ce que le collecteur fait déjà ;
- pour le troisième, relisez les lignes `%LINK-3-UPDOWN` du chapitre 14.

::: info
Prenez l'habitude d'un fichier par sujet dans `/etc/rsyslog.d`, d'un `rsyslogd -N1` avant chaque redémarrage, et d'un essai après. Quand vous pensez avoir fini, ou si vous êtes bloqué, la correction vous attend juste après.
:::

### Correction

#### 1. Les visites, et rien d'autre

Le neveu veut la ligne **exactement** comme nginx l'écrit. Il nous faut donc un modèle qui ne contienne que le message : ni date, ni machine, ni gravité.

{{step:ch17-boutique}}

La difficulté se cache dans `%msg:2:$:drop-last-lf%`. Nous avions croisé la forme `%propriété:début:fin:options%` au chapitre 13, sans utiliser le début ni la fin. Les voici : « du **2**ᵉ caractère jusqu'à la fin », que l'on note `$`. Pourquoi le deuxième ? Parce que `msg` commence par une espace, celle qui suit les deux-points de l'étiquette. Le programme du neveu n'aurait pas apprécié.

Quelques visites, et on vérifie :

{{step:ch17-visites}}

{{step:ch17-boutique-vu}}

Au caractère près, ce sont les lignes d'`access.log`. Un `awk` prévu pour nginx fonctionne sans rien changer : la page est redevenue le septième mot.

::: question
Trois visites de la page d'accueil ? Nous n'en avons fait que deux !
:::

Bien observé. C'est encore le doublon du redémarrage. Dans un journal qu'on lit, une ligne en double ne gêne personne ; dans un fichier que l'on **compte**, elle fausse le total. Rappelez-le au neveu : ces chiffres donnent une bonne idée de la fréquentation, pas une comptabilité au centime.

#### 2. Si la boutique tombe

Le plus tentant serait d'écrire tout de suite une règle. Mais quel message chercher ? Cassons plutôt la boutique, pour voir. Une faute de frappe dans la configuration de nginx fera l'affaire, c'est la cause la plus courante :

{{step:ch17-promo}}

{{step:ch17-boutique-fermee}}

La boutique est fermée. Et sur `SRV-LOGS` ?

{{step:ch17-panne-alerte}}

L'alerte est **déjà là**. Ce n'est pas nginx qui parle, c'est `systemd`, le programme qui démarre tous les autres (chapitre 3) : il n'a pas réussi à lancer un service, et pour lui c'est une erreur. Notre règle « gravité 3 ou moins » a fait le travail. Le deuxième souhait ne demande donc aucune ligne de configuration, et il vaut pour **tous** les services, sur toutes les machines Linux.

Cette ligne dit que la boutique est tombée, mais pas pourquoi. Pour cela, on ouvre le tiroir :

{{step:ch17-panne-raison}}

`unknown directive "servre" in /etc/nginx/conf.d/promo.conf:1`. Le fichier, la ligne, et le mot fautif : quelqu'un a écrit `servre` au lieu de `server`. Remarquez que cette explication est de gravité `info` : systemd note ainsi tout ce qu'un service écrit à l'écran. Elle ne pouvait pas figurer dans les alertes.

::: remember
Les deux fichiers se complètent. **L'alerte dit que** quelque chose est cassé, **le tiroir dit pourquoi**. Voilà la raison de tout garder dans les tiroirs, même les messages sans gravité.
:::

Réparons avant que les clients ne s'impatientent :

{{step:ch17-repare}}

#### 3. La liste des câbles

« Une ligne par câble, et sans charabia. » Le commutateur envoie deux messages quand un port tombe : `%LINK-3-UPDOWN` pour le câble, `%LINEPROTO-5-UPDOWN` pour ce qui passe dedans. Un seul nous suffit. Et le charabia, c'est justement cette étiquette, dont nous nous servons pour trier, mais que nous n'écrirons pas :

{{step:ch17-cables}}

Il n'y a pas d'espace entre `%HOSTNAME%` et `%msg…%` dans le modèle : elle est déjà au début du message.

{{step:ch17-debranche}}

{{step:ch17-cables-vu}}

Une heure, un appareil, un port, un état. Le port `FastEthernet0/2` de `SW-BUREAU` a perdu son câble pendant huit secondes. Reste à savoir ce qui y est branché. Vous le savez : c'est `PC-ADMIN`, et la coupable, c'est l'administration système.

### Le bilan de la partie 3

Faisons visiter le placard :

{{step:ch17-placard}}

| Fichier de `SRV-LOGS` | Ce qu'il contient | Chapitre |
| --- | --- | --- |
| `/var/log/machines/…/messages.log` | tout, machine par machine | 13 |
| `/var/log/alertes.log` | ce qui est cassé | 14 |
| `/var/log/securite.log` | mots de passe refusés, configurations modifiées | 14 |
| `/var/log/boutique.log` | les visites, comme nginx les écrit | 17 |
| `/var/log/cables.log` | les câbles, sans charabia | 17 |

Et tout cela tient dans un seul jeu de règles, `ranger`, qui se lit comme une recette : appelle `securite`, appelle `cables`, appelle `boutique`, range dans le tiroir, garde les alertes. Ajouter un sujet, c'est ajouter un petit fichier et une ligne `call`.

::: summary
- On **provoque** une panne avant d'écrire la règle qui doit la détecter. Parfois, elle existe déjà.
- `%msg:2:$%` garde le message à partir de son deuxième caractère.
- L'alerte dit **que** c'est cassé, le tiroir dit **pourquoi**.
- Les doublons d'après redémarrage faussent les comptages.
- Un sujet, un fichier dans `/etc/rsyslog.d`, un `ruleset`, un `call`.
:::

Le placard est rangé, étiqueté, et le patron est content. Mais posons-nous une question désagréable : peut-on lui **faire confiance** ? Nos messages traversent le réseau en clair. N'importe qui peut en envoyer de faux, au nom de n'importe qui. L'horloge des équipements dérive. Et ces fichiers grossissent sans que personne ne les coupe. Un journal auquel on ne peut pas se fier ne vaut pas grand-chose le jour où l'on en a vraiment besoin. C'est tout l'objet de la partie 4.
