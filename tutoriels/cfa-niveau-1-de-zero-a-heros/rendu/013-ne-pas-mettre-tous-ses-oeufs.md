## Mélanger les placements : la diversification

« Ne mettez pas tous vos œufs dans le même panier. » Tout le monde connaît ce conseil, et tout le monde sent qu'il est bon. Mais combien de paniers faut-il ? Lesquels choisir ? Et que gagne-t-on exactement ? En 1952, Harry Markowitz, alors étudiant, a répondu avec des formules, ce qui lui a valu plus tard un prix Nobel. Il s'appuie sur deux outils que vous connaissez déjà : l'écart type, qui mesure le risque, et la corrélation, qui dit si deux placements bougent ensemble.

L'ensemble des placements d'une personne s'appelle son **portefeuille**. Nous allons calculer son rendement, puis son risque, et découvrir que le second réserve une surprise.

### Un exemple qui montre l'essentiel

Imaginez une île où il pleut un an sur deux. Un marchand de parapluies gagne 20 % les années de pluie et perd 10 % les années de soleil. Un marchand de glaces fait exactement l'inverse. Chacun, pris seul, est un placement risqué.

Mettez la moitié de votre argent chez chacun. Une année de pluie, vous gagnez la moitié de 20 % et perdez la moitié de 10 % : +5 %. Une année de soleil, le même calcul donne +5 %. Vous gagnez 5 % **à tous les coups**. En mélangeant deux placements risqués, vous avez obtenu un placement sans aucun risque, et le rendement moyen n'a pas baissé : chacun rapportait 5 % en moyenne.

Dans la réalité, deux entreprises ne s'opposent jamais aussi parfaitement. Mais tant qu'elles ne bougent pas exactement ensemble, une partie des mauvaises surprises de l'une est compensée par l'autre. C'est la **diversification**.

### Le rendement et le risque d'un mélange

Prenons maintenant un cas réaliste. Camille met 60 % de son argent dans des actions et 40 % dans des obligations. Les actions rapportent 9 % en moyenne avec un écart type de 18 %. Les obligations rapportent 4 % avec un écart type de 6 %. Leur corrélation est de 0,20.

Le rendement attendu est une simple moyenne pondérée (chapitre 3) : 0,6 × 9 + 0,4 × 4 = **7 %**.

Peut-on faire la même chose avec le risque ? La moyenne pondérée des écarts types serait 0,6 × 18 + 0,4 × 6 = 13,2 %. Mais l'exemple de l'île nous a prévenus : le mélange doit être **moins** risqué que cela. La bonne formule porte sur la variance :

$$ \sigma_p^2 = w_1^2\sigma_1^2 + w_2^2\sigma_2^2 + 2\,w_1 w_2\,\rho_{12}\,\sigma_1\sigma_2 $$

w~1~ et w~2~ sont les parts de chaque placement, σ~1~ et σ~2~ leurs écarts types, ρ~12~ leur corrélation. Les deux premiers termes sont le risque apporté par chacun. Le troisième dépend de la corrélation : il est grand quand les deux bougent ensemble, nul quand il n'y a pas de lien, et négatif quand ils s'opposent. C'est dans ce terme que se cache toute la diversification.

Calculons les trois termes :

- actions : (0,6 × 18)² = 116,64 ;
- obligations : (0,4 × 6)² = 5,76 ;
- terme croisé : 2 × 0,6 × 0,4 × 0,20 × 18 × 6 = 10,37.

La somme est 132,77, et sa racine **11,52 %**. C'est bien moins que 13,2 %. Le rendement est resté une moyenne, mais une partie du risque a disparu, et Camille n'a rien payé pour cela.

::: remember
Le rendement d'un portefeuille est la moyenne pondérée des rendements. Son risque est **inférieur** à la moyenne pondérée des risques, dès que la corrélation est inférieure à 1.
:::

### Tout dépend de la corrélation

Refaisons le même calcul en changeant seulement la corrélation.

| Corrélation | Risque du portefeuille 60/40 |
|:---:|:---:|
| +1 | 13,20 % |
| +0,5 | 12,18 % |
| 0 | 11,06 % |
| −0,5 | 9,82 % |
| −1 | 8,40 % |

Avec une corrélation de +1, on retrouve la moyenne pondérée : aucun gain. Plus la corrélation baisse, plus le risque diminue. À −1, on pourrait même l'annuler complètement en choisissant bien les proportions, comme sur l'île.

Voilà la réponse à la question « quels paniers choisir ? » : ceux dont la corrélation est faible. Dix banques du même pays forment dix paniers posés sur la même table.

::: warning
Les corrélations ne sont pas fixes. Pendant les crises, les gens vendent tout en même temps, et des placements habituellement indépendants baissent ensemble. La diversification protège donc moins au moment où l'on en a le plus besoin.
:::

Avec trois placements, la formule contient trois termes de risque et trois termes croisés, un par paire. Avec 100, il y a 100 × 99 ÷ 2 = 4 950 paires. Un petit programme s'en charge en parcourant toutes les combinaisons.

```python
poids = [0.5, 0.3, 0.2]
sigma = [0.18, 0.06, 0.25]
rho = [[1, 0.2, 0.7], [0.2, 1, 0.1], [0.7, 0.1, 1]]
variance = sum(poids[i] * poids[j] * sigma[i] * sigma[j] * rho[i][j]
               for i in range(3) for j in range(3))
print("écart type :", round(variance ** 0.5 * 100, 2), "%")
```

```text
écart type : 13.44 %
```

### Tous les mélanges possibles sur un dessin

Pourquoi 60/40 et pas 30/70 ? Essayons toutes les proportions, de 0 à 100 % d'actions. Pour chacune, nous plaçons un point : son risque vers la droite, son rendement vers le haut. L'ensemble des points forme la courbe bleue.

<figure><img src="figures/frontiere-efficiente.svg" alt="La frontière efficiente, le portefeuille de variance minimale et la droite de marché"/><figcaption>Chaque point de la courbe bleue est un mélange d'actions et d'obligations. La droite verte sera expliquée un peu plus loin.</figcaption></figure>

Partons du point « obligations », en bas, et ajoutons un peu d'actions. La courbe monte, ce qui est attendu. Mais elle part aussi vers la **gauche** : le risque diminue. En ajoutant une petite dose d'un placement risqué à un placement prudent, on obtient quelque chose de plus sûr que le placement prudent seul.

Le point le plus à gauche est celui du risque le plus faible possible. On l'appelle le **portefeuille de variance minimale** (*global minimum-variance portfolio*). Avec deux placements, la part du premier y est :

$$ w_1 = \frac{\sigma_2^2 - \rho\sigma_1\sigma_2}{\sigma_1^2 + \sigma_2^2 - 2\rho\sigma_1\sigma_2} $$

Avec nos nombres : (36 − 21,6) ÷ (324 + 36 − 43,2) = **4,5 % d'actions**. Son risque est de 5,95 %, contre 6 % pour les obligations seules.

Regardez maintenant la partie de la courbe située **en dessous** de ce point. Pour chaque mélange de cette partie, il en existe un autre juste au-dessus, avec le même risque et un meilleur rendement. Personne n'a de raison de choisir le premier. La partie supérieure de la courbe, celle où l'on ne peut plus gagner en rendement sans accepter plus de risque, s'appelle la **frontière efficiente** (*efficient frontier*).

### Ajouter un placement sans risque

Camille peut aussi laisser une partie de son argent sur un placement sans risque à 3 %, par exemple un prêt à court terme à un État solide. Son écart type est nul, et il ne varie avec rien. Mélangeons-le avec un portefeuille risqué P.

La formule de la variance se simplifie, car deux des trois termes disparaissent : le risque du mélange est simplement la part mise dans P, multipliée par le risque de P. Avec la moitié de l'argent dans P, on a la moitié de son risque et on se trouve à mi-chemin entre les deux rendements. Tous ces mélanges se trouvent donc sur une **droite**, qui part de 3 % et passe par P.

$$ E(R) = R_f + \frac{E(R_P) - R_f}{\sigma_P}\,\sigma $$

R~f~ est le taux sans risque et σ le risque que l'on accepte. La fraction est la pente de la droite. Elle dit combien de rendement supplémentaire on obtient pour chaque point de risque. On l'appelle le **ratio de Sharpe**, et la droite s'appelle la **droite d'allocation du capital** (*capital allocation line*, CAL).

Quel portefeuille risqué choisir ? Celui qui donne la droite la plus raide, puisqu'on est alors mieux payé pour chaque unité de risque. Sur le dessin, on fait pivoter la droite autour du point « sans risque », vers le haut, jusqu'à ce qu'elle ne touche plus la courbe bleue qu'en un seul point. C'est la droite verte.

Supposons enfin que tous les investisseurs aient les mêmes informations et fassent le même calcul. Tous trouveront le même point de contact, et tous voudront posséder ce portefeuille risqué-là. Il contient donc l'ensemble des titres existants : c'est le **portefeuille de marché**. La droite correspondante prend le nom de **droite de marché des capitaux** (*capital market line*, CML).

### À chacun sa dose de risque

Si tout le monde choisit le même portefeuille risqué, un jeune célibataire et une retraitée doivent-ils investir de la même façon ? Non. Ils choisissent leur **place sur la droite**. La retraitée mettra peut-être 30 % dans le portefeuille risqué et 70 % dans le placement sûr. Le jeune en mettra 100 %, ou même 130 % en empruntant.

::: remember
La **séparation en deux fonds** (*two-fund separation*) : en théorie, tous les investisseurs détiennent le même portefeuille risqué. Seule change la **proportion** entre ce portefeuille et le placement sans risque.
:::

Pour décrire les goûts d'une personne, on utilise un nombre, son **aversion au risque** (*risk aversion*), noté A. Plus A est élevé, moins elle aime le risque. On calcule alors la satisfaction que lui apporte un portefeuille, appelée **utilité** :

$$ U = E(R) - \frac{1}{2} A \sigma^2 $$

Les rendements y sont écrits en décimales (7 % s'écrit 0,07). La formule part du rendement, qui fait plaisir, et retire une pénalité pour le risque, d'autant plus forte que la personne est prudente. A est positif pour la plupart des gens, nul pour quelqu'un que le risque laisse indifférent, négatif pour quelqu'un qui le recherche.

Comparons deux personnes devant le portefeuille 60/40. Pour une personne peu inquiète, avec A = 2, l'utilité est de 0,0567. Pour une personne très prudente, avec A = 8, elle tombe à 0,0169. Un placement sûr à 3 % a une utilité de 0,0300 pour tout le monde, puisqu'il n'a pas de risque. La première préfère donc le portefeuille, et la seconde le placement sûr. Aucune des deux n'a tort : elles n'ont pas les mêmes préférences.

Les économistes dessinent les combinaisons de risque et de rendement qui donnent la même satisfaction à une personne. Ces lignes s'appellent des **courbes d'indifférence**. Le point où l'une d'elles touche la droite d'allocation du capital est le meilleur choix pour cette personne, son **portefeuille optimal**.

### À l'examen

::: exam-question
**Question 1.** Un portefeuille contient 70 % de l'actif X (écart type de 20 %) et 30 % de l'actif Y (écart type de 10 %). La corrélation est de 0,3. Quel est l'écart type du portefeuille ?

**A.** 15,17 %\
**B.** 14,32 %\
**C.** 17,00 %
:::

::: exam-question
**Question 2.** Quel point sépare la partie efficiente de la partie inefficiente de la frontière de variance minimale ?

**A.** L'actif sans risque\
**B.** Le portefeuille global de variance minimale\
**C.** Le portefeuille de marché
:::

::: exam-question
**Question 3.** Deux investisseurs d'accord sur les prévisions ont des aversions au risque différentes. Selon la théorie, en quoi leurs portefeuilles diffèrent-ils ?

**A.** Par la pente de leur droite d'allocation.\
**B.** Par la composition de leur portefeuille risqué.\
**C.** Par la part placée dans l'actif sans risque.
:::

::: exam-answer
**Question 1, réponse A** *(Q6)*. On applique la formule à deux actifs. Les parts de risque sont 0,7 × 20 = 14 et 0,3 × 10 = 3 : √(14² + 3² + 2 × 14 × 3 × 0,3).

**B** : On a oublié le terme croisé, comme si la corrélation était nulle.\
**C** : C'est la moyenne pondérée des écarts types, juste seulement si la corrélation vaut 1.
:::

::: exam-answer
**Question 2, réponse B** *(Q6)*. Au-dessus de lui, on obtient plus de rendement pour chaque niveau de risque.

**A** : Il n'est pas sur la frontière des actifs risqués.\
**C** : Il est sur la frontière efficiente, au point de contact avec la CML.
:::

::: exam-answer
**Question 3, réponse C** *(Q6)*. Ils détiennent le même portefeuille risqué, à des doses différentes.

**A** : La pente dépend des actifs, pas de la personne.\
**B** : C'est le même pour tous : le point de contact de la droite.
:::

Avec ces formules, nous connaissons le rendement et le risque d'un portefeuille sur une période. Mais Camille prépare sa retraite dans vingt ans, avec des versements chaque année. Aucune formule simple ne lui dira si elle risque de manquer d'argent. Il faut une autre méthode : faire vivre l'avenir à l'ordinateur, des milliers de fois.

::: summary
- Rendement d'un portefeuille : moyenne pondérée. Variance : les deux termes de risque **plus** un terme croisé qui dépend de la corrélation.
- Plus la corrélation est faible, plus la **diversification** réduit le risque. À +1, elle n'apporte rien.
- **Variance minimale** : le point le plus à gauche. **Frontière efficiente** : la partie de la courbe au-dessus de lui.
- **CAL** : mélanges avec le placement sans risque ; sa pente est le **ratio de Sharpe**. **CML** : la CAL qui passe par le portefeuille de marché.
- Utilité = rendement − ½ × A × variance. Tous choisissent le même portefeuille risqué, dans des proportions différentes.
:::
