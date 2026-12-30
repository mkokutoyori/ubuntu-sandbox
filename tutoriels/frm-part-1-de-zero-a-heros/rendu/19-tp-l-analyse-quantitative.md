## TP : l'analyse quantitative

Vingt questions, **48 minutes**, calculatrice chargée. Un conseil avant de partir : si un calcul vous paraît interminable, c'est sans doute que vous avez pris le mauvais chemin. Notez le numéro, passez, revenez.

Quelques valeurs utiles, comme l'énoncé vous les donnerait : N(−0,5) = 0,3085 ; N(−1) = 0,1587 ; N(−1,25) = 0,1056 ; N(−2) = 0,0228.

### Les questions

::: exam-question
**Question 1.** La probabilité d'une récession est de 25 %. Une entreprise fait défaut avec une probabilité de 8 % en récession et de 2 % sinon. Elle fait défaut. Quelle est la probabilité que l'économie soit en récession ?

**A.** 57,1 %\
**B.** 80,0 %\
**C.** 3,5 %\
**D.** 25,0 %
:::

::: exam-question
**Question 2.** Un portefeuille contient 15 prêts indépendants, chacun avec 4 % de probabilité de défaut. Quelle est la probabilité d'avoir au moins deux défauts ?

**A.** 11,9 %\
**B.** 9,9 %\
**C.** 33,9 %\
**D.** 45,8 %
:::

::: exam-question
**Question 3.** Le gain annuel d'une activité suit une loi normale de moyenne 5 millions et d'écart type 4 millions. Quelle est la probabilité d'une perte ?

**A.** 21,2 %\
**B.** 39,4 %\
**C.** 89,4 %\
**D.** 10,6 %
:::

::: exam-question
**Question 4.** Une loi a une kurtosis de 6. Qu'est-ce que cela signifie par rapport à une loi normale de même variance ?

**A.** Une queue de gauche plus longue que celle de droite.\
**B.** Un excès de kurtosis de 3 et des valeurs extrêmes plus rares.\
**C.** Un excès de kurtosis de 6 et des valeurs extrêmes plus fréquentes.\
**D.** Un excès de kurtosis de 3 et des valeurs extrêmes plus fréquentes.
:::

::: exam-question
**Question 5.** Les gains quotidiens sont i.i.d., avec un écart type de 30 000 euros. Quel est l'écart type du gain cumulé sur 16 jours ?

**A.** 480 000 euros\
**B.** 30 000 euros\
**C.** 7 500 euros\
**D.** 120 000 euros
:::

::: exam-question
**Question 6.** Deux actifs ont des variances de 0,04 et 0,09, et une covariance de 0,03. Quelle est leur corrélation ?

**A.** 0,50\
**B.** 8,33\
**C.** 0,75\
**D.** 0,33
:::

::: exam-question
**Question 7.** Pourquoi divise-t-on par n − 1 pour estimer une variance ?

**A.** Pour tenir compte des valeurs manquantes.\
**B.** Pour que l'estimateur ait la plus petite variance.\
**C.** Pour que l'estimateur soit sans biais.\
**D.** Pour que l'échantillon suive une loi normale.
:::

::: exam-question
**Question 8.** Que garantit le théorème central limite ?

**A.** La moyenne de l'échantillon est à peu près normale quand il est grand.\
**B.** La moyenne de l'échantillon est égale à la vraie moyenne.\
**C.** La variance de l'échantillon est nulle quand il est grand.\
**D.** Les données elles-mêmes deviennent normales quand l'échantillon est grand.
:::

::: exam-question
**Question 9.** Sur 64 observations, la moyenne est de 2,1 et l'écart type de 1,6. Quel est l'intervalle de confiance à 95 % de la vraie moyenne (seuil normal) ?

**A.** De 1,77 à 2,43\
**B.** De 1,71 à 2,49\
**C.** De 2,05 à 2,15\
**D.** De −1,04 à 5,24
:::

::: exam-question
**Question 10.** Un test donne une *p-value* de 3 %. Laquelle de ces conclusions est juste ?

**A.** L'hypothèse nulle a 3 % de chances d'être vraie.\
**B.** On rejette l'hypothèse nulle au seuil de 1 %, mais pas au seuil de 5 %.\
**C.** On rejette l'hypothèse nulle au seuil de 5 %, mais pas au seuil de 1 %.\
**D.** L'hypothèse alternative a 97 % de chances d'être vraie.
:::

::: exam-question
**Question 11.** On veut savoir si la variance de deux fonds est la même. Quel test utiliser ?

**A.** Un test de Jarque-Bera.\
**B.** Un test de Student.\
**C.** Un test F.\
**D.** Un test du khi-deux.
:::

::: exam-question
**Question 12.** Un fonds a un écart type de 18 %, l'indice de 12 %, et leur corrélation est de 0,8. On régresse le fonds sur l'indice. Quels sont la pente et le R² ?

**A.** 1,20 et 0,80\
**B.** 1,50 et 0,64\
**C.** 0,53 et 0,64\
**D.** 1,20 et 0,64
:::

::: exam-question
**Question 13.** Une pente est estimée à 1,30, avec une erreur type de 0,12. Au seuil de 5 %, que dire de l'hypothèse selon laquelle la vraie pente vaut 1 ?

**A.** t = 2,50 : on la rejette.\
**B.** t = 10,83 : on la rejette.\
**C.** t = 0,04 : on ne la rejette pas.\
**D.** t = 2,50 : on ne la rejette pas.
:::

::: exam-question
**Question 14.** Un modèle de salaire oublie l'expérience, qui influence le salaire et qui est corrélée à l'âge, présent dans le modèle. Quelle est la conséquence ?

**A.** Le coefficient de l'âge est juste, mais son erreur type est fausse.\
**B.** Le R² du modèle devient négatif.\
**C.** Le coefficient de l'âge est biaisé.\
**D.** Aucune, si l'échantillon est assez grand.
:::

::: exam-question
**Question 15.** Un AR(1) a une constante de 0,9 et un coefficient de 0,85. Quelle est sa moyenne de long terme ?

**A.** 0,77\
**B.** 3,24\
**C.** 1,06\
**D.** 6,00
:::

::: exam-question
**Question 16.** On modélise des ventes trimestrielles avec une constante et des variables muettes. Combien de variables muettes faut-il ?

**A.** 4\
**B.** 3\
**C.** 1\
**D.** 12
:::

::: exam-question
**Question 17.** Un test ADF sur une série de prix ne permet pas de rejeter son hypothèse nulle. Que faire avant de modéliser ?

**A.** Ajouter douze variables muettes mensuelles.\
**B.** Différencier la série.\
**C.** Utiliser la série telle quelle, puisqu'elle est stationnaire.\
**D.** Élever la série au carré pour stabiliser sa moyenne.
:::

::: exam-question
**Question 18.** Un rendement quotidien a une volatilité de 1,5 %. Quelle est la volatilité annuelle, avec 252 jours ouvrés ?

**A.** 5,2 %\
**B.** 28,7 %\
**C.** 23,8 %\
**D.** 378,0 %
:::

::: exam-question
**Question 19.** Un historique de rendements présente des grappes de volatilité. Quelle méthode de rééchantillonnage convient le mieux ?

**A.** Un bootstrap i.i.d.\
**B.** Un bootstrap par blocs.\
**C.** Un tirage uniforme entre 0 et 1.\
**D.** Un tirage sans remise.
:::

::: exam-question
**Question 20.** Un modèle a une erreur très faible sur les données d'entraînement et très forte sur les données de validation. De quoi souffre-t-il ?

**A.** De sous-apprentissage.\
**B.** De surapprentissage.\
**C.** D'une racine unitaire.\
**D.** D'un manque de variables.
:::

### Correction !

::: exam-answer
**Question 1, réponse A** *(Q1)*. On rapporte un seul chemin au total des chemins : 0,25 × 0,08 ÷ (0,25 × 0,08 + 0,75 × 0,02).

**B** : Ce calcul compare 8 % et 2 % sans tenir compte de la probabilité de récession.\
**C** : C'est la probabilité totale de défaut.\
**D** : C'est la probabilité a priori, avant d'apprendre le défaut.
:::

::: exam-answer
**Question 2, réponse A** *(Q3)*. « Au moins deux » est le contraire de « zéro ou un » : 1 − P(0) − P(1), avec P(0) = 0,96¹⁵ et P(1) = 15 × 0,04 × 0,96¹⁴.

**B** : C'est la probabilité d'exactement deux défauts.\
**C** : C'est la probabilité d'exactement un défaut.\
**D** : C'est la probabilité d'au moins un défaut.
:::

::: exam-answer
**Question 3, réponse D** *(Q3)*. Zéro se trouve à (0 − 5) ÷ 4 = −1,25 écart type de la moyenne. La table donne la part située en dessous.

**A** : Le rapport entre moyenne et écart type est inversé.\
**B** : C'est la surface comprise entre 0 et la moyenne.\
**C** : C'est la probabilité d'un gain.
:::

::: exam-answer
**Question 4, réponse D** *(Q3)*. La normale a une kurtosis de 3 ; au-dessus, les queues sont plus épaisses.

**A** : C'est l'asymétrie qui décrit cela.\
**B** : C'est le cas d'une kurtosis inférieure à 3.\
**C** : L'excès se mesure par rapport à 3.
:::

::: exam-answer
**Question 5, réponse D** *(Q4)*. Quand les gains sont indépendants, leurs variances s'additionnent : l'écart type est multiplié par √16, pas par 16.

**A** : Ce calcul multiplie par le nombre de jours : c'est la règle des moyennes et des variances.\
**B** : Le cumul est plus dispersé qu'une seule journée.\
**C** : C'est l'écart type de la moyenne quotidienne, 30 000 ÷ √16.
:::

::: exam-answer
**Question 6, réponse A** *(Q4)*. La corrélation est la covariance divisée par les deux écarts types : 0,03 ÷ (0,2 × 0,3).

**B** : Ce calcul divise par le produit des variances ; une corrélation ne dépasse jamais 1.\
**C** : C'est la pente d'une régression sur le premier actif.\
**D** : C'est la pente d'une régression sur le second actif.
:::

::: exam-answer
**Question 7, réponse C** *(Q5)*. Les écarts sont mesurés par rapport à la moyenne de l'échantillon, trop proche des données.

**A** : Elles se traitent avant le calcul.\
**B** : Diviser par n − 1 l'augmente légèrement.\
**D** : Le diviseur ne change pas la loi des données.
:::

::: exam-answer
**Question 8, réponse A** *(Q5)*. C'est vrai quelle que soit la loi des données, si leur variance est finie.

**B** : Elle s'en approche, sans lui être égale.\
**C** : C'est la variance de la moyenne qui tend vers zéro.\
**D** : Leur loi ne change pas : c'est la moyenne qui devient normale.
:::

::: exam-answer
**Question 9, réponse B** *(Q6)*. L'erreur type vaut 1,6 ÷ √64 = 0,2. On s'écarte de 1,96 fois ce nombre, de chaque côté de 2,1.

**A** : Le seuil 1,645 donne un intervalle à 90 %.\
**C** : Ce calcul divise par n et non par sa racine.\
**D** : Ce calcul oublie la division par la racine du nombre d'observations.
:::

::: exam-answer
**Question 10, réponse C** *(Q6)*. On rejette quand la *p-value* est inférieure au seuil.

**A** : La *p-value* est calculée en supposant cette hypothèse vraie.\
**B** : L'ordre est inversé : 3 % est supérieur à 1 %.\
**D** : Un test ne donne pas la probabilité d'une hypothèse.
:::

::: exam-answer
**Question 11, réponse C** *(Q6)*. La statistique est le rapport des deux variances estimées.

**A** : Il porte sur la normalité d'un échantillon.\
**B** : Il porte sur des moyennes.\
**D** : Il compare une seule variance à une valeur donnée.
:::

::: exam-answer
**Question 12, réponse D** *(Q7)*. La pente est la corrélation multipliée par le rapport des écarts types, 0,8 × 18 ÷ 12. Le R² est le carré de la corrélation, 0,8².

**A** : Le R² est le carré de la corrélation.\
**B** : La pente oublie la corrélation.\
**C** : Le rapport des écarts types est inversé.
:::

::: exam-answer
**Question 13, réponse A** *(Q7)*. On teste l'écart avec 1, et non avec 0 : (1,30 − 1) ÷ 0,12, au-delà du seuil de 1,96.

**B** : Cette statistique teste une pente nulle, pas une pente de 1.\
**C** : On divise par l'erreur type, on ne multiplie pas.\
**D** : La valeur dépasse 1,96 : on doit rejeter.
:::

::: exam-answer
**Question 14, réponse C** *(Q9)*. L'âge récupère une partie de l'effet de la variable omise.

**A** : C'est la conséquence de l'hétéroscédasticité.\
**B** : Une omission réduit le R², sans le rendre négatif.\
**D** : Le biais d'omission ne disparaît pas avec le nombre d'observations.
:::

::: exam-answer
**Question 15, réponse D** *(Q10)*. La moyenne d'un AR(1) est la constante divisée par 1 − φ : 0,9 ÷ (1 − 0,85).

**A** : Ce produit n'a pas de sens ici.\
**B** : La division par 1 − φ² concerne la variance.\
**C** : On divise par 1 − φ, pas par φ.
:::

::: exam-answer
**Question 16, réponse B** *(Q11)*. Avec une constante, le quatrième trimestre sert de référence.

**A** : Leur somme serait égale à la constante : c'est le piège des variables muettes.\
**C** : Une seule variable ne distingue que deux groupes de trimestres.\
**D** : Les données sont trimestrielles, pas mensuelles.
:::

::: exam-answer
**Question 17, réponse B** *(Q11)*. On ne peut pas exclure une racine unitaire ; les variations sont probablement stationnaires.

**A** : Elles traitent la saisonnalité, pas une racine unitaire.\
**C** : L'hypothèse nulle du test est justement la non-stationnarité.\
**D** : Cela ne supprime pas la racine unitaire.
:::

::: exam-answer
**Question 18, réponse C** *(Q12)*. La volatilité grandit avec la racine du temps : 1,5 × √252.

**A** : C'est le passage du mois à l'année.\
**B** : L'énoncé demande des jours ouvrés.\
**D** : On multiplie par la racine du temps, pas par le temps.
:::

::: exam-answer
**Question 19, réponse B** *(Q13)*. Tirer des jours consécutifs conserve la dépendance entre eux.

**A** : Il mélange les jours et détruit les grappes.\
**C** : C'est un ingrédient de Monte-Carlo, pas du bootstrap.\
**D** : Il ne ferait que réordonner l'historique.
:::

::: exam-answer
**Question 20, réponse B** *(Q14)*. Il a appris le bruit propre aux données d'entraînement.

**A** : L'erreur serait forte dans les deux cas.\
**C** : C'est une propriété des séries temporelles.\
**D** : Il en a plutôt trop, ou trop de liberté.
:::

### Votre score

| Bonnes réponses | Ce que cela veut dire |
|-----------------|-----------------------|
| 16 à 20 | Les chiffres ne vous font plus peur. |
| 12 à 15 | Refaites à la main les exemples des chapitres 14 et 15. |
| moins de 12 | Une pause, puis on reprend au chapitre 11. Un chapitre par jour suffit. |
