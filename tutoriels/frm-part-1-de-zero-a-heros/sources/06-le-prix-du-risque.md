## Le prix du risque : le MEDAF

« Si je dois prendre un risque, je veux être payé pour », dit Malik. Il a raison. Mais payé **combien** ? Et pour **quel** risque ? Deux théories, qui ont valu des prix Nobel à leurs auteurs, répondent à la question.

### Ne pas mettre tous ses œufs…

En 1952, Harry Markowitz met en équations le conseil de toutes les grands-mères. Prenons deux actifs, de poids *w~A~* et *w~B~*. Le rendement espéré du mélange est une simple moyenne :

$$ E(R_p) = w_A E(R_A) + w_B E(R_B) $$

Mais le **risque**, mesuré par l'écart type, n'en est **pas** une :

$$ \sigma_p^2 = w_A^2\sigma_A^2 + w_B^2\sigma_B^2 + 2\,w_A w_B\,\rho\,\sigma_A\sigma_B $$

Tout se joue dans ρ, la **corrélation**, qui va de −1 à +1. Prenons 60 % d'un actif A (rendement 8 %, risque 20 %) et 40 % d'un actif B (4 %, 10 %) :

{{let sp = (rho) => sqrt(0.36*0.04+0.16*0.01+2*0.6*0.4*rho*0.02)}}
| Corrélation | Risque du portefeuille |
|:-----------:|:----------------------:|
| +1 | {{= sp(1)*100 ; 1}} % |
| +0,3 | {{= sp(0.3)*100 ; 1}} % |
| 0 | {{= sp(0)*100 ; 1}} % |
| −1 | {{= sp(-1)*100 ; 1}} % |

Le rendement espéré, lui, reste de 0,6 × 8 + 0,4 × 4 = **{{= 0.6*8+0.4*4 ; 1}} %** dans les quatre cas ! Avec une corrélation inférieure à 1, on réduit le risque **sans rien payer**. C'est le seul repas gratuit de la finance.

::: remember
Dès que **ρ < 1**, le risque du portefeuille est **inférieur** à la moyenne des risques. C'est la **diversification**.
:::

### La frontière efficiente

Si l'on essaie tous les mélanges possibles de tous les actifs, on obtient un nuage. Son bord supérieur est la **frontière efficiente** (*efficient frontier*) : les portefeuilles qui donnent le meilleur rendement pour chaque niveau de risque.

<figure><img src="figures/frontiere-efficiente.svg" alt="La frontière efficiente et la droite de marché"/><figcaption>La droite touche la frontière en un seul point : le portefeuille de marché</figcaption></figure>

Ajoutez un actif sans risque. On peut alors en mélanger un peu avec le meilleur portefeuille risqué, et voyager le long d'une **droite** : la **droite de marché des capitaux** (*capital market line*, CML).

$$ E(R_p) = R_f + \left(\frac{E(R_M)-R_f}{\sigma_M}\right)\sigma_p $$

Sa pente a un nom que vous connaissez peut-être : c'est le ratio de Sharpe du marché.

### Deux sortes de risque

Un incendie détruit l'usine de Verrières SA. Cela ne concerne que Verrières : c'est le risque **spécifique** (*specific, idiosyncratic*). En possédant cent entreprises, on le noie.

Une récession touche tout le monde. C'est le risque **systématique** (*systematic*). On a beau posséder mille entreprises, il reste.

::: remember
**Le marché ne paie que le risque que l'on ne peut pas diversifier.** Prendre un risque spécifique, c'est travailler gratuitement.
:::

### Le bêta et le MEDAF

Le **bêta** (*beta*) mesure la sensibilité d'un actif aux mouvements du marché :

$$ \beta_i = \frac{\text{Cov}(R_i,R_M)}{\sigma_M^2} = \rho_{i,M}\,\frac{\sigma_i}{\sigma_M} $$

β = 1 : l'actif bouge comme le marché. β = 1,5 : il amplifie. β = 0 : il l'ignore.

Le **MEDAF** (*capital asset pricing model*, **CAPM**) en déduit le rendement que l'on doit exiger :

$$ E(R_i) = R_f + \beta_i\,[E(R_M)-R_f] $$

Le terme entre crochets est la **prime de risque du marché** (*equity risk premium*). Exemple : taux sans risque 3 %, rendement attendu du marché 8 %, action de volatilité 30 %, marché de volatilité 18 %, corrélation 0,6.

{{let b = 0.6*30/18}}
- bêta = 0,6 × 30 ÷ 18 = **{{= b ; 1}}** ;
- rendement exigé = 3 % + {{= b ; 1}} × (8 % − 3 %) = **{{= 3+b*5 ; 1}} %**.

Surprise : cette action est bien plus volatile que le marché (30 contre 18), et pourtant son bêta vaut 1. Une bonne partie de son risque est spécifique, et n'est **pas** payée.

La droite qui relie bêta et rendement s'appelle la **droite de marché des titres** (*security market line*, SML). Un actif **au-dessus** rapporte plus que ce que son risque justifie : il est **sous-évalué**, on achète. En dessous : surévalué.

::: warning
Ne confondez pas les deux droites. **CML** : l'axe horizontal est le risque **total** σ ; elle ne concerne que les portefeuilles efficients. **SML** : l'axe est le **bêta** ; elle vaut pour **tous** les actifs.
:::

Le modèle repose sur des hypothèses fortes : pas de frais ni d'impôts, tout le monde a les mêmes prévisions, on emprunte et on prête au même taux, personne n'influence les prix. Aucune n'est vraie. Le modèle reste utile, comme une carte routière reste utile sans montrer les nids-de-poule.

### Noter un gérant

Trois gérants, une même année. Taux sans risque 2 %, marché +8 % avec une volatilité de 12 %.

{{let g = {A:{r:12,s:20,b:1.5},B:{r:9,s:11,b:0.9},C:{r:10,s:16,b:0.8}}}}
| Gérant | Rendement | Volatilité | Bêta | Sharpe | Treynor | Alpha de Jensen |
|:------:|:---------:|:----------:|:----:|:------:|:-------:|:---------------:|
| A | 12 % | 20 % | 1,5 | {{= (g.A.r-2)/g.A.s ; 2}} | {{= (g.A.r-2)/g.A.b ; 1}} | {{= g.A.r-(2+g.A.b*6) ; 1}} % |
| B | 9 % | 11 % | 0,9 | **{{= (g.B.r-2)/g.B.s ; 2}}** | {{= (g.B.r-2)/g.B.b ; 1}} | {{= g.B.r-(2+g.B.b*6) ; 1}} % |
| C | 10 % | 16 % | 0,8 | {{= (g.C.r-2)/g.C.s ; 2}} | **{{= (g.C.r-2)/g.C.b ; 1}}** | **{{= g.C.r-(2+g.C.b*6) ; 1}} %** |

- Le **ratio de Sharpe** divise le gain au-delà du taux sans risque par le risque **total** : (R~p~ − R~f~) ÷ σ~p~ ;
- le **ratio de Treynor** le divise par le **bêta** : (R~p~ − R~f~) ÷ β~p~ ;
- l'**alpha de Jensen** (*Jensen's alpha*) mesure ce que le gérant a gagné **au-delà** du MEDAF : R~p~ − [R~f~ + β~p~(R~M~ − R~f~)].

A affiche le meilleur rendement, et n'a pourtant battu ni B ni C une fois le risque pris en compte. B gagne au Sharpe, C au Treynor. Qui a raison ?

::: question
Lequel faut-il choisir ?
:::

Cela dépend de ce que vous possédez par ailleurs. Si ce fonds est **toute** votre fortune, son risque total compte : **Sharpe**. S'il n'est qu'une tranche d'un gros portefeuille diversifié, le risque spécifique disparaît : **Treynor**, ou **Jensen**.

Trois autres mesures complètent la panoplie :

| Mesure | Formule | Quand ? |
|--------|---------|---------|
| **erreur de suivi** (*tracking error*) | écart type de (R~p~ − R~b~) | un fonds comparé à un indice *b* |
| **ratio d'information** (*information ratio*) | moyenne de (R~p~ − R~b~) ÷ erreur de suivi | la régularité de la surperformance |
| **ratio de Sortino** | (R~p~ − cible) ÷ écart type des seules **baisses** | quand les hausses ne dérangent personne |

Un gérant bat son indice de 1,5 % par an, avec une erreur de suivi de 3 % : son ratio d'information vaut {{= 1.5/3 ; 1}}.

### Le mélange le moins risqué

Il existe toujours un dosage qui rend le risque **minimal**. Pour deux actifs, la formule tient sur une ligne :

$$ w_A = \frac{\sigma_B^2 - \rho\,\sigma_A\sigma_B}{\sigma_A^2 + \sigma_B^2 - 2\rho\,\sigma_A\sigma_B} $$

{{let xw = (0.01-0.3*0.02)/(0.04+0.01-0.6*0.02)}}
{{let xsm = sqrt(xw**2*0.04+(1-xw)**2*0.01+2*xw*(1-xw)*0.3*0.02)}}
Nos actifs A (20 %) et B (10 %), avec une corrélation de 0,3 : w~A~ = (0,01 − 0,006) ÷ (0,04 + 0,01 − 0,012) = **{{= xw*100 ; 1}} %**. Le risque du mélange est de **{{= xsm*100 ; 2}} %**.

Relisez ce nombre. Nous avons ajouté un actif **deux fois plus risqué** à B, et le total est devenu **moins** risqué que B seul. C'est peut-être le résultat le plus contre-intuitif de ce livre, et il n'y a aucune astuce.

### Deux décisions, et pas une de plus

La théorie en tire une conclusion étonnante. Si tout le monde partage les mêmes prévisions, tout le monde doit détenir le **même** portefeuille risqué : celui qui touche la droite. Le prudent et le casse-cou ne diffèrent que par la **dose**. C'est le théorème de **séparation** (*separation theorem*).

Taux sans risque de 3 %, portefeuille de marché à 9 % avec un risque de 15 % :

| Investisseur | Part du marché | Rendement attendu | Risque |
|--------------|:--------------:|:-----------------:|:------:|
| Bastien, prudent | 40 % | {{= 3+0.4*6 ; 1}} % | {{= 0.4*15 ; 1}} % |
| Inès, au milieu | 100 % | {{= 9 ; 1}} % | {{= 15 ; 1}} % |
| Malik, emprunte 50 | 150 % | {{= 3+1.5*6 ; 1}} % | {{= 1.5*15 ; 1}} % |

Tous trois ont exactement le même ratio de Sharpe, {{= 6/15 ; 1}}. Malik n'est pas plus malin : il est plus endetté.

### Le bêta d'un portefeuille

Contrairement au risque total, le bêta se moyenne tout simplement : la moitié de la somme dans une action de bêta 1,4, l'autre dans une action de bêta 0,6, et le portefeuille a un bêta de **1**. C'est ce qui le rend si pratique, et c'est pourquoi la formule de couverture du chapitre 22 sera si courte.

### À l'examen

{{drill:ch06}}

::: summary
- Le rendement se moyenne, pas le risque : **ρ < 1** diversifie gratuitement.
- Seul le risque **systématique** est payé. **β = ρ σ~i~/σ~M~**.
- **MEDAF** : R~f~ + β(R~M~ − R~f~). **SML** en bêta, **CML** en σ. Au-dessus de la SML : sous-évalué.
- **Sharpe** (risque total), **Treynor** (bêta), **Jensen** (surplus par rapport au MEDAF).
- **Information** : surplus par rapport à un indice ÷ erreur de suivi. **Sortino** : seulement les baisses.
- Le bêta d'un portefeuille est la **moyenne pondérée** des bêtas. Sur la CML, seule la **dose** de marché change, pas le Sharpe.
:::
