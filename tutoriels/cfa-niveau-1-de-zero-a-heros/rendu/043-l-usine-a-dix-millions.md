## L'usine à dix millions

Voici le dossier. Une usine de vélos cargos : 10 millions d'euros aujourd'hui, puis des flux après impôt de 2,0, 3,0, 3,5, 3,5 et 3,0 pendant cinq ans. Coût du capital : 9 %. On y va ?

### Quatre raisons d'investir

- **Continuer** (*going concern*) : remplacer une machine usée. Peu risqué.
- **Obéir** (*regulatory, compliance*) : mettre une cheminée aux normes. Souvent rentable en rien, obligatoire quand même.
- **Grandir** (*expansion*) : l'usine cargo. Plus incertain.
- **Explorer** (*new lines of business*) : un pari hors du métier.

### Créer de la valeur : la VAN

La **valeur actuelle nette** (*net present value*, NPV) : la somme de tous les flux, ramenés à aujourd'hui.

$$ NPV = \sum_{t=0}^{n} \frac{CF_t}{(1+r)^t} $$

Avec la feuille `CF` : **1,49 M€**. Positive. Cela veut dire : après avoir remboursé l'investissement **et** payé 9 % à ceux qui l'ont financé, il reste 1,49 million pour les actionnaires. Avec 10 millions d'actions, la valeur monte en théorie de 15 centimes par action le jour de l'annonce.

::: remember
NPV > 0 : on y va. NPV < 0 : on refuse. C'est la règle de référence, celle qui l'emporte en cas de conflit.
:::

### Le taux qui annule tout : le TRI

Le **taux de rendement interne** (*internal rate of return*, IRR) est le taux pour lequel la NPV vaut zéro. `IRR` `CPT` : **14,22 %**. Supérieur à 9 : on y va aussi.

Pour un projet classique (une dépense, puis des recettes), les deux règles sont toujours d'accord. Mais le TRI a trois défauts.

**1. Il se moque de la taille.** Deux projets, un seul possible (*mutually exclusive*) :

| | Aujourd'hui | Dans un an | IRR | NPV à 9 % |
|---|:---:|:---:|:---:|:---:|
| Petit | −1 | 1,4 | **40 %** | 0,28 |
| Grand | −10 | 12 | 20 % | **1,01** |

Le petit a le plus beau **taux** ; le grand rend plus **riche**. On choisit le grand. On ne paie pas ses salariés avec des pourcentages.

**2. Il suppose que les flux se replacent au TRI.** 40 % l'an prochain aussi ? La NPV suppose un replacement au coût du capital, bien plus réaliste.

**3. Il peut y en avoir plusieurs, ou aucun**, quand les flux changent de signe plusieurs fois. Une mine qu'il faut dépolluer à la fin : −10, +25, −15,4.

```python
flux = [-10, 25, -15.4]
van = lambda r: sum(f / (1 + r) ** t for t, f in enumerate(flux))
for r in (0.0, 0.10, 0.20, 0.30, 0.40, 0.50):
    print(f"{r:4.0%} : NPV = {van(r):+.3f}")
```

```text
  0% : NPV = -0.400
 10% : NPV = +0.000
 20% : NPV = +0.139
 30% : NPV = +0.118
 40% : NPV = -0.000
 50% : NPV = -0.178
```

La NPV s'annule à 10 % **et** à 40 %. Lequel croire ? Aucun. Prenez la NPV.

### L'entreprise entière : le ROIC

NPV et IRR jugent **un projet**. De l'extérieur, l'analyste ne voit pas les projets, seulement les comptes. Il calcule le **rendement du capital investi** (*return on invested capital*, ROIC) :

$$ ROIC = \frac{EBIT \times (1 - t)}{\text{capital investi moyen}} $$

Capital investi : dettes financières + capitaux propres. Pour Merisier, de 132 à 149, soit 140,5 en moyenne. EBIT après impôt : 18,75. ROIC = **13,3 %**.

Si le ROIC dépasse le **coût du capital**, l'entreprise crée de la valeur en grandissant. S'il est en dessous, chaque vélo de plus l'appauvrit, même si le bénéfice monte. Nous comparerons au chapitre suivant.

### Bien compter les flux

- des **flux** après impôt, pas des bénéfices ;
- seulement les flux **supplémentaires** (*incremental*) : avec le projet, moins sans le projet ;
- les **coûts irrécupérables** (*sunk costs*) **ne comptent pas** : l'étude à 200 000 euros déjà payée est perdue, quoi qu'on décide ;
- les **effets de bord** (*externalities*) comptent : si le vélo cargo vole des ventes au vélo de ville (*cannibalization*), on les déduit ;
- le **coût d'opportunité** du terrain que l'on possède déjà compte ;
- les intérêts ne se déduisent **pas** : ils sont déjà dans le taux d'actualisation.

::: error
« On a déjà dépensé 3 millions dans ce logiciel, on ne peut plus reculer. » Vous avez entendu cette phrase. Les 3 millions sont partis dans les deux cas. La seule question : les flux **à partir d'aujourd'hui** valent-ils plus que ce qu'il reste à payer ?
:::

### Répartir le capital : les étapes et les pièges

Étapes : trouver des idées, les analyser, bâtir le budget d'ensemble, puis **vérifier après coup** (*post-audit*).

Pièges classiques :

- l'**inertie** : le même budget que l'an dernier, plus 3 % ;
- traiter l'argent interne comme **gratuit**, et l'argent emprunté comme précieux ;
- ne pas chercher d'**autre solution** ;
- le projet **chouchou** du patron, exempté d'analyse ;
- viser l'**EPS** à court terme plutôt que la NPV ;
- oublier l'**inflation**, ou mélanger flux nominaux et taux réel ;
- appliquer le **même** taux à des projets de risques différents.

### Le droit de changer d'avis : les options réelles

L'analyse NPV suppose que l'on décide une fois pour toutes. Dans la vie, on s'adapte. Ces libertés ont une valeur : ce sont des **options réelles** (*real options*).

| Option | La liberté de… | Chez Merisier |
|--------|---------------|---------------|
| **de calendrier** (*timing*) | attendre | lancer après la subvention |
| **de taille** (*sizing*) | **agrandir** ou **abandonner** | ajouter une ligne, ou revendre l'usine |
| **de flexibilité** | changer de prix, d'horaires, de matière première | passer à deux équipes |
| **fondamentale** | n'exister que si un prix monte | un gisement de lithium |

Une option n'est jamais obligatoire, donc sa valeur n'est jamais négative :

$$ NPV_{\text{totale}} = NPV + \text{valeur des options} - \text{coût des options} $$

Un projet légèrement négatif peut devenir intéressant grâce à une option d'agrandissement. C'est le principe du **prototype** : on perd un peu pour acheter le droit de faire grand.

### À l'examen

::: exam-question
**Question 1.** Un projet coûte 500 et rapporte 150, 200 et 280. Le coût du capital est de 10 %. Quelle est sa NPV ?

**A.** 130,0\
**B.** 10,9\
**C.** 12,0
:::

::: exam-question
**Question 2.** Deux projets s'excluent. A : NPV de 12, IRR de 18 %. B : NPV de 9, IRR de 25 %. Le coût du capital est de 10 %. Lequel choisir ?

**A.** Les deux\
**B.** A\
**C.** B
:::

::: exam-question
**Question 3.** Avant de lancer un produit, une entreprise a payé une étude de marché 80 000 euros. Elle utilisera un entrepôt qu'elle loue aujourd'hui 40 000 euros par an à un tiers. Que faut-il compter dans l'analyse ?

**A.** Le loyer perdu, mais pas l'étude\
**B.** L'étude, mais pas le loyer\
**C.** Les deux
:::

::: exam-question
**Question 4.** Une entreprise peut revendre une usine à bon prix si la demande déçoit. Quelle option réelle possède-t-elle ?

**A.** Une option d'abandon\
**B.** Une option de calendrier\
**C.** Une option fondamentale
:::

::: exam-answer
**Question 1, réponse C** *(F5)*. −500 + 150 ÷ 1,10 + 200 ÷ 1,10² + 280 ÷ 1,10³.

**A** : C'est la somme des flux, sans actualisation.\
**B** : La dépense initiale a lieu aujourd'hui : on ne l'actualise pas.
:::

::: exam-answer
**Question 2, réponse B** *(F5)*. Il crée plus de valeur ; la NPV l'emporte en cas de conflit.

**A** : Ils s'excluent : il faut en choisir un seul.\
**C** : Un meilleur taux sur une plus petite somme enrichit moins.
:::

::: exam-answer
**Question 3, réponse A** *(F5)*. Le loyer est un coût d'opportunité ; l'étude est irrécupérable.

**B** : L'étude est payée quoi qu'on décide.\
**C** : Seuls comptent les flux qui dépendent de la décision.
:::

::: exam-answer
**Question 4, réponse A** *(F5)*. Elle limite la perte, donc elle augmente la valeur du projet.

**B** : Elle permettrait de retarder l'investissement.\
**C** : Elle existe quand le projet lui-même ne vaut que si un prix sous-jacent monte.
:::

::: summary
- **NPV** > 0 : accepter. En cas de conflit entre projets exclusifs, la NPV décide.
- **IRR** : le taux qui annule la NPV. Défauts : taille ignorée, replacement irréaliste, plusieurs solutions.
- **ROIC** = EBIT(1 − t) ÷ capital investi moyen, à comparer au coût du capital.
- Flux après impôt, supplémentaires ; pas de coûts irrécupérables, pas d'intérêts.
- Options réelles : calendrier, taille, flexibilité, fondamentale. Elles **ajoutent** de la valeur.
:::
