## Combien exiger ? Le CAPM et ses rivaux

Tous nos calculs dépendent d'un nombre : le rendement exigé. Nous avons pris 9,5 % pour Merisier, sur la foi d'une régression. Un point de plus, et la valeur perd deux euros. Regardons ce nombre dans les yeux.

### Le CAPM, version longue

$$ E(R_i) = R_f + \beta_i\,[E(R_m) - R_f] $$

L'idée : un investisseur diversifié ne supporte plus que le risque **commun** à tout le marché (*systematic risk*). Le risque **propre** à une entreprise (*idiosyncratic risk*, le rappel de freins) se dilue dans le portefeuille. Le marché ne **paie** donc que le premier. Le bêta le mesure.

- β = 1 : comme le marché ;
- β > 1 : il amplifie (Merisier : 1,3) ;
- β < 1 : il amortit (eau, électricité) ;
- β < 0 : il va en sens contraire. Rare et précieux, comme une assurance.

**Où trouver les trois nombres ?**

- **R~f~** : une obligation d'État, de durée comparable à l'investissement.
- **Prime de marché** (*equity risk premium*) : historique (moyenne sur cent ans, au risque d'être hors sujet), ou prospective (déduite des prix d'aujourd'hui, au risque d'être fausse).
- **β** : par régression.

### Le modèle de marché

En pratique, on régresse souvent sans retirer le taux sans risque :

$$ R_i = \alpha_i + \beta_i R_m + \varepsilon_i $$

C'est le **modèle de marché** (*market model*). Il **décrit**, sans prétendre expliquer. On s'en sert pour estimer le bêta et mesurer un rendement **anormal** : le jour d'une annonce, l'action fait +6 % et le marché +2 %. Avec α = 0 et β = 1,3, on attendait 2,6 %. Anormal : **3,4 %**.

Un bêta estimé est bruité. Il dépend de la durée, de la fréquence et de l'indice. Et, d'une période à l'autre, les bêtas extrêmes se rapprochent de 1. D'où un ajustement classique :

$$ \beta_{\text{ajusté}} = \frac{2}{3}\,\beta_{\text{brut}} + \frac{1}{3} $$

Merisier : 1,20, soit 3 + 1,20 × 5 = **9,0 %**.

**Pour une entreprise non cotée**, pas de régression possible. On prend le bêta d'une société comparable, on retire l'effet de **sa** dette, on remet l'effet de la **nôtre** :

$$ \beta_{actif} = \frac{\beta_{E}}{1 + (1-t)\frac{D}{E}} $$

Vélocité : β = 1,20, D/E = 0,5, impôt de 25 %. Sans dette : **0,873**. Une entreprise privée au D/E de 0,2 : 0,873 × (1 + 0,75 × 0,2) = **1,00**.

### Ce que l'on reproche au CAPM

- il suppose des investisseurs rationnels, d'accord entre eux, sans impôts ni frais, qui empruntent tous au même taux ;
- le « portefeuille de marché » contient **tout** (immobilier, talents…) et ne s'observe pas ;
- il n'a qu'**une** période ;
- dans les données, les actions à faible bêta ont rapporté **plus** que prévu, et les petites entreprises et les actions bon marché aussi.

Il survit parce qu'il est simple, et qu'il pose la bonne question.

### Plusieurs moteurs : l'APT

Et si plusieurs risques communs étaient payés ? La **théorie de l'arbitrage** (*arbitrage pricing theory*, APT) dit :

$$ E(R_i) = R_f + \beta_{i,1}\lambda_1 + \beta_{i,2}\lambda_2 + \dots + \beta_{i,K}\lambda_K $$

λ est la **prime** de chaque facteur ; β, la sensibilité au facteur. Trois hypothèses seulement : des facteurs expliquent les rendements, les risques propres se diversifient, et il ne reste **pas d'arbitrage**. Elle ne dit pas **quels** facteurs. Le CAPM en est un cas particulier, avec un seul : le marché.

Exemple : R~f~ = 3 % ; marché (β = 1,3 ; prime de 5 %), taille (0,4 ; 2 %), valeur (−0,2 ; 3 %). Rendement exigé : 3 + 6,5 + 0,8 − 0,6 = **9,7 %**.

Trois sortes de facteurs :

- **macroéconomiques** : surprises de croissance, d'inflation, de taux ;
- **fondamentaux** : taille, valorisation, rentabilité ;
- **statistiques** : extraits des données par le calcul, difficiles à nommer.

Le plus célèbre est celui de **Fama et French**, à trois facteurs : marché, **taille** (petites moins grandes, SMB), **valeur** (bon marché moins chères, HML). On y a ajouté l'**élan** (*momentum* : ce qui a monté continue un peu), puis la **rentabilité** et l'**investissement**.

À quoi servent-ils ? À estimer un rendement exigé, à comprendre un portefeuille (« ton talent, Octave, c'est d'acheter des petites entreprises »), et à bâtir des fonds qui visent un facteur (*smart beta*).

::: warning
Vous savez ce que donne la recherche de motifs dans cinquante ans de données : on en trouve. On a publié des **centaines** de facteurs. Un facteur sérieux a une explication économique, et survit hors de l'échantillon où on l'a découvert.
:::

### À l'examen

::: exam-question
**Question 1.** Le taux sans risque est de 2 %, le rendement attendu du marché de 8 %, le bêta de 0,8. Quel rendement exiger ?

**A.** 8,4 %\
**B.** 6,8 %\
**C.** 6,4 %
:::

::: exam-question
**Question 2.** Une action a un bêta de 1,5. Son entreprise a un D/E de 1,0 et un taux d'impôt de 20 %. Quel est le bêta sans dette ?

**A.** 0,83\
**B.** 2,70\
**C.** 0,75
:::

::: exam-question
**Question 3.** Quelle différence essentielle sépare l'APT du CAPM ?

**A.** L'APT suppose un portefeuille de marché observable.\
**B.** L'APT rémunère le risque propre à chaque entreprise.\
**C.** L'APT admet plusieurs facteurs, sans dire lesquels.
:::

::: exam-question
**Question 4.** Le jour de ses résultats, une action gagne 1 %, tandis que le marché gagne 3 %. Son alpha est nul et son bêta de 1,2. Quel est le rendement anormal ?

**A.** −2,6 %\
**B.** 1,0 %\
**C.** −2,0 %
:::

::: exam-answer
**Question 1, réponse B** *(A12)*. 2 + 0,8 × (8 − 2).

**A** : On a utilisé le rendement du marché au lieu de sa prime.\
**C** : On a oublié le taux sans risque.
:::

::: exam-answer
**Question 2, réponse A** *(A12)*. 1,5 ÷ (1 + 0,8 × 1,0).

**B** : On a ajouté l'effet de la dette au lieu de le retirer.\
**C** : On a oublié l'effet de l'impôt.
:::

::: exam-answer
**Question 3, réponse C** *(A12)*. Le CAPM n'en a qu'un : le marché.

**A** : C'est le CAPM qui repose sur le portefeuille de marché.\
**B** : Dans les deux modèles, ce risque se diversifie et n'est pas payé.
:::

::: exam-answer
**Question 4, réponse A** *(A12)*. 1 − 1,2 × 3 : la nouvelle a déçu.

**B** : C'est le rendement total, sans retirer l'effet du marché.\
**C** : On a retiré le rendement du marché sans tenir compte du bêta.
:::

::: summary
- **CAPM** : R~f~ + β × prime. Seul le risque **systématique** est payé.
- **Modèle de marché** : régression descriptive ; sert à estimer β et un rendement anormal.
- Bêta ajusté = 2/3 × brut + 1/3.
- Sans dette : β ÷ [1 + (1 − t)D/E]. On remet ensuite la dette cible.
- **APT** : plusieurs facteurs, pas d'arbitrage, facteurs non précisés.
- Fama-French : marché, taille, valeur.
:::
