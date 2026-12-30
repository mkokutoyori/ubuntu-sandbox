## Peut-on croire ces chiffres ?

Vous avez déjà rencontré un tableau de bord où tout était vert, le jour d'une panne. Personne n'avait menti : on avait choisi les bons indicateurs. Les comptes d'une entreprise ont le même problème.

### Deux qualités, à ne pas confondre

- La **qualité du reporting** (*reporting quality*) : l'information est-elle complète, neutre, fidèle ? *La carte est-elle exacte ?*
- La **qualité des résultats** (*earnings quality*) : le bénéfice est-il durable et suffisant ? *Le terrain est-il beau ?*

| | Reporting bon | Reporting mauvais |
|---|---|---|
| **Résultats bons** | l'idéal | on ne peut pas le savoir |
| **Résultats mauvais** | carte exacte d'un marais | on ne peut pas le savoir |

Un reporting honnête est la condition pour juger tout le reste. Des résultats de haute qualité viennent de l'activité normale, se répètent, dépassent le coût du capital, et sont accompagnés d'argent.

### Une échelle, du meilleur au pire

1. conforme aux normes, utile, résultats **durables** ;
2. conforme, utile, mais résultats **peu durables** ;
3. conforme, mais choix **biaisés** ;
4. conforme, mais résultats « gérés » (*earnings management*) ;
5. **non conforme** ;
6. **fictif** : la fraude.

::: remember
**Agressif** (*aggressive*) : gonfle le présent, au détriment du futur. **Prudent** (*conservative*) : l'inverse. Les deux sont des biais. Le mieux est **neutre**. Trop de prudence une année prépare un beau bond l'année suivante.
:::

### Le triangle de la fraude

Trois ingrédients :

- une **pression** : un objectif boursier, un bonus, une clause de prêt sur le point de casser ;
- une **occasion** : contrôle interne faible, conseil d'administration endormi, normes qui laissent de la marge ;
- une **justification** : « c'est temporaire, on rattrapera au prochain trimestre ».

Ce qui les retient : le régulateur des marchés, les auditeurs, les prêteurs. Et leurs limites : le régulateur vérifie rarement en profondeur, et l'auditeur est **payé par l'entreprise**, sur un échantillon fourni par elle.

### Embellir la présentation

Les **mesures non-GAAP** (« EBITDA ajusté », « bénéfice sous-jacent ») sont libres. Quand une entreprise en publie, elle doit en général montrer aussi la mesure officielle la plus proche, et **expliquer** le passage de l'une à l'autre. Lisez ce passage. Que retire-t-on ? Toujours des charges, jamais des produits ? Chaque année les « exceptionnelles » ?

### La boîte à outils du maquilleur

| Levier | Pour gonfler le bénéfice |
|--------|--------------------------|
| **Revenus** | livrer trop tôt, forcer les ventes chez les revendeurs (*channel stuffing*), ou facturer sans livrer (*bill-and-hold*) |
| **Créances douteuses** | sous-estimer ceux qui ne paieront pas |
| **Stocks** | choisir la méthode qui convient, oublier de déprécier |
| **Amortissement** | allonger la durée, gonfler la valeur résiduelle |
| **Capitalisation** | envoyer des charges au bilan |
| **Goodwill** | retarder la dépréciation |
| **Provisions** | reprendre une provision trop large (« tirelire ») |
| **Impôts** | réduire la provision sur les DTA |
| **Flux** | retarder les paiements, céder les créances, reclasser |

### Les alarmes

Écrivons quelques règles de supervision, comme vous l'avez fait cent fois.

```python
alertes = {
    "créances plus vite que les ventes": lambda e: e["creances"] > e["ventes"],
    "stocks plus vite que les ventes": lambda e: e["stocks"] > e["ventes"],
    "CFO inférieur au résultat net": lambda e: e["cfo"] < e["net"],
    "amortissement moins lourd que le secteur": lambda e: e["amort"] < e["amort_secteur"],
}
merisier = {"ventes": 11.1, "creances": 13.6, "stocks": 15.4, "cfo": 21, "net": 15, "amort": 11.9, "amort_secteur": 12.5}
for nom, regle in alertes.items():
    print("ALERTE" if regle(merisier) else "  ok  ", nom)
```

```text
ALERTE créances plus vite que les ventes
ALERTE stocks plus vite que les ventes
  ok   CFO inférieur au résultat net
ALERTE amortissement moins lourd que le secteur
```

(Les trois premières valeurs sont des taux de croissance ; l'amortissement est en % des machines du début d'année ; la moyenne du secteur est inventée pour l'exemple.)

Une alerte n'est pas une preuve. C'est une **question** à poser. Les autres signaux classiques :

- un résultat bien supérieur aux flux, année après année ;
- un bond des ventes au **quatrième** trimestre, dans un métier sans saison ;
- des marges qui s'améliorent quand toute la concurrence souffre ;
- des ventes entre sociétés du même groupe ;
- des changements de méthode, d'auditeur ou de directeur financier ;
- des rachats en série, qui brouillent toute comparaison.

::: question
Et Merisier ?
:::

Créances +13,6 %, stocks +15,4 %, ventes +11,1 %. Idriss appelle l'entreprise. Réponse : deux grosses livraisons à une ville, fin décembre, payées en janvier. Il demande la preuve du virement, et il l'obtient. Quant à l'amortissement, un peu léger, il s'explique par des machines récentes, prévues pour durer plus longtemps. Les alertes sont levées, et son carnet a deux lignes de plus.

### À l'examen

::: exam-question
**Question 1.** Une entreprise surestime cette année ses dépréciations et ses provisions. Quel est l'effet probable l'an prochain ?

**A.** Un bénéfice gonflé\
**B.** Aucun effet, car ces charges ne coûtent pas d'argent\
**C.** Un bénéfice réduit
:::

::: exam-question
**Question 2.** Un dirigeant touchera un bonus si le bénéfice atteint 2 euros par action. Quel élément du triangle de la fraude est décrit ?

**A.** L'occasion\
**B.** La justification\
**C.** La pression
:::

::: exam-question
**Question 3.** Quel constat inquiète le plus sur la qualité du chiffre d'affaires ?

**A.** Un flux d'exploitation supérieur au résultat net\
**B.** Des créances clients qui croissent bien plus vite que les ventes\
**C.** Une politique d'amortissement plus rapide que le secteur
:::

::: exam-answer
**Question 1, réponse A** *(C10)*. Les charges ont été avancées, et les provisions pourront être reprises.

**B** : Elles déplacent le bénéfice d'une année à l'autre, même sans argent.\
**C** : Il est réduit cette année, pas la suivante.
:::

::: exam-answer
**Question 2, réponse C** *(C10)*. C'est une incitation à atteindre un chiffre.

**A** : Elle viendrait d'un contrôle faible.\
**B** : Elle est le discours que l'on se tient pour excuser l'acte.
:::

::: exam-answer
**Question 3, réponse B** *(C10)*. Les ventes constatées ne se transforment pas en argent.

**A** : C'est plutôt un signe rassurant.\
**C** : Elle est prudente, et ne concerne pas les ventes.
:::

::: summary
- Qualité du **reporting** : l'information est fidèle. Qualité des **résultats** : le bénéfice est durable.
- **Agressif** : gonfle aujourd'hui. **Prudent** : gonfle demain. Les deux sont biaisés.
- Fraude : **pression**, **occasion**, **justification**.
- Non-GAAP : toujours exiger le passage vers la mesure officielle.
- Alarmes : créances et stocks plus rapides que les ventes, CFO sous le résultat net, choix comptables hors norme.
:::
