## Un pare-feu fermé par défaut

Depuis le chapitre 4, une ligne de notre tableau nous nargue : « pare-feu qui laisse tout entrer par défaut », défaut n°6, **critique**. À chaque chapitre, nous l'avons contourné en ajoutant une règle qui bloque ceci ou cela. C'est une course perdue d'avance : il faut penser à tout ce qu'on veut interdire, et un seul oubli suffit.

Nous allons renverser la logique. Au lieu de « tout est permis, sauf… », nous dirons : « **rien** n'est permis, sauf… ». La liste de ce qu'on autorise est courte, et on la connaît.

### Comment le pare-feu décide

Le pare-feu Windows a trois jeux de réglages, appelés **profils**. Lequel s'applique dépend du réseau auquel la carte est raccordée :

- **Domain** : la machine est dans un domaine et voit son contrôleur ;
- **Private** : un réseau de confiance, que l'administrateur a déclaré tel ;
- **Public** : tout le reste, par défaut.

{{step:ch16-profils}}

Notre carte est en `Public`, c'est donc ce profil qui travaille. Mais nous réglerons les **trois** : un serveur qui change de profil parce qu'on l'a changé de prise ne doit pas se retrouver nu.

Quand un paquet arrive, le pare-feu pose trois questions, dans cet ordre :

1. Une règle le **bloque**-t-elle ? Si oui, il est jeté.
2. Une règle l'**autorise**-t-elle ? Si oui, il entre.
3. Aucune règle ne parle de lui ? C'est l'**action par défaut** qui tranche.

L'ordre des règles dans la liste n'a aucune importance, contrairement à ce que vous verrez sur un routeur Cisco : ici, « bloquer » gagne toujours.

::: question
Et les réponses ? Si le serveur interroge un site web, la réponse vient de l'extérieur : sera-t-elle jetée ?
:::

Non. Le pare-feu Windows est un pare-feu **à états** : il se souvient des conversations que le serveur a commencées, et laisse passer les réponses. L'action par défaut ne concerne que les visiteurs qui frappent d'eux-mêmes à la porte.

### Savoir ce qui est déjà autorisé

Avant de fermer, regardons qui a déjà un laissez-passer :

{{step:ch16-regles}}

Vingt-huit règles autorisent quelque chose à entrer. Nous avons écarté de la liste les règles `CoreNet`, « réseau de base » : elles laissent passer ce sans quoi une machine ne fonctionne pas, comme son adresse IP automatique ou les messages d'erreur du réseau. On n'y touche pas.

Les onze autres méritent un regard. Deux familles nous intéressent :

- `WINRM-HTTP…` ouvre le port 5985, dont l'écoute est fermée depuis le chapitre 14. Ce sont des règles sans objet ;
- `FPS…`, *File and Printer Sharing*, sept règles d'un coup. Nous ne les avons pourtant jamais activées !

Retenez cette deuxième famille, elle va nous réserver une surprise.

### D'abord les autorisations, ensuite le verrou

::: warning
Ne fermez **jamais** un pare-feu à distance sans avoir vérifié que votre propre accès est autorisé. L'ordre est toujours le même : on écrit les autorisations, on les relit, **puis** on ferme. Et on garde la console sous la main. Un serveur loué à l'autre bout du pays, dont on vient de fermer la seule porte, c'est une histoire que beaucoup d'administrateurs racontent en baissant la voix.
:::

Reprenons le tableau du chapitre 15 et traduisons chaque ligne « garder, limiter » en règle. Le Bureau à distance est déjà limité aux bureaux depuis le chapitre 12. Pour SSH, une règle existe : il suffit de réduire sa portée. Pour WinRM en HTTPS et pour SMB, on en crée une :

{{step:ch16-preparer}}

Chaque règle répond à trois questions : quel port, depuis où, et pourquoi. Le « pourquoi » est dans `DisplayName` : donnez toujours un nom qu'un collègue comprendra dans deux ans. Le `-Name` court, lui, sert à retrouver la règle ; un préfixe commun, `Arpege-`, permettra de distinguer d'un coup d'œil nos règles de celles de Windows.

### Fermer

Nous y sommes. Une seule commande :

{{step:ch16-bloquer}}

`DefaultInboundAction` est passé à **`Block`** sur les trois profils. Le défaut n°6 est fermé… Vraiment ? Demandons au pirate :

{{step:ch16-pirate}}

Le 135 a disparu : aucune règle n'en parlait, l'action par défaut l'a jeté. Mais **le port 445 est toujours ouvert** ! Quelqu'un lui ouvre la porte.

### La règle que personne n'a écrite

Quand un port reste ouvert malgré un pare-feu fermé, il y a forcément une règle qui l'autorise. Cherchons toutes celles qui parlent du 445 :

{{step:ch16-qui-ouvre}}

Il y a la nôtre, `Arpege-SMB`, limitée aux bureaux et à la sauvegarde. Et il y a `FPS-SMB-In-TCP`, ouverte à tous. D'où vient-elle ? Du jour où quelqu'un a partagé `C:\Compta`. Quand on crée un partage, Windows veut rendre service : il active de lui-même tout le groupe « Partage de fichiers et d'imprimantes », sans restriction d'adresse, et sans prévenir.

C'est la leçon du chapitre. **Une règle d'autorisation trop large annule une règle d'autorisation étroite**, car il suffit d'une seule pour entrer. Nous désactivons le groupe entier ; notre règle, elle, suffit au cabinet :

{{step:ch16-partage-etroit}}

Le pirate revient :

{{step:ch16-pirate-ferme}}

Mille ports, mille silences. Vu d'Internet, c'est comme si le serveur n'existait pas.

### Et ceux qui ont le droit ?

Fermer est facile. Le difficile est de n'avoir fermé qu'aux autres. Sur `PC-ADMIN`, essayons chaque port avec `Test-NetConnection` :

{{step:ch16-admin}}

Le 135 est fermé même pour l'administrateur : il n'en a pas besoin. Les quatre autres répondent. Sur le poste de la comptabilité :

{{step:ch16-compta}}

Les fichiers et le Bureau à distance, oui ; l'administration par WinRM, non. Chacun a ce qu'il lui faut, et rien de plus : c'est le **moindre privilège**, appliqué cette fois au réseau.

### Le ménage

Nos trois règles de blocage des chapitres 12 à 14 ne servent plus. L'action par défaut fait leur travail, et mieux. Il faut les retirer : une règle devenue inutile embrouille le prochain qui lira la liste, et une règle qui bloque l'emporte sur toutes les autres, y compris sur celles que vous écrirez plus tard. Les règles WinRM en HTTP partent avec elles. Puis relisons ce qui reste, port par port :

{{step:ch16-menage}}

Quatre lignes. Voilà, en entier, qui peut entrer sur `SRV-ARPEGE`. Vous pourriez l'afficher au mur. Vérifions que le ménage n'a rien rouvert :

{{step:ch16-pirate-encore}}

### Le ping

Le lendemain, le technicien appelle : « Le serveur est en panne, il ne répond plus au ping ! »

{{step:ch16-ping-muet}}

Le serveur va très bien. Le ping aussi était autorisé par le groupe que nous avons désactivé. Certains administrateurs laissent les choses ainsi, pour rester discrets. C'est un petit gain : un serveur qui répond sur le port 445 n'est pas vraiment caché. En échange, on perd l'outil le plus simple pour diagnostiquer une panne. Le bon compromis est de répondre **aux bureaux** :

{{step:ch16-ping-ouvrir}}

Nous n'avons réactivé qu'**une** règle du groupe, et en réduisant sa portée. Le technicien est rassuré :

{{step:ch16-ping-cabinet}}

Et pour le pirate, rien n'a changé :

{{step:ch16-ping-pirate}}

### Le carnet du portier

Un portier qui refuse du monde sans rien noter ne vous apprend rien. Par défaut, le pare-feu Windows ne note rien. Demandons-lui d'écrire chaque paquet jeté, dans un fichier assez grand (16 Mo au lieu de 4) :

{{step:ch16-journal-activer}}

Le pirate, qui s'obstine, frappe à quelques portes :

{{step:ch16-pirate-frappe}}

Et nous, nous lisons :

{{step:ch16-journal-lire}}

La ligne `#Fields` donne le sens des colonnes : la date, l'heure, l'action (`DROP`, « jeté »), le protocole, l'adresse source, l'adresse de destination, puis les ports source et destination. Tout à droite, `RECEIVE` dit que le paquet arrivait. Un fichier de plusieurs milliers de lignes ne se lit pas à l'œil : on le résume. On découpe chaque ligne en mots, on garde l'adresse source et le port visé, et on compte :

{{step:ch16-journal-compter}}

Une seule adresse, qui essaie tour à tour des ports sans rapport entre eux : c'est la signature d'un **balayage**. Un poste du cabinet qui reviendrait sans cesse sur un même port raconterait une tout autre histoire : celle d'un utilisateur à qui il manque une autorisation.

::: info
Et la sortie ? `DefaultOutboundAction` est resté à `Allow` : le serveur peut appeler qui il veut. Fermer aussi la sortie est une excellente protection, car un logiciel malveillant doit presque toujours appeler son maître. Mais il faut alors connaître chaque destination utile, à commencer par les mises à jour. C'est un chantier à part entière, à entreprendre quand l'entrée est bien tenue.
:::

### Garder une photographie

Nous connaissons aujourd'hui l'état exact du serveur, et nous savons qu'il est bon. Dans six mois, nous ne nous en souviendrons plus. Prenons donc une **photographie** : la liste des ports ouverts et celle des règles actives, rangées dans un dossier réservé aux administrateurs :

{{step:ch16-inventaire}}

La liste des ports sort d'un petit script d'une ligne, `ports.ps1`, que nous relancerons à chaque contrôle. Il écrit le **numéro** de chaque port ordinaire, celui qui est au-dessous de 49152. Pour les autres, les postes RPC du chapitre 15, il écrit le **nom du programme** : `lsass`, `spoolsv`, `wininit`…

::: warning
Pourquoi pas les numéros partout ? Parce que Windows peut redistribuer les postes RPC à chaque redémarrage. Dans notre laboratoire, `lsass` garde toujours le 49664. Sur votre serveur, il pourrait recevoir le 49670 demain : une liste de numéros crierait au loup, alors que rien n'a changé. Le programme, lui, garde son nom.
:::

Cela s'appelle un **état de référence** (*baseline*). Le jour où quelque chose vous semblera louche, il suffira de comparer. Gardez ce jour en tête : il arrive au prochain chapitre.

### À vous de jouer

**1. La règle de trop.** Hier soir, quelqu'un a créé une règle « juste pour dépanner » :

{{step:ch16-exo-depannage}}

Ce matin, le pirate est tout content :

{{step:ch16-exo-pirate}}

Faites comme si vous ne connaissiez pas le nom de cette règle, car dans la vraie vie, vous ne le connaîtrez pas. En partant du **port**, retrouvez-la, dites ce qui cloche, et réglez le problème.

**2. Le balayage qui n'en est pas un.** Dans `pfirewall.log`, vous remarquez une autre adresse que celle du pirate, et elle insiste. Est-ce un second pirate ? Résumez le journal pour les adresses du cabinet, et donnez votre diagnostic. (Ces lignes, c'est la première commande de la correction qui les fabrique, tapée sur le bon poste. Lancez-la, puis revenez lire le journal comme si vous n'aviez rien vu.)

### Correction

**1. La règle de trop.** Nous connaissons le chemin inverse, du port vers la règle :

{{step:ch16-exo-trouver}}

Deux autorisations pour le même port. La nôtre est réservée au cabinet, l'autre a `RemoteAddress : Any` : tout Internet. Et il suffit d'**une** règle qui dit oui. Notre belle règle étroite ne protégeait plus rien, tout en ayant l'air parfaite.

L'erreur classique est de lire la bonne règle, de la trouver correcte, et de chercher la panne ailleurs. On ne vérifie pas une règle, on vérifie **toutes** celles qui parlent du port. La règle de dépannage est partie, et le pirate retrouve son mur :

{{step:ch16-exo-ferme}}

**2. Le balayage qui n'en est pas un.** Il venait de là :

{{step:ch16-exo-compta}}

Et le résumé du journal :

{{step:ch16-exo-journal}}

`PC-COMPTA`, trois fois le **même** port, le 5986. Un pirate essaie des portes au hasard ; celui-ci revient toujours devant la même. C'est un utilisateur, ou un programme, qui croit avoir le droit d'administrer le serveur à distance. On ne bloque pas le poste : on va voir Marie, et on lui demande gentiment qui a travaillé sur son ordinateur ce matin.

Et surtout, on n'ouvre pas le port pour faire cesser le bruit. Le 5986 est réservé à `PC-ADMIN`, et il l'est pour une bonne raison.

::: summary
- **Tout interdire, puis autoriser le nécessaire** : `Set-NetFirewallProfile -DefaultInboundAction Block`, sur les **trois** profils.
- L'ordre de décision : une règle qui bloque, puis une règle qui autorise, puis l'action par défaut. Les réponses aux conversations commencées par le serveur passent toujours.
- On écrit les autorisations **avant** de fermer, et on garde un accès à la console.
- Une autorisation large annule une autorisation étroite. Créer un partage active le groupe **File and Printer Sharing** pour tout le monde : désactivez-le et écrivez votre propre règle.
- `Get-NetFirewallPortFilter` et `Get-NetFirewallAddressFilter` donnent le port et la portée d'une règle ; le chemin inverse, du port vers la règle, retrouve qui ouvre une porte.
- On retire les règles temporaires dès qu'elles ne servent plus.
- `-LogBlocked True` note les paquets jetés dans `pfirewall.log` ; groupés par source et par port, ils révèlent un balayage.
- On garde un **état de référence** des ports et des règles.
:::
