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

Reprenons l'élève. Il apprend avec les exercices du livre. Il choisit sa méthode de révision grâce à des examens blancs. Puis vient le véritable examen, une seule fois. S'il avait vu le sujet avant, sa note ne voudrait plus rien dire. D'où trois lots de données :

- **entraînement** (*training*) : pour estimer le modèle ;
- **validation** : pour **choisir** entre plusieurs modèles et régler leurs paramètres ;
- **test** : pour mesurer, une seule fois, à la fin, la qualité du gagnant.

Quand les données manquent, la **validation croisée** à *k* blocs (*k-fold cross-validation*) fait tourner les rôles : chaque bloc sert de validation à son tour.

### Punir la complexité : la régularisation

Un modèle dispose de trente variables pour prévoir un défaut. Laissé libre, il donnera un coefficient à chacune, même à la couleur des chaussettes, pour coller à chaque détail du passé. On lui impose donc un budget : chaque coefficient coûte, d'autant plus qu'il est grand. C'est la **régularisation** (*regularization*). Il existe deux tarifs.

- **On fait payer le carré du coefficient.** Un coefficient de 0,1 ne coûte que 0,01 : inutile de le supprimer. Tous **rétrécissent**, aucun ne disparaît. C'est la régression **ridge** (L2).
- **On fait payer sa valeur absolue.** Un coefficient de 0,1 coûte 0,1. S'il n'apporte presque rien, autant l'enlever : il tombe à **exactement zéro**. La couleur des chaussettes sort du modèle. C'est le **LASSO** (L1). Il choisit donc les variables.

L'**elastic net** applique un peu des deux tarifs.

### Trois modèles vus de près

**Résumer : l'analyse en composantes principales.** Vous suivez dix taux d'intérêt, de trois mois à trente ans. Ils montent et descendent presque ensemble. Pourquoi garder dix nombres ? On en fabrique un premier, « le niveau général des taux », qui explique l'essentiel. Un deuxième, « l'écart entre longs et courts », explique une bonne partie du reste. Deux ou trois facteurs **sans corrélation entre eux** remplacent dix taux. C'est l'**analyse en composantes principales** (*principal component analysis*, **PCA**).

**Voter : la forêt aléatoire.** Un seul arbre de décision se trompe facilement. On en fait pousser cinq cents, chacun sur une partie différente des données et des variables. Un client arrive : 410 arbres disent « il paiera », 90 disent « non ». On suit la majorité. C'est la **forêt aléatoire** (*random forest*).

**Corriger : le *boosting*.** On fait pousser un petit arbre. Puis un deuxième, qui s'occupe surtout des clients que le premier a mal jugés. Puis un troisième, qui s'occupe des erreurs restantes… Les arbres ne votent pas côte à côte : ils travaillent à la chaîne.

**Demander aux voisins : les *k* plus proches voisins.** Un nouveau client arrive, 30 ans, 40 % d'endettement. On cherche les cinq anciens clients qui lui ressemblent le plus. Quatre ont remboursé, un a fait défaut : on prédit qu'il remboursera. C'est la méthode **KNN** (*K-nearest neighbours*).

**Tracer une route : la machine à vecteurs de support.** Sur une feuille, les bons payeurs sont en haut, les mauvais en bas. Cent traits différents les séparent. Lequel choisir ? Celui qui passe au milieu, le plus loin possible des deux camps, comme une route dont on voudrait les bas-côtés les plus larges. C'est la **SVM** (*support vector machine*).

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

Notre modèle donne en fait à chaque prêt une probabilité, et l'on alerte à partir d'un seuil. Avec un seuil bas, on attrape presque tous les défauts, mais on dérange beaucoup de bons clients. Avec un seuil haut, c'est l'inverse. On échange donc du rappel contre de la précision.

La courbe **ROC** montre tous ces réglages d'un coup : pour chaque seuil, la part des défauts attrapés contre la part des clients sains dérangés à tort. On la résume par la surface en dessous, l'**AUC**. Prenez au hasard un prêt en défaut et un prêt sain : l'AUC est la probabilité que le modèle donne la note la plus inquiétante au premier. Elle vaut 1 pour un devin, et **0,5** pour une pièce de monnaie.

Dernier point, souvent oublié : un modèle qui a appris de décisions passées **injustes** les répétera avec application. Et un modèle que personne ne sait **expliquer** est difficile à défendre devant un client, ou un superviseur.

### Faire pousser un arbre

Un arbre de décision cherche la question qui sépare le mieux. « Le mieux » se mesure par l'**indice de Gini** : 1 moins la somme des carrés des proportions. Il vaut 0 quand le groupe est pur. L'**entropie** (*entropy*) mesure le même désordre avec une autre formule, à base de logarithmes, et mène presque toujours aux mêmes questions.

Dix clients, quatre défauts. Gini de départ : 1 − 0,6² − 0,4² = **0,48**. On pose la question « a-t-il déjà payé en retard ? » :

- **non**, 6 clients, 1 défaut : Gini de 0,278 ;
- **oui**, 4 clients, 3 défauts : Gini de 0,375.

Moyenne pondérée : 0,6 × 0,278 + 0,4 × 0,375 = 0,317. Le **gain d'information** (*information gain*) est de 0,48 − 0,317 = **0,163**. L'arbre essaie toutes les questions possibles, garde la meilleure, et recommence dans chaque groupe. Si on le laisse faire, il s'arrêtera avec un client par feuille : le par cœur absolu. On l'**élague** donc (*pruning*).

### Les k-moyennes, un tour de manège

Six clients, décrits par un seul chiffre : 1, 2, 3, 8, 9, 13. On veut deux groupes, et l'on place les centres au hasard, en 2 et en 3.

1. Chacun rejoint le centre le plus proche : {1, 2} et {3, 8, 9, 13}.
2. On recalcule les centres : 1,5 et 8,25.
3. On recommence : 3 est plus près de 1,5 que de 8,25. Il change de camp. {1, 2, 3} et {8, 9, 13}, centres 2 et 10.
4. Plus personne ne bouge. C'est fini.

Un mauvais départ peut mener à un mauvais résultat : on relance donc plusieurs fois avec des centres différents. Et pour choisir *k*, on regarde à partir de quand un groupe de plus n'améliore presque plus rien. Sur le graphique, cela fait un **coude** (*elbow*).

### Apprendre en jouant

L'**apprentissage par renforcement** pose un dilemme que connaît quiconque choisit un restaurant : **exploiter** (retourner au meilleur connu) ou **explorer** (en essayer un nouveau) ? L'algorithme explore beaucoup au début, puis de moins en moins. Il note la valeur de chaque action, et la corrige un peu après chaque essai :

$$ Q_{\text{nouveau}} = Q_{\text{ancien}} + \alpha\,(\text{gain} - Q_{\text{ancien}}) $$

Valeur estimée 10, gain observé 16, α = 0,25 : la nouvelle valeur est 10 + 0,25 × 6 = **11,5**. Vous avez déjà vu cette forme ? Attendez l'EWMA du chapitre 32 : c'est la même, avec une autre veste.

### Lire des textes

Une cliente écrit : « Les frais du virement ont été **facturés** deux fois. » Une autre : « Vous me **facturez** des frais ! » Un ordinateur voit deux textes différents. Le **traitement du langage** (*natural language processing*, **NLP**) les rapproche en quatre temps :

1. on **découpe** le texte en mots (*tokenization*) ;
2. on retire les mots vides, *les*, *du*, *ont*, *me* (*stop words*) ;
3. on ramène chaque mot à sa racine : *facturés* et *facturez* deviennent *factur* (*stemming*) ;
4. on **compte**. Les deux messages contiennent *frais* et *factur* : ils parlent de la même chose.

Une banque trie ainsi mille réclamations, ou mesure le ton d'un communiqué. La prudence s'impose : « le risque n'est **pas** faible » contient le mot « faible ».

### Faire entrer des mots dans une formule

Un modèle ne lit que des nombres. Que faire de la région d'un client : Nord, Sud, Est, Ouest ? Coder 1, 2, 3, 4 serait une erreur : le modèle croirait que l'Ouest vaut quatre fois le Nord.

- **Catégories sans ordre** : une variable 0/1 par catégorie (*one-hot encoding*). Dans une régression avec constante, on en met une de **moins** : quatre régions, trois variables. Sinon leur somme vaut toujours 1, comme la constante, et la multicolinéarité est parfaite (*dummy variable trap*).
- **Catégories ordonnées**, comme petit, moyen, grand : une seule variable, 1, 2, 3, suffit souvent.

### À l'examen

::: exam-question
**Question 1.** Un modèle détecte 45 des 60 fraudes d'un échantillon, et signale à tort 105 opérations honnêtes. Quelles sont sa précision et son rappel ?

**A.** 30 % et 75 %\
**B.** 30 % et 25 %\
**C.** 43 % et 75 %\
**D.** 75 % et 30 %
:::

::: exam-question
**Question 2.** Un analyste dispose de 200 variables et pense que seule une dizaine compte vraiment. Quelle régularisation choisit elle-même les variables ?

**A.** Les moindres carrés.\
**B.** Le LASSO.\
**C.** La régression ridge.\
**D.** Les k-moyennes.
:::

::: exam-question
**Question 3.** Un groupe de 20 prêts contient 5 défauts. Quel est son indice de Gini ?

**A.** 0,250\
**B.** 0,625\
**C.** 0,375\
**D.** 0,188
:::

::: exam-question
**Question 4.** On abaisse le seuil d'alerte d'un modèle de détection de fraude, qui signale donc plus d'opérations. Qu'arrive-t-il en général ?

**A.** Les deux montent, car on signale davantage.\
**B.** L'AUC augmente, le rappel reste inchangé.\
**C.** Le rappel baisse, la précision monte.\
**D.** Le rappel monte, la précision baisse.
:::

::: exam-question
**Question 5.** Une régression avec constante doit utiliser le secteur d'activité d'un client, parmi six secteurs sans ordre. Combien de variables 0/1 faut-il ajouter ?

**A.** 5\
**B.** 7\
**C.** 1\
**D.** 6
:::

::: exam-answer
**Question 1, réponse A** *(Q15)*. Précision : parmi les 150 alertes, 45 sont justes. Rappel : parmi les 60 fraudes, 45 ont été trouvées.

**B** : 25 % est la part des fraudes manquées, le complément du rappel.\
**C** : La précision se rapporte à toutes les alertes, vraies et fausses.\
**D** : Les deux mesures sont inversées.
:::

::: exam-answer
**Question 2, réponse B** *(Q14)*. Sa pénalité sur les valeurs absolues ramène certains coefficients à zéro exactement.

**A** : Ils ne comportent aucune pénalité.\
**C** : Elle réduit les coefficients sans les annuler.\
**D** : C'est une méthode de regroupement, pas une régression.
:::

::: exam-answer
**Question 3, réponse C** *(Q14)*. On retire de 1 le carré de chaque proportion : 1 − 0,75² − 0,25². Un groupe parfaitement pur donnerait zéro.

**A** : C'est la proportion de défauts.\
**B** : C'est la somme des carrés, qu'il faut retrancher à 1.\
**D** : Il manque le facteur 2 : 1 − p² − q² vaut 2pq.
:::

::: exam-answer
**Question 4, réponse D** *(Q15)*. On attrape plus de fraudes, avec davantage de fausses alertes.

**A** : Les nouvelles alertes sont de moins bonne qualité.\
**B** : L'AUC résume tous les seuils : en changer un ne la modifie pas.\
**C** : C'est l'effet d'un seuil plus élevé.
:::

::: exam-answer
**Question 5, réponse A** *(Q15)*. Une de moins que le nombre de catégories, sinon leur somme égale la constante.

**B** : Il y aurait plus de variables que de catégories.\
**C** : Une variable codée de 1 à 6 inventerait un ordre entre les secteurs.\
**D** : Avec la constante, la multicolinéarité serait parfaite.
:::

::: summary
- **Supervisé** : avec réponses. **Non supervisé** : structure. **Renforcement** : essais et récompenses.
- **Surapprentissage** : bon à l'entraînement, mauvais ailleurs. Entraînement, **validation**, test.
- **LASSO** (L1) met des coefficients à zéro ; **ridge** (L2) les réduit.
- Logistique pour une **probabilité**. PCA : facteurs non corrélés. Forêt : vote d'arbres.
- **Précision** : parmi mes alertes. **Rappel** : parmi les vrais cas. AUC de 0,5 : le hasard.
:::
