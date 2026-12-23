## Repousser les attaques, reconnaître les applications

Deux questions restent ouvertes à Clairval. Notre serveur de rendez-vous est publié sur Internet, où des robots essaient jour et nuit toutes les failles connues : la politique laisse passer le port 80, donc l'attaque aussi. Et du côté des agents, comment empêcher un petit malin de contourner nos règles en faisant passer un tunnel par un port autorisé ?

Deux profils répondent à ces questions : l'**IPS** et le **contrôle des applications**.

### L'IPS : reconnaître un geste d'attaque

L'**IPS** (*Intrusion Prevention System*, prévention d'intrusion) compare le trafic à un catalogue de **signatures**. Une signature décrit un geste suspect, comme un portrait-robot décrit un malfaiteur.

Prenons un grand classique, la **traversée de répertoires**. Un site qui affiche des documents reçoit une demande comme `lire?fichier=brochure.pdf`. Un attaquant essaie alors `lire?fichier=../../etc/passwd`, en espérant que le serveur, mal programmé, remonte l'arborescence et lui livre la liste de ses comptes. Aucun visiteur honnête n'écrit `/etc/passwd` dans une adresse. Voilà un excellent signe distinctif !

Un vrai boîtier reçoit de FortiGuard des milliers de signatures. Notre laboratoire n'a pas d'abonnement, et c'est tant mieux : nous allons **écrire la nôtre**.

{{step:ch24-signature}}

Décortiquons ce charabia, qui se lit très bien une fois découpé :

- `--name` : le nom qui apparaîtra dans les journaux ;
- `--protocol tcp`, `--service HTTP` : où chercher ;
- `--flow from_client` : seulement dans ce qu'envoie le client ;
- `--pattern "/etc/passwd"` et `--context uri` : le motif, et l'endroit où il doit se trouver, l'adresse demandée ;
- `--no_case` : sans tenir compte des majuscules ;
- `--severity high` : la gravité.

Ces signatures sont rassemblées dans un **capteur** (*sensor*), qui dit lesquelles surveiller et quoi faire :

{{step:ch24-capteur}}

Plutôt que de nommer les signatures une à une, le capteur en désigne une famille : toutes celles de gravité haute ou critique. Notre signature en fait partie ; celles que FortiGuard ajouterait demain en feraient partie aussi. On attache le capteur à la politique qui publie les serveurs :

{{step:ch24-politique-ips}}

Passons du côté obscur, et attaquons depuis Internet :

{{step:ch24-attaque}}

Le silence complet : la requête a été jetée au milieu de la conversation. Aucune page d'explication, cette fois : on n'en doit pas à un attaquant. Le site répond-il toujours aux gens bien élevés ?

{{step:ch24-temoin}}

Oui. Et le journal garde la trace de la tentative :

{{step:ch24-journal-ips}}

L'adresse de l'attaquant, la cible, le nom de l'attaque, sa gravité, et surtout `action="dropped"` : elle a été **arrêtée**. Avec `detected`, elle aurait seulement été remarquée.

::: warning
Une signature trop large est pire que l'absence de signature. Si nous avions cherché seulement `passwd`, un formulaire de changement de mot de passe aurait pu être bloqué. La méthode sage : on installe un nouveau capteur avec `set action pass`, on lit les journaux pendant quelques jours, on corrige les **faux positifs**, et alors seulement on passe à `block`.
:::

### Le port ne dit pas tout

Du côté des agents, la politique 1 laisse sortir **tous** les services. Un collègue bricoleur a chez lui un serveur SSH. Il sait qu'une entreprise surveille le port 22 ; il a donc mis son serveur à l'écoute sur le port **8443**, qui ressemble à du web :

{{step:ch24-ssh-cache}}

Depuis le guichet :

{{step:ch24-ssh-passe}}

`SSH-2.0-OpenSSH` : le serveur se présente. À partir de là, il suffit d'un tunnel SSH pour faire sortir n'importe quoi de l'agence, bien à l'abri dans un canal chiffré.

::: question
Un filtre par port ne verra jamais cela. Mais alors, comment faire ?
:::

En regardant non plus le port, mais la **manière de parler**. Une conversation SSH commence toujours par cette petite phrase, quel que soit le port. Le contrôle des applications la reconnaît, comme on reconnaît un accent. Chaque application a un numéro dans le catalogue de Fortinet ; SSH porte le `16060`.

{{step:ch24-applications}}

Essayons les deux portes :

{{step:ch24-ssh-bloque}}

Plus de présentation, ni sur le port 22, ni sur le port 8443. Le web fonctionne-t-il toujours ?

{{step:ch24-web-temoin}}

Bien sûr. Voyons ce que disent les journaux :

{{step:ch24-journal-app}}

La seconde ligne est la plus parlante : `dstport=8443`, `service="tcp/8443"`, un port sans nom… et pourtant `app="SSH"`. Le port avait menti, l'application a été reconnue.

::: info
Le contrôle des applications sert aussi à **observer** avant d'interdire. Avec `set action pass`, il se contente de noter ce qui passe : on découvre souvent, dans les premiers jours, des usages que personne ne soupçonnait.
:::

### Fermer la porte, aussi

Un bon profil n'excuse pas une politique trop large. Nos agents ont-ils vraiment besoin de *tous* les services vers Internet ? Non : du web. Resserrons :

{{step:ch24-services}}

Désormais, le port 8443 est refusé avant même d'être inspecté, et le contrôle des applications surveille ce qui se cacherait dans les ports 80 et 443. Deux barrières valent mieux qu'une : c'est la **défense en profondeur**.

Prenez un instant pour relire cette politique. Elle dit : les membres des trois groupes, depuis la zone des agents, vers Internet, en web seulement, avec une adresse de sortie dédiée, déchiffrés sauf exemption, passés à l'antivirus et au contrôle des applications, le tout journalisé. Au chapitre 7, elle tenait en quatre mots.

### Quel profil pour quelle politique ?

On ne met pas tous les profils partout : chacun coûte du temps de calcul, et certains n'ont aucun sens dans un sens donné.

| Politique | IPS | Antivirus | Applications | Filtrage web | Inspection SSL |
|-----------|-----|-----------|--------------|--------------|----------------|
| Internet vers un serveur publié | **oui**, signatures serveur | si le site reçoit des fichiers | non | non | avec le certificat **du serveur** |
| Agents vers Internet | signatures client | **oui** | **oui** | **oui** | profonde, avec exemptions |
| Visiteurs vers Internet | signatures client | oui, en HTTP | oui | oui | certificat seulement |
| Entre VLAN internes | **oui** | selon le cas | non | non | non |

::: audit
Pour chaque politique ouverte depuis ou vers Internet, l'auditeur se pose trois questions : quels profils sont attachés ? **Bloquent**-ils ou se contentent-ils d'observer ? Leurs signatures sont-elles à jour ? Un capteur en `pass` depuis deux ans n'est pas une protection, c'est un oubli.
:::

À ce stade, le laboratoire est dans l'état du point de contrôle `15-clairval-inspection.json`.

### Exercices

1. Écrivez une signature qui bloque les requêtes contenant `/wp-admin` : nos serveurs n'utilisent pas WordPress, seuls des robots demandent cette adresse.
2. Le capteur IPS est attaché à la politique 10. Si l'attaque arrivait en HTTPS, serait-elle vue ? Que faudrait-il ?
3. La direction veut *savoir* si des agents utilisent FTP, sans l'interdire. Que configurez-vous ?

::: summary
- L'**IPS** compare le trafic à des **signatures** ; un **capteur** choisit lesquelles et décide de l'action. On observe d'abord, on bloque ensuite.
- On peut écrire ses propres signatures (`config ips custom`) : utile pour une application maison, ou sans abonnement.
- Le **contrôle des applications** reconnaît un protocole à sa manière de parler, même sur un port inattendu.
- Un profil complète une politique, il ne remplace pas une politique **étroite** : c'est la défense en profondeur.
:::
