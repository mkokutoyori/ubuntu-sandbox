## Jouer le film mille fois

Camille prendra sa retraite dans vingt ans. Aura-t-elle assez ? Une formule donne une réponse moyenne. Elle veut savoir autre chose : « quelle est la probabilité que ça **rate** ? » Quand la formule manque, l'informaticien simule.

### Rejouer le passé : la simulation historique

L'idée la plus simple. On prend les rendements réels des 250 derniers jours, et l'on demande : que serait-il arrivé à mon portefeuille **d'aujourd'hui**, chacun de ces jours-là ?

On obtient 250 résultats. Triez-les, regardez le cinquième percentile : « dans 5 % des cas, je perds plus que cela en un jour ».

- **Pour** : aucune loi à supposer. Les queues épaisses et les corrélations du passé sont dedans, gratuitement.
- **Contre** : le passé ne contient que ce qui est **déjà arrivé**. Une fenêtre sans crise promet un monde sans crise. Et chaque jour y a le même poids, qu'il soit d'hier ou d'il y a un an.

### Battre les cartes : le bootstrap

Une seule histoire de 250 jours, c'est peu. Le **bootstrap** en fabrique d'autres : on tire au hasard, **avec remise**, des jours dans cette histoire, et l'on construit des années qui n'ont jamais existé.

```python
import random
random.seed(42)
historique = [0.021, -0.034, 0.012, 0.045, -0.018, 0.008, -0.061, 0.032, 0.015, -0.009, 0.027, 0.019]
annees = []
for _ in range(10000):
    valeur = 1.0
    for r in random.choices(historique, k=12):
        valeur *= 1 + r
    annees.append(valeur - 1)
annees.sort()
print("médiane :", round(annees[5000], 3), "| pire 5 % :", round(annees[500], 3),
      "| années perdantes :", sum(a < 0 for a in annees) / 10000)
```

```text
médiane : 0.058 | pire 5 % : -0.115 | années perdantes : 0.2891
```

Douze mois observés, dix mille années possibles. Mais aucune ne contient un mois pire que −6,1 %, le pire de l'histoire. Le bootstrap mélange les cartes ; il n'en invente pas.

::: warning
Tirer les jours un par un détruit leur **ordre**. Or les jours agités arrivent en grappes. On tire alors des **blocs** de jours consécutifs, pour garder un peu de mémoire.
:::

### Écrire le scénario : Monte-Carlo

La simulation de **Monte-Carlo** n'a plus besoin du passé, mais d'un **modèle**.

1. **Définir la quantité cherchée** : la valeur du portefeuille de Camille dans vingt ans.
2. **Choisir les facteurs de risque** et leur loi : rendement annuel normal, moyenne de 6 %, écart type de 12 %.
3. **Tirer** des valeurs au hasard.
4. **Calculer** le résultat de cette histoire.
5. **Recommencer** des milliers de fois.
6. **Résumer** : moyenne, percentiles, probabilité d'échec.

Camille a 100 000 euros, et en verse 5 000 par an. Il lui faut 400 000.

```python
import random
random.seed(2027)
fins = []
for _ in range(20000):
    capital = 100_000
    for annee in range(20):
        capital = capital * (1 + random.gauss(0.06, 0.12)) + 5_000
    fins.append(capital)
fins.sort()
certain = 100_000 * 1.06 ** 20 + 5_000 * (1.06 ** 20 - 1) / 0.06
print("sans hasard  :", round(certain))
print("médiane      :", round(fins[10000]))
print("pire 5 %     :", round(fins[1000]))
print("objectif raté:", round(sum(f < 400_000 for f in fins) / 20000, 3))
```

```text
sans hasard  : 504642
médiane      : 457971
pire 5 %     : 228327
objectif raté: 0.381
```

Le calcul « sans hasard » dit : tout va bien. La simulation répond : attention, l'objectif est manqué dans près de quatre cas sur dix. La médiane est **sous** le calcul certain, car la volatilité ronge la croissance composée. Vous reconnaissez l'écart entre moyennes arithmétique et géométrique, vu au chapitre 4.

### Quand utiliser quoi ?

| | Historique | Bootstrap | Monte-Carlo |
|---|---|---|---|
| Source | le passé tel quel | le passé mélangé | un modèle |
| Hypothèse de loi | aucune | aucune | **oui**, choisie par vous |
| Scénarios inédits | non | combinaisons inédites | oui |
| Faiblesse | une seule histoire | bornée par les données | vaut ce que vaut le modèle |

Monte-Carlo sert à évaluer un produit complexe dont la valeur dépend de tout le **trajet** d'un prix, à mesurer un risque, à tester un plan de retraite, ou à demander « et si ? ».

::: error
« J'ai lancé dix millions de tirages, mon résultat est donc précis à cinq décimales. » Votre résultat est précis **pour le modèle**. Si l'écart type réel est de 20 % et non de 12 %, vous avez calculé une erreur avec beaucoup de soin.
:::

::: question
Une formule exacte existe. Faut-il simuler quand même ?
:::

Non. Monte-Carlo donne une **estimation**, avec son erreur standard qui décroît en 1/√n, et n'explique pas les causes. Quand la formule existe, elle est plus rapide et elle montre **pourquoi**. La simulation complète l'analyse ; elle ne la remplace pas.

### À l'examen

::: exam-question
**Question 1.** Un analyste veut évaluer le risque d'un portefeuille face à un krach plus violent que tous ceux de son historique. Quelle méthode le permet ?

**A.** Une simulation de Monte-Carlo\
**B.** Une simulation historique\
**C.** Un bootstrap de l'historique
:::

::: exam-question
**Question 2.** Qu'est-ce qui caractérise le bootstrap ?

**A.** Le retrait d'une observation à la fois\
**B.** Un tirage avec remise dans l'échantillon observé\
**C.** Un tirage dans une loi de probabilité supposée
:::

::: exam-question
**Question 3.** On passe de 10 000 à 40 000 tirages dans une simulation de Monte-Carlo. Que devient l'erreur d'échantillonnage du résultat ?

**A.** Elle ne change pas, seule l'erreur de modèle diminue.\
**B.** Elle est divisée par quatre.\
**C.** Elle est divisée par deux.
:::

::: exam-answer
**Question 1, réponse A** *(Q7)*. On peut choisir une loi qui produit des chocs jamais observés.

**B** : Elle ne rejoue que des événements qui ont déjà eu lieu.\
**C** : Il combine autrement les mêmes valeurs, sans en créer de pires.
:::

::: exam-answer
**Question 2, réponse B** *(Q7)*. Une même observation peut donc apparaître plusieurs fois.

**A** : C'est la méthode du jackknife.\
**C** : C'est la définition de la simulation de Monte-Carlo.
:::

::: exam-answer
**Question 3, réponse C** *(Q7)*. Elle décroît comme l'inverse de la racine du nombre de tirages.

**A** : C'est l'inverse : l'erreur de modèle ne dépend pas du nombre de tirages.\
**B** : Ce serait vrai sans la racine carrée.
:::

::: summary
- **Historique** : on rejoue le passé. Pas de loi à supposer, mais rien de nouveau.
- **Bootstrap** : tirage **avec remise** dans l'échantillon. Des combinaisons nouvelles, pas de valeurs nouvelles.
- **Monte-Carlo** : tirage dans une loi **choisie**. Souple, mais le résultat dépend du modèle.
- L'erreur de simulation décroît comme 1 ÷ √(nombre de tirages) ; l'erreur de modèle, non.
:::
