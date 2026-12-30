## Simuler l'avenir pour mesurer un risque

Camille possède maintenant 100 000 euros, prévoit d'ajouter 5 000 euros par an, et voudrait disposer de 400 000 euros dans vingt ans. Avec un rendement moyen de 6 % par an, y arrivera-t-elle ?

Avec les touches de la calculatrice (chapitre 3), on trouve 504 642 euros : largement assez. Mais ce calcul suppose que chaque année rapporte exactement 6 %. En réalité, il y aura de bonnes et de mauvaises années, dans un ordre inconnu. La vraie question de Camille est donc : « quelle est la **probabilité** que je n'y arrive pas ? » Il n'y a pas de formule simple pour cela.

L'idée de ce chapitre est de remplacer la formule par une expérience. Si l'on pouvait vivre vingt ans mille fois, on compterait simplement le nombre de fois où l'objectif est manqué. On ne peut pas le vivre, mais on peut le faire calculer. C'est ce que l'on appelle une **simulation**. Il y a trois façons de fabriquer ces avenirs, de la plus proche du passé à la plus libre.

### Première façon : rejouer le passé tel quel

Prenons une question plus courte. Combien mon portefeuille pourrait-il perdre en une journée ?

On reprend les rendements réels des 250 derniers jours. Pour chacun d'eux, on calcule ce que le portefeuille **d'aujourd'hui** aurait gagné ou perdu si cette journée se reproduisait. On obtient 250 résultats, que l'on range du pire au meilleur. Le treizième en partant du bas se situe à peu près à la limite des 5 % les plus mauvais. S'il vaut −2,1 %, on peut dire : « environ un jour sur vingt, je perds 2,1 % ou davantage ».

C'est la **simulation historique**. Son grand avantage est de ne rien supposer. Nous n'avons choisi ni loi normale, ni corrélation : tout est déjà dans les données, y compris les journées extrêmes et la façon dont les titres baissent ensemble.

Son défaut est la contrepartie : elle ne connaît que ce qui est **déjà arrivé**. Si les 250 derniers jours ont été calmes, elle conclura que le monde est calme.

### Deuxième façon : mélanger le passé

On peut tirer davantage d'un petit historique. Écrivons chaque rendement mensuel observé sur une carte. On tire une carte au hasard, on note sa valeur, **on la remet dans le paquet**, et l'on recommence douze fois. On obtient une année qui n'a jamais eu lieu, mais qui aurait pu, puisque chacun de ses mois a réellement existé. On peut en fabriquer autant que l'on veut.

C'est le **bootstrap**, déjà utilisé au chapitre 11 pour mesurer l'erreur d'une médiane.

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

Lisons le résultat. Avec seulement douze mois observés, on a construit dix mille années. L'année médiane est positive, mais presque une année sur trois est perdante.

Il y a une limite. Le pire mois de l'historique est −6,1 %. Aucune des dix mille années ne contient donc un mois pire que celui-là. Le bootstrap invente de nouvelles **combinaisons**, jamais de nouvelles valeurs.

::: warning
En tirant les mois un par un, on détruit leur ordre. Or, sur les marchés, les périodes agitées durent : un jour mouvementé est souvent suivi d'un autre. Pour conserver cet effet, on tire des **blocs** de jours consécutifs plutôt que des jours isolés.
:::

### Troisième façon : inventer à partir d'un modèle

Revenons à Camille. Nous n'avons pas des siècles de données sur son portefeuille. Mais nous pouvons faire une hypothèse : chaque année, le rendement suit une loi normale de moyenne 6 % et d'écart type 12 %. L'ordinateur tire vingt rendements au hasard selon cette loi, fait évoluer le capital année par année en ajoutant les versements, et note la somme finale. Puis il recommence, vingt mille fois.

Cette méthode s'appelle la simulation de **Monte-Carlo**, du nom du casino. Elle suit toujours les mêmes étapes :

1. définir ce que l'on cherche (ici, le capital final) ;
2. choisir ce qui est incertain, et la loi que cela suit (le rendement annuel) ;
3. tirer des valeurs au hasard selon cette loi ;
4. calculer le résultat de cette histoire ;
5. recommencer un grand nombre de fois ;
6. résumer tous les résultats.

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

La première ligne est le calcul rassurant du début. La dernière dit tout autre chose : dans près de quatre cas sur dix, Camille n'atteint pas 400 000 euros. Et si les choses tournent vraiment mal (les 5 % pires cas), elle n'aura guère plus de la moitié de la somme visée. Elle sait maintenant qu'elle doit épargner davantage, travailler plus longtemps ou réduire son objectif.

::: question
Pourquoi la médiane est-elle plus basse que le calcul « sans hasard », alors que le rendement moyen est de 6 % dans les deux cas ?
:::

C'est l'effet du chapitre 4. Quand les rendements varient, l'argent grandit au rythme de la moyenne géométrique, plus faible que la moyenne arithmétique. Le calcul sans hasard utilise 6 % tous les ans, alors que la moitié des histoires simulées grandissent moins vite.

### Que vaut une simulation ?

Un résultat calculé avec vingt mille tirages paraît solide. Il faut distinguer deux erreurs.

La première vient du nombre de tirages. Avec 100 tirages, le résultat change d'un essai à l'autre. Avec 20 000, il est stable. Cette erreur diminue comme l'erreur standard du chapitre 11 : quatre fois plus de tirages, deux fois moins d'erreur. Il suffit donc d'attendre un peu.

La seconde vient du **modèle**, et aucun nombre de tirages ne la réduit. Nous avons supposé un écart type de 12 %. S'il est en réalité de 20 %, les vingt mille histoires décrivent un monde qui n'existe pas.

::: error
« J'ai fait dix millions de tirages, mon résultat est donc exact à cinq décimales. » Il est exact **pour le modèle choisi**. Avant d'augmenter le nombre de tirages, interrogez-vous sur les hypothèses.
:::

Pour choisir entre les trois méthodes, demandez-vous ce que vous êtes prêt à supposer.

| | Historique | Bootstrap | Monte-Carlo |
|---|---|---|---|
| D'où viennent les valeurs ? | du passé, dans l'ordre | du passé, mélangé | d'une loi choisie |
| Faut-il supposer une loi ? | non | non | **oui** |
| Peut-on voir de l'inédit ? | non | de nouvelles combinaisons | oui, même des valeurs jamais vues |
| Principale faiblesse | une seule histoire | limitée aux valeurs observées | ne vaut que ce que vaut le modèle |

Monte-Carlo est donc la seule méthode qui permette d'envisager un effondrement plus grave que tous ceux que l'on a connus. On l'utilise aussi pour estimer des contrats dont la valeur dépend de tout le parcours d'un prix, et pour tester des plans de retraite.

Il ne faut pas en abuser pour autant. Quand une formule exacte existe, elle est plus rapide, et elle montre **pourquoi** le résultat est ce qu'il est, alors qu'une simulation donne seulement un nombre approché. Les deux se complètent.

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

Dans ce chapitre, nous avons supposé des chiffres comme « 6 % de moyenne ». Une autre question reste ouverte : comment mesurer l'influence d'une chose sur une autre, par exemple celle du marché sur l'action Merisier ? C'est l'objet de la régression.

::: summary
- Une **simulation** remplace une formule absente par un grand nombre d'expériences calculées.
- **Historique** : le passé rejoué, sans hypothèse de loi, mais sans rien de nouveau.
- **Bootstrap** : tirages **avec remise** dans le passé. Nouvelles combinaisons, pas de nouvelles valeurs.
- **Monte-Carlo** : tirages dans une loi **choisie**. Très souple, mais dépendante du modèle.
- L'erreur due au nombre de tirages diminue comme 1 ÷ √n. L'erreur due au modèle ne diminue pas.
:::
