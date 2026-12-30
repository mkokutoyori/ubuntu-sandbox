## Trois courbes pour un seul temps

Utiliser **un** rendement pour tous les flux d'une obligation est commode, et un peu faux. Emprunter pour un an et pour dix ans n'a pas le même prix. Chaque date a son taux. Mettons-les en tableau, comme il se doit.

### La courbe des taux au comptant

Un **taux au comptant** (*spot rate*, *zero rate*) est le rendement d'un zéro-coupon. Un seul flux, une seule date, aucune ambiguïté.

| Échéance | Taux au comptant |
|:---:|:---:|
| 1 an | 2,00 % |
| 2 ans | 3,00 % |
| 3 ans | 4,00 % |

Une obligation est un paquet de zéro-coupons. Prix d'un titre de 3 ans au coupon de 5 % :

$$ \frac{5}{1{,}02} + \frac{5}{1{,}03^2} + \frac{105}{1{,}04^3} $$

soit **102,960**. C'est le **prix sans arbitrage** : si l'obligation vaut moins, on l'achète, on la découpe en morceaux et on les revend (*stripping*). Son rendement unique, le YTM, est 3,93 % : une sorte de moyenne des trois taux, très tirée vers le dernier.

### La courbe au pair

Un **taux au pair** (*par rate*) : quel coupon faut-il pour que l'obligation vaille **exactement** 100 ? À 3 ans :

$$ 100 = \frac{c}{1{,}02} + \frac{c}{1{,}03^2} + \frac{100 + c}{1{,}04^3} $$

On isole : c = 100 × (1 − DF~3~) ÷ (DF~1~ + DF~2~ + DF~3~) = **3,948**. (*DF* : facteur d'actualisation, 1 ÷ (1 + r)^t^.)

### La courbe des taux à terme

Un **taux à terme** (*forward rate*) : le taux d'un prêt qui commencera **plus tard**, mais que l'on fixe aujourd'hui. Notation : **« 2y1y »** = dans **2** ans, pour **1** an.

Idée : placer 3 ans d'un coup doit rapporter autant que placer 2 ans, puis 1 an.

$$ (1 + z_3)^3 = (1 + z_2)^2 \times (1 + f_{2,1}) $$

Avec 100 euros, cela se voit mieux. Placés trois ans à 4 %, ils deviennent 112,49. Placés deux ans à 3 %, ils deviennent 106,09, et il reste un an à courir. Pour finir à égalité, cette dernière année doit multiplier 106,09 par 1,0603. Elle doit donc rapporter 6,03 %. Voilà le taux à terme : ni une opinion ni une prévision, juste le nombre qui ferme l'égalité.

- 1y1y = 1,03² ÷ 1,02 − 1 = **4,010 %**
- 2y1y = 1,04³ ÷ 1,03² − 1 = **6,029 %**

Vérification dans l'autre sens : 1,02 × 1,0401 × 1,0603 = 1,1249 = 1,04³. Le taux au comptant est la **moyenne géométrique** des taux à terme. On peut donc valoriser l'obligation avec les seuls taux à terme : 5 ÷ 1,02 + 5 ÷ (1,02 × 1,0401) + … Même prix.

::: question
Le taux à terme prédit-il l'avenir ?
:::

Non. C'est un **point mort** : le taux futur à partir duquel les deux stratégies se valent. Si vous pensez que le taux à un an, dans deux ans, sera **inférieur** à 6,03 %, placez tout de suite pour trois ans.

Et s'il cote autre chose ? Supposons qu'une banque accepte de vous prêter à 5 % seulement, dans deux ans, pour un an. Vous placez 100 euros pour trois ans, et vous les empruntez pour deux ans. Dans deux ans, vous devez 106,09 : la banque vous les prête comme promis, et vous lui devrez 111,39 un an plus tard. Or votre placement vous rendra 112,49. Il vous reste 1,09 euro, sans mise et sans risque. Comme tout le monde ferait de même, le taux de 5 % ne tiendrait pas une journée.

<figure><img src="figures/trois-courbes.svg" alt="Courbes au comptant, au pair et à terme"/><figcaption>Quand la courbe monte, le taux à terme est au-dessus du comptant, et le pair juste en dessous</figcaption></figure>

| Forme de la courbe | Ordre |
|--------------------|-------|
| **montante** | à terme > comptant > pair |
| **plate** | tous égaux |
| **descendante** | à terme < comptant < pair |

Même mécanique qu'une moyenne scolaire : si la moyenne monte, c'est que la dernière note (le taux à terme) était au-dessus.

```python
comptant = [0.02, 0.03, 0.04]
df = [(1 + z) ** -(t + 1) for t, z in enumerate(comptant)]
for t in range(3):
    pair = (1 - df[t]) / sum(df[: t + 1])
    terme = (1.0 if t == 0 else df[t - 1]) / df[t] - 1
    print(f"{t + 1} an(s) : comptant {comptant[t]:.3%}  pair {pair:.3%}  à terme {terme:.3%}")
```

```text
1 an(s) : comptant 2.000%  pair 2.000%  à terme 2.000%
2 an(s) : comptant 3.000%  pair 2.985%  à terme 4.010%
3 an(s) : comptant 4.000%  pair 3.948%  à terme 6.029%
```

### À l'examen

::: exam-question
**Question 1.** Les taux au comptant à 1 et 2 ans sont de 3 % et 4 %. Quel est le prix d'une obligation de 2 ans au coupon annuel de 6 % ?

**A.** 98,003\
**B.** 103,772\
**C.** 103,828
:::

::: exam-question
**Question 2.** Le taux au comptant est de 4 % à 3 ans et de 5 % à 5 ans. Quel est le taux à terme 3y2y ?

**A.** 6,52 %\
**B.** 5,50 %\
**C.** 13,46 %
:::

::: exam-question
**Question 3.** La courbe des taux au comptant est descendante. Quel est le bon ordre, du plus haut au plus bas ?

**A.** Comptant, à terme, pair\
**B.** Pair, comptant, à terme\
**C.** À terme, comptant, pair
:::

::: exam-answer
**Question 1, réponse C** *(O8)*. 6 ÷ 1,03 + 106 ÷ 1,04².

**A** : On a oublié le premier coupon.\
**B** : On a actualisé les deux flux au taux de 2 ans.
:::

::: exam-answer
**Question 2, réponse A** *(O8)*. (1,05⁵ ÷ 1,04³)^1/2^ − 1.

**B** : Une moyenne simple ne respecte pas l'égalité des deux stratégies.\
**C** : C'est le rendement de deux ans : il faut l'annualiser.
:::

::: exam-answer
**Question 3, réponse B** *(O8)*. L'ordre est l'inverse de celui d'une courbe montante.

**A** : Le comptant est toujours entre les deux autres.\
**C** : C'est l'ordre d'une courbe montante.
:::

::: summary
- **Comptant** : un flux, une date. Prix = chaque flux à **son** taux.
- **Pair** : coupon qui donne 100. c = (1 − DF~n~) ÷ ΣDF.
- **À terme** : (1 + z~B~)^B^ = (1 + z~A~)^A^ × (1 + f)^B−A^. « 2y1y » : dans 2 ans, pour 1 an.
- Courbe montante : à terme > comptant > pair.
- Un taux à terme est un point mort, pas une prédiction.
:::
