## Montrer sa carte

— Un mot de passe de plus ? soupire Anselme. J'en ai déjà quatre. Ils sont sur le tableau de la cave.

Tout le monde se tait un moment, en pensant au tableau de la cave.

Jusqu'ici, seul le serveur montrait ses papiers. TLS prévoit que le client montre aussi les siens. On appelle cela **mTLS**, pour *mutual TLS*, authentification mutuelle. Plus de mot de passe à retenir, à deviner, à réutiliser ou à écrire au tableau.

### Une carte pour Anselme

Sur `PC-ADMIN`, on prépare la clé et la demande. Cette fois, le nom est celui d'une personne, et l'on inscrit une adresse de courrier au lieu d'un nom de machine :

{{step:ch21-cle}}

Au guichet, on choisit l'autre profil, `personne` :

{{step:ch21-signer}}

Le métier est `TLS Web Client Authentication`. Cette carte ouvre des portes, elle ne tient pas de boutique.

{{step:ch21-livrer}}

La carte revient chez vous, et la **chaîne des autorités** part vers `SRV-WEB` : le portier doit savoir quelles cartes il accepte.

### Le portier

{{step:ch21-porte}}

Trois lignes font tout le travail :

- `ssl_client_certificate` : j'accepte les cartes émises par **ces** autorités ;
- `ssl_verify_client on` : pas de carte, pas d'entrée ;
- `ssl_verify_depth 2` : je remonte jusqu'à deux maillons au-dessus de la carte, ici l'émettrice et la racine.

Et `$ssl_client_s_dn` donne à l'application le nom inscrit sur la carte. Plus besoin de page de connexion.

### Trois visiteurs

Le premier n'a pas de carte :

{{step:ch21-sans-carte}}

Le deuxième est Anselme :

{{step:ch21-avec-carte}}

`Bonjour`. Il n'a rien tapé.

Le troisième est plus vicieux. Il présente un vrai certificat, signé par la bonne autorité, avec la bonne clé… mais c'est celui de la **boutique** :

{{step:ch21-mauvais-metier}}

Refusé. L'autorité est la bonne, la date aussi, mais le métier est `serverAuth`. Voilà à quoi sert `extendedKeyUsage` : sans lui, quiconque pirate un serveur Web repart avec une carte d'employé.

::: warning
Pour cette démonstration, nous avons fait voyager la clé privée de la boutique sur un autre poste. Nous l'avons supprimée aussitôt, et dans la vraie vie cela suffirait à devoir la remplacer. Ne prenez pas cette ligne pour modèle.
:::

Et l'autre, sur `PC-FAUSSAIRE`, s'est écrit une carte au nom d'Anselme :

{{step:ch21-faussaire}}

Refusé aussi, bien sûr. Ce n'est pas le nom qui ouvre la porte, c'est la signature.

### La carte dans son étui

Anselme veut sa carte sur son propre ordinateur. Il lui faut le certificat **et** la clé : c'est le cas du `.p12`.

{{step:ch21-coffre}}

Tout est dans un fichier, voilé par un mot de passe. On le lui donne sur une clé USB, et on lui dit le mot de passe de vive voix. Une fois installé, on efface le fichier. Il l'ouvrira une fois, pas tous les matins.

::: question
Une clé privée qui a voyagé, même dans un étui… vous disiez qu'elle ne devait jamais bouger ?
:::

C'est vrai, et c'est un compromis. Les bonnes solutions sont une **carte à puce** ou une clé de sécurité USB, dans lesquelles la clé naît et dont elle ne peut pas sortir, ou un poste qui fabrique lui-même sa demande. Nous y viendrons au chapitre 38.

### Comment le client sait-il quelle carte montrer ?

{{step:ch21-annonce}}

Le serveur l'annonce pendant la poignée de main : « j'accepte les cartes émises par ces deux autorités ». Un navigateur s'en sert pour ne proposer que les bonnes. Si un jour l'utilisateur voit une liste vide alors que sa carte est bien installée, c'est presque toujours ici que cela se joue : la chaîne donnée au serveur n'est pas celle qui a signé la carte.

### Authentifier n'est pas autoriser

Dernière chose, et elle est sérieuse. `ssl_verify_client on` laisse entrer **toutes** les cartes de notre autorité : Anselme, Blanche, et la stagiaire qui a eu une carte pour autre chose. Le portier dit *qui* vous êtes. C'est à l'application de dire *ce que vous avez le droit de faire*. Confondre les deux est une façon très courante de donner la comptabilité à tout le monde.

::: summary
- **mTLS** : le client présente aussi un certificat, et prouve qu'il en a la clé. Aucun mot de passe ne circule.
- Le profil `personne` porte `clientAuth`. Un certificat de serveur ne peut pas servir de carte.
- Nginx : `ssl_client_certificate` (les autorités acceptées), `ssl_verify_client on`, et `$ssl_client_s_dn` pour connaître le nom.
- Un `.p12` transporte la carte et sa clé. Le fichier et le mot de passe voyagent séparément.
- Une carte valide dit **qui**. Elle ne dit pas **quels droits**.
:::
