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

On vous propose une obligation à 95,50 qui versera 4 par an pendant cinq ans, puis 100. Est-ce un bon placement ? Difficile à dire en regardant onze nombres. On aimerait **un seul** taux, comparable à celui d'un livret. On cherche donc le taux unique qui, appliqué à tous les flux, redonne le prix de 95,50. C'est le **rendement à l'échéance** (*yield to maturity*, **YTM**).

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

Deux obligations de même échéance peuvent avoir des rendements différents sans qu'aucune soit mal évaluée. Supposons les taux à 2 % pour un an et 5 % pour deux ans. L'obligation à gros coupon touche une bonne part de son argent dès la première année, au taux de 2 % ; l'autre attend presque tout pour la seconde. Le rendement de la première, qui mélange les deux taux, sera donc un peu plus bas. C'est l'**effet coupon** (*coupon effect*).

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

### Fabriquer une obligation avec deux autres

La loi du prix unique est une promesse ; vérifions qu'elle tient. Nous voulons **reproduire** C (coupon de 3 %, un an) avec A et B. Il faut les mêmes flux aux deux dates.

- **À un an** : seule B paie. Il en faut 101,5 ÷ 103 = **0,9854**.
- **À six mois** : C paie 1,5. B apporte 3 × 0,9854 = 2,9563, c'est trop. On **vend** de l'obligation A : (1,5 − 2,9563) ÷ 102,5 = **−0,01421**.

Coût du panier : 0,9854 × 102,20 − 0,01421 × 101,60 = **99,27**. C'est exactement le prix trouvé plus haut avec les facteurs d'actualisation. Si C cote 99,50, vous savez quoi acheter, quoi vendre, et combien. Commencez toujours par la **dernière** date : elle ne contient qu'une inconnue.

### Ce que l'on gagne vraiment

Une obligation à 5 ans, coupon de 6 %, achetée à 100 : son rendement à l'échéance est de 6 %. Mais les taux tombent aussitôt à 3 %, et chaque coupon est replacé à ce taux. Au bout de cinq ans :

- les coupons, avec leurs intérêts : 31,85 ;
- le capital : 100.

Rendement annuel réel : (131,85 ÷ 100)^1/5^ − 1 = **5,69 %**. Pas 6. Le YTM était une promesse sous condition, et la condition n'a pas été tenue. Une seule obligation échappe à ce problème : la **zéro-coupon**, qui n'a rien à replacer.

### Où est passé mon gain ?

Tamarin achète une obligation à 5 ans, coupon de 4 %, rendement de 4,5 %. Un an plus tard, il reste 4 ans, et le rendement est tombé à 4,2 %.

| Étape | Prix | Gain |
|-------|:----:|:----:|
| achat, à 4,5 % | 97,805 | |
| un an passe, taux **inchangé** | 98,206 | 0,401 |
| le taux **baisse** à 4,2 % | 99,277 | 1,071 |
| coupon reçu | | 4,000 |
| **Total** | | **5,472** |

Le temps a rapporté 4,401 (coupon et glissement), le marché 1,071. Le premier était prévisible. Le second était de la chance, ou du talent : relisez le chapitre 14 avant de choisir.

### L'obligation en pièces détachées

Le Trésor américain autorise à **découper** ses obligations : chaque coupon et le capital deviennent des zéro-coupons séparés, les ***STRIPS***. Une obligation à 10 ans et coupons semestriels donne vingt **C-STRIPS** (les coupons) et un **P-STRIPS** (le *principal*).

La différence compte. Un C-STRIPS peut servir à reconstituer n'importe quelle obligation qui paie à cette date ; un P-STRIPS ne sert qu'à **la sienne**, et son prix suit donc la cherté de cette obligation. Si la somme des morceaux ne vaut pas le tout, on achète le moins cher et l'on vend l'autre : la loi du prix unique, encore elle.

### À l'examen

::: exam-question
**Question 1.** Les facteurs d'actualisation à 6 mois et 1 an sont de 0,9800 et 0,9590. Quel est le prix d'une obligation à un an, de coupon annuel 7 % payé en deux fois, pour un nominal de 100 ?

**A.** 102,76\
**B.** 102,69\
**C.** 109,47\
**D.** 102,61
:::

::: exam-question
**Question 2.** Une obligation a un coupon de 5 % et un rendement à l'échéance de 3,8 %. Que devient son prix si le rendement ne change pas pendant un an ?

**A.** Il reste le même.\
**B.** Il monte vers 100.\
**C.** Il baisse vers 100.\
**D.** Il monte de 3,8 %.
:::

::: exam-question
**Question 3.** Une obligation à un an paie 2 dans six mois et 102 dans un an. Une zéro-coupon à six mois cote 98,5 pour 100, une zéro-coupon à un an 96,5 pour 100. L'obligation cote 101. Que faire ?

**A.** L'acheter, et vendre les zéro-coupons qui la reproduisent.\
**B.** Vendre à la fois l'obligation et les zéro-coupons.\
**C.** La vendre, et acheter les zéro-coupons qui la reproduisent.\
**D.** Ne rien faire, car son prix est proche de 100.
:::

::: exam-question
**Question 4.** Un investisseur achète une obligation à coupons et la garde jusqu'à l'échéance. L'émetteur paie tout. À quelle condition gagne-t-il exactement le rendement à l'échéance ?

**A.** Il achète l'obligation au pair.\
**B.** Le taux de marché monte après l'achat.\
**C.** La courbe des taux est croissante.\
**D.** Il replace chaque coupon à ce même taux.
:::

::: exam-question
**Question 5.** Une obligation du Trésor américain à 5 ans, à coupons semestriels, est entièrement démembrée. Qu'obtient-on ?

**A.** Dix C-STRIPS et un P-STRIPS\
**B.** Neuf C-STRIPS et un P-STRIPS\
**C.** Cinq C-STRIPS et un P-STRIPS\
**D.** Dix C-STRIPS et cinq P-STRIPS
:::

::: exam-answer
**Question 1, réponse B** *(V9)*. Chaque flux est multiplié par le facteur de sa date : 3,5 × 0,9800 + 103,5 × 0,9590.

**A** : Le premier coupon doit aussi être actualisé.\
**C** : Le coupon semestriel est de 3,5, pas de 7.\
**D** : Ce calcul place les deux coupons à la fin de l'année.
:::

::: exam-answer
**Question 2, réponse C** *(V11)*. Elle vaut plus de 100, et son prix se rapproche du nominal avec le temps.

**A** : Un prix constant suppose un coupon égal au rendement.\
**B** : Ce serait le cas d'une obligation cotée sous le pair.\
**D** : Le rendement comprend les coupons ; ici, le prix baisse.
:::

::: exam-answer
**Question 3, réponse A** *(V9)*. Les mêmes flux, achetés en zéro-coupons, coûtent 2 × 0,985 + 102 × 0,965 = 100,40. L'obligation, à 101, est donc trop bon marché.

**B** : On prendrait deux fois le même risque de taux.\
**C** : L'obligation est moins chère que le panier, pas plus chère.\
**D** : Le nominal n'a rien à voir avec l'absence d'arbitrage.
:::

::: exam-answer
**Question 4, réponse D** *(V11)*. C'est l'hypothèse cachée du YTM.

**A** : Le prix d'achat est déjà pris en compte dans le YTM.\
**B** : Il replacerait ses coupons mieux que prévu, et gagnerait davantage.\
**C** : La forme de la courbe ne suffit pas à fixer le taux de replacement.
:::

::: exam-answer
**Question 5, réponse A** *(V9)*. Un titre par coupon, soit 5 × 2, et un pour le capital.

**B** : Le dernier coupon forme lui aussi un titre séparé.\
**C** : Les coupons sont semestriels, donc deux par an.\
**D** : Le capital n'est remboursé qu'une fois.
:::

::: summary
- **Facteur d'actualisation** : prix d'un euro futur. *Bootstrapping* : date par date.
- Même flux, même **prix**. L'écart se fait arbitrer, à la liquidité près.
- **YTM** : un seul taux. Coupon > YTM : au-dessus de 100.
- Le YTM n'est gagné que si l'on garde le titre et replace les coupons au même taux.
- Perpétuité : **C ÷ i**. Gain = portage et glissement + taux + écart.
- Répliquer : commencer par la **dernière** date. Une zéro-coupon n'a **aucun** risque de réinvestissement.
:::
