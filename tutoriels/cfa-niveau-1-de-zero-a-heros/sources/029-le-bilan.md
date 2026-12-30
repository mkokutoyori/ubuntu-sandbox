## Le bilan : ce que l'entreprise possède et ce qu'elle doit

Deux familles gagnent toutes les deux 60 000 euros par an. La première possède sa maison et a de l'épargne. La seconde a trois crédits en cours et 200 euros sur son compte. Leur revenu est le même, mais si la voiture tombe en panne, elles ne vivront pas la même semaine.

Pour une entreprise, le compte de résultat donne le revenu. Le **bilan** donne le reste : ce qu'elle a, et ce qu'elle doit, à un moment donné. Nous allons lire celui de Merisier, puis nous arrêter sur les lignes qui posent des questions difficiles : comment évaluer une marque ? un titre financier ? une dette dont on ne connaît pas le montant ?

### Lire le bilan de Merisier

| Au 31 décembre (millions d'euros) | 2025 | 2026 |
|---|:---:|:---:|
| Trésorerie (*cash*) | {{= a.cash ; 0}} | {{= b.cash ; 0}} |
| Créances clients (*receivables*) | {{= a.receivables ; 0}} | {{= b.receivables ; 0}} |
| Stocks (*inventories*) | {{= a.inventory ; 0}} | {{= b.inventory ; 0}} |
| **Actifs courants** (*current assets*) | **{{= a.currentAssets ; 0}}** | **{{= b.currentAssets ; 0}}** |
| Usines et machines (*PP&E*) | {{= a.equipment ; 0}} | {{= b.equipment ; 0}} |
| Actifs incorporels (*intangibles*) | {{= a.intangibles ; 0}} | {{= b.intangibles ; 0}} |
| **Total des actifs** | **{{= a.assets ; 0}}** | **{{= b.assets ; 0}}** |
| Dettes envers les fournisseurs (*payables*) | {{= a.payables ; 0}} | {{= b.payables ; 0}} |
| Emprunts à court terme | {{= a.shortDebt ; 0}} | {{= b.shortDebt ; 0}} |
| Emprunts à long terme | {{= a.longDebt ; 0}} | {{= b.longDebt ; 0}} |
| **Total des dettes** | **{{= a.liabilities ; 0}}** | **{{= b.liabilities ; 0}}** |
| **Capitaux propres** (*equity*) | **{{= a.equity ; 0}}** | **{{= b.equity ; 0}}** |

Vérifions d'abord l'égalité du chapitre 26, pour 2026 : dettes {{= b.liabilities ; 0}} + capitaux propres {{= b.equity ; 0}} = {{= b.assets ; 0}}. C'est bien le total des actifs.

Le tableau sépare ce qui est **courant** de ce qui ne l'est pas. *Courant* veut dire : qui se transformera en argent, ou devra être payé, dans l'année. Les vélos en stock sont courants, l'usine ne l'est pas. Cette séparation permet de poser une question simple : les actifs qui deviendront bientôt de l'argent suffisent-ils à payer les dettes qui arrivent bientôt ? Ici, {{= b.currentAssets ; 0}} millions contre {{= b.payables ; 0}} + {{= b.shortDebt ; 0}} = {{= b.payables+b.shortDebt ; 0}} millions. Oui, largement. Le rapport entre les deux, {{= b.currentAssets/(b.payables+b.shortDebt) ; 2}}, s'appelle la **liquidité générale** (*current ratio*).

Voyons maintenant le lien avec le compte de résultat. Les capitaux propres étaient de {{= a.equity ; 0}} millions. Merisier a gagné 15 millions et en a distribué 6 à ses actionnaires. Il en est resté 9 dans l'entreprise. {{= a.equity ; 0}} + 15 − 6 = **{{= a.equity+b.net-b.dividends ; 0}}**. Les bénéfices ainsi gardés au fil des ans s'appellent les **bénéfices non distribués** (*retained earnings*).

::: question
Le bilan indique 69 millions de capitaux propres. Mais en Bourse, 10 millions d'actions à 24 euros font 240 millions. Où est l'erreur ?
:::

Il n'y en a pas. Le bilan additionne surtout ce que les choses ont **coûté**. Il ignore la réputation de la marque, le savoir-faire des équipes et la fidélité des clients. La Bourse, elle, estime ce que l'entreprise rapportera **à l'avenir**. L'écart entre les deux est normal, et nous apprendrons à l'interpréter au chapitre 52.

### Est-elle trop endettée ?

Deux rapports donnent une première idée. Le premier compare les emprunts aux capitaux propres : {{= b.debt ; 0}} ÷ {{= b.equity ; 0}} = **{{= b.debt/b.equity ; 2}}** (*debt-to-equity*). Pour 1 euro apporté par les propriétaires, les prêteurs en ont apporté 1,16.

Le second compare tous les actifs aux capitaux propres : {{= b.assets ; 0}} ÷ {{= b.equity ; 0}} = **{{= b.assets/b.equity ; 2}}**. C'est le **levier financier** (*financial leverage*). On se souvient du chapitre 4, où acheter avec de l'argent emprunté amplifiait les gains et les pertes : c'est la même idée. Un prêteur commencera à regarder Merisier de près.

On peut aussi exprimer chaque ligne en pourcentage du **total des actifs**, comme on l'avait fait avec les ventes pour le compte de résultat.

| Pour 100 euros d'actifs | 2025 | 2026 |
|---|:---:|:---:|
| Stocks | {{= a.inventory/a.assets*100 ; 1}} | {{= b.inventory/b.assets*100 ; 1}} |
| Usines et machines | {{= a.equipment/a.assets*100 ; 1}} | {{= b.equipment/b.assets*100 ; 1}} |
| Emprunts | {{= a.debt/a.assets*100 ; 1}} | {{= b.debt/b.assets*100 ; 1}} |
| Capitaux propres | {{= a.equity/a.assets*100 ; 1}} | {{= b.equity/b.assets*100 ; 1}} |

La part des emprunts a un peu diminué, celle des capitaux propres a un peu augmenté. Rien d'alarmant.

### Ce que l'on ne peut pas toucher

Une machine se voit. Un brevet, un logiciel ou une marque, non. On les appelle des actifs **incorporels** (*intangible assets*). Combien valent-ils au bilan ?

S'ils ont été **achetés**, c'est facile : on connaît le prix payé. S'ils ont été **créés** par l'entreprise, c'est plus délicat, car on peut toujours prétendre que son idée vaut une fortune. Les normes sont donc prudentes.

- Tant que l'on **cherche** (phase de recherche), rien n'est certain : les dépenses passent en charge.
- Quand on **développe** un produit dont on a démontré qu'il est faisable et vendable, les IFRS demandent d'inscrire ces dépenses à l'actif, si six conditions précises sont réunies. Les US GAAP les passent en charge, sauf pour certains logiciels.
- Une marque ou une clientèle que l'on a construite soi-même n'apparaît **jamais** au bilan.

Il en résulte une bizarrerie : une entreprise qui a **acheté** une marque paraît plus riche que celle qui a mis trente ans à en construire une.

Un brevet expire au bout de vingt ans : sa durée est **finie**, on l'amortit. Une marque peut durer sans limite connue : sa durée est dite **indéfinie**. On ne l'amortit pas, mais on vérifie au moins une fois par an qu'elle n'a pas perdu de valeur.

### Le goodwill : payer plus que ce que l'on voit

{{let gwill = 40-25}}
Merisier rachète Taillefer, un petit fabricant de selles, pour 40 millions d'euros. On évalue tout ce que Taillefer possède : machines, stocks, brevet, pour 45 millions au total. Il a 20 millions de dettes. Il vaut donc, élément par élément, 45 − 20 = 25 millions. Pourquoi en payer 40 ?

Pour ce qui ne figure sur aucune liste : une équipe qui fonctionne, des clients fidèles, les économies que l'on espère faire en réunissant les deux entreprises. Cet excédent de {{= gwill ; 0}} millions doit bien apparaître quelque part, puisque l'argent est sorti. On l'inscrit à l'actif sous le nom d'**écart d'acquisition** (*goodwill*).

$$ \text{goodwill} = \text{prix payé} - \text{juste valeur de l'actif net} $$

La **juste valeur** (*fair value*) est le prix que l'on obtiendrait en vendant un bien aujourd'hui sur le marché. L'**actif net** est l'ensemble des actifs moins les dettes.

Le goodwill n'apparaît que lors d'un rachat. On ne l'amortit pas. On vérifie chaque année que l'espoir est encore justifié. S'il ne l'est plus, on réduit sa valeur, et cette perte passe dans le résultat. Aucun argent ne sort ce jour-là : l'argent est parti au moment de l'achat. Mais l'entreprise reconnaît qu'elle a payé trop cher.

Si, au contraire, on achète pour moins que l'actif net, on fait une **bonne affaire** (*bargain purchase*), et la différence est comptée tout de suite comme un gain.

### Les titres que l'entreprise possède

Merisier peut placer sa trésorerie en obligations. L'une d'elles, achetée 100, ne vaut plus que 94 en fin d'année, parce que les taux d'intérêt ont monté. Que faut-il écrire au bilan : 100 ou 94 ? Et faut-il compter une perte de 6 ?

Cela dépend de ce que l'on compte en faire. Si l'on va la garder jusqu'au remboursement, on récupérera 100, et le prix du moment n'a pas d'importance. Si l'on risque de la vendre demain, il en a beaucoup. Les IFRS prévoient trois catégories.

1. **Au coût amorti** (*amortised cost*). On compte la garder pour encaisser ses paiements. Le bilan garde 100, et rien n'apparaît ailleurs.
2. **À la juste valeur par OCI.** On encaisse les paiements, mais on peut aussi la vendre. Le bilan montre 94. La baisse de 6 réduit les capitaux propres, mais **sans passer** par le résultat net.
3. **À la juste valeur par résultat.** C'est le cas de tout le reste, notamment des titres achetés pour être revendus. Le bilan montre 94, et la perte de 6 est comptée **dans** le résultat net.

L'**OCI** (*other comprehensive income*, « autres éléments du résultat global ») est donc une rubrique d'attente : on y met certains gains et pertes que l'on ne veut pas mélanger au bénéfice de l'année. Le résultat net plus l'OCI forment le **résultat global** (*comprehensive income*).

Les US GAAP ont un découpage proche pour les obligations, avec d'autres noms : *held-to-maturity* (gardé jusqu'au bout), *available-for-sale* (disponible à la vente), *trading* (destiné à la revente). Les actions, elles, y passent par le résultat.

Ce choix n'est pas un détail. En mars 2023, la banque californienne Silicon Valley Bank détenait énormément d'obligations de la première catégorie. Leur baisse de valeur ne figurait pas au bilan, seulement dans les notes. Quand les clients l'ont comprise, ils ont retiré leur argent, et la banque a fermé en deux jours.

### Des dettes dont on ne connaît pas le montant

Merisier garantit ses vélos deux ans. Elle sait que certains reviendront en réparation, sans savoir lesquels ni combien cela coûtera. Doit-elle attendre ? Non : l'obligation existe dès la vente. Elle estime donc un montant et l'inscrit au bilan. Une telle dette, **probable** mais de date ou de montant incertain, s'appelle une **provision** (*provision*, au pluriel *provisions*).

Si l'obligation est seulement **possible**, comme un procès dont l'issue est très incertaine, elle n'entre pas au bilan. On la décrit dans les notes : c'est un **passif éventuel** (*contingent liability*).

### Du côté des propriétaires

Le bilan de Merisier résume les capitaux propres en une ligne. Celui d'une grande entreprise en montre plusieurs. Construisons-les un par un, en millions d'euros.

- Les actionnaires ont apporté 40 à la création et lors des augmentations de capital : c'est le **capital apporté** (*contributed capital*).
- Depuis, l'entreprise a gagné de l'argent et en a gardé 37 : ce sont les **bénéfices non distribués**, que nous venons de voir. Total : 77.
- Certains de ses titres ont perdu 2, sans passer par le résultat : c'est l'**OCI accumulé** (*accumulated other comprehensive income*). Total : 75.
- Elle a racheté pour 5 de ses propres actions. Cet argent est retourné aux actionnaires qui ont vendu, donc on le retire : ce sont les **actions propres** (*treasury stock*). Total : **70**.

Ces 70 millions appartiennent à ses actionnaires. Il manque encore une ligne. L'entreprise possède 80 % d'une filiale dont l'actif net est de 10. Comme elle la dirige, elle inscrit à son bilan **toutes** les machines et toutes les dettes de cette filiale, comme si elle en possédait 100 %. Or 20 % de ces 10 millions, soit 2, appartiennent à quelqu'un d'autre. Pour que les comptes restent justes, on l'indique : ce sont les **intérêts minoritaires** (*non-controlling interests*). Le total des capitaux propres est donc de 72, dont 70 pour les actionnaires de l'entreprise.

L'analyste s'en sert de deux façons. Il compare les deux premières lignes : une entreprise dont les capitaux propres viennent surtout de bénéfices accumulés s'est développée par son travail ; si tout vient des apports, elle n'a peut-être encore rien gagné. Et il retire les minoritaires quand il calcule ce qui revient à une action.

### À l'examen

{{drill:ch029}}

En comparant les deux colonnes du bilan, on remarque une chose étrange. Merisier a gagné 15 millions, et pourtant sa trésorerie n'est passée que de {{= a.cash ; 0}} à {{= b.cash ; 0}} millions. Où est l'argent ?

::: summary
- **Courant** : converti en argent ou payé dans l'année. Liquidité générale = actifs courants ÷ dettes courantes.
- Capitaux propres de fin = début + résultat net − dividendes (+ OCI, + émissions, − rachats).
- Incorporel acheté : à son coût. Recherche : en charge. Développement : à l'actif sous conditions en IFRS. Marque créée soi-même : jamais.
- **Goodwill** = prix payé − juste valeur de l'actif net. Pas d'amortissement, un test chaque année.
- Titres : coût amorti (rien ne bouge), juste valeur par **OCI**, juste valeur par **résultat**.
- Provision : **probable**, au bilan. Passif éventuel : **possible**, dans les notes.
:::
