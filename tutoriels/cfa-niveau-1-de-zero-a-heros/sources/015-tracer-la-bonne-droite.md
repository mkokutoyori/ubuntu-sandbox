## Tracer la bonne droite

Quand le marché monte de 1 %, de combien monte Merisier ? On place les couples de rendements sur un graphique, et l'on cherche la droite qui passe au plus près du nuage. Vous avez peut-être déjà fait cela sous le nom d'apprentissage automatique. Ici, on ne cherche pas seulement à prédire : on veut savoir **à quel point on peut y croire**.

### Le modèle

$$ Y_i = b_0 + b_1 X_i + \varepsilon_i $$

- Y : la variable **expliquée** (*dependent*), le rendement de Merisier ;
- X : la variable **explicative** (*independent*), le rendement du marché ;
- b~0~ : l'**ordonnée à l'origine** (*intercept*) ;
- b~1~ : la **pente** (*slope*) ;
- ε : l'**erreur**, tout ce que la droite n'explique pas.

La méthode des **moindres carrés** (*least squares*) choisit la droite qui minimise la somme des carrés des écarts verticaux. Pour une seule variable, la solution est connue :

$$ b_1 = \frac{Cov(X,Y)}{Var(X)} \qquad b_0 = \bar Y - b_1 \bar X $$

{{let X = [2,-3,5,1,-1,4,6,-2]}}
{{let Y = [3,-5,6,2,0,4,9,-3]}}
{{let b1 = sampleCovariance(X,Y)/sampleVariance(X)}}
{{let b0 = mean(Y)-b1*mean(X)}}
{{let sst = sampleVariance(Y)*7}}
{{let sse = Y.reduce((s,y,i)=>s+(y-b0-b1*X[i])**2,0)}}
{{let see = sqrt(sse/6)}}
{{let sb1 = see/sqrt(sampleVariance(X)*7)}}

Huit mois de données :

| Marché (%) | 2 | −3 | 5 | 1 | −1 | 4 | 6 | −2 |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Merisier (%) | 3 | −5 | 6 | 2 | 0 | 4 | 9 | −3 |

Covariance : {{= sampleCovariance(X,Y) ; 3}}. Variance du marché : {{= sampleVariance(X) ; 3}}. Pente : **{{= b1 ; 3}}**. Ordonnée : {{= mean(Y) ; 1}} − {{= b1 ; 3}} × {{= mean(X) ; 1}} = **{{= b0 ; 3}}**.

On lit : « quand le marché fait 1 point de plus, Merisier en fait en moyenne {{= b1 ; 2}} de plus ». La droite passe toujours par le point des moyennes.

### Quatre hypothèses, et comment les voir trahies

1. **Linéarité** : la vraie relation est une droite.
2. **Homoscédasticité** : la variance des erreurs est la même partout.
3. **Indépendance** : une erreur n'aide pas à deviner la suivante.
4. **Normalité** des erreurs.

On les vérifie en regardant les **résidus** (*residuals*), les écarts entre les points et la droite. De bons résidus ressemblent à du bruit.

| Ce que montrent les résidus | Hypothèse violée |
|-----------------------------|------------------|
| une courbe en U | linéarité |
| un entonnoir qui s'ouvre | homoscédasticité (on parle d'**hétéroscédasticité**) |
| des vagues, ou un motif de saison | indépendance (**autocorrélation**) |
| beaucoup de valeurs extrêmes | normalité |

Un modèle dont les résidus ont une forme a laissé de l'information sur la table.

### Le modèle explique-t-il quelque chose ?

On découpe la variation totale de Y en deux :

$$ \underbrace{SST}_{\text{totale}} = \underbrace{SSR}_{\text{expliquée}} + \underbrace{SSE}_{\text{résiduelle}} $$

Ce découpage tient dans un tableau d'**analyse de la variance** (*ANOVA*) :

| Source | Degrés de liberté | Somme des carrés | Carré moyen |
|--------|:---:|:---:|:---:|
| Régression | 1 | {{= sst-sse ; 2}} | {{= sst-sse ; 2}} |
| Erreur | n − 2 = 6 | {{= sse ; 2}} | {{= sse/6 ; 3}} |
| Total | n − 1 = 7 | {{= sst ; 2}} | |

- Le **coefficient de détermination** : R² = SSR ÷ SST = **{{= (sst-sse)/sst*100 ; 1}} %**. C'est la part de la variation de Merisier expliquée par le marché. Avec une seule variable, c'est aussi le carré de la corrélation.
- La **statistique F** : MSR ÷ MSE = **{{= (sst-sse)/(sse/6) ; 1}}**. Elle teste si le modèle explique quoi que ce soit.
- L'**erreur type de l'estimation** (*standard error of the estimate*, SEE) : √MSE = **{{= see ; 2}} %**. La taille typique d'une erreur de prévision.

### Croire à la pente

La pente aussi est une estimation. On la teste : est-elle différente de zéro ?

$$ t = \frac{b_1 - 0}{s_{b_1}} $$

L'erreur standard de la pente est de {{= sb1 ; 4}} ; t = **{{= b1/sb1 ; 1}}**, très au-dessus de {{= studentQuantile(0.975,6) ; 3}} (6 degrés de liberté). La pente est significative. Avec une seule variable, F = t².

::: warning
Lisez l'hypothèse testée. « La pente est-elle différente de **1** ? » donne t = ({{= b1 ; 3}} − 1) ÷ {{= sb1 ; 4}} = {{= (b1-1)/sb1 ; 2}}. Même droite, question différente, conclusion différente.
:::

### Prévoir, avec une marge

Si le marché fait 3 %, la prévision est {{= b0 ; 3}} + {{= b1 ; 3}} × 3 = **{{= b0+3*b1 ; 2}} %**.

{{let sf = see*sqrt(1+1/8+(3-mean(X))**2/(sampleVariance(X)*7))}}
L'intervalle de prévision (*prediction interval*) est plus large que l'erreur type : il ajoute l'incertitude sur la droite elle-même.

$$ s_f = SEE\sqrt{1 + \frac1n + \frac{(X_f - \bar X)^2}{(n-1)s_X^2}} $$

Ici s~f~ = {{= sf ; 2}} %, et l'intervalle à 95 % va de {{= b0+3*b1-studentQuantile(0.975,6)*sf ; 2}} % à {{= b0+3*b1+studentQuantile(0.975,6)*sf ; 2}} %. Remarquez le terme (X~f~ − X̄)² : plus on s'éloigne des données connues, plus on navigue à vue.

### Quand la droite est courbe

On garde la régression linéaire, et l'on **transforme** les données :

| Modèle | Forme | La pente se lit |
|--------|-------|-----------------|
| **log-lin** | ln Y = b~0~ + b~1~X | variation **relative** de Y pour 1 unité de X |
| **lin-log** | Y = b~0~ + b~1~ ln X | variation de Y pour une variation relative de X |
| **log-log** | ln Y = b~0~ + b~1~ ln X | une **élasticité** : % contre % |

Une croissance composée est droite en log-lin : c'est l'échelle logarithmique de vos graphiques de charge. On choisit la forme dont les résidus ressemblent le plus à du bruit, et dont F et R² sont les plus élevés.

Et si X vaut 0 ou 1 (« un dimanche ou non ») ? C'est une variable **indicatrice** (*indicator*, *dummy*). La pente est alors la différence entre les deux moyennes.

### L'application vedette : estimer le CAPM

Le **modèle d'évaluation des actifs financiers** (*capital asset pricing model*, CAPM) dit que le rendement attendu d'un actif, au-dessus du taux sans risque, est proportionnel à celui du marché :

$$ R_i - R_f = \alpha + \beta\,(R_m - R_f) + \varepsilon $$

C'est une régression. La pente β, le **bêta**, mesure la sensibilité au marché. L'ordonnée α, l'**alpha**, est ce que l'actif a rapporté en plus de ce que le modèle attendait. Le CAPM prévoit un alpha **nul**.

Supposons une régression sur 60 mois : alpha de 0,20 % avec une erreur standard de 0,25 ; bêta de 1,30 avec une erreur de 0,12 ; R² de 65 %.

- α : t = 0,20 ÷ 0,25 = 0,80. **Pas significatif.** Octave n'a pas trouvé de mine d'or.
- β : t = 1,30 ÷ 0,12 = {{= 1.3/0.12 ; 1}}. Significatif. Et différent de 1 : 0,30 ÷ 0,12 = 2,5, oui aussi. Merisier amplifie le marché.
- R² : 65 % des mouvements viennent du marché ; 35 % sont propres à l'entreprise.

Avec un taux sans risque de 3 % et une prime de marché de 5 %, le rendement exigé sur Merisier serait de 3 + 1,3 × 5 = **{{= 3+6.5 ; 1}} %**. Nous nous resservirons de ce nombre.

### À l'examen

{{drill:ch015}}

::: summary
- Pente = covariance ÷ variance de X. La droite passe par les moyennes.
- Hypothèses : linéarité, variance constante, indépendance, normalité des **erreurs**. On regarde les résidus.
- **R²** = part expliquée = SSR ÷ SST. **SEE** = √(SSE ÷ (n − 2)). **F** = MSR ÷ MSE.
- Test d'un coefficient : (estimation − hypothèse) ÷ erreur standard, avec n − 2 degrés.
- Log-lin : croissance. Log-log : élasticité.
- **CAPM** : la pente est le bêta, l'ordonnée est l'alpha, attendu nul.
:::
