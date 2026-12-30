## Le guichet

La racine dort. L'émettrice, elle, ouvre boutique : elle va signer tous les jours, pour des gens pressés, qui rempliront mal leurs formulaires. Il lui faut un règlement solide.

### Le règlement de l'émettrice

Sur `SRV-AC` :

{{step:ch14-reglement}}

Il ressemble à celui de la racine, avec des différences qui comptent :

- `rand_serial = yes` : un numéro de série au hasard à chaque certificat, sans fichier `serial` à tenir ;
- `default_days = 90` et `default_crl_days = 7` : on vit au rythme du trimestre, et la liste des révoqués se republie chaque semaine ;
- `copy_extensions = copy` : on **recopie** les extensions présentes dans la demande… sauf celles que notre profil impose déjà ;
- `unique_subject = no` : deux certificats peuvent porter le même nom. Indispensable pour renouveler **avant** la fin de l'ancien ;
- deux profils, `serveur` et `personne`, qui ne diffèrent que par une ligne : `serverAuth` ou `clientAuth`.

::: warning
`copy_extensions = copy` est commode, puisque chaque serveur donne ses propres noms, et dangereux pour la même raison : **les noms demandés sont recopiés sans discussion**. Le contrôle, c'est vous. Si une demande pour la boutique contient aussi `DNS:banque.example`, le logiciel signera de bon cœur. Il existe aussi `copyall`, qui recopie tout, y compris ce que le profil voulait imposer. Ne l'utilisez jamais.
:::

### Premier client : la boutique

Inès fabrique sa clé et sa demande, sur `SRV-WEB`, là où elles serviront :

{{step:ch14-demande}}

`-noenc` : la clé n'est pas protégée par une phrase. Un serveur Web doit pouvoir redémarrer à trois heures du matin sans que quelqu'un vienne la taper. Elle est donc protégée par les droits du fichier, `-rw-------`, et par la courte durée du certificat.

La demande voyage en passant par votre poste :

{{step:ch14-transporter}}

Au guichet, on lit **avant** de signer :

{{step:ch14-lire}}

Les deux noms sont chez nous, la demande vient bien d'Inès (vous lui avez téléphoné). On signe :

{{step:ch14-signer}}

Quatre-vingt-dix jours, jusqu'au 5 avril. Et on vérifie :

{{step:ch14-verifier}}

La première vérification **échoue**, et c'est très instructif. On a donné la racine et le certificat de la boutique, mais il manque le maillon du milieu : personne ne peut relier l'un à l'autre. `unable to get local issuer certificate` signifie, en français, « je ne trouve pas celui qui a signé ceci ».

La seconde réussit. `-untrusted emettrice.crt` ne veut pas dire « voici un certificat louche », mais « voici un maillon ; je ne te demande pas de lui faire confiance, seulement de t'en servir pour remonter jusqu'à la racine ».

::: remember
Gardez ce message en mémoire. `unable to get local issuer certificate` est **l'erreur la plus fréquente de toute la PKI**, et neuf fois sur dix, elle veut dire « il manque l'intermédiaire ».
:::

### Deux clients moins recommandables

Un guichet se juge aux demandes qu'il refuse. En voici deux :

{{step:ch14-ambitieux}}

Le premier, *Petit chef*, glisse dans sa demande un `basicConstraints` avec `CA:TRUE` : il aimerait bien devenir autorité, tant qu'à faire. Le second appartient à la fromagerie d'à côté.

{{step:ch14-ambitieux-transport}}

Commençons par le voisin :

{{step:ch14-refus}}

Refusé. L'organisation n'est pas la nôtre, et la politique disait `match`. `-batch` supprime les questions, mais pas les règles.

Au tour du petit chef :

{{step:ch14-rabaisse}}

Celui-ci est signé… mais regardez la dernière ligne : `CA:FALSE`. Il a demandé une couronne, il a reçu un badge. Notre profil imposait `basicConstraints`, et avec `copy` c'est **le profil qui gagne**. Si nous avions oublié cette ligne dans `[ serveur ]`, ou écrit `copyall`, le petit chef pourrait à présent fabriquer des certificats au nom de la boutique.

::: question
Mais il a quand même un certificat, alors qu'il n'aurait dû en avoir aucun !
:::

Vous avez raison, et c'est de votre faute : vous avez signé en `-batch`, sans lire. Le règlement limite les dégâts, il ne remplace pas la lecture. Nous nous occuperons du cas de *Petit chef* au chapitre 23.

### Le registre

{{step:ch14-registre}}

Deux lignes. Le voisin n'y figure pas : ce qui est refusé n'est pas inscrit. Tout ce que cette autorité a signé, et tout ce qu'elle signera, est dans ce fichier. S'il est perdu, on ne sait plus rien révoquer. **Sauvegardez-le avec autant de soin que la clé.**

::: summary
- L'émettrice a son propre règlement, avec un **profil par métier**. Le profil impose les droits, la demande ne fournit que le nom et la clé.
- `copy_extensions = copy` recopie les noms demandés : quelqu'un doit les **lire**.
- `unable to get local issuer certificate` = il manque un maillon. `-untrusted` le fournit.
- La politique refuse les noms étrangers, le profil rabaisse les ambitieux.
- Le registre `index.txt` se sauvegarde comme la clé.
:::
