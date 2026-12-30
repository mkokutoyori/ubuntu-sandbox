## TP : l'évaluation et les modèles

Trente questions, **72 minutes**. Le TP le plus calculatoire du livre. Écrivez vos données avant de toucher la calculatrice : S, K, r, σ, T. Dix secondes d'écriture évitent dix minutes de panique.

Taux continus sauf indication contraire. Seuils utiles : 1,645 (95 %), 1,96 (97,5 %) et 2,326 (99 %).

### Les questions

::: exam-question
**Question 1.** Un portefeuille a un gain annuel normal, de moyenne 4 millions et d'écart type 10 millions. Quelle est sa VaR 99 % à un an ?

**A.** 27,26 millions\
**B.** 23,26 millions\
**C.** 12,45 millions\
**D.** 19,26 millions
:::

::: exam-question
**Question 2.** La VaR 95 % à un jour est de 2 millions, sous l'hypothèse de rendements normaux de moyenne nulle. Quelle est la VaR 99 % à 5 jours ?

**A.** 14,14 millions\
**B.** 4,47 millions\
**C.** 6,32 millions\
**D.** 3,16 millions
:::

::: exam-question
**Question 3.** Une simulation historique sur 200 jours donne, comme pires pertes : 58, 51, 47, 44, 40, 39, 37, 36, 34, 33, 31… Quelle est la VaR 95 %, prise comme la dixième pire perte, et l'ES, moyenne des pertes qui la dépassent ?

**A.** 33 et 42,9\
**B.** 58 et 58,0\
**C.** 33 et 33,0\
**D.** 40 et 50,0
:::

::: exam-question
**Question 4.** Un portefeuille contient beaucoup d'options proches de la monnaie. Quelle méthode de VaR est la moins adaptée ?

**A.** La simulation historique avec réévaluation complète.\
**B.** La méthode delta-gamma.\
**C.** La méthode delta-normale.\
**D.** La simulation de Monte-Carlo avec réévaluation complète.
:::

::: exam-question
**Question 5.** Un modèle GARCH(1,1) a pour paramètres ω = 0,000002, α = 0,06, β = 0,92. Hier, la volatilité était de 2 % et le rendement de −3 %. Quelle est la nouvelle volatilité ?

**A.** 1,92 %\
**B.** 1,00 %\
**C.** 2,06 %\
**D.** 2,92 %
:::

::: exam-question
**Question 6.** Quelle est la différence essentielle entre un modèle EWMA et un GARCH(1,1) ?

**A.** L'EWMA suppose une volatilité constante.\
**B.** Le GARCH ignore le rendement de la veille.\
**C.** Le GARCH prévoit un retour vers une variance de long terme.\
**D.** L'EWMA donne plus de poids aux données anciennes.
:::

::: exam-question
**Question 7.** Une entreprise a une intensité de défaut constante de 2,5 % par an. Quelle est la probabilité qu'elle survive quatre ans ?

**A.** 9,5 %\
**B.** 97,5 %\
**C.** 90,0 %\
**D.** 90,5 %
:::

::: exam-question
**Question 8.** Une agence note une entreprise à travers le cycle économique. Que faut-il en attendre ?

**A.** Des notes qui changent souvent avec la conjoncture.\
**B.** Des notes identiques à celles déduites des écarts de CDS.\
**C.** Des notes stables, mais lentes à réagir.\
**D.** Des notes réservées aux émetteurs souverains.
:::

::: exam-question
**Question 9.** Deux États émettent des obligations à dix ans, l'un en dollars, l'autre dans sa monnaie locale. Leurs rendements diffèrent de 5 %. Que mesure cet écart ?

**A.** Un mélange de risque de crédit, d'inflation et de change.\
**B.** Le seul risque de défaut du second État.\
**C.** Le seul risque de liquidité du second marché.\
**D.** La probabilité que le second État fasse défaut.
:::

::: exam-question
**Question 10.** Un portefeuille de 100 prêts identiques a un écart type individuel de 80 000 euros et une corrélation des pertes de 0,04. Quel est l'écart type du portefeuille ?

**A.** 160 000 euros\
**B.** 8 000 000 euros\
**C.** 1 781 685 euros\
**D.** 800 000 euros
:::

::: exam-question
**Question 11.** Dans le modèle à un facteur, le pire taux de défaut à 99,9 % est de 14 %, la PD de 1,5 %, la LGD de 40 % et l'exposition de 500 millions. Quel est le capital requis ?

**A.** 3,0 millions\
**B.** 25,0 millions\
**C.** 62,5 millions\
**D.** 28,0 millions
:::

::: exam-question
**Question 12.** Selon le modèle de Merton, à quoi ressemble la position des actionnaires d'une entreprise endettée ?

**A.** À un *call* vendu sur la dette de l'entreprise.\
**B.** À une obligation sans risque du même montant.\
**C.** À un *put* acheté sur les actifs de l'entreprise.\
**D.** À un *call* acheté sur les actifs de l'entreprise.
:::

::: exam-question
**Question 13.** Une banque modélise ses pertes opérationnelles par une fréquence et une gravité. Quel choix est le plus habituel ?

**A.** Uniforme pour la fréquence, binomiale pour la gravité.\
**B.** Normale pour la fréquence, normale pour la gravité.\
**C.** Lognormale pour la fréquence, Poisson pour la gravité.\
**D.** Poisson pour la fréquence, lognormale pour la gravité.
:::

::: exam-question
**Question 14.** Lequel de ces événements n'entre pas dans la définition du risque opérationnel de Bâle ?

**A.** Un procès perdu face à un client.\
**B.** Une erreur de saisie d'un ordre de bourse.\
**C.** Un incendie dans un centre informatique.\
**D.** Un investissement stratégique qui échoue.
:::

::: exam-question
**Question 15.** Quelle affirmation sur les tests de résistance est exacte ?

**A.** Ils doivent être conçus sans l'intervention du Conseil.\
**B.** Ils complètent la VaR en explorant des scénarios absents de l'historique.\
**C.** Ils portent toujours sur un horizon d'une seule journée.\
**D.** Ils remplacent la VaR, car ils donnent une probabilité plus précise.
:::

::: exam-question
**Question 16.** Une obligation à un an verse 104 à l'échéance et vaut 100,50. Une autre, à deux ans, verse 5 puis 105 et vaut 102. Quel est le facteur d'actualisation à deux ans ?

**A.** 0,9254\
**B.** 0,9714\
**C.** 0,9663\
**D.** 0,9273
:::

::: exam-question
**Question 17.** Un taux de 7 % composé deux fois par an équivaut à quel taux annuel effectif ?

**A.** 7,251 %\
**B.** 7,000 %\
**C.** 7,122 %\
**D.** 6,880 %
:::

::: exam-question
**Question 18.** Un investisseur achète une obligation à 98, reçoit un coupon de 4,50 et la revend 96,80 un an plus tard. L'achat a été financé à 2,5 %. Quel est son rendement net ?

**A.** −1,22 %\
**B.** 0,87 %\
**C.** 3,37 %\
**D.** 2,09 %
:::

::: exam-question
**Question 19.** Quelle hypothèse est nécessaire pour gagner exactement le rendement à l'échéance d'une obligation à coupons ?

**A.** Les coupons sont replacés à ce même taux, et le titre est conservé.\
**B.** Les taux du marché montent régulièrement jusqu'à l'échéance.\
**C.** Le titre est revendu avant l'échéance à son prix d'achat.\
**D.** Les coupons sont dépensés dès leur réception.
:::

::: exam-question
**Question 20.** Une obligation a une duration de Macaulay de 6,3 ans et un rendement de 5 %, composé deux fois par an. Quelle est sa duration modifiée ?

**A.** 6,00\
**B.** 6,15\
**C.** 6,46\
**D.** 6,30
:::

::: exam-question
**Question 21.** Une position a une DV01 de 24 000 euros. Un contrat à terme a une DV01 de 75 euros. La position perd quand les taux montent. Comment la couvrir ?

**A.** Vendre 320 contrats.\
**B.** Acheter 320 contrats.\
**C.** Vendre 32 contrats.\
**D.** Acheter 1 800 000 contrats.
:::

::: exam-question
**Question 22.** Un gérant peut choisir entre un *bullet* à 10 ans et un *barbell* de 2 et 30 ans, de même valeur et de même duration. Les taux font un grand mouvement parallèle. Quel portefeuille s'en sort le mieux ?

**A.** Le *barbell*, dans les deux sens.\
**B.** Aucun : leurs résultats sont identiques.\
**C.** Le *barbell* si les taux baissent, le *bullet* s'ils montent.\
**D.** Le *bullet*, dans les deux sens.
:::

::: exam-question
**Question 23.** Une analyse en composantes principales des taux donne trois facteurs. Lequel explique le plus de variance ?

**A.** La pente : les taux courts et longs s'écartent.\
**B.** Aucun : les trois ont le même poids par construction.\
**C.** La courbure : le milieu bouge contre les extrémités.\
**D.** Le niveau : tous les taux bougent dans le même sens.
:::

::: exam-question
**Question 24.** Un arbre à une étape d'un an, avec une volatilité de 20 % et un taux de 5 %, utilise u = e^σ√Δt^ et d = 1/u. Quelle est la probabilité risque-neutre de hausse ?

**A.** 0,5000\
**B.** 0,5775\
**C.** 0,4502\
**D.** 0,4225
:::

::: exam-question
**Question 25.** Dans un arbre à une étape, un *call* vaudra 12 si l'action monte à 112 et 0 si elle baisse à 92. Combien d'actions faut-il acheter pour couvrir un *call* vendu ?

**A.** 1,00\
**B.** 0,60\
**C.** 1,67\
**D.** 0,11
:::

::: exam-question
**Question 26.** S = 100, K = 100, taux 5 %, volatilité 20 %, un an, sans dividende. On donne N(0,35) = 0,6368 et N(0,15) = 0,5596. Quel est le prix du *call* européen ?

**A.** 7,72\
**B.** 10,45\
**C.** 5,57\
**D.** 3,11
:::

::: exam-question
**Question 27.** Une entreprise a 5 millions d'actions et émet 500 000 warrants. Un *call* ordinaire de mêmes caractéristiques vaut 8,80. Que vaut un warrant ?

**A.** 9,68\
**B.** 7,92\
**C.** 8,80\
**D.** 8,00
:::

::: exam-question
**Question 28.** La volatilité implicite d'une option passe de 22 % à 30 %, sans que l'action bouge. Que s'est-il passé ?

**A.** Le prix de l'option a augmenté.\
**B.** Le prix d'exercice de l'option a été relevé.\
**C.** L'échéance de l'option s'est éloignée.\
**D.** L'action a été plus volatile dans le passé.
:::

::: exam-question
**Question 29.** Un portefeuille delta neutre a un gamma de −6 000. Une option négociable a un gamma de 1,5 et un delta de 0,55. Comment le rendre neutre en gamma et en delta ?

**A.** Acheter 4 000 options, sans toucher aux actions.\
**B.** Acheter 4 000 options et vendre 2 200 actions.\
**C.** Acheter 4 000 options et acheter 2 200 actions.\
**D.** Vendre 4 000 options et acheter 2 200 actions.
:::

::: exam-question
**Question 30.** Quelle option a le gamma le plus élevé ?

**A.** Une option à la monnaie, à une semaine de l'échéance.\
**B.** Une option très dans la monnaie, à deux ans de l'échéance.\
**C.** Une option à la monnaie, à deux ans de l'échéance.\
**D.** Une option très en dehors, à une semaine de l'échéance.
:::

### Correction !

::: exam-answer
**Question 1, réponse D** *(V1)*. On compte 2,326 écarts types de perte, puis on retire le gain moyen : 2,326 × 10 − 4.

**A** : Un gain moyen réduit la perte possible.\
**B** : Ce calcul oublie le gain moyen, important sur un an.\
**C** : 1,645 est le seuil de la VaR à 95 %, et l'on demande 99 %.
:::

::: exam-answer
**Question 2, réponse C** *(V1)*. On change le niveau par le rapport des seuils, puis l'horizon par la racine du temps : 2 × (2,326 ÷ 1,645) × √5.

**A** : L'horizon intervient par sa racine carrée.\
**B** : Ce calcul oublie de changer le niveau de confiance.\
**D** : Le rapport des seuils est inversé.
:::

::: exam-answer
**Question 3, réponse A** *(V2)*. L'ES est la moyenne des neuf pertes supérieures à 33.

**B** : La pire perte n'est pas la VaR à 95 %.\
**C** : L'ES regarde au-delà de la VaR : elle est plus grande.\
**D** : C'est le résultat pour la cinquième pire perte, soit 97,5 %.
:::

::: exam-answer
**Question 4, réponse C** *(V2)*. Elle suppose une relation linéaire et ignore la courbure des options.

**A** : Elle recalcule le prix des options dans chaque scénario.\
**B** : Elle tient compte de la courbure, au moins en partie.\
**D** : Elle traite bien les produits non linéaires.
:::

::: exam-answer
**Question 5, réponse C** *(V3)*. La constante, plus α fois le rendement au carré, plus β fois la variance d'hier : √(0,000002 + 0,06 × 0,0009 + 0,92 × 0,0004).

**A** : Ce calcul oublie le rendement d'hier et la constante.\
**B** : C'est la volatilité de long terme.\
**D** : Les poids α et β sont inversés.
:::

::: exam-answer
**Question 6, réponse C** *(V3)*. L'EWMA correspond à une persistance de 1, sans variance d'équilibre.

**A** : Elle la met à jour chaque jour.\
**B** : Il l'utilise, avec le poids α.\
**D** : Ses poids décroissent avec l'ancienneté.
:::

::: exam-answer
**Question 7, réponse D** *(V4)*. La probabilité de survie est e^−λt^, ici e^−0,025×4^.

**A** : C'est la probabilité de défaut avant quatre ans.\
**B** : C'est à peu près la survie à un an.\
**C** : Une soustraction simple ignore la composition.
:::

::: exam-answer
**Question 8, réponse C** *(V4)*. Elle cherche à ne pas suivre chaque variation de la conjoncture.

**A** : C'est le cas d'une notation *point-in-time*.\
**B** : Les CDS réagissent immédiatement aux nouvelles.\
**D** : La méthode s'applique à tous les émetteurs.
:::

::: exam-answer
**Question 9, réponse A** *(V5)*. Dans deux monnaies différentes, l'écart ne se résume pas au crédit.

**B** : Il faudrait comparer deux dettes dans la même monnaie.\
**C** : La liquidité peut y contribuer, parmi d'autres causes.\
**D** : Un écart de taux n'est pas une probabilité.
:::

::: exam-answer
**Question 10, réponse C** *(V6)*. On compte les 100 variances et les 100 × 99 covariances : 80 000 × √(100 + 100 × 99 × 0,04).

**A** : Ce calcul oublie les variances individuelles et le nombre de paires.\
**B** : Ce calcul suppose une corrélation de 1.\
**D** : Ce calcul suppose des pertes indépendantes.
:::

::: exam-answer
**Question 11, réponse B** *(V6)*. Le capital couvre ce qui dépasse la perte attendue : (14 % − 1,5 %) × 40 % × 500.

**A** : C'est la perte attendue.\
**C** : Ce calcul oublie la perte en cas de défaut.\
**D** : Le capital ne couvre que ce qui dépasse la perte attendue.
:::

::: exam-answer
**Question 12, réponse D** *(V6)*. Ils touchent ce qui dépasse la dette, et rien si les actifs valent moins.

**A** : Leur perte est limitée à leur mise, contrairement à un vendeur d'option.\
**B** : Leur gain dépend de la valeur des actifs.\
**C** : Ils gagnent quand les actifs montent, pas quand ils baissent.
:::

::: exam-answer
**Question 13, réponse D** *(V7)*. L'une compte des événements rares, l'autre a une longue queue à droite.

**A** : Aucune des deux ne correspond aux données observées.\
**B** : La loi normale autorise des valeurs négatives.\
**C** : Un nombre d'événements est entier, une taille de perte ne l'est pas.
:::

::: exam-answer
**Question 14, réponse D** *(V7)*. Le risque stratégique est exclu, comme le risque de réputation.

**A** : Le risque juridique est inclus.\
**B** : C'est un défaut d'exécution, au cœur de la définition.\
**C** : Les événements extérieurs et dommages aux actifs sont inclus.
:::

::: exam-answer
**Question 15, réponse B** *(V8)*. Ils peuvent imaginer des événements jamais observés.

**A** : Le Conseil et la direction doivent au contraire les examiner.\
**C** : Leur horizon est souvent de plusieurs trimestres.\
**D** : Leurs scénarios ont rarement une probabilité.
:::

::: exam-answer
**Question 16, réponse A** *(V9)*. La première obligation donne d(1) = 100,5 ÷ 104 = 0,9663. On retire alors la valeur du premier coupon de la seconde : (102 − 5 × d(1)) ÷ 105.

**B** : Ce calcul oublie le coupon de la première année.\
**C** : C'est le facteur à un an, tiré de la première obligation.\
**D** : Ce calcul place tous les flux à la deuxième année.
:::

::: exam-answer
**Question 17, réponse C** *(V10)*. Deux semestres à 3,5 %, le second calculé sur le premier : 1,035² − 1.

**A** : Ce calcul suppose que les 7 % sont continus.\
**B** : La capitalisation intermédiaire rapporte un peu plus.\
**D** : C'est le taux continu équivalent.
:::

::: exam-answer
**Question 18, réponse B** *(V11)*. (96,80 + 4,50) ÷ 98 − 1 = 3,37 %, moins le coût du financement.

**A** : Ce calcul oublie le coupon et le financement.\
**C** : C'est le rendement brut.\
**D** : Ce calcul oublie la baisse du prix.
:::

::: exam-answer
**Question 19, réponse A** *(V11)*. Sinon, le rendement réalisé sera différent.

**B** : Les coupons seraient replacés à des taux différents.\
**C** : Le rendement réalisé dépendrait de la date et du prix.\
**D** : Il manquerait les intérêts sur les coupons.
:::

::: exam-answer
**Question 20, réponse B** *(V12)*. On divise la duration de Macaulay par 1 plus le taux d'une période : 6,3 ÷ (1 + 0,05/2).

**A** : Le taux par période est de 2,5 %.\
**C** : On divise, on ne multiplie pas.\
**D** : Les deux ne sont égales qu'en composition continue.
:::

::: exam-answer
**Question 21, réponse A** *(V12)*. 24 000 ÷ 75 ; le vendeur d'un futures sur obligation gagne quand les taux montent.

**B** : Cela doublerait l'exposition aux taux.\
**C** : Une erreur de facteur dix : 32 contrats ne couvrent que 2 400 euros.\
**D** : On divise les deux DV01, on ne les multiplie pas.
:::

::: exam-answer
**Question 22, réponse A** *(V12)*. À duration égale, il a plus de convexité.

**B** : C'est vrai seulement pour un mouvement minuscule.\
**C** : La convexité aide dans les deux sens.\
**D** : Sa convexité est plus faible.
:::

::: exam-answer
**Question 23, réponse D** *(V13)*. C'est de loin le mouvement le plus fréquent.

**A** : C'est le deuxième facteur.\
**B** : Les composantes sont classées par part de variance décroissante.\
**C** : C'est le troisième facteur.
:::

::: exam-answer
**Question 24, réponse B** *(V14)*. La volatilité donne u = 1,2214 et d = 0,8187. Puis p = (e^0,05^ − d) ÷ (u − d).

**A** : La probabilité risque-neutre dépend du taux et de la volatilité.\
**C** : Ce calcul suppose un taux nul, comme pour un futures.\
**D** : C'est la probabilité de baisse.
:::

::: exam-answer
**Question 25, réponse B** *(V14)*. Le delta compare l'écart des gains de l'option à celui des prix de l'action : (12 − 0) ÷ (112 − 92).

**A** : Une action entière dépasserait la sensibilité de l'option.\
**C** : Le rapport est inversé.\
**D** : On divise par l'écart entre les deux prix.
:::

::: exam-answer
**Question 26, réponse B** *(V15)*. Avec d~1~ = 0,35 et d~2~ = 0,15 : ce que l'on reçoit, 100 N(d~1~), moins ce que l'on paie, 100 e^−0,05^ N(d~2~).

**A** : Ce calcul oublie d'actualiser le prix d'exercice.\
**C** : C'est le prix du *put*.\
**D** : Ce calcul utilise N(d~1~) deux fois.
:::

::: exam-answer
**Question 27, réponse D** *(V15)*. 8,80 × 5 ÷ (5 + 0,5) : l'exercice dilue les actions.

**A** : La dilution réduit la valeur.\
**B** : Le facteur est N ÷ (N + M), pas 1 − M ÷ N.\
**C** : Ce calcul oublie la dilution.
:::

::: exam-answer
**Question 28, réponse A** *(V15)*. La volatilité implicite est déduite du prix : elles montent ensemble.

**B** : Il est fixé par le contrat.\
**C** : Elle ne peut que se rapprocher.\
**D** : La volatilité implicite regarde l'avenir, pas l'historique.
:::

::: exam-answer
**Question 29, réponse B** *(V16)*. 6 000 ÷ 1,5 ; elles apportent un delta de 4 000 × 0,55, que l'on annule.

**A** : Le portefeuille n'est plus neutre en delta.\
**C** : Les options apportent un delta positif : il faut vendre des actions.\
**D** : Le gamma serait encore plus négatif.
:::

::: exam-answer
**Question 30, réponse A** *(V16)*. Le delta peut y passer presque d'un coup de 0 à 1.

**B** : Son delta reste proche de 1.\
**C** : Son delta change lentement ; c'est son vega qui est élevé.\
**D** : Son delta reste proche de zéro.
:::

### Votre score

| Bonnes réponses | Ce que cela veut dire |
|-----------------|-----------------------|
| 25 à 30 | Prenez une journée de repos. C'est un ordre. |
| 19 à 24 | Solide. Refaites les calculs manqués sans regarder la correction. |
| moins de 19 | Reprenez les chapitres 31, 37 et 39, crayon en main. |
