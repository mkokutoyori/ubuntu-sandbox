## Verrouiller le Bureau à distance

Au chapitre précédent, le technicien et Marie ont appris à travailler sur le serveur à distance. Le problème, c'est que nous n'avons rien fait pour empêcher les autres d'essayer. Dans ce chapitre, nous allons nous asseoir un moment à la place du pirate, regarder ce qu'il voit et ce qu'il peut tenter, puis lui fermer la porte.

Nous poserons trois verrous : la vérification de l'identité **avant** l'ouverture de l'écran (NLA), le pare-feu et la fermeture automatique des sessions oubliées. Nous mettrons aussi à l'épreuve le verrouillage des comptes du chapitre 6, et nous démasquerons un faux verrou que l'on rencontre pourtant partout.

### Ce que voit le pirate

Nous sommes sur `PC-PIRATE`, de l'autre côté du routeur. Au chapitre 1, `nmap` nous avait dit quels ports étaient ouverts. Avec l'option `-sV` (*service version*), il va plus loin : il envoie à chaque port quelques octets choisis et reconnaît le programme à sa réponse.

{{step:ch12-reconnaissance}}

La première réponse est amusante : « l'hôte semble éteint ». Avant de frapper aux portes, `nmap` vérifie qu'il y a quelqu'un, en essayant les ports 80 et 443. Ici, personne ne lui répond, pas même pour dire non.

::: info
Une machine ordinaire répond « c'est fermé » quand on frappe à un port que rien n'écoute. Le pare-feu Windows, lui, garde le silence : c'est son **mode furtif** (*stealth mode*), actif d'origine. Il ne dit rien de plus que nécessaire. `nmap` ne peut donc pas distinguer un port sans programme d'un port bloqué, et il les range tous les deux sous le mot `filtered`.
:::

Le silence ne cache pourtant que ce qui est fermé. L'option `-Pn` dit à `nmap` : « ne vérifie pas qu'il y a quelqu'un, frappe quand même ». Et le port 3389, lui, est ouvert : il répond.

Le pirate sait maintenant qu'un Bureau à distance l'attend, sur une machine Windows. Il n'a pas eu besoin de mot de passe pour l'apprendre.

### Le faux verrou : changer de port

::: question
Et si on déplaçait le Bureau à distance sur un autre port ? Le pirate cherche sur 3389, il ne trouverait rien !
:::

C'est un conseil très répandu. Essayons-le. Le port se règle dans la valeur `PortNumber` que nous avons vue au chapitre précédent ; il faut aussi l'ouvrir dans la règle de pare-feu, puis relancer le service pour qu'il en tienne compte :

{{step:ch12-changer-port}}

`Get-NetFirewallPortFilter` lit la partie « ports » d'une règle, et `Set-NetFirewallPortFilter` la modifie. Le serveur écoute désormais sur le port 13389, et plus rien ne répond sur 3389. Retournons chez le pirate, qui balaie un peu plus large :

{{step:ch12-port-trouve}}

Trouvé, et reconnu : `nmap` identifie le service à sa **réponse**, pas à son numéro de port. Les 1001 autres ports se sont tus, et cela n'a rien changé : il suffit qu'un seul parle. Balayer les 65 535 ports d'une machine demande de la patience, pas du talent. Changer de port vous débarrasse des robots les plus paresseux, donc d'un peu de bruit dans les journaux, mais ce n'est **pas une protection**. Et cela a un prix : tous vos utilisateurs doivent maintenant taper `mstsc /v:192.168.20.10:13389`.

Remettons le port d'origine :

{{step:ch12-port-remis}}

::: warning
`Restart-Service TermService` coupe toutes les sessions du Bureau à distance. Si vous êtes vous-même connecté par ce moyen, vous sciez la branche sur laquelle vous êtes assis. Une erreur dans le port ou dans le pare-feu, et vous ne pourrez plus revenir. Ce réglage se fait depuis la console, ou avec un second accès ouvert.
:::

### Premier verrou : l'authentification au niveau du réseau

Aux débuts de RDP, le serveur ouvrait d'abord l'écran de connexion, puis demandait le mot de passe. N'importe qui, sans aucun compte, faisait donc travailler le serveur et disposait de tout un écran à attaquer. En 2019, la faille **BlueKeep** permettait ainsi de prendre le contrôle d'anciennes versions de Windows sans connaître un seul mot de passe.

La réponse s'appelle **NLA** (*Network Level Authentication*, « authentification au niveau du réseau »). Avec elle, le client doit prouver son identité **avant** que le serveur ne crée la moindre session. Pas d'identité valable, pas d'écran. Vérifions notre serveur :

{{step:ch12-nla}}

`UserAuthentication` vaut **1** : NLA est exigée. C'est la valeur par défaut depuis Windows Server 2012, et il ne faut pas y toucher. `SecurityLayer` vaut 1 : le client et le serveur négocient la meilleure protection disponible, et NLA impose de toute façon le chiffrement TLS.

::: info
Vous croiserez sur Internet le conseil de désactiver NLA quand un vieux client refuse de se connecter. C'est retirer le verrou parce que la clé est usée. Mettez le client à jour.
:::

Que se passe-t-il pour un client qui refuse NLA ? Sous Linux, le client du Bureau à distance s'appelle `xfreerdp`. Il prend le serveur dans `/v:`, l'utilisateur dans `/u:` et le mot de passe dans `/p:` ; `/cert:ignore` lui dit de ne pas vérifier le certificat du serveur, et `/sec:tls` de se passer de NLA :

{{step:ch12-sans-nla}}

`HYBRID_REQUIRED_BY_SERVER` : le serveur exige NLA (son nom technique est « sécurité hybride »), et raccroche. Aucun mot de passe n'a été échangé, aucune session n'a été créée.

### Deviner le mot de passe

Le pirate accepte donc NLA. Il connaît un nom de compte, `adm-tech`, et essaie le vieux mot de passe commun du cabinet. L'option `+auth-only` demande à `xfreerdp` de vérifier l'identité sans ouvrir l'écran, ce qui est exactement ce qu'il lui faut :

{{step:ch12-un-essai}}

Refusé : `STATUS_LOGON_FAILURE`. Le chapitre 6 a servi à quelque chose. Et comme toujours, le serveur a noté :

{{step:ch12-4625}}

Comparez avec le 4625 de Marie, au chapitre précédent. Le type d'ouverture est **3** (réseau) et non 10 (Bureau à distance) : c'est l'effet de NLA. L'identité est vérifiée d'abord par le réseau, et la tentative est morte avant qu'il ne soit question d'un bureau.

::: warning
C'est un piège classique : si vous cherchez les attaques contre le Bureau à distance en ne regardant que les 4625 de type 10, vous ne verrez **aucune** des tentatives arrêtées par NLA. Il faut chercher aussi le type 3, et lire l'adresse source.
:::

`Workstation Name` est le nom que le client **déclare** : il peut mentir. `Source Network Address`, elle, est l'adresse de la connexion ; c'est à elle qu'il faut se fier.

Un pirate ne tape pas les mots de passe un par un. Il écrit une boucle qui les prend dans une liste ; `grep` et `head` ne gardent que le verdict de chaque essai. Supposons même que le **vrai** mot de passe soit dans sa liste, à la fin :

{{step:ch12-force-brute}}

Quatre échecs, puis `ERRCONNECT_ACCOUNT_LOCKED_OUT` : le compte est verrouillé. Même la dernière ligne, qui était pourtant la bonne, est refusée. C'est la stratégie du chapitre 6 qui a joué, cinq échecs en comptant celui de tout à l'heure :

{{step:ch12-verrouille}}

### Le revers du verrouillage

Pendant ce temps, le technicien arrive au bureau :

{{step:ch12-technicien-bloque}}

Il n'a rien fait, et il ne peut plus travailler. Le pirate n'est pas entré, mais il a obtenu autre chose : il peut empêcher le technicien d'administrer le serveur, en recommençant tous les quarts d'heure. C'est un **déni de service**.

Débloquons le compte depuis la console :

{{step:ch12-deverrouiller}}

Le verrouillage est utile, mais il ne règle pas le vrai problème : quelqu'un, sur Internet, a pu frapper à cette porte. Pourquoi peut-il seulement l'atteindre ?

### Deuxième verrou : le pare-feu

Regardons la règle de pare-feu du Bureau à distance, et surtout **pour qui** elle est ouverte. `Get-NetFirewallAddressFilter` lit la partie « adresses » d'une règle :

{{step:ch12-portee}}

`RemoteAddress : Any` : le monde entier. Or, au cabinet, seuls les postes du réseau `192.168.10.0/24` ont besoin du Bureau à distance. C'est ce qu'on appelle la **portée** (*scope*) d'une règle. Réduisons-la :

{{step:ch12-restreindre}}

Et vérifions, toujours, du point de vue de l'attaquant :

{{step:ch12-toujours-ouvert}}

::: question
Toujours ouvert ? Pourtant la règle ne parle plus que de notre réseau !
:::

Rappelez-vous le chapitre 4 : notre pare-feu a pour politique entrante par défaut **`Allow`**. Notre règle dit « j'autorise les postes du cabinet ». Elle ne dit rien des autres, et pour ceux dont aucune règle ne parle, c'est la politique par défaut qui tranche : elle laisse passer. Une règle d'autorisation ne ferme rien ; elle ouvre.

La bonne solution est de passer la politique par défaut à `Block`. C'est un gros changement, qui touche tous les services du serveur ; le chapitre 16 lui est consacré. En attendant, ajoutons une règle qui **bloque** le Bureau à distance pour toutes les adresses situées avant et après notre réseau :

{{step:ch12-bloquer}}

Dans le pare-feu Windows, une règle qui bloque l'emporte sur une règle qui autorise, quel que soit leur ordre. Il fallait donc bien laisser `192.168.10.0` à `192.168.10.255` en dehors des deux plages. Le pirate revient :

{{step:ch12-pirate-dehors}}

`filtered` : cette fois, le port 3389 se tait comme les autres. Le pirate n'atteint plus le service, donc il ne peut plus ni deviner un mot de passe, ni verrouiller un compte, ni exploiter une faille de RDP. Et le technicien, lui, entre toujours :

{{step:ch12-technicien-dedans}}

::: info
Et le technicien en déplacement ? Il ne doit **pas** être une raison de rouvrir le port à Internet. La bonne réponse est un **VPN** : il se connecte d'abord au réseau du cabinet par un tunnel chiffré, puis utilise le Bureau à distance comme s'il était sur place.
:::

### Troisième verrou : les sessions oubliées

Il nous reste un problème du chapitre précédent : les sessions que personne ne ferme. Windows peut s'en charger, avec des limites de durée placées dans la clé des **stratégies** du Bureau à distance. Elles s'expriment en **millisecondes** :

{{step:ch12-limites}}

| Valeur | Ce qu'elle limite | Notre réglage |
|--------|-------------------|---------------|
| `MaxIdleTime` | une session active où l'on ne tape plus rien ; elle est **déconnectée** | 30 minutes |
| `MaxDisconnectionTime` | une session déconnectée ; elle est **fermée** | 1 heure |

La session console n'est pas concernée, et la limite ne s'applique qu'aux sessions ouvertes **après** le réglage. Marie se connecte, puis part en réunion sans rien fermer :

{{step:ch12-marie-travaille}}

Une demi-heure passe :

{{step:ch12-marie-inactive}}

La session de Marie est `Disc` : le serveur l'a déconnectée. Son travail est encore là si elle revient. Elle ne revient pas ; une heure plus tard :

{{step:ch12-marie-fermee}}

Plus de session, plus de jeton vivant. Quand Marie revient à son poste, son premier `hostname` part dans une fenêtre morte, qui se ferme ; le second répond depuis son propre poste :

{{step:ch12-marie-chez-elle}}

::: info
Sur un vrai Windows, un message prévient l'utilisateur deux minutes avant la déconnexion. Le simulateur, qui n'a pas de fenêtre graphique, ne l'affiche pas. Et attention : fermer une session **ferme ses programmes**, donc perd ce qui n'était pas enregistré. Choisissez des durées que vos utilisateurs peuvent accepter, et prévenez-les.
:::

### À vous de jouer

**Qui a le dernier mot ?** Notre règle autorise tout le réseau des bureaux à ouvrir le Bureau à distance. Ajoutons-en une seconde, qui bloque le 3389 pour `PC-COMPTA` seulement. Marie est donc concernée par **deux** règles qui se contredisent. Entre-t-elle ? Et le technicien, sur `PC-ADMIN` ? Écrivez vos deux réponses, puis essayez.

### Correction

**Qui a le dernier mot ?** La règle à ajouter :

{{step:ch12-exo-regle}}

Marie essaie :

{{step:ch12-exo-compta}}

Refusée. Quand deux règles se contredisent, `Block` l'emporte sur `Allow`, toujours. Peu importe laquelle a été écrite la première, ou laquelle est la plus précise. Le technicien, lui, n'est visé que par l'autorisation :

{{step:ch12-exo-admin}}

Si vous aviez parié sur « la première règle gagne », vous venez sans doute du monde des routeurs, où c'est vrai. Patience : nous les retrouverons au chapitre 23, et il faudra raisonner dans l'autre sens.

Marie a besoin de son Bureau à distance. Retirons donc la règle :

{{step:ch12-exo-retirer}}

`Remove-NetFirewallRule`, et non `Disable` : une règle d'essai désactivée finit toujours par être réactivée, un soir, par quelqu'un qui ne sait pas ce qu'elle faisait là.

::: summary
- `nmap -sV` reconnaît un service à sa réponse : **changer de port** réduit le bruit, pas le risque.
- **NLA** (`UserAuthentication` à **1**) vérifie l'identité **avant** de créer une session ; on ne la désactive pas. Ses échecs sont des **4625 de type 3**, pas de type 10.
- Le **verrouillage** des comptes arrête la force brute, mais permet à un attaquant de bloquer un compte à distance : il faut aussi lui interdire l'accès au port.
- `Get-NetFirewallAddressFilter` et `Set-NetFirewallAddressFilter` lisent et règlent la **portée** d'une règle. Une règle `Allow` restreinte ne protège que si la politique par défaut est `Block` ; sinon, il faut une règle `Block`, qui l'emporte toujours.
- Le Bureau à distance ne s'ouvre **jamais** directement à Internet : on passe par un **VPN**.
- `MaxIdleTime` et `MaxDisconnectionTime`, en millisecondes, déconnectent puis ferment les sessions oubliées.
:::
