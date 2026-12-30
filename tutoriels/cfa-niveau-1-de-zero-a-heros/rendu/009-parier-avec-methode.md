## Raisonner sur l'avenir : probabilités, espérance et mise à jour

« L'an prochain, Merisier fera un meilleur bénéfice, c'est sûr. » Nadia, la directrice, demande : « Sûr à combien ? » La question paraît bizarre, mais elle est excellente. Personne n'est vraiment sûr de l'avenir. En revanche, on peut dire que certains événements sont plus vraisemblables que d'autres, et leur donner un nombre entre 0 (impossible) et 1 (certain). Ce nombre est une **probabilité**. Une probabilité de 0,25 veut dire une chance sur quatre.

Au chapitre précédent, nous avons résumé des données passées par une moyenne et un écart type. Nous allons faire la même chose avec des données qui n'existent pas encore, en utilisant des probabilités. Puis nous verrons comment changer d'avis intelligemment lorsqu'une information nouvelle arrive.

### L'espérance : la moyenne de ce qui pourrait arriver

Un analyste imagine trois avenirs possibles pour Merisier et donne à chacun une probabilité. Il s'intéresse au bénéfice par action, c'est-à-dire au bénéfice de l'entreprise divisé par le nombre d'actions.

| Ce qui peut arriver | Probabilité | Bénéfice par action |
|----------|:---:|:---:|
| Le vélo cargo a un grand succès | 0,25 | 2,00 |
| Les ventes progressent normalement | 0,50 | 1,60 |
| Il faut rappeler des vélos à cause des freins | 0,25 | 0,80 |


Les trois probabilités font 1 au total : l'un des trois scénarios se réalisera forcément. Quel bénéfice faut-il attendre ? Imaginons que l'on puisse vivre 100 fois l'année prochaine. Environ 25 fois, le bénéfice serait de 2,00 ; 50 fois, de 1,60 ; 25 fois, de 0,80. La moyenne serait (25 × 2,00 + 50 × 1,60 + 25 × 0,80) ÷ 100. On obtient directement le même résultat en multipliant chaque valeur par sa probabilité :

0,25 × 2,00 + 0,50 × 1,60 + 0,25 × 0,80 = **1,50 euro**

C'est l'**espérance** (*expected value*), notée E(X). Vous reconnaissez la moyenne pondérée du chapitre 3 ; les poids sont cette fois des probabilités.

$$ E(X) = \sum P(X_i)\,X_i $$

Ne lui faites pas dire plus qu'elle ne dit. Aucun des trois scénarios ne donne 1,50 euro. L'espérance n'annonce pas ce qui va se passer ; elle indique autour de quoi se répartissent les possibilités.

Il faut donc la compléter par une mesure de dispersion. On procède comme au chapitre précédent : pour chaque scénario, l'écart à l'espérance, mis au carré, puis multiplié par la probabilité.

0,25 × (2,00 − 1,50)² + 0,50 × (1,60 − 1,50)² + 0,25 × (0,80 − 1,50)² = 0,1900

C'est la variance. Sa racine, l'écart type, vaut **0,44 euro**. Le bénéfice se situera typiquement à une quarantaine de centimes de 1,50 euro.

::: question
Pourquoi ne divise-t-on pas par n − 1, cette fois ?
:::

Le n − 1 corrigeait une moyenne calculée sur un échantillon incomplet. Ici, il n'y a pas d'échantillon : nous avons posé nous-mêmes la liste complète des possibilités et leurs probabilités. Il n'y a rien à corriger.

### Deux avenirs liés

Les freins des vélos Merisier sont fabriqués par une autre entreprise, Rouvière. Si vous possédez les deux actions, vous voulez savoir si elles risquent de baisser en même temps. L'analyste estime leurs rendements dans les trois scénarios.

| Scénario | Probabilité | Merisier | Rouvière |
|---|:---:|:---:|:---:|
| Succès | 0,25 | +30 % | +20 % |
| Normal | 0,50 | +10 % | +8 % |
| Rappel | 0,25 | −30 % | −16 % |

On commence par les deux espérances : 5 % pour Merisier, 5 % pour Rouvière. Ensuite, comme au chapitre 8, on multiplie les deux écarts dans chaque scénario : (30 − 5) × (20 − 5) = 375 dans le premier, (10 − 5) × (8 − 5) = 15 dans le deuxième, (−30 − 5) × (−16 − 5) = 735 dans le troisième. Enfin on pondère par les probabilités : 0,25 × 375 + 0,50 × 15 + 0,25 × 735 = **285**. La covariance est nettement positive. Les deux actions montent ensemble et tombent ensemble. Détenir les deux ne protège donc pas beaucoup.

### Quand une information change les chances

Le bénéfice de Merisier dépend aussi des taux d'intérêt : quand ils baissent, les clients achètent plus facilement un vélo à crédit. L'analyste pense que les taux baisseront avec une probabilité de 60 %. Il raisonne alors séparément dans chaque cas.

- **Si les taux baissent**, il voit 70 % de chances de gagner 2,00 euros par action et 30 % de chances de gagner 1,40. L'espérance est 0,70 × 2,00 + 0,30 × 1,40 = **1,82 euro**.
- **S'ils ne baissent pas**, il voit 40 % de chances de gagner 1,50 et 60 % de gagner 0,70. L'espérance est de **1,02 euro**.

Chacun de ces deux nombres est une espérance calculée en supposant qu'une condition est remplie. On parle d'**espérance conditionnelle** (*conditional expectation*), et l'on note E(X | S). La barre verticale se lit « sachant que » : l'espérance de X **sachant que** S s'est produit.

Aujourd'hui, nous ne savons pas encore ce que feront les taux. Pour avoir une seule réponse, on pondère les deux espérances par la probabilité de chaque cas : 0,60 × 1,82 + 0,40 × 1,02 = **1,50 euro**.

$$ E(X) = P(S)\,E(X \mid S) + P(S^c)\,E(X \mid S^c) $$

S^c^ désigne le contraire de S. Cette règle a un nom un peu pompeux, la **règle de l'espérance totale** (*total probability rule for expected value*), pour une idée simple : on résout chaque cas, puis on fait la moyenne en tenant compte de leurs chances. Le dessin suivant la résume.

<figure><img src="figures/arbre-de-scenarios.svg" alt="Un arbre de scénarios pour le bénéfice de Merisier"/><figcaption>Un arbre de probabilités. Pour connaître la probabilité d'une feuille, à droite, on multiplie les probabilités le long du chemin : 0,6 × 0,7 = 42 %.</figcaption></figure>

On peut aussi calculer une variance à l'intérieur d'un seul cas. Si les taux baissent : 0,7 × (2,00 − 1,82)² + 0,3 × (1,40 − 1,82)² = 0,0756. C'est moins que la variance de l'ensemble. Savoir ce que font les taux ne supprime pas l'incertitude, mais il en reste moins. C'est précisément ce qui donne de la valeur à une information.

### Changer d'avis de la bonne façon

Voici une situation courante. En général, 40 % des entreprises annoncent un bénéfice meilleur que prévu. Un analyste réputé vous dit : « Merisier va dépasser les prévisions. » Vous connaissez ses statistiques passées :

- quand une entreprise a réellement dépassé les prévisions, il l'avait annoncé dans 80 % des cas ;
- quand elle ne les a pas dépassées, il s'était trompé et avait quand même annoncé une bonne surprise dans 30 % des cas.

Quelle est maintenant la probabilité que Merisier dépasse les prévisions ? Beaucoup de gens répondent 80 %. Vérifions en imaginant 1 000 entreprises.

Parmi elles, 400 dépassent les prévisions, et l'analyste en a annoncé 80 %, soit 320. Les 600 autres ne les dépassent pas, et il s'est trompé sur 30 % d'entre elles, soit 180. Il a donc annoncé une bonne surprise 320 + 180 = 500 fois, et il avait raison 320 fois. Quand il l'annonce, la probabilité est donc de 320 ÷ 500 = **64 %**.

C'est plus que 40 %, donc son avis est utile. C'est moins que 80 %, parce qu'il annonce parfois de bonnes surprises à tort, et que les occasions de se tromper sont nombreuses.

Ce calcul s'appelle la **formule de Bayes** :

$$ P(A \mid B) = \frac{P(B \mid A)}{P(B)} \times P(A) $$

A est l'événement qui nous intéresse (« dépasser les prévisions ») et B l'information reçue (« l'analyste l'annonce »). Chaque morceau a un nom.

- P(A) = 0,40 est ce que l'on pensait **avant** l'information : la probabilité *a priori* (*prior probability*).
- P(B | A) = 0,80 est la probabilité de recevoir cette information si A est vrai : la **vraisemblance** (*likelihood*).
- P(B) = 0,50 est la probabilité de recevoir cette information en général : 500 fois sur 1 000.
- P(A | B) = 0,64 est ce que l'on pense **après** : la probabilité *a posteriori* (*posterior probability*).

La formule dit donc : mon nouvel avis est l'ancien, multiplié par un facteur qui mesure à quel point l'information est plus fréquente quand A est vrai. Si vous hésitez à l'examen, refaites le tableau des 1 000 entreprises. C'est plus long à écrire, mais on ne se trompe pas.

::: error
Confondre P(B | A) et P(A | B). « 80 % des bonnes entreprises reçoivent un avis favorable » ne veut pas dire « 80 % des avis favorables concernent de bonnes entreprises ». Un antivirus peut détecter 99 % des virus et se tromper presque à chaque alerte, s'il examine des millions de fichiers sains et très peu de virus.
:::

Que se passe-t-il si un deuxième analyste, aussi compétent et indépendant du premier, donne le même avis ? On recommence le calcul, en partant cette fois de 64 % au lieu de 40 %.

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

Chaque avis favorable renforce la conviction, sans jamais atteindre 100 %. Voilà une manière raisonnable de traiter les nouvelles : ni les ignorer, ni changer complètement d'avis à chacune.

::: warning
Ce calcul exige que les avis soient **indépendants**. Si le deuxième analyste a simplement lu le rapport du premier, il répète la même information, et compter deux fois la même information vous rendrait trop sûr de vous. Dans la finance, où tout le monde lit tout le monde, c'est un vrai danger.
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
**Question 2, réponse A** *(Q4)*. On pondère chaque bénéfice par sa probabilité : 0,20 × 1 + 0,80 × 3.

**B** : C'est la moyenne simple, qui donne le même poids aux deux scénarios.\
**C** : Les deux probabilités sont inversées.
:::

::: exam-answer
**Question 3, réponse C** *(Q4)*. Sur 1 000 entreprises : 45 bons signalements et 95 fausses alertes, soit 45 ÷ 140.

**A** : C'est la probabilité d'être signalée quand on va faire défaut : l'autre sens de la condition.\
**B** : C'est la probabilité de faire défaut **et** d'être signalée ; il reste à diviser par la probabilité d'un signalement.
:::

Avec trois scénarios, on peut tout écrire à la main. Mais le rendement d'une action peut prendre une infinité de valeurs, et l'on ne peut pas dresser un tableau infini. Il faut un moyen de décrire toutes les possibilités à la fois : c'est le rôle des lois de probabilité.

::: summary
- L'**espérance** est la moyenne des valeurs possibles, pondérée par leurs probabilités. Elle n'est pas une prédiction.
- La variance se calcule avec les mêmes poids, **sans** diviser par n − 1.
- Covariance : dans chaque scénario, le produit des deux écarts, puis la pondération.
- **Espérance totale** : on résout chaque cas, puis on pondère par la probabilité de chacun.
- **Bayes** : probabilité après = probabilité avant × vraisemblance ÷ probabilité de l'information. Raisonnez sur 1 000 cas.
:::
