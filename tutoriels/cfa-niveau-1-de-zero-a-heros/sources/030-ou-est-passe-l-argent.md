## Où est passé l'argent ?

Merisier a gagné 15 millions. Sa caisse n'a augmenté que de 2. « Il manque 13 millions ! » s'écrie Théo. Personne n'a volé quoi que ce soit. Le bénéfice est une **opinion**, la trésorerie est un **fait**. Le tableau des flux relie les deux.

### Trois tiroirs

| Tiroir | Anglais | Contient |
|--------|---------|----------|
| **Exploitation** | *operating* (CFO) | vendre, acheter, payer les salariés et l'impôt |
| **Investissement** | *investing* (CFI) | acheter ou vendre des machines, des entreprises, des titres |
| **Financement** | *financing* (CFF) | emprunter, rembourser, émettre des actions, verser des dividendes |

La somme des trois est la **variation de la trésorerie**. Encore une contrainte d'intégrité.

### La méthode indirecte : défaire l'engagement

On part du résultat net, et l'on retire tout ce qui n'est pas de l'argent.

| Merisier 2026 (M€) | | Pourquoi ? |
|---|:---:|---|
| Résultat net | {{= b.net ; 0}} | point de départ |
| + Amortissements | +{{= b.depreciation ; 0}} | une charge, mais aucun paiement |
| − Hausse des créances | −{{= b.receivables-a.receivables ; 0}} | des ventes non encaissées |
| − Hausse des stocks | −{{= b.inventory-a.inventory ; 0}} | des pièces payées, pas encore vendues |
| + Hausse des fournisseurs | +{{= b.payables-a.payables ; 0}} | des achats pas encore payés |
| **Flux d'exploitation (CFO)** | **{{= cf.operating ; 0}}** | |
| Achats de machines (*capex*) | −{{= cf.capex ; 0}} | |
| **Flux d'investissement (CFI)** | **{{= cf.investing ; 0}}** | |
| Nouvel emprunt | +{{= cf.borrowed ; 0}} | |
| Dividendes | −{{= b.dividends ; 0}} | |
| **Flux de financement (CFF)** | **+{{= cf.financing ; 0}}** | |
| **Variation de la trésorerie** | **+{{= cf.operating+cf.investing+cf.financing ; 0}}** | de {{= a.cash ; 0}} à {{= b.cash ; 0}} |

Voilà les 13 millions de Théo : dans l'usine, les stocks et les créances.

::: remember
**Un actif qui monte mange de l'argent. Une dette qui monte en apporte.** Hausse d'un actif courant : on soustrait. Hausse d'une dette courante : on ajoute.
:::

::: question
Pourquoi **ajouter** l'amortissement ? Il fait gagner de l'argent ?
:::

Non. L'argent est sorti le jour de l'**achat** de la machine. L'amortissement a seulement réduit le bénéfice, sans rien payer. On annule une soustraction qui n'était pas de l'argent.

De même, si l'on vend une machine avec un **gain**, on retire ce gain du CFO : tout l'argent de la vente va dans le tiroir **investissement**. Sinon, on le compterait deux fois.

### Retrouver le capex

Le prix des achats ne se lit pas toujours. On le reconstitue :

début + achats − amortissement − valeur comptable des machines vendues = fin

Pour Merisier : {{= a.equipment ; 0}} + achats − {{= b.depreciation ; 0}} = {{= b.equipment ; 0}}, donc achats = **{{= cf.capex ; 0}}**.

### La méthode directe : compter les billets

L'autre méthode liste les encaissements et les décaissements. Même total, autre présentation. On la calcule en corrigeant **chaque ligne** du résultat :

- **reçu des clients** = ventes − hausse des créances = {{= b.sales ; 0}} − {{= b.receivables-a.receivables ; 0}} = **{{= b.sales-b.receivables+a.receivables ; 0}}** ;
- **payé aux fournisseurs** = coût des ventes + hausse des stocks − hausse des dettes fournisseurs = {{= b.costOfSales ; 0}} + {{= b.inventory-a.inventory ; 0}} − {{= b.payables-a.payables ; 0}} = **{{= b.costOfSales+4-3 ; 0}}** ;
- **autres charges payées** : {{= b.selling ; 0}} + {{= b.research ; 0}} = **{{= b.selling+b.research ; 0}}** ;
- **intérêts** : **{{= b.interest ; 0}}** ; **impôt** : **{{= b.tax ; 0}}**.

{{= b.sales-3 ; 0}} − {{= b.costOfSales+1 ; 0}} − {{= b.selling+b.research ; 0}} − {{= b.interest ; 0}} − {{= b.tax ; 0}} = **{{= b.sales-3-b.costOfSales-1-b.selling-b.research-b.interest-b.tax ; 0}}**. Le même CFO. C'est rassurant.

Les normes encouragent la directe ; presque tout le monde publie l'indirecte. La directe dit **d'où** vient l'argent ; l'indirecte explique **pourquoi** le bénéfice et l'argent diffèrent.

Pour passer de l'une à l'autre, l'examen propose trois gestes : regrouper tous les revenus et toutes les charges ; retirer les éléments non monétaires et les gains de cession ; convertir chaque ligne avec les variations du bilan.

```python
bilan_debut = {"créances": 22, "stocks": 26, "fournisseurs": 18}
bilan_fin = {"créances": 25, "stocks": 30, "fournisseurs": 21}
delta = {k: bilan_fin[k] - bilan_debut[k] for k in bilan_debut}
indirecte = 15 + 10 - delta["créances"] - delta["stocks"] + delta["fournisseurs"]
directe = (200 - delta["créances"]) - (118 + delta["stocks"] - delta["fournisseurs"]) - 47 - 5 - 5
print("indirecte :", indirecte, "| directe :", directe)
```

{{output}}

### IFRS ou US GAAP : dans quel tiroir ?

| Flux | IFRS (règle traditionnelle) | US GAAP |
|------|------|---------|
| Intérêts payés | exploitation **ou** financement | exploitation |
| Intérêts reçus | exploitation **ou** investissement | exploitation |
| Dividendes reçus | exploitation **ou** investissement | exploitation |
| Dividendes versés | exploitation **ou** financement | **financement** |
| Impôts payés | exploitation, sauf lien direct avec un autre tiroir | exploitation |

Une entreprise IFRS qui range ses intérêts en financement affiche donc un CFO plus flatteur qu'une américaine, sans gagner un centime de plus.

::: info
La norme IFRS 18, applicable à partir de 2027, supprime l'essentiel de ce choix : pour la plupart des entreprises, intérêts et dividendes **payés** iront en financement, et ceux **reçus** en investissement. Suivez la convention donnée par l'énoncé.
:::

Les opérations **sans argent**, comme un terrain payé avec des actions, n'apparaissent pas dans le tableau : elles sont décrites dans les notes.

### À l'examen

{{drill:ch030}}

::: summary
- CFO + CFI + CFF = variation de la trésorerie.
- **Indirecte** : résultat net + amortissements − gains de cession − hausse des actifs courants + hausse des dettes courantes.
- **Directe** : reçu des clients = ventes − hausse des créances ; payé aux fournisseurs = coût des ventes + hausse des stocks − hausse des fournisseurs.
- Achats = immobilisations de fin − début + amortissement + valeur des ventes.
- US GAAP : intérêts et dividendes reçus, intérêts payés en exploitation ; dividendes versés en financement. IFRS : au choix.
:::
