## Publier

Dans tous nos certificats, il y a trois adresses. Pour l'instant, elles ne mènent nulle part. C'est comme imprimer dix mille étiquettes avec un numéro de téléphone, sans avoir demandé la ligne.

### Ce qui se publie

| Fichier | Contenu | Change |
| --- | --- | --- |
| `racine-r1.crt` | le certificat de la racine | jamais |
| `emettrice-e1.crt` | celui de l'émettrice | jamais |
| `racine-r1.crl` | les certificats révoqués par la racine | tous les 5 mois |
| `emettrice-e1.crl` | ceux révoqués par l'émettrice | **chaque semaine** |

Une **CRL**, *Certificate Revocation List*, est la page des meules rayées. Elle est signée par l'autorité, et elle porte une date de péremption. Nous lui consacrerons le chapitre 23. Pour le moment, nous n'avons rien révoqué, et nous publions pourtant deux listes **vides**.

::: question
À quoi bon publier une liste vide ?
:::

À faire la différence entre « personne n'est révoqué » et « je n'ai pas réussi à savoir ». Pour un logiciel prudent, le second cas est un refus. Une liste vide, signée et fraîche, est une vraie information.

### Deux listes

À la cave d'abord, sur `AC-RACINE` :

{{step:ch15-crl-racine}}

Le presse-papiers remonte, et l'on fabrique la seconde sur `SRV-AC` :

{{step:ch15-crl-emettrice}}

`nextUpdate` est à sept jours. **Notez-le quelque part.** Si le 12 janvier à huit heures personne n'a republié, les logiciels qui vérifient refuseront *tous* les certificats de l'émettrice, y compris les bons. Une CRL périmée est une panne générale.

### La vitrine

Il faut un petit serveur Web. Tout ce que l'on y dépose est en DER, le format attendu à ces adresses :

{{step:ch15-vitrine}}

Quelques centaines d'octets chacun. Aucun secret : des certificats et des listes signées. Remarquez le `chmod 644` : notre `umask 077` avait rendu ces fichiers illisibles pour le serveur Web, ce qui est la panne numéro un de cet exercice.

{{step:ch15-nginx}}

La section `types` indique au serveur ce qu'il doit annoncer pour chaque extension. Ce n'est pas une coquetterie : certains clients refusent une CRL présentée comme une page Web.

::: question
En HTTP, sans `s` ? Dans un livre sur les certificats ?
:::

Oui, et tout le monde fait ainsi. D'abord, ces fichiers sont **déjà signés** : celui qui en modifierait un octet en chemin serait démasqué. Ensuite, imaginez l'inverse. Pour lire la liste, il faudrait ouvrir une connexion HTTPS, donc vérifier le certificat du serveur de listes, donc… lire la liste. Le serpent se mord la queue. Ce que l'on perd, c'est la discrétion, et le Faussaire garde un pouvoir : **bloquer** le téléchargement, ou resservir la liste d'hier. C'est à cela que sert `nextUpdate`.

### Vu de l'extérieur

Un client, à l'autre bout d'Internet, sur `PC-CLIENT` :

{{step:ch15-visiter}}

Le bon type, et une liste lisible : son numéro, son émetteur, ses dates, et `No Revoked Certificates`. Le téléphone sonne enfin chez quelqu'un.

::: warning
Ce serveur est modeste, et il est vital : si la vitrine tombe, la vérification de tous vos certificats finit par tomber avec elle. Dans la vraie vie, on en met deux, ou on confie ces quatre fichiers à un hébergeur. Et on **ne** les publie **pas** depuis la machine qui détient la clé de l'émettrice, comme nous venons de le faire. Le laboratoire n'a pas de place pour un serveur de plus ; votre entreprise, si.
:::

::: summary
- On publie les certificats des autorités et leurs CRL, en DER, en HTTP simple, à des adresses qui ne changeront pas.
- Une CRL vide dit « personne n'est révoqué ». L'absence de CRL dit « je ne sais pas », et un client prudent refuse.
- `nextUpdate` est une échéance : la rater, c'est tout arrêter.
- `openssl ca -gencrl` fabrique la liste, `openssl crl -text` la lit.
:::
