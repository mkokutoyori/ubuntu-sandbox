## Le prix d'une obligation

Nous voilà revenus à la première phrase du chapitre 2 : la valeur d'un actif est la somme de ses flux futurs, **actualisés**. Une obligation en est l'exemple parfait.

### Les facteurs d'actualisation

Le **facteur d'actualisation** (*discount factor*) d(t) est le prix, aujourd'hui, d'**un euro** payé à la date *t*. On peut les lire directement dans les prix du marché.

{{let d1 = 101.6/102.5}}
{{let d2 = (102.2-3*d1)/103}}
Deux obligations d'État à coupons **semestriels** :

- A : échéance 6 mois, coupon annuel de 5 %, prix 101,60. Elle paie 102,50 dans 6 mois. Donc d(0,5) = 101,60 ÷ 102,50 = **{{= d1 ; 5}}** ;
- B : échéance 1 an, coupon de 6 %, prix 102,20. Elle paie 3, puis 103. Donc 102,20 = 3 × {{= d1 ; 5}} + 103 × d(1), et d(1) = **{{= d2 ; 5}}**.

Cette méthode pas à pas s'appelle le ***bootstrapping*** (rien à voir avec le bootstrap du chapitre 17 ; les financiers manquent d'imagination).

{{let z1 = 2*((1/d2)**0.5-1)}}
On passe du facteur au **taux zéro**. En composition semestrielle : z(1) = 2 × [(1 ÷ d(1))^1/2^ − 1] = **{{= z1*100 ; 2}} %**.

Avec ces deux facteurs, on évalue **n'importe quelle** obligation d'État à un an. Une obligation C au coupon de 3 % vaut 1,5 × {{= d1 ; 5}} + 101,5 × {{= d2 ; 5}} = **{{= 1.5*d1+101.5*d2 ; 2}}**.

::: remember
**Loi du prix unique** (*law of one price*) : deux paniers aux flux identiques ont le même prix. Si C cote moins, on l'achète, et on vend le panier de A et B qui la reproduit.
:::

Dans la réalité, de petits écarts subsistent : certaines obligations, les plus récentes et les plus échangées (*on-the-run*), se vendent un peu plus cher, pour leur **liquidité**.

### Le rendement à l'échéance

On vous propose une obligation à 95,50 qui versera 4 par an pendant cinq ans, puis 100. Est-ce un bon placement ? Difficile à dire en regardant onze nombres. On aimerait **un seul** taux, comparable à celui d'un livret. On cherche donc le taux unique qui, appliqué à tous les flux, redonne le prix de 95,50. C'est le **rendement à l'échéance** (*yield to maturity*, **YTM**).

$$ P = \sum_{k=1}^{2T} \frac{c/2}{(1+y/2)^k} + \frac{100}{(1+y/2)^{2T}} $$

Sur la BA II Plus, c'est `I/Y`. Obligation à 5 ans, coupon de 4 %, prix 95,50, coupons semestriels : `10 N`, `−95.5 PV`, `2 PMT`, `100 FV`, `CPT I/Y`, puis × 2. Résultat : **{{= solve((y) => bond({face:100,coupon:0.04,yield:y,years:5,frequency:2})-95.5, 0, 0.2)*100 ; 2}} %**.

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
- **perpétuité** (*perpetuity*) : pour toujours, C ÷ i. Un paiement de 5 par an à 4 % vaut **{{= 125 ; 0}}**. L'éternité ne coûte pas si cher.

### Le rendement réalisé

{{let rr = (98.4+4)/97-1}}
Achetée à 97, l'obligation a versé 4 et se vend 98,40 un an plus tard. **Rendement brut** (*gross realized return*) : (98,40 + 4) ÷ 97 − 1 = **{{= rr*100 ; 2}} %**. Si l'achat a été financé à 3 %, le **rendement net** est de {{= rr*100-3 ; 2}} %.

D'où vient un gain ? Les gérants découpent :

1. le **portage et glissement** (*carry-roll-down*) : ce que l'on gagne si la courbe des taux ne bouge pas, simplement parce que le temps passe ;
2. les **variations des taux** ;
3. la variation de l'**écart** (*spread*).

L'**écart** d'une obligation est le supplément constant qu'il faut ajouter à tous les taux de référence pour retrouver son prix. Une façon de dire « combien de plus que l'État ».

### Fabriquer une obligation avec deux autres

La loi du prix unique est une promesse ; vérifions qu'elle tient. Nous voulons **reproduire** C (coupon de 3 %, un an) avec A et B. Il faut les mêmes flux aux deux dates.

{{let xfb = 101.5/103}}
{{let xfa = (1.5-3*xfb)/102.5}}
- **À un an** : seule B paie. Il en faut 101,5 ÷ 103 = **{{= xfb ; 4}}**.
- **À six mois** : C paie 1,5. B apporte 3 × {{= xfb ; 4}} = {{= 3*xfb ; 4}}, c'est trop. On **vend** de l'obligation A : (1,5 − {{= 3*xfb ; 4}}) ÷ 102,5 = **{{= xfa ; 5}}**.

Coût du panier : {{= xfb ; 4}} × 102,20 − {{= -xfa ; 5}} × 101,60 = **{{= xfb*102.2+xfa*101.6 ; 2}}**. C'est exactement le prix trouvé plus haut avec les facteurs d'actualisation. Si C cote 99,50, vous savez quoi acheter, quoi vendre, et combien. Commencez toujours par la **dernière** date : elle ne contient qu'une inconnue.

### Ce que l'on gagne vraiment

{{let xfv = [1,2,3,4,5].reduce((s,k)=>s+6*1.03**(5-k),0)}}
{{let xreal = ((100+xfv)/100)**0.2-1}}
Une obligation à 5 ans, coupon de 6 %, achetée à 100 : son rendement à l'échéance est de 6 %. Mais les taux tombent aussitôt à 3 %, et chaque coupon est replacé à ce taux. Au bout de cinq ans :

- les coupons, avec leurs intérêts : {{= xfv ; 2}} ;
- le capital : 100.

Rendement annuel réel : ({{= 100+xfv ; 2}} ÷ 100)^1/5^ − 1 = **{{= xreal*100 ; 2}} %**. Pas 6. Le YTM était une promesse sous condition, et la condition n'a pas été tenue. Une seule obligation échappe à ce problème : la **zéro-coupon**, qui n'a rien à replacer.

### Où est passé mon gain ?

{{let xB = (y,t) => bond({face:100,coupon:0.04,yield:y,years:t})}}
Tamarin achète une obligation à 5 ans, coupon de 4 %, rendement de 4,5 %. Un an plus tard, il reste 4 ans, et le rendement est tombé à 4,2 %.

| Étape | Prix | Gain |
|-------|:----:|:----:|
| achat, à 4,5 % | {{= xB(0.045,5) ; 3}} | |
| un an passe, taux **inchangé** | {{= xB(0.045,4) ; 3}} | {{= xB(0.045,4)-xB(0.045,5) ; 3}} |
| le taux **baisse** à 4,2 % | {{= xB(0.042,4) ; 3}} | {{= xB(0.042,4)-xB(0.045,4) ; 3}} |
| coupon reçu | | {{= 4 ; 3}} |
| **Total** | | **{{= xB(0.042,4)-xB(0.045,5)+4 ; 3}}** |

Le temps a rapporté {{= xB(0.045,4)-xB(0.045,5)+4 ; 3}} (coupon et glissement), le marché {{= xB(0.042,4)-xB(0.045,4) ; 3}}. Le premier était prévisible. Le second était de la chance, ou du talent : relisez le chapitre 14 avant de choisir.

### L'obligation en pièces détachées

Le Trésor américain autorise à **découper** ses obligations : chaque coupon et le capital deviennent des zéro-coupons séparés, les ***STRIPS***. Une obligation à 10 ans et coupons semestriels donne vingt **C-STRIPS** (les coupons) et un **P-STRIPS** (le *principal*).

La différence compte. Un C-STRIPS peut servir à reconstituer n'importe quelle obligation qui paie à cette date ; un P-STRIPS ne sert qu'à **la sienne**, et son prix suit donc la cherté de cette obligation. Si la somme des morceaux ne vaut pas le tout, on achète le moins cher et l'on vend l'autre : la loi du prix unique, encore elle.

### À l'examen

{{drill:ch36}}

::: summary
- **Facteur d'actualisation** : prix d'un euro futur. *Bootstrapping* : date par date.
- Même flux, même **prix**. L'écart se fait arbitrer, à la liquidité près.
- **YTM** : un seul taux. Coupon > YTM : au-dessus de 100.
- Le YTM n'est gagné que si l'on garde le titre et replace les coupons au même taux.
- Perpétuité : **C ÷ i**. Gain = portage et glissement + taux + écart.
- Répliquer : commencer par la **dernière** date. Une zéro-coupon n'a **aucun** risque de réinvestissement.
:::
