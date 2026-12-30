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


Huit mois de données :

| Marché (%) | 2 | −3 | 5 | 1 | −1 | 4 | 6 | −2 |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Merisier (%) | 3 | −5 | 6 | 2 | 0 | 4 | 9 | −3 |

Covariance : 15,000. Variance du marché : 11,143. Pente : **1,346**. Ordonnée : 2,0 − 1,346 × 1,5 = **−0,019**.

On lit : « quand le marché fait 1 point de plus, Merisier en fait en moyenne 1,35 de plus ». La droite passe toujours par le point des moyennes.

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
| Régression | 1 | 141,35 | 141,35 |
| Erreur | n − 2 = 6 | 6,65 | 1,109 |
| Total | n − 1 = 7 | 148,00 | |

- Le **coefficient de détermination** : R² = SSR ÷ SST = **95,5 %**. C'est la part de la variation de Merisier expliquée par le marché. Avec une seule variable, c'est aussi le carré de la corrélation.
- La **statistique F** : MSR ÷ MSE = **127,5**. Elle teste si le modèle explique quoi que ce soit.
- L'**erreur type de l'estimation** (*standard error of the estimate*, SEE) : √MSE = **1,05 %**. La taille typique d'une erreur de prévision.

### Croire à la pente

La pente aussi est une estimation. On la teste : est-elle différente de zéro ?

$$ t = \frac{b_1 - 0}{s_{b_1}} $$

L'erreur standard de la pente est de 0,1192 ; t = **11,3**, très au-dessus de 2,447 (6 degrés de liberté). La pente est significative. Avec une seule variable, F = t².

::: warning
Lisez l'hypothèse testée. « La pente est-elle différente de **1** ? » donne t = (1,346 − 1) ÷ 0,1192 = 2,90. Même droite, question différente, conclusion différente.
:::

### Prévoir, avec une marge

Si le marché fait 3 %, la prévision est −0,019 + 1,346 × 3 = **4,02 %**.

L'intervalle de prévision (*prediction interval*) est plus large que l'erreur type : il ajoute l'incertitude sur la droite elle-même.

$$ s_f = SEE\sqrt{1 + \frac1n + \frac{(X_f - \bar X)^2}{(n-1)s_X^2}} $$

Ici s~f~ = 1,13 %, et l'intervalle à 95 % va de 1,25 % à 6,79 %. Remarquez le terme (X~f~ − X̄)² : plus on s'éloigne des données connues, plus on navigue à vue.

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
- β : t = 1,30 ÷ 0,12 = 10,8. Significatif. Et différent de 1 : 0,30 ÷ 0,12 = 2,5, oui aussi. Merisier amplifie le marché.
- R² : 65 % des mouvements viennent du marché ; 35 % sont propres à l'entreprise.

Avec un taux sans risque de 3 % et une prime de marché de 5 %, le rendement exigé sur Merisier serait de 3 + 1,3 × 5 = **9,5 %**. Nous nous resservirons de ce nombre.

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
**Question 1, réponse A** *(Q8)*. La pente vaut 1,2 ; 11 − 1,2 × 8.

**B** : On a divisé par la pente au lieu de multiplier.\
**C** : C'est la valeur de la pente, pas celle de l'ordonnée.
:::

::: exam-answer
**Question 2, réponse A** *(Q8)*. 380 ÷ 500, et la racine de 120 ÷ 30.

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

::: summary
- Pente = covariance ÷ variance de X. La droite passe par les moyennes.
- Hypothèses : linéarité, variance constante, indépendance, normalité des **erreurs**. On regarde les résidus.
- **R²** = part expliquée = SSR ÷ SST. **SEE** = √(SSE ÷ (n − 2)). **F** = MSR ÷ MSE.
- Test d'un coefficient : (estimation − hypothèse) ÷ erreur standard, avec n − 2 degrés.
- Log-lin : croissance. Log-log : élasticité.
- **CAPM** : la pente est le bêta, l'ordonnée est l'alpha, attendu nul.
:::
