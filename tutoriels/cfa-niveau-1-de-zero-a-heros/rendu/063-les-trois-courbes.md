## Un taux différent pour chaque date

Vous demandez à votre banque un prêt d'un an, puis un prêt de vingt ans. Elle ne vous proposera pas le même taux. C'est normal : vingt ans, c'est plus d'incertitude.

Pourtant, au chapitre 61, nous avons actualisé le coupon de l'an prochain et le remboursement de la cinquième année au même taux de 7 %. C'était commode, mais un peu faux. Que se passe-t-il si l'on utilise pour chaque date le taux qui lui correspond ? On obtient un prix plus juste, et l'on découvre au passage un renseignement caché : le taux que le marché associe aujourd'hui à un prêt qui n'a pas encore commencé.

### Le taux pour une seule date

Pour connaître le taux à trois ans, il faudrait un placement qui ne verse rien avant trois ans. Sinon, on mélange plusieurs dates. Ce placement existe : c'est le zéro-coupon. Son rendement s'appelle le **taux au comptant** (*spot rate*, ou *zero rate*). Voici ceux que nous utiliserons dans tout le chapitre.

| Échéance | Taux au comptant |
|:---:|:---:|
| 1 an | 2,00 % |
| 2 ans | 3,00 % |
| 3 ans | 4,00 % |

Calculons maintenant le prix d'une obligation de 3 ans au coupon de 5 %. Elle verse 5, puis 5, puis 105. On actualise chaque somme à son propre taux :

$$ \frac{5}{1{,}02} + \frac{5}{1{,}03^2} + \frac{105}{1{,}04^3} $$

Le total est de **102,960**.

Pourquoi le marché s'aligne-t-il sur ce prix ? Parce que cette obligation est un paquet de trois zéro-coupons. Si elle coûtait moins cher que ses trois morceaux, un négociant l'achèterait, la découperait et revendrait les morceaux avec bénéfice. Ce découpage s'appelle *stripping*. L'arbitrage (chapitre 7) ramène donc le prix à sa place.

Et le rendement à l'échéance, dans tout cela ? C'est le taux unique qui redonnerait le même prix : 3,93 %. C'est une sorte de moyenne des trois taux, très proche du dernier puisque presque tout l'argent arrive à la fin.

### Le coupon qui donne exactement 100

Merisier veut émettre une obligation de 3 ans et la vendre 100, pas 99 ni 101. Quel coupon doit-elle proposer ? Ce coupon s'appelle le **taux au pair** (*par rate*). Il suffit de le chercher dans l'équation du prix, en le notant c :

$$ 100 = \frac{c}{1{,}02} + \frac{c}{1{,}03^2} + \frac{100 + c}{1{,}04^3} $$

Pour écrire moins, on appelle **facteur d'actualisation** la valeur aujourd'hui d'un euro futur : DF~1~ = 1 ÷ 1,02 = 0,9804, DF~2~ = 1 ÷ 1,03² = 0,9426, DF~3~ = 1 ÷ 1,04³ = 0,8890. L'équation devient 100 = c × (DF~1~ + DF~2~ + DF~3~) + 100 × DF~3~. On isole c :

c = 100 × (1 − 0,8890) ÷ (0,9804 + 0,9426 + 0,8890) = **3,948**.

Il faut donc un coupon de 3,95 % environ.

### Le taux d'un prêt futur

Vous avez 100 euros à placer pendant trois ans. Deux chemins sont possibles. Vous pouvez les placer d'un coup pour trois ans. Ou les placer deux ans, puis les replacer un an.

Premier chemin, à 4 % : 100 × 1,04³ = 112,49 euros.

Second chemin : après deux ans à 3 %, vous avez 100 × 1,03² = 106,09 euros. Il reste un an. Combien cette dernière année doit-elle rapporter pour que vous arriviez au même résultat ? Il faut passer de 106,09 à 112,49 : on divise, et l'on trouve 1,0603, donc **6,03 %**.

Ce taux est le **taux à terme** (*forward rate*). C'est le taux d'un prêt qui commencera plus tard, calculé à partir des taux d'aujourd'hui. On le note **2y1y** : dans 2 ans (*2y*), pour 1 an (*1y*). En général :

$$ (1 + z_B)^B = (1 + z_A)^A \times (1 + f)^{B-A} $$

z~A~ et z~B~ sont les taux au comptant pour A et B années, f le taux à terme entre les deux dates. La formule dit que les deux chemins mènent à la même somme.

De la même façon, le taux dans un an pour un an (1y1y) est de 1,03² ÷ 1,02 − 1 = **4,01 %**.

On peut vérifier : 1,02 × 1,0401 × 1,0603 = 1,1249, soit 1,04³. Le taux au comptant à trois ans est donc une moyenne (géométrique) des taux successifs. On pourrait calculer le prix d'une obligation avec les taux à terme et l'on trouverait la même chose.

::: question
Le taux à terme de 6,03 % annonce-t-il que les taux seront à ce niveau dans deux ans ?
:::

Non. C'est un **point d'équilibre**. Si vous pensez que le taux à un an sera **plus faible** que 6,03 % dans deux ans, placez tout de suite pour trois ans. Si vous pensez qu'il sera **plus élevé**, choisissez le second chemin. Le taux à terme vous dit seulement à partir d'où votre avis change la décision.

Il existe d'ailleurs une bonne raison pour qu'on ne puisse pas vous proposer autre chose. Supposons qu'une banque s'engage à vous prêter dans deux ans, pour un an, à 5 % seulement. Empruntez 100 euros pour deux ans à 3 %, et placez-les pour trois ans à 4 %. Dans deux ans, vous devez 106,09 euros : la banque vous les prête comme promis. Un an plus tard, vous lui devez 106,09 × 1,05 = 111,39 euros, et votre placement vous en rend 112,49. Vous gagnez 1,09 euro sans avoir rien mis. Avec des millions, tout le monde se précipiterait, et ce taux disparaîtrait.

### Comparer les trois courbes

Plaçons nos trois sortes de taux sur un même dessin.

<figure><img src="figures/trois-courbes.svg" alt="Courbes au comptant, au pair et à terme"/><figcaption>Quand la courbe monte, le taux à terme est le plus haut, puis le comptant, puis le pair</figcaption></figure>

Pourquoi le taux à terme est-il au-dessus ? Pensez à une moyenne scolaire. Si votre moyenne passe de 12 à 13, c'est que votre dernière note était supérieure à 13. Ici, le taux au comptant est la moyenne, et le taux à terme est la dernière note. Quand la moyenne monte, la dernière note est au-dessus. Quand elle descend, elle est au-dessous.

Le taux au pair, lui, est légèrement tiré vers les premières années à cause des coupons. Si les taux courts sont plus faibles, il est donc un peu sous le taux au comptant.

| Forme de la courbe | Du plus haut au plus bas |
|--------------------|-------|
| montante | à terme, comptant, pair |
| plate | les trois sont égaux |
| descendante | pair, comptant, à terme |

Le programme calcule le tout à partir des seuls taux au comptant.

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
**Question 1, réponse C** *(O8)*. Chaque flux est actualisé au taux de sa propre date : 6 ÷ 1,03 + 106 ÷ 1,04².

**A** : On a oublié le premier coupon.\
**B** : On a actualisé les deux flux au taux de 2 ans.
:::

::: exam-answer
**Question 2, réponse A** *(O8)*. On compare un placement de cinq ans à un placement de trois ans, puis on ramène l'écart à une année : (1,05⁵ ÷ 1,04³)^1/2^ − 1.

**B** : Une moyenne simple ne respecte pas l'égalité des deux stratégies.\
**C** : C'est le rendement de deux ans : il faut l'annualiser.
:::

::: exam-answer
**Question 3, réponse B** *(O8)*. L'ordre est l'inverse de celui d'une courbe montante.

**A** : Le comptant est toujours entre les deux autres.\
**C** : C'est l'ordre d'une courbe montante.
:::

Nous savons calculer un prix, avec un taux ou avec plusieurs. Mais ces taux changent tous les jours. La question suivante est donc : à quel point dois-je m'en inquiéter ?

::: summary
- **Comptant** : taux d'un zéro-coupon. Prix = chaque flux actualisé à **son** taux.
- **Pair** : coupon qui donne un prix de 100. c = (1 − DF~n~) ÷ somme des DF.
- **À terme** : (1 + z~B~)^B^ = (1 + z~A~)^A^ × (1 + f)^B−A^. « 2y1y » : dans 2 ans, pour 1 an.
- Le taux à terme est un point d'équilibre, pas une prévision.
- Courbe montante : à terme > comptant > pair. Descendante : l'inverse.
:::
