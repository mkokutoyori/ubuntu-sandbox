## Mesurer le risque de crédit

Au chapitre 3, nous avons distingué la perte **attendue**, qui se met dans le prix, et l'**inattendue**, qui réclame du capital. Il est temps de calculer la seconde.

### Un seul prêt

Un prêt perd LGD × EAD avec une probabilité PD, et rien sinon. C'est une loi de Bernoulli. Si l'on note L la perte en cas de défaut :

$$ EL = PD\times L \qquad \sigma = L\,\sqrt{PD\,(1-PD)} $$

Un prêt de 1 million, PD de 2 %, LGD de 60 % : perte attendue de 12 000 euros, écart type de 600 000 × √(0,02 × 0,98) = **84 000 euros**. L'écart type est **sept** fois plus grand que la moyenne. Le crédit, c'est cela : presque toujours rien, parfois beaucoup.

### Un portefeuille

Mille prêts, est-ce mille fois plus dangereux qu'un seul ? Si les malheurs tombent au hasard, non : une mauvaise année ici, une bonne là, et tout se compense. Mais si les mille emprunteurs travaillent pour la même usine, ils tomberont ensemble. La corrélation ρ des défauts mesure cette différence. Pour *n* prêts identiques :

$$ \sigma_P = \sigma\,\sqrt{n + n(n-1)\,\rho} $$

Mille prêts comme le précédent. En proportion du portefeuille :

- corrélation **nulle** : écart type de **0,27 %** ;
- corrélation de **5 %** : **1,90 %**.

Une toute petite corrélation multiplie le risque par sept. Et ajouter mille prêts n'y changera presque rien : ce risque-là **ne se diversifie pas**.

### Vasicek : un seul coupable, l'économie

Pourquoi des entreprises qui ne se connaissent pas font-elles défaut la même année ? Parce qu'elles vivent dans la même économie. Un restaurant peut fermer à cause de son cuisinier : c'est son affaire à lui. Il peut aussi fermer parce qu'une récession vide toutes les tables de la ville.

Le modèle **à un facteur** (*one-factor Gaussian copula*, **Vasicek**) écrit exactement cela. Chaque entreprise a une « santé », faite de deux morceaux :

$$ U_i = \sqrt{\rho}\,F + \sqrt{1-\rho}\,Z_i $$

- *F* : l'état de l'**économie**, commun à tous ;
- *Z~i~* : la chance **propre** à chacune ;
- ρ : la part de l'économie dans le mélange. À zéro, chacun vit sa vie ; à 1, tous vivent la même.

L'entreprise fait défaut si sa santé tombe trop bas. Où placer la limite ? Là où elle sera franchie avec la bonne probabilité. Pour une PD de 2 %, la table de la loi normale donne −2,054 : deux cas sur cent tombent en dessous. Cette lecture de la table à l'envers se note N^−1^(PD).

**Sachant** *F*, les défauts sont indépendants : c'est l'indépendance conditionnelle du chapitre 11. Il suffit alors d'imaginer une économie **catastrophique**, celle d'une année sur mille, pour obtenir le **pire taux de défaut** (*worst-case default rate*, WCDR) :

$$ WCDR = N\left(\frac{N^{-1}(PD) + \sqrt{\rho}\;N^{-1}(0{,}999)}{\sqrt{1-\rho}}\right) $$

PD de 2 %, corrélation de 15 % : (−2,054 + 0,387 × 3,090) ÷ 0,922 = −0,929, d'où WCDR = **17,6 %**. Une année sur mille, ce n'est plus 2 % des clients qui tombent, mais presque neuf fois plus.

Le **capital** est alors la perte **inattendue** :

$$ \text{capital} = (WCDR - PD)\times LGD \times EAD $$

Pour 1 milliard de prêts avec une LGD de 60 % : (17,6 % − 2 %) × 60 % × 1 000 = **94 millions**. C'est l'esprit de la formule réglementaire dite **IRB** (*internal ratings-based*) de Bâle. Elle choisit 99,9 % sur un an.

::: remember
La perte attendue se paie par la marge ; le capital couvre **ce qui dépasse**. D'où la soustraction de PD.
:::

### Les autres familles

- **« Je n'attends pas le défaut pour perdre. »** Une obligation passe de A à BB : elle est toujours payée, mais ne vaut plus que 91. Le modèle **CreditMetrics** compte aussi ces **changements de note**. Il en simule des milliers, corrélés entre eux.
- **« Regardez ce que l'entreprise possède. »** Ses actifs valent 100, sa dette 70. S'il restait 60 d'actifs, les actionnaires partiraient en laissant les clés. Leurs actions sont donc un ***call*** sur les actifs, dont le prix d'exercice est la dette. C'est l'idée de **Merton**, à la base des modèles **structurels** (*structural models*). La **distance au défaut** compte combien d'écarts types nous séparent de ce point.
- **« Je ne sais pas pourquoi elle tombera, mais le marché sait à quel rythme. »** Dans les modèles **à intensité** (*reduced-form models*), le défaut est une surprise qui arrive au rythme λ. On le lit dans l'écart de crédit. Si un prêt rapporte 1,8 % de plus que l'État, et que l'on perd 60 % en cas de défaut, il faut environ 3 défauts pour 100 prêts par an pour manger ce supplément. À peu près :

$$ \lambda \approx \frac{\text{écart de crédit}}{1 - \text{taux de recouvrement}} $$

Écart de 180 points de base, recouvrement de 40 % : λ ≈ 1,8 ÷ 0,6 = **3,0 %** par an.

Ces probabilités tirées des **prix** sont dites **risque-neutre**. Elles sont **plus élevées** que celles observées dans l'histoire, car le marché exige aussi une prime pour prendre ce risque.

### Répartir le risque

Un portefeuille réclame 100 de capital. Combien revient à **chaque** prêt ? Les parts doivent faire 100, ni plus ni moins. Voici le raisonnement d'**Euler** : on augmente un prêt de 1 % et l'on regarde de combien monte le risque total. Un prêt qui ressemble à tous les autres le fait monter beaucoup ; un prêt très différent, presque pas. On multiplie cet effet par la taille du prêt, et l'on obtient sa **contribution au risque**. La somme des contributions redonne exactement le total, et chacune est inférieure ou égale au risque du prêt pris seul.

Les limites de ces modèles : les PD changent avec le cycle, la LGD **monte** quand les défauts montent (les garanties ne valent plus rien quand tout le monde vend), et les corrélations se mesurent très mal.

### Euler, avec deux prêts

Deux prêts ont des écarts types de pertes de 3 et 4 millions, et une corrélation de 0,2.

Risque total : √(9 + 16 + 2 × 0,2 × 3 × 4) = **5,46**. La contribution de chacun est sa covariance avec le **total**, divisée par le risque total :

- prêt 1 : (9 + 2,4) ÷ 5,46 = **2,09** ;
- prêt 2 : (16 + 2,4) ÷ 5,46 = **3,37**.

La somme redonne 5,46 : rien ne se perd. Et chaque contribution est plus petite que le risque du prêt pris seul (3 et 4). La différence est ce que la diversification a offert à chacun. On répartit ensuite le capital dans les mêmes proportions : 38 % et 62 %.

### Merton, en une image

Une entreprise possède des actifs de 100 et doit rembourser 70 dans un an. Ses actionnaires peuvent soit payer 70 et garder le reste, soit s'en aller. Ils ont exactement un *call* de prix d'exercice 70.

Volatilité des actifs de 20 %, croissance attendue de 5 % :

$$ \text{distance au défaut} = \frac{\ln(V/D) + (\mu - \sigma^2/2)\,T}{\sigma\sqrt{T}} $$

Ici, (0,3567 + 0,03) ÷ 0,2 = **1,93** écarts types. La probabilité de défaut serait de N(−1,93) = **2,66 %**. Et si la dette passe à 90 ? La distance tombe à 0,68, et la probabilité monte à 25 %.

::: question
Et les banquiers, alors ? Que possèdent-ils ?
:::

Une dette sans risque, **moins** un *put* : si l'entreprise vaut moins que sa dette, ils encaissent la perte. Actionnaires et créanciers n'ont donc pas les mêmes goûts. Les premiers aiment la volatilité, puisqu'ils détiennent une option. Les seconds la détestent, puisqu'ils en ont vendu une. Toute l'histoire des conflits entre actionnaires et créanciers est dans cette phrase.

### Quand l'exposition est un mouvement

Pour un prêt, l'EAD est connue. Pour une **ligne de crédit**, le client en difficulté tire tout ce qui reste juste avant de tomber : on ajoute à l'encours une part de la ligne inutilisée. 6 millions tirés sur 10, et 70 % du reste attendu avant un défaut : EAD = 6 + 0,7 × 4 = **8,8 millions**. Pour un **dérivé**, l'exposition change chaque jour, et peut même s'inverser.

### À l'examen

::: exam-question
**Question 1.** Un prêt de 3 millions a une PD de 4 % et une LGD de 45 %. Quel est l'écart type de la perte ?

**A.** 587 878 euros\
**B.** 51 840 euros\
**C.** 264 545 euros\
**D.** 54 000 euros
:::

::: exam-question
**Question 2.** L'écart de crédit d'une entreprise est de 240 points de base et le taux de recouvrement supposé de 60 %. Quelle est son intensité de défaut approximative ?

**A.** 2,4 % par an\
**B.** 6,0 % par an\
**C.** 4,0 % par an\
**D.** 1,0 % par an
:::

::: exam-question
**Question 3.** Deux expositions ont des écarts types de 6 et 8, et une corrélation nulle. Quelle est la contribution de la seconde au risque total ?

**A.** 4,0\
**B.** 8,0\
**C.** 5,0\
**D.** 6,4
:::

::: exam-question
**Question 4.** Une ligne de crédit de 20 millions est tirée à 12. On estime que 60 % du solde disponible serait tiré avant un défaut. La PD est de 2 % et la LGD de 50 %. Quelle est la perte attendue ?

**A.** 168 000\
**B.** 336 000\
**C.** 120 000\
**D.** 200 000
:::

::: exam-answer
**Question 1, réponse C** *(V6)*. La perte possible, 3 000 000 × 45 %, multipliée par l'écart type d'un défaut, √(0,04 × 0,96).

**A** : Ce calcul oublie la perte en cas de défaut.\
**B** : Il manque la racine carrée.\
**D** : C'est la perte attendue.
:::

::: exam-answer
**Question 2, réponse B** *(V6)*. Le supplément de taux paie les pertes : on le divise par la part perdue à chaque défaut, 2,4 % ÷ (1 − 0,60).

**A** : Ce calcul suppose un recouvrement nul.\
**C** : Ce calcul divise par le recouvrement au lieu de la perte.\
**D** : On divise par la perte en cas de défaut, on ne multiplie pas.
:::

::: exam-answer
**Question 3, réponse D** *(V6)*. La contribution est la covariance avec le total, ici 8² puisque la corrélation est nulle, divisée par le risque total √(36 + 64) = 10.

**A** : C'est ce qu'elle ajoute à un portefeuille qui contient déjà la première : 10 − 6.\
**B** : C'est son risque pris seul, avant diversification.\
**C** : Le risque total de 10 ne se partage pas en deux parts égales.
:::

::: exam-answer
**Question 4, réponse A** *(V6)*. On compte d'abord ce qui sera tiré : 12 + 0,6 × 8 = 16,8 millions. Puis 16,8 × 2 % × 50 %.

**B** : Il manque la perte en cas de défaut.\
**C** : Ce calcul oublie ce que le client tirera avant le défaut.\
**D** : Tout le disponible n'est pas supposé tiré.
:::

::: summary
- Un prêt : σ = L√(PD(1 − PD)). Portefeuille : √(n + n(n − 1)ρ). La **corrélation** ne se diversifie pas.
- **Vasicek** : un facteur commun ; sachant ce facteur, les défauts sont indépendants.
- **Capital = (WCDR − PD) × LGD × EAD**, à 99,9 % sur un an.
- **CreditMetrics** : aussi les changements de note. **Merton** : les actions sont un *call* sur les actifs.
- λ ≈ écart ÷ (1 − recouvrement) ; probabilités risque-neutre > historiques.
- **Euler** : contribution = covariance avec le total ÷ risque total ; la somme redonne le total.
- Ligne de crédit : EAD = tiré + part du **non tiré**.
:::
