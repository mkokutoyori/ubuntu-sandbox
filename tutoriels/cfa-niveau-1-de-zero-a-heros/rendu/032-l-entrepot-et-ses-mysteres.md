## Les stocks : combien a coûté ce que l'on vient de vendre ?

L'entrepôt de Merisier contient des moyeux de roue, tous identiques. Certains ont été achetés en janvier à 10 euros, d'autres en mai à 12, les derniers en septembre à 15. Un client en achète un à 20 euros. Quel bénéfice a-t-on fait : 10 euros, 8 ou 5 ?

Les moyeux sont mélangés, et personne ne sait lequel est parti. Il faut donc une **règle**. Plusieurs sont admises, et le bénéfice de l'entreprise change selon celle qu'elle choisit. Ce chapitre explique ces règles, ce qu'elles changent, et comment repérer un stock qui se porte mal.

### Trois règles possibles

Faisons les comptes sur l'année. Merisier a acheté 300 moyeux.

| Achats | Quantité | Prix unitaire | Coût |
|--------|:---:|:---:|:---:|
| Janvier | 100 | 10 | 1 000 |
| Mai | 100 | 12 | 1 200 |
| Septembre | 100 | 15 | 1 500 |

Cela fait 3 700 euros. Elle en vend 200, il en reste 100. Il faut partager les 3 700 euros entre ce qui est vendu, qui va dans le compte de résultat sous le nom de coût des ventes, et ce qui reste, qui figure au bilan.

$$ \text{stock initial} + \text{achats} = \text{coût des ventes} + \text{stock final} $$

**Première règle : on suppose que les plus anciens partent d'abord.** On l'appelle « premier entré, premier sorti » (*first in, first out*), abrégé **FIFO**. Les 200 vendus sont ceux de janvier et de mai : coût des ventes = 1 000 + 1 200 = **2 200**. Il reste ceux de septembre : **1 500**.

**Deuxième règle : on suppose que les plus récents partent d'abord.** C'est « dernier entré, premier sorti » (*last in, first out*), abrégé **LIFO**. Les 200 vendus sont ceux de septembre et de mai : 1 500 + 1 200 = **2 700**. Il reste ceux de janvier : **1 000**.

**Troisième règle : on fait la moyenne.** C'est le **coût moyen pondéré** (*weighted average cost*). Chaque moyeu coûte 3 700 ÷ 300 = 12,33 euros. Coût des ventes : **2 467**. Stock : **1 233**.

Si vous programmez, FIFO est une file d'attente et LIFO une pile.

::: warning
Ces règles portent sur les **coûts**, pas sur les cartons. Un magasin peut vendre en premier ses plus vieux moyeux et compter en LIFO. Et surtout : le **LIFO est interdit par les IFRS**. On ne le rencontre que dans les entreprises qui suivent les US GAAP.
:::

### Ce que cela change quand les prix montent

Dans notre exemple, les prix ont augmenté d'un achat à l'autre, ce qui est courant. Avec FIFO, on compte les vieux coûts, plus bas, donc le bénéfice est plus élevé. Avec LIFO, on compte les coûts récents, donc le bénéfice est plus faible.

::: question
Pourquoi une entreprise américaine choisirait-elle d'afficher un bénéfice plus faible ?
:::

Pour payer moins d'**impôt**. Les moyeux achetés, l'argent dépensé et l'argent encaissé sont les mêmes dans les deux cas. La seule différence d'argent réel est l'impôt. Avec LIFO, l'entreprise garde donc plus de trésorerie, tout en affichant moins de bénéfice.

Les autres effets s'en déduisent. Prenez le temps de vérifier chaque ligne à partir de l'exemple.

| Quand les prix **montent** | FIFO | LIFO |
|---|:---:|:---:|
| Coût des ventes | plus bas | plus haut |
| Bénéfice et impôt | plus hauts | plus bas |
| Flux d'exploitation | plus bas | plus haut |
| Stock au bilan | plus haut | plus bas |
| Liquidité générale (actifs courants ÷ dettes courantes) | plus haute | plus basse |

Quand les prix baissent, tout s'inverse. Le coût moyen donne toujours un résultat intermédiaire.

Laquelle de ces règles décrit le mieux la réalité ? Aucune ne gagne partout. Avec FIFO, le stock au bilan est évalué aux prix récents : le **bilan** est réaliste. Avec LIFO, ce sont les coûts récents qui sont comparés aux ventes : le **résultat** est réaliste, mais le stock est évalué à des prix parfois très anciens.

### Rendre comparables deux entreprises

Vous comparez une entreprise européenne au FIFO et une américaine au LIFO. Il faut les ramener à la même règle. Heureusement, celles qui utilisent le LIFO publient l'écart avec le FIFO, appelé **réserve LIFO**. On corrige ainsi :

- stock FIFO = stock LIFO + réserve ;
- coût des ventes FIFO = coût des ventes LIFO − **augmentation** de la réserve pendant l'année.

Il y a un cas à surveiller. Une entreprise au LIFO dont l'entrepôt se vide finit par vendre, dans les comptes, des pièces achetées il y a vingt ans à un prix dérisoire. Son bénéfice bondit, une seule fois, sans que rien ne se soit amélioré. C'est la **liquidation LIFO** (*LIFO liquidation*).

### Quand un stock perd de sa valeur

Merisier a encore un vélo d'un modèle rappelé l'an dernier. Il a coûté 400 euros à fabriquer. On ne pourra le vendre que 380 euros, après 30 euros de réparation. On en tirera donc 350 euros. Peut-on continuer à écrire 400 au bilan ? Non : l'actif serait surévalué.

La règle est de retenir le **plus bas** de deux montants : le coût, et ce que l'on tirera réellement de la vente, appelé la **valeur nette de réalisation** (*net realisable value*, NRV).

$$ NRV = \text{prix de vente estimé} - \text{coûts pour terminer et vendre} $$

Ici, 380 − 30 = **350**. Le stock est ramené à 350, et la perte de **50** passe dans le résultat dès maintenant, avant la vente.

Si le prix du marché remonte ensuite, les IFRS permettent de revenir en arrière, sans dépasser le coût d'origine. Les US GAAP ne le permettent pas.

::: warning
Suivons ce vélo l'année suivante. Il est vendu, et son coût n'est plus que de 350. La marge paraît meilleure. Une entreprise qui déprécie **trop** ses stocks pendant une mauvaise année se prépare donc de beaux bénéfices pour la suite. On parle parfois de « grand bain » : tant qu'à annoncer une mauvaise année, on y met toutes les pertes possibles.
:::

### Ce que les stocks révèlent

Quand les vélos finis s'accumulent plus vite que les ventes, c'est souvent que l'on n'arrive plus à les vendre. Quand ce sont les matières premières qui augmentent, c'est plutôt que l'entreprise se prépare à produire davantage. Les notes donnent la répartition entre **matières premières**, **en-cours** de fabrication et **produits finis**. Il faut aller la voir.

Regardons Merisier. Ses ventes ont augmenté de 11,1 % et ses stocks de 15,4 %. L'écart mérite une question.

On peut aussi calculer combien de jours de ventes attendent dans l'entrepôt. Le stock moyen est de (26 + 30) ÷ 2 = 28 millions. Merisier vend des vélos qui lui coûtent 118 millions par an, soit 118 ÷ 365 par jour. Le stock représente donc :

$$ DOH = \frac{\text{stock moyen}}{\text{coût des ventes}} \times 365 $$

28 ÷ 118 × 365 = **87 jours** (*days of inventory on hand*, jours de stock disponibles). Presque trois mois.

Est-ce inquiétant ? L'analyste ouvre les notes. La hausse vient surtout des matières premières : des pièces commandées pour le futur vélo cargo. L'explication tient. Elle répond aussi à la question laissée en suspens au chapitre 27 : la marge brute n'a pas été gonflée par des vélos invendus que l'on aurait oublié de déprécier.

### À l'examen

::: exam-question
**Question 1.** Une entreprise commence avec 10 unités à 5, puis achète 20 unités à 6 et 10 unités à 8. Elle en vend 25. Quel est le coût des ventes en FIFO ?

**A.** 170\
**B.** 156,25\
**C.** 140
:::

::: exam-question
**Question 2.** Les prix d'achat augmentent. Par rapport au LIFO, une entreprise au FIFO présente :

**A.** un flux d'exploitation plus faible.\
**B.** un stock plus faible.\
**C.** un coût des ventes plus élevé.
:::

::: exam-question
**Question 3.** Un stock a coûté 70. Son prix de vente estimé est de 75, avec 12 de frais pour l'achever et le vendre. Sous IFRS, à combien figure-t-il au bilan ?

**A.** 75\
**B.** 63\
**C.** 70
:::

::: exam-answer
**Question 1, réponse C** *(C6)*. En FIFO, les unités les plus anciennes sortent en premier : 10 à 5, puis 15 à 6.

**A** : C'est le coût en LIFO : 10 × 8 + 15 × 6.\
**B** : C'est le coût moyen pondéré : 25 × 250 ÷ 40.
:::

::: exam-answer
**Question 2, réponse A** *(C6)*. Son bénéfice plus élevé entraîne plus d'impôt, seule différence d'argent.

**B** : Le stock FIFO contient les coûts les plus récents, donc les plus élevés.\
**C** : Les unités vendues sont les plus anciennes, donc les moins chères : le coût des ventes est plus faible.
:::

::: exam-answer
**Question 3, réponse B** *(C6)*. La valeur nette de réalisation, 75 − 12, est inférieure au coût.

**A** : Il faut retirer les frais nécessaires à la vente.\
**C** : On retient le plus bas des deux montants, pas le coût.
:::

Un stock reste quelques mois dans l'entreprise. Une machine y reste dix ans. Comment compter quelque chose qui s'use aussi lentement ? C'est l'objet du chapitre suivant.

::: summary
- Stock initial + achats = coût des ventes + stock final.
- **FIFO** : les plus anciens d'abord. **LIFO** : les plus récents d'abord, interdit en IFRS. **Coût moyen** : entre les deux.
- Prix en hausse : FIFO donne plus de bénéfice et un stock plus haut ; LIFO donne moins d'impôt et plus de trésorerie.
- Stock au bilan : le plus bas du coût et de la **NRV** (prix de vente − frais). Reprise possible en IFRS, pas en US GAAP.
- Jours de stock = stock moyen ÷ coût des ventes × 365.
- Des produits finis qui augmentent plus vite que les ventes : poser la question.
:::
