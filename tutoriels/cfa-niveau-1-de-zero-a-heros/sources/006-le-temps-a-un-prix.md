## Le temps a un prix

Préférez-vous 100 euros aujourd'hui ou 100 euros dans un an ? Aujourd'hui, bien sûr : vous pourriez les placer. Voilà. Vous venez de comprendre l'idée centrale de la finance. Le reste du chapitre ne fait que l'écrire proprement.

### Avancer et reculer dans le temps

À 5 % par an, 100 euros d'aujourd'hui valent 105 euros dans un an. Donc 105 euros dans un an valent 100 euros **aujourd'hui**.

$$ FV = PV\,(1+r)^n \qquad PV = \frac{FV}{(1+r)^n} $$

Reculer s'appelle **actualiser** (*discounting*). Le taux r est le taux d'actualisation.

::: remember
On n'additionne **jamais** deux sommes de dates différentes. On les ramène d'abord à la même date. C'est un contrôle de types : `euros@2027` et `euros@2030` ne sont pas compatibles sans conversion.
:::

1 000 euros dans 5 ans, à 6 % : 1 000 ÷ 1,06^5^ = **{{= 1000/1.06**5 ; 2}}**. Plus c'est loin, moins cela vaut ; plus le taux est haut, moins cela vaut.

### Une obligation à coupon zéro, puis une vraie

Une obligation **zéro-coupon** (*zero-coupon bond*) ne verse rien avant la fin. Celle qui rembourse 1 000 dans 5 ans, si l'on exige 6 %, vaut donc {{= 1000/1.06**5 ; 2}}. Terminé : vous savez évaluer une obligation.

Une obligation à **coupons** verse un intérêt régulier, puis rembourse. Merisier émet une obligation de 1 000 euros sur 4 ans, au coupon de 5 % par an. Les investisseurs exigent 6 %.

| Année | Flux | Diviseur | Valeur aujourd'hui |
|:-----:|:----:|:--------:|:------------------:|
| 1 | 50 | 1,06 | {{= 50/1.06 ; 2}} |
| 2 | 50 | 1,06² | {{= 50/1.06**2 ; 2}} |
| 3 | 50 | 1,06³ | {{= 50/1.06**3 ; 2}} |
| 4 | 1 050 | 1,06⁴ | {{= 1050/1.06**4 ; 2}} |
| **Total** | | | **{{= bond({face:1000,coupon:0.05,yield:0.06,years:4}) ; 2}}** |

Moins de 1 000. Logique : elle paie 5 quand on demande 6, il faut un rabais. Touches : `4` `N` · `6` `I/Y` · `50` `PMT` · `1000` `FV` · `CPT` `PV`.

### Annuités et rentes perpétuelles

Des versements **égaux** à intervalles réguliers forment une **annuité** (*annuity*) :

$$ PV = A \times \frac{1 - (1+r)^{-n}}{r} $$

Et si les versements ne s'arrêtaient **jamais** ? C'est une **rente perpétuelle** (*perpetuity*). La somme est infinie, mais chaque terme est plus petit que le précédent, et la série converge :

$$ PV = \frac{A}{r} $$

40 euros par an pour toujours, à 5 % : 40 ÷ 0,05 = **{{= 40/0.05 ; 0}}** euros. Vérification intuitive : placez 800 euros à 5 %, vous touchez 40 euros par an sans jamais entamer le capital.

```python
for annees in (10, 50, 100, 300):
    print(annees, "ans :", round(sum(40 / 1.05 ** t for t in range(1, annees + 1)), 2))
```

{{output}}

L'éternité, en finance, dure environ un siècle.

::: warning
Ces formules donnent la valeur **une période avant** le premier versement. Une rente dont le premier paiement tombe dans 4 ans, valorisée par A ÷ r, donne une valeur à l'année **3**. Il faut encore l'actualiser de 3 ans. C'est l'erreur de décalage d'indice (*off-by-one*) de la finance.
:::

Si le premier versement tombe **aujourd'hui**, c'est une annuité **de début de période** (*annuity due*). Elle vaut (1 + r) fois l'annuité ordinaire.

### L'action, une rente qui grandit

Une action ne rembourse jamais. Que vaut-elle ? La somme de ses dividendes futurs, actualisés. Trois hypothèses, trois formules.

**Dividende constant.** Une action de préférence (*preferred stock*) promet 3 euros par an, sans fin. Exigence : 7,5 %. Valeur : 3 ÷ 0,075 = **{{= 3/0.075 ; 0}}** euros.

**Dividende qui croît au taux g.** C'est le modèle de **Gordon** (*constant growth*) :

$$ PV = \frac{D_1}{r - g} = \frac{D_0(1+g)}{r-g} \qquad (r > g) $$

Le dividende vient d'être versé : 2 euros. Il croît de 4 % par an, l'exigence est de 9 %. Valeur : 2,08 ÷ 0,05 = **{{= 2.08/0.05 ; 2}}** euros.

::: error
Mettre D~0~ au numérateur. 2 ÷ 0,05 = 40, faux. Le dividende déjà versé ne reviendra pas : le premier que vous toucherez est D~1~.
:::

**Croissance en deux temps.** Merisier va grandir vite, puis se calmer. Dividende de 1 euro, +20 % pendant 2 ans, puis +4 % pour toujours, exigence de 9 %.

{{let d1 = 1.2}}
{{let d2 = 1.44}}
{{let d3 = 1.44*1.04}}
1. D~1~ = {{= d1 ; 2}}, D~2~ = {{= d2 ; 2}}, puis D~3~ = 1,44 × 1,04 = {{= d3 ; 4}}.
2. À l'année 2, le reste de la vie de l'action vaut D~3~ ÷ (r − g) = {{= d3/0.05 ; 2}}. C'est la **valeur terminale** (*terminal value*).
3. On ramène tout : 1,20 ÷ 1,09 + (1,44 + {{= d3/0.05 ; 2}}) ÷ 1,09² = **{{= d1/1.09+(d2+d3/0.05)/1.09**2 ; 2}}** euros.

Regardez bien : la valeur terminale fait {{= (d3/0.05)/1.09**2/(d1/1.09+(d2+d3/0.05)/1.09**2)*100 ; 0}} % du total. La valeur d'une action dépend surtout de ce qui se passera **après** ce que l'on sait prévoir. Voilà pourquoi les analystes ne sont pas d'accord.

### Dans l'autre sens : que dit le prix ?

On connaît le prix, on cherche le taux. C'est du *reverse engineering*.

**Rendement implicite d'une obligation.** Zéro-coupon à 820 euros, 1 000 dans 4 ans : (1 000 ÷ 820)^1/4^ − 1 = **{{= ((1000/820)**0.25-1)*100 ; 2}} %**. Avec des coupons, on demande `CPT` `I/Y`. Ce taux s'appelle le **rendement à l'échéance** (*yield-to-maturity*, YTM).

**Rendement exigé d'une action.** De Gordon, on tire :

$$ r = \frac{D_1}{P} + g $$

Dividende attendu de 1,50 euro, prix de 30, croissance de 4 % : 5 % + 4 % = **{{= 9 ; 0}} %**. Rendement du dividende, plus croissance.

**Croissance implicite.** g = r − D~1~ ÷ P. Le marché exige 10 % : il compte donc sur 10 − 5 = **{{= 5 ; 0}} %** de croissance éternelle. La question devient : est-ce crédible ? Une entreprise qui grandirait éternellement plus vite que l'économie finirait par la dépasser.

**PER implicite.** En divisant Gordon par le bénéfice par action attendu E~1~ :

$$ \frac{P}{E_1} = \frac{D_1/E_1}{r-g} $$

Part du bénéfice distribuée de 40 %, r = 9 %, g = 5 % : l'action devrait valoir 0,40 ÷ 0,04 = **{{= 10 ; 0}}** fois son bénéfice. Merisier se vend 16 fois. Le marché attend donc davantage. Gardez cela en tête.

### À l'examen

{{drill:ch006}}

::: summary
- PV = FV ÷ (1 + r)^n^. On n'additionne que des sommes **de même date**.
- Annuité : A × [1 − (1 + r)^−n^] ÷ r. Rente perpétuelle : A ÷ r. La valeur tombe **une période avant** le premier flux.
- Gordon : D~1~ ÷ (r − g), avec **D~1~**, et r > g.
- Croissance en plusieurs temps : flux un par un, puis valeur terminale, elle aussi actualisée.
- À l'envers : r = D~1~/P + g ; PER = taux de distribution ÷ (r − g).
:::
