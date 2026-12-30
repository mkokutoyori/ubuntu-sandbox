## Ne pas mettre tous ses œufs dans le même panier

Tout le monde connaît le proverbe. En 1952, un étudiant nommé Harry Markowitz l'a mis en équations. Il y a gagné le prix Nobel. Vous allez voir que la formule tient sur une ligne, et qu'elle contient le seul repas presque gratuit de la finance.

### Rendement et risque d'un portefeuille

Deux actifs :

| | Rendement attendu | Écart type |
|---|:---:|:---:|
| Actions | 9 % | 18 % |
| Obligations | 4 % | 6 % |

La corrélation est de 0,20. Camille met 60 % en actions, 40 % en obligations.

**Le rendement** est une moyenne pondérée : 0,6 × 9 + 0,4 × 4 = **7 %**.

**Le risque, non.**

$$ \sigma_p^2 = w_1^2\sigma_1^2 + w_2^2\sigma_2^2 + 2\,w_1 w_2\,\rho_{12}\,\sigma_1\sigma_2 $$

- premier terme : (0,6 × 18)² = 116,64 ;
- deuxième terme : (0,4 × 6)² = 5,76 ;
- terme croisé : 2 × 0,6 × 0,4 × 0,20 × 18 × 6 = 10,37.

Total 132,77, racine : **11,52 %**. La moyenne pondérée des écarts types serait de 13,2 %. L'écart est l'effet de la **diversification**.

::: remember
Le rendement d'un portefeuille est une moyenne. Son risque est **inférieur** à la moyenne, dès que la corrélation est inférieure à 1.
:::

Et l'on n'a rien payé pour cela.

### La corrélation, le bouton magique

| Corrélation | Risque du portefeuille 60/40 |
|:---:|:---:|
| +1 | 13,20 % |
| +0,5 | 12,18 % |
| 0 | 11,06 % |
| −0,5 | 9,82 % |
| −1 | 8,40 % |

À +1, aucun gain. À −1, avec les bons poids, on peut même **annuler** le risque. Dans la vraie vie, les corrélations entre actions sont positives, et elles montent pendant les crises. Le parapluie fuit quand il pleut très fort.

Avec trois actifs, la formule a trois carrés et trois termes croisés. Avec n actifs, n(n − 1)/2 corrélations à estimer : pour 100 actifs, 4 950. Une double boucle sur une matrice, voilà tout.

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

### Le portefeuille de variance minimale et la frontière efficiente

Faisons varier les poids de 0 à 100 %, et plaçons chaque portefeuille sur un graphique : le risque en abscisse, le rendement en ordonnée.

<figure><img src="figures/frontiere-efficiente.svg" alt="La frontière efficiente, le portefeuille de variance minimale et la droite de marché"/><figcaption>Une courbe couchée, son point le plus à gauche, et la droite qui la touche</figcaption></figure>

Le point le plus à gauche est le **portefeuille de variance minimale** (*global minimum-variance portfolio*). Avec deux actifs, son poids en actions est :

$$ w_1 = \frac{\sigma_2^2 - \rho\sigma_1\sigma_2}{\sigma_1^2 + \sigma_2^2 - 2\rho\sigma_1\sigma_2} $$

soit (36 − 21,6) ÷ (324 + 36 − 43,2) = **4,5 %**. Risque : 5,95 %. C'est **moins** que les obligations seules (6 %) : ajouter un peu d'actif risqué a **réduit** le risque. Octave est ravi ; pour une fois, il a raison.

Tout ce qui est en dessous de ce point est absurde : pour le même risque, un portefeuille au-dessus rapporte plus. La moitié supérieure s'appelle la **frontière efficiente** (*efficient frontier*). C'est un front de Pareto : on ne peut plus améliorer un critère sans dégrader l'autre.

### Ajouter un actif sans risque

Ajoutons un placement sans risque à 3 %. Son écart type est nul. En le mélangeant à un portefeuille risqué P, la formule se simplifie : σ = w × σ~P~. On obtient une **droite**.

$$ E(R) = R_f + \frac{E(R_P) - R_f}{\sigma_P}\,\sigma $$

C'est la **droite d'allocation du capital** (*capital allocation line*, CAL). Sa pente est le **ratio de Sharpe** : le rendement gagné par unité de risque.

Parmi toutes les droites partant de 3 %, la meilleure est la plus raide : celle qui **touche** la frontière. Si tous les investisseurs voient les mêmes chiffres, tous veulent ce même point : c'est le **portefeuille de marché**. La droite s'appelle alors la **droite de marché des capitaux** (*capital market line*, CML).

### À chacun son point sur la droite

Reste à choisir où se placer. Cela dépend de la personne, c'est-à-dire de son **aversion au risque** (*risk aversion*), notée A. On la résume par une fonction d'**utilité** :

$$ U = E(R) - \frac{1}{2} A \sigma^2 $$

(avec des rendements en décimales). Le rendement plaît, le risque déplaît. A > 0 : averse. A = 0 : neutre. A < 0 : joueur.

Pour le portefeuille 60/40 : une personne tranquille (A = 2) en tire une utilité de 0,0567. Une personne inquiète (A = 8), 0,0169. La seconde préfère un placement sûr à 3 % (utilité de 0,0300) ; pas la première. **Même portefeuille, deux bonnes décisions différentes.**

Les courbes d'égale utilité s'appellent **courbes d'indifférence**. Le point où l'une d'elles touche la CAL est le **portefeuille optimal** de cette personne.

::: remember
La séparation en deux fonds (*two-fund separation*) : **tout le monde** choisit le même portefeuille risqué ; seule la **dose** change. Le timide en met 30 %. L'audacieux emprunte pour en mettre 130 %.
:::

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
**Question 1, réponse A** *(Q6)*. Racine de 14² + 3² + 2 × 14 × 3 × 0,3.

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

::: summary
- Rendement : moyenne pondérée. Risque : deux carrés **et** un terme croisé avec la corrélation.
- Moins la corrélation est forte, plus la diversification paie. À +1, elle ne paie rien.
- **Variance minimale** : le point le plus à gauche. **Frontière efficiente** : la partie au-dessus.
- **CAL** : mélange avec l'actif sans risque, pente = ratio de Sharpe. **CML** : la CAL qui passe par le portefeuille de marché.
- Utilité : E(R) − ½Aσ². Même portefeuille risqué pour tous, dose différente.
:::
