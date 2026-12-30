## La valeur par les flux futurs

Merisier vient de verser un dividende de 0,60 euro. Ce dividende devrait augmenter vite pendant quelques années, puis plus lentement. Nous savons depuis le chapitre 5 comment transformer une telle prévision en une valeur. Il suffit donc d'appliquer la formule et de comparer le résultat à 24 euros.

Le calcul est en effet simple. Ce qui l'est moins, c'est de choisir ce que l'on actualise, à quel taux, et avec quelle croissance. Ce chapitre s'intéresse à ces choix, et montre qu'un seul d'entre eux peut déplacer la valeur de dix euros.

### Quelle croissance supposer ?

Merisier garde 60 % de son bénéfice et l'investit. Si chaque euro investi rapporte 23 centimes par an, comme le suggère son ROE du chapitre 37, son bénéfice va augmenter. De combien ? Pour 100 euros de capitaux propres, elle gagne 23 euros, en garde 60 %, soit 14 euros. L'année suivante, elle travaille avec 114 euros au lieu de 100 : +14 %. En général :

$$ g = b \times ROE $$

g est la croissance et b le taux de rétention, la part du bénéfice que l'on garde. C'est la **croissance soutenable** (*sustainable growth*), celle que l'entreprise peut atteindre sans émettre d'actions ni s'endetter davantage en proportion. Pour Merisier : 0,60 × 23,3 % = **14,0 %**.

Peut-elle grandir de 14 % par an éternellement ? Non : en quelques siècles, elle serait plus grosse que l'économie mondiale. Merisier traverse une phase de croissance rapide, qui se calmera.

### Pourquoi la formule de Gordon ne suffit pas

Rappelons-la : valeur = prochain dividende ÷ (r − g), avec r le rendement exigé. Elle suppose une croissance constante, et exige que g soit plus petit que r. Avec g = 14 % et r = 9,5 %, elle n'a aucun sens. Elle ne convient pas non plus à une entreprise qui ne verse pas de dividende, ni à une entreprise cyclique.

Elle a aussi un défaut plus sournois. Voici ce qu'elle donne pour un prochain dividende de 1 euro, selon l'écart entre r et g.

| r − g | Valeur |
|:---:|:---:|
| 6 % | 16,7 |
| 5 % | 20,0 |
| 4 % | 25,0 |
| 3 % | 33,3 |

Entre 4 % et 3 %, un seul point d'écart, la valeur augmente d'un tiers. Or personne ne connaît g à un point près. Deux analystes compétents et honnêtes peuvent donc être en complet désaccord.

### Un modèle en deux étapes pour Merisier

Reprenons la méthode du chapitre 5. Supposons que le dividende augmente de 12 % par an pendant cinq ans, puis de 4 % par an. Le rendement exigé est de 9,5 %.

On calcule les cinq dividendes, on les actualise. À la fin de la cinquième année, la croissance devient constante : Gordon donne la **valeur terminale**, que l'on actualise aussi. Le programme fait le calcul, puis essaie d'autres hypothèses.

```python
def valeur(d0=0.60, rapide=0.12, annees=5, stable=0.04, r=0.095):
    d, total = d0, 0.0
    for t in range(1, annees + 1):
        d *= 1 + rapide
        total += d / (1 + r) ** t
    terminale = d * (1 + stable) / (r - stable)
    return total, terminale / (1 + r) ** annees

dividendes, reste = valeur()
print(f"dividendes {dividendes:.2f} + valeur terminale {reste:.2f} = {dividendes + reste:.2f} euros")
for stable in (0.03, 0.04, 0.05):
    print(f"croissance finale {stable:.0%} :", *(f"r={r:.1%} -> {sum(valeur(stable=stable, r=r)):5.1f}" for r in (0.085, 0.095, 0.105)))
```

```text
dividendes 3.21 + valeur terminale 12.70 = 15.91 euros
croissance finale 3% : r=8.5% ->  16.5 r=9.5% ->  13.9 r=10.5% ->  11.9
croissance finale 4% : r=8.5% ->  19.6 r=9.5% ->  15.9 r=10.5% ->  13.4
croissance finale 5% : r=8.5% ->  24.4 r=9.5% ->  18.9 r=10.5% ->  15.4
```

Seize euros environ. L'action en coûte 24. Faut-il en conclure qu'elle est beaucoup trop chère ?

Vérifions d'abord nos hypothèses. Nous avons supposé que Merisier distribuera **toujours** 40 % de son bénéfice. Mais elle garde 60 % aujourd'hui parce qu'elle construit des usines. Quand elle ne grandira plus que de 4 % par an, elle n'aura plus besoin d'autant d'argent. Elle distribuera davantage, disons 70 %.

Refaisons la fin du calcul.

- Bénéfice par action de l'année 5 : 1,50 × 1,12⁵ = 2,64 euros.
- Dividende de l'année 6 : 2,64 × 1,04 × 0,70 = 1,92 euros.
- Valeur terminale : 1,92 ÷ (0,095 − 0,04) = 34,99 euros, dans cinq ans.
- Ramenée à aujourd'hui, et augmentée des cinq premiers dividendes : **25,4 euros**.

Nous voilà presque au prix du marché. Une seule hypothèse modifiée, et la valeur a gagné neuf euros.

::: remember
Le modèle ne donne pas « la » valeur. Il montre quelle hypothèse compte le plus. Ici, tout dépend de ce que Merisier distribuera quand elle aura fini de grandir. C'est donc la question à étudier en priorité.
:::

### Dividendes, ou argent disponible ?

Beaucoup d'entreprises versent très peu de dividendes alors qu'elles pourraient en verser. D'autres en versent qu'elles ne devraient pas. Le dividende n'est donc pas toujours un bon reflet de ce que l'entreprise rapporte. On peut le remplacer par les flux disponibles du chapitre 31.

Deux possibilités, et il faut faire attention à un point : le flux et le taux doivent concerner **les mêmes personnes**.

- Le **FCFE** est ce qui pourrait être versé aux seuls **actionnaires**. On l'actualise au taux qu'exigent les actionnaires, r~e~. On obtient directement la valeur des **actions**.
- Le **FCFF** est disponible pour les prêteurs **et** les actionnaires. On l'actualise à leur taux moyen, le **WACC** (chapitre 44). On obtient la valeur de l'**entreprise entière**. Pour avoir celle des actions, on retire la dette nette, c'est-à-dire les emprunts moins la trésorerie.

Exemple. Une entreprise aura un FCFF de 30 millions l'an prochain, en croissance de 3 % par an. Son WACC est de 9 %, sa dette nette de 100 millions. L'entreprise vaut 30 ÷ (0,09 − 0,03) = 500 millions. Les actions valent 500 − 100 = **400 millions**.

::: warning
Actualiser un FCFF avec le taux des actionnaires est une erreur classique. Rien ne la signale : le calcul donne un résultat, il est seulement faux.
:::

On choisit les dividendes pour une entreprise installée qui distribue régulièrement ; le FCFE quand ses dividendes ne reflètent pas ce qu'elle pourrait verser ; le FCFF quand elle est très endettée ou que sa dette va beaucoup changer. C'est ce dernier que nous utiliserons au chapitre 53.

### Partir du bilan : le bénéfice résiduel

La méthode du bénéfice résiduel, présentée au chapitre précédent, s'applique aussi action par action. Les capitaux propres de Merisier représentent 69 ÷ 10 = 6,90 euros par action. À 9,5 %, les actionnaires exigent 0,66 euro par an. Si l'on attend un bénéfice de 1,65 euro l'an prochain, l'excédent est de **0,99 euro**. La valeur de l'action est de 6,90 euros plus tous ces excédents futurs, actualisés.

Son avantage : une partie de la valeur, les 6,90 euros, est déjà là. On dépend moins d'une valeur terminale incertaine. On l'emploie pour des entreprises qui ne versent pas de dividende ou dont les flux seront longtemps négatifs.

### Les actions de préférence

C'est le cas le plus simple. Une action de préférence verse toujours la même somme, sans fin. C'est une rente perpétuelle : dividende ÷ taux. Avec 5 euros de dividende et un taux exigé de 8 % : 5 ÷ 0,08 = **62,50 euros**.

Si elle doit être remboursée 100 euros dans six ans, on actualise les six dividendes et le remboursement : **86,13 euros**.

Il faut ensuite tenir compte des clauses du chapitre 47. Un droit qui **vous** appartient (convertir, revendre à l'entreprise) augmente la valeur. Un droit qui appartient à **l'entreprise** (racheter) la diminue. Cette règle servira de nouveau pour les obligations.

### À l'examen

::: exam-question
**Question 1.** Une entreprise a un ROE de 15 % et distribue 40 % de son bénéfice. Son dernier dividende est de 2 euros, et le rendement exigé de 12 %. Que vaut l'action à croissance soutenable constante ?

**A.** 72,67\
**B.** 35,33\
**C.** 66,67
:::

::: exam-question
**Question 2.** Le FCFF attendu est de 30 l'an prochain, avec une croissance perpétuelle de 3 %. Le WACC est de 9 %, le coût des fonds propres de 12 %, la dette nette de 180. Que valent les actions ?

**A.** 500\
**B.** 320\
**C.** 153
:::

::: exam-question
**Question 3.** Une action ne verse rien pendant trois ans, puis versera 2 euros à la fin de l'année 4, avec 5 % de croissance ensuite. Le rendement exigé est de 10 %. Que vaut-elle aujourd'hui ?

**A.** 30,05\
**B.** 40,00\
**C.** 27,32
:::

::: exam-question
**Question 4.** Quelle clause réduit la valeur d'une action de préférence pour l'investisseur ?

**A.** Le droit pour le porteur de la revendre\
**B.** Le droit de la convertir en actions ordinaires\
**C.** Le droit pour l'émetteur de la racheter
:::

::: exam-answer
**Question 1, réponse A** *(A6)*. La croissance vient des bénéfices conservés : 0,60 × 15 % = 9 %. Le prochain dividende sera de 2 × 1,09 = 2,18 : 2,18 ÷ (0,12 − 0,09).

**B** : On a calculé g avec le taux de distribution au lieu du taux de rétention.\
**C** : On a oublié de faire croître le dividende d'une année.
:::

::: exam-answer
**Question 2, réponse B** *(A6)*. Le FCFF s'actualise au WACC et donne la valeur de toute l'entreprise : 30 ÷ (0,09 − 0,03) = 500. On retire ensuite la dette nette de 180.

**A** : C'est la valeur de l'entreprise, dette comprise.\
**C** : On a actualisé le FCFF au coût des fonds propres.
:::

::: exam-answer
**Question 3, réponse A** *(A6)*. 2 ÷ 0,05 = 40 à l'année 3, puis trois ans d'actualisation.

**B** : On a oublié de ramener la valeur à aujourd'hui.\
**C** : La formule donne la valeur un an avant le premier dividende : l'année 3.
:::

::: exam-answer
**Question 4, réponse C** *(A6)*. Il l'exercera quand cela l'arrange, donc quand cela gêne l'investisseur.

**A** : C'est une protection : elle augmente la valeur.\
**B** : C'est une chance supplémentaire de gain.
:::

Actualiser l'avenir nous a donné une valeur comprise entre 16 et 26 euros selon les hypothèses. C'est vague. Essayons une approche différente : regarder à quel prix se vendent les entreprises semblables.

::: summary
- Croissance soutenable : g = taux de rétention × ROE.
- Gordon exige g < r et une croissance stable. Il est très sensible à l'écart r − g.
- Plusieurs étapes : les flux année par année, puis une valeur terminale, le tout actualisé.
- Dividendes et **FCFE** au taux des actionnaires → valeur des actions. **FCFF** au **WACC** → valeur de l'entreprise, dont on retire la dette nette.
- Bénéfice résiduel : valeur comptable + excédents futurs actualisés.
- Action de préférence perpétuelle : D ÷ r. Un droit pour l'investisseur augmente la valeur, un droit pour l'émetteur la réduit.
:::
