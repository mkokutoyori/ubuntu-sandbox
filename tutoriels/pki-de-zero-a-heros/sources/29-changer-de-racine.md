## Changer de racine sans rien casser

Notre racine vit vingt ans. Cela paraît loin. Et puis un jour, il faut la remplacer : la date approche, l'algorithme a vieilli, ou la cave a brûlé.

La difficulté n'est pas de fabriquer une nouvelle racine : dix minutes, vous savez faire. La difficulté, ce sont **les autres**. Le jour J, la moitié des machines auront R2 dans leur magasin, l'autre moitié non, et trois tablettes dans une armoire ne l'auront jamais.

### La nouvelle

Retour à la cave. Même cérémonie qu'au chapitre 12, en plus rapide, et une phrase secrète neuve :

{{step:ch29-r2}}

{{step:ch29-r2-certificat}}

### Le tour de magie

Pour que les vieilles machines croient une nouvelle racine, il faut quelqu'un qu'elles croient déjà. Qui ? L'ancienne. Faisons signer R2 **par R1**. Il nous faut une demande :

{{step:ch29-r2-demande}}

{{step:ch29-croiser}}

C'est un **certificat croisé**. Relisons-le lentement, car c'est l'idée la plus subtile du cours : R2 a maintenant **deux certificats**. Le même nom, **la même clé**, mais deux signataires. L'un dit « c'est moi qui le dis », l'autre « c'est R1 qui le dit ».

Et l'émettrice E1 ? Faisons la même chose dans l'autre sens : R2 signe la demande de E1, que nous avions gardée depuis le chapitre 13.

{{step:ch29-emettrice}}

Quatre certificats, posés côte à côte :

{{step:ch29-comparer}}

Comparez les empreintes de clés. Quatre certificats, mais **deux clés** seulement, celle de R2 et celle de E1, vues deux fois chacune.

::: remember
Une chaîne ne relie pas des certificats, elle relie des **clés**. La boutique est signée par la **clé** de E1. Tout certificat valable portant ce nom et cette clé peut servir de maillon suivant.
:::

### Trois chemins pour un seul fromage

<figure><img src="figures/croise.svg" alt="La boutique est signée par la clé de l'émettrice E1. Un certificat de E1 est signé par R1, un autre par R2. R2 est elle-même certifiée par R1."/><figcaption>Le certificat de la boutique n'a pas changé d'un octet. Seuls les chemins au-dessus de lui se sont multipliés.</figcaption></figure>

On remonte les fichiers au guichet :

{{step:ch29-rapporter}}

{{step:ch29-coller}}

**Une machine neuve**, qui ne connaît que R2 :

{{step:ch29-moderne}}

**Une vieille machine**, qui ne connaît que R1, avec la chaîne d'aujourd'hui :

{{step:ch29-ancien}}

Et la même vieille machine, le jour où nos serveurs enverront la **nouvelle** chaîne, avec le certificat croisé en plus :

{{step:ch29-detour}}

Quatre maillons, et l'on retombe sur R1. Un seul fichier envoyé par le serveur, `e1-par-r2` suivi de `r2-par-r1`, convient à tout le monde. Les machines neuves s'arrêtent en route, les anciennes vont jusqu'au bout.

### Le calendrier

Dans l'ordre, et sans se presser :

1. **Fabriquer** R2, et la faire signer par R1.
2. **Distribuer** R2 partout, à côté de R1. C'est l'étape qui dure : des mois. Personne ne remarque rien.
3. **Basculer** les serveurs vers la chaîne de R2, avec le certificat croisé en renfort.
4. **Retirer** R1 des magasins, quand plus rien ne s'en sert.

::: warning
Ne commencez jamais par la fin. Et regardez les dates : le certificat croisé vit cinq ans ici. Le jour où il expire, les machines restées à R1 tombent toutes ensemble.
:::

Ce n'est pas une menace en l'air. Le 30 septembre 2021, la racine *DST Root CA X3* arriva au bout de sa vie. Elle avait signé la racine de Let's Encrypt par croisement, pour les vieux appareils. La nouvelle racine était partout, le chemin moderne existait. Mais des logiciels anciens, dont les clients utilisant OpenSSL 1.0.2, suivaient le premier chemin venu jusqu'à la racine périmée, et s'arrêtaient là, sans essayer l'autre. Des sites parfaitement en règle leur devinrent inaccessibles.

La leçon : deux chemins ne valent mieux qu'un que si le client sait en essayer **plusieurs**.

### Publier

{{step:ch29-publier}}

Dans la suite, nos serveurs gardent la chaîne de R1. R2 attend au coffre, déjà distribuable. C'est la bonne position : en cas de malheur, la moitié du chemin est faite.

### À vous de jouer

Une machine neuve ne connaît que **R2**. Un collègue distrait a laissé la vieille chaîne sur un serveur : il n'envoie que `emettrice.crt`, l'émettrice signée par R1. Avant de taper quoi que ce soit, répondez :

1. la machine neuve accepte-t-elle la boutique ?
2. on ajoute `r2-par-r1.crt` à la chaîne. Et maintenant ?
3. on met plutôt `e1-par-r2.crt`, **après** l'ancien certificat. Puis **avant**. Même résultat ?

Prenez la figure, suivez les flèches avec le doigt, puis vérifiez :

{{step:ch29-exercice}}

Le premier essai échoue : le chemin monte vers R1, inconnue. Le deuxième aussi, et c'est le piège. `r2-par-r1` dit « R1 garantit R2 ». Il aide ceux qui connaissent R1 à croire R2, jamais l'inverse. **Une garantie ne se lit que dans un sens.** Il faut `e1-par-r2`, qui relie la clé de E1 à ce que la machine connaît.

Et pourtant le troisième essai échoue encore ! Le bon fichier est là, mais **en second**. Deux certificats portent le nom et la clé de E1 : OpenSSL prend le premier de la pile qui convient, suit son chemin jusqu'à R1, ne la connaît pas, et s'arrête sans redescendre essayer l'autre. Changez l'ordre, et tout s'ouvre. Voilà la panne de 2021, en miniature, sous vos yeux.

::: warning
Ne laissez jamais deux certificats de la même émettrice dans le fichier envoyé par un serveur. S'il le faut pendant une relève, le bon passe **en premier**, et l'on essaie avec les clients les plus anciens, pas avec son propre navigateur.
:::

::: summary
- Une chaîne relie des **clés** : une même clé peut avoir plusieurs certificats, donc plusieurs chemins.
- Un **certificat croisé** fait garantir la nouvelle racine par l'ancienne, le temps de la distribution.
- L'ordre : fabriquer, distribuer, basculer, retirer. Des mois, pas un week-end.
- Notez la date du certificat croisé. Tous les clients ne savent pas essayer un second chemin.
:::
