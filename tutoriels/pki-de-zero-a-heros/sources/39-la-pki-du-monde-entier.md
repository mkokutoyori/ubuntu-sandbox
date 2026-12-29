## La PKI du monde entier

Votre PKI a une racine, dans une cave, et quatre témoins. Celle d'Internet en a plus d'une centaine, réparties sur la planète, et **chacune a le droit de signer pour n'importe quel nom**.

Relisez cette phrase. Une autorité dont vous n'avez jamais entendu parler, à l'autre bout du monde, peut fabriquer un certificat pour votre banque. Votre navigateur l'acceptera sans broncher.

Comment ce système tient-il debout ? Par des règles, par une surveillance de tous par tous, et par la peur d'être exclu.

### Qui décide ?

Pas un gouvernement. Les vrais juges sont ceux qui livrent les magasins d'ancres : Mozilla, Google, Apple et Microsoft. Être dans le magasin, c'est exister. En être retiré, c'est fermer boutique.

Autorités et navigateurs se retrouvent dans une assemblée, le **CA/Browser Forum**, qui écrit les règles communes, les *Baseline Requirements*. Quelques-unes, que vous êtes désormais capable de lire :

- le numéro de série contient au moins 64 bits tirés au hasard. Vous savez pourquoi : pour que personne ne puisse prévoir ce qui sera signé ;
- la clé d'une autorité vit dans un matériel certifié ;
- un certificat dont la clé a fui est révoqué **sous vingt-quatre heures**, et sous cinq jours pour des fautes moins graves ;
- chaque année, un auditeur extérieur vient vérifier.

### Des certificats de plus en plus courts

Regardez cette règle évoluer :

| À partir du | Durée maximale d'un certificat de serveur |
|---|---|
| 1er septembre 2020 | 398 jours |
| 15 mars 2026 | 200 jours |
| 15 mars 2027 | 100 jours |
| 15 mars 2029 | 47 jours |

::: question
Pourquoi cet acharnement ?
:::

Parce que la révocation marche mal, vous l'avez constaté de vos yeux au chapitre 24. Si personne ne lit les listes, la seule fin fiable d'un certificat est sa date. Alors on rapproche la date.

La conséquence tient en une phrase : **le renouvellement à la main est mort**. En 2029, il faudrait s'y coller huit fois par an et par serveur. Le chapitre 37 n'était pas un luxe.

### Le grand registre

Reste le problème de départ : comment savoir qu'une autorité lointaine a signé pour votre nom ? Vous ne pouvez pas empêcher la faute. Mais vous pouvez exiger qu'elle soit **visible**.

C'est l'idée de la transparence des certificats, **CT** pour *Certificate Transparency*. Avant de livrer un certificat, l'autorité le dépose dans des registres publics, où l'on ne peut qu'ajouter. En échange, le registre remet un reçu, le **SCT**, glissé dans le certificat. Pas de reçu ? Les principaux navigateurs refusent la connexion.

Chacun peut donc fouiller ces registres, et chercher son propre nom. Faisons-le dans le nôtre :

{{step:ch39-chercher}}

Si, dans la vraie vie, vous trouvez une ligne que vous n'avez pas demandée, vous avez attrapé un faussaire ou un collègue pressé. Dans les deux cas, vous vouliez le savoir. Des sites comme crt.sh offrent cette recherche, et des services vous préviennent par courriel.

::: warning
La médaille a son revers : ces registres sont publics **pour tout le monde**. Le Faussaire y lit la liste de vos serveurs. D'où le conseil du chapitre 9 : un nom de machine ne doit pas trahir un secret.
:::

### Un registre qui ne peut pas mentir

::: question
Et si c'est le registre qui triche ? S'il efface une ligne gênante ?
:::

La réponse est l'une des plus jolies constructions de l'informatique, et vous avez déjà tous les outils pour la bâtir. Il ne faut que des empreintes.

Prenons quatre certificats. On calcule l'empreinte de chacun, puis on marie les empreintes deux par deux, jusqu'à n'en avoir plus qu'une. C'est un **arbre de Merkle**.

<figure><img src="figures/merkle.svg" alt="Quatre certificats, A, B, C et D. Les empreintes de A et B donnent AB, celles de C et D donnent CD, et AB avec CD donne la tête de l'arbre."/><figcaption>Une seule empreinte, tout en haut, résume l'arbre entier.</figcaption></figure>

Le registre fait précéder les feuilles d'un octet zéro et les nœuds d'un octet un, pour que l'on ne puisse pas confondre les deux. Faisons comme lui :

{{step:ch39-feuilles}}

{{step:ch39-tete}}

Cette **tête**, le registre la signe et la publie. Tout le monde la note.

**Premier miracle : prouver une présence.** La cliente a le certificat de la boutique. Est-il dans le registre ? Inutile de lui envoyer les quatre certificats. Deux empreintes suffisent :

{{step:ch39-preuve}}

Pour quatre certificats, le gain est maigre. Pour un milliard, il faut **trente** empreintes au lieu d'un milliard. Chaque étage double la taille du registre et n'ajoute qu'une ligne à la preuve.

**Deuxième miracle : interdire l'oubli.** Remplaçons un seul certificat, en bas, dans un coin :

{{step:ch39-tricher}}

La tête n'est plus la même, et tout le monde avait noté l'ancienne. Le registre peut mentir une fois. Il ne peut pas mentir **sans que cela se voie**.

::: remember
Une PKI demande : « qui affirme cela ? » La transparence ajoute : « et devant quels témoins ? »
:::

### Dire d'avance qui a le droit

Une précaution gratuite, à prendre dans le DNS. L'enregistrement **CAA** déclare quelles autorités ont le droit de signer pour votre domaine :

```
combelune.example.   IN  CAA  0 issue "autorite-choisie.example"
combelune.example.   IN  CAA  0 issuewild ";"
combelune.example.   IN  CAA  0 iodef "mailto:ines@combelune.example"
```

La première ligne nomme l'autorité permise. La deuxième interdit tous les jokers. La troisième dit à qui signaler un refus. Toutes les autorités publiques sont tenues de lire cet enregistrement **avant** de signer, depuis septembre 2017.

Il n'arrête pas une autorité malhonnête. Il arrête une autorité honnête que l'on essaie de tromper, et c'est le cas le plus fréquent.

::: info
Le navigateur, lui, ne lit **jamais** le CAA. Ce n'est pas pour lui : l'enregistrement d'aujourd'hui ne dit rien d'un certificat signé il y a trois mois, sous une autre règle.
:::

### DV, OV, EV

| Type | L'autorité a vérifié | Combien de temps |
|---|---|---|
| **DV** | que vous tenez le nom | quelques secondes, un robot |
| **OV** | en plus, que l'organisation existe | un ou plusieurs jours |
| **EV** | en plus, son existence légale, de façon poussée | plus long, plus cher |

Longtemps, un certificat EV affichait le nom de la société en vert dans la barre d'adresse. Les navigateurs ont retiré ce signe : personne ne remarquait son absence. Du point de vue du chiffrement, les trois se valent exactement.

### Publique ou privée ?

La Fruitière a besoin des deux, et voici où passe la frontière :

- **la boutique**, que visitent des inconnus : une autorité **publique**. Un robot ACME, des certificats courts, le CAA dans le DNS ;
- **le reste**, artisans, routeurs, cartes, courrier interne : **notre** autorité. Personne d'autre n'a besoin d'y croire, et nos noms internes ne finissent pas dans un registre mondial.

::: warning
N'utilisez pas de certificats publics pour vos usages internes, par paresse. Le jour où l'autorité publique doit révoquer sous vingt-quatre heures, elle ne vous demandera pas si votre chaîne d'emballage tourne.
:::

::: audit
- Quelqu'un surveille-t-il les registres CT pour **tous** vos domaines, y compris les anciens ?
- Un CAA est-il publié ? Correspond-il aux autorités réellement utilisées ?
- Le DNS lui-même est-il protégé ? C'est lui qui prouve tout le reste.
- Le plan de renouvellement tient-il avec des certificats de 47 jours ?
:::

::: summary
- Toute autorité publique peut signer pour tout nom. Les navigateurs font la police.
- Les durées fondent : 100 jours en mars 2027, 47 en mars 2029.
- **CT** rend chaque certificat public visible. Un arbre de Merkle prouve la présence et interdit l'oubli.
- **CAA** dit quelles autorités ont le droit de signer pour vous.
- Publique pour les inconnus, privée pour la maison.
:::
