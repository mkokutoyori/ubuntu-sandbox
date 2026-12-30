## Un prix, combien de rendements ?

Salomé dit « 6,1 ». Le négociant dit « 6,0 ». Idriss dit « 6,2 ». Ils parlent de la même obligation, au même instant. Ils ont tous raison.

### Changer de période

Un rendement annuel dépend du nombre de compositions par an, sa **périodicité** (*periodicity*). Pour comparer, on convertit :

$$ \left(1 + \frac{APR_m}{m}\right)^m = \left(1 + \frac{APR_n}{n}\right)^n $$

Un rendement de 6 % **semestriel** (*semiannual bond basis*) équivaut, en annuel, à 1,03² − 1 = **6,09 %**, et en trimestriel à 4 × (1,03^1/2^ − 1) = **5,96 %**.

Plus on compose souvent, plus le taux annoncé est **petit** pour le même gain réel.

### La famille

Obligation à 3 % de coupon **semestriel** (6 % par an), 5 ans, prix de 97.

| Mesure | Calcul | Valeur |
|--------|--------|:---:|
| **YTM** (*street convention*) | 2 × le taux par semestre | 6,72 % |
| **Rendement courant** (*current yield*) | coupon annuel ÷ prix = 6 ÷ 97 | 6,19 % |
| **Rendement simple** (*simple yield*) | (6 + 3 ÷ 5) ÷ 97 | 6,80 % |

Le **rendement vrai** (*true yield*) tient compte des jours fériés, donc il est un rien plus bas. L'**équivalent d'État** (*government equivalent yield*) convertit le 30/360 en *actual/actual*.

**Avec une clause de rachat**, on calcule un **rendement au rachat** (*yield-to-call*) pour chaque date possible : N = temps jusqu'au rachat, FV = prix de rachat. Le plus faible de tous est le ***yield-to-worst*** : la vision du pessimiste, et la bonne.

Obligation de 7 % sur 8 ans, prix de 105, rachetable à 102 dans 3 ans. YTM : 6,19 %. Au rachat : `N` 3, `PMT` 7, `FV` 102, `PV` −105 : **5,77 %**. Le pire est donc 5,77 %.

### Les écarts : payer pour le risque

Rendement = **taux de référence** (*benchmark* : inflation attendue + taux réel) + **marge** (*spread* : crédit, liquidité, fiscalité). Quand le rendement monte, laquelle des deux a bougé ? Si c'est la référence, tout le monde est touché. Si c'est la marge, regardez l'émetteur.

- **G-spread** : au-dessus de l'obligation d'**État** de même durée (interpolée si besoin).
- **I-spread** : au-dessus du taux de **swap**.
- **Z-spread** (*zero-volatility*) : la marge **constante** à ajouter à **chaque** taux de la courbe zéro-coupon pour retrouver le prix. Plus exact, car la courbe n'est pas plate.
- **OAS** (*option-adjusted spread*) = Z-spread − valeur de l'option. Pour une *callable*, OAS < Z : une partie de la marge ne paie pas le crédit, elle paie l'option que vous avez vendue.

```python
zero = [0.02, 0.03, 0.04]
flux = [6, 6, 106]
prix = 101.50
bas, haut = 0.0, 0.10
for _ in range(60):
    z = (bas + haut) / 2
    valeur = sum(f / (1 + r + z) ** t for t, (f, r) in enumerate(zip(flux, zero), 1))
    bas, haut = (z, haut) if valeur > prix else (bas, z)
print(f"Z-spread : {z * 10_000:.0f} points de base")
```

```text
Z-spread : 152 points de base
```

Une dichotomie de six lignes : voilà tout le mystère du Z-spread.

### Les obligations à taux variable

Coupon = MRR + **marge affichée** (*quoted margin*). Fixée à l'émission, elle ne bouge plus. Ce que le marché exige **aujourd'hui** s'appelle la **marge requise** (*discount margin*, *required margin*).

| | Prix à la date de révision |
|---|---|
| affichée = requise | au pair |
| affichée < requise (crédit dégradé) | **sous** le pair |
| affichée > requise | au-dessus |

Une FRN craint peu les **taux** : son coupon les suit. Elle craint le **crédit**.

Exemple : 2 ans, trimestrielle, MRR de 3 %, affichée 1,5 %, requise 2 %. On suppose un MRR constant : coupon par trimestre = 4,5 ÷ 4 = 1,125 ; taux = 5 ÷ 4 = 1,25 ; N = 8. Prix : **99,054**.

### Le marché monétaire, ce pays à part

Moins d'un an, intérêts **simples**, et chacun sa convention. Deux familles :

$$ \text{à escompte : } PV = FV\left(1 - \frac{j}{\text{année}}\,DR\right) \qquad \text{à intérêt ajouté : } PV = \frac{FV}{1 + \frac{j}{\text{année}}\,AOR} $$

Le **taux d'escompte** (DR) divise par le montant **final**. L'**intérêt ajouté** (*add-on rate*) divise par la **mise**. Le premier flatte l'emprunteur.

Bon du Trésor à 90 jours, escompte de 5 %, base 360 : prix = 100 × (1 − 0,0125) = **98,750**.

Pour comparer des instruments, on calcule le **rendement équivalent obligataire** (*bond equivalent yield*, BEY) : intérêt ajouté, sur **365** jours. (100 − 98,75) ÷ 98,75 × 365 ÷ 90 = **5,134 %**. Vous comprenez mieux le « 5 % ».

### À l'examen

::: exam-question
**Question 1.** Un rendement est de 8 % avec composition semestrielle. Quel est l'équivalent avec composition trimestrielle ?

**A.** 8,00 %\
**B.** 8,16 %\
**C.** 7,92 %
:::

::: exam-question
**Question 2.** Un bon à 180 jours, au taux d'escompte de 4 % sur 360 jours, a un nominal de 1 000. Quel est son prix ?

**A.** 980,00\
**B.** 980,39\
**C.** 960,00
:::

::: exam-question
**Question 3.** Une obligation à taux variable a une marge affichée de 80 points de base. Sa marge requise passe à 120. Que devient son prix à la prochaine révision ?

**A.** Il passe sous le pair.\
**B.** Il passe au-dessus du pair.\
**C.** Il reste au pair.
:::

::: exam-question
**Question 4.** Une obligation *callable* a un Z-spread de 180 points de base, et son option vaut 50. Quel est son OAS ?

**A.** 230\
**B.** 130\
**C.** 180
:::

::: exam-answer
**Question 1, réponse C** *(O6)*. 4 × (1,04^1/2^ − 1).

**A** : Le taux annoncé change avec la fréquence de composition.\
**B** : C'est l'équivalent annuel.
:::

::: exam-answer
**Question 2, réponse A** *(O6)*. 1 000 × (1 − 0,04 × 180/360).

**B** : C'est la formule de l'intérêt ajouté.\
**C** : On a compté une année entière.
:::

::: exam-answer
**Question 3, réponse A** *(O7)*. Le coupon ne rémunère plus assez le risque de crédit.

**B** : Il faudrait que la marge requise soit inférieure à l'affichée.\
**C** : Le coupon s'ajuste au taux de référence, pas à la marge requise.
:::

::: exam-answer
**Question 4, réponse B** *(O7)*. L'option de l'émetteur se retranche de la marge.

**A** : On ajouterait la valeur d'une option détenue par le porteur.\
**C** : On n'a pas retiré l'effet de l'option.
:::

::: summary
- Convertir : (1 + APR~m~/m)^m^ = (1 + APR~n~/n)^n^.
- Courant = coupon ÷ prix. *Yield-to-worst* = le plus faible des rendements possibles.
- G : contre l'État. I : contre le swap. **Z** : contre toute la courbe. **OAS** = Z − option (*callable*).
- FRN : affichée < requise → sous le pair.
- Escompte : divise par FV. *Add-on* : divise par PV. **BEY** : *add-on* sur 365.
:::
