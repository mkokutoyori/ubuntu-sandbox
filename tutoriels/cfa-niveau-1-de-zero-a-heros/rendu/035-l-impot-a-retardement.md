## L'impôt différé : pourquoi deux impôts pour la même année ?

Merisier publie un bénéfice avant impôt de 70 et annonce un impôt de 17,5. Pourtant, cette année, elle n'a versé que 13,75 à l'État. A-t-elle fraudé ? Pas du tout. Elle a appliqué la loi.

Il existe en effet deux façons de calculer le bénéfice : celle des normes comptables, pour informer les actionnaires, et celle de la loi fiscale, pour calculer l'impôt. Elles ne sont pas toujours d'accord sur le **moment** où une dépense doit être comptée. Le décalage qui en résulte s'appelle l'**impôt différé** (*deferred tax*). Ce sujet a mauvaise réputation, mais un seul exemple suffit à le comprendre.

### Une machine, deux calendriers

L'entreprise achète une machine de 90 qui durera trois ans. Dans ses comptes, elle l'amortit de façon régulière : 30 par an. Pour encourager les achats de machines, l'État l'autorise à compter 45 la première année, 30 la deuxième et 15 la troisième. Le total est le même, 90.

Avant cet amortissement, elle gagne 100 par an. L'impôt est de 25 %. Regardons la première année.

- Pour les **actionnaires** : 100 − 30 = 70 de bénéfice. L'impôt correspondant est de 25 % × 70 = 17,50.
- Pour l'**État** : 100 − 45 = 55 de bénéfice. L'impôt à payer est de 25 % × 55 = 13,75.

Elle paie donc 3,75 de moins que ce que laissent attendre ses comptes. Est-ce un cadeau ? Regardons la troisième année.

- Pour les actionnaires : 100 − 30 = 70, et 17,50 d'impôt.
- Pour l'État : 100 − 15 = 85, et 21,25 d'impôt.

Elle paie 3,75 de **plus**. L'économie de la première année a simplement été repoussée. C'était un délai de paiement.

| | Année 1 | Année 2 | Année 3 | Total |
|---|:---:|:---:|:---:|:---:|
| Bénéfice selon les comptes | 70 | 70 | 70 | 210 |
| Bénéfice selon le fisc | 55 | 70 | 85 | 210 |
| Impôt dû au fisc | 13,75 | 17,50 | 21,25 | 52,50 |
| Impôt dans les comptes | 17,50 | 17,50 | 17,50 | 52,50 |

### Mettre des noms

Nous pouvons maintenant nommer chaque ligne.

- Le **bénéfice comptable** (*accounting profit*) est le bénéfice avant impôt des normes : 70.
- Le **bénéfice imposable** (*taxable income*) est celui de la loi fiscale : 55.
- L'**impôt exigible** (*taxes payable*) est ce que l'on doit au fisc pour l'année : 13,75.
- La **charge d'impôt** (*income tax expense*) est ce que montre le compte de résultat : 17,50.

La différence, 3,75, sera payée plus tard. C'est donc une dette, et elle doit figurer au bilan : on l'appelle **impôt différé passif** (*deferred tax liability*, DTL).

On peut la retrouver directement. À la fin de la première année, la machine vaut 90 − 30 = 60 dans les comptes, et 90 − 45 = 45 pour le fisc. Cette seconde valeur s'appelle la **valeur fiscale** (*tax base*). L'écart de 15, multiplié par 25 %, donne **3,75**. C'est la méthode à retenir : elle fonctionne toujours, même quand on ne connaît pas l'histoire des années précédentes.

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

La troisième année, l'impôt différé retombe à zéro : la dette est remboursée.

### Le cas inverse : payer d'avance

Parfois, c'est l'entreprise qui avance de l'argent au fisc. Au chapitre 29, Merisier a compté dès aujourd'hui une provision de 10 pour les réparations sous garantie. Pour ses actionnaires, c'est une charge de cette année. Mais le fisc n'accepte de la déduire que lorsque les réparations sont **réellement payées**. Elle paie donc plus d'impôt cette année, et en paiera moins plus tard. Elle a une avance, c'est-à-dire un actif : un **impôt différé actif** (*deferred tax asset*, DTA). Son montant est de 10 × 25 % = **2,50**.

L'autre exemple classique est celui des pertes. Une entreprise qui perd de l'argent peut souvent déduire cette perte de ses bénéfices futurs. Cette économie à venir est aussi un DTA.

::: remember
**DTL** : impôt évité aujourd'hui, à payer plus tard. **DTA** : impôt payé d'avance, ou économie à venir.

Pour savoir lequel des deux apparaît, on compare la valeur comptable et la valeur fiscale. Pour un **actif**, si la valeur comptable est la plus grande, c'est un DTL (la machine : 60 > 45). Pour une **dette**, si la valeur comptable est la plus grande, c'est un DTA (la garantie : 10 > 0).
:::

En rassemblant tout, la charge d'impôt du compte de résultat est l'impôt exigible, plus l'augmentation de ce que l'on devra, moins l'augmentation de ce que l'on a avancé :

$$ \text{charge d'impôt} = \text{impôt exigible} + \Delta DTL - \Delta DTA $$

Le symbole Δ (« delta ») veut dire « variation de ». Première année : 13,75 + 3,75 − 0 = 17,50.

### Une avance que l'on ne récupérera peut-être jamais

Une réduction d'impôt ne sert à rien si l'on n'a pas d'impôt à payer. Une entreprise qui perd de l'argent depuis dix ans a beau posséder un énorme DTA, elle n'en profitera peut-être jamais.

En IFRS, on n'inscrit donc un DTA que s'il est probable qu'il serve. En US GAAP, on l'inscrit, puis on le réduit du montant que l'on pense perdre, avec une **provision pour dépréciation** (*valuation allowance*). C'est une question de jugement, donc un endroit à surveiller : une direction qui devient soudain optimiste réduit cette provision, et son bénéfice augmente sans que rien n'ait changé.

### Les écarts qui ne se résorbent jamais

Dans l'exemple de la machine, les deux calendriers finissaient par se rejoindre. L'écart était **temporaire** (*temporary difference*).

Prenons maintenant une amende de 10. Merisier la paie et la compte comme une charge. Le fisc refuse de la déduire, cette année et toutes les autres. Rien ne se rattrapera. L'écart est **permanent** (*permanent difference*). Il ne crée donc **aucun** impôt différé. Il a seulement pour effet que l'entreprise paie un impôt plus lourd que le taux officiel ne le laisse penser.

### Quel est vraiment le taux d'impôt ?

On distingue en effet trois taux.

Le taux **légal** (*statutory*) est écrit dans la loi : 25 %.

Le taux **effectif** (*effective tax rate*) est la charge d'impôt divisée par le bénéfice avant impôt. C'est lui que l'on utilise pour prévoir le **bénéfice**. Dans notre exemple, 17,50 ÷ 70 = 25 %.

Le taux **en trésorerie** (*cash tax rate*) est l'impôt réellement payé divisé par le bénéfice avant impôt. Il sert à prévoir l'**argent**. La première année, 13,75 ÷ 70 = **19,6 %**.

Les notes expliquent l'écart entre taux légal et taux effectif : filiales dans des pays moins taxés, crédits d'impôt pour la recherche, éléments exceptionnels. Avant de prolonger ce taux dans l'avenir, il faut retirer ce qui ne se reproduira pas.

### Un DTL est-il vraiment une dette ?

Une dernière question d'analyste. Une entreprise en croissance achète de nouvelles machines tous les ans. Les anciennes finissent d'être amorties, mais les nouvelles recréent aussitôt le même avantage. L'impôt différé ne diminue jamais. L'entreprise ne le remboursera peut-être jamais.

Dans ce cas, l'analyste le compte plutôt avec les **capitaux propres**. S'il pense au contraire que l'impôt sera bien payé, il le laisse parmi les **dettes**. S'il n'en sait rien, il l'**ignore** dans les deux.

::: info
Si la loi change le taux d'impôt, on recalcule tous les impôts différés au nouveau taux. Si le taux passe de 25 à 20 %, un DTL de 3,75 devient 15 × 20 % = 3,00 : on devra moins, le résultat augmente de 0,75. Mais les DTA diminuent aussi. Une baisse d'impôt peut donc réduire le bénéfice de l'année chez une entreprise qui possède beaucoup de DTA.
:::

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
**Question 2, réponse B** *(C9)*. La hausse de la dette d'impôt différé s'ajoute à la charge, celle de l'actif la réduit : 80 + 12 − 5.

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

Stocks, amortissements, provisions, impôts : à chaque étape, nous avons vu que l'entreprise dispose d'une marge de choix. Un dirigeant peut être tenté d'en profiter. Le chapitre suivant apprend à s'en apercevoir.

::: summary
- L'impôt **exigible** suit la loi fiscale ; la **charge** d'impôt suit les normes comptables.
- Charge = exigible + ΔDTL − ΔDTA.
- Impôt différé = (valeur comptable − valeur fiscale) × taux.
- Actif : comptable > fiscale → **DTL**. Dette : comptable > fiscale → **DTA**.
- Amortissement fiscal plus rapide → DTL. Garanties, pertes reportables → DTA, à condition de faire des bénéfices un jour.
- Écart **permanent** : aucun impôt différé, mais le taux effectif s'écarte du taux légal.
- DTL qui ne se résorbera pas : à traiter comme des capitaux propres.
- Baisse du taux : DTL et DTA diminuent tous les deux.
:::
