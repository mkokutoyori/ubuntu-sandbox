## Mesurer la performance d'un fonds alternatif

« Notre dernier fonds a rapporté 18 % par an. » Pour une action, on vérifierait en deux minutes : cours de départ, cours d'arrivée, dividendes. Ici, l'argent est entré et sorti à dix dates différentes, une partie des entreprises n'est pas encore vendue, et c'est le gérant lui-même qui estime leur valeur.

Il ne ment pas forcément. Mais ce chiffre peut vouloir dire beaucoup de choses. Ce chapitre apprend à poser les bonnes questions : comment a-t-il été calculé, avec quelle dette, sur quels fonds, et combien en reste-t-il après les frais ?

### Deux mesures qui se complètent

Pour le capital privé, on utilise en général l'**IRR** (le TRI du chapitre 5), parce que le gérant choisit lui-même les dates d'entrée et de sortie. On le complète par une mesure plus simple, le **multiple du capital investi** (*multiple of invested capital*, MOIC) :

$$ MOIC = \frac{\text{argent déjà reçu} + \text{valeur de ce qui reste}}{\text{argent versé}} $$

Vous avez versé 10, reçu 14, et il reste des parts estimées à 6 : (14 + 6) ÷ 10 = 2. Vous avez doublé votre mise.

En combien de temps ? Le MOIC ne le dit pas, et c'est son défaut. Doubler en 3 ans représente 26,0 % par an. En 12 ans, seulement 5,9 %. Il faut donc toujours demander les deux mesures.

### Ne pas juger trop tôt

Les premières années, un fonds paie des frais, achète des entreprises et n'a encore rien vendu. Son rendement est négatif. Puis les ventes arrivent et il remonte. Sur un graphique, la courbe descend puis monte : c'est la **courbe en J** (*J-curve*). Nous avions rencontré cette forme au chapitre 23, pour la balance commerciale.

Comparer un fonds de deux ans à un fonds de neuf ans n'a donc aucun sens. De plus, un fonds né juste avant une crise n'a pas eu la même chance qu'un autre né juste après. On compare donc toujours des fonds lancés la **même année**, comme on compare des vins du même **millésime** (*vintage year*).

### Trois raisons de se méfier d'un beau chiffre

**La dette.** Un *hedge fund* a 100 de capital et emprunte 50 à 4 %. Ses placements rapportent 8 %. Il gagne 150 × 8 % = 12, paie 50 × 4 % = 2 d'intérêts, et garde 10. Son rendement est de **10 %**, et non 8. En formule :

$$ r_L = r + \frac{V_B}{V_C}(r - r_B) $$

r est le rendement des placements, r~B~ le coût de la dette, V~B~ la dette et V~C~ le capital. Si les placements perdent 6 % : −6 + 0,5 × (−6 − 4) = **−11,0 %**. C'est l'effet de levier que nous connaissons bien. Un bon rendement obtenu ainsi ne prouve aucun talent.

**Les estimations.** Au chapitre 34, nous avons vu que la comptabilité distingue trois niveaux de juste valeur : un vrai prix de marché, un prix proche que l'on peut observer, ou l'estimation d'un modèle. Beaucoup d'actifs alternatifs relèvent du troisième. Un expert réévalue l'immeuble deux fois par an, et il s'écarte rarement beaucoup de sa valeur précédente. Résultat : la valeur du fonds paraît monter doucement, sans secousse. Sa volatilité semble faible, son ratio de Sharpe excellent, son lien avec la Bourse presque nul. Mais un thermomètre que l'on ne regarde que deux fois par an ne prouve pas que la température est stable. On parle de prix périmés (*stale pricing*).

**Les comparaisons.** Les bases de données ne contiennent souvent que les fonds qui existent encore : les échecs ont disparu. C'est le **biais du survivant** (chapitre 11). De plus, un gérant attend souvent d'avoir eu deux bonnes années avant de s'y inscrire, puis y ajoute son passé flatteur. C'est le **biais de remplissage** (*backfill bias*).

::: remember
Une faible volatilité avec des prix estimés n'indique pas un faible risque. Elle indique un risque mal mesuré.
:::

### Du rendement brut au rendement net

Le gérant annonce 18 %. Est-ce avant ou après les frais ? Calculons ce qui reste au client. Le fonds passe de 100 à 118 millions en un an, avec 2 % de frais de gestion calculés sur la valeur finale et 20 % de performance.

Frais de gestion : 118 × 2 % = 2,36. Il faut ensuite savoir comment se calcule la performance. L'énoncé le précise toujours ; lisez-le bien.

**Cas 1. Les deux frais sont indépendants.** Performance : 18 × 20 % = 3,60. Il reste 18 − 2,36 − 3,60 = **12,04 %**.

**Cas 2. On calcule la performance après avoir retiré les frais de gestion.** Performance : (18 − 2,36) × 20 % = 3,13. Il reste **12,51 %**.

**Cas 3. Comme le cas 2, avec un seuil dur de 6 %.** Performance : (18 − 2,36 − 6) × 20 % = 1,93. Il reste **13,71 %**.

Les 18 % sont devenus 12 ou 13. Voyons ce que cela donne sur quatre ans, avec une mauvaise année au milieu et un plus haut historique.

```python
def annee(debut, fin, plus_haut, gestion=0.02, perf=0.20):
    frais = fin * gestion
    prime = max(0.0, fin - frais - plus_haut) * perf
    net = fin - frais - prime
    return net, max(plus_haut, net), frais, prime

valeur, plus_haut = 100.0, 100.0
for an, brut in enumerate((0.18, -0.12, 0.15, 0.12), 1):
    debut = valeur
    valeur, plus_haut, frais, prime = annee(debut, debut * (1 + brut), plus_haut)
    print(f"an {an} : brut {brut:+.0%}  frais {frais:4.2f}  prime {prime:4.2f}  net {valeur / debut - 1:+6.2%}  valeur {valeur:6.2f}")
brut_total = 1.18 * 0.88 * 1.15 * 1.12
print(f"sans frais : {100 * brut_total:.2f}")
```

```text
an 1 : brut +18%  frais 2.36  prime 3.13  net +12.51%  valeur 112.51
an 2 : brut -12%  frais 1.98  prime 0.00  net -13.76%  valeur  97.03
an 3 : brut +15%  frais 2.23  prime 0.00  net +12.70%  valeur 109.35
an 4 : brut +12%  frais 2.45  prime 1.50  net +8.39%  valeur 118.52
sans frais : 133.75
```

Regardez la troisième année : le fonds gagne 15 % et le gérant ne touche aucune prime, parce qu'il n'a pas encore dépassé son ancien record. Comparez ensuite la valeur finale à celle que l'on aurait eue sans frais. Le client a pris tous les risques et abandonné près de la moitié des gains.

::: question
Et si j'entre dans le fonds la troisième année, au plus bas ?
:::

Votre plus haut historique à vous est la valeur à laquelle vous êtes entré. Vous paierez donc une prime dès cette année-là, alors que votre voisin, entré au début, n'en paiera pas. Le rendement annoncé par le fonds n'est pas nécessairement le vôtre.

### Et si je veux sortir ?

Un fonds qui possède des biens difficiles à vendre ne peut pas rembourser tout le monde du jour au lendemain. Le contrat prévoit donc plusieurs freins.

Camille a placé de l'argent dans un tel fonds en janvier et voudrait le récupérer.

- Le contrat interdit toute sortie la première année. C'est la **période de blocage** (*lockup*). Certains contrats l'autorisent quand même, avec une pénalité : le blocage est alors souple (*soft lockup*).
- L'année suivante, elle peut sortir, mais elle doit prévenir 90 jours à l'avance, pour laisser au gérant le temps de vendre. C'est le **préavis** (*notice period*).
- Beaucoup d'autres clients demandent à sortir en même temps. Or le contrat limite les remboursements à 10 % du fonds par trimestre. Camille ne reçoit qu'une partie de son argent et attend la suite. C'est le **plafonnement** (*gate*).

Ces règles protègent les investisseurs qui restent, puisqu'elles évitent de brader les actifs. Elles peuvent en revanche être très gênantes pour celui qui a besoin de son argent.

### À l'examen

::: exam-question
**Question 1.** Un hedge fund passe de 200 à 236 M€. Frais : 1 % de la valeur finale, 20 % de performance, calculés séparément. Quel est le rendement net ?

**A.** 13,22 %\
**B.** 18,00 %\
**C.** 13,46 %
:::

::: exam-question
**Question 2.** Un fonds a 80 de capital et 40 de dette à 5 %. Ses actifs rapportent 9 %. Quel est le rendement du capital ?

**A.** 11,0 %\
**B.** 9,0 %\
**C.** 13,5 %
:::

::: exam-question
**Question 3.** Un fonds d'immeubles évalués par expert affiche une volatilité de 4 %. Que faut-il en penser ?

**A.** Elle prouve que l'immobilier est peu risqué.\
**B.** Elle est probablement sous-estimée.\
**C.** Elle est probablement surestimée.
:::

::: exam-question
**Question 4.** Un fonds valait 120 net de frais à son plus haut, puis 100, puis 115 cette année après frais de gestion. Le gérant a un *high-water mark* et 20 % de performance. Que touche-t-il cette année ?

**A.** 3\
**B.** 1\
**C.** 0
:::

::: exam-answer
**Question 1, réponse A** *(L2)*. Les frais de gestion sont de 1 % × 236 = 2,36 et la commission de 20 % × 36 = 7,20 : (36 − 2,36 − 7,20) ÷ 200.

**B** : C'est le rendement brut.\
**C** : On a calculé la performance après les frais de gestion.
:::

::: exam-answer
**Question 2, réponse A** *(L2)*. Chaque euro emprunté rapporte 9 − 5 = 4 %, et il y a 40 de dette pour 80 de capital : 9 + (40 ÷ 80) × 4.

**B** : C'est le rendement sans levier.\
**C** : On a oublié le coût de la dette.
:::

::: exam-answer
**Question 3, réponse B** *(L2)*. Des évaluations rares et lentes lissent les rendements.

**A** : Elle prouve seulement que les prix sont rarement mis à jour.\
**C** : Le lissage réduit la volatilité mesurée, il ne l'augmente pas.
:::

::: exam-answer
**Question 4, réponse C** *(L2)*. Le fonds a progressé cette année, mais il n'a pas dépassé son ancien sommet de 120.

**A** : On a compté le gain depuis 100.\
**B** : On a pris 20 % de l'écart entre 120 et 115, qui est un manque et non un gain.
:::

Nous avons les règles du jeu. Entrons maintenant dans la première famille : le capital privé.

::: summary
- **MOIC** : (reçu + valeur restante) ÷ versé ; il ignore le temps. **IRR** : il en tient compte.
- **Courbe en J** ; on compare des fonds du même **millésime**.
- Rendement avec levier : r + (dette ÷ capital) × (r − coût de la dette).
- Prix estimés : volatilité et corrélation **sous-estimées**. Biais du survivant, biais de remplissage.
- Frais : lire l'énoncé. Indépendants, ou performance après gestion ? Seuil ? Plus haut historique, propre à chaque investisseur ?
- Sortie : blocage (*lockup*), préavis, plafonnement (*gate*).
:::
