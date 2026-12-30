# Partie 5 : Évaluation et modèles de risque {.part}

::: part-intro
Dernier livre, *Valuation and Risk Models*, 30 %. Tout ce que vous avez appris converge ici : les lois de la partie 3 rencontrent les produits de la partie 4. Combien peut-on perdre ? Que vaut une obligation, une option ? Et de combien bougent-elles ? À la fin de cette partie, nous pourrons enfin répondre à Malik, avec des chiffres.
:::

## Combien peut-on perdre ? VaR et ES

Tous les soirs, à 16 h 15, Solange Prévost voulait un seul chiffre. Pas un rapport de quarante pages : **un** chiffre, qui réponde à « combien pouvons-nous perdre demain ? » C'est ainsi que la **valeur en risque** est entrée dans les banques.

### La VaR

Imaginez cent journées passées, rangées de la pire à la meilleure. Les cinq pires ont coûté 2,8, 2,1, 1,6, 1,2 et 1 million ; toutes les autres, moins. On peut donc dire : « 95 jours sur 100, nous perdons moins d'un million. » Ce million est la **VaR** (*value at risk*) à 95 % sur un jour : la perte qui ne sera dépassée qu'environ **un jour sur vingt**.

::: remember
VaR 95 % à 1 jour = 1 million : **« dans 95 % des cas, nous perdrons moins d'un million demain »**. Ou, plus honnête : « un jour sur vingt, nous perdrons **plus** ».
:::

Trois ingrédients, toujours : un **montant**, un **horizon**, un **niveau de confiance**. S'il en manque un, le chiffre ne veut rien dire.

### La méthode paramétrique

Si les gains suivent une loi normale de moyenne μ et d'écart type σ :

$$ VaR = z_\alpha\,\sigma - \mu $$

Le *z* est le nombre d'écarts types à compter depuis la moyenne (chapitre 12) : 1,645 à 95 % et 2,326 à 99 %. On retire μ, car un gain moyen amortit la perte. Sur un jour, il est minuscule, et on le néglige souvent.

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

Et avec des **options** ? Quand l'action monte de 1, une option monte par exemple de 0,60. Si l'action monte de 10, on attend donc 6. En réalité, l'option gagne plutôt 7, car elle réagit de plus en plus fort en montant. Une règle de trois ne suffit plus : il faut une correction.

$$ \Delta P \approx \delta\,\Delta S + \tfrac{1}{2}\,\gamma\,(\Delta S)^2 $$

Ici, Δ devant une lettre signifie « variation de ». Le nombre δ (**delta**) est le 0,60 de départ. Le nombre γ (**gamma**) dit de combien ce 0,60 augmente quand l'action monte de 1. S'il vaut 0,02 : 0,60 × 10 + ½ × 0,02 × 100 = 6 + 1 = **7**. Le chapitre 40 leur est consacré.

### Ce que la VaR ne dit pas

Deux portefeuilles ont la même VaR : un million. Le premier ne perd jamais plus de 1,2 million. Le second, un jour sur cent, perd **cinquante** millions. La VaR les juge identiques. Elle dit où commence la falaise, pas sa hauteur.

<figure><img src="figures/var-es.svg" alt="VaR et expected shortfall"/><figcaption>La VaR est un seuil ; l'ES est la moyenne de ce qui se passe au-delà</figcaption></figure>

D'où l'***expected shortfall*** (**ES**, ou *conditional VaR*) : la perte **moyenne** quand on dépasse la VaR. Dans notre historique, au-delà de 660 : (920 + 810 + 745 + 690) ÷ 4 = **{{= (920+810+745+690)/4 ; 0}}**. Pour une loi normale :

$$ ES = \sigma\,\frac{n(z_\alpha)}{1-\alpha} - \mu $$

Le *n* minuscule est la **hauteur** de la cloche au point z, alors que le grand N mesure la surface à sa gauche. À 97,5 %, l'ES vaut {{= n(z(0.975))/0.025 ; 3}} σ. C'est presque la VaR à 99 % (2,326 σ), et ce n'est pas un hasard : le Comité de Bâle a remplacé l'une par l'autre pour le risque de marché.

### Une bonne mesure de risque

Une mesure est **cohérente** (*coherent*) si elle respecte quatre règles :

1. **Monotonie** (*monotonicity*). Le portefeuille d'Anne rapporte toujours au moins autant que celui de Bruno, dans tous les cas. Le sien ne peut pas être déclaré plus risqué.
2. **Invariance par translation** (*translation invariance*). On ajoute 100 euros de liquidités dans le coffre : le risque baisse de 100, exactement.
3. **Homogénéité** (*homogeneity*). On double la position : le risque double.
4. **Sous-additivité** (*subadditivity*). On réunit deux portefeuilles : le risque total ne peut pas dépasser la somme des deux. Se diversifier ne doit jamais faire paraître plus dangereux.

L'**ES** est cohérente. La **VaR** ne l'est pas : elle peut violer la **quatrième** règle.

::: question
Comment ça ? La diversification augmenterait le risque ?
:::

Deux obligations indépendantes ont chacune 4 % de chances de faire défaut, et de perdre alors 100. À 95 %, la VaR de chacune est **0** : le défaut est plus rare que 5 %. Ensemble, la probabilité d'au moins un défaut est de 1 − 0,96² = **{{= (1-0.96**2)*100 ; 2}} %**, supérieure à 5 %. La VaR de l'ensemble est de **100**. Et 100 > 0 + 0.

L'ES et la VaR font partie d'une famille plus vaste, les **mesures spectrales** (*spectral risk measures*), qui donnent un poids à chaque quantile. Elles sont cohérentes si les pires pertes ne pèsent jamais **moins** que les autres.

### Additionner deux VaR ?

Le bureau des taux a une VaR de 3 millions, celui des actions de 4 millions. Et ensemble ? Avec des gains normaux de moyenne nulle, la VaR se combine comme un écart type :

$$ VaR_{A+B} = \sqrt{VaR_A^2 + VaR_B^2 + 2\rho\,VaR_A\,VaR_B} $$

{{let xvv = (r) => sqrt(9+16+24*r)}}
| Corrélation | VaR de l'ensemble | Économie |
|:-----------:|:-----------------:|:--------:|
| 1 | {{= xvv(1) ; 2}} | {{= 7-xvv(1) ; 2}} |
| 0,4 | {{= xvv(0.4) ; 2}} | {{= 7-xvv(0.4) ; 2}} |
| 0 | {{= xvv(0) ; 2}} | {{= 7-xvv(0) ; 2}} |
| −0,4 | {{= xvv(-0.4) ; 2}} | {{= 7-xvv(-0.4) ; 2}} |

L'économie est l'**effet de diversification**. Additionner 3 et 4 suppose le pire : une corrélation de 1.

### L'ES sur une loi à trois valeurs

Voici l'exercice où tombent le plus de candidats. Un projet perd 10 millions avec une probabilité de 3 %, 4 millions avec 5 %, et **gagne** 1 million dans les 92 % restants. VaR et ES à 95 % ?

- **VaR**. On remonte depuis le pire. 3 % des cas perdent 10, puis on arrive à 8 % en ajoutant ceux qui perdent 4. Le seuil de 5 % tombe **dans** ce second groupe : VaR = **4**.
- **ES**. C'est la moyenne des 5 % pires : 3 % à 10, et les 2 % suivants à 4.

{{let xes = (0.03*10+0.02*4)/0.05}}
$$ ES = \frac{3\,\% \times 10 + 2\,\% \times 4}{5\,\%} $$

Résultat : **{{= xes ; 1}} millions**. L'erreur classique est de répondre 10, comme si seul le pire cas comptait.

### La VaR a-t-elle dit vrai ?

Un chiffre annoncé chaque soir peut se **vérifier**. C'est le **contrôle a posteriori** (*backtesting*) : on compte les jours où la perte a dépassé la VaR. Avec une VaR à 99 % sur 250 jours, on attend 2,5 **dépassements** (*exceptions*).

{{let xbin = (k) => { let s = 0; for (let i = 0; i < k; i += 1) s += binomialMass(250,i,0.01); return 1-s; }}}
On en compte 7. Malchance ? Si le modèle était juste, la probabilité d'en avoir 7 ou plus serait de **{{= xbin(7)*100 ; 1}} %**. Celle d'en avoir 4 ou plus, de {{= xbin(4)*100 ; 0}} % : quatre n'inquiètent personne, sept réclament une explication.

Et **zéro** dépassement en deux ans ? Lucas applaudit. Inès fronce les sourcils : une VaR jamais dépassée est une VaR trop haute, donc du capital qui dort.

### À l'examen

{{drill:ch31}}

::: summary
- **VaR** = z σ − μ. Montant, horizon, confiance. Mise à l'échelle : √T.
- **Historique** : on classe les pertes. **Paramétrique** : rapide, mauvaise avec les options. **Monte-Carlo** : souple et lente.
- **ES** : moyenne des pertes **au-delà** de la VaR.
- Cohérence : monotonie, translation, homogénéité, **sous-additivité**. L'ES oui, la VaR non.
- VaR de deux positions : **√(V~A~² + V~B~² + 2ρV~A~V~B~)**. *Backtesting* : à 99 %, environ 2,5 dépassements par an.
:::
