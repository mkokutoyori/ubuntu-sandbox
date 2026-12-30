## Faire parler les flux

Deux entreprises ont un flux d'exploitation de 21. L'une l'obtient en vendant bien ; l'autre en ne payant plus ses fournisseurs. Le total est le même, l'avenir non. Apprenons à lire entre les lignes.

### Trois questions, dans l'ordre

1. **D'où vient l'argent ?** À long terme, seule l'**exploitation** est durable. On ne peut ni emprunter ni vendre ses usines éternellement.
2. **Où va-t-il ?** Investir, rembourser, distribuer.
3. **Le CFO suit-il le résultat ?** S'il est durablement plus faible, le bénéfice est peut-être une promesse que personne ne tient.

Le signe des trois flux raconte l'âge de l'entreprise :

| CFO | CFI | CFF | Portrait probable |
|:---:|:---:|:---:|-------------------|
| − | − | + | jeune pousse : dépense, investit, emprunte |
| + | − | + | **croissance** : Merisier |
| + | − | − | mature : s'autofinance et rend de l'argent |
| − | + | − | en détresse : vend ses biens pour survivre |

### Des flux en pourcentage

Deux présentations : chaque ligne en % des **ventes**, ou chaque entrée en % du total des entrées et chaque sortie en % des sorties. Pour Merisier, le CFO fait {{= cf.operating/b.sales*100 ; 1}} % des ventes, et les investissements autant.

### Le flux de trésorerie disponible

Voici l'un des nombres les plus importants de la finance. Une fois l'activité entretenue, combien reste-t-il **vraiment** ?

**Pour tous les apporteurs de capitaux** : le *free cash flow to the firm*, **FCFF**.

$$ FCFF = CFO + \text{intérêts} \times (1 - t) - capex $$

{{= cf.operating ; 0}} + {{= b.interest ; 0}} × 0,75 − {{= cf.capex ; 0}} = **{{= cf.toFirm ; 2}} M€**.

On remet les intérêts, car ils vont aux prêteurs, qui sont des apporteurs de capitaux. On les remet **nets d'impôt**, puisqu'ils avaient réduit la facture fiscale.

**Pour les seuls actionnaires** : le *free cash flow to equity*, **FCFE**.

$$ FCFE = CFO - capex + \text{emprunts nets} $$

{{= cf.operating ; 0}} − {{= cf.capex ; 0}} + {{= cf.borrowed ; 0}} = **{{= cf.toEquity ; 0}} M€**.

::: warning
Le FCFF autrement, en partant du résultat net : résultat net + charges sans paiement + intérêts × (1 − t) − capex − investissement en besoin de fonds de roulement. Pour Merisier : 15 + 10 + 3,75 − 21 − 4 = {{= 15+10+3.75-21-4 ; 2}}. Même nombre. L'examen donne tantôt l'un, tantôt l'autre.
:::

Voyez ce que cela raconte. L'actionnaire dispose de 8 millions, l'entreprise lui en verse 6. Mais ces 8 viennent **entièrement** de l'emprunt : sans dette nouvelle, il resterait 0. Un dividende financé par la dette… Nadia souligne deux fois.

### Les ratios de flux

**Performance :**

| Ratio | Calcul | Merisier |
|-------|--------|:---:|
| CFO ÷ ventes | combien de centimes encaissés par euro vendu | {{= cf.operating/b.sales*100 ; 1}} % |
| CFO ÷ actifs moyens | rendement en argent des actifs | {{= cf.operating/((a.assets+b.assets)/2)*100 ; 1}} % |
| CFO ÷ capitaux propres moyens | idem, pour l'actionnaire | {{= cf.operating/((a.equity+b.equity)/2)*100 ; 1}} % |
| CFO ÷ résultat opérationnel (*cash-to-income*) | qualité du bénéfice | {{= cf.operating/b.ebit ; 2}} |
| CFO par action | (CFO − dividendes de préférence) ÷ actions | {{= cf.operating/shares ; 2}} € |

**Couverture :**

| Ratio | Calcul | Merisier |
|-------|--------|:---:|
| Couverture de la dette (*debt coverage*) | CFO ÷ dette totale | {{= cf.operating/b.debt*100 ; 1}} % |
| Couverture des intérêts | (CFO + intérêts + impôts payés) ÷ intérêts | {{= (cf.operating+b.interest+b.tax)/b.interest ; 1}} × |
| Réinvestissement | CFO ÷ capex | {{= cf.operating/cf.capex ; 2}} |
| Dividendes | CFO ÷ dividendes | {{= cf.operating/b.dividends ; 1}} × |

Couverture de {{= cf.operating/b.debt*100 ; 0}} % : à ce rythme, il faudrait presque quatre ans de flux d'exploitation, sans rien investir, pour effacer la dette.

### Les astuces pour embellir un CFO

- **Payer plus tard** ses fournisseurs : +, une seule fois.
- **Vendre ses créances** à une banque : l'argent de l'an prochain arrive cette année.
- **Immobiliser** des dépenses courantes : elles glissent de l'exploitation à l'investissement.
- **Classer** les intérêts en financement, quand les IFRS le permettent.

Aucune de ces astuces ne se répète. On les repère en comparant plusieurs années et les variations du besoin en fonds de roulement.

::: error
« FCF négatif, donc mauvaise entreprise. » Un réseau de télécommunications en construction brûle de l'argent pendant des années avant d'en gagner. La bonne question : ce qui est investi rapportera-t-il **plus** que son coût ? Nous y répondrons au chapitre 43.
:::

### À l'examen

{{drill:ch031}}

::: summary
- À long terme, seul le **CFO** est une source durable.
- **FCFF** = CFO + intérêts(1 − t) − capex : pour tous. **FCFE** = CFO − capex + emprunts nets : pour les actionnaires.
- Si les intérêts payés sont classés en financement (IFRS), le CFO ne les a pas déduits : ne les remettez pas.
- CFO ÷ résultat opérationnel : qualité. CFO ÷ dette : solidité.
- Méfiance : retard de paiement, cession de créances, dépenses immobilisées.
:::
