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

Les 50 millions de Malik ont une volatilité quotidienne de 0,52 %, soit 260 000 euros. VaR 99 % à un jour : 2,326 × 260 000 = **604 850 euros**. Pour quelqu'un qui n'avait « aucun risque »…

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

D'où l'***expected shortfall*** (**ES**, ou *conditional VaR*) : la perte **moyenne** quand on dépasse la VaR. Dans notre historique, au-delà de 660 : (920 + 810 + 745 + 690) ÷ 4 = **791**. Pour une loi normale :

$$ ES = \sigma\,\frac{n(z_\alpha)}{1-\alpha} - \mu $$

Le *n* minuscule est la **hauteur** de la cloche au point z, alors que le grand N mesure la surface à sa gauche. À 97,5 %, l'ES vaut 2,338 σ. C'est presque la VaR à 99 % (2,326 σ), et ce n'est pas un hasard : le Comité de Bâle a remplacé l'une par l'autre pour le risque de marché.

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

Deux obligations indépendantes ont chacune 4 % de chances de faire défaut, et de perdre alors 100. À 95 %, la VaR de chacune est **0** : le défaut est plus rare que 5 %. Ensemble, la probabilité d'au moins un défaut est de 1 − 0,96² = **7,84 %**, supérieure à 5 %. La VaR de l'ensemble est de **100**. Et 100 > 0 + 0.

L'ES et la VaR font partie d'une famille plus vaste, les **mesures spectrales** (*spectral risk measures*), qui donnent un poids à chaque quantile. Elles sont cohérentes si les pires pertes ne pèsent jamais **moins** que les autres.

### Additionner deux VaR ?

Le bureau des taux a une VaR de 3 millions, celui des actions de 4 millions. Et ensemble ? Avec des gains normaux de moyenne nulle, la VaR se combine comme un écart type :

$$ VaR_{A+B} = \sqrt{VaR_A^2 + VaR_B^2 + 2\rho\,VaR_A\,VaR_B} $$

| Corrélation | VaR de l'ensemble | Économie |
|:-----------:|:-----------------:|:--------:|
| 1 | 7,00 | 0,00 |
| 0,4 | 5,88 | 1,12 |
| 0 | 5,00 | 2,00 |
| −0,4 | 3,92 | 3,08 |

L'économie est l'**effet de diversification**. Additionner 3 et 4 suppose le pire : une corrélation de 1.

### L'ES sur une loi à trois valeurs

Voici l'exercice où tombent le plus de candidats. Un projet perd 10 millions avec une probabilité de 3 %, 4 millions avec 5 %, et **gagne** 1 million dans les 92 % restants. VaR et ES à 95 % ?

- **VaR**. On remonte depuis le pire. 3 % des cas perdent 10, puis on arrive à 8 % en ajoutant ceux qui perdent 4. Le seuil de 5 % tombe **dans** ce second groupe : VaR = **4**.
- **ES**. C'est la moyenne des 5 % pires : 3 % à 10, et les 2 % suivants à 4.

$$ ES = \frac{3\,\% \times 10 + 2\,\% \times 4}{5\,\%} $$

Résultat : **7,6 millions**. L'erreur classique est de répondre 10, comme si seul le pire cas comptait.

### La VaR a-t-elle dit vrai ?

Un chiffre annoncé chaque soir peut se **vérifier**. C'est le **contrôle a posteriori** (*backtesting*) : on compte les jours où la perte a dépassé la VaR. Avec une VaR à 99 % sur 250 jours, on attend 2,5 **dépassements** (*exceptions*).

On en compte 7. Malchance ? Si le modèle était juste, la probabilité d'en avoir 7 ou plus serait de **1,4 %**. Celle d'en avoir 4 ou plus, de 24 % : quatre n'inquiètent personne, sept réclament une explication.

Et **zéro** dépassement en deux ans ? Lucas applaudit. Inès fronce les sourcils : une VaR jamais dépassée est une VaR trop haute, donc du capital qui dort.

### À l'examen

::: exam-question
**Question 1.** Un portefeuille de 12 millions d'euros a une volatilité annuelle de 20 % et un rendement moyen négligeable. Quelle est sa VaR 95 % à 10 jours, avec 252 jours par an ?

**A.** 937 059 euros\
**B.** 3 948 000 euros\
**C.** 786 460 euros\
**D.** 156 667 euros
:::

::: exam-question
**Question 2.** Quelle propriété d'une mesure cohérente l'*expected shortfall* respecte-t-il toujours, contrairement à la VaR ?

**A.** La sous-additivité.\
**B.** L'homogénéité.\
**C.** La monotonie.\
**D.** L'invariance par translation.
:::

::: exam-question
**Question 3.** Une position perd 20 avec une probabilité de 2 %, 8 avec une probabilité de 6 %, et 0 sinon. Quelle est son *expected shortfall* à 95 % ?

**A.** 8,0\
**B.** 11,0\
**C.** 20,0\
**D.** 12,8
:::

::: exam-question
**Question 4.** Deux portefeuilles ont des VaR de 6 et 8 millions. La VaR de leur réunion est de 10 millions. Quelle est leur corrélation, sous l'hypothèse normale de moyenne nulle ?

**A.** 0,50\
**B.** 0,00\
**C.** −0,50\
**D.** 1,00
:::

::: exam-answer
**Question 1, réponse C** *(V1)*. On ramène la volatilité annuelle à 10 jours par la racine du temps, puis on compte 1,645 écart type : 12 000 000 × 20 % × √(10/252) × 1,645.

**A** : 1,96 est le seuil d'un test bilatéral ; la VaR n'a qu'un côté.\
**B** : C'est la VaR à un an : l'horizon demandé n'est que de 10 jours.\
**D** : La volatilité varie avec la racine du temps.
:::

::: exam-answer
**Question 2, réponse A** *(V1)*. La VaR d'un ensemble peut dépasser la somme des VaR ; l'ES ne le permet pas.

**B** : Doubler une position double les deux mesures.\
**C** : Les deux mesures la respectent.\
**D** : Ajouter des liquidités réduit les deux du même montant.
:::

::: exam-answer
**Question 3, réponse D** *(V1)*. Les 5 % pires comprennent 2 % de cas à 20 et 3 % de cas à 8. On en fait la moyenne : (2 % × 20 + 3 % × 8) ÷ 5 %.

**A** : C'est la VaR, pas l'ES.\
**B** : On ne garde que les 5 % pires, pas les 8 % de cas perdants.\
**C** : La queue de 5 % contient aussi 3 % de cas à 8.
:::

::: exam-answer
**Question 4, réponse B** *(V2)*. 6² + 8² = 10² : le terme de corrélation est nul.

**A** : La VaR serait alors de √148, un peu plus de 12.\
**C** : La VaR serait alors de √52, un peu plus de 7.\
**D** : La VaR serait alors de 14.
:::

::: summary
- **VaR** = z σ − μ. Montant, horizon, confiance. Mise à l'échelle : √T.
- **Historique** : on classe les pertes. **Paramétrique** : rapide, mauvaise avec les options. **Monte-Carlo** : souple et lente.
- **ES** : moyenne des pertes **au-delà** de la VaR.
- Cohérence : monotonie, translation, homogénéité, **sous-additivité**. L'ES oui, la VaR non.
- VaR de deux positions : **√(V~A~² + V~B~² + 2ρV~A~V~B~)**. *Backtesting* : à 99 %, environ 2,5 dépassements par an.
:::
