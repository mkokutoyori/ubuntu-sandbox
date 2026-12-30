## Combien coûte l'argent ?

« 9 % », disait le dossier de l'usine. D'où sort ce nombre ? Merisier paie sa banque 6 %. Mais ses actionnaires ? Ils ne réclament rien par écrit. Leur argent n'est pas gratuit pour autant : s'ils n'espèrent pas assez, ils vendent.

### Une moyenne pondérée, encore

Le **coût moyen pondéré du capital** (*weighted average cost of capital*, WACC) :

$$ WACC = w_d\,r_d(1-t) + w_p\,r_p + w_e\,r_e $$

- w : les poids de la dette, des actions de préférence et des actions, en valeur de **marché** ;
- r~d~ : le coût de la dette, **après impôt** ;
- r~e~ : le rendement exigé par les actionnaires.

Pour Merisier :

- capitalisation : 10 millions × 24 = 240. Dette : 80. Total : 320. Poids : **75 %** et **25 %** ;
- dette à 6 %, soit 6 × 0,75 = **4,5 %** après impôt ;
- actions : le CAPM du chapitre 15 donnait **9,5 %**.

WACC = 0,25 × 4,5 + 0,75 × 9,5 = **8,25 %**.

::: question
Pourquoi le dossier disait-il 9 %, alors ?
:::

Parce que le vélo cargo est un marché neuf, plus risqué que le reste de l'entreprise. Le WACC de l'entreprise ne convient qu'à un projet **aussi risqué qu'elle**. On ajoute ou l'on retire une prime selon le projet.

Et la question du chapitre 43 ? ROIC de 13,3 %, WACC de 8,3 %. Avec cinq points d'écart, Merisier **crée** de la valeur.

::: warning
Trois pièges : prendre les valeurs **comptables** au lieu des valeurs de marché ; oublier l'économie d'impôt sur la dette ; l'appliquer aux dividendes de préférence, qui n'en ont **pas**.
:::

### Qu'est-ce qui fait monter le coût ?

- **Le monde extérieur** : le niveau des taux, les primes de risque, l'état des marchés, la réglementation, l'impôt.
- **L'entreprise** : la stabilité de ses ventes, le poids de ses **coûts fixes** (levier opérationnel), le poids de sa **dette** (levier financier), la qualité de ses **garanties**, sa taille.

Un logiciel par abonnement, aux revenus réguliers, supporte beaucoup de dette. Un studio de jeux vidéo qui vit d'un succès tous les trois ans, non.

### Modigliani et Miller, ou la pizza

La dette coûte 4,5 %, les actions 9,5 %. Empruntons donc 90 % ! Non ? En 1958, deux économistes ont répondu par une démonstration d'une grande élégance.

**Monde sans impôt, sans faillite, sans frais, où tout le monde emprunte au même taux :**

- **Proposition I** : la valeur de l'entreprise **ne dépend pas** de son financement. V~L~ = V~U~. (*L* : avec dette, *U* : sans.) Couper une pizza en six ou en huit ne change pas la quantité de pizza.
- **Proposition II** : plus on s'endette, plus les actionnaires prennent de risque, et plus ils exigent :

$$ r_e = r_0 + (r_0 - r_d)\frac{D}{E} $$

r~0~ est le coût d'une entreprise sans dette. La dette bon marché est **exactement** compensée par des actions plus chères. Le WACC ne bouge pas.

```python
r0, rd = 0.10, 0.05
for dette in (0, 20, 40, 60, 80):
    actions = 100 - dette
    re = r0 + (r0 - rd) * dette / actions
    wacc = dette / 100 * rd + actions / 100 * re
    print(f"dette {dette:>2} % : actionnaires {re:6.2%}, WACC {wacc:.2%}")
```

```text
dette  0 % : actionnaires 10.00%, WACC 10.00%
dette 20 % : actionnaires 11.25%, WACC 10.00%
dette 40 % : actionnaires 13.33%, WACC 10.00%
dette 60 % : actionnaires 17.50%, WACC 10.00%
dette 80 % : actionnaires 30.00%, WACC 10.00%
```

**Avec l'impôt**, l'État subventionne la dette, car les intérêts sont déductibles :

$$ V_L = V_U + t\,D $$

La valeur monte avec chaque euro de dette. Merisier : 0,25 × 80 = **20 M€** d'avantage fiscal. À ce compte, l'optimum serait 100 % de dette. Absurde, donc il manque quelque chose.

**Avec la faillite.** Trop de dettes, et des coûts apparaissent : avocats, clients qui fuient, fournisseurs qui exigent du comptant, bons ingénieurs qui partent. Ce sont les **coûts de détresse financière** (*costs of financial distress*).

$$ V_L = V_U + tD - PV(\text{coûts de détresse}) $$

C'est la théorie du **compromis statique** (*static trade-off*). La valeur monte, atteint un sommet, puis redescend. Le sommet est la structure **optimale** : WACC le plus bas, valeur la plus haute.

<figure><img src="figures/structure-du-capital.svg" alt="La valeur de l'entreprise selon son endettement"/><figcaption>L'avantage fiscal pousse vers le haut, le risque de faillite tire vers le bas</figcaption></figure>

### Dans la vraie vie

Personne ne connaît le sommet au pourcent près. Les entreprises se donnent une **cible** (*target capital structure*), souvent exprimée en dette ÷ EBITDA ou en note de crédit, et s'en écartent quand une occasion se présente.

Deux autres forces :

- l'**asymétrie d'information** et la **hiérarchie des financements** (*pecking order*) : on utilise d'abord ses bénéfices, puis la dette, et les actions **en dernier**. Émettre des actions envoie un mauvais signal : « la direction pense-t-elle que le cours est trop haut ? » ;
- les **coûts d'agence** : un peu de dette **discipline** la direction, en l'empêchant de gaspiller le surplus d'argent.

### À l'examen

::: exam-question
**Question 1.** Une entreprise a 300 M€ de dette à 5 % et une capitalisation de 700 M€, avec un rendement exigé de 11 %. L'impôt est de 20 %. Quel est son WACC ?

**A.** 8,0 %\
**B.** 9,2 %\
**C.** 8,9 %
:::

::: exam-question
**Question 2.** Selon Modigliani et Miller, sans impôt, que se passe-t-il quand une entreprise remplace des actions par de la dette ?

**A.** Le coût des fonds propres monte, le WACC ne change pas.\
**B.** La valeur de l'entreprise augmente du taux d'impôt fois la dette.\
**C.** Le WACC baisse, car la dette est moins chère.
:::

::: exam-question
**Question 3.** La valeur d'une entreprise sans dette serait de 500. Elle emprunte 200, au taux d'impôt de 25 %. La valeur actuelle des coûts de détresse est de 15. Quelle est sa valeur ?

**A.** 485\
**B.** 535\
**C.** 550
:::

::: exam-question
**Question 4.** Selon la théorie de la hiérarchie des financements, quelle source une entreprise utilise-t-elle en dernier ?

**A.** L'émission d'actions\
**B.** Les bénéfices conservés\
**C.** La dette
:::

::: exam-answer
**Question 1, réponse C** *(F6)*. 0,3 × 5 × 0,8 + 0,7 × 11.

**A** : C'est la moyenne simple des deux taux, sans pondération ni impôt.\
**B** : On a oublié l'économie d'impôt sur les intérêts.
:::

::: exam-answer
**Question 2, réponse A** *(F6)*. L'avantage de la dette moins chère est exactement compensé.

**B** : C'est le résultat **avec** impôt.\
**C** : Ce serait oublier que les actionnaires exigent davantage.
:::

::: exam-answer
**Question 3, réponse B** *(F6)*. 500 + 0,25 × 200 − 15.

**A** : On a oublié l'avantage fiscal.\
**C** : On a oublié les coûts de détresse.
:::

::: exam-answer
**Question 4, réponse A** *(F6)*. Elle envoie le signal que les dirigeants jugent peut-être le cours trop élevé.

**B** : Ils viennent en premier : ils ne demandent rien à personne.\
**C** : Elle passe avant les actions, car elle révèle moins d'incertitude.
:::

::: summary
- **WACC** : poids de **marché**, dette **après impôt**, dividendes de préférence sans avantage fiscal.
- Un projet plus risqué que l'entreprise mérite un taux plus élevé.
- **MM sans impôt** : la valeur ne dépend pas de la dette ; r~e~ monte juste assez.
- **MM avec impôt** : V~L~ = V~U~ + tD.
- **Compromis** : avantage fiscal contre coûts de détresse. L'optimum minimise le WACC.
- *Pecking order* : autofinancement, puis dette, puis actions.
:::
