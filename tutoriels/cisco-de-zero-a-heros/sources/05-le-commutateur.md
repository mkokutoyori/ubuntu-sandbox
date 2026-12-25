## Le commutateur, ce facteur discret

Nour vous arrête dans le couloir. « Dites, quand je clique sur la caisse, comment le câble sait-il que c'est pour le serveur et pas pour madame Montreuil ? »

Le câble ne sait rien. Mais le commutateur, lui, tient un carnet.

### Deux adresses pour une machine

Nous connaissons l'adresse IP. Chaque carte réseau en porte une seconde, gravée en usine : l'adresse **MAC**. Six octets, écrits en hexadécimal, comme `02:00:00:00:00:88`.

::: question
Pourquoi deux adresses ? Une seule ne suffisait pas ?
:::

Pensez au courrier. L'adresse IP est l'adresse postale : elle dit où vous habitez, elle change si vous déménagez, et elle sert à traverser le pays. L'adresse MAC est votre visage : elle ne change pas quand vous déménagez, et elle ne sert qu'à vous reconnaître *une fois dans la même pièce*.

Un commutateur ne s'intéresse qu'aux visages. Il ne lit jamais les adresses IP des paquets qu'il transporte. Il transporte des **trames**, des enveloppes qui portent deux adresses MAC : celle du destinataire et celle de l'expéditeur.

### Le carnet

{{step:ch05-table}}

Voici la **table MAC** de `SW-COEUR`. Chaque ligne dit : « ce visage, je l'ai vu arriver par cette prise ».

::: info
Cisco écrit les adresses MAC par paquets de quatre chiffres séparés par des points, `0200.0000.0088`, là où Linux écrit `02:00:00:00:00:88`. C'est la même adresse : il suffit de déplacer les séparateurs.
:::

::: question
Qui a rempli ce carnet ?
:::

Personne. Le commutateur l'a rempli tout seul, en regardant passer les gens. Effaçons-le pour le prendre sur le fait :

{{step:ch05-vider}}

Depuis `PC-RESEAU`, envoyons un unique `ping` au serveur, et regardons au passage le visage que votre poste lui connaît :

{{step:ch05-parler}}

Retour sur le commutateur :

{{step:ch05-apprise}}

Deux lignes. L'adresse en `0084` est votre poste, vu à travers `SW-ATELIER`, par la prise 23. L'autre est le serveur, sur la prise 1. Déroulons le film au ralenti :

<figure><img src="figures/apprentissage.svg" alt="Comment un commutateur apprend : il inonde, note l'expéditeur, puis livre"/><figcaption>Apprendre en regardant l'expéditeur, livrer en regardant le destinataire</figcaption></figure>

1. Votre poste veut parler à `192.168.1.20`, mais il ne connaît pas son visage. Il crie donc dans la pièce : « Qui est `192.168.1.20` ? » C'est une question du protocole **ARP**, envoyée à tout le monde (en **diffusion**).
2. `SW-COEUR` reçoit ce cri par la prise 23. Il regarde l'**expéditeur** et note : « ce visage est derrière la prise 23 ». Puis, comme c'est pour tout le monde, il recopie la trame sur toutes les autres prises.
3. Le serveur se reconnaît et répond : « C'est moi, voici mon visage. » `SW-COEUR` note : « ce visage est derrière la prise 1 ».
4. La réponse est adressée à votre poste. Le commutateur consulte son carnet, et la livre **par la prise 23, et par elle seule**.

À partir de là, votre conversation avec le serveur ne passe plus que par deux prises. Voilà la réponse à la question de Nour.

::: remember
Un commutateur **apprend** en lisant l'expéditeur, et **livre** en lisant le destinataire. Quand il ne connaît pas le destinataire, il envoie partout : cela s'appelle **inonder** (*flooding*).
:::

::: warning
« Quand il ne sait pas, il envoie partout. » Relisez cette phrase avec un esprit mal tourné. Le carnet a un nombre de pages limité. Que se passe-t-il si quelqu'un le remplit de faux visages, jusqu'à ce qu'il n'y ait plus de place pour les vrais ? Rendez-vous au chapitre 28.
:::

Les lignes sont marquées `DYNAMIC` : elles s'effacent d'elles-mêmes au bout de cinq minutes de silence. Un poste débranché puis rebranché ailleurs est donc retrouvé dès qu'il ouvre la bouche.

### La chasse au poste

Ce carnet est l'outil quotidien de l'administrateur. La question « où est branchée cette machine ? » revient toutes les semaines. Essayons avec le poste de Nour, dont nous connaissons l'adresse IP, `192.168.1.30`.

Première étape : son visage.

{{step:ch05-chasse-mac}}

Deuxième étape : le demander au cœur du réseau.

{{step:ch05-chasse-coeur}}

Prise 21. Or, nous savons par CDP que `Fa0/21` mène à `SW-ACCUEIL`. Ce n'est donc pas sa prise : c'est la direction à suivre. On passe au commutateur suivant et on repose la question :

{{step:ch05-chasse-accueil}}

`Fa0/1` de `SW-ACCUEIL`. Comme aucun autre commutateur ne se trouve derrière cette prise, la piste s'arrête là : c'est bien le bout du câble de Nour. En deux commandes, sans se lever.

### Étiqueter

Tant que nous y sommes, notons ce que nous savons, là où tout le monde le trouvera :

{{step:ch05-descriptions}}

{{step:ch05-descriptions-lecture}}

La colonne `Name` reprend vos descriptions (abrégées, la place est comptée). Une étiquette collée sur la prise tombe ; un plan sur un tableur se périme ; une `description` voyage avec la configuration.

### Donner une adresse au commutateur

Un commutateur n'a pas besoin d'adresse IP pour travailler : nous venons de le voir, il ne les lit pas. Mais **vous**, vous aurez besoin de lui en donner une, pour l'administrer sans descendre au local technique.

Sur quelle prise la poser ? Sur aucune. Un commutateur a une interface virtuelle, une sorte de prise intérieure à laquelle il est lui-même branché :

{{step:ch05-adresse}}

{{step:ch05-adresse-ping}}

`interface vlan 1` est cette prise intérieure, dans la rue numéro 1, celle de tout le monde pour l'instant. On l'appelle une **SVI** (*Switched Virtual Interface*), et nous lui donnerons au chapitre 12 un rôle bien plus important.

### Exercice

Depuis `SRV-MUSEE`, retrouvez à quelle prise de quel commutateur est branché le poste d'Adèle, `192.168.1.40`. Faites-le uniquement avec des commandes, sans regarder la figure.

::: info
**Correction.** Le visage d'abord, depuis le serveur :

{{step:ch05-ex-mac}}

Puis la direction, et enfin la prise :

{{step:ch05-ex-coeur}}

{{step:ch05-ex-atelier}}

`Fa0/1` de `SW-ATELIER`, et la description que nous y avons posée le confirme : « Bureau de la directrice ».

Un détail. Si vous aviez envoyé le `ping` depuis *votre* poste au lieu du serveur, `SW-COEUR` aurait pu ne rien savoir du poste d'Adèle : vous êtes tous deux branchés sur `SW-ATELIER`, et sa réponse ne serait pas passée par le cœur. **Un commutateur ne connaît que ceux qui passent devant lui.**
:::

### En résumé

- L'adresse **MAC** identifie une carte réseau sur place ; l'adresse **IP** la situe dans le monde. **ARP** fait le lien entre les deux.
- La table MAC se remplit toute seule en regardant les **expéditeurs** ; elle sert à livrer aux **destinataires**.
- Destinataire inconnu, ou diffusion : la trame part par toutes les prises.
- `show mac address-table address …`, de commutateur en commutateur, retrouve n'importe quelle machine.
- L'adresse d'un commutateur se pose sur une interface virtuelle, `interface vlan …`, et ne sert qu'à l'administrer.
