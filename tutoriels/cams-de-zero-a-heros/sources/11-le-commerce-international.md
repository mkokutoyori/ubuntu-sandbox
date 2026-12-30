## Le commerce, cette lessiveuse géante

*Nacre Import*, vous vous souvenez ? La société qui reçoit l'argent de la station de lavage. Elle importe des bijoux en nacre. Samir étale trois factures sur la table.

« Un collier en nacre, 4 800 euros. Le même, sur internet : 35. »

### Pourquoi le commerce ?

Chaque jour, des millions de conteneurs traversent les mers. Les douanes en ouvrent une petite fraction. Le **prix** d'une marchandise est affaire d'opinion, et la banque, le plus souvent, ne voit qu'un virement. Le **blanchiment par le commerce** (*trade-based money laundering*, **TBML**) déplace de la valeur en trichant sur la marchandise.

### Le mécanisme central

Il suffit de comprendre une phrase : **si le prix est faux, la différence est un transfert d'argent.**

Prenons-la doucement. Je veux vous envoyer discrètement 1 000 euros à l'étranger. Un virement sans motif attirerait l'attention. Alors vous me vendez un stylo à 1 001 euros. Tout est en ordre : une facture, un colis, un paiement. Et pourtant, vous avez reçu 1 000 euros de cadeau.

Dans l'autre sens, cela marche aussi. Je vous vends une montre de 1 000 euros pour un seul euro. Cette fois, c'est la **montre** qui a emporté la valeur. Tout le reste n'est que variations :

| Technique | Qui reçoit la valeur ? |
|---|---|
| **surfacturation** (*over-invoicing*) | l'**exportateur** : il reçoit plus que ne vaut la marchandise |
| **sous-facturation** (*under-invoicing*) | l'**importateur** : il reçoit une marchandise qui vaut plus que ce qu'il paie |
| **facturation multiple** (*multiple invoicing*) | l'exportateur : une cargaison, plusieurs paiements |
| **quantité fausse** (*short* ou *over-shipping*) | selon le sens de l'erreur |
| **cargaison fantôme** (*phantom shipment*) | aucun conteneur, seulement des papiers |
| **fausse description** | du cuivre déclaré, de la ferraille livrée |

{{let real = 35}}
{{let billed = 4800}}
{{let pieces = 200}}
Avec *Nacre Import*, l'importateur est chez nous, l'exportateur à l'étranger. La facture porte sur {{= pieces ; 0}} colliers à {{= billed ; 0}} euros, soit {{= pieces * billed ; 0}} euros. Leur vraie valeur : {{= pieces * real ; 0}} euros. La différence, {{= pieces * (billed - real) ; 0}} euros, a quitté le pays avec une facture en règle et un tampon des douanes.

::: warning
Le piège classique : qui **envoie** la valeur ? En surfacturation, l'argent sale est chez l'**importateur**, qui veut le sortir. En sous-facturation, la valeur part avec la **marchandise**, donc l'exportateur l'envoie. Dessinez deux flèches au brouillon, une pour l'argent, une pour les biens, et comparez-les.
:::

### Le marché noir du peso

Le montage suivant est célèbre parce qu'il ne fait passer **aucun argent** par la frontière. Lisez-le une fois lentement ; il s'éclaire quand on voit que deux personnes ont chacune ce que l'autre cherche.

Un trafiquant a des dollars aux États-Unis et veut des pesos en Colombie. Un importateur colombien a des pesos et veut des dollars. Un courtier les marie :

1. le courtier prend les dollars du trafiquant, et lui verse des pesos en Colombie ;
2. il utilise les dollars pour payer, aux États-Unis, les marchandises de l'importateur ;
3. l'importateur reçoit ses marchandises et rembourse le courtier en pesos.

Aucun argent n'a traversé la frontière. Seuls des réfrigérateurs l'ont fait. C'est le ***Black Market Peso Exchange*** (**BMPE**). Empreinte : un exportateur américain honnête, payé par des **tiers inconnus**, en espèces, en chèques ou en mandats.

### Comment paie-t-on une marchandise ?

Un acheteur à Marseille, un vendeur à Shanghai. Ils ne se connaissent pas. Si l'acheteur paie d'abord, il craint de ne rien recevoir. Si le vendeur expédie d'abord, il craint de ne pas être payé. Pour les départager, on peut faire entrer les banques dans la danse, plus ou moins. Et plus elles entrent, plus elles voient :

| Moyen | Ce que voit la banque |
|---|---|
| **compte ouvert** (*open account*) | un simple virement après livraison. **La grande majorité du commerce**, et la banque ne voit presque rien |
| **encaissement documentaire** (*documentary collection*) | la banque transmet des documents, sans garantir |
| **crédit documentaire**, lettre de crédit (*letter of credit*) | la banque s'engage à payer contre des documents conformes. Elle voit la facture, le connaissement, l'assurance |

Attention : même avec une lettre de crédit, la banque contrôle des **documents**, pas des marchandises.

Documents clés : la facture, le **connaissement** (*bill of lading*), qui prouve la prise en charge par le transporteur et donne droit à la marchandise, le certificat d'origine, la liste de colisage.

### Les signaux d'alerte

- prix très éloigné du marché ;
- marchandise sans rapport avec l'activité : une boulangerie importe des téléphones ;
- itinéraire absurde ;
- paiement par un **tiers** étranger à la vente ;
- lettre de crédit **modifiée** sans cesse ;
- le poids du conteneur ne colle pas avec la marchandise ;
- la même facture présentée deux fois ;
- description vague : « divers », « pièces ».

### Les zones franches

Une **zone franche** (*free trade zone*) réduit taxes et formalités pour attirer le commerce. Contrepartie : moins de contrôles, des sociétés faciles à créer, des marchandises réétiquetées. C'est un point de passage à regarder de près.

### Le commerce de services

Pire encore pour l'enquêteur : le conseil, la publicité, le logiciel. Aucun conteneur, aucun poids, aucun prix de référence. « Étude stratégique, 90 000 euros » : à vous de prouver que l'étude n'existe pas.

### À l'examen

{{drill-en:ch11}}

::: summary
- **Prix faux = transfert de valeur.** Surfacturation : vers l'exportateur. Sous-facturation : vers l'importateur.
- Factures multiples, cargaisons fantômes, quantités, descriptions.
- **BMPE** : les pesos et les dollars ne traversent pas ; les marchandises, si. Paiements par des tiers.
- *Open account* : la majorité du commerce, et la moins visible.
- Lettre de crédit : la banque contrôle des **documents**.
- Zones franches et services : terrains favorables.
:::
