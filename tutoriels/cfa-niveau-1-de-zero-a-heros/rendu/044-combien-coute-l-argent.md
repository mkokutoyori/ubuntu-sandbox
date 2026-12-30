## Le coût du capital : combien coûte l'argent de l'entreprise ?

Merisier paie 6 % d'intérêts à sa banque. À ses actionnaires, elle ne promet rien. Leur argent est-il donc gratuit ? Certains dirigeants raisonnent ainsi, et ils ont tort. Un actionnaire a acheté ses actions en espérant un certain rendement. S'il pense qu'il ne l'obtiendra pas, il vend, le cours baisse, et plus personne ne voudra financer l'entreprise.

L'argent des actionnaires a donc un prix, même s'il n'est écrit nulle part. Ce chapitre montre comment combiner le prix de la dette et celui des actions pour obtenir le taux dont nous avions besoin au chapitre précédent. Il pose ensuite une question naturelle : si la dette est moins chère, pourquoi ne pas tout emprunter ?

### Faire la moyenne des deux

Une entreprise est financée à moitié par de l'argent qui coûte 4 % et à moitié par de l'argent qui coûte 10 %. En moyenne, il lui coûte 7 %. Le **coût moyen pondéré du capital** (*weighted average cost of capital*, WACC) est cette moyenne, qui tient compte de la part de chaque source. Calculons celui de Merisier.

**Étape 1 : les parts.** Combien vaut l'argent de chacun ? Les actions valent 10 millions × 24 = 240 millions d'euros. La dette est de 80 millions. Total : 320. Les actions représentent **75 %** et la dette **25 %**. On prend bien la valeur **de marché** des actions, 240, et non les 69 millions du bilan : ce que les actionnaires ont en jeu aujourd'hui, c'est ce qu'ils obtiendraient en vendant.

**Étape 2 : le coût de la dette.** La banque demande 6 %. Mais les intérêts réduisent le bénéfice imposable. Pour 100 euros d'intérêts versés, Merisier paie 25 euros d'impôt en moins. La dette ne lui coûte donc réellement que 6 × (1 − 0,25) = **4,5 %**.

**Étape 3 : le coût des actions.** Au chapitre 15, le modèle CAPM nous a donné le rendement que l'on doit exiger pour le risque de Merisier : 3 % sans risque, plus 1,3 fois la prime de 5 %, soit **9,5 %**.

**Étape 4 : la moyenne.** 0,25 × 4,5 + 0,75 × 9,5 = **8,25 %**.

En général, on écrit :

$$ WACC = w_d\,r_d(1-t) + w_p\,r_p + w_e\,r_e $$

Les w (*weights*) sont les parts : d pour la dette, p pour les éventuelles actions de préférence, e pour les actions ordinaires (*equity*). Les r sont leurs coûts, et t le taux d'impôt. Notez que les actions de préférence n'ont pas de facteur (1 − t) : leurs dividendes ne réduisent pas l'impôt.

Nous pouvons répondre à la question laissée en suspens. Le ROIC de Merisier était de 13,3 %. Son argent lui coûte 8,3 %. Elle rapporte donc nettement plus qu'il ne coûte : elle **crée de la valeur**.

::: question
Le dossier de l'usine utilisait 9 %. Pourquoi pas 8,25 % ?
:::

Parce que ce taux correspond au risque **moyen** de Merisier. Le vélo cargo est un produit nouveau, plus incertain que ses vélos habituels. On ajoute donc une petite prime. À l'inverse, pour remplacer une vieille machine, un taux plus bas conviendrait. Chaque projet doit être jugé selon **son propre** risque.

### Pourquoi certaines entreprises paient-elles plus cher ?

Une partie de l'explication est la même pour toutes : le niveau général des taux, l'humeur des marchés, les impôts. Le reste dépend de l'entreprise. Un éditeur dont les clients paient un abonnement chaque mois a des revenus réguliers. Un studio de jeux vidéo qui vit d'un succès tous les trois ans, non. Le premier peut emprunter beaucoup et à bon prix.

Il faut aussi regarder les **coûts fixes**, dont nous avons vu l'effet au chapitre 38. Une entreprise vend pour 100, avec 30 de coûts variables et 60 de coûts fixes. Elle gagne 10. Si ses ventes baissent de 10 %, elles tombent à 90, les coûts variables à 27, et les coûts fixes restent à 60 : elle ne gagne plus que 3. Une baisse de 10 % des ventes a réduit le bénéfice de 70 %. On parle de **levier opérationnel** (*operating leverage*). Les intérêts de la dette sont eux aussi une charge fixe et ajoutent un second effet, le **levier financier**. Une entreprise qui cumule les deux est très risquée. Les prêteurs regardent enfin la qualité des biens que l'on peut leur donner en garantie.

### Et si l'on empruntait presque tout ?

La dette coûte 4,5 %, les actions 9,5 %. En remplaçant des actions par de la dette, on devrait faire baisser la moyenne. En 1958, les économistes Franco Modigliani et Merton Miller ont montré que ce raisonnement oublie quelque chose.

Commençons, comme eux, par un monde simplifié : ni impôt, ni faillite, ni frais, et tout le monde emprunte au même taux.

Dans ce monde, l'usine produit la même quantité de vélos, qu'elle soit financée par des actions ou par de la dette. Le financement décide seulement comment **partager** le bénéfice entre prêteurs et actionnaires. Couper une pizza autrement ne donne pas plus de pizza. C'est leur **première proposition** : la valeur de l'entreprise ne dépend pas de la façon dont elle est financée. On l'écrit V~L~ = V~U~, où L signifie « avec dette » (*levered*) et U « sans dette » (*unlevered*).

Mais alors, où passe l'avantage de la dette bon marché ? Quand l'entreprise s'endette, elle doit payer les intérêts quoi qu'il arrive. Le bénéfice des actionnaires devient plus incertain, donc ils **exigent davantage**. C'est leur **seconde proposition** :

$$ r_e = r_0 + (r_0 - r_d)\frac{D}{E} $$

r~e~ est ce qu'exigent les actionnaires, r~0~ ce qu'ils exigeraient sans dette, r~d~ le taux de la dette, D la dette et E la valeur des actions. Plus D augmente par rapport à E, plus r~e~ monte. Vérifions que cela compense exactement.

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

On utilise de plus en plus de dette à 5 %, mais les actionnaires réclament de plus en plus. La moyenne reste à 10 %.

### Revenir au monde réel, en deux étapes

**Ajoutons l'impôt.** Les intérêts réduisent l'impôt, les dividendes non. En s'endettant, l'entreprise laisse donc moins d'argent à l'État et davantage à ses financeurs. La pizza est toujours la même, mais la part de l'État rétrécit. La valeur devient :

$$ V_L = V_U + t\,D $$

Pour Merisier, 0,25 × 80 = **20 millions d'euros** de valeur en plus grâce à la dette. À ce compte, il faudrait emprunter le plus possible. Personne ne le fait. Il manque donc encore un élément.

**Ajoutons le risque de faillite.** Une entreprise très endettée inquiète. Les fournisseurs exigent d'être payés comptant, les clients craignent pour leur garantie, les meilleurs ingénieurs partent, les avocats coûtent cher. Ces **coûts de détresse financière** (*costs of financial distress*) apparaissent bien avant la faillite. Il faut les retirer :

$$ V_L = V_U + tD - PV(\text{coûts de détresse}) $$

PV (*present value*) désigne leur valeur actuelle. Avec un peu de dette, l'avantage fiscal domine et la valeur monte. Avec trop de dette, les coûts de détresse l'emportent et elle redescend. Il existe un niveau d'endettement **optimal**, là où la valeur est la plus haute et le WACC le plus bas. C'est la théorie du **compromis statique** (*static trade-off*).

<figure><img src="figures/structure-du-capital.svg" alt="La valeur de l'entreprise selon son endettement"/><figcaption>L'avantage fiscal fait d'abord monter la valeur. Au-delà d'un certain endettement, le risque de faillite la fait redescendre.</figcaption></figure>

### Ce que font vraiment les entreprises

Personne ne sait calculer précisément ce sommet. Les entreprises se fixent donc un objectif approximatif, leur **structure cible** (*target capital structure*), par exemple « une dette d'environ deux fois l'EBITDA », et s'en écartent quand une bonne occasion se présente.

On observe aussi une habitude. Quand il leur faut de l'argent, elles utilisent d'abord leurs bénéfices, puis elles empruntent, et elles n'émettent des actions qu'en **dernier recours**. Pourquoi ? Les dirigeants connaissent mieux l'entreprise que les investisseurs. S'ils vendent des actions, le marché se demande s'ils ne les jugent pas trop chères, et le cours baisse. Cet ordre de préférence s'appelle la **hiérarchie des financements** (*pecking order*).

Enfin, la dette a un effet sur la gouvernance. Des dirigeants qui doivent payer des intérêts chaque année ont moins d'argent à gaspiller.

::: warning
Trois erreurs fréquentes à l'examen : utiliser les valeurs du bilan au lieu des valeurs de marché ; oublier de multiplier le coût de la dette par (1 − t) ; appliquer aussi ce facteur aux actions de préférence.
:::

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
**Question 1, réponse C** *(F6)*. On pondère les deux coûts par les valeurs de marché. La dette bénéficie de l'économie d'impôt : 0,3 × 5 × 0,8 + 0,7 × 11.

**A** : C'est la moyenne simple des deux taux, sans pondération ni impôt.\
**B** : On a oublié l'économie d'impôt sur les intérêts.
:::

::: exam-answer
**Question 2, réponse A** *(F6)*. L'avantage de la dette moins chère est exactement compensé.

**B** : C'est le résultat **avec** impôt.\
**C** : Ce serait oublier que les actionnaires exigent davantage.
:::

::: exam-answer
**Question 3, réponse B** *(F6)*. On ajoute l'économie d'impôt, 0,25 × 200, et l'on retire le coût des difficultés possibles : 500 + 50 − 15.

**A** : On a oublié l'avantage fiscal.\
**C** : On a oublié les coûts de détresse.
:::

::: exam-answer
**Question 4, réponse A** *(F6)*. Elle envoie le signal que les dirigeants jugent peut-être le cours trop élevé.

**B** : Ils viennent en premier : ils ne demandent rien à personne.\
**C** : Elle passe avant les actions, car elle révèle moins d'incertitude.
:::

Nous savons décider d'un projet et le financer. Reste une question que l'on oublie facilement au milieu de tous ces calculs : pourquoi des clients donneraient-ils leur argent à cette entreprise ?

::: summary
- **WACC** = part de la dette × r~d~(1 − t) + part des actions de préférence × r~p~ + part des actions × r~e~, avec des parts en valeur de **marché**.
- ROIC > WACC : l'entreprise crée de la valeur.
- Un projet plus risqué que l'entreprise demande un taux plus élevé.
- **Modigliani et Miller**, sans impôt : la valeur ne dépend pas de la dette ; r~e~ augmente juste assez pour compenser. Avec impôt : V~L~ = V~U~ + tD.
- **Compromis statique** : avantage fiscal contre coûts de détresse.
- **Hiérarchie des financements** : bénéfices, puis dette, puis actions.
- Levier opérationnel : effet des coûts fixes. Levier financier : effet des intérêts.
:::
