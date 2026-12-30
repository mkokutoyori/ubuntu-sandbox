## Dix-huit pour cent, vraiment ?

L'homme en bleu a dit « 18 % ». Basile demande : « Avant ou après les frais ? Calculé comment ? Sur quels fonds ? Et avec combien de dette ? » Le bleu du costume pâlit un peu.

### Pourquoi c'est difficile

Dans le capital privé, l'argent entre et sort à des dates **choisies par le gérant**. On utilise donc l'**IRR**, avec ses défauts, et le **MOIC** (*multiple of invested capital*) :

$$ MOIC = \frac{\text{argent reçu} + \text{valeur restante}}{\text{argent versé}} $$

Il est simple, mais il **ignore le temps**. Doubler en 3 ans ou en 12 donne « 2× » dans les deux cas : 26,0 % contre 5,9 % par an.

**La courbe en J** (*J-curve*). Les premières années, on paie des frais et l'on n'a rien vendu : rendement **négatif**. Puis viennent les ventes. Juger un fonds de trois ans d'âge est aussi injuste que de noter un gâteau à mi-cuisson.

D'où les **millésimes** (*vintage year*) : on ne compare que des fonds nés la **même année**. Comme le vin, et pour la même raison : le climat du départ compte.

### Trois effets qui embellissent

**Le levier.** Un hedge fund a 100 de capital, emprunte 50 à 4 %, et gagne 8 % sur le tout.

$$ r_L = r + \frac{V_B}{V_C}(r - r_B) $$

8 + 0,5 × (8 − 4) = **10,0 %**. Et si les actifs font −6 % ? −6 + 0,5 × (−6 − 4) = **−11,0 %**. Le levier n'est pas du talent.

**L'évaluation.** La comptabilité classe les actifs en trois niveaux (chapitre 34) : 1, un prix de marché ; 2, un prix observable proche ; 3, un **modèle**. Beaucoup d'actifs alternatifs sont au niveau 3. Des estimations lentes donnent des rendements **lisses** (*stale pricing*) : la volatilité paraît faible, le Sharpe superbe, la corrélation minuscule. C'est un thermomètre que l'on ne relève qu'une fois par trimestre.

**Les bases de données.** Biais du **survivant** (les morts ont disparu) et de **remplissage** (*backfill* : on n'entre dans la base qu'après de bonnes années, en y ajoutant son beau passé).

::: remember
Volatilité faible + prix estimés = méfiance. Le risque n'a pas disparu, il n'est pas mesuré.
:::

### Compter les frais, ligne à ligne

Le fonds de l'homme en bleu : 100 millions au départ. « 2 et 20 », frais de gestion sur la valeur de **fin** d'année. Il passe à 118.

**Cas 1. Frais indépendants.**

- gestion : 118 × 2 % = 2,36 ;
- performance : 18 × 20 % = 3,60 ;
- total 5,96. Rendement **net** : (118 − 5,96 − 100) ÷ 100 = **12,04 %**.

**Cas 2. Performance après les frais de gestion** (*net of management fees*) : (18 − 2,36) × 20 % = 3,13. Net : **12,51 %**.

**Cas 3. Le même, avec un seuil dur de 6 %** : (18 − 2,36 − 6) × 20 % = 1,93. Net : **13,71 %**.

**Le plus haut historique.** L'année suivante, le fonds tombe à 100. L'année d'après, il remonte à 112. Le gérant réclame 20 % de 12. Non : le plus haut (net de frais) était d'environ 112,5. Il n'a encore rien **regagné**.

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

Le client a pris tous les risques. Regardez combien il en garde.

::: question
Et les investisseurs qui entrent au milieu ?
:::

Chacun a **son** plus haut. Votre voisin entré au creux paie une prime, vous non. Le rendement **du fonds** n'est pas **le vôtre**.

### Et pour en sortir ?

- **période de blocage** (*lockup*) : on ne sort pas la première année, sauf pénalité (*soft lockup*) ;
- **préavis** (*notice period*) : 30 à 90 jours ;
- **plafond** (*gate*) : pas plus de 10 % du fonds par trimestre.

Ces règles protègent ceux qui restent : elles évitent de vendre un immeuble en trois jours. Elles vous protègent moins, vous, si vous avez besoin d'argent.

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
**Question 1, réponse A** *(L2)*. (36 − 2,36 − 7,20) ÷ 200.

**B** : C'est le rendement brut.\
**C** : On a calculé la performance après les frais de gestion.
:::

::: exam-answer
**Question 2, réponse A** *(L2)*. 9 + (40 ÷ 80) × (9 − 5).

**B** : C'est le rendement sans levier.\
**C** : On a oublié le coût de la dette.
:::

::: exam-answer
**Question 3, réponse B** *(L2)*. Des évaluations rares et lentes lissent les rendements.

**A** : Elle prouve seulement que les prix sont rarement mis à jour.\
**C** : Le lissage réduit la volatilité mesurée, il ne l'augmente pas.
:::

::: exam-answer
**Question 4, réponse C** *(L2)*. Le fonds n'a pas dépassé 120.

**A** : On a compté le gain depuis 100.\
**B** : On a pris 20 % de l'écart entre 120 et 115, qui est un manque et non un gain.
:::

::: summary
- MOIC : simple, ignore le temps. IRR : tient compte du temps. **Courbe en J**. On compare par **millésime**.
- Levier : r + (dette ÷ capital) × (r − coût).
- Prix de niveau 3 : volatilité et corrélation **sous-estimées**. Biais du survivant, de remplissage.
- Frais : lire l'énoncé : indépendants ou nets ? seuil dur ? plus haut ?
- Sortie : *lockup*, préavis, *gate*.
:::
