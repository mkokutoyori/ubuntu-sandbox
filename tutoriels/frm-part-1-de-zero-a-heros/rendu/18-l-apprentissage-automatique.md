## L'apprentissage automatique, sans la magie

Lucas revient d'une conférence, les yeux brillants : « On va mettre de l'IA partout ! » Inès soupire. Le programme FRM consacre deux chapitres à l'**apprentissage automatique** (*machine learning*, ML). Bonne nouvelle : on vous demande de **comprendre**, presque jamais de calculer.

### Quelle différence avec la statistique ?

L'économètre part d'une théorie, estime ses coefficients et teste. L'apprentissage automatique laisse les données suggérer la forme, et n'est jugé que sur une chose : **prévoit-il bien** des données jamais vues ?

| Famille | On lui donne | Elle fait | Exemple |
|---------|--------------|-----------|---------|
| **supervisé** (*supervised*) | des données **et** la bonne réponse | prédire | ce client fera-t-il défaut ? |
| **non supervisé** (*unsupervised*) | des données seules | trouver une structure | regrouper des clients semblables |
| **par renforcement** (*reinforcement*) | des récompenses | apprendre une stratégie par essais et erreurs | exécuter un gros ordre en plusieurs fois |

Avant tout, on **prépare** les données : on corrige les erreurs, on traite les valeurs manquantes, et l'on met les variables à la même échelle. Deux méthodes : la **standardisation** (moins la moyenne, divisé par l'écart type) et la **normalisation** min-max (entre 0 et 1). Sinon un salaire en euros écrase un âge en années.

### Le par cœur est l'ennemi

Un élève qui apprend les corrigés par cœur a 20 à l'entraînement et 4 à l'examen. Un modèle aussi. C'est le **surapprentissage** (*overfitting*) : il a appris le bruit. L'inverse, le **sous-apprentissage** (*underfitting*), est un modèle trop simple pour voir quoi que ce soit.

<figure><img src="figures/surapprentissage.svg" alt="Erreur d'entraînement et erreur de validation"/><figcaption>L'erreur d'entraînement baisse toujours ; l'erreur sur des données nouvelles finit par remonter</figcaption></figure>

D'où trois lots de données :

- **entraînement** (*training*) : pour estimer le modèle ;
- **validation** : pour **choisir** entre plusieurs modèles et régler leurs paramètres ;
- **test** : pour mesurer, une seule fois, à la fin, la qualité du gagnant.

Quand les données manquent, la **validation croisée** à *k* blocs (*k-fold cross-validation*) fait tourner les rôles : chaque bloc sert de validation à son tour.

### Punir la complexité : la régularisation

On ajoute à l'erreur une **pénalité** sur la taille des coefficients.

- **Ridge** (L2) pénalise la somme des **carrés** : les coefficients rétrécissent, sans atteindre zéro.
- **LASSO** (L1) pénalise la somme des **valeurs absolues** : certains coefficients tombent à **exactement zéro**. Il choisit donc les variables.
- **Elastic net** mélange les deux.

### La galerie des modèles

| Modèle | L'idée en une phrase |
|--------|----------------------|
| **analyse en composantes principales** (*PCA*) | remplacer beaucoup de variables corrélées par quelques facteurs **non corrélés** |
| **k-moyennes** (*k-means*) | placer *k* centres, rattacher chaque point au plus proche, déplacer les centres, recommencer |
| **régression logistique** (*logistic*) | prédire une **probabilité** entre 0 et 1 |
| **k plus proches voisins** (*KNN*) | dis-moi à qui tu ressembles, je te dirai si tu paieras |
| **arbre de décision** (*decision tree*) | une suite de questions oui/non, choisies pour rendre les groupes purs (**entropie** ou **Gini**) |
| **forêt aléatoire** (*random forest*) | beaucoup d'arbres différents qui votent |
| ***boosting*** | des arbres successifs, chacun corrigeant les erreurs du précédent |
| **machine à vecteurs de support** (*SVM*) | la frontière qui laisse la plus **large marge** entre deux groupes |
| **réseau de neurones** (*neural network*) | des couches de petites régressions, avec des fonctions d'activation **non linéaires** |

La régression **logistique** mérite sa formule, car elle sert partout dans le crédit :

$$ P(\text{défaut}) = \frac{1}{1 + e^{-(\alpha+\beta X)}} $$

Avec α = −4, β = 0,05 et un taux d'endettement de 60 : l'exposant vaut −1, et la probabilité 1 ÷ (1 + e^1^) = **26,9 %**.

::: question
Pourquoi pas une régression ordinaire ?
:::

Parce qu'une droite n'a pas de limites : elle annoncerait tranquillement une probabilité de 130 %, ou de −8 %.

### Compter les erreurs : la matrice de confusion

Un modèle a examiné 1 000 prêts, dont 100 ont fait défaut :

| | Prédit : défaut | Prédit : sain |
|---|:---:|:---:|
| **Réel : défaut** | 70 (vrais positifs, TP) | 30 (faux négatifs, FN) |
| **Réel : sain** | 90 (faux positifs, FP) | 810 (vrais négatifs, TN) |

- **Exactitude** (*accuracy*) : (TP + TN) ÷ total = **88 %** ;
- **précision** (*precision*) : TP ÷ (TP + FP) = 70/160 = **43,8 %**. Parmi mes alertes, combien de vraies ?
- **rappel** ou sensibilité (*recall, sensitivity, true positive rate*) : TP ÷ (TP + FN) = **70 %**. Parmi les vrais défauts, combien ai-je vus ?

::: warning
Un modèle qui dirait « tout va bien » à tout le monde aurait **90 %** d'exactitude, donc mieux que le nôtre ! Et il ne servirait à rien. Quand l'événement est rare, l'exactitude trompe.
:::

En déplaçant le seuil d'alerte, on échange du rappel contre de la précision. La courbe **ROC** trace le taux de vrais positifs contre le taux de **faux** positifs, pour tous les seuils. La surface en dessous, l'**AUC**, vaut 1 pour un devin et **0,5** pour une pièce de monnaie.

Dernier point, souvent oublié : un modèle qui a appris de décisions passées **injustes** les répétera avec application. Et un modèle que personne ne sait **expliquer** est difficile à défendre devant un client, ou un superviseur.

### À l'examen

::: exam-question
**Question 1.** Un modèle détecte 45 des 60 fraudes d'un échantillon, et signale à tort 105 opérations honnêtes. Quelles sont sa précision et son rappel ?

**A.** 75 % et 30 %\
**B.** 30 % et 75 %\
**C.** 43 % et 75 %\
**D.** 30 % et 25 %
:::

::: exam-question
**Question 2.** Un analyste dispose de 200 variables et pense que seule une dizaine compte vraiment. Quelle régularisation choisit elle-même les variables ?

**A.** Les moindres carrés.\
**B.** La régression ridge.\
**C.** Le LASSO.\
**D.** Les k-moyennes.
:::

::: exam-answer
**Question 1, réponse B** *(Q15)*. Précision : 45 ÷ (45 + 105). Rappel : 45 ÷ 60.

**A** : Les deux mesures sont inversées.\
**C** : La précision se rapporte à toutes les alertes, vraies et fausses.\
**D** : 25 % est la part des fraudes manquées, le complément du rappel.
:::

::: exam-answer
**Question 2, réponse C** *(Q14)*. Sa pénalité sur les valeurs absolues ramène certains coefficients à zéro exactement.

**A** : Ils ne comportent aucune pénalité.\
**B** : Elle réduit les coefficients sans les annuler.\
**D** : C'est une méthode de regroupement, pas une régression.
:::

::: summary
- **Supervisé** : avec réponses. **Non supervisé** : structure. **Renforcement** : essais et récompenses.
- **Surapprentissage** : bon à l'entraînement, mauvais ailleurs. Entraînement, **validation**, test.
- **LASSO** (L1) met des coefficients à zéro ; **ridge** (L2) les réduit.
- Logistique pour une **probabilité**. PCA : facteurs non corrélés. Forêt : vote d'arbres.
- **Précision** : parmi mes alertes. **Rappel** : parmi les vrais cas. AUC de 0,5 : le hasard.
:::
