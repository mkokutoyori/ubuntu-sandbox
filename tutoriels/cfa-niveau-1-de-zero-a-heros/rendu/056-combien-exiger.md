## Quel rendement exiger ? Le CAPM et ses concurrents

Reprenez le programme du chapitre 51. En passant le rendement exigé de 9,5 à 10,5 %, la valeur de l'action Merisier perd plus de deux euros. Ce nombre décide donc, à lui seul, d'une partie de la réponse. Or nous l'avons obtenu en une ligne, au chapitre 15, avec un modèle appelé CAPM.

Il mérite que l'on s'y arrête. Pourquoi ce modèle ne tient-il compte que d'un seul risque ? D'où viennent les nombres qu'il utilise ? Que faire quand l'entreprise n'est pas cotée ? Et existe-t-il mieux ?

### L'idée du CAPM

Vous possédez une action d'une petite entreprise de biotechnologie. Son médicament peut échouer. C'est un gros risque. Méritez-vous un rendement plus élevé pour l'avoir pris ?

Le CAPM répond : non, car vous pouviez éviter ce risque. En achetant cinquante actions différentes, les échecs des unes seraient compensés par les succès des autres (chapitre 13). Ce risque qui n'appartient qu'à une entreprise s'appelle le risque **propre**, ou idiosyncratique (*idiosyncratic risk*). Personne ne vous paie pour un risque que vous auriez pu supprimer gratuitement.

En revanche, quand une récession arrive, presque toutes les actions baissent ensemble. Vous avez beau en posséder cinquante, vous y êtes exposé. C'est le risque **systématique** (*systematic risk*). Celui-là, on ne peut pas s'en débarrasser, et il faut donc une récompense pour l'accepter.

Le **bêta** mesure combien une action y est sensible. D'où la formule :

$$ E(R_i) = R_f + \beta_i\,[E(R_m) - R_f] $$

E(R~i~) est le rendement que l'on doit exiger, R~f~ le taux sans risque, et E(R~m~) − R~f~ ce que le marché rapporte en plus du taux sans risque. Avec un bêta de 1, on exige autant que le marché. Merisier, à 1,3, demande davantage : les ventes de vélos haut de gamme souffrent en période de crise. Une compagnie d'eau, avec un bêta de 0,5, demande moins. Un bêta négatif, rare, signifie que l'action monte quand le marché baisse : on l'accepte même avec un faible rendement, comme une assurance.

Une fois le rendement exigé connu, on le compare à celui que l'on prévoit. Si l'on exige 9,5 % et que l'on prévoit 11 %, l'action rapporterait 1,5 % de plus que nécessaire. Cet écart est l'**alpha attendu** (*expected alpha*). Positif, il indique une action bon marché ; négatif, une action trop chère.

Il existe aussi une méthode plus rapide, pour une entreprise qui a émis des obligations. L'actionnaire passe après le prêteur, donc il exige davantage. Si la dette de Merisier rapporte 6 %, on ajoute par exemple 3 ou 4 %, et l'on obtient environ 9 à 10 %. C'est la méthode du **rendement de la dette plus une prime** (*bond yield plus risk premium*). Le choix de la prime reste une affaire de jugement.

### D'où viennent les trois nombres ?

**Le taux sans risque** est celui d'une obligation d'un État solide, dont la durée ressemble à celle de l'investissement.

**La prime de risque du marché** (*equity risk premium*) est plus discutable. On peut calculer ce que les actions ont rapporté en plus des obligations d'État pendant un siècle, et supposer que cela continuera. On peut aussi la déduire des prix d'aujourd'hui. Les deux méthodes donnent des résultats différents, et personne ne sait laquelle est la bonne.

**Le bêta** vient d'une régression (chapitre 15). En pratique, on utilise souvent une version simplifiée, le **modèle de marché** (*market model*) :

$$ R_i = \alpha_i + \beta_i R_m + \varepsilon_i $$

R~i~ est le rendement de l'action, R~m~ celui du marché, α~i~ l'ordonnée à l'origine et ε~i~ la partie inexpliquée. Il ne cherche pas à justifier un rendement ; il décrit seulement comment l'action suit le marché.

Il permet aussi de mesurer l'effet d'une nouvelle. Le jour où Merisier annonce un gros contrat, son action gagne 6 %, et le marché gagne 2 %. Avec un alpha nul, on attendait 1,3 × 2 = 2,6 %. Le reste, 6 − 2,6 = **3,4 %**, est attribué à la nouvelle. C'est le **rendement anormal** (*abnormal return*).

### Corriger un bêta trop extrême

Un bêta calculé sur cinq ans de données est imprécis. On a remarqué que, d'une période à l'autre, les bêtas très élevés baissent et les très faibles montent : ils se rapprochent de 1. On corrige donc souvent le résultat dans ce sens, en donnant deux tiers du poids au calcul et un tiers à la valeur 1 :

$$ \beta_{\text{ajusté}} = \frac{2}{3}\,\beta_{\text{brut}} + \frac{1}{3} $$

Pour Merisier : 1,20 au lieu de 1,30. Le rendement exigé passe de 9,5 à 3 + 1,20 × 5 = **9,0 %**. Les deux nombres sont défendables. Voilà une raison de plus pour présenter une fourchette.

### Et si l'entreprise n'est pas cotée ?

Pas de cours, donc pas de régression. On emprunte alors le bêta d'une entreprise cotée du même métier. Mais il y a une difficulté : la dette amplifie le risque des actionnaires (chapitre 44). Si la voisine est plus endettée, son bêta est plus élevé pour cette raison. Il faut corriger en deux étapes : **retirer** l'effet de sa dette, puis **ajouter** l'effet de la nôtre.

Étape 1. Le bêta sans dette (*unlevered beta*, ou bêta de l'actif) est :

$$ \beta_{actif} = \frac{\beta_{E}}{1 + (1-t)\frac{D}{E}} $$

β~E~ est le bêta observé, D/E le rapport entre dette et valeur des actions, t le taux d'impôt.

Vélocité a un bêta de 1,20, un rapport D/E de 0,5 et un impôt de 25 %. Sans dette, son bêta serait de 1,20 ÷ (1 + 0,75 × 0,5) = **0,873**.

Étape 2. L'entreprise que nous évaluons a un rapport D/E de 0,2 seulement. On multiplie : 0,873 × (1 + 0,75 × 0,2) = **1,00**. C'est le bêta à utiliser.

### Les faiblesses du modèle

Pour arriver à une formule aussi simple, le CAPM suppose beaucoup de choses : des investisseurs parfaitement rationnels et tous d'accord entre eux, pas d'impôts ni de frais, un même taux d'emprunt pour tous, une seule période. Il suppose aussi un « portefeuille de marché » qui contiendrait tout ce que l'on peut posséder, y compris les maisons, et que personne ne peut observer.

Surtout, les faits ne lui donnent pas toujours raison. Sur de longues périodes, les actions à faible bêta ont rapporté plus que prévu. Les petites entreprises et les actions bon marché aussi. Il semble donc que le bêta ne dise pas tout. On continue pourtant à s'en servir, parce qu'il est simple et que l'on n'a rien de clairement meilleur.

### Plusieurs risques au lieu d'un seul

Si un seul risque ne suffit pas, pourquoi ne pas en retenir plusieurs ? C'est ce que propose la **théorie de l'arbitrage** (*arbitrage pricing theory*, APT) :

$$ E(R_i) = R_f + \beta_{i,1}\lambda_1 + \beta_{i,2}\lambda_2 + \dots + \beta_{i,K}\lambda_K $$

Chaque λ (« lambda ») est la récompense offerte pour un certain risque commun, appelé **facteur**. Chaque β mesure la sensibilité de l'action à ce facteur. On additionne le tout. Le CAPM en est le cas particulier où il n'y a qu'un facteur, le marché.

Un exemple avec trois facteurs. Taux sans risque : 3 %. Marché : sensibilité de 1,3 et prime de 5 %. Taille : 0,4 et 2 %. Valeur : −0,2 et 3 %. Rendement exigé : 3 + 6,5 + 0,8 − 0,6 = **9,7 %**.

Cette théorie demande moins d'hypothèses que le CAPM : quelques facteurs expliquent les rendements, les risques propres se compensent dans un grand portefeuille, et il ne reste aucun arbitrage. Mais elle a un défaut : elle ne dit pas **quels** sont les facteurs.

D'autres les ont donc cherchés. On en distingue trois sortes. Les facteurs **macroéconomiques** sont des surprises sur la croissance ou l'inflation. Les facteurs **fondamentaux** sont des caractéristiques de l'entreprise, comme sa taille. Les facteurs **statistiques** sont extraits des données par un calcul, et l'on ne sait pas toujours leur donner un nom.

Le modèle le plus connu est celui d'Eugene Fama et Kenneth French. Il en retient trois : le marché ; la **taille**, car les petites entreprises ont rapporté plus que les grandes ; la **valeur**, car les actions bon marché ont rapporté plus que les chères. À l'examen, le facteur de taille s'écrit **SMB** (*small minus big*, « petites moins grandes ») et celui de valeur **HML** (*high minus low*, « ratio élevé moins ratio faible », le ratio étant la valeur comptable divisée par le cours). D'autres y ont ajouté l'**élan** (*momentum*) : ce qui a monté continue souvent de monter un peu.

Ces modèles servent à fixer un rendement exigé, mais aussi à comprendre un gérant. S'il bat le marché parce qu'il achète des petites entreprises, il n'a pas forcément du talent : il est exposé au facteur « taille ». Certains fonds visent ouvertement un facteur, sans gérant qui choisisse les actions : on parle de *smart beta*.

::: warning
En fouillant cinquante ans de données, on finit toujours par trouver des régularités (chapitre 12). Des chercheurs ont publié des **centaines** de facteurs. Avant d'en croire un, demandez-vous s'il a une explication économique, et s'il a continué de fonctionner après sa découverte.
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
**Question 1, réponse B** *(A12)*. C'est le CAPM. L'énoncé donne le rendement du marché, il faut donc calculer la prime : 2 + 0,8 × (8 − 2).

**A** : On a utilisé le rendement du marché au lieu de sa prime.\
**C** : On a oublié le taux sans risque.
:::

::: exam-answer
**Question 2, réponse A** *(A12)*. On retire l'effet de la dette, après impôt : 1,5 ÷ (1 + 0,8 × 1,0).

**B** : On a ajouté l'effet de la dette au lieu de le retirer.\
**C** : On a oublié l'effet de l'impôt.
:::

::: exam-answer
**Question 3, réponse C** *(A12)*. Le CAPM n'a qu'un facteur, le marché. L'APT en accepte plusieurs, mais la théorie ne dit pas lesquels choisir.

**A** : C'est le CAPM qui repose sur le portefeuille de marché.\
**B** : Dans les deux modèles, ce risque se diversifie et n'est pas payé.
:::

::: exam-answer
**Question 4, réponse A** *(A12)*. Le modèle prévoyait 1,2 × 3 = 3,6 %. L'action n'a gagné que 1 % : la nouvelle a déçu.

**B** : C'est le rendement total, sans retirer l'effet du marché.\
**C** : On a retiré le rendement du marché sans tenir compte du bêta.
:::

::: summary
- Risque **propre** : disparaît par la diversification, n'est pas récompensé. Risque **systématique** : récompensé, mesuré par le bêta.
- **CAPM** : R~f~ + β × prime de marché.
- **Modèle de marché** : R~i~ = α + β R~m~ + ε ; il sert à estimer le bêta et le rendement anormal.
- Bêta ajusté = 2/3 × brut + 1/3.
- Entreprise non cotée : retirer la dette de la voisine, β ÷ [1 + (1 − t)D/E], puis remettre la sienne.
- **APT** : plusieurs facteurs, non précisés par la théorie, aucun arbitrage possible.
- Fama et French : marché, taille, valeur ; on y ajoute parfois l'élan.
:::
