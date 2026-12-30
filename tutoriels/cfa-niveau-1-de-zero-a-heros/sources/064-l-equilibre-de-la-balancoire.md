## La duration : quand la hausse des taux m'arrange-t-elle ?

Vous achetez une obligation. Le lendemain, les taux montent. Votre obligation perd de la valeur : mauvaise nouvelle. Mais vous pourrez replacer vos coupons à un taux plus élevé : bonne nouvelle.

Laquelle des deux l'emporte ? Tout dépend du moment où vous aurez besoin de l'argent. Si c'est l'an prochain, vous vendrez à perte. Si c'est dans longtemps, vous profiterez des nouveaux taux. Il doit donc exister, entre les deux, une durée pour laquelle les deux effets s'annulent. Cette durée porte un nom, et c'est l'outil le plus important du métier.

### Faire l'expérience

Achetons 100 une obligation de 5 ans au coupon de 6 %. Son rendement est de 6 %. Juste après, les taux changent une fois et restent à leur nouveau niveau. Nous la gardons pendant un certain temps, notre **horizon**, en replaçant les coupons, puis nous vendons.

Notre gain vient de trois sources : les coupons, les intérêts gagnés sur les coupons replacés, et la différence entre le prix de vente et le prix prévu. Le programme calcule notre rendement annuel pour plusieurs horizons.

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

Lisez la première ligne. Avec un horizon d'un an, si les taux montent à 7 %, on gagne beaucoup moins que 6 % : on a vendu à perte. C'est le **risque de prix**.

Lisez la dernière. Avec un horizon de cinq ans, on ne vend pas, on est remboursé 100. La hausse des taux ne fait que du bien, puisque les coupons sont mieux replacés. C'est la **baisse** des taux qui fait mal. C'est le **risque de réinvestissement**.

Regardez enfin la ligne de quatre ans. Quel que soit le taux, on gagne presque 6 %. Les deux effets se compensent à peu près. L'équilibre exact se trouve un peu après quatre ans.

### Calculer le point d'équilibre

Cette durée d'équilibre s'appelle la **duration de Macaulay** (*Macaulay duration*), du nom de l'économiste qui l'a proposée. On la calcule directement, sans passer par l'expérience.

L'idée : l'obligation rend de l'argent à plusieurs dates, un peu chaque année et beaucoup la cinquième. En **moyenne**, au bout de combien de temps récupère-t-on son argent ? On fait la moyenne des dates, en donnant à chacune un poids : la part de la valeur totale qui arrive ce jour-là.

{{let md6 = macaulayDuration({face:100,coupon:0.06,yield:0.06,years:5})}}
| Date | On reçoit | Valeur actuelle à 6 % | Poids | Date × poids |
|:---:|:---:|:---:|:---:|:---:|
| 1 | 6 | {{= 6/1.06 ; 3}} | {{= 6/1.06/100 ; 4}} | {{= 6/1.06/100 ; 4}} |
| 2 | 6 | {{= 6/1.06**2 ; 3}} | {{= 6/1.06**2/100 ; 4}} | {{= 12/1.06**2/100 ; 4}} |
| 3 | 6 | {{= 6/1.06**3 ; 3}} | {{= 6/1.06**3/100 ; 4}} | {{= 18/1.06**3/100 ; 4}} |
| 4 | 6 | {{= 6/1.06**4 ; 3}} | {{= 6/1.06**4/100 ; 4}} | {{= 24/1.06**4/100 ; 4}} |
| 5 | 106 | {{= 106/1.06**5 ; 3}} | {{= 106/1.06**5/100 ; 4}} | {{= 530/1.06**5/100 ; 4}} |
| | | **100** | **1** | **{{= md6 ; 3}}** |

Le résultat est de {{= md6 ; 2}} ans, un peu plus de quatre ans, comme l'expérience le laissait prévoir.

On peut se représenter une balançoire. Chaque paiement est un enfant assis à sa date. Le remboursement de la cinquième année est un gros enfant, les coupons sont de petits enfants. La duration est l'endroit où placer le pivot : tout près du gros, légèrement tiré vers les petits.

Trois cas se retrouvent sans calcul.

- Un **zéro-coupon** n'a qu'un seul enfant sur la balançoire. Sa duration est égale à son échéance.
- Une obligation **perpétuelle** a une duration de (1 + r) ÷ r. Pour un taux de 5 % : 1,05 ÷ 0,05 = {{= 21 ; 0}} ans. Elle ne finit jamais, mais les paiements très lointains ne pèsent presque rien.
- Une obligation à **taux variable** a une duration égale au temps qui reste jusqu'au prochain changement de coupon, donc très courte.

### Se servir de la duration

On compare la duration à l'horizon de l'investisseur. La différence s'appelle l'**écart de duration** (*duration gap*) :

$$ \text{écart} = \text{duration de Macaulay} - \text{horizon} $$

- **Écart positif** : l'obligation est trop longue pour vous. Vous devrez la vendre avant l'équilibre. Vous craignez une **hausse** des taux.
- **Écart négatif** : elle est trop courte. Vous devrez replacer votre argent. Vous craignez une **baisse** des taux.
- **Écart nul** : les deux risques se compensent.

Une caisse de retraite doit verser une grosse somme dans 15 ans et possède des obligations de duration 6. Son écart est de 6 − 15 = −9. Elle redoute donc une **baisse** des taux. Cela surprend, puisque la baisse fait monter le prix de ses obligations. Mais elle devra replacer son argent pendant de longues années à un taux plus faible.

Choisir des obligations dont la duration est égale à l'horizon s'appelle **immuniser** son portefeuille (*immunization*). Le résultat ne dépend presque plus des taux, du moins pour un petit changement.

### Un piège de vocabulaire : gain ou intérêt ?

Vous achetez une obligation 90 et la revendez 94. Avez-vous fait un gain en capital de 4 ? Pas forcément. Nous avons vu au chapitre 61 que le prix d'une obligation achetée sous le pair remonte naturellement vers 100. Cette hausse est une forme d'**intérêt**. Supposons que, sans changement de taux, elle aurait dû valoir 95 ce jour-là. Cette valeur prévue s'appelle la **valeur comptable** du titre (*carrying value*). Vous avez vendu 94 : vous avez donc subi une **perte** en capital de 1, et gagné 5 d'intérêt.

### À l'examen

{{drill:ch064}}

La duration nous dit **quel** risque nous menace. Il reste à savoir **combien** nous pouvons perdre, et la duration va encore nous y aider.

::: summary
- Gain = coupons + intérêts sur les coupons replacés + gain ou perte à la vente.
- Horizon court : risque de **prix**. Horizon long : risque de **réinvestissement**.
- **Duration de Macaulay** : date moyenne des flux, pondérée par leur valeur actuelle ; horizon où les deux effets se compensent.
- Zéro-coupon : égale à l'échéance. Perpétuelle : (1 + r) ÷ r.
- Écart = duration − horizon. Positif : on craint la hausse des taux. Négatif : la baisse. Nul : portefeuille immunisé.
- Un gain en capital se mesure par rapport à la valeur prévue (*carrying value*).
:::
