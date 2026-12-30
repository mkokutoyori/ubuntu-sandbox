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

{{output}}

- **Horizon court** : la hausse des taux fait **mal**. On vend à perte. C'est le **risque de prix**.
- **Horizon long** : la hausse fait **du bien**. On replace mieux. C'est la **baisse** qui fait mal : le **risque de réinvestissement**.
- Entre les deux, un horizon où les effets **se compensent** à peu près : un peu plus de quatre ans.

Ce point d'équilibre a un nom : la **duration de Macaulay** (*Macaulay duration*).

### La calculer

C'est la date moyenne des flux, pondérée par leur **valeur actuelle**. Imaginez une balançoire : chaque flux est un enfant posé à sa date, avec son poids. Où mettre le pivot ?

{{let md6 = macaulayDuration({face:100,coupon:0.06,yield:0.06,years:5})}}
| Date | Flux | Valeur à 6 % | Poids | Date × poids |
|:---:|:---:|:---:|:---:|:---:|
| 1 | 6 | {{= 6/1.06 ; 3}} | {{= 6/1.06/100 ; 4}} | {{= 6/1.06/100 ; 4}} |
| 2 | 6 | {{= 6/1.06**2 ; 3}} | {{= 6/1.06**2/100 ; 4}} | {{= 12/1.06**2/100 ; 4}} |
| 3 | 6 | {{= 6/1.06**3 ; 3}} | {{= 6/1.06**3/100 ; 4}} | {{= 18/1.06**3/100 ; 4}} |
| 4 | 6 | {{= 6/1.06**4 ; 3}} | {{= 6/1.06**4/100 ; 4}} | {{= 24/1.06**4/100 ; 4}} |
| 5 | 106 | {{= 106/1.06**5 ; 3}} | {{= 106/1.06**5/100 ; 4}} | {{= 530/1.06**5/100 ; 4}} |
| | | **100** | **1** | **{{= md6 ; 3}}** |

{{= md6 ; 2}} ans. Le gros enfant est à cinq ans, les petits tirent un peu vers la gauche.

Cas à connaître :

- **zéro-coupon** : un seul enfant. Duration = échéance ;
- **perpétuelle** : (1 + r) ÷ r. À 5 % : {{= 21 ; 0}} ans, pour une obligation qui ne finit jamais ;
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

{{drill:ch064}}

::: summary
- Gain = coupons + intérêts sur coupons + plus ou moins-value.
- **Duration de Macaulay** : date moyenne pondérée par les valeurs actuelles.
- Zéro-coupon : = échéance. Perpétuelle : (1 + r) ÷ r.
- Écart = duration − horizon. Positif : la hausse fait mal. Négatif : la baisse fait mal.
- Horizon = duration : immunisé contre un petit choc.
:::
