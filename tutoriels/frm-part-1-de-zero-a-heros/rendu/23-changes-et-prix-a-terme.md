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

Si les taux sont constants, les deux prix sont égaux. Sinon, un petit écart apparaît, et voici pourquoi. Avec un futures, le gain du jour tombe le soir même. Supposons que l'actif monte justement les jours où les taux montent. Vos gains arrivent quand l'argent se place bien, et vos pertes quand il s'emprunte à bon marché. C'est un avantage, et il se paie : le futures vaut un peu **plus** que le *forward*. Avec une corrélation négative, c'est l'inverse.

### Les changes

Première difficulté : lire la cotation. **EURUSD = 1,10** signifie qu'**un euro** vaut **1,10 dollar**. La première devise est celle de **base** (*base currency*), la seconde celle de **cotation** (*quote currency*). Un cours a toujours deux prix : l'**acheteur** (*bid*) et le **vendeur** (*ask*), du point de vue de la banque. Vous, vous achetez toujours au plus cher.

**La parité couverte des taux d'intérêt** (*covered interest rate parity*) est notre formule, appliquée à une devise. Avec EURUSD, le taux « domestique » est celui du **dollar**, la devise de cotation :

$$ F = S\,\frac{(1+r_{USD})^T}{(1+r_{EUR})^T} \qquad \text{ou} \qquad F = S\,e^{(r_{USD}-r_{EUR})T} $$

S = 1,10, dollar à 5 %, euro à 3 %, un an : 1,10 × 1,05 ÷ 1,03 = **1,1214**.

::: remember
La devise au taux **le plus élevé** est à terme **moins chère**. Sinon, il suffirait de s'y placer en se couvrant pour gagner sans risque.
:::

Les professionnels cotent souvent le terme en **points**, à ajouter au comptant : 1,1214 − 1,1000 = 214 points.

Deux autres « parités » circulent, et elles n'ont pas la même force.

**La parité non couverte** (*uncovered interest rate parity*) va plus loin : elle suppose que, dans un an, le cours **sera** en moyenne ce prix à terme. Ici, personne ne peut gagner sans risque si c'est faux. Ce n'est donc qu'une hypothèse, et elle se vérifie mal.

**La parité de pouvoir d'achat** (*purchasing power parity*) part d'un panier de courses. Il coûte 100 euros en France et 110 dollars aux États-Unis : un euro devrait valoir environ 1,10 dollar. L'an prochain, l'inflation américaine porte le panier à 121 dollars, et rien ne bouge en France : l'euro devrait valoir 1,21. À long terme, la monnaie du pays le plus inflationniste se déprécie.

### Combien ai-je d'euros, tout compris ?

Une banque américaine a prêté 80 millions d'euros et en a emprunté 65. Elle possède donc 15 millions d'euros de plus qu'elle n'en doit. Mais ce n'est pas tout : elle a aussi promis, à terme, d'en acheter 10 et d'en vendre 40. Son **exposition nette** (*net exposure*) compte les quatre :

$$ 80 - 65 + 10 - 40 = -15 $$

Actifs moins dettes, plus les achats à terme, moins les ventes à terme. Le résultat est négatif : cette banque **perd** si l'euro monte, alors que son bilan seul disait le contraire.

### Trois risques de change

- **De transaction** (*transaction*) : une facture en dollars à payer dans trois mois. On la couvre.
- **De conversion** (*translation*) : la filiale américaine, exprimée en euros dans les comptes.
- **Économique** (*economic*) : un concurrent japonais devient moins cher parce que le yen a baissé. Le plus difficile à voir, et à couvrir.

### L'arbitrage, geste par geste

Notre action vaut 100, le taux est de 5 %, le prix à terme devrait être 105,13. Le marché affiche **107**. Trop cher : on vend ce qui est cher.

| | Aujourd'hui | Dans un an |
|---|---:|---:|
| emprunter 100 | +100 | −105,13 |
| acheter l'action | −100 | la livrer |
| vendre à terme à 107 | 0 | +107 |
| **Total** | **0** | **+1,87** |

Pas un euro sorti de la poche, aucun risque, et 1,87 gagnés, que l'action ait doublé ou disparu. Si le marché affichait **103**, on retournerait le tableau : vendre l'action à découvert, placer 100, acheter à terme.

::: remember
Une question d'arbitrage se résout toujours avec ce tableau. **Vendez le cher, achetez le bon marché**, et vérifiez que la colonne d'aujourd'hui fait zéro.
:::

### Se couvrir sans contrat à terme

Une entreprise française devra payer 1 million de dollars dans un an. EURUSD à 1,10, dollar à 5 %, euro à 3 %. On peut fabriquer soi-même le *forward*, avec deux banques :

1. placer assez de dollars pour en avoir 1 million dans un an : 1 000 000 ÷ 1,05 = 952 381 dollars ;
2. les acheter aujourd'hui : 952 381 ÷ 1,10 = 865 801 euros ;
3. emprunter ces euros à 3 %, et rembourser 891 775 euros dans un an.

Le cours obtenu est de 1 000 000 ÷ 891 775 = **1,1214**. Exactement le prix à terme calculé plus haut. C'est la **couverture par le marché monétaire** (*money market hedge*), et la preuve par l'exemple de la parité couverte.

### Quand l'inflation s'en mêle

La relation de **Fisher** relie les taux et l'inflation :

$$ 1 + r_{\text{nominal}} = (1 + r_{\text{réel}})(1 + \pi) $$

Un placement à 7 % avec 4 % d'inflation rapporte en réalité 1,07 ÷ 1,04 − 1 = **2,88 %**, un peu moins que les 3 % de la soustraction. Un pays à forte inflation a donc des taux élevés, une monnaie qui baisse, et un prix à terme qui l'annonce. Les trois phrases disent la même chose.

### Vendre ce que l'on n'a pas

**Vendre à découvert** (*short selling*), c'est emprunter une action, la vendre, puis la racheter pour la rendre. Le vendeur doit aussi verser au prêteur les **dividendes** de la période.

Cent actions vendues à 50, un dividende de 1, un rachat à 46 : 100 × (50 − 46 − 1) = **300 euros** de gain. Le dividende oublié est le piège favori.

### Quand l'indice et son futures se disputent

Un indice vaut 5 000, le taux est de 4 %, le rendement des dividendes de 1,5 %, l'échéance dans trois mois. Prix à terme : 5 000 e^0,025×0,25^ = **5 031,35**. Le futures cote 5 050 ? On achète le panier d'actions, on vend le futures, et l'on garde 18,65 points. C'est l'**arbitrage sur indice** (*index arbitrage*), confié à des ordinateurs : il faut acheter des centaines d'actions en une seconde.

### Le swap de change

Verrières a des dollars aujourd'hui et en aura besoin dans trois mois. Elle peut les vendre au comptant **et** les racheter à terme, en une seule opération : c'est un **swap de change** (*FX swap*). Une opération à terme **seule** s'appelle un *outright*. Le swap ne prend aucun pari sur le cours : c'est un prêt dans une monnaie contre un emprunt dans l'autre.

Et quand on encaisse en cinq devises ? Une **option sur panier** (*basket option*) coûte moins cher que cinq options : les devises ne bougent pas toutes ensemble, et l'on n'assure que le total.

### À l'examen

::: exam-question
**Question 1.** Un indice vaut 2 500, son rendement en dividendes est de 1,5 %, le taux sans risque de 4,5 % (tous deux continus). Un futures à six mois cote 2 560. Que faire ?

**A.** Vendre les actions de l'indice et acheter le futures.\
**B.** Acheter les actions de l'indice et vendre le futures.\
**C.** Rien, car le prix théorique dépasse 2 560.\
**D.** Rien, car 2 560 est supérieur au prix comptant.
:::

::: exam-question
**Question 2.** Le cours USDJPY est de 150 (150 yens pour un dollar). Les taux annuels sont de 5 % en dollars et 1 % en yens, en composition annuelle. Quel est le cours à terme à un an ?

**A.** 155,94\
**B.** 156,00\
**C.** 157,50\
**D.** 144,29
:::

::: exam-question
**Question 3.** Un indice vaut 4 200, le taux continu est de 5 %, le rendement des dividendes de 2 %. Le futures à un an cote 4 280. Que faire ?

**A.** Acheter l'indice et vendre le futures.\
**B.** Ne rien faire, car le prix est correct.\
**C.** Vendre l'indice et acheter le futures.\
**D.** Acheter à la fois l'indice et le futures.
:::

::: exam-question
**Question 4.** Le taux nominal d'un pays est de 9 % et son inflation de 5 %. Quel est le taux réel exact ?

**A.** 3,81 %\
**B.** 4,00 %\
**C.** 1,80 %\
**D.** 14,45 %
:::

::: exam-question
**Question 5.** Un investisseur vend à découvert 500 actions à 80, verse un dividende de 2 par action, puis les rachète à 75. Quel est son gain, hors intérêts et frais ?

**A.** 1 500\
**B.** 3 500\
**C.** 2 500\
**D.** −1 500
:::

::: exam-answer
**Question 1, réponse B** *(M10)*. Le prix théorique est 2 537,8 : le futures est trop cher.

**A** : Cette stratégie suppose un futures trop bon marché.\
**C** : Il vaut 2 537,8, soit moins que 2 560 ; même en oubliant les dividendes, il resterait en dessous.\
**D** : On compare au prix théorique de 2 537,8, pas au comptant.
:::

::: exam-answer
**Question 2, réponse D** *(M9)*. La devise de cotation est le yen : 150 × 1,01 ÷ 1,05.

**A** : Les deux taux sont inversés.\
**B** : On fait le rapport des facteurs de capitalisation, dans le bon sens.\
**C** : Ce calcul oublie le taux du yen.
:::

::: exam-answer
**Question 3, réponse C** *(M10)*. Le prix juste est de 4 328 : le futures est trop bon marché.

**A** : Ce serait la bonne opération avec un futures trop cher.\
**B** : 4 200 e^0,03^ dépasse 4 280 d'une cinquantaine de points.\
**D** : On doublerait son exposition au lieu de l'annuler.
:::

::: exam-answer
**Question 4, réponse A** *(M9)*. L'argent grossit de 9 %, mais les prix de 5 % : 1,09 ÷ 1,05 − 1.

**B** : C'est l'approximation par soustraction.\
**C** : Le rapport des deux taux n'a pas de sens.\
**D** : On divise par 1 plus l'inflation, on ne multiplie pas.
:::

::: exam-answer
**Question 5, réponse A** *(M10)*. 500 × (80 − 75 − 2) : le vendeur à découvert paie le dividende.

**B** : Le dividende est versé, et non reçu.\
**C** : Le dividende dû au prêteur des actions a été oublié.\
**D** : C'est le résultat de l'acheteur, de signe opposé.
:::

::: summary
- F = S e^rT^, corrigé : **(S − I)e^rT^**, **S e^(r−q)T^**, **S e^(r−rf)T^**. Trop haut : *cash and carry*.
- Un prix à terme est un **calcul d'arbitrage**, pas une prévision.
- Valeur d'un contrat long : **(F~0~ − K)e^−rT^**, nulle à la signature.
- EURUSD : le taux « domestique » est celui de la **seconde** devise.
- La devise au taux le plus élevé est moins chère à terme.
- Risques de **transaction**, de **conversion**, **économique**.
:::
