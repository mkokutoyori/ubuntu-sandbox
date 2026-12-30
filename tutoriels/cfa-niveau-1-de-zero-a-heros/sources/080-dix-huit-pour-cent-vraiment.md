## Dix-huit pour cent, vraiment ?

L'homme en bleu a dit « 18 % ». Basile demande : « Avant ou après les frais ? Calculé comment ? Sur quels fonds ? Et avec combien de dette ? » Le bleu du costume pâlit un peu.

### Pourquoi c'est difficile

Dans le capital privé, l'argent entre et sort à des dates **choisies par le gérant**. On utilise donc l'**IRR**, avec ses défauts, et le **MOIC** (*multiple of invested capital*) :

$$ MOIC = \frac{\text{argent reçu} + \text{valeur restante}}{\text{argent versé}} $$

Il est simple, mais il **ignore le temps**. Doubler en 3 ans ou en 12 donne « 2× » dans les deux cas : {{= (2**(1/3)-1)*100 ; 1}} % contre {{= (2**(1/12)-1)*100 ; 1}} % par an.

**La courbe en J** (*J-curve*). Les premières années, on paie des frais et l'on n'a rien vendu : rendement **négatif**. Puis viennent les ventes. Juger un fonds de trois ans d'âge est aussi injuste que de noter un gâteau à mi-cuisson.

D'où les **millésimes** (*vintage year*) : on ne compare que des fonds nés la **même année**. Comme le vin, et pour la même raison : le climat du départ compte.

### Trois effets qui embellissent

**Le levier.** Un hedge fund a 100 de capital, emprunte 50 à 4 %, et gagne 8 % sur le tout.

$$ r_L = r + \frac{V_B}{V_C}(r - r_B) $$

8 + 0,5 × (8 − 4) = **{{= 10 ; 1}} %**. Et si les actifs font −6 % ? −6 + 0,5 × (−6 − 4) = **{{= -11 ; 1}} %**. Le levier n'est pas du talent.

**L'évaluation.** La comptabilité classe les actifs en trois niveaux (chapitre 34) : 1, un prix de marché ; 2, un prix observable proche ; 3, un **modèle**. Beaucoup d'actifs alternatifs sont au niveau 3. Des estimations lentes donnent des rendements **lisses** (*stale pricing*) : la volatilité paraît faible, le Sharpe superbe, la corrélation minuscule. C'est un thermomètre que l'on ne relève qu'une fois par trimestre.

**Les bases de données.** Biais du **survivant** (les morts ont disparu) et de **remplissage** (*backfill* : on n'entre dans la base qu'après de bonnes années, en y ajoutant son beau passé).

::: remember
Volatilité faible + prix estimés = méfiance. Le risque n'a pas disparu, il n'est pas mesuré.
:::

### Compter les frais, ligne à ligne

Le fonds de l'homme en bleu : 100 millions au départ. « 2 et 20 », frais de gestion sur la valeur de **fin** d'année. Il passe à 118.

{{let g1 = 118*0.02}}
{{let p1 = 18*0.2}}
**Cas 1. Frais indépendants.**

- gestion : 118 × 2 % = {{= g1 ; 2}} ;
- performance : 18 × 20 % = {{= p1 ; 2}} ;
- total {{= g1+p1 ; 2}}. Rendement **net** : (118 − {{= g1+p1 ; 2}} − 100) ÷ 100 = **{{= 18-g1-p1 ; 2}} %**.

{{let p2 = (18-g1)*0.2}}
**Cas 2. Performance après les frais de gestion** (*net of management fees*) : (18 − {{= g1 ; 2}}) × 20 % = {{= p2 ; 2}}. Net : **{{= 18-g1-p2 ; 2}} %**.

{{let p3 = (18-g1-6)*0.2}}
**Cas 3. Le même, avec un seuil dur de 6 %** : (18 − {{= g1 ; 2}} − 6) × 20 % = {{= p3 ; 2}}. Net : **{{= 18-g1-p3 ; 2}} %**.

**Le plus haut historique.** L'année suivante, le fonds tombe à 100. L'année d'après, il remonte à 112. Le gérant réclame 20 % de 12. Non : le plus haut (net de frais) était d'environ {{= 118-g1-p2 ; 1}}. Il n'a encore rien **regagné**.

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

{{output}}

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

{{drill:ch080}}

::: summary
- MOIC : simple, ignore le temps. IRR : tient compte du temps. **Courbe en J**. On compare par **millésime**.
- Levier : r + (dette ÷ capital) × (r − coût).
- Prix de niveau 3 : volatilité et corrélation **sous-estimées**. Biais du survivant, de remplissage.
- Frais : lire l'énoncé : indépendants ou nets ? seuil dur ? plus haut ?
- Sortie : *lockup*, préavis, *gate*.
:::
