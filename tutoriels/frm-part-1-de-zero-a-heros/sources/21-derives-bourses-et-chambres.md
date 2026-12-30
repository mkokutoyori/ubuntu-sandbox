## Les dérivés, la bourse et la chambre

Un **produit dérivé** (*derivative*) est un contrat dont la valeur dépend d'autre chose : une action, un taux, un baril, la météo. Cet autre chose s'appelle le **sous-jacent** (*underlying*).

### Les quatre grandes familles

Verrières aura besoin de cuivre dans six mois, et craint que son prix ne monte.

- Elle signe avec son fournisseur : « j'achète à 80, dans six mois ». C'est un ***forward***.
- Elle fait la même chose en bourse, avec un contrat identique pour tout le monde : ce sont des **futures**.
- Elle paie 3 pour pouvoir acheter à 80, **si elle le veut** : c'est une **option**.
- Elle achète du cuivre chaque mois pendant cinq ans. Elle convient avec une banque de payer chaque mois 80, et de recevoir chaque mois le prix du marché : c'est un **swap**.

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

Pourquoi deux marges ? Tamarin et une autre banque ont signé un swap. Hier, il a pris 2 millions de valeur en faveur de Tamarin : l'autre banque lui remet 2 millions. C'est la **marge de variation** (*variation margin*), qui règle le passé.

Ce matin, l'autre banque fait faillite. Il faut dix jours à Tamarin pour trouver un remplaçant, et pendant ces dix jours le swap peut encore bouger de 3 millions. Le dépôt prévu pour cela est la **marge initiale**. Elle ne règle rien : elle attend le pire.

### Trois façons de vivre la même année

Verrières SA achètera 100 000 unités de gaz dans un an, à 50 euros aujourd'hui. Trois directrices financières, trois caractères :

- la première ne fait **rien** ;
- la deuxième signe un ***forward*** à 52 ;
- la troisième achète un ***call*** de prix d'exercice 52, pour une prime de 3.

{{let xcall = (s) => s-max(s-52,0)+3}}
| Prix dans un an | Sans rien | *Forward* | *Call* |
|:---------------:|:---------:|:---------:|:------:|
| 40 | 40 | 52 | {{= xcall(40) ; 0}} |
| 52 | 52 | 52 | {{= xcall(52) ; 0}} |
| 70 | 70 | 52 | {{= xcall(70) ; 0}} |

Le *forward* rend le prix **certain**, pour le meilleur et pour le pire. Le *call* fixe un **plafond**, et laisse profiter de la baisse ; ce confort coûte 3, quoi qu'il arrive. Aucune des trois n'a tort. Mais seule la première pourra faire faillite à cause de la météo.

### Le levier, cette loupe

Malik a 10 000 euros et croit à la hausse d'une action qui vaut 100. Un *call* à 100 coûte 5.

| L'action finit à | 100 actions | 2 000 *calls* |
|:----------------:|:-----------:|:-------------:|
| 115 | +{{= 1500 ; 0}} | **+{{= 2000*15-10000 ; 0}}** |
| 105 | +{{= 500 ; 0}} | {{= 2000*5-10000 ; 0}} |
| 98 | {{= -200 ; 0}} | **{{= -10000 ; 0}}** |

Avec les options, une baisse de 2 % lui coûte **tout**. La loupe grossit dans les deux sens, et elle a oublié de le lui dire.

### La compensation, en trois lignes

Trois banques se doivent de l'argent : A doit 60 à B, B doit 45 à C, C doit 50 à A.

- **Sans** chambre : 60 + 45 + 50 = **{{= 155 ; 0}}** à faire circuler, et trois risques de contrepartie.
- **Avec** : A doit 60 et reçoit 50, soit −10. B reçoit 60 et doit 45, soit +15. C reçoit 45 et doit 50, soit −5.

La chambre encaisse 10 de A et 5 de C, et verse 15 à B. **{{= 15 ; 0}}** en tout, au lieu de 155. La somme des positions nettes est toujours zéro : c'est votre vérification.

::: info
La compensation **bilatérale** n'aurait rien donné ici, puisque aucune paire ne se doit de l'argent dans les deux sens. C'est tout l'intérêt d'une vue d'ensemble. Attention pourtant : si l'on compense chaque produit dans une chambre **différente**, on peut perdre d'un côté la compensation que l'on gagne de l'autre.
:::

### Ceux qui n'ont pas leur carte de membre

Une petite entreprise n'entre pas à la chambre : elle passe par un **membre compensateur** (*clearing member*). Les risques ne sont pas les mêmes :

| | Membre | Non-membre |
|---|---|---|
| Défaut d'un **autre** membre | y laisse sa part du fonds de défaut, et peut être appelé au-delà | ne contribue pas au fonds |
| Défaut de **son** membre | sans objet | ses positions doivent être transférées à un autre, ou fermées ; ses garanties peuvent être bloquées |
| Marges | versées à la chambre | versées au membre, qui peut demander **plus** que la chambre |

Autre personnage du gré à gré : le **véhicule spécial** (*special purpose vehicle*, SPV). Une banque y loge des actifs, à l'écart de sa propre faillite, pour que ses contreparties soient payées même si elle tombe. L'idée est bonne ; sa faiblesse est **juridique**. Un tribunal peut décider que le véhicule et la banque ne font qu'un.

### À l'examen

{{drill:ch21}}

::: summary
- *Forward*, futures, option, swap. Seul l'acheteur d'une **option** n'est obligé à rien.
- Couvreur, spéculateur, arbitragiste.
- **CCP** : novation, compensation **multilatérale**, marges, fonds de défaut.
- Cascade : marge et fonds **du défaillant**, chambre, fonds des **autres**.
- Le risque ne disparaît pas : il se concentre, et les marges sont **procycliques**.
:::
