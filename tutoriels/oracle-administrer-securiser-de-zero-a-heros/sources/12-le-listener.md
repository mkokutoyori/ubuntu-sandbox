## Le listener et Oracle Net

Jusqu'ici, nous avons presque toujours parlé à la base depuis le serveur lui-même. La réception, elle, est au rez-de-chaussée, et le serveur est à la cave. Entre les deux : un réseau, et une question toute bête. Quand Karim tape son mot de passe à l'accueil, **qui** décroche au sous-sol ?

Ce chapitre répond à cette question, puis à celle qui la suit toujours : « Ça ne marche pas, il y a marqué ORA-12514. » Vous allez voir que ces erreurs, réputées obscures, sont en fait très bavardes.

### Un standard téléphonique

L'instance ne surveille pas le réseau elle-même. Elle délègue ce travail à un petit programme, le **listener** (« celui qui écoute »). C'est le standardiste de l'hôtel : il attend les appels sur un numéro connu, demande « vous désirez ? », met le client en relation avec le bon service, puis se retire. Une fois la conversation engagée, il n'y participe plus.

- Son numéro : le **port** 1521, la valeur habituelle d'Oracle ;
- ce qu'il demande : un **nom de service**, c'est-à-dire « à quelle base voulez-vous parler ? ».

Son outil s'appelle `lsnrctl`, pour *listener control*. Demandons-lui comment il va :

{{step:ch12-status}}

Il y a beaucoup de lignes, mais trois endroits suffisent :

- `Start Date` et `Uptime` : il tourne, et depuis quand ;
- `Listening Endpoints Summary` : où il écoute. `HOST=0.0.0.0` signifie « sur toutes les cartes réseau du serveur », et `PORT=1521`, nous l'avons vu ;
- `Services Summary` : **les services qu'il connaît**. C'est la partie la plus utile du monde le jour où quelqu'un n'arrive pas à se connecter.

Nous y lisons `ORCL`, notre base, et `ORCLPDB1`, une base enfichable livrée avec le système et dont l'hôtel ne se sert pas.

::: question
Pourquoi `ORCL` apparaît-il deux fois, une fois `UNKNOWN` et une fois `READY` ?
:::

Parce qu'on lui en a parlé deux fois. Un listener apprend l'existence d'un service de deux façons :

- **statique** : c'est écrit dans son fichier de configuration. Il y croit sur parole, sans savoir si la base tourne vraiment. D'où `UNKNOWN`, « je ne sais pas » ;
- **dynamique** : l'instance vient se présenter elle-même. « Bonjour, je suis `ORCL`, je suis prête. » D'où `READY`.

Le fichier de configuration est ici :

{{step:ch12-listener-ora}}

On y retrouve l'adresse d'écoute, puis, dans `SID_LIST_LISTENER`, l'inscription statique de notre base.

::: remember
`READY` : l'instance s'est présentée elle-même, elle est là. `UNKNOWN` : c'est écrit dans un fichier, sans garantie.
:::

### Appeler depuis une autre machine

Passons sur `PC-ADMIN` et connectons Karim, à distance cette fois :

{{step:ch12-distance}}

Regardez l'adresse, après le `@` : `srv-ora/ORCL`. C'est la forme la plus simple, appelée **EZConnect** :

> utilisateur/mot_de_passe@**machine**:**port**/**service**

Le port est facultatif quand c'est 1521. Et `SYS_CONTEXT` nous confirme que la base sait à qui elle parle : le nom de la machine, son adresse, et le service demandé. Nous nous en servirons beaucoup pour l'audit, au chapitre 41.

::: warning
Taper le mot de passe dans la commande est pratique pour apprendre, et dangereux dans la vraie vie : il peut se lire dans l'historique du terminal et dans la liste des processus. Tapez plutôt `sqlplus karim@srv-ora/ORCL` et attendez qu'on vous le demande.
:::

### Le carnet d'adresses

`srv-ora/ORCL`, cela va encore. Mais le jour où la base déménage sur un autre serveur, il faudra corriger tous les programmes. On préfère leur donner un **alias**, un nom court, et tenir un carnet d'adresses. C'est le fichier `tnsnames.ora`, et il se trouve **du côté de celui qui appelle** :

{{step:ch12-tnsnames}}

Chaque entrée dit la même chose qu'EZConnect, en plus bavard : une adresse (protocole, machine, port) et un nom de service. Ajoutons la nôtre. Et pour vérifier qu'elle est lisible, un petit outil, `tnsping` :

{{step:ch12-alias}}

`OK`. `tnsping` a trouvé l'alias dans le carnet, il a appelé, et quelqu'un a décroché.

::: warning
`tnsping` teste seulement le standard, pas la chambre ! Il vérifie que le **listener** répond à cette adresse. Il ne se connecte pas à la base, et il dira `OK` même si le nom du service est faux ou si l'instance est arrêtée.
:::

L'alias s'utilise à la place de l'adresse :

{{step:ch12-par-alias}}

### Trois pannes, trois messages

Voici maintenant la partie que vous relirez un lundi matin. Provoquons les trois erreurs les plus courantes, en commençant par une faute de frappe dans l'alias, un `l` de trop :

{{step:ch12-12154}}

`ORA-12154` : *impossible de résoudre l'identifiant*. L'appel n'est même pas parti. L'alias n'est pas dans le carnet, ou bien le carnet n'est pas celui que vous croyez. Le problème est **chez vous**, inutile de déranger le serveur.

Même faute de frappe, mais dans le nom du service :

{{step:ch12-12514}}

`ORA-12514` : *le listener ne connaît pas ce service*. Cette fois l'appel a abouti, le standardiste a décroché, et il a répondu : « Personne de ce nom ici. » Soit le nom est faux, soit l'instance ne s'est pas présentée, soit elle est arrêtée. Comparez avec la liste de `lsnrctl status`.

Et avec un mauvais numéro de port :

{{step:ch12-12541}}

`ORA-12541` : *pas de listener*. Ça sonne dans le vide. Mauvais port, mauvaise machine, ou listener arrêté.

| Message | Jusqu'où l'appel est allé | Où chercher |
|---------|---------------------------|-------------|
| `ORA-12154` | nulle part | l'alias, le fichier `tnsnames.ora` du client |
| `ORA-12541` | jusqu'à la machine | le port, le listener arrêté |
| `ORA-12514` | jusqu'au listener | le nom du service, l'instance |
| `ORA-01017` | jusqu'à la base | le nom d'utilisateur, le mot de passe |

::: remember
Ces messages ne disent pas seulement que l'appel a échoué, ils disent **où** il s'est arrêté. Plus on descend dans le tableau, plus on était près du but.
:::

### Le listener peut mourir, la base ne le saura pas

Arrêtons le standard :

{{step:ch12-stop}}

Plus personne ne peut entrer par le réseau. Et la base ?

{{step:ch12-local}}

Elle ne s'est aperçue de rien. Depuis le serveur, sans `@`, on s'adresse directement à l'instance, sans passer par le standard. De même, les conversations déjà engagées continuent : le standardiste est parti, mais les lignes sont ouvertes.

C'est donc un diagnostic en deux coups de cuillère à pot : si ça marche sur le serveur et pas à distance, le coupable est le listener ou le réseau. Rallumons-le :

{{step:ch12-start}}

L'instance se représente à lui d'elle-même, au bout d'une minute au plus. Si vous êtes pressé, faites-lui signe :

{{step:ch12-register}}

::: info
Notez-le quelque part, vous en aurez besoin : après un redémarrage du listener, un `ORA-12514` pendant quelques secondes est normal. Un `ALTER SYSTEM REGISTER` et il disparaît.
:::

### Un service par usage

Une même base peut porter plusieurs noms de service. Voici ceux qui sont actifs :

{{step:ch12-services}}

Les deux derniers sont internes : `SYS$USERS` est celui des connexions locales, `SYS$BACKGROUND` celui des processus d'arrière-plan.

Pourquoi en créer d'autres, puisqu'ils mènent tous à la même base ? Pour savoir **qui fait quoi**. Si la réception passe par `reception` et la comptabilité par `compta`, vous pourrez mesurer, limiter ou couper l'un sans toucher à l'autre. À l'hôtel aussi, le room service et la conciergerie ont deux numéros, même si c'est le même téléphone.

Le paquet `DBMS_SERVICE` s'en charge :

{{step:ch12-creer-service}}

{{step:ch12-par-service}}

Aucun fichier de configuration à modifier : l'instance a annoncé le nouveau service au listener toute seule. C'est tout l'intérêt de l'enregistrement dynamique.

### Le registre des appels

Le listener note tout ce qui passe. Son journal est rangé à côté de celui de la base :

{{step:ch12-journal}}

Pour chaque appel : la date, le service demandé, le programme et l'utilisateur, l'adresse d'origine, puis un code. `0` veut dire que tout s'est bien passé. Au milieu, vous reconnaissez notre faute de frappe : le service `hotell`, et le code `12514` au bout de la ligne. Un appel refusé laisse donc une trace, avec le nom de celui qui a essayé. Pour retrouver le vieux poste du bar qui cherche encore une base disparue depuis trois ans, il n'y a pas mieux.

### À vous de jouer

Lucie veut son propre numéro.

1. Créez et démarrez un service `compta`.
2. Ajoutez un alias `COMPTA` au carnet d'adresses du serveur, et testez-le.
3. Connectez Lucie par cet alias, et prouvez qu'elle est bien passée par le service `compta`. (Son mot de passe est `compta`, lui aussi. Oui, il faudra en parler.)

#### Correction

{{step:ch12-exo-service}}

{{step:ch12-exo-alias}}

{{step:ch12-exo-lucie}}

### En résumé

- Le **listener** écoute sur le port 1521 et met les clients en relation avec l'instance, puis il se retire.
- `lsnrctl status` montre surtout la liste des **services** qu'il connaît : `READY` s'ils se sont présentés eux-mêmes, `UNKNOWN` s'ils viennent d'un fichier.
- **EZConnect** : `utilisateur@machine:port/service`. Un **alias** se déclare dans `tnsnames.ora`, côté client.
- `tnsping` teste le listener, pas la base.
- `ORA-12154` : alias inconnu. `ORA-12541` : personne n'écoute. `ORA-12514` : service inconnu du listener.
- Ça marche sur le serveur mais pas à distance ? Regardez du côté du listener.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| l'état du listener, les services connus | `lsnrctl status`, `lsnrctl services` |
| les services actifs de l'instance | `V$ACTIVE_SERVICES`, `DBA_SERVICES` |
| par quel service une session est arrivée | `V$SESSION`, colonne `SERVICE_NAME` |
| la configuration du listener | `listener.ora` |
| les alias d'un client | `tnsnames.ora` |
| les appels reçus | `listener.log` |
