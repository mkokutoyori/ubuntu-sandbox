## La politique budgétaire : l'État dépense et prélève

Au creux d'une récession, les gens n'achètent plus, donc les entreprises licencient, donc les gens achètent encore moins. Chacun, de son côté, agit raisonnablement, et tous ensemble ils s'enfoncent. Quelqu'un d'assez gros pour dépenser à contre-courant pourrait briser ce cercle. L'État est ce quelqu'un.

Un pays dispose de deux moyens pour agir sur son économie. Le gouvernement et le parlement décident des impôts et des dépenses publiques : c'est la **politique budgétaire** (*fiscal policy*). La banque centrale agit sur les taux d'intérêt et la quantité d'argent en circulation : c'est la **politique monétaire** (*monetary policy*). Ce chapitre traite de la première ; le suivant, de la seconde.

### À quoi servent les impôts et les dépenses

On pense d'abord aux écoles, aux routes et aux hôpitaux : l'État finance ce que personne ne paierait seul. Il **redistribue** aussi, en prélevant davantage sur les hauts revenus et en aidant les plus modestes. Enfin, il peut **soutenir ou freiner** l'activité, et c'est ce qui nous intéresse ici.

Comment ? Si l'État fait construire un pont, il paie des ouvriers, qui dépensent leur salaire. Si l'État baisse les impôts, les ménages ont plus d'argent. Dans les deux cas, la demande augmente. On parle de politique **expansionniste**. Dans l'autre sens, réduire les dépenses ou augmenter les impôts freine la demande : la politique est **restrictive** (*contractionary*). On y a recours quand l'activité s'emballe et que les prix montent trop vite.

### Le déficit et la dette

Chaque année, l'État encaisse des impôts et dépense de l'argent. S'il dépense plus qu'il n'encaisse, la différence est un **déficit budgétaire** (*budget deficit*). Dans le cas contraire, c'est un **excédent** (*surplus*).

Un déficit doit être financé par un emprunt. Ces emprunts s'ajoutent les uns aux autres : leur total est la **dette publique**. On confond souvent les deux. Pensez à une baignoire : le déficit est l'eau qui coule du robinet cette année, la dette est le niveau d'eau dans la baignoire. Réduire le déficit ralentit la montée de l'eau ; cela ne la fait pas baisser.

Comme les pays n'ont pas la même taille, on exprime ces montants en pourcentage du PIB.

::: question
Comment savoir si un gouvernement pousse ou freine l'économie ? Suffit-il de regarder s'il est en déficit ?
:::

Non. Il faut regarder comment le déficit **change**. Un pays dont le déficit passe de 5 % à 3 % du PIB dépense moins ou prélève plus qu'avant : il freine, même s'il est encore en déficit.

Il y a une seconde difficulté. Pendant une récession, les entreprises et les ménages gagnent moins, donc ils paient moins d'impôts. Le déficit augmente sans que le gouvernement ait rien décidé. Pour juger ses décisions, il faut retirer cet effet et calculer ce que serait le déficit si l'activité était normale. On parle de déficit **structurel** (*structural*), ou corrigé du cycle (*cyclically adjusted*).

### Ce qui se passe tout seul

L'effet que nous venons de retirer est en réalité bien utile. Pendant une récession, les impôts diminuent et les allocations de chômage augmentent, sans aucune décision. L'État injecte donc de l'argent au moment où l'on en manque. Quand l'activité repart, l'effet s'inverse. Ces mécanismes sont des **stabilisateurs automatiques** (*automatic stabilizers*). Ils adoucissent les vagues immédiatement.

Tout le reste, comme un plan de relance ou une réforme des impôts, doit être décidé et voté. On parle de mesures **discrétionnaires**.

### Quel outil choisir ?

Un gouvernement qui veut agir a plusieurs possibilités, et chacune a ses inconvénients.

Il peut verser de l'argent aux ménages, par exemple en augmentant les retraites ou les allocations : ce sont des **transferts**. Il peut embaucher et acheter : ce sont des **dépenses courantes**. Il peut construire des ponts et des hôpitaux : ce sont des **investissements publics**, très efficaces à long terme, mais il s'écoule des années entre l'annonce et le premier coup de pelle.

Il peut aussi modifier les impôts. Les impôts **indirects**, prélevés sur les achats, peuvent changer du jour au lendemain, mais ils pèsent davantage sur les ménages modestes, qui dépensent presque tout ce qu'ils gagnent. Les impôts **directs**, prélevés sur les revenus et les bénéfices, sont plus faciles à adapter à la situation de chacun, mais plus longs à réformer.

Un bon système d'impôts doit remplir quatre conditions : être simple, rapporter assez, ne pas trop pousser les gens à changer de comportement pour l'éviter (l'**efficacité**), et être équitable. Cette équité a deux sens. L'équité **horizontale** demande que deux personnes dans la même situation paient la même chose. L'équité **verticale** demande que celui qui a plus de moyens paie davantage.

### Pourquoi 100 euros dépensés peuvent en produire 250

L'État verse 100 euros à une ouvrière qui construit un pont. Que fait-elle de cet argent ? Elle en paie une partie en impôts, en épargne une autre et dépense le reste, chez le boulanger par exemple. Le boulanger, à son tour, paie des impôts, épargne un peu et dépense le reste chez le garagiste. Les 100 euros de départ créent donc une série de dépenses, de plus en plus petites.

Mettons des nombres. Supposons un impôt de 25 %, et des gens qui dépensent 80 % de ce qui leur reste. Sur 100 euros, l'ouvrière garde 75 euros après impôt et en dépense 80 %, soit 60 euros. Le boulanger dépense 60 % de ces 60 euros, soit 36 euros. Et ainsi de suite.

```python
c, t, depense, total = 0.8, 0.25, 100.0, 0.0
for tour in range(1, 30):
    total += depense
    depense *= c * (1 - t)
    if tour in (1, 2, 3, 29):
        print(f"tour {tour:>2} : {total:.2f}")
```

```text
tour  1 : 100.00
tour  2 : 160.00
tour  3 : 196.00
tour 29 : 250.00
```

Le total s'approche de 250 euros. On peut le calculer directement :

$$ \text{multiplicateur} = \frac{1}{1 - c(1-t)} $$

c est la part que l'on dépense sur chaque euro supplémentaire disponible, appelée **propension marginale à consommer** (ici 0,8). t est le taux d'imposition (ici 0,25). Le produit c(1 − t) est la part de chaque euro qui repart dans le circuit : 0,8 × 0,75 = 0,6. D'où 1 ÷ (1 − 0,6) = **2,5**. Ce nombre s'appelle le **multiplicateur budgétaire** : chaque euro dépensé par l'État fait augmenter l'activité de 2,5 euros au plus. En pratique, l'effet est moindre, car une partie de l'argent part dans des achats à l'étranger.

Que se passe-t-il si l'État finance ces 100 euros en augmentant les impôts de 100 euros ? On pourrait croire que l'effet est nul. Il reste positif : les contribuables auraient épargné une partie de ces 100 euros, alors que l'État, lui, les dépense entièrement. On parle de **multiplicateur du budget équilibré**.

::: warning
Une théorie affirme que l'effet peut malgré tout être nul. Si l'État emprunte pour distribuer de l'argent, les gens peuvent se dire qu'il faudra un jour augmenter les impôts pour rembourser. Ils mettent donc cet argent de côté au lieu de le dépenser. C'est l'**équivalence ricardienne** (*Ricardian equivalence*), du nom de l'économiste David Ricardo. En réalité, les ménages ne prévoient pas si loin, et beaucoup ont besoin de dépenser tout de suite. L'effet est réduit, rarement annulé.
:::

### Pourquoi cela marche moins bien que prévu

Le raisonnement semble imparable. Pourtant, piloter une économie ainsi est difficile, à cause de trois retards.

Il faut d'abord **s'apercevoir** du problème (*recognition lag*) : les statistiques arrivent avec plusieurs mois de décalage. Il faut ensuite **décider** (*action lag*) : le parlement discute, amende, vote. Il faut enfin que la mesure **agisse** (*impact lag*) : l'argent met du temps à circuler. Au total, un plan de relance peut arriver au moment où l'économie est déjà repartie, et alimenter la hausse des prix au lieu de combattre la récession. Imaginez une douche dont l'eau chaude arrive avec une minute de retard : à force de corriger, on se brûle.

Deux autres obstacles existent. Pour dépenser, l'État emprunte. S'il emprunte énormément, il attire l'argent disponible, les taux d'intérêt montent, et des entreprises renoncent à leurs projets parce que le crédit est devenu trop cher. La dépense publique a alors pris la place d'investissements privés : c'est l'**effet d'éviction** (*crowding out*).

Enfin, soutenir la demande ne sert à rien si le problème vient de l'**offre**. Quand les usines manquent de composants, distribuer de l'argent n'en fait pas apparaître. Cela fait seulement monter les prix.

### Une dette publique élevée est-elle grave ?

Les économistes ne sont pas d'accord, et il faut connaître les deux points de vue.

Ceux que la dette inquiète peu font remarquer qu'elle est souvent détenue par les habitants du pays eux-mêmes, qu'elle a pu financer des écoles et des routes utiles, et qu'il serait pire de laisser l'économie s'effondrer.

Ceux qu'elle inquiète répondent qu'il faudra un jour des impôts plus élevés, qui décourageront le travail et l'investissement ; que les prêteurs peuvent perdre confiance et exiger des taux plus élevés ; et qu'un État étranglé peut être tenté de créer de la monnaie pour rembourser, ce qui fait monter les prix.

Un critère aide à trancher. Comparez le taux d'intérêt de la dette et la croissance du pays, tous deux en termes réels. Si l'économie grandit de 2 % par an et que la dette coûte 1 %, la richesse augmente plus vite que la dette, et celle-ci pèse de moins en moins lourd. Dans le cas contraire, la dette enfle plus vite que les moyens de la payer.

### À l'examen

::: exam-question
**Question 1.** Le déficit corrigé du cycle passe de 2 % à 4 % du PIB. Comment qualifier la politique budgétaire ?

**A.** Neutre, car la correction du cycle annule l'effet\
**B.** Expansionniste\
**C.** Restrictive
:::

::: exam-question
**Question 2.** La propension marginale à consommer est de 0,75 et le taux d'imposition de 20 %. Quel est le multiplicateur budgétaire ?

**A.** 1,18\
**B.** 4,00\
**C.** 2,50
:::

::: exam-question
**Question 3.** Un emprunt public massif fait monter les taux d'intérêt, et des entreprises annulent leurs projets. Comment s'appelle ce phénomène ?

**A.** L'effet d'éviction\
**B.** L'équivalence ricardienne\
**C.** Un stabilisateur automatique
:::

::: exam-answer
**Question 1, réponse B** *(M3)*. Le déficit se creuse une fois l'effet du cycle retiré : l'État pousse la demande.

**A** : La correction retire le cycle ; ce qui reste est la décision de l'État.\
**C** : Il faudrait que le déficit corrigé diminue.
:::

::: exam-answer
**Question 2, réponse C** *(M3)*. À chaque tour, les ménages dépensent 0,75 × 0,80 = 0,60 de ce qu'ils reçoivent : 1 ÷ (1 − 0,60).

**A** : On a multiplié par le taux d'imposition au lieu de sa partie restante.\
**B** : On a oublié les impôts : 1 ÷ (1 − 0,75).
:::

::: exam-answer
**Question 3, réponse A** *(M3)*. L'emprunt public prend la place de l'investissement privé.

**B** : Elle décrit des ménages qui épargnent en prévision d'impôts futurs.\
**C** : Il amortit le cycle sans décision, par exemple par les allocations chômage.
:::

La politique budgétaire est puissante mais lente. Il existe un second levier, dont les décisions peuvent être prises en quelques minutes. Il se trouve entre les mains de la banque centrale.

::: summary
- Politique **budgétaire** : impôts et dépenses, décidés par le gouvernement et le parlement.
- Le **déficit** est annuel ; la **dette** est le cumul des déficits.
- Pour savoir si l'État pousse ou freine, on regarde la **variation** du déficit **corrigé du cycle**.
- **Stabilisateurs automatiques** : allocations et impôts réagissent sans décision.
- Multiplicateur = 1 ÷ [1 − c(1 − t)].
- Trois retards : s'en apercevoir, décider, agir. **Éviction** : l'emprunt public fait monter les taux et chasse des projets privés.
- La dette est supportable si la croissance réelle dépasse son taux réel.
:::
