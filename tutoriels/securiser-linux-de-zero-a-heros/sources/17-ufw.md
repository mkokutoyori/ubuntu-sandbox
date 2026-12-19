## UFW, le pare-feu simplifié

Au chapitre précédent, vous avez écrit votre pare-feu à la main, règle après règle. C'était long, mais vous savez maintenant ce qu'est une chaîne, une politique, une cible et un état de connexion. Bonne nouvelle : vous n'aurez plus à tout taper de cette façon. Ubuntu fournit un outil qui écrit les règles `iptables` à votre place, à partir de phrases presque en français (enfin, en anglais) : **UFW**, pour *Uncomplicated Firewall*, « le pare-feu pas compliqué ».

UFW n'est pas un second pare-feu. Il n'y a toujours qu'un seul concierge dans le noyau, Netfilter ; UFW est simplement un secrétaire qui rédige les consignes du concierge à votre place. Tout ce que vous avez appris reste donc vrai, et nous allons d'ailleurs ouvrir le capot pour regarder ce qu'il écrit.

Toutes les commandes se tapent sur `SRV-TILLEULS`, en tant que `root`, sauf mention contraire.

### Faire connaissance

UFW est installé d'office sur Ubuntu Server, mais il dort :

{{step:ch17-etat}}

`inactive` : il n'a rien écrit dans le noyau pour l'instant. Ses réglages de base se trouvent dans le fichier `/etc/default/ufw`. Affichons-le sans ses commentaires :

{{step:ch17-defauts}}

Vous reconnaissez le vocabulaire : la politique d'entrée (`INPUT`) est **DROP**, celle de sortie (`OUTPUT`) **ACCEPT**, et celle des paquets que la machine relaierait pour d'autres (`FORWARD`) **DROP**. C'est exactement le choix que nous avons fait à la main : tout refuser en entrée sauf ce qu'on autorise, tout laisser sortir. `IPV6=yes` signifie que chaque règle sera écrite deux fois, une pour IPv4 et une pour IPv6 : vous n'aurez plus à doubler vos règles vous-même.

### Faire place nette

Avant de confier le pare-feu à UFW, il faut retirer ce que nous avons installé au chapitre précédent. Deux secrétaires qui écrivent dans le même cahier, c'est la garantie de consignes contradictoires. Nous allons donc :

1. désinstaller `iptables-persistent`, qui rechargerait nos anciennes règles au démarrage ;
2. vider la chaîne INPUT (pour IPv4 et IPv6) et remettre sa politique à ACCEPT, pour partir d'une page blanche ;
3. redémarrer Fail2ban, qui avait placé un renvoi vers sa chaîne `f2b-sshd` dans INPUT et que nous venons d'effacer.

{{step:ch17-menage}}

`apt purge` (et non `remove`) supprime aussi les fichiers de configuration du paquet : le dossier `/etc/iptables` est parti avec lui. La chaîne INPUT est vide, avec une politique ACCEPT : pendant quelques instants, le serveur est grand ouvert. Ne traînons pas.

::: info
Vous remarquez que la chaîne INPUT ne contient pas le renvoi vers `f2b-sshd`, alors que nous venons de redémarrer Fail2ban. Ce n'est pas un oubli : Fail2ban ne crée sa chaîne et son renvoi qu'**au premier bannissement**, pas au démarrage. Tant que personne n'a été banni, il n'y a rien à filtrer, donc rien à écrire.
:::

### Les politiques par défaut

Première décision, la même qu'au chapitre précédent : que faire d'un paquet qu'aucune règle n'a prévu ?

{{step:ch17-politiques}}

Avec UFW, on ne parle plus de chaînes INPUT et OUTPUT mais de trafic **entrant** (*incoming*) et **sortant** (*outgoing*). Les valeurs possibles sont `allow` (laisser passer), `deny` (jeter en silence, c'est-à-dire DROP) et `reject` (refuser en prévenant l'expéditeur, c'est-à-dire REJECT). UFW nous rappelle au passage de vérifier nos règles : changer une politique peut fermer une porte qu'on croyait ouverte.

Ces deux valeurs sont d'ailleurs celles qu'UFW utilise déjà par défaut. Les taper quand même est une bonne habitude : votre configuration ne dépend plus de ce que contenait le fichier au moment de l'installation.

### Ouvrir les portes nécessaires

Notre liste n'a pas changé depuis le chapitre 15 : SSH depuis le réseau de l'administration seulement, et le Web pour tout le monde. La syntaxe d'UFW se lit comme une phrase :

{{step:ch17-regles}}

La première règle se lit « autorise, depuis 192.168.10.0/24, vers n'importe quelle adresse de la machine, le port 22 en TCP ». La seconde est plus courte : `http` est le nom du service, qu'UFW traduit en `80/tcp` grâce au fichier `/etc/services`. Remarquez la différence de réponse :

- pour la règle SSH, une seule ligne `Rules updated` : la source est un réseau IPv4, la règle n'a donc pas de sens en IPv6 ;
- pour le Web, deux lignes, `Rules updated` puis `Rules updated (v6)` : la règle est valable depuis n'importe où, UFW l'écrit pour les deux versions d'IP.

`Rules updated` (« règles mises à jour ») signifie qu'UFW a noté la règle dans ses fichiers, mais ne l'a pas encore appliquée : il est toujours inactif. La commande `ufw show added` liste les règles enregistrées, sous la forme des commandes qui les recréeraient. C'est pratique pour vérifier ce qu'on a tapé avant d'allumer quoi que ce soit.

### Allumer UFW

Le moment est venu :

{{step:ch17-allumer}}

« Le pare-feu est actif et sera activé au démarrage » : pas besoin d'`iptables-persistent`, UFW s'en charge lui-même. `ufw status verbose` résume la situation :

- `Logging: on (low)` : la journalisation des refus est active, au niveau bas (nous y reviendrons) ;
- `Default: deny (incoming), allow (outgoing), disabled (routed)` : nos deux politiques, et le relais de paquets désactivé, puisque ce serveur n'est pas un routeur ;
- la liste des règles, une ligne par règle et par version d'IP, avec la colonne `From` qui dit d'où le trafic est autorisé.

::: warning
Nous avons tapé `ufw enable` directement sur la console du serveur. Si vous le tapez **à travers une connexion SSH**, UFW vous pose d'abord une question :

```
Command may disrupt existing ssh connections. Proceed with operation (y|n)?
```

« Cette commande peut couper les connexions SSH existantes. » Il vous demande si vous avez bien pensé à autoriser SSH avant de fermer toutes les portes. Si ce n'est pas le cas, répondez `n`, ajoutez la règle, puis recommencez. Répondre `y` sans règle pour SSH, c'est scier la branche sur laquelle on est assis.
:::

### Sous le capot

UFW a écrit des règles `iptables`. Allons voir lesquelles :

{{step:ch17-coulisses}}

La chaîne INPUT ne contient plus nos règles, mais six renvois vers des chaînes créées par UFW, toujours dans le même ordre :

| Chaîne | Rôle |
|---|---|
| `ufw-before-logging-input` | journaliser avant tout (vide au niveau `low`) |
| `ufw-before-input` | les règles de base : `lo`, connexions établies, ICMP, DHCP… |
| `ufw-after-input` | les règles de fin : ignorer sans bruit quelques services très bavards |
| `ufw-after-logging-input` | journaliser ce qui va être refusé |
| `ufw-reject-input` | appliquer la politique `reject`, si vous l'avez choisie |
| `ufw-track-input` | suivre les nouvelles connexions quand la politique est `allow` |

Et vos règles à vous ? Elles sont dans `ufw-user-input`, que `ufw-before-input` appelle à sa toute fin. On y retrouve, écrites en `iptables`, nos deux autorisations.

Les règles de `ufw-before-input` ne viennent pas de nulle part : elles sont écrites dans le fichier `/etc/ufw/before.rules`, que vous pouvez lire et modifier. C'est là qu'on trouve, par exemple, l'autorisation du ping, comme le montre la dernière commande. UFW accepte donc le ping par défaut, sans que vous ayez rien demandé, pour les mêmes raisons que nous l'avions fait à la main : un serveur qui ne répond pas au ping est pénible à dépanner, et cela ne le protège guère.

::: question
**Pourquoi ne pas tout mettre dans `ufw-user-input` ?**

Parce que `ufw-user-input` est réécrite à chaque commande `ufw allow` ou `ufw delete`. Les fichiers `before.rules` et `after.rules` contiennent ce qui doit être là **quoi qu'il arrive**, et ils ne bougent que si vous les modifiez vous-même. C'est la même idée que l'ordre de nos règles au chapitre précédent : d'abord les évidences, ensuite les choix.
:::

### Vérifier depuis l'extérieur

Comme toujours, on ne croit pas un pare-feu sur parole. Depuis `PC-PIRATE` :

{{step:ch17-pirate}}

Le ping passe (c'est voulu, nous venons de le voir), le port 22 ne répond pas (la tentative de connexion expire : le paquet a été jeté en silence), et la page Web s'affiche normalement (le code HTTP 200 signifie « tout va bien »).

Et depuis le poste de Camille, sur le réseau de l'administration :

{{step:ch17-admin}}

La connexion SSH fonctionne toujours. Notre règle laisse entrer ce réseau-là, et lui seul.

### Les journaux d'UFW

La tentative de `PC-PIRATE` sur le port 22 a été refusée, et UFW l'a noté. Ses traces arrivent dans un fichier qui lui est réservé, `/var/log/ufw.log` :

{{step:ch17-journal}}

La ligne a exactement la forme de celles que nous avions obtenues au chapitre précédent avec la cible LOG : `IN=eth0` (l'interface d'arrivée), `SRC=203.0.113.66` (l'adresse du pirate), `DPT=22` (le port visé), `SYN` (une demande de connexion). Seul le préfixe change : `[UFW BLOCK]`.

Comment cette ligne, écrite par le noyau, arrive-t-elle dans ce fichier plutôt que dans `/var/log/kern.log` ? Grâce au petit fichier `/etc/rsyslog.d/20-ufw.conf`, installé par UFW. Il demande à rsyslog : « tout message qui contient `[UFW ` va dans `/var/log/ufw.log` ». Vous retrouverez donc aussi ces lignes dans `kern.log`, sauf si vous décommentez la ligne `& stop`, qui arrête le message après son premier rangement.

::: info
Le niveau de journalisation se règle avec `ufw logging`, suivi de `low`, `medium`, `high` ou `full`. Au niveau `low`, UFW note les paquets refusés par la **politique**, avec une limite de débit pour ne pas remplir le disque. Les niveaux supérieurs notent aussi les paquets acceptés, puis tout : utiles pour un dépannage ponctuel, à ne jamais laisser en production.
:::

### Limiter plutôt qu'autoriser

UFW sait faire une chose que nous n'avions pas faite à la main : **limiter** le nombre de connexions. Avec `limit` au lieu de `allow`, une même adresse qui tente d'ouvrir 6 connexions ou plus en 30 secondes voit les suivantes refusées, tant qu'elle insiste. C'est un petit frère de Fail2ban, qui agit dans le noyau, sans lire les journaux. Appliquons-le à notre règle SSH :

{{step:ch17-limit}}

`Rule updated` : la règle existait déjà avec la même source, le même port et le même protocole, UFW a simplement changé son action. La colonne `Action` affiche maintenant `LIMIT IN`. Fail2ban reste en place : il bannit les adresses qui se trompent de mot de passe, `limit` freine celles qui frappent trop vite, même avec une clé.

`ufw status numbered` numérote les règles. Nous allons en avoir besoin.

### Supprimer une règle

Imaginons qu'on vous demande d'ouvrir le FTP « pour un essai ». Vous ajoutez la règle :

{{step:ch17-ftp}}

Remarquez l'ordre des numéros : les règles IPv4 d'abord, puis les règles IPv6. L'essai terminé, on supprime la règle par son numéro. UFW demande confirmation en affichant la règle concernée :

{{step:ch17-supprimer}}

UFW a supprimé la règle numéro 3, et **seulement elle** : la règle `21/tcp (v6)` est toujours là, et les numéros ont changé. C'est un piège classique. Supprimer par numéro, c'est supprimer une ligne de la liste, pas une règle « dans toutes les versions d'IP ».

Pour supprimer une règle dans ses deux versions d'un coup, on la désigne par son texte, en faisant précéder la règle d'origine du mot `delete` :

{{step:ch17-supprimer-v6}}

UFW répond pour chaque version d'IP. `Could not delete non-existent rule` (« impossible de supprimer une règle qui n'existe pas ») concerne la version IPv4, que nous avions déjà supprimée par son numéro. `Rule deleted (v6)` concerne la version IPv6. Plus de FTP, ni en IPv4 ni en IPv6.

::: warning
Après chaque suppression par numéro, réaffichez `ufw status numbered` avant d'en supprimer une autre : les numéros se décalent. Supprimer « la 4 » deux fois de suite, ce n'est pas supprimer la 4 et la 5.
:::

### Au redémarrage

UFW a noté dans `/etc/ufw/ufw.conf` qu'il doit démarrer avec la machine. Vérifions-le pour de bon :

{{step:ch17-demarrage}}

Après le redémarrage, UFW est actif, avec les mêmes règles, et la chaîne INPUT contient de nouveau ses six renvois. Nous n'avons rien eu à enregistrer : chaque commande `ufw` écrit immédiatement ses fichiers dans `/etc/ufw`.

### En résumé

- UFW **écrit des règles `iptables`** à votre place : il n'y a toujours qu'un seul pare-feu, Netfilter.
- Les politiques se règlent avec `ufw default deny incoming` et `ufw default allow outgoing`.
- Une règle se lit comme une phrase : `ufw allow from 192.168.10.0/24 to any port 22 proto tcp`. Sans source précise, UFW l'écrit pour IPv4 **et** IPv6.
- `ufw enable` allume le pare-feu et l'active au démarrage. À travers SSH, il demande confirmation : **autorisez SSH avant**.
- Vos règles vivent dans `ufw-user-input`, entourées des règles de `/etc/ufw/before.rules` et `after.rules`, qui acceptent notamment le ping.
- Les refus arrivent dans `/var/log/ufw.log`, avec le préfixe `[UFW BLOCK]`.
- `ufw limit` freine les adresses qui ouvrent trop de connexions.
- `ufw delete NUMÉRO` ne supprime qu'**une ligne**. `ufw delete allow …` supprime la règle dans ses deux versions.
