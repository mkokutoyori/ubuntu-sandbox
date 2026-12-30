## La régression : tracer une droite dans un nuage

De combien baisse un fonds quand le marché perd 1 % ? On pourrait demander au gérant. On peut aussi demander aux **données**. L'outil s'appelle la **régression linéaire** (*linear regression*).

### Une droite, deux coefficients

$$ Y_i = \alpha + \beta X_i + \varepsilon_i $$

Un taxi demande 3 euros au départ, puis 2 euros par kilomètre. Le prix d'une course est donc 3 + 2 × la distance. En réalité, un embouteillage ou un pourboire ajoutent quelques centimes imprévus. Toute la régression est là :

- le **prix** est ce que l'on veut expliquer : la variable **expliquée** Y (*dependent variable*) ;
- la **distance** sert à l'expliquer : la variable **explicative** X (*independent, explanatory variable*) ;
- les **3 euros** sont payés même pour zéro kilomètre : c'est α, l'**ordonnée à l'origine** (*intercept*) ;
- les **2 euros** sont ce qu'ajoute un kilomètre de plus : c'est β, la **pente** (*slope*) ;
- l'**embouteillage** est ε, l'**erreur** (*error*), tout ce que la distance n'explique pas.

Pour nous, Y sera le rendement du fonds et X celui du marché. Personne ne nous donne le tarif : il faut le deviner à partir des courses passées.

<figure><img src="figures/regression.svg" alt="Un nuage de points et sa droite de régression"/><figcaption>La droite qui rend la somme des carrés des écarts la plus petite possible</figcaption></figure>

La méthode des **moindres carrés ordinaires** (*ordinary least squares*, **OLS**) choisit la droite qui minimise la somme des **carrés** des écarts verticaux. Elle donne :

$$ \hat{\beta} = \frac{\text{Cov}(X,Y)}{\text{Var}(X)} = \rho\,\frac{s_Y}{s_X} \qquad \hat{\alpha} = \bar{Y} - \hat{\beta}\,\bar{X} $$

Tiens, cette pente… C'est exactement le **bêta** du MEDAF. Il n'y a pas de hasard.

{{let X = [-2,-1,1,2,5]}}
{{let Y = [-3,-1,2,2,5]}}
{{let bh = sampleCovariance(X,Y)/sampleVariance(X)}}
{{let ah = mean(Y)-bh*mean(X)}}
À la main, avec cinq mois : marché −2, −1, 1, 2, 5 ; fonds −3, −1, 2, 2, 5. Les moyennes valent {{= mean(X) ; 0}} et {{= mean(Y) ; 0}}. La covariance vaut {{= sampleCovariance(X,Y) ; 2}}, la variance du marché {{= sampleVariance(X) ; 2}}. Donc β = **{{= bh ; 3}}** et α = 1 − {{= bh ; 3}} × 1 = **{{= ah ; 3}}**.

### La droite est-elle bonne ? Le R²

Sans rien savoir du marché, vous prédiriez le rendement moyen du fonds, chaque mois. Vous vous tromperiez, et la somme de vos erreurs au carré vaudrait, disons, 100. Avec la droite, vous vous trompez encore, mais moins : 30. La droite a donc supprimé 70 % de votre ignorance. Ce **70 %** est le **R²**.

$$ TSS = ESS + RSS $$

- **TSS** (*total sum of squares*) : les 100, toute la dispersion ;
- **ESS** (*explained sum of squares*) : les 70, la part expliquée par la droite ;
- **RSS** (*residual sum of squares*) : les 30 qui restent.

$$ R^2 = \frac{ESS}{TSS} = 1 - \frac{RSS}{TSS} $$

Avec **une seule** variable explicative, R² est le **carré de la corrélation**. Un fonds dont la corrélation au marché est 0,9 a un R² de 0,81.

### Tester la pente

{{let tb = 0.8/0.25}}
La pente estimée vient d'un échantillon. Est-elle vraiment différente de zéro ? Même recette qu'au chapitre précédent, avec **n − 2** degrés de liberté (nous avons estimé deux coefficients) :

$$ t = \frac{\hat{\beta} - \beta_0}{\text{erreur type}(\hat{\beta})} $$

Une pente de 0,8 avec une erreur type de 0,25 donne t = **{{= tb ; 1}}** contre l'hypothèse « β = 0 ». Significatif. Mais contre l'hypothèse « β = **1** » : (0,8 − 1) ÷ 0,25 = **{{= -0.2/0.25 ; 1}}**. On ne peut pas exclure que ce fonds suive exactement le marché. Lisez toujours **quelle** hypothèse on teste !

### Plusieurs variables

$$ Y = \alpha + \beta_1X_1 + \beta_2X_2 + \dots + \beta_kX_k + \varepsilon $$

β~1~ mesure maintenant l'effet de X~1~ **toutes choses égales par ailleurs** (*holding the other variables constant*). On parle de coefficient **partiel**.

::: warning
Ajouter une variable ne fait **jamais** baisser le R². Même la pointure du trader ! On utilise donc le **R² ajusté** (*adjusted R²*), qui pénalise les variables inutiles :

$$ \bar{R}^2 = 1 - \frac{n-1}{n-k-1}\,(1-R^2) $$
:::

Avec n = 60, k = 5 et R² = 0,40 : 1 − 59/54 × 0,60 = **{{= 1-59/54*0.6 ; 3}}**.

Pour tester **toutes** les pentes d'un coup (« sont-elles toutes nulles ? »), on compare deux modèles : l'un avec les variables, l'autre sans. Les retirer augmente toujours un peu l'erreur. La question est de savoir si l'augmentation est **grande**, par rapport à l'erreur ordinaire du modèle. C'est le **test F** :

$$ F = \frac{(RSS_R - RSS_U)/q}{RSS_U/(n-k-1)} $$

*RSS~R~* est le résidu du modèle **restreint**, sans les *q* variables testées ; *RSS~U~* celui du modèle complet.

### Quand la régression ment

Une régression peut donner de beaux chiffres, et se tromper. Voici cinq façons d'y arriver.

**On a oublié quelqu'un.** Inès explique les salaires par l'âge, et trouve que chaque année rapporte 900 euros. Elle a oublié l'expérience, qui augmente avec l'âge. L'âge a reçu tout le mérite, y compris celui de l'expérience : son coefficient est trop grand, il est **biaisé**. C'est la **variable omise** (*omitted variable*). Si la variable oubliée n'avait aucun lien avec l'âge, il n'y aurait pas de biais.

**La précision change en route.** On explique les dépenses de vacances par le revenu. Les ménages modestes dépensent tous à peu près la même somme ; chez les riches, il y a l'avare et le prodigue. Les erreurs sont petites à gauche du graphique, énormes à droite. C'est l'**hétéroscédasticité** (*heteroskedasticity*). La pente reste juste en moyenne, mais l'erreur type annoncée est fausse, et les tests avec elle.

**Deux explications se ressemblent trop.** On explique le prix d'un appartement par sa surface en mètres carrés **et** par son nombre de pièces. Les deux grandissent ensemble. Le modèle prédit très bien, mais il ne sait pas à laquelle attribuer le mérite : aucune ne paraît significative. C'est la **multicolinéarité** (*multicollinearity*).

**L'erreur d'hier annonce celle d'aujourd'hui.** Le modèle s'est trompé vers le haut en mars, en avril, en mai… Les erreurs ne sont plus indépendantes : c'est l'**autocorrélation** des résidus (*autocorrelation*).

**Un point fait la loi.** Quarante-neuf fonds ordinaires, et un fonds qui a gagné 300 %. La droite se tord pour s'approcher de lui. C'est une **valeur aberrante** (*outlier*).

Le tableau les range, avec leurs remèdes :

| Maladie | Symptôme | Conséquence | Remède |
|---------|----------|-------------|--------|
| **variable omise** (*omitted variable*) | une cause importante manque, et elle est **corrélée** à X | coefficients **biaisés** | l'ajouter |
| **hétéroscédasticité** (*heteroskedasticity*) | la dispersion des résidus varie | coefficients sans biais, mais **erreurs types fausses** | erreurs types robustes (White) |
| **multicolinéarité** (*multicollinearity*) | les variables explicatives se ressemblent trop | erreurs types énormes : bon R², mais rien n'est significatif | retirer une variable |
| **autocorrélation** des résidus | l'erreur d'hier annonce celle d'aujourd'hui | erreurs types fausses | erreurs types adaptées, meilleur modèle |
| **valeurs aberrantes** (*outliers*) | un point tire la droite à lui seul | coefficients instables | examiner le point (distance de **Cook**) |

- **L'hétéroscédasticité** se cherche dans les erreurs elles-mêmes. On les élève au carré, et l'on regarde si les variables savent prévoir leur taille. Si oui, l'erreur dépend du niveau de X. C'est le **test de White** : on régresse les carrés des résidus sur les variables, leurs carrés et leurs produits, et la statistique n × R² suit un khi-deux.
- **La multicolinéarité** se cherche entre les variables. Peut-on deviner la surface d'un appartement à partir des autres variables ? Si on y arrive avec un R² de 0,9, il ne reste que 10 % d'information propre à la surface. Le **VIF** (*variance inflation factor*) est l'inverse de ce reste : 1 ÷ (1 − R~j~²) = 1 ÷ 0,1 = **10**. La variance de son coefficient est multipliée par 10. Au-delà de ce niveau, on s'inquiète.
- **Le point qui fait la loi** se démasque en le retirant : de combien la droite bouge-t-elle ? La **distance de Cook** mesure ce déplacement, point par point.

::: remember
**Biais** : variable omise. **Erreurs types fausses** : hétéroscédasticité et autocorrélation. **Erreurs types énormes** : multicolinéarité.
:::

Et entre un modèle trop simple, **biaisé**, et un modèle trop riche, qui apprend le bruit ? C'est le **compromis biais-variance** (*bias-variance tradeoff*). On le règle par validation sur des données **non utilisées** pour l'estimation. Nous y reviendrons au chapitre 18.

### Lire une sortie de logiciel

Un ordinateur vous rendra ceci. Un énoncé aussi, avec quelques cases effacées.

{{let xr2 = 1-80/200}}
| Régression sur 3 variables, 64 observations | |
|---|---:|
| TSS | 200 |
| RSS | 80 |
| R² | ? |
| F | ? |

Remplissons :

- ESS = 200 − 80 = **120** ; R² = 120 ÷ 200 = **{{= xr2 ; 2}}** ;
- degrés de liberté du résidu : 64 − 3 − 1 = **60** ;
- F = (120 ÷ 3) ÷ (80 ÷ 60) = **{{= 40/(80/60) ; 0}}**. Le seuil à 5 % est de 2,76 : le modèle explique quelque chose ;
- erreur type de la régression (*standard error of the regression*) : √(80 ÷ 60) = **{{= sqrt(80/60) ; 2}}**.

### Ces deux variables servent-elles à quelque chose ?

Inès retire deux des trois variables. Le résidu passe de 80 à 92. Ont-elles mérité leur place ?

$$ F = \frac{(92-80)/2}{80/60} $$

F = **{{= 6/(80/60) ; 2}}**, contre un seuil de 3,15 à (2 ; 60) degrés. On rejette : ensemble, elles apportent quelque chose. Notez le mot **ensemble**. Il est tout à fait possible qu'aucune des deux ne soit significative seule, si elles se ressemblent.

### L'intervalle autour d'une pente

{{let xci = [0.88-2*0.05,0.88+2*0.05]}}
Une pente de 0,88, une erreur type de 0,05, 62 observations : avec 60 degrés, le seuil de Student est de 2,00. Intervalle à 95 % : 0,88 ± 2,00 × 0,05, soit de **{{= xci[0] ; 2}}** à **{{= xci[1] ; 2}}**. Il ne contient ni 0 ni 1. Ce fonds suit le marché, **et** il le suit de façon atténuée. Un seul intervalle répond à toutes les hypothèses à la fois : c'est l'outil du paresseux intelligent.

### Regarder les résidus

Avant de croire une régression, on trace ses résidus. Ils devraient ressembler à une pluie sans dessin.

| On voit… | On soupçonne… |
|----------|----------------|
| un entonnoir qui s'ouvre | l'hétéroscédasticité |
| une courbe en U | une relation qui n'est pas une droite |
| de longues vagues | l'autocorrélation |
| un point tout seul, très loin | une valeur aberrante |

::: warning
Un R² élevé n'est **pas** une preuve de qualité, et ne dit rien de la **cause**. Les ventes de glaces expliquent très bien les noyades. Il fait seulement chaud.
:::

### Choisir les variables, réparer les poids

Vous avez vingt variables candidates. Deux méthodes classiques :

- **du général au particulier** (*general-to-specific*) : on met tout, on retire la variable dont la statistique *t* est la plus faible, on recommence, jusqu'à ce que toutes soient significatives ;
- la **validation croisée** à *m* blocs (*m-fold cross-validation*) : on estime chaque modèle sur *m* − 1 blocs, on mesure son erreur sur le dernier, on fait tourner, et l'on garde le modèle dont l'erreur totale est la plus petite.

La première garde souvent trop de variables : peu de biais, mais plus de variance. La seconde choisit en général un modèle plus petit.

Et l'hétéroscédasticité ? On peut corriger les erreurs types (White), transformer les données, par exemple avec un logarithme, ou utiliser les **moindres carrés pondérés** (*weighted least squares*, **WLS**) : on divise chaque observation par son écart type, pour que les plus bruyantes parlent moins fort.

### À l'examen

{{drill:ch15}}

::: summary
- **OLS** : β = Cov ÷ Var(X) ; α = Ȳ − βX̄. La droite passe par le point moyen.
- **R²** = part expliquée = ρ² avec une seule variable. **R² ajusté** pour comparer des modèles.
- Test t avec n − 2 degrés (ou n − k − 1) ; attention à l'hypothèse testée. Test **F** pour plusieurs pentes.
- Omission : biais. Hétéroscédasticité : erreurs types fausses, **White**. Multicolinéarité : **VIF** > 10.
- F de la régression = (ESS ÷ k) ÷ (RSS ÷ (n − k − 1)). Un intervalle de confiance teste toutes les hypothèses à la fois.
:::
