## L'impôt à retardement

Merisier tient **deux** comptabilités, et c'est parfaitement légal : une pour ses actionnaires, une pour le fisc. Les règles ne sont pas les mêmes. L'écart entre les deux porte un nom qui fait peur, l'**impôt différé** (*deferred tax*). Il s'agit d'un simple problème de décalage dans le temps.

### Deux bénéfices

- Le **bénéfice comptable** (*accounting profit*) : avant impôt, selon les normes.
- Le **bénéfice imposable** (*taxable income*) : selon la loi fiscale.
- L'**impôt exigible** (*taxes payable*) : bénéfice imposable × taux. Ce qu'on doit au fisc cette année.
- La **charge d'impôt** (*income tax expense*) : ce que montre le compte de résultat.

$$ \text{charge} = \text{impôt exigible} + \Delta DTL - \Delta DTA $$

DTL : *deferred tax liability*, impôt différé passif. DTA : *deferred tax asset*, impôt différé actif.

### Le mécanisme sur un exemple

Une machine de 90, sur 3 ans. L'entreprise l'amortit de 30 par an. Le fisc autorise 45, 30, puis 15. Bénéfice avant amortissement : 100. Impôt : 25 %.

| | Année 1 | Année 2 | Année 3 | Total |
|---|:---:|:---:|:---:|:---:|
| Bénéfice comptable | 70 | 70 | 70 | 210 |
| Bénéfice imposable | 55 | 70 | 85 | 210 |
| **Impôt exigible** | 13,75 | 17,50 | 21,25 | 52,50 |
| **Charge d'impôt** | 17,50 | 17,50 | 17,50 | 52,50 |
| Machine dans les comptes | 60 | 30 | 0 | |
| Machine pour le fisc (*tax base*) | 45 | 15 | 0 | |
| **DTL** en fin d'année | 3,75 | 3,75 | 0 | |

La première année, on paie 3,75 de moins que la charge. Ce n'est pas un cadeau, c'est un **crédit** : on les paiera l'année 3. On inscrit donc une dette de 3,75 : (60 − 45) × 25 %.

```python
taux, benefice = 0.25, 100
compta, fisc = [30, 30, 30], [45, 30, 15]
valeur, base, dtl = 90, 90, 0.0
for an, (c, f) in enumerate(zip(compta, fisc), start=1):
    valeur, base = valeur - c, base - f
    nouveau = (valeur - base) * taux
    exigible = (benefice - f) * taux
    print(f"an {an} : exigible {exigible:.2f} + variation {nouveau - dtl:+.2f} = charge {exigible + nouveau - dtl:.2f}")
    dtl = nouveau
```

```text
an 1 : exigible 13.75 + variation +3.75 = charge 17.50
an 2 : exigible 17.50 + variation +0.00 = charge 17.50
an 3 : exigible 21.25 + variation -3.75 = charge 17.50
```

### La règle des deux colonnes

On compare la valeur **comptable** et la valeur **fiscale** (*tax base*) :

| | Comptable > fiscale | Comptable < fiscale |
|---|:---:|:---:|
| un **actif** | **DTL** : on paiera plus tard | **DTA** |
| une **dette** | **DTA** : on économisera plus tard | **DTL** |

Exemple de DTA : une provision pour garantie de 10. Comptable : 10 dès aujourd'hui. Fiscale : zéro, car le fisc ne déduit que les réparations **payées**. DTA = 10 × 25 % = **2,5**. Autre cas : des pertes passées que l'on pourra déduire plus tard.

::: remember
**DTL** = impôt **évité aujourd'hui**, payé demain. **DTA** = impôt **payé aujourd'hui** (ou perte), récupéré demain.
:::

Un DTA ne vaut que si l'on fait un jour des bénéfices. Sinon, à quoi bon une réduction d'impôt sans impôt ? En US GAAP, on l'affiche avec une **provision** (*valuation allowance*) ; en IFRS, on ne l'inscrit que s'il est **probable** qu'il serve. Une direction qui réduit cette provision sans raison augmente son bénéfice d'un trait de plume.

### Temporaire ou permanent

- **Différence temporaire** : elle se résorbe un jour. Elle crée un impôt différé.
- **Différence permanente** : jamais. Une amende non déductible, un revenu exonéré. **Pas** d'impôt différé ; en revanche, le taux effectif s'écarte du taux légal.

### L'analyste face au DTL : dette ou pas dette ?

- Il se **résorbera** : c'est une vraie dette. On la garde.
- Il ne se résorbera **jamais**, car l'entreprise achète sans cesse de nouvelles machines et reporte toujours : on le traite comme des **capitaux propres**.
- On n'en sait rien : on l'**exclut** des deux.

Si le taux d'impôt **change**, on recalcule tout au nouveau taux. Une baisse de 25 à 20 % réduit un DTL de 3,75 à 3,00 : le résultat gagne 0,75. Elle réduit aussi les DTA : perte. Une baisse d'impôt peut donc faire mal, l'année où elle est votée, à une entreprise pleine de DTA.

### Trois taux

| Taux | Calcul | Sert à |
|------|--------|--------|
| **légal** (*statutory*) | écrit dans la loi | point de départ |
| **effectif** (*effective tax rate*, ETR) | charge d'impôt ÷ bénéfice avant impôt | prévoir le **bénéfice** |
| **en trésorerie** (*cash tax rate*) | impôt **payé** ÷ bénéfice avant impôt | prévoir l'**argent** |

Dans notre exemple, année 1 : légal 25 %, effectif 17,5 ÷ 70 = 25 %, trésorerie 13,75 ÷ 70 = **19,6 %**.

Les notes contiennent un **rapprochement** entre taux légal et taux effectif : pays moins taxés, crédits de recherche, éléments exceptionnels. Avant de prévoir, retirez ce qui ne se répétera pas. Un taux effectif très inférieur à celui des concurrents, année après année, mérite une question : cela durera-t-il ?

### À l'examen

::: exam-question
**Question 1.** Une machine a une valeur comptable de 400 et une valeur fiscale de 280. Le taux d'impôt est de 25 %. Qu'inscrit l'entreprise ?

**A.** Un impôt différé passif de 120\
**B.** Un impôt différé actif de 30\
**C.** Un impôt différé passif de 30
:::

::: exam-question
**Question 2.** L'impôt exigible est de 80. Pendant l'année, le DTL augmente de 12 et le DTA augmente de 5. Quelle est la charge d'impôt ?

**A.** 73\
**B.** 87\
**C.** 97
:::

::: exam-question
**Question 3.** Une amende n'est jamais déductible. Quelle est sa conséquence ?

**A.** Un taux effectif supérieur au taux légal, sans impôt différé\
**B.** Un impôt différé actif\
**C.** Un taux effectif égal au taux légal
:::

::: exam-question
**Question 4.** Une entreprise renouvelle sans cesse ses machines, et son DTL grandit chaque année. Comment un analyste le traite-t-il de préférence ?

**A.** Comme des capitaux propres\
**B.** Comme une dette\
**C.** Comme un actif
:::

::: exam-answer
**Question 1, réponse C** *(C9)*. (400 − 280) × 25 % : l'impôt évité aujourd'hui sera payé plus tard.

**A** : C'est la différence temporaire elle-même, avant application du taux.\
**B** : Pour un actif, il faudrait une valeur comptable **inférieure** à la valeur fiscale.
:::

::: exam-answer
**Question 2, réponse B** *(C9)*. 80 + 12 − 5.

**A** : Les deux signes sont inversés.\
**C** : Une hausse du DTA réduit la charge, elle ne l'augmente pas.
:::

::: exam-answer
**Question 3, réponse A** *(C9)*. La différence est permanente : elle ne se résorbera pas.

**B** : Il suppose une déduction future, qui n'arrivera jamais.\
**C** : L'amende réduit le bénéfice comptable sans réduire l'impôt : les deux taux s'écartent.
:::

::: exam-answer
**Question 4, réponse A** *(C9)*. On ne s'attend pas à ce qu'il soit payé un jour.

**B** : Il le ferait si le DTL devait se résorber.\
**C** : Un DTL n'est en aucun cas une ressource.
:::

::: summary
- Charge = exigible + ΔDTL − ΔDTA.
- Actif : comptable > fiscale → **DTL**. Dette : comptable > fiscale → **DTA**.
- Amortissement fiscal plus rapide → DTL. Garantie provisionnée, pertes reportables → DTA.
- **Permanente** : pas d'impôt différé, mais un taux effectif différent du taux légal.
- DTL qui ne se résorbe pas → capitaux propres.
- Baisse du taux : DTL **et** DTA diminuent.
:::
