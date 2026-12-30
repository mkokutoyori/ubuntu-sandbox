## Plusieurs variables à la fois

Une variable, c'est un musicien. Un portefeuille, c'est un orchestre. Ce qui compte n'est plus seulement comment chacun joue, mais s'ils jouent **ensemble**.

### Tables conjointes

Voici les probabilités du rendement d'une action (X) et de l'état de l'économie (Y) :

| | X = −10 % | X = +5 % | X = +20 % | **Total** |
|---|:---:|:---:|:---:|:---:|
| **Récession** | 0,15 | 0,05 | 0 | **0,20** |
| **Croissance** | 0,05 | 0,45 | 0,30 | **0,80** |
| **Total** | **0,20** | **0,50** | **0,30** | **1** |

- L'intérieur est la loi **conjointe** (*joint*).
- Les totaux sont les lois **marginales** (*marginal*). Elles sont dans la marge, d'où leur nom.
- Une ligne divisée par son total est une loi **conditionnelle** (*conditional*). En récession : 0,75, 0,25 et 0.

L'**espérance conditionnelle** en récession vaut 0,75 × (−10) + 0,25 × 5 = **{{= -7.5+1.25 ; 2}} %**. En croissance : **{{= (0.05*-10+0.45*5+0.3*20)/0.8 ; 2}} %**. Et la moyenne de tout cela : **{{= -2+2.5+6 ; 1}} %**.

X et Y sont **indépendants** seulement si **chaque** case est le produit de ses totaux. Ici, 0,20 × 0,20 = 0,04, et non 0,15. Ils ne le sont pas.

### Covariance et corrélation

$$ \text{Cov}(X,Y) = E(XY) - E(X)E(Y) \qquad \rho = \frac{\text{Cov}(X,Y)}{\sigma_X\,\sigma_Y} $$

Ce sont les deux mesures du chapitre 6, avec le glacier et la vendeuse de parapluies. La première formule donne exactement le même résultat que « la moyenne des produits des écarts », en moins de calculs : on fait la moyenne des produits, E(XY), puis on retire le produit des moyennes. Le glacier et sa voisine : E(XY) = (20 × (−4) + (−4) × 20) ÷ 2 = −80, moins 8 × 8 = 64, soit **−144**. Le même nombre.

Pour une somme pondérée :

$$ \text{Var}(aX+bY) = a^2\sigma_X^2 + b^2\sigma_Y^2 + 2ab\,\text{Cov}(X,Y) $$

Vous reconnaissez la formule du portefeuille du chapitre 6. Pour une **différence** X − Y, le dernier terme devient **négatif** : une forte corrélation réduit le risque d'une couverture.

::: error
« La corrélation est nulle, donc les deux variables sont indépendantes. » Non ! Prenez X = −1, 0 ou 1, et Y = X². Y est **entièrement** déterminé par X, et pourtant leur corrélation est zéro. La corrélation ne voit que les relations **linéaires**.
:::

L'inverse est vrai : l'indépendance entraîne une corrélation nulle. Seule exception agréable : pour deux variables qui suivent **ensemble** une loi normale, corrélation nulle et indépendance se valent.

### Variables i.i.d.

Vous lirez souvent *i.i.d.* : **indépendantes et identiquement distribuées** (*independent and identically distributed*). Comme des lancers successifs du même dé. Dans ce cas, pour une somme de *n* variables :

$$ E(\text{somme}) = n\mu \qquad \text{Var}(\text{somme}) = n\sigma^2 \qquad \sigma(\text{somme}) = \sqrt{n}\,\sigma $$

Et voilà d'où venait la **règle de la racine du temps** du chapitre 2 : les rendements quotidiens sont supposés i.i.d. Si les jours se ressemblent trop (corrélation positive d'un jour à l'autre), la vraie volatilité est **plus grande** que ce que donne la règle.

### La covariance, depuis une table

Reprenons notre tableau, et codons l'économie : Y = 1 en croissance, 0 en récession. Trois calculs suffisent.

{{let xEX = 6.5}}
{{let xEXY = 0.05*-10+0.45*5+0.3*20}}
{{let xVX = 0.2*100+0.5*25+0.3*400-42.25}}
1. E(X) = 0,2 × (−10) + 0,5 × 5 + 0,3 × 20 = **{{= xEX ; 1}}** ; E(Y) = **0,8**.
2. E(XY) : on ne garde que les cases où Y = 1. 0,05 × (−10) + 0,45 × 5 + 0,30 × 20 = **{{= xEXY ; 2}}**.
3. Covariance : {{= xEXY ; 2}} − {{= xEX ; 1}} × 0,8 = **{{= xEXY-xEX*0.8 ; 2}}**.

Pour la corrélation, il faut encore les écarts types : √{{= xVX ; 2}} = {{= sqrt(xVX) ; 1}} pour X, et √(0,8 × 0,2) = 0,4 pour Y. Donc ρ = {{= xEXY-xEX*0.8 ; 2}} ÷ ({{= sqrt(xVX) ; 1}} × 0,4) = **{{= (xEXY-xEX*0.8)/(sqrt(xVX)*0.4) ; 2}}**. L'action et l'économie sont bien dans le même orchestre.

### Trois musiciens et plus

Avec trois actifs, on additionne trois variances et **trois** covariances, chacune comptée deux fois. Pour ne rien oublier, dessinez la **matrice** : les variances sur la diagonale, les covariances ailleurs, et l'on additionne toutes les cases, multipliées par les poids de la ligne et de la colonne.

{{let xw3 = [0.5,0.3,0.2]}}
{{let xs3 = [20,10,30]}}
{{let xr3 = [[1,0.3,0.5],[0.3,1,0],[0.5,0,1]]}}
{{let xc3 = (i,j) => xw3[i]*xw3[j]*xs3[i]*xs3[j]*xr3[i][j]}}
{{let xt3 = [0,1,2].reduce((s,i)=>s+[0,1,2].reduce((t,j)=>t+xc3(i,j),0),0)}}
Poids de 50, 30 et 20 % ; risques de 20, 10 et 30 % ; corrélations de 0,3 (A et B), 0,5 (A et C) et 0 (B et C) :

| | A | B | C |
|---|:---:|:---:|:---:|
| **A** | {{= xc3(0,0) ; 0}} | {{= xc3(0,1) ; 0}} | {{= xc3(0,2) ; 0}} |
| **B** | {{= xc3(1,0) ; 0}} | {{= xc3(1,1) ; 0}} | {{= xc3(1,2) ; 0}} |
| **C** | {{= xc3(2,0) ; 0}} | {{= xc3(2,1) ; 0}} | {{= xc3(2,2) ; 0}} |

La somme des neuf cases vaut {{= xt3 ; 0}}, et le risque du portefeuille √{{= xt3 ; 0}} = **{{= sqrt(xt3) ; 1}} %**. Cette grille vous évitera l'erreur la plus fréquente : oublier le « deux fois ».

### Deviner l'un quand on connaît l'autre

Si X et Y suivent **ensemble** une loi normale, connaître X améliore la prévision de Y :

$$ E(Y \mid X) = \mu_Y + \rho\,\frac{\sigma_Y}{\sigma_X}\,(X-\mu_X) \qquad \text{Var}(Y \mid X) = \sigma_Y^2\,(1-\rho^2) $$

Un fonds rapporte 6 % en moyenne (σ = 15 %), le marché 5 % (σ = 12 %), et leur corrélation est de 0,8. Le marché chute de 10 %. On attend du fonds : 6 + 0,8 × 15/12 × (−10 − 5) = **{{= 6+0.8*15/12*-15 ; 0}} %**, avec une incertitude réduite à 15 × √(1 − 0,64) = **{{= 15*0.6 ; 0}} %** au lieu de 15.

Vous venez de faire une régression sans le savoir. Le mot viendra au chapitre 15.

### Les cousins de la covariance

La covariance décrit les jours ordinaires. Pour les extrêmes, il existe des moments **croisés** d'ordre supérieur :

- **Quand le marché s'affole, mon fonds a-t-il tendance à baisser ?** Un fonds peut monter et descendre tranquillement les jours calmes, et perdre à chaque grande secousse. C'est ce que voit la **coasymétrie** (*coskewness*).
- **Les journées folles tombent-elles en même temps ?** Deux actions peuvent faire chacune un saut de 8 % par an. Le même jour, c'est un désastre pour qui possède les deux ; à six mois d'écart, c'est supportable. C'est ce que voit la **cokurtosis** (*cokurtosis*).

Deux actifs peuvent avoir une corrélation modeste et s'effondrer ensemble. Demandez à LTCM.

### À l'examen

{{drill:ch13}}

::: summary
- **Conjointe** à l'intérieur, **marginales** dans la marge, **conditionnelle** = ligne ÷ total.
- Indépendance : **toutes** les cases sont des produits.
- ρ = Cov ÷ (σ~X~σ~Y~), entre −1 et +1. Corrélation nulle **n'implique pas** indépendance.
- Var(X − Y) : le terme de covariance est **soustrait**.
- i.i.d. : la variance grandit comme **n**, l'écart type comme **√n**.
- **Matrice de covariance** : on additionne toutes les cases, chaque covariance deux fois.
- Loi normale conjointe : connaître X réduit la variance de Y à **σ~Y~²(1 − ρ²)**.
:::
