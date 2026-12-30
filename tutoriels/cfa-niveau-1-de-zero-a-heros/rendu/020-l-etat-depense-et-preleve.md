## L'État dépense et prélève

Un pays a deux manettes pour agir sur son économie. L'une est tenue par le gouvernement : la **politique budgétaire** (*fiscal policy*). L'autre par la banque centrale : la **politique monétaire** (*monetary policy*). Ce chapitre s'occupe de la première.

| | Budgétaire | Monétaire |
|---|---|---|
| Qui décide | gouvernement et parlement | banque centrale |
| Avec quoi | impôts et dépenses | taux d'intérêt et quantité de monnaie |
| Délai pour décider | long | court |
| Peut viser une région, un groupe | oui | non |

### Trois missions

1. **Soutenir ou freiner** la demande globale, pour adoucir le cycle.
2. **Redistribuer** les revenus.
3. **Affecter** les ressources : routes, écoles, défense, recherche.

### Le solde budgétaire

Recettes moins dépenses, sur un an. Négatif : **déficit** (*budget deficit*). Positif : **excédent** (*surplus*). La **dette** publique (*national debt*) est l'accumulation des déficits. Un flux et un stock, à ne pas confondre : le déficit est le débit, la dette est le niveau de la baignoire.

::: question
Comment savoir si une politique est expansionniste ?
:::

On ne regarde pas le solde, mais sa **variation**. Un déficit qui passe de 5 % à 3 % du PIB est une politique **restrictive** (*contractionary*), même s'il reste un déficit. Et il faut encore nettoyer l'effet du cycle : en récession, les impôts rentrent moins **tout seuls**. On regarde donc le déficit **corrigé du cycle** (*structural*, ou *cyclically adjusted*).

- **Expansionniste** : dépenses en hausse, impôts en baisse. On pousse.
- **Restrictive** : l'inverse. On freine.

### Les stabilisateurs automatiques

Quand l'économie ralentit, sans qu'aucune loi soit votée, les allocations chômage montent et l'impôt sur le revenu baisse. Le déficit se creuse, et amortit le choc. Ce sont les **stabilisateurs automatiques** (*automatic stabilizers*), un *auto-scaling* de l'économie. Tout le reste est **discrétionnaire** : quelqu'un doit décider.

### Les outils

**Côté dépenses** : les transferts (retraites, allocations), les dépenses courantes (salaires, fournitures), les investissements (ponts, hôpitaux). **Côté recettes** : les impôts **directs** (sur le revenu, les bénéfices) et **indirects** (sur la consommation).

| Outil | Force | Faiblesse |
|-------|-------|-----------|
| Impôts indirects | rapides à changer, effet quasi immédiat | pèsent plus sur les ménages modestes |
| Impôts directs, transferts | ciblés, redistributifs | longs à modifier |
| Investissement public | effet puissant et durable | des années entre l'annonce et le chantier |

Un bon impôt est **simple**, **efficace** (il déforme peu les choix), **équitable** et **suffisant**. L'équité a deux sens : même situation, même impôt (**horizontale**) ; plus de moyens, plus d'impôt (**verticale**).

### Le multiplicateur

L'État dépense 100. L'ouvrier qui les reçoit en épargne une partie, et dépense le reste ; le boulanger aussi, et ainsi de suite. Une boucle, qui converge.

$$ \text{multiplicateur} = \frac{1}{1 - c(1-t)} $$

c est la **propension marginale à consommer** (la part dépensée d'un euro de plus), t le taux d'imposition. Avec c = 0,8 et t = 0,25 : 1 ÷ (1 − 0,6) = **2,5**. Les 100 euros en font 250, au mieux.

```python
c, t, depense, total = 0.8, 0.25, 100.0, 0.0
for tour in range(1, 30):
    total += depense
    depense *= c * (1 - t)
    if tour in (1, 2, 3, 29):
        print(f"tour {tour:>2} : {total:.2f}")
```

```text
tour  1 : 100.00
tour  2 : 160.00
tour  3 : 196.00
tour 29 : 250.00
```

Et si l'État finance ces 100 par 100 d'impôts en plus ? L'effet n'est pas nul : les contribuables auraient épargné une partie de cet argent. C'est le **multiplicateur du budget équilibré** : positif, mais plus petit.

::: warning
La théorie de l'**équivalence ricardienne** (*Ricardian equivalence*) dit que ce multiplicateur peut être nul. Les gens comprennent qu'un déficit d'aujourd'hui, ce sont des impôts demain ; ils épargnent donc le cadeau fiscal. En pratique, ils ne sont ni aussi prévoyants, ni aussi libres d'emprunter.
:::

### Pourquoi c'est difficile à piloter

Trois retards (*lags*) :

1. **reconnaissance** (*recognition*) : on ne voit la récession que plusieurs mois après son début ;
2. **action** : le parlement débat ;
3. **impact** : l'argent met du temps à circuler.

Corriger une oscillation avec un long retard peut l'**aggraver**. Tout ingénieur qui a réglé une boucle d'asservissement le sait. S'y ajoutent l'**éviction** (*crowding out*) : l'État emprunte tant que les taux montent, et les entreprises renoncent à investir ; et le fait que relancer ne sert à rien si la panne vient d'un manque d'**offre**, et non de demande : on n'obtient que de l'inflation.

### La dette publique est-elle grave ?

**« Non »**, disent les uns : on la doit surtout à nous-mêmes ; elle a payé des investissements utiles ; une économie au ralenti a besoin d'être soutenue.

**« Oui »**, répondent les autres : des impôts futurs plus lourds décourageront le travail ; les marchés peuvent perdre confiance, et exiger des taux plus hauts ; l'État est tenté de rembourser en créant de la monnaie.

Le critère qui réconcilie : comparez le **taux d'intérêt réel** de la dette au **taux de croissance réel**. Si l'économie grandit plus vite que la dette ne coûte, le ratio dette ÷ PIB peut baisser sans effort particulier. Sinon, il enfle comme un prêt mal remboursé.

### À l'examen

::: exam-question
**Question 1.** Le déficit corrigé du cycle passe de 2 % à 4 % du PIB. Comment qualifier la politique budgétaire ?

**A.** Neutre, car la correction du cycle annule l'effet\
**B.** Expansionniste\
**C.** Restrictive
:::

::: exam-question
**Question 2.** La propension marginale à consommer est de 0,75 et le taux d'imposition de 20 %. Quel est le multiplicateur budgétaire ?

**A.** 1,18\
**B.** 4,00\
**C.** 2,50
:::

::: exam-question
**Question 3.** Un emprunt public massif fait monter les taux d'intérêt, et des entreprises annulent leurs projets. Comment s'appelle ce phénomène ?

**A.** L'effet d'éviction\
**B.** L'équivalence ricardienne\
**C.** Un stabilisateur automatique
:::

::: exam-answer
**Question 1, réponse B** *(M3)*. Le déficit se creuse une fois l'effet du cycle retiré : l'État pousse la demande.

**A** : La correction retire le cycle ; ce qui reste est la décision de l'État.\
**C** : Il faudrait que le déficit corrigé diminue.
:::

::: exam-answer
**Question 2, réponse C** *(M3)*. 1 ÷ (1 − 0,75 × 0,80).

**A** : On a multiplié par le taux d'imposition au lieu de sa partie restante.\
**B** : On a oublié les impôts : 1 ÷ (1 − 0,75).
:::

::: exam-answer
**Question 3, réponse A** *(M3)*. L'emprunt public prend la place de l'investissement privé.

**B** : Elle décrit des ménages qui épargnent en prévision d'impôts futurs.\
**C** : Il amortit le cycle sans décision, par exemple par les allocations chômage.
:::

::: summary
- Budgétaire : impôts et dépenses, décidés par le gouvernement. Monétaire : taux et monnaie, banque centrale.
- Expansionniste ou restrictive : on regarde la **variation** du solde **corrigé du cycle**.
- **Stabilisateurs automatiques** : allocations et impôts réagissent seuls.
- Multiplicateur : 1 ÷ [1 − c(1 − t)].
- Trois retards : reconnaissance, action, impact. Éviction : l'emprunt public chasse l'investissement privé.
- Dette soutenable si la croissance réelle dépasse le taux réel.
:::
