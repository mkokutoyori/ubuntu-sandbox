## Le temps a un prix : la valeur actuelle

On vous propose 100 euros tout de suite, ou 100 euros dans un an. Vous choisissez tout de suite, et vous avez raison : vous pourriez les placer à 5 % et posséder 105 euros l'an prochain. Mais si l'on vous propose 100 euros tout de suite ou **110** euros dans un an ? Et 100 euros tout de suite contre 60 euros dans un an et 50 dans deux ans ?

Dès que des sommes tombent à des dates différentes, on ne peut plus les comparer d'un coup d'œil. Or c'est toujours le cas en finance : on donne de l'argent aujourd'hui pour en recevoir plus tard, en plusieurs fois. Ce chapitre donne la méthode pour comparer. Elle tient en une idée, et cette idée permettra de calculer ce que vaut un prêt, puis une action. C'est sans doute le chapitre le plus important du livre.

### Avancer et reculer dans le temps

Commençons par ce que nous savons déjà. À 5 % par an, 100 euros placés aujourd'hui deviennent 105 euros dans un an, puis 110,25 euros dans deux ans. Pour avancer d'une année, on multiplie par 1,05.

Retournons la phrase. Quelqu'un vous doit 105 euros dans un an. Combien cette promesse vaut-elle **aujourd'hui** ? Elle vaut 100 euros, car avec 100 euros placés à 5 % vous obtiendriez exactement la même chose. Pour reculer d'une année, on **divise** donc par 1,05.

Pour une somme de 1 000 euros reçue dans cinq ans, à 6 % par an, on divise cinq fois par 1,06 : 1 000 ÷ 1,06^5^ = **747,26 euros**. Cela veut dire que si vous placez 747,26 euros à 6 %, vous aurez 1 000 euros dans cinq ans. Recevoir l'un aujourd'hui ou l'autre dans cinq ans revient au même pour vous.

Cette opération s'appelle **actualiser** (*discounting*), et son résultat est la **valeur actuelle** (*present value*, PV). La somme future est la **valeur future** (*future value*, FV).

$$ FV = PV\,(1+r)^n \qquad PV = \frac{FV}{(1+r)^n} $$

r est le taux par période, appelé ici **taux d'actualisation**, et n le nombre de périodes. La première formule avance, la seconde recule.

::: question
Quel taux faut-il prendre ?
:::

Celui que l'on pourrait gagner ailleurs avec le même niveau de risque. C'est le rendement exigé du chapitre 4. Si la promesse vient d'un État solide, on prend un taux faible. Si elle vient d'une petite entreprise fragile, on prend un taux plus élevé. Plus le taux est élevé, plus on divise par un grand nombre, et moins la promesse vaut aujourd'hui. C'est bien ce que l'on attend : une promesse douteuse vaut moins cher.

De la même façon, plus la date est lointaine, plus on divise de fois, et moins la somme vaut aujourd'hui.

::: remember
On n'additionne et on ne compare **jamais** deux sommes de dates différentes. On les ramène d'abord toutes à la même date, en général aujourd'hui. Considérez « 100 euros de 2027 » et « 100 euros de 2030 » comme deux monnaies différentes, qu'il faut convertir.
:::

Répondons à la question du début. Au taux de 5 %, 60 euros dans un an valent 60 ÷ 1,05 = 57,14 euros, et 50 euros dans deux ans valent 50 ÷ 1,05² = 45,35 euros. Une fois ramenées à aujourd'hui, on a le droit de les additionner : 102,49 euros. C'est plus que 100 : acceptez l'offre.

### Ce que vaut un prêt

Nous pouvons maintenant calculer le prix d'une obligation, c'est-à-dire d'un morceau de dette (chapitre 2). La méthode est toujours la même : dresser la liste des sommes que l'on recevra, actualiser chacune, additionner.

Le cas le plus simple est l'obligation qui ne verse rien pendant sa vie et rembourse tout à la fin. On l'appelle **zéro-coupon** (*zero-coupon bond*). Si elle paie 1 000 euros dans cinq ans et si l'on exige 6 %, elle vaut 747,26 euros : nous venons de le calculer. L'acheteur gagne sa vie sur la différence entre ce qu'il paie et ce qu'il reçoit.

La plupart des obligations versent en plus un intérêt chaque année. Ce versement s'appelle un **coupon**, car autrefois on détachait réellement un petit bout de papier pour le réclamer. Merisier émet une obligation de 1 000 euros, remboursée dans quatre ans, avec un coupon de 5 % par an, donc 50 euros. Au moment où vous voulez l'acheter, les investisseurs exigent 6 % pour ce genre de risque. Que vaut-elle ?

Vous recevrez 50 euros dans un, deux et trois ans, puis 1 050 euros la quatrième année (le dernier coupon et le remboursement). On actualise chaque somme selon sa date.

| Année | Somme reçue | On divise par | Valeur aujourd'hui |
|:-----:|:----:|:--------:|:------------------:|
| 1 | 50 | 1,06 | 47,17 |
| 2 | 50 | 1,06² | 44,50 |
| 3 | 50 | 1,06³ | 41,98 |
| 4 | 1 050 | 1,06⁴ | 831,70 |
| **Total** | | | **965,35** |

Elle vaut un peu moins de 1 000 euros, et l'on comprend pourquoi. Elle verse 5 % alors que l'on trouve 6 % ailleurs. Pour que quelqu'un l'achète, il faut lui accorder un rabais.

La calculatrice fait ce calcul avec les cinq touches du chapitre 3 : `4` `N` · `6` `I/Y` · `50` `PMT` · `1000` `FV` · `CPT` `PV`. Vous savez maintenant ce que la machine fait derrière : elle actualise chaque somme et les additionne.

### Des versements égaux : l'annuité

Quand les versements sont tous égaux et régulièrement espacés, comme un loyer ou une mensualité, on parle d'une **annuité** (*annuity*). S'il y en a trente, les actualiser un par un prend du temps. Une formule donne directement le total :

$$ PV = A \times \frac{1 - (1+r)^{-n}}{r} $$

A est le montant de chaque versement, r le taux par période, n le nombre de versements. L'exposant négatif veut simplement dire « divisé par » : (1 + r)^−n^ est la même chose que 1 ÷ (1 + r)^n^.

Testons-la. On vous promet 100 euros par an pendant trois ans, au taux de 5 %. À la main : 100 ÷ 1,05 + 100 ÷ 1,05² + 100 ÷ 1,05³ = 272,32. Avec la formule : 1,05^−3^ = 0,8638, donc 100 × (1 − 0,8638) ÷ 0,05 = 272,32. C'est la même chose, plus vite.

### Des versements sans fin : la rente perpétuelle

Certains placements versent la même somme pour toujours. On parle alors de **rente perpétuelle** (*perpetuity*). Une somme infinie de versements devrait valoir une somme infinie, non ?

Eh bien, pas du tout, et un raisonnement simple le montre. Placez 800 euros à 5 %. Chaque année, vous retirez les 40 euros d'intérêts, et les 800 euros restent intacts. Vous pouvez continuer éternellement. Une rente de 40 euros par an pour toujours équivaut donc à 800 euros aujourd'hui. On passe de l'un à l'autre en divisant : 40 ÷ 0,05 = **800**.

$$ PV = \frac{A}{r} $$

Comment une infinité de versements peut-elle tenir dans 800 euros ? Parce que les versements lointains ne valent presque plus rien aujourd'hui. Le programme suivant additionne les valeurs actuelles des 40 euros sur des durées de plus en plus longues.

```python
for annees in (10, 50, 100, 300):
    print(annees, "ans :", round(sum(40 / 1.05 ** t for t in range(1, annees + 1)), 2))
```

```text
10 ans : 308.87
50 ans : 730.24
100 ans : 793.92
300 ans : 800.0
```

Au bout de cent ans, on est déjà à 794 euros sur 800. Les siècles suivants n'ajoutent presque rien.

::: warning
Ces deux formules supposent que le premier versement arrive **dans une période**, et non aujourd'hui. Elles donnent la valeur une période avant le premier versement. Si une rente de 40 euros commence dans quatre ans, 40 ÷ 0,05 = 800 est sa valeur dans **trois** ans. Il faut encore l'actualiser trois fois : 800 ÷ 1,05³ = 691,07 euros. Se tromper d'une année est l'erreur la plus fréquente du chapitre.
:::

Il arrive que le premier versement ait lieu tout de suite, comme un loyer payé d'avance. On parle alors d'annuité **de début de période** (*annuity due*). Chaque somme arrive un an plus tôt, donc elle vaut (1 + r) fois plus. On calcule l'annuité ordinaire, et l'on multiplie le résultat par (1 + r).

### Ce que vaut une action

Une action ne promet rien et ne rembourse jamais. Comment lui donner une valeur ? Demandons-nous ce que son propriétaire recevra. Tant qu'il la garde, il reçoit les dividendes. S'il la vend, le prix qu'il obtient dépend des dividendes que l'acheteur suivant espère recevoir. En remontant ainsi d'acheteur en acheteur, il ne reste que les dividendes. **La valeur d'une action est donc la somme de tous ses dividendes futurs, actualisés.**

Le problème est que nous ne connaissons pas ces dividendes. Il faut faire des hypothèses, de la plus simple à la plus réaliste.

**Hypothèse 1 : le dividende ne change jamais.** C'est le cas de certaines actions particulières, dites **de préférence**, qui versent une somme fixe. Avec 3 euros par an sans fin et un taux exigé de 7,5 %, c'est une rente perpétuelle : 3 ÷ 0,075 = **40 euros**.

**Hypothèse 2 : le dividende augmente chaque année du même pourcentage.** Une entreprise qui grandit verse de plus en plus. Supposons qu'elle vienne de payer 2 euros, et que ce montant augmente de 4 % par an. Le prochain sera de 2,08 euros, le suivant de 2,16 euros, et ainsi de suite. Si l'on exige 9 %, la valeur de l'action se calcule ainsi :

$$ PV = \frac{D_1}{r - g} $$

D~1~ est le **prochain** dividende, r le taux exigé et g le taux de croissance (« growth » en anglais). C'est la formule de la rente perpétuelle, avec une seule différence : on retire la croissance du taux. Comme on divise par un nombre plus petit, la valeur est plus grande, ce qui est normal puisque les versements augmentent. Ici : 2,08 ÷ (0,09 − 0,04) = **41,60 euros**. Sans croissance, la même action ne vaudrait que 2 ÷ 0,09 = 22,22 euros.

Cette formule porte le nom de l'économiste Myron **Gordon** ; on parle aussi de modèle à **croissance constante** (*constant growth*). Elle exige que r soit plus grand que g. Sinon, chaque dividende actualisé serait plus grand que le précédent et la somme n'aurait pas de limite, ce qui n'a pas de sens pour une entreprise réelle.

::: error
Diviser le dividende qui vient d'être versé : 2 ÷ 0,05 = 40 euros. C'est faux, car ce dividende est déjà parti dans la poche de l'ancien propriétaire. L'acheteur touchera d'abord le **suivant**, D~1~ = 2 × 1,04. Dans un énoncé, repérez si l'on vous donne le dividende « qui vient d'être payé » ou « attendu l'an prochain ».
:::

**Hypothèse 3 : une croissance rapide d'abord, plus calme ensuite.** C'est souvent plus réaliste. Une jeune entreprise vient de verser un dividende de 1 euro. On pense qu'il augmentera de 20 % par an pendant deux ans, grâce à un nouveau produit, puis de 4 % par an. On exige toujours 9 %. Procédons par étapes.


*Étape 1 : écrire les dividendes des années rapides.* D~1~ = 1 × 1,20 = 1,20 euro. D~2~ = 1,20 × 1,20 = 1,44 euro.

*Étape 2 : résumer tout ce qui vient après.* À partir de la troisième année, la croissance est constante, donc la formule de Gordon s'applique. Le dividende de l'année 3 est D~3~ = 1,44 × 1,04 = 1,4976 euro. Divisé par 0,09 − 0,04, il donne 29,95 euros. Cette valeur est celle que l'action aura **dans deux ans**, puisque la formule recule toujours d'une période par rapport au premier versement. On l'appelle la **valeur terminale** (*terminal value*).

*Étape 3 : tout ramener à aujourd'hui.* Dans un an, on reçoit 1,20. Dans deux ans, on reçoit 1,44 et l'on possède une action qui vaut 29,95 euros. Donc :

1,20 ÷ 1,09 + (1,44 + 29,95) ÷ 1,09² = **27,52 euros**.

Regardons de quoi ce résultat est fait. La valeur terminale actualisée représente à elle seule 92 % du total. Autrement dit, la valeur d'une action dépend surtout de ce qui se passera **après** la période que l'on sait prévoir. Une petite différence d'opinion sur la croissance à long terme change beaucoup le résultat. C'est pour cela que deux analystes sérieux peuvent trouver des valeurs très différentes.

### Dans l'autre sens : ce que le prix nous apprend

Jusqu'ici, nous connaissions le taux et nous cherchions la valeur. Mais sur un marché, le prix est affiché. On peut donc retourner la question : à ce prix, quel rendement vais-je obtenir ? Quelle croissance les autres espèrent-ils ?

**Pour une obligation.** Un zéro-coupon qui paiera 1 000 euros dans quatre ans se vend 820 euros. Le taux est celui qui fait passer de 820 à 1 000 en quatre ans : (1 000 ÷ 820)^1/4^ − 1 = **5,09 %**. Quand il y a des coupons, on laisse la calculatrice chercher, avec `CPT` `I/Y`. Ce taux s'appelle le **rendement à l'échéance** (*yield-to-maturity*, YTM). C'est ce que l'on gagne par an si l'on garde l'obligation jusqu'au bout.

**Pour une action.** Reprenons la formule de Gordon et isolons r :

$$ r = \frac{D_1}{P} + g $$

P est le prix observé. La formule se lit : « mon rendement est fait du dividende que je reçois, rapporté au prix payé, plus la croissance ». Une action à 30 euros, un prochain dividende de 1,50 euro et une croissance de 4 % donnent 5 % + 4 % = **9 %**.

On peut aussi isoler g. Si les investisseurs exigent 10 % sur cette même action, c'est qu'ils comptent sur une croissance de 10 − 5 = **5 % par an, pour toujours**. Vous pouvez alors juger : est-ce plausible ? Une entreprise qui grandirait éternellement plus vite que l'économie de son pays finirait par être plus grosse que le pays lui-même.

**Un rapport très utilisé.** Les professionnels disent souvent qu'une action « se paie 16 fois le bénéfice ». Ils divisent le prix d'une action par le bénéfice que l'entreprise fait par action. Ce rapport s'appelle le **PER** (*price-to-earnings ratio*). Quel PER serait justifié ? En divisant la formule de Gordon par le bénéfice attendu E~1~, on obtient :

$$ \frac{P}{E_1} = \frac{D_1/E_1}{r-g} $$

En haut, D~1~/E~1~ est la part du bénéfice que l'entreprise distribue. Si elle en distribue 40 %, si l'on exige 9 % et si la croissance est de 5 %, l'action devrait valoir 0,40 ÷ 0,04 = **10 fois** son bénéfice. Or Merisier se vend 16 fois le sien. Les acheteurs espèrent donc davantage que ces hypothèses. Ont-ils raison ? C'est exactement la question de Nadia, et nous y reviendrons avec les comptes de l'entreprise en main.

### Des sommes toutes différentes

Dernier cas : un placement dont les versements n'ont rien de régulier. Un projet coûte 100 aujourd'hui, puis rapporte 30, 50 et 60 les trois années suivantes. Est-il intéressant si l'on exige 10 % ?

On actualise tout, en comptant la dépense en négatif : −100 + 30 ÷ 1,10 + 50 ÷ 1,10² + 60 ÷ 1,10³ = **13,67**. Le résultat est positif : le projet rapporte plus que les 10 % exigés.

On peut aussi chercher le taux exact qu'il rapporte, c'est-à-dire le taux pour lequel ce total devient nul. Il s'appelle le **taux de rendement interne** (*internal rate of return*, IRR). Il n'existe pas de formule pour le trouver : on essaie des taux jusqu'à tomber sur le bon, et la machine le fait très bien.

Sur la BA II Plus, on entre d'abord la liste des sommes : `CF` · `2nd` `CLR WORK` · `100` `+/−` `ENTER` · `↓` `30` `ENTER` · `↓` `↓` `50` `ENTER` · `↓` `↓` `60` `ENTER`. (La double flèche saute une case qui sert à répéter un montant.) Puis `NPV` `10` `ENTER` `↓` `CPT` donne 13,67, et `IRR` `CPT` donne **16,79 %**. Entraînez-vous à ces gestes : nous les reprendrons au prochain chapitre.

### À l'examen

::: exam-question
**Question 1.** Une action vient de verser un dividende de 3,00 euros. Il doit croître de 5 % par an, et le rendement exigé est de 11 %. Que vaut-elle ?

**A.** 50,00\
**B.** 52,50\
**C.** 28,64
:::

::: exam-question
**Question 2.** Une rente perpétuelle verse 60 euros par an, le premier versement ayant lieu dans 5 ans. Le taux est de 6 %. Que vaut-elle aujourd'hui ?

**A.** 792,09\
**B.** 747,26\
**C.** 1 000,00
:::

::: exam-question
**Question 3.** Une action se vend 48 euros. Le prochain dividende sera de 1,92 euro, et les investisseurs exigent 9 %. Quelle croissance perpétuelle le prix suppose-t-il ?

**A.** 4,0 %\
**B.** 13,0 %\
**C.** 5,0 %
:::

::: exam-answer
**Question 1, réponse B** *(Q2)*. Le dividende de 3,00 est déjà versé. Le prochain sera de 3 × 1,05 = 3,15, que l'on divise par 11 % − 5 %.

**A** : On a utilisé le dividende déjà versé au lieu du prochain.\
**C** : On a oublié de retirer la croissance au dénominateur.
:::

::: exam-answer
**Question 2, réponse A** *(Q2)*. 60 ÷ 0,06 = 1 000 à l'année 4, puis quatre ans d'actualisation.

**B** : La formule donne la valeur une période avant le premier flux : l'année 4, pas l'année 5.\
**C** : Ce serait juste si le premier versement tombait dans un an.
:::

::: exam-answer
**Question 3, réponse C** *(Q2)*. On retourne la formule de Gordon : g = r − D~1~ ÷ P, soit 9 % − 1,92 ÷ 48.

**A** : C'est le rendement du dividende, pas la croissance.\
**B** : On ajoute le rendement du dividende au lieu de le retrancher.
:::

Vous savez maintenant comparer des sommes de dates différentes, et trouver le taux caché dans une série de versements. Le chapitre suivant s'en sert pour résoudre un petit mystère : comment un fonds peut-il gagner de l'argent pendant que sa cliente en perd ?

::: summary
- Avancer d'une année : multiplier par (1 + r). Reculer d'une année : diviser par (1 + r). Reculer s'appelle **actualiser**.
- On n'additionne que des sommes ramenées à la **même date**.
- Prix d'une obligation : somme des coupons et du remboursement, actualisés.
- Annuité : A × [1 − (1 + r)^−n^] ÷ r. Rente perpétuelle : A ÷ r. Les deux donnent la valeur **une période avant** le premier versement.
- Action à croissance constante : D~1~ ÷ (r − g), avec le **prochain** dividende et r > g.
- Croissance en plusieurs temps : dividendes un par un, puis valeur terminale, le tout actualisé.
- À partir du prix : r = D~1~/P + g ; PER justifié = part distribuée ÷ (r − g).
- Le taux de rendement interne est le taux qui rend nul le total actualisé.
:::
