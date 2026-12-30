## Les dettes qui ne disent pas leur nom

Salomé pose une question simple : « combien doit Merisier ? » Théo répond 80 millions, les deux lignes « dette » du bilan. « Et les machines qu'ils louent ? Et la retraite promise aux salariés ? » Une promesse de payer reste une dette, même quand elle porte un autre nom.

### Louer, c'est emprunter

Un **contrat de location** (*lease*) donne le droit d'utiliser un bien contre des paiements. Le **preneur** (*lessee*) utilise, le **bailleur** (*lessor*) possède.

{{let ln = 100*annuity(0.06,4)}}
Merisier loue une machine 100 000 euros par an pendant 4 ans, payables en fin d'année. Son taux d'emprunt est de 6 %. S'engager à payer quatre fois 100 000, c'est devoir la valeur actuelle : **{{= ln ; 1}}** milliers d'euros.

En **IFRS**, le preneur inscrit donc, le premier jour :

- à l'actif, un **droit d'utilisation** (*right-of-use asset*) de {{= ln ; 1}} ;
- au passif, une **dette de location** (*lease liability*) de {{= ln ; 1}}.

Puis, chaque année :

| Année | Dette au début | Intérêts (6 %) | Paiement | Dette à la fin | Amortissement | Charge totale |
|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
{{let l1 = ln*1.06-100}}
{{let l2 = l1*1.06-100}}
{{let l3 = l2*1.06-100}}
| 1 | {{= ln ; 1}} | {{= ln*0.06 ; 1}} | 100 | {{= l1 ; 1}} | {{= ln/4 ; 1}} | {{= ln*0.06+ln/4 ; 1}} |
| 2 | {{= l1 ; 1}} | {{= l1*0.06 ; 1}} | 100 | {{= l2 ; 1}} | {{= ln/4 ; 1}} | {{= l1*0.06+ln/4 ; 1}} |
| 3 | {{= l2 ; 1}} | {{= l2*0.06 ; 1}} | 100 | {{= l3 ; 1}} | {{= ln/4 ; 1}} | {{= l2*0.06+ln/4 ; 1}} |
| 4 | {{= l3 ; 1}} | {{= l3*0.06 ; 1}} | 100 | 0,0 | {{= ln/4 ; 1}} | {{= l3*0.06+ln/4 ; 1}} |

La charge est plus forte au début, plus faible à la fin. Le total est de 400, bien sûr.

Exceptions : les contrats de douze mois au plus, et les petits objets (un ordinateur), restent de simples charges si l'entreprise le choisit.

**US GAAP, côté preneur : deux familles.**

- Location-**financement** (*finance lease*) : comme en IFRS.
- Location **simple** (*operating lease*) : actif et dette au bilan aussi, mais **une seule charge constante** au résultat, 100 par an, toute en exploitation.

Une location est du **financement** si elle transfère l'essentiel des avantages et des risques : le bien devient à nous à la fin ; une option d'achat est presque sûre d'être exercée ; la durée couvre la plus grande partie de la vie du bien ; la valeur actuelle des loyers fait presque toute sa valeur ; ou le bien est si particulier qu'il ne sert qu'à nous.

**Côté bailleur**, les deux référentiels distinguent les deux familles. En financement, il retire le bien de son bilan et inscrit une créance. En location simple, il garde le bien, l'amortit et compte des loyers.

::: remember
Avec la même location, l'entreprise IFRS affiche un **EBITDA** plus élevé que l'américaine en location simple : son loyer s'est transformé en amortissement et en intérêts, tous deux **sous** l'EBITDA. Et son CFO paraît plus haut, car le remboursement du principal va en financement.
:::

### Promettre une retraite

**À cotisations définies** (*defined contribution*, DC). L'entreprise verse chaque année une somme convenue, puis c'est fini. Si les marchés chutent, c'est le salarié qui en souffre. Comptabilité : une charge égale au versement. Aucune dette.

**À prestations définies** (*defined benefit*, DB). L'entreprise **promet** une rente. Si les marchés chutent, ou si les retraités vivent plus longtemps, c'est elle qui paie. Comptabilité : au bilan, la **différence** entre l'engagement actualisé et les actifs mis de côté.

Engagement de 90, actifs du régime de 70 : dette nette de **20**. Une petite baisse du taux d'actualisation, et l'engagement gonfle. Une vieille entreprise industrielle peut devoir plus à ses retraités qu'à ses banques.

| Variation de l'année (IFRS) | Va où ? |
|---|---|
| Coût des droits acquis cette année (*service cost*) | résultat |
| Intérêt net sur la dette nette | résultat |
| Écarts entre prévu et réel (*remeasurements*) | **OCI**, pour toujours |

En US GAAP, les droits passés et les écarts passent aussi par l'OCI, mais ils reviennent peu à peu au résultat.

### Payer avec des actions

Pour garder ses ingénieurs, Merisier leur donne des **actions** ou des **options** (*stock-based compensation*). Aucun euro ne sort. Est-ce gratuit ? Non : les actionnaires actuels cèdent un morceau de l'entreprise.

- On mesure la **juste valeur à la date d'attribution** (*grant date*). Une action : son prix. Une option : un modèle.
- On répartit cette charge sur la **période d'acquisition** des droits (*vesting period*), le temps que le salarié doit rester.
- En face : une hausse des capitaux propres. Rien ne bouge en trésorerie.

Exemple : 60 000 options, de juste valeur 5 euros, acquises en 3 ans. Charge annuelle : 300 000 ÷ 3 = **100 000 euros**.

::: warning
Des entreprises de technologie publient un bénéfice « ajusté », hors rémunération en actions. C'est comme annoncer ses dépenses sans compter la carte de crédit. La **dilution** (chapitre 28) est la vraie facture.
:::

Comparez les hypothèses données dans les notes : durée des options, **volatilité** supposée. Une volatilité plus basse donne une option moins chère, donc une charge plus faible.

### Recompter la dette

Idriss reprend la calculette. Dettes financières : {{= b.debt ; 0}}. Les notes révèlent aussi un déficit de retraite de 4. (Des comptes complets l'afficheraient au bilan ; notre version simplifiée ne lui a pas donné de ligne.) Elles citent enfin quelques locations de moins d'un an, que les normes dispensent d'inscrire et dont le montant est négligeable. « 80 plus 4, je compte 84 », dit-il. Salomé note. Elle appelle cela « la dette ajustée », et c'est la seule qu'elle regarde.

### À l'examen

{{drill:ch034}}

::: summary
- **Preneur IFRS** : actif et dette au bilan, amortissement + intérêts, charge plus lourde au début.
- **Preneur US GAAP** : financement (idem) ou location simple (charge constante).
- **Bailleur** : financement (créance) ou location simple (garde le bien).
- Retraite **DC** : une charge, aucune dette ; risque pour le salarié. **DB** : dette nette = engagement − actifs ; risque pour l'entreprise.
- Rémunération en actions : juste valeur à l'attribution, répartie sur la période d'acquisition ; pas de sortie d'argent, mais une dilution.
:::
