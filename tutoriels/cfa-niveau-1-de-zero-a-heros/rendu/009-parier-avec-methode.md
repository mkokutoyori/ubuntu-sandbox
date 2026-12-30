## Parier avec méthode

« L'an prochain, Merisier fera un meilleur bénéfice, c'est sûr. » Nadia lève un sourcil. « Sûr à combien ? » Octave ne comprend pas la question. Vous, si : elle demande une **probabilité**.

### L'espérance : une moyenne sur l'avenir

Idriss a construit trois scénarios pour le bénéfice par action de Merisier.

| Scénario | Probabilité | Bénéfice par action |
|----------|:---:|:---:|
| Le vélo cargo s'envole | 0,25 | 2,00 |
| Croissance normale | 0,50 | 1,60 |
| Rappel de freins | 0,25 | 0,80 |


L'**espérance** (*expected value*) est la moyenne pondérée par les probabilités :

$$ E(X) = \sum P(X_i)\,X_i $$

0,25 × 2,00 + 0,50 × 1,60 + 0,25 × 0,80 = **1,50 euro**. Aucun scénario ne donne 1,50. L'espérance n'est pas une prédiction : c'est le centre de gravité des possibles.

La **variance** mesure l'écart à ce centre, pondéré de la même façon :

0,25 × (2,00 − 1,50)² + 0,50 × (1,60 − 1,50)² + 0,25 × (0,80 − 1,50)² = 0,1900. Écart type : **0,44 euro**.

::: question
Pas de division par n − 1, cette fois ?
:::

Non. Le n − 1 corrige une moyenne **estimée** sur un échantillon. Ici, nous connaissons (ou nous supposons) toutes les probabilités : rien n'est estimé.

### La covariance de deux avenirs

Les freins de Merisier sont fabriqués par Rouvière. Dans les trois scénarios, les rendements des deux actions sont :

| Probabilité | Merisier | Rouvière |
|:---:|:---:|:---:|
| 0,25 | +30 % | +20 % |
| 0,50 | +10 % | +8 % |
| 0,25 | −30 % | −16 % |

Espérances : 5 % et 5 %. Dans chaque scénario, on multiplie les deux écarts, puis on pondère :

0,25 × 25 × 15 + 0,50 × 5 × 3 + 0,25 × (−35) × (−21) = **285** (en %²). Positif : elles gagnent ensemble, et elles souffrent ensemble.

### Si… alors : l'espérance conditionnelle

« Combien gagnera Merisier **si** les taux baissent ? » C'est une espérance **conditionnelle** (*conditional expectation*), notée E(X | S). Un `if`, en somme.

Les taux baissent avec une probabilité de 60 %.

- S'ils baissent : 70 % de chances de gagner 2,00, 30 % de gagner 1,40. Espérance : **1,82**.
- Sinon : 40 % de chances de gagner 1,50, 60 % de gagner 0,70. Espérance : **1,02**.

On recolle les branches :

$$ E(X) = P(S)\,E(X \mid S) + P(S^c)\,E(X \mid S^c) $$

0,60 × 1,82 + 0,40 × 1,02 = **1,500**. C'est la **règle de l'espérance totale** (*total probability rule for expected value*).

<figure><img src="figures/arbre-de-scenarios.svg" alt="Un arbre de scénarios pour le bénéfice de Merisier"/><figcaption>Un arbre de probabilités : on multiplie le long des branches, on additionne les feuilles</figcaption></figure>

La variance conditionnelle, elle, se calcule **à l'intérieur** d'une branche. Dans la première : 0,7 × (2,00 − 1,82)² + 0,3 × (1,40 − 1,82)² = 0,0756. Savoir ce que feront les taux réduit l'incertitude. C'est à cela que sert une information.

### Bayes : changer d'avis correctement

Octave embauche un analyste au flair réputé. Quand une entreprise va réellement dépasser les attentes, il l'annonce dans 80 % des cas. Quand elle ne va pas les dépasser, il l'annonce quand même dans 30 % des cas. En général, 40 % des entreprises dépassent les attentes.

Il annonce : « Merisier va dépasser ! » À quel point faut-il le croire ? Octave répond 80 %. Comptons plutôt des entreprises.

Sur **1 000** entreprises :

- 400 dépassent, et il l'annonce pour 320 d'entre elles ;
- 600 ne dépassent pas, et il l'annonce pour 180 d'entre elles.

Il a donc levé le pouce 500 fois, et eu raison 320 fois : 320 ÷ 500 = **64 %**.

$$ P(A \mid B) = \frac{P(B \mid A)}{P(B)} \times P(A) $$

- P(A) = 0,40 est l'opinion **avant** (*prior probability*) ;
- P(B | A) = 0,80 est la **vraisemblance** (*likelihood*) ;
- P(B) = 0,50 est la probabilité de recevoir cette information ;
- P(A | B) = 0,64 est l'opinion **après** (*posterior probability*).

::: error
Confondre P(B | A) et P(A | B). « 80 % des bonnes entreprises reçoivent un avis positif » n'est pas « 80 % des avis positifs désignent une bonne entreprise ». C'est exactement le problème des fausses alertes d'un antivirus : si les virus sont rares, la plupart des alertes sont fausses.
:::

Un second analyste, indépendant et aussi doué, confirme. On recommence, avec 0,64 comme point de départ.

```python
opinion = 0.40
for avis in (1, 2, 3):
    preuve = 0.80 * opinion + 0.30 * (1 - opinion)
    opinion = 0.80 * opinion / preuve
    print(f"après {avis} avis favorable(s) : {opinion:.3f}")
```

```text
après 1 avis favorable(s) : 0.640
après 2 avis favorable(s) : 0.826
après 3 avis favorable(s) : 0.927
```

Voilà une boucle d'apprentissage. L'opinion d'hier est l'entrée d'aujourd'hui. Un bon investisseur n'est pas celui qui a raison du premier coup : c'est celui qui met à jour correctement.

::: warning
« Indépendant » est le mot dangereux. Si le second analyste a seulement **lu** le premier, son avis n'apporte rien. En finance, tout le monde lit tout le monde.
:::

### À l'examen

::: exam-question
**Question 1.** Une action rapportera 20 % avec une probabilité de 0,3, 5 % avec une probabilité de 0,5, et −15 % sinon. Quel est l'écart type de son rendement ?

**A.** 5,50 %\
**B.** 12,13 %\
**C.** 17,56 %
:::

::: exam-question
**Question 2.** La probabilité d'une récession est de 20 %. En cas de récession, le bénéfice attendu est de 1 euro ; sinon, de 3 euros. Quel est le bénéfice espéré ?

**A.** 2,60 euros\
**B.** 2,00 euros\
**C.** 1,40 euro
:::

::: exam-question
**Question 3.** 5 % des entreprises d'un secteur font défaut. Un modèle signale 90 % des futures défaillantes, et 10 % des autres. Une entreprise est signalée. Quelle est la probabilité qu'elle fasse défaut ?

**A.** 90 %\
**B.** 4,5 %\
**C.** 32 %
:::

::: exam-answer
**Question 1, réponse B** *(Q3)*. L'espérance est de 5,5 % ; on pondère les écarts au carré, puis on prend la racine.

**A** : C'est l'espérance du rendement, pas sa dispersion.\
**C** : On a traité les trois scénarios comme un échantillon, sans leurs probabilités.
:::

::: exam-answer
**Question 2, réponse A** *(Q4)*. 0,20 × 1 + 0,80 × 3.

**B** : C'est la moyenne simple, qui donne le même poids aux deux scénarios.\
**C** : Les deux probabilités sont inversées.
:::

::: exam-answer
**Question 3, réponse C** *(Q4)*. Sur 1 000 entreprises : 45 bons signalements et 95 fausses alertes, soit 45 ÷ 140.

**A** : C'est la probabilité d'être signalée quand on va faire défaut : l'autre sens de la condition.\
**B** : C'est la probabilité de faire défaut **et** d'être signalée ; il reste à diviser par la probabilité d'un signalement.
:::

::: summary
- E(X) : somme des probabilités × valeurs. Variance : même pondération, **sans** n − 1.
- Covariance : dans chaque scénario, produit des deux écarts, puis pondération.
- Espérance totale : P(S) × E(X | S) + P(non S) × E(X | non S).
- **Bayes** : opinion après = opinion avant × vraisemblance ÷ probabilité de l'information. Comptez sur 1 000 cas, c'est plus sûr.
:::
