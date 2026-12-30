## La régression linéaire : mesurer l'influence d'une chose sur une autre

Quand la Bourse monte de 1 %, l'action Merisier monte souvent aussi. Mais de combien ? De 1 % également ? De 2 % ? La corrélation du chapitre 8 ne répond pas à cette question : elle dit seulement que les deux bougent ensemble, pas dans quelle proportion.

La réponse a une grande importance pratique. Si Merisier amplifie les mouvements du marché, elle est plus risquée, et il faut en exiger davantage. Ce chapitre montre comment mesurer cette proportion, comment savoir si l'on peut s'y fier, et comment s'en servir. Si vous avez déjà pratiqué l'apprentissage automatique, vous reconnaîtrez le modèle le plus simple de tous. Ici, on insiste surtout sur la confiance que l'on peut lui accorder.

### Chercher la meilleure droite

{{let X = [2,-3,5,1,-1,4,6,-2]}}
{{let Y = [3,-5,6,2,0,4,9,-3]}}
{{let b1 = sampleCovariance(X,Y)/sampleVariance(X)}}
{{let b0 = mean(Y)-b1*mean(X)}}
{{let sst = sampleVariance(Y)*7}}
{{let sse = Y.reduce((s,y,i)=>s+(y-b0-b1*X[i])**2,0)}}
{{let see = sqrt(sse/6)}}
{{let sb1 = see/sqrt(sampleVariance(X)*7)}}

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

La covariance vaut {{= sampleCovariance(X,Y) ; 3}} et la variance du marché {{= sampleVariance(X) ; 3}}. La pente est donc **{{= b1 ; 3}}**. Les moyennes sont {{= mean(X) ; 1}} pour le marché et {{= mean(Y) ; 1}} pour Merisier, d'où b~0~ = {{= mean(Y) ; 1}} − {{= b1 ; 3}} × {{= mean(X) ; 1}} = **{{= b0 ; 3}}**.

Voilà la réponse à notre question de départ : quand le marché gagne 1 point de plus, Merisier en gagne en moyenne {{= b1 ; 2}} de plus. Elle amplifie les mouvements.

### Prévoir

On peut utiliser la droite pour prévoir. Si le marché fait 3 % le mois prochain, on attend de Merisier {{= b0 ; 3}} + {{= b1 ; 3}} × 3 = **{{= b0+3*b1 ; 2}} %**.

Mais personne ne croira que ce sera exactement cela. Il faut donc mesurer la qualité de la droite.

### La droite explique-t-elle bien ?

Les rendements de Merisier varient d'un mois à l'autre. Une partie de cette variation vient du marché, et la droite la capture. Le reste vient d'autre chose. Séparons les deux.

La variation totale est la somme des carrés des écarts entre les rendements de Merisier et leur moyenne. On la note **SST** (*total sum of squares*). Elle vaut {{= sst ; 2}}.

La partie que la droite n'explique pas est la somme des carrés des écarts entre les points et la droite. On la note **SSE** (*sum of squared errors*). Elle vaut {{= sse ; 2}}.

La différence est la partie expliquée, **SSR** (*regression sum of squares*) : {{= sst-sse ; 2}}. On a donc toujours SST = SSR + SSE.

Quelle part est expliquée ? {{= sst-sse ; 2}} ÷ {{= sst ; 2}} = **{{= (sst-sse)/sst*100 ; 1}} %**. Ce rapport s'appelle le **coefficient de détermination**, noté R². À 100 %, tous les points seraient sur la droite. À 0 %, la droite n'expliquerait rien. Avec une seule variable X, c'est aussi le carré de la corrélation. (Notre exemple est exceptionnellement bon ; pour une action réelle, on trouve plus souvent entre 20 et 60 %.)

On aimerait aussi connaître la taille typique d'une erreur. On divise SSE par n − 2 et on prend la racine. On retire 2 parce que l'on a estimé deux nombres, la pente et l'ordonnée. Résultat : √({{= sse ; 2}} ÷ 6) = **{{= see ; 2}} %**. C'est l'**erreur type de l'estimation** (*standard error of the estimate*, SEE).

Les logiciels rangent ces nombres dans un tableau d'**analyse de la variance** (*ANOVA*), qu'il faut savoir lire.

| Source | Degrés de liberté | Somme des carrés | Carré moyen |
|--------|:---:|:---:|:---:|
| Régression | 1 | {{= sst-sse ; 2}} | {{= sst-sse ; 2}} |
| Erreur | n − 2 = 6 | {{= sse ; 2}} | {{= sse/6 ; 3}} |
| Total | n − 1 = 7 | {{= sst ; 2}} | |

Un « carré moyen » est une somme de carrés divisée par ses degrés de liberté. Le rapport des deux carrés moyens, {{= sst-sse ; 2}} ÷ {{= sse/6 ; 3}} = **{{= (sst-sse)/(sse/6) ; 1}}**, est la **statistique F**. Plus elle est grande, plus il est difficile de croire que la droite n'explique rien.

### La pente pourrait-elle être due au hasard ?

Huit mois, c'est peu. Peut-être n'y a-t-il aucun lien réel, et seulement une coïncidence. C'est une question du chapitre 12, et elle se traite de la même façon. H~0~ : « la vraie pente est nulle ».

$$ t = \frac{b_1 - 0}{s_{b_1}} $$

Au dénominateur se trouve l'erreur standard de la pente, que les logiciels donnent. Ici, elle vaut {{= sb1 ; 4}}, donc t = **{{= b1/sb1 ; 1}}**. Avec n − 2 = 6 degrés de liberté, la limite est de {{= studentQuantile(0.975,6) ; 3}}. On rejette largement H~0~ : le lien est réel.

::: warning
Lisez bien quelle valeur l'énoncé demande de tester. « La pente est-elle différente de **1** ? », c'est-à-dire « Merisier bouge-t-elle plus ou moins que le marché ? », est une autre question. On calcule alors ({{= b1 ; 3}} − 1) ÷ {{= sb1 ; 4}} = {{= (b1-1)/sb1 ; 2}}, et la conclusion peut changer.
:::

### Une prévision avec sa marge d'erreur

{{let sf = see*sqrt(1+1/8+(3-mean(X))**2/(sampleVariance(X)*7))}}
Nous avions prévu {{= b0+3*b1 ; 2}} %. Donnons maintenant une fourchette. Deux incertitudes s'ajoutent : les points sont dispersés autour de la droite, et la droite elle-même n'est qu'une estimation. La formule tient compte des deux :

$$ s_f = SEE\sqrt{1 + \frac1n + \frac{(X_f - \bar X)^2}{(n-1)s_X^2}} $$

X~f~ est la valeur de X pour laquelle on prévoit. Le dernier terme grandit quand X~f~ s'éloigne de la moyenne : plus on s'aventure loin de ce que l'on a observé, moins la prévision est fiable. Ici, s~f~ = {{= sf ; 2}} %, et l'**intervalle de prévision** (*prediction interval*) à 95 % va de {{= b0+3*b1-studentQuantile(0.975,6)*sf ; 2}} % à {{= b0+3*b1+studentQuantile(0.975,6)*sf ; 2}} %.

### Les conditions à vérifier

Tous ces calculs supposent quatre choses. Pour les vérifier, on examine les écarts entre les points et la droite, que l'on appelle les **résidus** (*residuals*). S'il ne reste que du hasard, les résidus n'ont aucune forme particulière. S'ils dessinent quelque chose, c'est que la droite a manqué un phénomène.

1. **La relation est bien une droite** (linéarité). Si les résidus forment un U, la vraie relation est courbe.
2. **Les erreurs ont partout la même ampleur.** On parle d'**homoscédasticité**. Si les résidus s'écartent de plus en plus, comme un entonnoir, la condition n'est pas remplie : c'est l'**hétéroscédasticité**.
3. **Les erreurs sont indépendantes les unes des autres.** Si un résidu positif est presque toujours suivi d'un autre positif, il y a **autocorrélation**.
4. **Les erreurs suivent une loi normale.** Trop de valeurs extrêmes indiquent un problème.

### Quand la relation n'est pas une droite

Le bénéfice d'une entreprise en croissance ne monte pas en ligne droite : il augmente de 10 % par an, donc de plus en plus vite. Sa courbe s'envole. Mais son **logarithme**, lui, augmente chaque année de la même quantité, puisque le logarithme transforme les multiplications en additions (chapitre 3). On peut donc faire la régression sur ln Y.

Selon que l'on prend le logarithme de Y, de X ou des deux, la pente se lit autrement.

| Modèle | Ce que l'on relie | Lecture de la pente |
|--------|-------|-----------------|
| **log-lin** | ln Y et X | variation de Y en pour cent, pour 1 unité de X en plus |
| **lin-log** | Y et ln X | variation de Y, quand X varie d'un certain pourcentage |
| **log-log** | ln Y et ln X | variation de Y en pour cent, pour 1 % de X en plus |

La dernière mesure, « tant de pour cent de Y pour 1 % de X », s'appelle une **élasticité**. On garde le modèle dont les résidus ressemblent le plus à du hasard.

Il arrive aussi que X ne soit pas un nombre, mais une réponse par oui ou non : le mois est-il un mois de publication des résultats ? On code 1 pour oui et 0 pour non. C'est une **variable indicatrice** (*indicator* ou *dummy variable*). La pente est alors la différence moyenne entre les deux situations.

### Une application célèbre : le CAPM

Revenons à l'usage principal de ce chapitre en finance. Un modèle très connu, le **modèle d'évaluation des actifs financiers** (*capital asset pricing model*, CAPM), affirme que le rendement attendu d'une action dépend d'une seule chose : sa sensibilité au marché. Pour l'estimer, on fait une régression, non pas sur les rendements bruts, mais sur ce qu'ils rapportent **de plus** que le placement sans risque :

$$ R_i - R_f = \alpha + \beta\,(R_m - R_f) + \varepsilon $$

R~i~ est le rendement de l'action, R~m~ celui du marché, R~f~ le taux sans risque. La pente s'appelle le **bêta**. Un bêta de 1 signifie que l'action suit le marché ; un bêta de 1,3, qu'elle amplifie ses mouvements de 30 %. L'ordonnée à l'origine s'appelle l'**alpha**. C'est ce que l'action a rapporté en plus de ce qui correspond à son risque. Selon le modèle, il devrait être nul.

Un analyste fait cette régression sur Merisier avec 60 mois de données. Voici ses résultats et leur lecture.

- **Alpha de 0,20 %, erreur standard de 0,25.** t = 0,20 ÷ 0,25 = 0,80. C'est loin de 2, la limite approximative. Rien ne prouve que Merisier rapporte plus que prévu.
- **Bêta de 1,30, erreur standard de 0,12.** t = 1,30 ÷ 0,12 = {{= 1.3/0.12 ; 1}} : le lien avec le marché est certain. Le bêta est-il différent de 1 ? (1,30 − 1) ÷ 0,12 = 2,5 : oui aussi. L'action est plus sensible que la moyenne.
- **R² de 65 %.** Le marché explique 65 % des variations de l'action. Les 35 % restants lui sont propres : ses contrats, ses accidents, ses dirigeants.

On en déduit un rendement exigé. Si le placement sans risque rapporte 3 % et si le marché rapporte en moyenne 5 % de plus, on exigera de Merisier 3 + 1,3 × 5 = **{{= 3+6.5 ; 1}} %**. Gardez ce nombre en mémoire : il resservira quand nous estimerons la valeur de l'action.

### À l'examen

{{drill:ch015}}

Une droite et huit points se calculent à la main. Mais les entreprises produisent aujourd'hui des milliards de données, et les relations y sont rarement des droites. Le dernier chapitre de cette partie présente ce que les machines savent en faire.

::: summary
- Pente = covariance ÷ variance de X : de combien Y augmente quand X augmente de 1.
- SST = SSR + SSE. **R²** = part expliquée. **SEE** = √(SSE ÷ (n − 2)) : taille typique d'une erreur. **F** = carré moyen expliqué ÷ carré moyen de l'erreur.
- Test de la pente : (pente − valeur testée) ÷ erreur standard, n − 2 degrés de liberté.
- Conditions : relation droite, erreurs de même ampleur, indépendantes, normales. On examine les **résidus**.
- Log-lin : croissance en pour cent. Log-log : élasticité.
- **CAPM** : le **bêta** est la pente, l'**alpha** l'ordonnée à l'origine, attendue nulle.
:::
