# Partie 5 : Évaluation et modèles de risque {.part}

::: part-intro
Dernier livre, *Valuation and Risk Models*, 30 %. Tout ce que vous avez appris converge ici : les lois de la partie 3 rencontrent les produits de la partie 4. Combien peut-on perdre ? Que vaut une obligation, une option ? Et de combien bougent-elles ? À la fin de cette partie, nous pourrons enfin répondre à Malik, avec des chiffres.
:::

## Combien peut-on perdre ? VaR et ES

Tous les soirs, à 16 h 15, Solange Prévost voulait un seul chiffre. Pas un rapport de quarante pages : **un** chiffre, qui réponde à « combien pouvons-nous perdre demain ? » C'est ainsi que la **valeur en risque** est entrée dans les banques.

### La VaR

La **VaR** (*value at risk*) à 95 % sur un jour est la perte qui ne sera dépassée qu'**un jour sur vingt**.

::: remember
VaR 95 % à 1 jour = 1 million : **« dans 95 % des cas, nous perdrons moins d'un million demain »**. Ou, plus honnête : « un jour sur vingt, nous perdrons **plus** ».
:::

Trois ingrédients, toujours : un **montant**, un **horizon**, un **niveau de confiance**. S'il en manque un, le chiffre ne veut rien dire.

### La méthode paramétrique

Si les gains suivent une loi normale de moyenne μ et d'écart type σ :

$$ VaR = z_\alpha\,\sigma - \mu $$

avec z = 1,645 à 95 % et 2,326 à 99 %. Sur un jour, on néglige souvent μ.

{{let sj = 50e6*0.0052}}
Les 50 millions de Malik ont une volatilité quotidienne de 0,52 %, soit {{= sj ; 0}} euros. VaR 99 % à un jour : 2,326 × {{= sj ; 0}} = **{{= z(0.99)*sj ; 0}} euros**. Pour quelqu'un qui n'avait « aucun risque »…

Pour changer d'horizon, la racine du temps : VaR(10 jours) = VaR(1 jour) × √10. C'est valable si les rendements sont **i.i.d.**, normaux et de moyenne nulle. Pour changer de niveau de confiance, on multiplie par le rapport des *z*.

### La simulation historique

On ne suppose aucune loi. On prend les 500 derniers jours, on applique chacune de leurs variations au portefeuille **d'aujourd'hui**, et l'on classe les 500 résultats du pire au meilleur.

Pires pertes, en milliers d'euros : 920, 810, 745, 690, 660, 610, 580…

À 99 %, 1 % de 500 = 5 : la VaR est la **cinquième** pire perte, soit **660**.

::: warning
Certains manuels prennent la sixième, puisque cinq pertes doivent la dépasser. Le débat est sans fin. L'usage le plus courant dans les livres de préparation est la cinquième ; si l'énoncé précise sa convention, suivez-le.
:::

| Méthode | Atouts | Faiblesses |
|---------|--------|------------|
| **paramétrique** (*delta-normal*) | rapide | loi normale ; aveugle aux options |
| **historique** | queues épaisses incluses, facile à expliquer | le passé, rien que le passé |
| **Monte-Carlo** | n'importe quelle loi, n'importe quel produit | lente ; dépend du modèle |

Pour un portefeuille avec des **options**, l'approximation linéaire ne suffit plus. On ajoute la courbure :

$$ \Delta P \approx \delta\,\Delta S + \tfrac{1}{2}\,\gamma\,(\Delta S)^2 $$

### Ce que la VaR ne dit pas

Deux portefeuilles ont la même VaR : un million. Le premier ne perd jamais plus de 1,2 million. Le second, un jour sur cent, perd **cinquante** millions. La VaR les juge identiques. Elle dit où commence la falaise, pas sa hauteur.

<figure><img src="figures/var-es.svg" alt="VaR et expected shortfall"/><figcaption>La VaR est un seuil ; l'ES est la moyenne de ce qui se passe au-delà</figcaption></figure>

D'où l'***expected shortfall*** (**ES**, ou *conditional VaR*) : la perte **moyenne** quand on dépasse la VaR. Dans notre historique, au-delà de 660 : (920 + 810 + 745 + 690) ÷ 4 = **{{= (920+810+745+690)/4 ; 0}}**. Pour une loi normale :

$$ ES = \sigma\,\frac{n(z_\alpha)}{1-\alpha} - \mu $$

À 97,5 %, l'ES vaut {{= n(z(0.975))/0.025 ; 3}} σ. C'est presque la VaR à 99 % (2,326 σ), et ce n'est pas un hasard : le Comité de Bâle a remplacé l'une par l'autre pour le risque de marché.

### Une bonne mesure de risque

Une mesure est **cohérente** (*coherent*) si elle respecte quatre règles :

1. **monotonie** (*monotonicity*) : qui gagne toujours plus est moins risqué ;
2. **invariance par translation** (*translation invariance*) : ajouter 100 euros de liquidités baisse le risque de 100 ;
3. **homogénéité** (*homogeneity*) : doubler la position double le risque ;
4. **sous-additivité** (*subadditivity*) : réunir deux portefeuilles n'**augmente** pas le risque total.

L'**ES** est cohérente. La **VaR** ne l'est pas : elle peut violer la **quatrième** règle.

::: question
Comment ça ? La diversification augmenterait le risque ?
:::

Deux obligations indépendantes ont chacune 4 % de chances de faire défaut, et de perdre alors 100. À 95 %, la VaR de chacune est **0** : le défaut est plus rare que 5 %. Ensemble, la probabilité d'au moins un défaut est de 1 − 0,96² = **{{= (1-0.96**2)*100 ; 2}} %**, supérieure à 5 %. La VaR de l'ensemble est de **100**. Et 100 > 0 + 0.

L'ES et la VaR font partie d'une famille plus vaste, les **mesures spectrales** (*spectral risk measures*), qui donnent un poids à chaque quantile. Elles sont cohérentes si les pires pertes ne pèsent jamais **moins** que les autres.

### À l'examen

{{drill:ch31}}

::: summary
- **VaR** = z σ − μ. Montant, horizon, confiance. Mise à l'échelle : √T.
- **Historique** : on classe les pertes. **Paramétrique** : rapide, mauvaise avec les options. **Monte-Carlo** : souple et lente.
- **ES** : moyenne des pertes **au-delà** de la VaR.
- Cohérence : monotonie, translation, homogénéité, **sous-additivité**. L'ES oui, la VaR non.
:::
