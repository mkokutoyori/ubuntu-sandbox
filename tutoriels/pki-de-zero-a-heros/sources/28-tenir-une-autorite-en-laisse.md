## Tenir une autorité en laisse

Le chalet d'alpage demande son indépendance. L'été, le réseau y tombe une fois par jour, et il faut des certificats pour les capteurs des caves et la pesée du lait. « Donne-nous notre propre autorité », dit la responsable du chalet.

L'idée est raisonnable. Le risque l'est moins : une autorité signée par notre racine peut signer *banque.example*, et toutes nos machines y croiront. Un seul portable volé, là-haut, et c'est toute la coopérative qui est exposée.

Il existe trois laisses.

### Première laisse : pas d'enfants

Souvenez-vous de `pathlen:0`, au chapitre 13, dans le certificat de l'émettrice : « tu peux signer des feuilles, pas des autorités ». Que se passe-t-il si elle désobéit ? `openssl x509 -req` signe tout ce qu'on lui demande, sans règlement ni registre. Faisons-lui signer une sous-autorité, qui signe à son tour :

{{step:ch28-trop-loin}}

La signature a parfaitement réussi. C'est la **vérification** qui échoue. Voilà l'esprit de tout ce chapitre : on n'empêche pas une autorité de mal faire, on fait en sorte que **personne ne la croie** quand elle le fait.

### Deuxième laisse : les noms

`pathlen` limite la profondeur. Il ne dit rien des noms. Pour cela, il existe `nameConstraints`, les **contraintes de noms**. Voyons la demande du chalet :

{{step:ch28-demande}}

À la cave, nous ajoutons un profil fait sur mesure :

{{step:ch28-profil}}

`permitted;DNS.1 = alpage.combelune.example` autorise ce domaine et tout ce qui est dessous. Le mot *permitted* change la règle du jeu : dès qu'un type de nom a une liste autorisée, tout le reste **de ce type** est interdit.

De ce type seulement ! Autoriser un nom DNS ne dit rien des adresses IP. D'où les deux lignes `excluded` : toutes les adresses IPv4, et toutes les IPv6. Les oublier est une erreur fréquente, et l'on ouvre alors une fenêtre à côté de la porte blindée.

Le `extendedKeyUsage = serverAuth` est la **troisième laisse** : même dans une autorité, la plupart des logiciels le lisent comme une limite. Celle-ci ne fera que des serveurs, jamais des cartes de personnes.

On signe :

{{step:ch28-signer}}

{{step:ch28-lire}}

La contrainte est `critical`. Un logiciel qui ne la comprendrait pas doit refuser la chaîne, et non fermer les yeux.

### Le chalet essaie tout

L'autorité du chalet est maintenant chez elle. Pour simplifier, elle signe avec une petite fonction, sans registre. Quatre certificats, dont un seul est honnête :

{{step:ch28-feuilles}}

{{step:ch28-juger}}

- `vaches` : dans son domaine, accepté ;
- `boutique` : chez le voisin, refusé ;
- `melange` : un bon nom **et** un mauvais. Refusé en entier. Un seul nom interdit suffit ;
- `adresse` : une adresse IP, exclue.

::: question
Et si je mets le mauvais nom dans le CN, sans SAN ?
:::

`openssl` y pense : sans SAN, il soumet aussi un CN qui ressemble à un nom de machine à ces règles. Et les navigateurs, eux, ne lisent plus le CN depuis longtemps (chapitre 9).

### Ce que la laisse ne tient pas

Soyons précis sur ce que nous avons gagné. Le voleur du portable du chalet peut encore signer un certificat pour `vaches.alpage.combelune.example`, ou pour n'importe quel nom sous `alpage`. La laisse n'empêche pas l'accident, elle **en dessine le périmètre** : les caves et la pesée du lait, pas la boutique, pas la banque.

Trois questions suffisent pour tailler une laisse, et il faut y répondre avant de signer, car un certificat ne se retouche pas :

1. quels **noms**, au plus juste, cette autorité doit-elle servir ?
2. quels **métiers** ? Des serveurs, des personnes, les deux ?
3. pour **combien de temps** ? Une autorité confiée à d'autres mérite une vie plus courte que la vôtre.

### Le petit certificat de l'hôtel

Au chapitre 16, je vous mettais en garde contre « le petit certificat à installer ». Vous avez maintenant de quoi regarder ce qu'on vous tend. Une racine sans contrainte vous demande un pouvoir **total**. Une racine contrainte à `hotel.example` ne pourrait se faire passer que pour l'hôtel. Demandez la seconde. Vous ne l'obtiendrez probablement pas, et c'est aussi une réponse.

::: warning
Une contrainte écrite dans une **racine** n'est pas appliquée par tous les logiciels, puisque la norme ne leur demande pas de juger l'ancre elle-même. Placez-la dans l'**intermédiaire**, signé par votre racine, comme nous venons de le faire.
:::

::: summary
- `pathlen` limite la **profondeur**, `nameConstraints` les **noms**, `extendedKeyUsage` les **métiers**.
- Ces laisses n'empêchent pas de signer. Elles font échouer la **vérification**.
- *permitted* interdit tout le reste du même type, et rien des autres types : pensez aux adresses IP.
- Une contrainte se marque `critical` et se place dans l'intermédiaire.
:::
