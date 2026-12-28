## Les dérivés, la bourse et la chambre

Un **produit dérivé** (*derivative*) est un contrat dont la valeur dépend d'autre chose : une action, un taux, un baril, la météo. Cet autre chose s'appelle le **sous-jacent** (*underlying*).

### Les quatre grandes familles

| Contrat | Ce qu'on signe | Obligation ? |
|---------|----------------|--------------|
| ***forward*** | acheter ou vendre plus tard, à un prix fixé aujourd'hui, de gré à gré | les **deux** |
| **futures** | la même chose, standardisée, en bourse | les **deux** |
| **option** | le **droit** d'acheter (*call*) ou de vendre (*put*) | le **vendeur** seulement |
| **swap** | échanger une série de flux | les **deux** |

Celui qui achète est ***long***. Celui qui vend est ***short***. Un contrat à terme signé à K, avec un prix final S~T~, rapporte :

$$ \text{long} = S_T - K \qquad \text{short} = K - S_T $$

Ce que l'un gagne, l'autre le perd. Les dérivés ne créent pas de richesse : ils **déplacent** le risque.

### Trois personnages

- Le **couvreur** (*hedger*) a déjà un risque et veut le réduire. Verrières SA achètera du gaz cet hiver : elle fixe son prix aujourd'hui.
- Le **spéculateur** (*speculator*) n'a pas de risque et en veut un. Il parie, avec un **levier** : une petite mise pour une grosse exposition.
- L'**arbitragiste** (*arbitrageur*) veut gagner **sans** risque, en profitant de prix incohérents. En agissant, il les rend cohérents.

::: info
Malik se présente comme arbitragiste. Ses positions disent spéculateur. Le programme rappelle que bien des désastres viennent de là : quelqu'un chargé de couvrir ou d'arbitrer s'est mis à **parier**. D'où les limites, et quelqu'un pour les vérifier.
:::

### Bourse ou gré à gré ?

| | **Bourse** (*exchange-traded*) | **Gré à gré** (*over-the-counter*, OTC) |
|---|---|---|
| Contrats | standardisés | sur mesure |
| Prix | publics | négociés |
| Contrepartie | la **chambre de compensation** | l'autre partie… ou une chambre |
| Risque de crédit | très faible | à gérer |

### La chambre de compensation

Comment être sûr que l'inconnu à qui j'ai vendu paiera ? On place entre nous un acteur solide, la **contrepartie centrale** (*central counterparty*, **CCP**). Elle devient l'acheteur de chaque vendeur et le vendeur de chaque acheteur. Cette opération s'appelle la **novation**.

<figure><img src="figures/ccp.svg" alt="Avant et après la chambre de compensation"/><figcaption>Sans CCP, chacun doit surveiller tous les autres ; avec elle, un seul lien</figcaption></figure>

Son premier bienfait est la **compensation multilatérale** (*multilateral netting*). A doit 10 à B, B doit 10 à C, C doit 10 à A : tout le monde a des dettes, et personne ne doit rien ! Seule la chambre peut le voir.

Pour se protéger, elle empile les défenses. En cas de défaut d'un membre, elles servent **dans cet ordre** (*default waterfall*) :

1. la **marge initiale** (*initial margin*) du défaillant ;
2. sa contribution au **fonds de défaut** (*default fund*) ;
3. une part du capital de la chambre ;
4. le fonds de défaut des **autres** membres ;
5. des appels supplémentaires, puis le reste du capital.

::: remember
D'abord celui qui a fauté, ensuite la chambre, ensuite tous les autres.
:::

::: question
Alors, plus de risque ?
:::

Il est **concentré**. Les CCP réduisent le risque de contrepartie et rendent le marché plus transparent. En échange, elles sont devenues si grosses que la chute de l'une d'elles serait un désastre. Et leurs appels de marge montent justement quand tout va mal (on dit qu'ils sont **procycliques**), ce qui assèche la liquidité. Sans parler du risque de modèle : si le prix d'un produit rare est mal calculé, la marge l'est aussi.

### Et sans chambre ?

Pour les contrats de gré à gré non compensés, les deux parties se protègent par un **contrat-cadre ISDA** et son annexe de garanties (*credit support annex*, **CSA**) : compensation bilatérale, échange quotidien de garanties. Depuis la crise, les grands acteurs doivent s'échanger une marge **de variation** et une marge **initiale**, même sans chambre.

- **Marge de variation** (*variation margin*) : elle règle la variation de valeur d'**hier**.
- **Marge initiale** : elle couvre ce qui pourrait se passer **pendant** que l'on remplace le défaillant.

### À l'examen

::: exam-question
**Question 1.** Un membre d'une chambre de compensation fait défaut. Sa marge initiale est insuffisante. Quelle ressource est utilisée juste après ?

**A.** Les contributions des autres membres au fonds de défaut.\
**B.** Sa propre contribution au fonds de défaut.\
**C.** Des appels de fonds supplémentaires auprès des membres.\
**D.** Une réduction des gains des positions gagnantes.
:::

::: exam-question
**Question 2.** Une entreprise de transport signe un contrat *forward* pour acheter du gazole dans six mois. Le prix baisse. Quel est le résultat de cette opération ?

**A.** Une perte nette, donc une erreur de gestion.\
**B.** Aucun effet, car elle peut renoncer au contrat.\
**C.** Une perte sur le contrat, compensée par un carburant moins cher.\
**D.** Un gain sur le contrat, car elle achète à un prix plus bas.
:::

::: exam-answer
**Question 1, réponse B** *(M6)*. On épuise d'abord les ressources du défaillant.

**A** : Elles n'interviennent qu'après celles du défaillant et une part du capital de la chambre.\
**C** : C'est l'un des derniers recours.\
**D** : Ce mécanisme extrême n'intervient qu'à la fin.
:::

::: exam-answer
**Question 2, réponse C** *(M4)*. C'est le but d'une couverture : fixer le prix, pas gagner.

**A** : Le prix total payé est celui qu'elle avait choisi ; la décision se juge avant, pas après.\
**B** : Seule une option donne ce droit.\
**D** : Elle s'est engagée à acheter au prix fixé, supérieur au marché.
:::

::: summary
- *Forward*, futures, option, swap. Seul l'acheteur d'une **option** n'est obligé à rien.
- Couvreur, spéculateur, arbitragiste.
- **CCP** : novation, compensation **multilatérale**, marges, fonds de défaut.
- Cascade : marge et fonds **du défaillant**, chambre, fonds des **autres**.
- Le risque ne disparaît pas : il se concentre, et les marges sont **procycliques**.
:::
