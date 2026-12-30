## La régression linéaire : mesurer l'influence d'une chose sur une autre

Quand la Bourse monte de 1 %, l'action Merisier monte souvent aussi. Mais de combien ? De 1 % également ? De 2 % ? La corrélation du chapitre 8 ne répond pas à cette question : elle dit seulement que les deux bougent ensemble, pas dans quelle proportion.

La réponse a une grande importance pratique. Si Merisier amplifie les mouvements du marché, elle est plus risquée, et il faut en exiger davantage. Ce chapitre montre comment mesurer cette proportion, comment savoir si l'on peut s'y fier, et comment s'en servir. Si vous avez déjà pratiqué l'apprentissage automatique, vous reconnaîtrez le modèle le plus simple de tous. Ici, on insiste surtout sur la confiance que l'on peut lui accorder.

### Chercher la meilleure droite


Voici huit mois d'observations.

| Marché (%) | 2 | −3 | 5 | 1 | −1 | 4 | 6 | −2 |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Merisier (%) | 3 | −5 | 6 | 2 | 0 | 4 | 9 | −3 |

Plaçons chaque mois sur un graphique : le rendement du marché en largeur, celui de Merisier en hauteur. On obtient huit points.

<figure><img src="figures/regression.svg" alt="Huit points et la droite de régression"/><figcaption>Chaque point est un mois. La droite passe au plus près de l'ensemble des points.</figcaption></figure>

Ils s'alignent à peu près. On peut donc résumer le lien par une droite. Une droite est définie par deux nombres : sa hauteur au départ et sa pente.

$$ Y_i = b_0 + b_1 X_i + \varepsilon_i $$

Y est ce que l'on veut expliquer, la **variable dépendante** (*dependent variable*) : ici, le rendement de Merisier. X est ce qui sert à l'expliquer, la **variable indépendante** (*independent variable*) : le rendement du marché. b~0~ est la hauteur de la droite quand X vaut zéro, l'**ordonnée à l'origine** (*intercept*). b~1~ est la **pente** (*slope*) : de combien Y augmente quand X augmente de 1. Enfin ε (« epsilon ») est ce que la droite n'explique pas, puisque les points ne sont pas exactement dessus. L'indice i désigne le numéro du mois.

Beaucoup de droites passent près des points. Laquelle est la meilleure ? Pour chaque droite, on mesure la distance verticale entre chaque point et la droite, on met ces distances au carré, et on les additionne. On garde la droite qui rend cette somme la plus petite possible. C'est la méthode des **moindres carrés** (*least squares*). Heureusement, il n'est pas nécessaire d'essayer toutes les droites, car la solution est connue :

$$ b_1 = \frac{Cov(X,Y)}{Var(X)} \qquad b_0 = \bar Y - b_1 \bar X $$

La pente est la covariance des deux séries, divisée par la variance de X. La seconde formule dit que la droite passe toujours par le point des deux moyennes.

La covariance vaut 15,000 et la variance du marché 11,143. La pente est donc **1,346**. Les moyennes sont 1,5 pour le marché et 2,0 pour Merisier, d'où b~0~ = 2,0 − 1,346 × 1,5 = **−0,019**.

Voilà la réponse à notre question de départ : quand le marché gagne 1 point de plus, Merisier en gagne en moyenne 1,35 de plus. Elle amplifie les mouvements.

### Prévoir

On peut utiliser la droite pour prévoir. Si le marché fait 3 % le mois prochain, on attend de Merisier −0,019 + 1,346 × 3 = **4,02 %**.

Mais personne ne croira que ce sera exactement cela. Il faut donc mesurer la qualité de la droite.

### La droite explique-t-elle bien ?

Imaginez que l'on vous demande de deviner le rendement de Merisier pour chacun des huit mois. Vous allez jouer deux fois.

**Première partie : vous ne savez rien du marché.** Le mieux est d'annoncer chaque fois la moyenne de Merisier, 2,0 %. Vous vous trompez souvent de beaucoup. On met chaque erreur au carré et on additionne : 148,00. Ce total mesure la variation qu'il y avait à expliquer. On le note **SST** (*total sum of squares*).

**Seconde partie : on vous donne le rendement du marché.** Vous utilisez alors la droite. Vous vous trompez encore, mais beaucoup moins. La somme des carrés de vos erreurs tombe à 6,65. On la note **SSE** (*sum of squared errors*).

La droite a donc fait disparaître 148,00 − 6,65 = 141,35 d'erreurs. C'est la partie expliquée, notée **SSR** (*regression sum of squares*). On a toujours SST = SSR + SSE.

En proportion, elle en a supprimé 141,35 ÷ 148,00 = **95,5 %**. Ce rapport s'appelle le **coefficient de détermination**, noté R². À 100 %, tous les points seraient sur la droite et vous ne vous tromperiez plus jamais. À 0 %, connaître le marché ne vous aiderait en rien. Avec une seule variable X, c'est aussi le carré de la corrélation. (Notre exemple est exceptionnellement bon ; pour une action réelle, on trouve plus souvent entre 20 et 60 %.)

On aimerait aussi connaître la taille typique d'une erreur. On divise SSE par n − 2 et on prend la racine. On retire 2 parce que l'on a estimé deux nombres, la pente et l'ordonnée. Résultat : √(6,65 ÷ 6) = **1,05 %**. C'est l'**erreur type de l'estimation** (*standard error of the estimate*, SEE).

Les logiciels rangent ces nombres dans un tableau d'**analyse de la variance** (*ANOVA*), qu'il faut savoir lire.

| Source | Degrés de liberté | Somme des carrés | Carré moyen |
|--------|:---:|:---:|:---:|
| Régression | 1 | 141,35 | 141,35 |
| Erreur | n − 2 = 6 | 6,65 | 1,109 |
| Total | n − 1 = 7 | 148,00 | |

Un « carré moyen » est une somme de carrés divisée par ses degrés de liberté. Le rapport des deux carrés moyens, 141,35 ÷ 1,109 = **127,5**, est la **statistique F**. Plus elle est grande, plus il est difficile de croire que la droite n'explique rien.

### La pente pourrait-elle être due au hasard ?

Huit mois, c'est peu. Peut-être n'y a-t-il aucun lien réel, et seulement une coïncidence. C'est une question du chapitre 12, et elle se traite de la même façon. H~0~ : « la vraie pente est nulle ».

$$ t = \frac{b_1 - 0}{s_{b_1}} $$

Au dénominateur se trouve l'erreur standard de la pente, que les logiciels donnent. Ici, elle vaut 0,1192, donc t = **11,3**. Avec n − 2 = 6 degrés de liberté, la limite est de 2,447. On rejette largement H~0~ : le lien est réel.

::: warning
Lisez bien quelle valeur l'énoncé demande de tester. « La pente est-elle différente de **1** ? », c'est-à-dire « Merisier bouge-t-elle plus ou moins que le marché ? », est une autre question. On calcule alors (1,346 − 1) ÷ 0,1192 = 2,90, et la conclusion peut changer.
:::

### Une prévision avec sa marge d'erreur

Nous avions prévu 4,02 %. Donnons maintenant une fourchette. Deux incertitudes s'ajoutent : les points sont dispersés autour de la droite, et la droite elle-même n'est qu'une estimation. La formule tient compte des deux :

$$ s_f = SEE\sqrt{1 + \frac1n + \frac{(X_f - \bar X)^2}{(n-1)s_X^2}} $$

X~f~ est la valeur de X pour laquelle on prévoit. Le dernier terme grandit quand X~f~ s'éloigne de la moyenne : plus on s'aventure loin de ce que l'on a observé, moins la prévision est fiable. Ici, s~f~ = 1,13 %, et l'**intervalle de prévision** (*prediction interval*) à 95 % va de 1,25 % à 6,79 %.

### Les conditions à vérifier

Un R² élevé ne suffit pas pour faire confiance à une droite. Il faut encore regarder ses erreurs une par une. L'écart entre un point et la droite s'appelle un **résidu** (*residual*). Si la droite a tout compris, il ne reste que du hasard, et les résidus partent dans tous les sens. S'ils dessinent une forme, c'est que quelque chose lui a échappé. Quatre formes sont à connaître.

1. **Un U.** La droite se trompe toujours dans le même sens au milieu, et dans l'autre aux extrémités. C'est qu'elle essaie de résumer une courbe. La première condition est donc la **linéarité** : la relation doit être une droite.
2. **Un entonnoir.** Les erreurs sont petites les mois calmes et énormes les mois agités. La marge d'erreur annoncée par le calcul est alors fausse. Il faut que les erreurs aient partout la même ampleur, ce que l'on appelle l'**homoscédasticité**. Le défaut contraire s'appelle l'**hétéroscédasticité**.
3. **Des vagues.** Après une erreur vers le haut vient presque toujours une autre erreur vers le haut. C'est fréquent avec des ventes mensuelles, si l'on a oublié les saisons. Les erreurs doivent être **indépendantes** ; sinon, il y a **autocorrélation**.
4. **Quelques points très éloignés.** Les intervalles que nous calculerons supposent que les erreurs suivent une **loi normale**. Trop de valeurs extrêmes, et ils seront trop étroits.

Que faire quand une condition n'est pas remplie ? La droite n'est pas forcément inutile, mais on ne peut plus se fier aux tests ni aux intervalles. Il faut chercher ce qui manque : une autre variable, une saison, ou une autre forme de courbe.

### Quand la relation n'est pas une droite

Le bénéfice d'une entreprise en croissance ne monte pas en ligne droite : il augmente de 10 % par an, donc de plus en plus vite. Sa courbe s'envole. Mais son **logarithme**, lui, augmente chaque année de la même quantité, puisque le logarithme transforme les multiplications en additions (chapitre 3). On peut donc faire la régression sur ln Y.

Selon ce que l'on met sous le logarithme, la pente se lit autrement. Prenons une question pour chaque cas.

**« De combien le bénéfice augmente-t-il chaque année ? »** On relie le logarithme du bénéfice à l'année. La pente trouvée est de 0,095. Elle se lit presque directement en pourcentage : environ 9,5 % par an. (Le calcul exact est e^0,095^ − 1 = 10,0 %.) C'est le modèle **log-lin**.

**« Que rapporte un budget de publicité plus gros ? »** Passer de 1 à 2 millions change beaucoup de choses ; passer de 20 à 21 presque rien. C'est l'augmentation en **pourcentage** du budget qui compte. On relie donc les ventes au logarithme du budget. Avec une pente de 5, un budget de 1 % plus élevé apporte environ 0,05 million de ventes. C'est le modèle **lin-log**.

**« Si le prix monte de 1 %, combien de clients perd-on ? »** Ici, les deux côtés s'expriment en pourcentage. On relie le logarithme des quantités à celui du prix. Une pente de −2 signifie qu'une hausse de prix de 1 % fait perdre environ 2 % des ventes. Cette mesure s'appelle une **élasticité**, et le modèle est dit **log-log**.

| Modèle | Ce que l'on relie | Lecture de la pente |
|--------|-------|-----------------|
| **log-lin** | ln Y et X | variation de Y en pour cent, pour 1 unité de X en plus |
| **lin-log** | Y et ln X | pente ÷ 100 = variation de Y, pour 1 % de X en plus |
| **log-log** | ln Y et ln X | variation de Y en pour cent, pour 1 % de X en plus |

Pour choisir, on garde le modèle dont les résidus ressemblent le plus à du hasard.

Il arrive aussi que X ne soit pas un nombre, mais une réponse par oui ou non : le mois est-il un mois de publication des résultats ? On code 1 pour oui et 0 pour non. C'est une **variable indicatrice** (*indicator* ou *dummy variable*). La pente est alors la différence moyenne entre les deux situations.

### Une application célèbre : le CAPM

Revenons à l'usage principal de ce chapitre en finance. Un modèle très connu, le **modèle d'évaluation des actifs financiers** (*capital asset pricing model*, CAPM), affirme que le rendement attendu d'une action dépend d'une seule chose : sa sensibilité au marché. Pour l'estimer, on fait une régression, non pas sur les rendements bruts, mais sur ce qu'ils rapportent **de plus** que le placement sans risque :

$$ R_i - R_f = \alpha + \beta\,(R_m - R_f) + \varepsilon $$

R~i~ est le rendement de l'action, R~m~ celui du marché, R~f~ le taux sans risque. La pente s'appelle le **bêta**. Un bêta de 1 signifie que l'action suit le marché ; un bêta de 1,3, qu'elle amplifie ses mouvements de 30 %. L'ordonnée à l'origine s'appelle l'**alpha**. C'est ce que l'action a rapporté en plus de ce qui correspond à son risque. Selon le modèle, il devrait être nul.

Un analyste fait cette régression sur Merisier avec 60 mois de données. Voici ses résultats et leur lecture.

- **Alpha de 0,20 %, erreur standard de 0,25.** t = 0,20 ÷ 0,25 = 0,80. C'est loin de 2, la limite approximative. Rien ne prouve que Merisier rapporte plus que prévu.
- **Bêta de 1,30, erreur standard de 0,12.** t = 1,30 ÷ 0,12 = 10,8 : le lien avec le marché est certain. Le bêta est-il différent de 1 ? (1,30 − 1) ÷ 0,12 = 2,5 : oui aussi. L'action est plus sensible que la moyenne.
- **R² de 65 %.** Le marché explique 65 % des variations de l'action. Les 35 % restants lui sont propres : ses contrats, ses accidents, ses dirigeants.

On en déduit un rendement exigé. Si le placement sans risque rapporte 3 % et si le marché rapporte en moyenne 5 % de plus, on exigera de Merisier 3 + 1,3 × 5 = **9,5 %**. Gardez ce nombre en mémoire : il resservira quand nous estimerons la valeur de l'action.

### À l'examen

::: exam-question
**Question 1.** La covariance entre une action et le marché est de 0,024, et la variance du marché de 0,020. L'action rapporte 11 % en moyenne, le marché 8 %. Quelle est l'ordonnée à l'origine de la régression ?

**A.** 1,4 %\
**B.** 4,3 %\
**C.** 1,2 %
:::

::: exam-question
**Question 2.** Une régression sur 32 observations a une somme totale des carrés de 500 et une somme résiduelle de 120. Que valent R² et l'erreur type de l'estimation ?

**A.** 76 % et 2,00\
**B.** 76 % et 1,97\
**C.** 24 % et 2,00
:::

::: exam-question
**Question 3.** Les résidus d'une régression s'écartent de plus en plus de zéro quand X augmente. Quelle hypothèse est violée ?

**A.** La linéarité\
**B.** L'indépendance des erreurs\
**C.** L'homoscédasticité
:::

::: exam-question
**Question 4.** Dans un modèle log-log, la pente estimée est de 0,8. Comment la lire ?

**A.** Une hausse d'une unité de X accompagne une hausse de 0,8 unité de Y.\
**B.** Une hausse de 1 % de X accompagne une hausse de 0,8 % de Y.\
**C.** Une hausse d'une unité de X accompagne une hausse de 0,8 % de Y.
:::

::: exam-answer
**Question 1, réponse A** *(Q8)*. La pente est 0,024 ÷ 0,020 = 1,2. La droite passe par le point des moyennes, donc l'ordonnée à l'origine est 11 − 1,2 × 8.

**B** : On a divisé par la pente au lieu de multiplier.\
**C** : C'est la valeur de la pente, pas celle de l'ordonnée.
:::

::: exam-answer
**Question 2, réponse A** *(Q8)*. La régression explique 500 − 120 = 380 sur 500. L'erreur type est la racine de 120 divisé par n − 2 = 30.

**B** : Les degrés de liberté de l'erreur sont n − 2 = 30, pas n − 1.\
**C** : 24 % est la part **non** expliquée.
:::

::: exam-answer
**Question 3, réponse C** *(Q8)*. La variance des erreurs devrait être constante.

**A** : Elle se trahit par une courbe dans les résidus, pas par un entonnoir.\
**B** : Elle est violée quand une erreur aide à prévoir la suivante.
:::

::: exam-answer
**Question 4, réponse B** *(Q8)*. Avec deux logarithmes, la pente est une élasticité.

**A** : C'est la lecture d'un modèle linéaire simple.\
**C** : C'est à peu près la lecture d'un modèle log-lin, à un facteur 100 près.
:::

Une droite et huit points se calculent à la main. Mais les entreprises produisent aujourd'hui des milliards de données, et les relations y sont rarement des droites. Le dernier chapitre de cette partie présente ce que les machines savent en faire.

::: summary
- Pente = covariance ÷ variance de X : de combien Y augmente quand X augmente de 1.
- SST = SSR + SSE. **R²** = part expliquée. **SEE** = √(SSE ÷ (n − 2)) : taille typique d'une erreur. **F** = carré moyen expliqué ÷ carré moyen de l'erreur.
- Test de la pente : (pente − valeur testée) ÷ erreur standard, n − 2 degrés de liberté.
- Conditions : relation droite, erreurs de même ampleur, indépendantes, normales. On examine les **résidus**.
- Log-lin : croissance en pour cent. Log-log : élasticité.
- **CAPM** : le **bêta** est la pente, l'**alpha** l'ordonnée à l'origine, attendue nulle.
:::
