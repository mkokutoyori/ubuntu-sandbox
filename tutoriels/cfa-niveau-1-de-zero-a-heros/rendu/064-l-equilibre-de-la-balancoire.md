## L'équilibre de la balançoire

Vous achetez une obligation. Le lendemain, les taux montent. Mauvaise nouvelle : son prix baisse. Bonne nouvelle : vos coupons seront replacés plus cher. Laquelle des deux l'emporte ? Cela dépend de **quand vous aurez besoin de l'argent**.

### Trois sources de gain

1. les **coupons** et le principal ;
2. les **intérêts sur les coupons** replacés ;
3. un **gain ou une perte** si l'on vend avant la fin.

Obligation : 5 ans, coupon annuel de 6 %, achetée 100, donc rendement de 6 %. Juste après l'achat, les taux passent à 7 %, et y restent. Essayons trois horizons.

```python
def rendement(horizon, nouveau, coupon=6.0, annees=5, achat=100.0):
    place = sum(coupon * (1 + nouveau) ** (horizon - t) for t in range(1, horizon + 1))
    vente = sum(coupon / (1 + nouveau) ** t for t in range(1, annees - horizon + 1))
    vente += 100 / (1 + nouveau) ** (annees - horizon)
    return ((place + vente) / achat) ** (1 / horizon) - 1

print("horizon   taux à 5 %   taux à 6 %   taux à 7 %")
for horizon in (1, 3, 4, 5):
    print(f"{horizon} an(s)  ", *(f"{rendement(horizon, taux):9.2%}  " for taux in (0.05, 0.06, 0.07)))
```

```text
horizon   taux à 5 %   taux à 6 %   taux à 7 %
1 an(s)       9.55%       6.00%       2.61%  
3 an(s)       6.49%       6.00%       5.52%  
4 an(s)       6.12%       6.00%       5.89%  
5 an(s)       5.89%       6.00%       6.11%
```

- **Horizon court** : la hausse des taux fait **mal**. On vend à perte. C'est le **risque de prix**.
- **Horizon long** : la hausse fait **du bien**. On replace mieux. C'est la **baisse** qui fait mal : le **risque de réinvestissement**.
- Entre les deux, un horizon où les effets **se compensent** à peu près : un peu plus de quatre ans.

Ce point d'équilibre a un nom : la **duration de Macaulay** (*Macaulay duration*).

### La calculer

C'est la date moyenne des flux, pondérée par leur **valeur actuelle**. Imaginez une balançoire : chaque flux est un enfant posé à sa date, avec son poids. Où mettre le pivot ?

| Date | Flux | Valeur à 6 % | Poids | Date × poids |
|:---:|:---:|:---:|:---:|:---:|
| 1 | 6 | 5,660 | 0,0566 | 0,0566 |
| 2 | 6 | 5,340 | 0,0534 | 0,1068 |
| 3 | 6 | 5,038 | 0,0504 | 0,1511 |
| 4 | 6 | 4,753 | 0,0475 | 0,1901 |
| 5 | 106 | 79,209 | 0,7921 | 3,9605 |
| | | **100** | **1** | **4,465** |

4,47 ans. Le gros enfant est à cinq ans, les petits tirent un peu vers la gauche.

Cas à connaître :

- **zéro-coupon** : un seul enfant. Duration = échéance ;
- **perpétuelle** : (1 + r) ÷ r. À 5 % : 21 ans, pour une obligation qui ne finit jamais ;
- **taux variable** : le temps jusqu'à la prochaine révision, donc presque rien.

### L'écart de duration

$$ \text{écart} = \text{duration de Macaulay} - \text{horizon} $$

| Écart | Risque dominant | On craint… |
|:---:|-----------------|------------|
| **positif** | prix | la **hausse** des taux |
| **nul** | aucun, au premier ordre | rien |
| **négatif** | réinvestissement | la **baisse** des taux |

Un fonds de pension qui doit payer dans 15 ans, avec des obligations de duration 6, a un écart de −9. Il redoute la **baisse** des taux. Contre-intuitif, et souvent demandé.

::: remember
Choisir des obligations dont la duration égale l'horizon s'appelle **immuniser** (*immunization*). Le résultat final ne dépend presque plus des taux.
:::

::: warning
Le gain en **capital** se mesure contre la trajectoire à rendement constant (*carrying value*), pas contre le prix d'achat. Une obligation achetée 90 et revendue 94, quand la trajectoire disait 95, a fait une **perte** en capital de 1 ; le reste est de l'intérêt.
:::

### À l'examen

::: exam-question
**Question 1.** Un investisseur a un horizon de 10 ans et achète une obligation dont la duration de Macaulay est de 6 ans. Que craint-il le plus ?

**A.** Une baisse des taux\
**B.** Aucun mouvement de taux\
**C.** Une hausse des taux
:::

::: exam-question
**Question 2.** Quelle est la duration de Macaulay d'un zéro-coupon à 7 ans, dont le rendement est de 5 % ?

**A.** 6,67 ans\
**B.** 7,00 ans\
**C.** 21,00 ans
:::

::: exam-question
**Question 3.** Une obligation de 2 ans au coupon annuel de 5 % se traite au pair. Quelle est sa duration de Macaulay ?

**A.** 1,859 ans\
**B.** 2,000 ans\
**C.** 1,952 ans
:::

::: exam-answer
**Question 1, réponse A** *(O9)*. L'écart est de −4 : le risque de réinvestissement domine.

**B** : Ce serait le cas si l'horizon égalait la duration.\
**C** : Elle l'avantagerait : il replacerait ses coupons plus cher.
:::

::: exam-answer
**Question 2, réponse B** *(O9)*. Il n'y a qu'un flux, à l'échéance.

**A** : C'est la duration modifiée.\
**C** : C'est la duration d'une obligation perpétuelle.
:::

::: exam-answer
**Question 3, réponse C** *(O9)*. (1 × 5 ÷ 1,05 + 2 × 105 ÷ 1,05²) ÷ 100.

**A** : C'est la duration modifiée.\
**B** : Le premier coupon ramène la moyenne sous l'échéance.
:::

::: summary
- Gain = coupons + intérêts sur coupons + plus ou moins-value.
- **Duration de Macaulay** : date moyenne pondérée par les valeurs actuelles.
- Zéro-coupon : = échéance. Perpétuelle : (1 + r) ÷ r.
- Écart = duration − horizon. Positif : la hausse fait mal. Négatif : la baisse fait mal.
- Horizon = duration : immunisé contre un petit choc.
:::
