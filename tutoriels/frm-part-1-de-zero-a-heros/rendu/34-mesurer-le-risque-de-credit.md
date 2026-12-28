## Mesurer le risque de crédit

Au chapitre 3, nous avons distingué la perte **attendue**, qui se met dans le prix, et l'**inattendue**, qui réclame du capital. Il est temps de calculer la seconde.

### Un seul prêt

Un prêt perd LGD × EAD avec une probabilité PD, et rien sinon. C'est une loi de Bernoulli. Si l'on note L la perte en cas de défaut :

$$ EL = PD\times L \qquad \sigma = L\,\sqrt{PD\,(1-PD)} $$

Un prêt de 1 million, PD de 2 %, LGD de 60 % : perte attendue de 12 000 euros, écart type de 600 000 × √(0,02 × 0,98) = **84 000 euros**. L'écart type est **sept** fois plus grand que la moyenne. Le crédit, c'est cela : presque toujours rien, parfois beaucoup.

### Un portefeuille

Pour *n* prêts identiques, dont les défauts ont une corrélation ρ :

$$ \sigma_P = \sigma\,\sqrt{n + n(n-1)\,\rho} $$

Mille prêts comme le précédent. En proportion du portefeuille :

- corrélation **nulle** : écart type de **0,27 %** ;
- corrélation de **5 %** : **1,90 %**.

Une toute petite corrélation multiplie le risque par sept. Et ajouter mille prêts n'y changera presque rien : ce risque-là **ne se diversifie pas**.

### Vasicek : un seul coupable, l'économie

Comment modéliser cette dépendance ? Le modèle **à un facteur** (*one-factor Gaussian copula*, **Vasicek**) imagine que chaque entreprise a une « santé » :

$$ U_i = \sqrt{\rho}\,F + \sqrt{1-\rho}\,Z_i $$

- *F* : l'état de l'**économie**, commun à tous ;
- *Z~i~* : la chance **propre** à chacune ;
- l'entreprise fait défaut si sa santé tombe sous N^−1^(PD).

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

- **CreditMetrics** : ne compte pas seulement les défauts, mais aussi les **changements de note**, qui font baisser les prix. On simule des transitions corrélées.
- **Merton** (modèles **structurels**) : les actions d'une entreprise sont un ***call*** sur ses actifs, dont le prix d'exercice est la dette. Si les actifs valent moins que la dette, les actionnaires partent. La **distance au défaut** compte combien d'écarts types nous séparent de ce point.
- Modèles **à intensité** (*reduced-form*) : le défaut est une surprise qui arrive au rythme λ, déduit des écarts de crédit. À peu près :

$$ \lambda \approx \frac{\text{écart de crédit}}{1 - \text{taux de recouvrement}} $$

Écart de 180 points de base, recouvrement de 40 % : λ ≈ 1,8 ÷ 0,6 = **3,0 %** par an.

Ces probabilités tirées des **prix** sont dites **risque-neutre**. Elles sont **plus élevées** que celles observées dans l'histoire, car le marché exige aussi une prime pour prendre ce risque.

### Répartir le risque

Combien de capital revient à **chaque** prêt ? La règle d'**Euler** : on mesure de combien le risque total augmente quand on augmente un peu la position, puis on multiplie par sa taille. La somme des contributions redonne exactement le total. On parle de **contribution au risque**, et elle est toujours inférieure ou égale au risque de la position prise seule.

Les limites de ces modèles : les PD changent avec le cycle, la LGD **monte** quand les défauts montent (les garanties ne valent plus rien quand tout le monde vend), et les corrélations se mesurent très mal.

### À l'examen

::: exam-question
**Question 1.** Un prêt de 3 millions a une PD de 4 % et une LGD de 45 %. Quel est l'écart type de la perte ?

**A.** 264 545 euros\
**B.** 51 840 euros\
**C.** 587 878 euros\
**D.** 54 000 euros
:::

::: exam-question
**Question 2.** L'écart de crédit d'une entreprise est de 240 points de base et le taux de recouvrement supposé de 60 %. Quelle est son intensité de défaut approximative ?

**A.** 2,4 % par an\
**B.** 1,0 % par an\
**C.** 4,0 % par an\
**D.** 6,0 % par an
:::

::: exam-answer
**Question 1, réponse A** *(V6)*. 3 000 000 × 45 % × √(0,04 × 0,96).

**B** : Il manque la racine carrée.\
**C** : Ce calcul oublie la perte en cas de défaut.\
**D** : C'est la perte attendue.
:::

::: exam-answer
**Question 2, réponse D** *(V6)*. 2,4 % ÷ (1 − 0,60).

**A** : Ce calcul suppose un recouvrement nul.\
**B** : On divise par la perte en cas de défaut, on ne multiplie pas.\
**C** : Ce calcul divise par le recouvrement au lieu de la perte.
:::

::: summary
- Un prêt : σ = L√(PD(1 − PD)). Portefeuille : √(n + n(n − 1)ρ). La **corrélation** ne se diversifie pas.
- **Vasicek** : un facteur commun ; sachant ce facteur, les défauts sont indépendants.
- **Capital = (WCDR − PD) × LGD × EAD**, à 99,9 % sur un an.
- **CreditMetrics** : aussi les changements de note. **Merton** : les actions sont un *call* sur les actifs.
- λ ≈ écart ÷ (1 − recouvrement) ; probabilités risque-neutre > historiques.
:::
