## Le risque récompensé et celui qui ne l'est pas

Le mois dernier, Merisier a dû rappeler trois mille vélos à cause d'un frein défectueux. Son action a perdu 9 % en un jour. Un collègue de Camille avait placé la moitié de son épargne sur cette action. Il a mal dormi. Camille en possédait aussi, au milieu de cinq cents autres. Elle ne s'en est même pas aperçue.

Tous deux possédaient la même action. Le collègue a couru un plus grand risque. Mérite-t-il un rendement plus élevé ? Le chapitre 56 a déjà donné la réponse : non. Ce chapitre explique pourquoi avec les outils du portefeuille, et en tire un dessin qui permet de repérer les titres trop chers.

### Le portefeuille que tout le monde voudrait

Commençons par la question laissée en suspens : quel est le meilleur portefeuille risqué ? D'après le chapitre 13, c'est celui dont le ratio de Sharpe est le plus élevé, puisqu'il donne le plus de rendement pour chaque point de risque. Cherchons-le pour nos actions (9 % de rendement, 18 % d'écart type) et nos obligations (4 % et 6 %), avec un taux sans risque de 3 %.

```python
def portefeuille(w):
    rendement = w * 0.09 + (1 - w) * 0.04
    variance = (w * 0.18) ** 2 + ((1 - w) * 0.06) ** 2 + 2 * w * (1 - w) * 0.2 * 0.18 * 0.06
    return rendement, variance ** 0.5

for w in (0.1, 0.3, 0.5, 0.7, 1.0):
    r, s = portefeuille(w)
    print(f"{w:4.0%} d'actions : rendement {r:.2%}, risque {s:6.2%}, Sharpe {(r - 0.03) / s:.3f}")
meilleur = max((w / 1000 for w in range(1001)), key=lambda w: (portefeuille(w)[0] - 0.03) / portefeuille(w)[1])
print(f"le meilleur : {meilleur:.1%} d'actions")
```

```text
 10% d'actions : rendement 4.50%, risque  6.02%, Sharpe 0.249
 30% d'actions : rendement 5.50%, risque  7.47%, Sharpe 0.334
 50% d'actions : rendement 6.50%, risque 10.04%, Sharpe 0.349
 70% d'actions : rendement 7.50%, risque 13.08%, Sharpe 0.344
100% d'actions : rendement 9.00%, risque 18.00%, Sharpe 0.333
le meilleur : 50.0% d'actions
```

Supposons maintenant que tous les investisseurs aient les mêmes prévisions. Ils font tous ce calcul, avec tous les titres du monde, et trouvent tous le même portefeuille. Que contient-il ? Forcément **tous** les titres. Si une action n'y figurait pas, personne n'en voudrait, son prix baisserait, et elle deviendrait assez intéressante pour y entrer. C'est donc le **portefeuille de marché** (*market portfolio*), où chaque titre pèse selon sa valeur totale.

La droite qui le relie au placement sans risque s'appelle la **droite de marché des capitaux** (*capital market line*, CML) :

$$ E(r_p) = r_f + \frac{E(r_m) - r_f}{\sigma_m}\,\sigma_p $$

r~m~ et σ~m~ sont le rendement et l'écart type du marché. À gauche de ce portefeuille, on garde une partie de son argent en sécurité. À droite, on emprunte pour en acheter davantage. Comme les particuliers empruntent à un taux plus élevé que celui auquel ils placent, la droite devient en réalité moins pentue après ce point.

Dans la pratique, on s'en approche avec un fonds indiciel mondial. C'est l'argument de la gestion **passive** : si personne ne fait mieux que le marché, autant l'acheter en entier. La gestion **active** fait le pari contraire.

### Deux sortes de risque

Revenons au rappel des freins. Il ne concerne que Merisier. Parmi cinq cents actions, une autre aura gagné un procès le même jour. Ces surprises se compensent. On les appelle le risque **spécifique**, ou diversifiable (*nonsystematic*, *unique* ou *diversifiable risk*).

Une récession, elle, touche tout le monde. Même avec cinq cents actions, on y est exposé. C'est le risque **systématique**, ou de marché (*systematic*, *market* ou *non-diversifiable risk*).

<figure><img src="figures/diversification.svg" alt="Le risque d'un portefeuille selon le nombre d'actions"/><figcaption>Le risque spécifique s'efface en quelques dizaines de titres ; le risque systématique demeure</figcaption></figure>

Regardez la figure. En passant d'une à trente actions, le risque chute. Ensuite, il ne diminue presque plus : il reste le risque systématique.

Pourquoi le premier n'est-il pas récompensé ? Imaginons qu'une action rapporte un supplément à cause de son risque spécifique. Tous ceux qui possèdent un grand portefeuille, et pour qui ce risque ne compte pas, se précipiteraient dessus. Son prix monterait, et le supplément disparaîtrait.

::: remember
On ne doit attendre aucun rendement supplémentaire pour un risque que l'on aurait pu supprimer en diversifiant.
:::

### Le bêta, vu depuis le portefeuille

Le **bêta** mesure la part de risque systématique d'un titre. Nous l'avons calculé par régression au chapitre 15. On peut l'écrire de deux façons :

$$ \beta_i = \frac{\text{Cov}(R_i, R_m)}{\sigma_m^2} = \rho_{i,m} \times \frac{\sigma_i}{\sigma_m} $$

ρ~i,m~ est la corrélation entre l'action et le marché. Merisier a un écart type de 28 %, le marché de 14 %, et leur corrélation est de 0,65. β = 0,65 × 28 ÷ 14 = **1,30**.

Interprétons. L'action est **deux fois** plus agitée que le marché. Mais une partie de cette agitation lui est propre. Seul un bêta de 1,3 est récompensé. Quelle proportion de ses variations le marché explique-t-il ? Le carré de la corrélation, le R² du chapitre 15 : 0,65² = 42 %. Les 58 % restants sont le risque inutile du collègue de Camille.

Le bêta d'un portefeuille est la moyenne pondérée des bêtas de ses titres.

Tout modèle qui explique un rendement par un ou plusieurs facteurs est un **modèle générateur de rendement** (*return-generating model*). Avec le marché pour seul facteur, on parle de modèle à indice unique ; le modèle de marché du chapitre 56 en est la version utilisée pour les calculs.

### Repérer les titres mal évalués

Le CAPM donne le rendement que l'on doit exiger selon le bêta : R~f~ + β × (prime de marché). Traçons-le, avec le **bêta** vers la droite et le rendement vers le haut. Nous obtenons une droite, la **droite de marché des titres** (*security market line*, SML).

Un titre correctement évalué se trouve sur cette droite. Que se passe-t-il pour les autres ?

Lucane a un bêta de 0,9. Le taux sans risque est de 3 % et la prime de marché de 5 %. On doit exiger 3 + 0,9 × 5 = 7,5 %. Votre analyse vous fait prévoir 9 %. Le point « Lucane » est donc **au-dessus** de la droite : l'action rapporterait plus que ce que mérite son risque. Elle est trop bon marché, donc **sous-évaluée**. Vous achetez, si vous avez confiance en votre prévision.

::: warning
« Au-dessus » de la droite signifie **sous**-évalué. L'axe vertical représente le rendement, pas le prix. Un prix bas donne un rendement élevé.
:::

Il ne faut pas confondre les deux droites.

| | CML | SML |
|---|---|---|
| Axe horizontal | écart type (risque **total**) | bêta (risque **systématique**) |
| Ce que l'on peut y placer | les mélanges du marché et du sans-risque | tout titre ou portefeuille |
| Pente | ratio de Sharpe du marché | prime de risque du marché |

Une action isolée à son juste prix est sur la SML. Elle est en dessous de la CML, car une partie de son risque total ne sert à rien.

Tout cela suppose, rappelons-le, des investisseurs rationnels, d'accord entre eux, sans impôts ni frais, et trop petits pour influencer les prix. La réalité est différente, mais la droite reste un repère utile : pour fixer un rendement exigé, pour choisir des titres, et pour juger un gérant.

### À l'examen

::: exam-question
**Question 1.** Une action a un écart type de 30 %, une corrélation de 0,5 avec le marché, dont l'écart type est de 20 %. Quel est son bêta ?

**A.** 1,50\
**B.** 0,75\
**C.** 0,33
:::

::: exam-question
**Question 2.** Un analyste prévoit 11 % pour une action de bêta 1,4. Le taux sans risque est de 3 %, le rendement attendu du marché de 8 %. Que conclure ?

**A.** Elle est sous-évaluée.\
**B.** Elle est à son juste prix.\
**C.** Elle est surévaluée.
:::

::: exam-question
**Question 3.** Quel risque le marché ne rémunère-t-il pas ?

**A.** La grève dans une seule entreprise\
**B.** Une hausse générale des taux\
**C.** Une récession mondiale
:::

::: exam-question
**Question 4.** Que peut-on placer sur la SML mais pas forcément sur la CML ?

**A.** L'actif sans risque\
**B.** Le portefeuille de marché\
**C.** Une action isolée à son juste prix
:::

::: exam-answer
**Question 1, réponse B** *(P2)*. On multiplie la corrélation par le rapport des écarts types : 0,5 × 30 ÷ 20.

**A** : On a oublié la corrélation.\
**C** : Le rapport des écarts types est inversé.
:::

::: exam-answer
**Question 2, réponse A** *(P2)*. Le rendement exigé est de 3 + 1,4 × 5 = 10 %, inférieur à la prévision.

**B** : La prévision dépasse d'un point le rendement exigé.\
**C** : Il faudrait une prévision inférieure à 10 %.
:::

::: exam-answer
**Question 3, réponse A** *(P2)*. Elle disparaît dans un portefeuille diversifié.

**B** : C'est un risque systématique.\
**C** : Elle touche toutes les entreprises à la fois.
:::

::: exam-answer
**Question 4, réponse C** *(P2)*. La CML ne contient que des portefeuilles efficients.

**A** : Il est le point de départ des deux.\
**B** : Il est sur les deux droites.
:::

Juger un gérant : c'est exactement ce que Nadia doit faire cette semaine.

::: summary
- **Portefeuille de marché** : tous les titres risqués, pondérés par leur valeur. **CML** : droite entre lui et le placement sans risque.
- Risque **spécifique** : diversifiable, non récompensé. Risque **systématique** : récompensé.
- β = covariance avec le marché ÷ variance du marché = ρ × σ~i~ ÷ σ~m~. Bêta d'un portefeuille : moyenne pondérée.
- **SML** : rendement exigé selon le bêta. Au-dessus : **sous-évalué**. En dessous : surévalué.
- CML : risque total, portefeuilles efficients. SML : bêta, tous les titres.
:::
