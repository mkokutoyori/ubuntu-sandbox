# Partie 2 : Le certificat sous la loupe {.part}

::: part-intro
Un certificat, tout le monde en a vu un : c'est ce qui s'affiche quand on clique sur le cadenas, et que l'on referme aussitôt. Cette fois, nous n'allons pas refermer. Ligne par ligne, puis extension par extension, nous allons apprendre à lire ces papiers d'identité comme un douanier de mauvaise humeur.
:::

## Ligne par ligne

Avant de bâtir une autorité, fabriquons un certificat tout seul, pour avoir quelque chose à regarder. Il sera signé par… lui-même.

{{step:ch07-fabriquer}}

Une seule commande a fabriqué la paire de clés et le certificat :

- `req -x509` : fabriquer directement un certificat ;
- `-newkey ec -pkeyopt ec_paramgen_curve:P-256` : avec une paire toute neuve, sur la courbe P-256 ;
- `-noenc` : ne pas protéger la clé privée par un mot de passe (acceptable pour un exercice) ;
- `-keyout`, `-out` : où ranger la clé, où ranger le certificat ;
- `-days 30` : valable trente jours ;
- `-subj` : le nom du titulaire.

Entre `BEGIN` et `END`, on dirait que le chat a marché sur le clavier. C'est en réalité un formulaire très bien rangé, écrit dans une langue que nous démonterons au chapitre 10. Demandons la traduction :

{{step:ch07-lire}}

Prenons les lignes dans l'ordre.

### Version, numéro, algorithme

`Version: 3` : tous les certificats actuels sont en version 3. Le `(0x2)` à côté n'est pas une erreur, on compte à partir de zéro.

`Serial Number` : c'est le numéro de la plaque. Il est **unique** pour une autorité donnée, et c'est lui que l'on écrira dans la liste des certificats révoqués.

::: question
Pourquoi un numéro aussi affreux, et pas 1, 2, 3 ?
:::

Parce que les faussaires de 2008, ceux de MD5, avaient besoin de **deviner** à l'avance le numéro du prochain certificat pour fabriquer leur collision. Avec 1, 2, 3, c'était commode. Depuis, les autorités publiques doivent tirer au moins 64 bits au hasard dans chaque numéro. Un numéro laid est un bon numéro.

`Signature Algorithm: ecdsa-with-SHA256` : vous savez déjà lire cette ligne.

### Qui, par qui, jusqu'à quand

`Issuer` est l'**émetteur**, celui qui signe. `Subject` est le **titulaire**, celui que l'on décrit. Ici, ils sont identiques : le certificat est **auto-signé**. Anselme se porte garant d'Anselme.

Ces noms suivent une syntaxe héritée des annuaires des années 1980 :

| Code | Signifie | Exemple |
| --- | --- | --- |
| `C` | pays (deux lettres) | `FR` |
| `ST` | région | `Bourgogne-Franche-Comte` |
| `L` | ville | `Lons-le-Saunier` |
| `O` | organisation | `Fruitiere de Combelune` |
| `OU` | service | `Affinage` |
| `CN` | nom usuel, *common name* | `Anselme` |

`Validity` donne deux dates, **pas avant** et **pas après**, toujours en temps universel (`GMT`). Un certificat a une fin, comme un passeport. Il y a deux raisons à cela : plus une clé est ancienne, plus il est probable qu'elle ait fui ; et un certificat périmé peut disparaître de la liste des révoqués, qui sinon grossirait pour l'éternité.

::: warning
« Pas avant » est moins célèbre, mais il mord aussi. Une machine dont l'horloge est restée en 2001 trouvera tous les certificats du monde « pas encore valides ». Devant une erreur de certificat inexplicable, regardez **l'heure** d'abord. C'est humiliant, et c'est souvent ça.
:::

### La clé publique

`Subject Public Key Info` : voilà la charge utile, la raison d'être de tout le document. Une clé publique, avec son algorithme. Le `04` du début annonce un point de la courbe écrit en entier, avec ses deux coordonnées.

La clé **privée** n'est nulle part. Un certificat ne contient jamais de secret : vous pouvez l'afficher, le publier, le tatouer.

### Les extensions et la signature

Les `X509v3 extensions` sont les petites lignes du contrat. Elles méritent un chapitre à elles seules, le prochain. Notez seulement `CA:TRUE` : sans le demander, nous venons de fabriquer un certificat qui se déclare **autorité**. C'est ce que fait `openssl req -x509` par défaut.

Enfin, `Signature Value`. L'émetteur a calculé l'empreinte de tout ce qui précède, et l'a signée. Une virgule changée dans le nom, une date repoussée d'un jour, et la signature tombe.

<figure><img src="figures/certificat.svg" alt="Un certificat : le nom, la clé publique, les dates et les droits, et la signature de l'autorité qui recouvre le tout"/><figcaption>Un certificat en une image : des affirmations, et quelqu'un qui les signe</figcaption></figure>

Quand on n'a pas besoin de tout le roman, on demande les lignes une par une :

{{step:ch07-bout}}

Cette commande-là, vous finirez par la taper les yeux fermés. La dernière ligne, `Fingerprint`, n'est **pas** dans le certificat : c'est l'empreinte du fichier entier, calculée par vous. Elle servira à comparer deux certificats au téléphone.

### Vérifier la signature à la main

On vous a dit que l'émetteur signe « tout ce qui précède ». Et si l'on ne se contentait pas de le croire ? Un certificat est construit comme des poupées russes : une boîte, qui contient des boîtes, qui contiennent des valeurs. `asn1parse` les ouvre :

{{step:ch07-poupees}}

La première colonne est la position dans le fichier, `d=` est la profondeur, `l=` la longueur. On reconnaît la version, le numéro de série, l'algorithme, le pays. Ne gardons que les poupées les plus grandes :

{{step:ch07-trois-morceaux}}

Tout le certificat (profondeur 0) tient en **trois morceaux** (profondeur 1) :

1. à la position 4, le contenu : tout ce que nous avons lu ci-dessus ;
2. le nom de l'algorithme de signature ;
3. à la position 399, la signature.

Découpons le premier et le troisième, et vérifions la signature nous-mêmes, exactement comme au chapitre 5 :

{{step:ch07-a-la-main}}

`Verified OK`. Il n'y a **rien d'autre** dans un certificat. Un contenu, une signature, et la même vérification que pour l'étiquette du fromage. Le reste est de l'organisation.

::: info
Dans un certificat signé par une autorité, on ferait la même chose avec la clé publique **de l'autorité**. Ici, le certificat se signe lui-même, donc sa propre clé suffit.
:::

### Et ça prouve quoi, un certificat auto-signé ?

Rien du tout. Il est aussi convaincant qu'une carte d'identité écrite au feutre par son titulaire. Mathématiquement, elle est impeccable. Socialement, elle vous fera passer la nuit au poste.

Pourtant, vous verrez que **toutes** les autorités racines du monde sont auto-signées. Il faut bien que la chaîne s'arrête quelque part ; la différence, c'est le chemin par lequel on les a reçues.

::: summary
- `openssl x509 -in fichier -noout -text` traduit un certificat.
- Un certificat affirme : ce **titulaire** (*Subject*) possède cette **clé publique**, entre ces **deux dates**, avec ces **droits**. L'**émetteur** (*Issuer*) signe le tout.
- Le **numéro de série** est unique chez son émetteur, et tiré au hasard.
- À l'intérieur : un contenu, un algorithme, une signature. On peut la vérifier à la main.
- Un certificat ne contient aucun secret. La clé privée est rangée ailleurs, et bien.
- **Auto-signé** veut dire titulaire = émetteur. Cela ne prouve rien, sauf si on l'a reçu par un chemin sûr.
:::
