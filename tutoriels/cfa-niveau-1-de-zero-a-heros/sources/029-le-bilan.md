## Le bilan, ou la photo de minuit

| Ateliers Merisier (M€), au 31 décembre | 2025 | 2026 |
|---|:---:|:---:|
| Trésorerie (*cash*) | {{= a.cash ; 0}} | {{= b.cash ; 0}} |
| Créances clients (*receivables*) | {{= a.receivables ; 0}} | {{= b.receivables ; 0}} |
| Stocks (*inventories*) | {{= a.inventory ; 0}} | {{= b.inventory ; 0}} |
| **Actifs courants** (*current assets*) | **{{= a.currentAssets ; 0}}** | **{{= b.currentAssets ; 0}}** |
| Usines et machines (*PP&E*) | {{= a.equipment ; 0}} | {{= b.equipment ; 0}} |
| Incorporels (*intangibles*) | {{= a.intangibles ; 0}} | {{= b.intangibles ; 0}} |
| **Total des actifs** | **{{= a.assets ; 0}}** | **{{= b.assets ; 0}}** |
| Fournisseurs (*payables*) | {{= a.payables ; 0}} | {{= b.payables ; 0}} |
| Dette à court terme | {{= a.shortDebt ; 0}} | {{= b.shortDebt ; 0}} |
| Dette à long terme | {{= a.longDebt ; 0}} | {{= b.longDebt ; 0}} |
| **Total des dettes** | **{{= a.liabilities ; 0}}** | **{{= b.liabilities ; 0}}** |
| **Capitaux propres** (*equity*) | **{{= a.equity ; 0}}** | **{{= b.equity ; 0}}** |

Vérifiez : {{= b.liabilities ; 0}} + {{= b.equity ; 0}} = {{= b.assets ; 0}}. La contrainte tient. Et le lien avec le film : {{= a.equity ; 0}} + 15 de bénéfice − 6 de dividendes = **{{= a.equity+b.net-b.dividends ; 0}}**.

**Courant** (*current*) veut dire : transformé en argent, ou à payer, en moins d'un an. Le reste est **non courant**.

::: question
Le bilan dit 69 millions de capitaux propres, la bourse 240. Qui a raison ?
:::

Les deux. Le bilan additionne des coûts passés, avec beaucoup d'absents : la marque, le talent des équipes, les clients fidèles. La bourse estime les bénéfices **futurs**. L'écart est normal ; sa taille est une question.

### Les choses que l'on ne peut pas toucher

Un actif **incorporel** (*intangible asset*) n'a pas de corps : brevet, marque, logiciel, fichier de clients.

| Origine | Au bilan ? |
|---------|-----------|
| **Acheté** à un tiers | oui, à son coût |
| **Créé en interne**, phase de *recherche* | non : une charge |
| **Créé en interne**, phase de *développement* | IFRS : oui, si six conditions sont réunies. US GAAP : non, sauf cas des logiciels |
| **Acquis en rachetant une entreprise** | oui, à sa juste valeur |
| Marque ou clientèle créée soi-même | jamais |

Conséquence étrange : l'entreprise qui a **bâti** sa marque paraît plus pauvre que celle qui l'a achetée.

Durée de vie **finie** : on l'amortit. Durée **indéfinie** : pas d'amortissement, mais un **test de dépréciation** au moins une fois par an.

### Le goodwill, prix de ce qui dépasse

Imaginons que Merisier rachète un petit sellier, Taillefer, pour 40 M€. Ses actifs identifiables valent 45 à leur juste valeur, ses dettes 20. L'actif net vaut donc 25. Pourquoi avoir payé 40 ?

$$ \text{goodwill} = \text{prix payé} - \text{juste valeur de l'actif net} = 40 - 25 $$

Soit **15 M€**, pour les équipes, les synergies, l'espoir. C'est l'**écart d'acquisition** (*goodwill*). Il n'apparaît **que** lors d'un rachat. On ne l'amortit pas ; on le teste chaque année, et on le **déprécie** si l'espoir était trop beau. Une dépréciation de *goodwill* ne coûte pas d'argent aujourd'hui, mais elle avoue que l'on a trop payé hier.

L'analyste calcule souvent les ratios **sans** goodwill, pour comparer une entreprise qui rachète à une autre qui grandit seule.

Si, au contraire, on paie **moins** que l'actif net, c'est une **bonne affaire** (*bargain purchase*) : le gain va tout de suite au résultat.

### Les titres que l'entreprise possède

Comment afficher des actions et des obligations : à leur coût, ou à leur prix du jour ?

| Catégorie (IFRS) | Au bilan | Les variations de valeur vont… |
|---|---|---|
| **Coût amorti** (*amortised cost*) : une dette que l'on garde pour encaisser ses flux | coût amorti | nulle part |
| **Juste valeur par OCI** : on encaisse **et** l'on peut vendre | juste valeur | dans l'**OCI** |
| **Juste valeur par résultat** (FVPL) : tout le reste, dont les dérivés | juste valeur | dans le **résultat net** |

L'**OCI** (*other comprehensive income*) est un sas : des gains et pertes qui touchent les capitaux propres **sans** passer par le résultat net. Résultat net + OCI = **résultat global** (*comprehensive income*).

Les US GAAP parlent, pour les dettes, de titres *held-to-maturity*, *available-for-sale* et *trading* : c'est presque le même découpage. Les actions y passent par le résultat.

Exemple : une obligation achetée 100 vaut 94 en fin d'année. En coût amorti : 100, rien ne bouge. En OCI : 94, et −6 hors du résultat. En FVPL : 94, et −6 **dans** le résultat. Même obligation. Et en mars 2023, des clients de la Silicon Valley Bank ont découvert ce que cachait la première ligne.

### Les dettes longues, et le reste

- **Emprunts** : au coût amorti, en général.
- **Impôts différés** : chapitre 35.
- **Provisions** (*provisions*) : une obligation probable, dont on ignore la date ou le montant exact. La garantie des vélos, par exemple. Si elle n'est que **possible**, on l'écrit seulement dans les notes : c'est un **passif éventuel** (*contingent liability*).

Côté **capitaux propres** : le capital apporté, les bénéfices gardés (*retained earnings*), l'OCI accumulé, moins les actions rachetées (*treasury stock*). Les **intérêts minoritaires** (*non-controlling interests*) sont la part des filiales qui ne nous appartient pas.

### Le bilan en pourcentage

On divise tout par le **total des actifs**.

| % des actifs | 2025 | 2026 |
|---|:---:|:---:|
| Stocks | {{= a.inventory/a.assets*100 ; 1}} | {{= b.inventory/b.assets*100 ; 1}} |
| Usines | {{= a.equipment/a.assets*100 ; 1}} | {{= b.equipment/b.assets*100 ; 1}} |
| Dettes financières | {{= a.debt/a.assets*100 ; 1}} | {{= b.debt/b.assets*100 ; 1}} |
| Capitaux propres | {{= a.equity/a.assets*100 ; 1}} | {{= b.equity/b.assets*100 ; 1}} |

Quelques ratios immédiats :

- **liquidité générale** (*current ratio*) = actifs courants ÷ dettes courantes = {{= b.currentAssets ; 0}} ÷ {{= b.payables+b.shortDebt ; 0}} = **{{= b.currentAssets/(b.payables+b.shortDebt) ; 2}}** ;
- **dette sur capitaux propres** (*debt-to-equity*) = {{= b.debt ; 0}} ÷ {{= b.equity ; 0}} = **{{= b.debt/b.equity ; 2}}** ;
- **levier financier** (*financial leverage*) = actifs ÷ capitaux propres = **{{= b.assets/b.equity ; 2}}**.

Merisier doit plus qu'elle ne possède en propre. Salomé hausse un sourcil.

### À l'examen

{{drill:ch029}}

::: summary
- Courant : moins d'un an. Capitaux propres de fin = début + résultat − dividendes (+ OCI + émissions).
- Incorporel acheté : au bilan. Recherche interne : en charge. Développement : au bilan sous conditions en IFRS.
- **Goodwill** = prix − juste valeur de l'actif net. Pas amorti, testé chaque année.
- Titres : coût amorti, juste valeur par **OCI**, juste valeur par **résultat**.
- Provision : probable, au bilan. Passif éventuel : possible, dans les notes.
- *Common-size* du bilan : en % des **actifs**.
:::
