## Le prix d'une obligation

Nous voilà revenus à la première phrase du chapitre 2 : la valeur d'un actif est la somme de ses flux futurs, **actualisés**. Une obligation en est l'exemple parfait.

### Les facteurs d'actualisation

Le **facteur d'actualisation** (*discount factor*) d(t) est le prix, aujourd'hui, d'**un euro** payé à la date *t*. On peut les lire directement dans les prix du marché.

Deux obligations d'État à coupons **semestriels** :

- A : échéance 6 mois, coupon annuel de 5 %, prix 101,60. Elle paie 102,50 dans 6 mois. Donc d(0,5) = 101,60 ÷ 102,50 = **0,99122** ;
- B : échéance 1 an, coupon de 6 %, prix 102,20. Elle paie 3, puis 103. Donc 102,20 = 3 × 0,99122 + 103 × d(1), et d(1) = **0,96336**.

Cette méthode pas à pas s'appelle le ***bootstrapping*** (rien à voir avec le bootstrap du chapitre 17 ; les financiers manquent d'imagination).

On passe du facteur au **taux zéro**. En composition semestrielle : z(1) = 2 × [(1 ÷ d(1))^1/2^ − 1] = **3,77 %**.

Avec ces deux facteurs, on évalue **n'importe quelle** obligation d'État à un an. Une obligation C au coupon de 3 % vaut 1,5 × 0,99122 + 101,5 × 0,96336 = **99,27**.

::: remember
**Loi du prix unique** (*law of one price*) : deux paniers aux flux identiques ont le même prix. Si C cote moins, on l'achète, et on vend le panier de A et B qui la reproduit.
:::

Dans la réalité, de petits écarts subsistent : certaines obligations, les plus récentes et les plus échangées (*on-the-run*), se vendent un peu plus cher, pour leur **liquidité**.

### Le rendement à l'échéance

Au lieu d'un taux différent par date, on peut chercher **un seul** taux qui redonne le prix : c'est le **rendement à l'échéance** (*yield to maturity*, YTM).

$$ P = \sum_{k=1}^{2T} \frac{c/2}{(1+y/2)^k} + \frac{100}{(1+y/2)^{2T}} $$

Sur la BA II Plus, c'est `I/Y`. Obligation à 5 ans, coupon de 4 %, prix 95,50, coupons semestriels : `10 N`, `−95.5 PV`, `2 PMT`, `100 FV`, `CPT I/Y`, puis × 2. Résultat : **5,03 %**.

Trois phrases à savoir :

- coupon **=** rendement : l'obligation vaut **100**, « au pair » (*par*) ;
- coupon **>** rendement : elle vaut **plus** de 100 (*premium*) ;
- coupon **<** rendement : elle vaut **moins** de 100 (*discount*).

Et si le rendement ne change pas, le prix se rapproche de 100 à mesure que l'échéance approche (*pull to par*).

::: warning
Le rendement à l'échéance n'est **pas** ce que vous gagnerez. Il suppose que vous gardez le titre jusqu'au bout, et que vous replacez chaque coupon à **ce même taux**. C'est le risque de **réinvestissement** (*reinvestment risk*).
:::

Deux obligations de même échéance mais de coupons différents peuvent avoir des rendements différents sans qu'aucune soit mal évaluée. C'est l'**effet coupon** (*coupon effect*).

### Les formules raccourcies

- **Annuité** (*annuity*) : un paiement *C* pendant *n* périodes vaut C × [1 − (1 + i)^−n^] ÷ i ;
- **perpétuité** (*perpetuity*) : pour toujours, C ÷ i. Un paiement de 5 par an à 4 % vaut **125**. L'éternité ne coûte pas si cher.

### Le rendement réalisé

Achetée à 97, l'obligation a versé 4 et se vend 98,40 un an plus tard. **Rendement brut** (*gross realized return*) : (98,40 + 4) ÷ 97 − 1 = **5,57 %**. Si l'achat a été financé à 3 %, le **rendement net** est de 2,57 %.

D'où vient un gain ? Les gérants découpent :

1. le **portage et glissement** (*carry-roll-down*) : ce que l'on gagne si la courbe des taux ne bouge pas, simplement parce que le temps passe ;
2. les **variations des taux** ;
3. la variation de l'**écart** (*spread*).

L'**écart** d'une obligation est le supplément constant qu'il faut ajouter à tous les taux de référence pour retrouver son prix. Une façon de dire « combien de plus que l'État ».

### À l'examen

::: exam-question
**Question 1.** Les facteurs d'actualisation à 6 mois et 1 an sont de 0,9800 et 0,9590. Quel est le prix d'une obligation à un an, de coupon annuel 7 % payé en deux fois, pour un nominal de 100 ?

**A.** 109,47\
**B.** 102,61\
**C.** 102,69\
**D.** 102,76
:::

::: exam-question
**Question 2.** Une obligation a un coupon de 5 % et un rendement à l'échéance de 3,8 %. Que devient son prix si le rendement ne change pas pendant un an ?

**A.** Il reste le même.\
**B.** Il baisse vers 100.\
**C.** Il monte de 3,8 %.\
**D.** Il monte vers 100.
:::

::: exam-answer
**Question 1, réponse C** *(V9)*. 3,5 × 0,9800 + 103,5 × 0,9590.

**A** : Le coupon semestriel est de 3,5, pas de 7.\
**B** : Ce calcul place les deux coupons à la fin de l'année.\
**D** : Le premier coupon doit aussi être actualisé.
:::

::: exam-answer
**Question 2, réponse B** *(V11)*. Elle vaut plus de 100, et son prix se rapproche du nominal avec le temps.

**A** : Un prix constant suppose un coupon égal au rendement.\
**C** : Le rendement comprend les coupons ; ici, le prix baisse.\
**D** : Ce serait le cas d'une obligation cotée sous le pair.
:::

::: summary
- **Facteur d'actualisation** : prix d'un euro futur. *Bootstrapping* : date par date.
- Même flux, même **prix**. L'écart se fait arbitrer, à la liquidité près.
- **YTM** : un seul taux. Coupon > YTM : au-dessus de 100.
- Le YTM n'est gagné que si l'on garde le titre et replace les coupons au même taux.
- Perpétuité : **C ÷ i**. Gain = portage et glissement + taux + écart.
:::
