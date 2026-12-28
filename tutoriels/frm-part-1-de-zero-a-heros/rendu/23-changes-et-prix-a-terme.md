## Combien vaut un prix dans six mois ?

« Le blé à six mois est à 6,20, donc le marché pense qu'il montera », dit Lucas. Perdu. Dans bien des cas, un prix à terme n'est pas une **prévision**. C'est un **calcul**.

### L'idée : acheter et attendre

Vous devez livrer une action dans un an. Son prix aujourd'hui : 100. Elle ne verse aucun dividende. Taux : 5 % en continu. Quel prix demander ?

Vous n'avez **aucun** besoin de prévoir quoi que ce soit : empruntez 100, achetez l'action, rangez-la dans un tiroir. Dans un an, vous devez 100 e^0,05^ = **105,13**. C'est le prix à terme. Ni plus, ni moins.

- S'il est plus **haut** : tout le monde emprunte, achète l'action, vend à terme, et gagne sans risque (*cash and carry*).
- S'il est plus **bas** : on fait l'inverse (*reverse cash and carry*).

$$ F = S\,e^{rT} $$

### Et si l'actif rapporte, ou coûte ?

Ce que l'actif vous verse pendant l'attente **diminue** le prix à terme ; ce qu'il vous coûte l'**augmente**.

| L'actif… | Formule |
|----------|---------|
| ne verse rien | S e^rT^ |
| verse un revenu connu, de valeur présente *I* | (S − I) e^rT^ |
| verse un rendement continu *q* (indice) | S e^(r−q)T^ |
| est une devise, au taux étranger *r~f~* | S e^(r−r~f~)T^ |

Exemple. Action à 60, taux de 4 %, dividendes de 1,50 dans 3 et 6 mois, échéance 9 mois. I = 1,5 e^−0,01^ + 1,5 e^−0,02^ = **2,955**. F = (60 − 2,955) e^0,03^ = **58,78**.

En composition annuelle, les mêmes idées s'écrivent F = S(1 + r)^T^. L'énoncé vous dira laquelle.

### La valeur d'un contrat déjà signé

Le **prix** à terme et la **valeur** du contrat sont deux choses. À la signature, la valeur est **zéro** : personne n'a rien donné. Ensuite, elle bouge :

$$ f = (F_0 - K)\,e^{-rT} \qquad \text{(position longue)} $$

*K* est le prix signé, *F~0~* le prix à terme d'aujourd'hui, *T* le temps restant. Vous avez signé à 100, le même contrat se signe maintenant à 107, il reste 6 mois à 5 % : 7 × e^−0,025^ = **6,83**.

### *Forward* contre futures

Si les taux sont constants, les deux prix sont égaux. Sinon, le règlement quotidien crée un petit écart. Si l'actif monte en même temps que les taux, celui qui détient des futures reçoit ses gains quand ils se placent bien : le futures vaut un peu **plus** que le *forward*. Avec une corrélation négative, c'est l'inverse.

### Les changes

Première difficulté : lire la cotation. **EURUSD = 1,10** signifie qu'**un euro** vaut **1,10 dollar**. La première devise est celle de **base** (*base currency*), la seconde celle de **cotation** (*quote currency*). Un cours a toujours deux prix : l'**acheteur** (*bid*) et le **vendeur** (*ask*), du point de vue de la banque. Vous, vous achetez toujours au plus cher.

**La parité couverte des taux d'intérêt** (*covered interest rate parity*) est notre formule, appliquée à une devise. Avec EURUSD, le taux « domestique » est celui du **dollar**, la devise de cotation :

$$ F = S\,\frac{(1+r_{USD})^T}{(1+r_{EUR})^T} \qquad \text{ou} \qquad F = S\,e^{(r_{USD}-r_{EUR})T} $$

S = 1,10, dollar à 5 %, euro à 3 %, un an : 1,10 × 1,05 ÷ 1,03 = **1,1214**.

::: remember
La devise au taux **le plus élevé** est à terme **moins chère**. Sinon, il suffirait de s'y placer en se couvrant pour gagner sans risque.
:::

Les professionnels cotent souvent le terme en **points**, à ajouter au comptant : 1,1214 − 1,1000 = 214 points.

La parité **non couverte** (*uncovered*) va plus loin : elle suppose que le comptant futur **sera** en moyenne ce prix à terme. Celle-là n'est pas un arbitrage ; elle se vérifie mal. Quant à la **parité de pouvoir d'achat** (*purchasing power parity*), elle relie les changes à long terme aux écarts d'**inflation** : la monnaie du pays le plus inflationniste se déprécie. Enfin, taux **nominal** et taux **réel** sont liés par (1 + nominal) = (1 + réel)(1 + inflation).

### Trois risques de change

- **De transaction** (*transaction*) : une facture en dollars à payer dans trois mois. On la couvre.
- **De conversion** (*translation*) : la filiale américaine, exprimée en euros dans les comptes.
- **Économique** (*economic*) : un concurrent japonais devient moins cher parce que le yen a baissé. Le plus difficile à voir, et à couvrir.

### À l'examen

::: exam-question
**Question 1.** Un indice vaut 2 500, son rendement en dividendes est de 1,5 %, le taux sans risque de 4,5 % (tous deux continus). Un futures à six mois cote 2 560. Que faire ?

**A.** Rien, car le prix théorique dépasse 2 560.\
**B.** Rien, car 2 560 est supérieur au prix comptant.\
**C.** Vendre les actions de l'indice et acheter le futures.\
**D.** Acheter les actions de l'indice et vendre le futures.
:::

::: exam-question
**Question 2.** Le cours USDJPY est de 150 (150 yens pour un dollar). Les taux annuels sont de 5 % en dollars et 1 % en yens, en composition annuelle. Quel est le cours à terme à un an ?

**A.** 144,29\
**B.** 156,00\
**C.** 157,50\
**D.** 155,94
:::

::: exam-answer
**Question 1, réponse D** *(M10)*. Le prix théorique est 2 537,8 : le futures est trop cher.

**A** : Il vaut 2 537,8, soit moins que 2 560 ; même en oubliant les dividendes, il resterait en dessous.\
**B** : On compare au prix théorique de 2 537,8, pas au comptant.\
**C** : Cette stratégie suppose un futures trop bon marché.
:::

::: exam-answer
**Question 2, réponse A** *(M9)*. La devise de cotation est le yen : 150 × 1,01 ÷ 1,05.

**B** : On fait le rapport des facteurs de capitalisation, dans le bon sens.\
**C** : Ce calcul oublie le taux du yen.\
**D** : Les deux taux sont inversés.
:::

::: summary
- F = S e^rT^, corrigé : **(S − I)e^rT^**, **S e^(r−q)T^**, **S e^(r−rf)T^**. Trop haut : *cash and carry*.
- Un prix à terme est un **calcul d'arbitrage**, pas une prévision.
- Valeur d'un contrat long : **(F~0~ − K)e^−rT^**, nulle à la signature.
- EURUSD : le taux « domestique » est celui de la **seconde** devise.
- La devise au taux le plus élevé est moins chère à terme.
- Risques de **transaction**, de **conversion**, **économique**.
:::
