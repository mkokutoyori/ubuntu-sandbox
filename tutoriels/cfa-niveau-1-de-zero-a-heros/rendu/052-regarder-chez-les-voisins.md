## Regarder chez les voisins

Vous voulez estimer un appartement. Vous regardez le prix au mètre carré dans l'immeuble d'à côté. Avec une entreprise, on fait pareil ; le « mètre carré » s'appelle un **bénéfice**, un **chiffre d'affaires** ou un **EBITDA**.

### Les multiples de prix

| Multiple | Calcul | Quand ? | Limite |
|----------|--------|---------|--------|
| **P/E** (PER) | prix ÷ bénéfice par action | le plus courant | inutile si le bénéfice est négatif ou très volatil |
| **P/B** | prix ÷ valeur comptable par action | banques, assurances | ignore les incorporels internes |
| **P/S** | prix ÷ ventes par action | jeunes entreprises en perte | ignore les coûts |
| **P/CF** | prix ÷ flux par action | bénéfice douteux | plusieurs définitions du flux |

Merisier : P/E = 24 ÷ 1,50 = **16,0** ; P/B = 24 ÷ 6,90 = **3,48** ; P/S = 24 ÷ 20 = **1,20** ; P/CF = 24 ÷ 2,10 = **11,4**.

### Les multiples de valeur d'entreprise

Comme l'EV appartient à **tous** les financeurs, on la divise par un résultat qui leur revient à tous : EBITDA, EBIT ou ventes. Jamais par le résultat net.

**EV/EBITDA** = 310 ÷ 35 = **8,9**.

::: remember
Haut et bas de la fraction doivent parler des mêmes personnes. **Prix ↔ bénéfice net** (actionnaires). **EV ↔ EBITDA** (tous). Avantages de l'EV/EBITDA : il compare des entreprises d'endettements différents, et il reste souvent positif quand le bénéfice est négatif.
:::

### Passé, présent, futur

- **historique** (*trailing*) : bénéfice des douze derniers mois. Un fait, mais périmé.
- **prévisionnel** (*forward*, *leading*) : bénéfice des douze prochains. Pertinent, mais supposé.

P/E prévisionnel de Merisier, avec 1,65 attendu : 24 ÷ 1,65 = **14,5**. Pour une entreprise cyclique, on prend un bénéfice **normalisé**, moyenne d'un cycle complet. Au creux, le bénéfice est minuscule et le PER énorme : l'action paraît chère au moment où elle est la moins chère.

### Choisir ses voisins

Le groupe de comparables (*peer group*) doit partager :

- le secteur et le modèle économique ;
- la taille, la croissance, la rentabilité ;
- le risque et l'endettement.

| Entreprise | P/E prévu | EV/EBITDA | Croissance attendue | ROE |
|------------|:---:|:---:|:---:|:---:|
| Lucane | 13,0 | 7,5 | 6 % | 14 % |
| Vélocité | 15,0 | 8,5 | 9 % | 18 % |
| Rouvière | 14,0 | 8,0 | 8 % | 16 % |
| **Médiane** | **14,0** | **8,0** | 8 % | 16 % |
| **Merisier** | 14,5 | 8,9 | 10 % | 23 % |

**Méthode des comparables** (*method of comparables*).

- Par le P/E : 14 × 1,65 = **23,1 euros**.
- Par l'EV/EBITDA : 8 × 35 = 280 d'entreprise, moins 70 de dette nette = 210, soit **21,0 euros** par action.

La **médiane** vaut mieux que la moyenne : un voisin à 90 fois ses bénéfices ne gâche rien.

Merisier se paie un peu plus cher que ses voisins. Est-ce mérité ? Elle grandit plus vite et gagne davantage. Mais son ROE doit beaucoup à la dette (chapitre 37). Une petite **prime** se défend, pas une grosse.

::: error
« Son P/E est plus bas que celui du secteur, elle est donc bon marché. » Elle est peut-être bon marché parce qu'elle va mal. On parle de **piège à valeur** (*value trap*). Il faut toujours expliquer l'écart avant de l'exploiter.
:::

### Un multiple justifié par les fondamentaux

**Méthode des fondamentaux prévus** (*forecasted fundamentals*) : quel multiple l'entreprise **mérite**-t-elle ? En divisant Gordon par le bénéfice :

$$ \frac{P_0}{E_1} = \frac{\text{taux de distribution}}{r - g} $$

Un P/E élevé se justifie par une forte croissance, un risque faible, ou une grosse distribution **à croissance égale**. De même :

$$ \frac{P_0}{B_0} = \frac{ROE - g}{r - g} $$

Si ROE = r, le P/B vaut 1 : l'entreprise gagne juste ce qu'on lui demande. Exemple : ROE de 14 %, r de 10 %, g de 5 % : P/B = 9 ÷ 5 = **1,8**.

Le piège subtil : distribuer plus augmente le numérateur, mais réduit la croissance (g = rétention × ROE). Quand le ROE dépasse r, mieux vaut **garder** l'argent.

### Trouver des voisins autrement

Parfois, le « secteur » ne suffit pas. Une entreprise de vélos électriques ressemble-t-elle à un fabricant de vélos, ou à un fabricant de batteries ? On peut regrouper les entreprises selon ce qui **fait bouger** leur rendement : sensibilité aux taux, au pétrole, au dollar. C'est le *clustering* du chapitre 16. Et pour un conglomérat, on évalue chaque branche avec ses propres voisins, puis on additionne : *sum of the parts*.

### À l'examen

::: exam-question
**Question 1.** La médiane des EV/EBITDA d'un secteur est de 9. Une entreprise a un EBITDA de 50, une dette de 120, une trésorerie de 20 et 25 millions d'actions. Que vaut une action ?

**A.** 12,4\
**B.** 14\
**C.** 18
:::

::: exam-question
**Question 2.** Une entreprise a un ROE de 12 %, un rendement exigé de 12 % et une croissance de 5 %. Quel est son P/B justifié ?

**A.** 0,6\
**B.** 1,7\
**C.** 1,0
:::

::: exam-question
**Question 3.** Pourquoi préférer EV/EBITDA à P/E pour comparer deux entreprises d'endettements très différents ?

**A.** Il est calculé avant les intérêts et inclut la dette.\
**B.** Il tient compte de l'usure des équipements.\
**C.** Il ne dépend pas du cours de bourse.
:::

::: exam-answer
**Question 1, réponse B** *(A7)*. (9 × 50 − 120 + 20) ÷ 25.

**A** : On a ajouté la trésorerie à la dette au lieu de l'en retirer.\
**C** : On a oublié de retirer la dette nette.
:::

::: exam-answer
**Question 2, réponse C** *(A7)*. (12 − 5) ÷ (12 − 5) : elle gagne exactement ce qu'on exige d'elle.

**A** : On a divisé 7 par 12, sans retirer la croissance du ROE.\
**B** : On a divisé 12 par 7, en oubliant de retirer la croissance au numérateur.
:::

::: exam-answer
**Question 3, réponse A** *(A7)*. La structure de financement perturbe donc moins la comparaison.

**B** : L'EBITDA est justement calculé avant l'amortissement.\
**C** : La valeur d'entreprise contient la capitalisation.
:::

::: summary
- P/E, P/B, P/S, P/CF : pour l'**actionnaire**. EV/EBITDA, EV/ventes : pour **tous**.
- *Trailing* : passé. *Forward* : futur. Cyclique : bénéfice **normalisé**.
- Comparables : médiane des voisins × résultat de l'entreprise. Avec l'EV, on retire la **dette nette**.
- P/E justifié = distribution ÷ (r − g). P/B justifié = (ROE − g) ÷ (r − g).
- Un multiple bas s'explique avant de s'exploiter.
:::
