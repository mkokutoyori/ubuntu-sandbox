## Le tableau des flux : où est passé l'argent ?

Merisier a gagné 15 millions d'euros en 2026. Sa trésorerie n'a augmenté que de 2 millions. Personne n'a rien volé et les comptes sont justes. Où sont passés les 13 autres ?

Cette question n'est pas un jeu. Une entreprise peut afficher un bénéfice et faire faillite, parce qu'elle ne peut payer ni ses salariés ni ses fournisseurs. On paie avec de l'argent, pas avec du bénéfice. Le **tableau des flux de trésorerie** suit donc l'argent, et lui seul. Nous allons le construire à partir des documents que nous connaissons déjà.

### Trois raisons de faire bouger l'argent

On classe chaque entrée et chaque sortie d'argent dans l'une de ces trois catégories.

L'**exploitation** (*operating*) regroupe l'activité quotidienne : encaisser les clients, payer les fournisseurs, les salariés et l'impôt. Le total s'appelle le flux d'exploitation, abrégé **CFO** (*cash flow from operations*).

L'**investissement** (*investing*) regroupe les achats et ventes de biens durables : machines, bâtiments, autres entreprises, titres. Son total est le **CFI**. L'achat de machines et d'équipements revient si souvent qu'il a son propre nom : le *capex* (*capital expenditure*, dépenses d'investissement).

Le **financement** (*financing*) regroupe les échanges avec ceux qui apportent des capitaux : emprunter, rembourser, émettre des actions, verser des dividendes. Son total est le **CFF**.

La somme des trois donne la variation de la trésorerie. Elle doit correspondre exactement au bilan, sinon il y a une erreur.

### Du bénéfice à l'argent, étape par étape

Partons des 15 millions de résultat net et corrigeons tout ce qui n'est pas de l'argent.

**L'amortissement : +10.** Le compte de résultat a retiré 10 millions pour l'usure des machines. Or personne n'a reçu ces 10 millions. L'argent est sorti le jour où l'on a acheté les machines. Il faut donc remettre 10.

::: error
« L'amortissement fait gagner de l'argent. » Non. On l'ajoute seulement parce qu'on l'avait retiré sans qu'aucun argent ne sorte. On annule une soustraction.
:::

**Les créances : −3.** Les clients devaient 22 millions au début de l'année et 25 à la fin. Sur les 200 millions de ventes, 3 millions n'ont donc pas encore été encaissés. Ils sont dans le bénéfice, pas sur le compte. On les retire.

**Les stocks : −4.** L'entrepôt contient 4 millions de pièces de plus qu'il y a un an. Elles ont été achetées, mais comme elles ne sont pas encore vendues, le compte de résultat ne les a pas comptées. L'argent, lui, est parti. On retire 4.

**Les fournisseurs : +3.** Merisier leur doit 3 millions de plus qu'il y a un an. Elle a donc reçu des pièces qu'elle n'a pas encore payées. On ajoute 3.

Total : 15 + 10 − 3 − 4 + 3 = **21 millions**. L'activité a donc apporté 21 millions en argent, plus que le bénéfice.

::: remember
Quand un **actif** courant augmente (stocks, créances), il absorbe de l'argent : on **soustrait** la hausse. Quand une **dette** courante augmente (fournisseurs), elle en laisse à l'entreprise : on **ajoute** la hausse. Pour une baisse, c'est l'inverse.
:::

Voici le tableau complet.

| Merisier 2026 (millions d'euros) | |
|---|:---:|
| Résultat net | 15 |
| Amortissements | +10 |
| Hausse des créances | −3 |
| Hausse des stocks | −4 |
| Hausse des dettes fournisseurs | +3 |
| **Flux d'exploitation (CFO)** | **21** |
| Achats de machines (*capex*) | −21 |
| **Flux d'investissement (CFI)** | **−21** |
| Nouvel emprunt | +8 |
| Dividendes versés | −6 |
| **Flux de financement (CFF)** | **+2** |
| **Variation de la trésorerie** | **+2** |

La trésorerie passe bien de 8 à 10 millions. Et nous avons la réponse à notre question : l'argent est dans l'usine. Merisier a acheté pour 21 millions de machines.

### Comment connaît-on le montant des achats ?

L'énoncé ne le donne pas toujours. On le retrouve en suivant la ligne « usines et machines » du bilan. Elle augmente quand on achète, elle diminue avec l'usure et quand on vend :

valeur au début + achats − amortissement − valeur des machines vendues = valeur à la fin

Pour Merisier, qui n'a rien vendu : 84 + achats − 10 = 95. Donc achats = **21**.

Que se passe-t-il si l'on vend une machine ? Supposons qu'elle figure au bilan pour 20 et soit vendue 24. Le compte de résultat a enregistré un gain de 4. L'argent reçu, 24, va entièrement en **investissement**. Le gain de 4 est donc déjà compris dedans : il faut le **retirer** du calcul du flux d'exploitation, sinon on le compterait deux fois.

### L'autre méthode : compter directement les encaissements

La méthode que nous venons de suivre part du bénéfice et le corrige. On l'appelle la méthode **indirecte**. Il existe une méthode **directe**, qui dresse la liste de ce que l'on a réellement reçu et payé. Elle donne le même total. Calculons-la, une ligne à la fois.

*Reçu des clients.* On a vendu pour 200, mais 3 ne sont pas encaissés : **197**.

*Payé aux fournisseurs.* Les vélos vendus ont coûté 118. On a en plus acheté 4 de pièces restées en stock : 122 d'achats en tout. Mais 3 n'ont pas encore été payés : **119**.

*Autres dépenses.* Frais commerciaux et recherche : 40 + 7 = **47**. Intérêts : **5**. Impôt : **5**.

Total : 197 − 119 − 47 − 5 − 5 = **21 millions**. C'est bien le même flux d'exploitation.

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

Chaque méthode a son intérêt. La directe montre **d'où** vient l'argent ; les normes la recommandent. L'indirecte montre **pourquoi** le bénéfice et l'argent diffèrent ; c'est elle que presque toutes les entreprises publient.

L'examen demande de savoir passer de l'indirecte à la directe. C'est ce que nous venons de faire, en trois gestes : reprendre toutes les recettes et toutes les charges ; enlever celles qui ne sont pas de l'argent, comme l'amortissement et les gains de cession ; puis corriger chaque ligne avec la variation du bilan qui lui correspond.

### Où classer les intérêts et les dividendes ?

Les intérêts payés à la banque font-ils partie de l'activité quotidienne ou du financement ? On peut défendre les deux. Les normes américaines tranchent ; les IFRS, dans leur version traditionnelle, laissent le choix.

| Flux | US GAAP | IFRS |
|------|---------|------|
| Intérêts payés | exploitation | exploitation **ou** financement |
| Intérêts et dividendes reçus | exploitation | exploitation **ou** investissement |
| Dividendes versés | **financement** | exploitation **ou** financement |
| Impôts payés | exploitation | exploitation, sauf lien direct avec une autre catégorie |

Une entreprise européenne qui classe ses intérêts en financement affiche donc un flux d'exploitation plus élevé qu'une américaine, sans avoir un euro de plus. Il faut corriger avant de comparer.

::: info
La norme IFRS 18, à partir de 2027, supprime l'essentiel de ce choix : pour la plupart des entreprises, les intérêts et dividendes **payés** iront en financement, et ceux qui sont **reçus** en investissement. À l'examen, suivez la règle indiquée par l'énoncé.
:::

Enfin, certaines opérations n'utilisent pas d'argent du tout, comme l'achat d'un terrain payé avec des actions. Elles n'apparaissent pas dans ce tableau, mais dans les notes.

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
**Question 1, réponse C** *(C4)*. On rajoute l'amortissement, on retire le gain de cession, puis on corrige du fonds de roulement : 50 + 12 − 4 + 6 − 9 − 2.

**A** : Le gain de cession doit être retiré, pas ajouté.\
**B** : La baisse des créances libère de l'argent : elle s'ajoute.
:::

::: exam-answer
**Question 2, réponse B** *(C4)*. Le stock a servi une partie des ventes, donc on a moins acheté. Une partie des achats reste à payer : 300 − 15 − 10.

**A** : Une hausse des dettes fournisseurs signifie que l'on a payé moins.\
**C** : Une baisse des stocks réduit les achats ; elle se retranche.
:::

::: exam-answer
**Question 3, réponse A** *(C4)*. Les achats ont compensé l'amortissement et la machine vendue, et ont en plus fait monter le total : 460 − 400 + 50 + 20.

**B** : On a oublié la machine vendue.\
**C** : C'est la seule variation nette, sans l'amortissement ni la vente.
:::

::: exam-answer
**Question 4, réponse A** *(C4)*. La règle américaine ne laisse pas de choix.

**B** : Les dividendes versés rémunèrent les actionnaires : ils vont en financement.\
**C** : C'est une possibilité des IFRS, pas des US GAAP.
:::

Nous savons calculer ces flux. Il reste à en tirer des conclusions : 21 millions, est-ce beaucoup ? est-ce solide ? et que reste-t-il pour les actionnaires ?

::: summary
- CFO (exploitation) + CFI (investissement) + CFF (financement) = variation de la trésorerie.
- **Indirecte** : résultat net + amortissements − gains de cession − hausse des actifs courants + hausse des dettes courantes.
- **Directe** : reçu des clients = ventes − hausse des créances ; payé aux fournisseurs = coût des ventes + hausse des stocks − hausse des dettes fournisseurs.
- Achats = valeur de fin − valeur de début + amortissement + valeur des machines vendues.
- US GAAP : intérêts payés, intérêts et dividendes reçus en exploitation, dividendes versés en financement. IFRS : au choix, dans la version traditionnelle.
:::
