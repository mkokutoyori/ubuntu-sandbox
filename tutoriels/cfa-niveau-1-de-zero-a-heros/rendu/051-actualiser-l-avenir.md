## Actualiser l'avenir

Une action vaut la somme de ce qu'elle rapportera, ramenée à aujourd'hui. Vous connaissez déjà les formules (chapitre 6). Il reste à décider **quoi** actualiser, à **quel taux**, et jusqu'à **quand**.

### Quatre flux possibles

| Modèle | On actualise | Au taux | On obtient |
|--------|--------------|:---:|-----------|
| **Dividendes** (*DDM*) | les dividendes | r~e~ | la valeur des **actions** |
| **FCFE** | ce qui **pourrait** être versé aux actionnaires | r~e~ | la valeur des **actions** |
| **FCFF** | ce qui revient à **tous** les financeurs | **WACC** | la valeur de l'**entreprise** ; on retire la dette nette |
| **Bénéfice résiduel** | bénéfice − r~e~ × capitaux propres | r~e~ | à ajouter à la valeur **comptable** |

::: warning
Le flux et le taux doivent parler du **même** groupe. Actualiser un FCFF au coût des actions, c'est ajouter des euros et des dollars. Cette erreur de type compile sans broncher, dans un tableur comme à l'examen.
:::

**Quand utiliser quoi ?** Dividendes : une entreprise mûre, qui distribue régulièrement. FCFE : quand les dividendes ne reflètent pas sa capacité. FCFF : quand la dette est lourde ou va beaucoup changer. Bénéfice résiduel : pas de dividende, ou des flux négatifs pour longtemps.

### Croissance constante, et ses limites

$$ V_0 = \frac{D_1}{r - g} $$

Quel g ? Une entreprise grandit avec ce qu'elle garde, multiplié par ce qu'elle en fait :

$$ g = b \times ROE $$

b est le **taux de rétention**. C'est la **croissance soutenable** (*sustainable growth*). Merisier : 0,60 × 23,3 % = **14,0 %**. Pour toujours ? Impossible : c'est même supérieur à r, et la formule s'effondre. Merisier est en phase de croissance ; elle finira par ralentir.

**Défauts du modèle** : g doit être **inférieur** à r ; le résultat explose quand r et g se rapprochent ; il ne convient ni aux entreprises sans dividende, ni aux cycliques, ni aux jeunes.

| r − g | Valeur pour D~1~ = 1 |
|:---:|:---:|
| 6 % | 16,7 |
| 5 % | 20,0 |
| 4 % | 25,0 |
| 3 % | 33,3 |

Un petit point de différence, et la valeur change d'un tiers. Deux analystes honnêtes peuvent donc être en total désaccord.

### Plusieurs étapes

On prévoit année par année pendant la croissance rapide, puis on ajoute une **valeur terminale**. Deux étapes : rapide, puis stable. Trois étapes : rapide, transition, stable.

Merisier : dividende de 0,60 ; +12 % par an pendant 5 ans ; puis +4 % ; r~e~ de 9,5 %.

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

Seize euros environ, contre 24 à l'écran. Aïe. Octave proteste : « ton modèle suppose qu'ils ne distribueront jamais plus de 40 % ! » Il a raison : une entreprise mûre distribue davantage. Avec 70 % de distribution une fois la croissance calmée, la valeur terminale grossit d'autant.

Refaisons-le. Bénéfice de l'année 5 : 1,50 × 1,12⁵ = 2,64. Dividende de l'année 6 : 2,64 × 1,04 × 0,70 = 1,92. Valeur terminale : ÷ 0,055 = 34,99. Ramenée à aujourd'hui, plus les cinq dividendes : **25,4 euros**. Presque le cours. Une seule hypothèse, dix euros d'écart. Ce n'est pas un défaut du modèle : c'est le modèle qui vous montre **où regarder**.

### Le bénéfice résiduel

Capitaux propres au départ : 6,90 euros par action. Les actionnaires exigent 9,5 %, soit 0,66. Si le bénéfice attendu est de 1,65, le bénéfice résiduel est de **0,99 euro**. Valeur = 6,90 + la somme actualisée de tous ces excédents. Le poids de la valeur terminale y est bien plus faible : une partie de la valeur est déjà là, au bilan.

### Actions de préférence

Un dividende fixe, sans fin : V = D ÷ r. Dividende de 5 euros, exigence de 8 % : **62,50 euros**.

Si elle a une date de remboursement, c'est une obligation : on actualise les dividendes et la valeur de remboursement. Dividende de 5, remboursement à 100 dans 6 ans, 8 % : **86,13**.

Les clauses modifient la valeur : *callable* (l'entreprise peut racheter) la **réduit** ; *putable* et *convertible* l'**augmentent**.

::: remember
Une option donnée à **vous** ajoute de la valeur. Une option donnée à **l'autre** en retire. Cette règle vaut pour les actions de préférence, les obligations et les crédits immobiliers.
:::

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
**Question 1, réponse A** *(A6)*. g = 0,60 × 15 % = 9 % ; 2,18 ÷ (0,12 − 0,09).

**B** : On a calculé g avec le taux de distribution au lieu du taux de rétention.\
**C** : On a oublié de faire croître le dividende d'une année.
:::

::: exam-answer
**Question 2, réponse B** *(A6)*. 30 ÷ 0,06 = 500, moins 180.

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

::: summary
- FCFF ↔ WACC → entreprise. FCFE et dividendes ↔ r~e~ → actions.
- g soutenable = rétention × ROE. Il faut g < r.
- Plusieurs étapes : flux un par un + valeur terminale actualisée depuis **la fin** de la phase rapide.
- Très sensible à r − g : la valeur terminale pèse souvent plus des trois quarts.
- Préférence perpétuelle : D ÷ r. *Callable* : moins chère ; *putable*, convertible : plus chère.
:::
