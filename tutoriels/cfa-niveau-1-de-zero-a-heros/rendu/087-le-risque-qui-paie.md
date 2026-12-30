## Le risque qui paie, et l'autre

Le mois dernier, Merisier a rappelé trois mille vélos. L'action a perdu 9 % en un jour. Octave en possédait beaucoup, Camille un tout petit peu, au milieu de cinq cents autres. Octave a mal dormi, Camille n'a rien vu. Même risque. Pourquoi le marché **paierait**-il Octave pour l'avoir pris, alors que Camille s'en débarrasse gratuitement ?

### La meilleure droite

Chaque portefeuille risqué donne une droite. La meilleure est la plus **pentue** : celle qui **touche** la frontière efficiente. Reprenons les actions et obligations du chapitre 13, avec un taux sans risque de 3 %.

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

Si tout le monde a les mêmes prévisions, tout le monde veut **ce** portefeuille-là. Il contient donc forcément **tous** les actifs risqués, à leur poids dans le marché : c'est le **portefeuille de marché** (*market portfolio*). Sa droite s'appelle la **droite de marché des capitaux** (*capital market line*, CML) :

$$ E(r_p) = r_f + \frac{E(r_m) - r_f}{\sigma_m}\,\sigma_p $$

- entre le sans-risque et M : on **prête** ;
- à droite de M : on **emprunte**. Si le taux d'emprunt est plus élevé que celui du placement, la droite **se casse** en M et devient moins pentue.

En pratique, un fonds indiciel mondial fait office de M. D'où la gestion **passive** : si le marché est efficient, imitez-le. La gestion **active** parie que non.

### Couper le risque en deux

$$ \text{risque total} = \underbrace{\text{systématique}}_{\text{commun à tous}} + \underbrace{\text{spécifique}}_{\text{propre à chacun}} $$

- **Systématique** (*systematic*, *non-diversifiable*, *market risk*) : récession, taux, guerre.
- **Spécifique** (*nonsystematic*, *unique*, *diversifiable*) : un rappel de freins, un incendie, un génie qui démissionne.

<figure><img src="figures/diversification.svg" alt="Le risque d'un portefeuille selon le nombre d'actions"/><figcaption>Une trentaine de titres efface l'essentiel du risque spécifique ; le plancher, lui, ne bouge pas</figcaption></figure>

Le risque spécifique s'efface **gratuitement**. Le marché ne paie donc **que** le systématique. Octave prend un risque pour lequel personne ne le remercie.

::: remember
Un investisseur ne doit pas espérer de rendement supplémentaire pour un risque qu'il aurait pu diversifier.
:::

### Bêta, encore

$$ \beta_i = \frac{\text{Cov}(R_i, R_m)}{\sigma_m^2} = \rho_{i,m}\,\frac{\sigma_i}{\sigma_m} $$

Merisier : écart type de 28 %, marché de 14 %, corrélation de 0,65 : β = 0,65 × 2 = **1,30**. Son risque **total** est double de celui du marché ; son risque **payé**, seulement 1,3 fois.

Part systématique de la variance : 0,65² = 42 %. Le reste, 58 %, est à Octave.

Le bêta d'un portefeuille est la moyenne pondérée des bêtas.

### Les modèles générateurs de rendement

Un **modèle générateur** (*return-generating model*) explique les rendements par des facteurs. Un seul facteur, le marché : **modèle à indice unique**. Sa version empirique est le **modèle de marché** du chapitre 56. Plusieurs facteurs : macroéconomiques, fondamentaux, statistiques.

### La droite des titres

Le CAPM, en dessin : la **droite de marché des titres** (*security market line*, SML). En abscisse, non plus σ, mais **β**.

$$ E(R_i) = R_f + \beta_i\,[E(R_m) - R_f] $$

| | CML | SML |
|---|---|---|
| Abscisse | σ, risque **total** | β, risque **systématique** |
| Y placer | seulement les portefeuilles **efficients** | **tout** actif |
| Pente | Sharpe du marché | prime de marché |

Tout actif à son juste prix est **sur** la SML. Au-dessus : il rapporte **plus** que nécessaire, il est **sous-évalué**, on achète. En dessous : surévalué.

Rouvière : β = 0,9. Vous attendez 9 %. Exigé, avec R~f~ = 3 et une prime de 5 : 3 + 4,5 = 7,5. Votre prévision est au-dessus : **acheter**, si vous y croyez.

::: warning
« Au-dessus de la droite » = **sous**-évalué. Rendement haut = prix bas. L'examen adore ce croisement.
:::

**Hypothèses du CAPM** : investisseurs averses au risque et rationnels ; pas de frais ni d'impôts ; un seul horizon ; mêmes prévisions ; tout est divisible ; personne ne fait bouger les prix. Fausses, toutes. Mais elles donnent un repère.

**À quoi sert la SML ?** Coût du capital, choix de titres, évaluation de la performance. C'est le prochain chapitre.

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
**Question 1, réponse B** *(P2)*. 0,5 × 30 ÷ 20.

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

::: summary
- **CML** : sans-risque + portefeuille de marché ; σ en abscisse. **SML** : β en abscisse, tout actif.
- Risque **spécifique** : diversifiable, **non payé**. Systématique : payé.
- β = Cov ÷ Var~m~ = ρ × σ~i~ ÷ σ~m~.
- Au-dessus de la SML : sous-évalué.
- Emprunter plus cher que l'on prête : la droite se casse après M.
:::
