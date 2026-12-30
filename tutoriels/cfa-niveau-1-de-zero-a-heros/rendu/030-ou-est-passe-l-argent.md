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
| Résultat net | 15 | point de départ |
| + Amortissements | +10 | une charge, mais aucun paiement |
| − Hausse des créances | −3 | des ventes non encaissées |
| − Hausse des stocks | −4 | des pièces payées, pas encore vendues |
| + Hausse des fournisseurs | +3 | des achats pas encore payés |
| **Flux d'exploitation (CFO)** | **21** | |
| Achats de machines (*capex*) | −21 | |
| **Flux d'investissement (CFI)** | **−21** | |
| Nouvel emprunt | +8 | |
| Dividendes | −6 | |
| **Flux de financement (CFF)** | **+2** | |
| **Variation de la trésorerie** | **+2** | de 8 à 10 |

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

Pour Merisier : 84 + achats − 10 = 95, donc achats = **21**.

### La méthode directe : compter les billets

L'autre méthode liste les encaissements et les décaissements. Même total, autre présentation. On la calcule en corrigeant **chaque ligne** du résultat :

- **reçu des clients** = ventes − hausse des créances = 200 − 3 = **197** ;
- **payé aux fournisseurs** = coût des ventes + hausse des stocks − hausse des dettes fournisseurs = 118 + 4 − 3 = **119** ;
- **autres charges payées** : 40 + 7 = **47** ;
- **intérêts** : **5** ; **impôt** : **5**.

197 − 119 − 47 − 5 − 5 = **21**. Le même CFO. C'est rassurant.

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

```text
indirecte : 21 | directe : 21
```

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

::: exam-question
**Question 1.** Le résultat net est de 50, l'amortissement de 12, le gain sur une cession de 4. Les créances baissent de 6, les stocks montent de 9, les fournisseurs baissent de 2. Quel est le flux d'exploitation ?

**A.** 61\
**B.** 41\
**C.** 53
:::

::: exam-question
**Question 2.** Le coût des ventes est de 300. Les stocks baissent de 15, les dettes fournisseurs montent de 10. Combien a-t-on payé aux fournisseurs ?

**A.** 295\
**B.** 275\
**C.** 305
:::

::: exam-question
**Question 3.** Les immobilisations nettes passent de 400 à 460. L'amortissement est de 50. Une machine de valeur comptable 20 a été vendue. Combien d'achats ?

**A.** 130\
**B.** 110\
**C.** 60
:::

::: exam-question
**Question 4.** Une entreprise qui suit les US GAAP verse des dividendes et des intérêts. Où les classe-t-elle ?

**A.** Dividendes en financement, intérêts en exploitation\
**B.** Les deux en exploitation\
**C.** Les deux en financement
:::

::: exam-answer
**Question 1, réponse C** *(C4)*. 50 + 12 − 4 + 6 − 9 − 2.

**A** : Le gain de cession doit être retiré, pas ajouté.\
**B** : La baisse des créances libère de l'argent : elle s'ajoute.
:::

::: exam-answer
**Question 2, réponse B** *(C4)*. 300 − 15 − 10.

**A** : Une hausse des dettes fournisseurs signifie que l'on a payé moins.\
**C** : Une baisse des stocks réduit les achats ; elle se retranche.
:::

::: exam-answer
**Question 3, réponse A** *(C4)*. 460 − 400 + 50 + 20.

**B** : On a oublié la machine vendue.\
**C** : C'est la seule variation nette, sans l'amortissement ni la vente.
:::

::: exam-answer
**Question 4, réponse A** *(C4)*. La règle américaine ne laisse pas de choix.

**B** : Les dividendes versés rémunèrent les actionnaires : ils vont en financement.\
**C** : C'est une possibilité des IFRS, pas des US GAAP.
:::

::: summary
- CFO + CFI + CFF = variation de la trésorerie.
- **Indirecte** : résultat net + amortissements − gains de cession − hausse des actifs courants + hausse des dettes courantes.
- **Directe** : reçu des clients = ventes − hausse des créances ; payé aux fournisseurs = coût des ventes + hausse des stocks − hausse des fournisseurs.
- Achats = immobilisations de fin − début + amortissement + valeur des ventes.
- US GAAP : intérêts et dividendes reçus, intérêts payés en exploitation ; dividendes versés en financement. IFRS : au choix.
:::
