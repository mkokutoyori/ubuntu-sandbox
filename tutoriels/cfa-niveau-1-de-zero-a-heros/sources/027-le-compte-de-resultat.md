## Le compte de résultat : l'entreprise a-t-elle gagné de l'argent ?

« Le bénéfice de Merisier a augmenté de 18 % », annonce le journal. Est-ce une bonne nouvelle ? Cela dépend de la raison. L'entreprise a-t-elle vendu plus de vélos ? Les a-t-elle vendus plus cher ? A-t-elle fait des économies ? A-t-elle simplement vendu un terrain ? Le total ne le dit pas. Il faut regarder comment on y arrive, et c'est le rôle du compte de résultat.

Dans ce chapitre, nous allons descendre cette page ligne par ligne. Nous nous arrêterons ensuite sur les deux endroits où l'entreprise a le plus de liberté : le moment où elle compte ses ventes, et celui où elle compte ses dépenses.

### Descendre ligne par ligne

Commençons par un seul vélo, vendu 1 000 euros. Les pièces et les ouvriers qui l'ont fabriqué ont coûté 590 euros. Il reste 410 euros. Mais il a aussi fallu payer les vendeurs et la publicité, 200 euros, et la recherche de nouveaux modèles, 35 euros. Il reste 175 euros. Les machines se sont un peu usées : 50 euros. Il reste 125 euros. La banque réclame ses intérêts : 25 euros. Il reste 100 euros, dont l'État prend 25. Les propriétaires gardent 75 euros.

Le compte de résultat fait exactement cela pour toute l'entreprise. Chaque sous-total répond à une question différente et porte un nom. Voici celui de Merisier.

| Ateliers Merisier (millions d'euros) | 2025 | 2026 |
|---|:---:|:---:|
| **Chiffre d'affaires** (*revenue* ou *sales*) | {{= a.sales ; 0}} | {{= b.sales ; 0}} |
| Coût des ventes (*cost of sales*) | −{{= a.costOfSales ; 0}} | −{{= b.costOfSales ; 0}} |
| **Bénéfice brut** (*gross profit*) | {{= a.gross ; 0}} | {{= b.gross ; 0}} |
| Frais commerciaux et administratifs (SG&A) | −{{= a.selling ; 0}} | −{{= b.selling ; 0}} |
| Recherche et développement | −{{= a.research ; 0}} | −{{= b.research ; 0}} |
| **EBITDA** | {{= a.ebitda ; 0}} | {{= b.ebitda ; 0}} |
| Amortissements (*depreciation*) | −{{= a.depreciation ; 0}} | −{{= b.depreciation ; 0}} |
| **Résultat opérationnel** (*operating income*, ou EBIT) | {{= a.ebit ; 0}} | {{= b.ebit ; 0}} |
| Intérêts (*interest*) | −{{= a.interest ; 0}} | −{{= b.interest ; 0}} |
| **Résultat avant impôt** (*pretax*) | {{= a.pretax ; 0}} | {{= b.pretax ; 0}} |
| Impôt, à 25 % | −{{= a.tax ; 2}} | −{{= b.tax ; 2}} |
| **Résultat net** (*net income*) | **{{= a.net ; 2}}** | **{{= b.net ; 2}}** |

Le **bénéfice brut** dit ce que rapporte le produit lui-même, avant tout le reste. Le **résultat opérationnel** dit ce que rapporte l'activité, sans se demander comment elle est financée. C'est pourquoi il est placé avant les intérêts : deux usines identiques, l'une endettée et l'autre non, ont le même. Son nom anglais, *earnings before interest and taxes*, dit exactement cela. Le **résultat net** est ce qui reste aux actionnaires.

L'**EBITDA** se place un peu plus haut : on n'y a pas encore retiré l'usure des machines (*depreciation and amortization*). Il est très utilisé, parce qu'il est proche de l'argent que produit l'activité. Attention : aucune norme ne le définit, donc chaque entreprise le calcule un peu à sa façon.

Le résultat net est passé de {{= a.net ; 2}} à {{= b.net ; 2}} millions, soit +{{= (b.net/a.net-1)*100 ; 1}} %. Le journal disait vrai. Voyons d'où vient cette hausse.

### Comparer d'une année à l'autre : tout ramener à 100

Les ventes ont augmenté, et presque toutes les lignes aussi. Pour voir ce qui a vraiment changé, on exprime chaque ligne en pourcentage des ventes. On obtient un compte de résultat **en pourcentage** (*common-size*).

| Pour 100 euros de ventes | 2025 | 2026 |
|---|:---:|:---:|
| Marge brute (*gross margin*) | {{= a.gross/a.sales*100 ; 1}} | {{= b.gross/b.sales*100 ; 1}} |
| Frais commerciaux et administratifs | {{= a.selling/a.sales*100 ; 1}} | {{= b.selling/b.sales*100 ; 1}} |
| Marge opérationnelle (*operating margin*) | {{= a.ebit/a.sales*100 ; 1}} | {{= b.ebit/b.sales*100 ; 1}} |
| Marge nette (*net margin*) | {{= a.net/a.sales*100 ; 1}} | {{= b.net/b.sales*100 ; 1}} |

Une **marge** est donc ce qui reste sur 100 euros de ventes, à un étage donné. Les frais n'ont pas bougé. En revanche, la marge brute a gagné un point : fabriquer un vélo coûte un peu moins cher par rapport à son prix. C'est de là que vient l'amélioration. Merisier a peut-être augmenté ses tarifs ou mieux négocié ses pièces. Il existe une troisième explication possible, moins rassurante, que nous verrons au chapitre 32 avec les stocks.

Cette présentation permet aussi de comparer Merisier avec un concurrent dix fois plus gros.

### Quand une vente devient-elle une vente ?

Au chapitre précédent, la vente était comptée à la livraison. Mais que faire quand le client achète plusieurs choses en même temps ?

Merisier vend 2 400 euros un vélo cargo **avec deux ans d'entretien**. Le jour de la livraison, elle a remis le vélo, mais elle doit encore l'entretien. Elle ne peut donc pas compter les 2 400 euros d'un coup. Combien, alors ? Vendus séparément, le vélo coûterait 2 200 euros et l'entretien 440, soit 2 640 en tout. On partage le prix dans les mêmes proportions.

- Le vélo : 2 400 × 2 200 ÷ 2 640 = **{{= 2400*2200/2640 ; 0}} euros**, comptés à la livraison.
- L'entretien : 2 400 × 440 ÷ 2 640 = **{{= 2400*440/2640 ; 0}} euros**, comptés petit à petit pendant deux ans.

Les normes ont généralisé ce raisonnement en **cinq étapes**, que nous venons de suivre sans le dire.

1. Identifier le **contrat** : une vente à 2 400 euros.
2. Identifier ce que l'on a promis, les **obligations de performance** (*performance obligations*) : un vélo, et un entretien.
3. Déterminer le **prix** total.
4. **Répartir** ce prix entre les promesses.
5. Compter le revenu quand chaque promesse est **tenue**, c'est-à-dire quand le client contrôle ce qu'il a acheté.

Trois situations reviennent souvent.

**Les contrats qui durent.** Une entreprise construit un pont en trois ans, pour 90 millions, et prévoit 60 millions de coûts. À la fin de la première année, elle en a dépensé 24, soit 40 %. On considère que 40 % du travail est fait. Elle compte donc 40 % du prix, soit **{{= 36 ; 0}} millions**, et un bénéfice de 36 − 24 = {{= 12 ; 0}} millions. On dit que le revenu est constaté **à l'avancement** (*over time*). L'argent réellement versé par le client n'intervient pas.

**Les intermédiaires.** Un site vend une nuit d'hôtel à 100 euros, en garde 15 et en reverse 85. Son chiffre d'affaires est-il de 100 ou de 15 ? S'il a acheté la chambre et prend le risque de ne pas la revendre, il est le vendeur, ou **mandant** (« principal » en anglais) : 100. S'il met seulement en relation le client et l'hôtel, il est **agent** : 15. Le bénéfice est le même, mais les ventes paraissent sept fois plus grandes dans le premier cas.

**Les prix incertains.** Si une remise ou un remboursement est possible, on ne compte que la partie du prix que l'on est presque sûr de garder.

::: warning
Comme elle comporte des choix, la ligne des ventes est l'une des plus tentantes à embellir. Un signe doit alerter : si les sommes que les clients **doivent** augmentent plus vite que les ventes, l'entreprise compte peut-être des ventes qui ne seront jamais payées.
:::

### Quand compter une dépense ?

Merisier achète en novembre un cadre à 150 euros, et vend le vélo en février. Quand le coût du cadre doit-il apparaître dans le résultat ? En même temps que la vente, en février. Sinon, novembre aurait une dépense sans recette et février une recette sans dépense. En attendant, le cadre est au bilan, dans les stocks. Ce principe s'appelle le **rattachement** (*matching*). Les dépenses qui ne correspondent à aucune vente précise, comme le chauffage du siège, sont comptées dans la période où elles ont lieu.

Et une machine à 300 000 euros, qui servira dix ans ? La compter en entier la première année n'aurait pas de sens. Il y a donc deux traitements possibles pour une dépense.

- Si elle est consommée tout de suite, comme l'électricité, elle va directement dans le résultat. On dit qu'on la **passe en charge** (*expense*).
- Si elle est utile pendant plusieurs années, on l'inscrit au bilan comme un actif : on l'**immobilise** (*capitalize*). Ensuite, on en retire un morceau chaque année dans le résultat. Ce morceau est l'**amortissement** (*depreciation*).

La frontière n'est pas toujours nette, et le choix change l'image de l'entreprise. Prenons deux entreprises jumelles, qui gagnent chacune 50 par an avant de compter une dépense de développement de 30 faite la première année. La première l'immobilise et l'amortit sur trois ans, soit 10 par an. La seconde passe tout en charge.

| Résultat avant impôt | Année 1 | Année 2 | Année 3 | Total |
|---|:---:|:---:|:---:|:---:|
| Immobilise | 40 | 40 | 40 | 120 |
| Passe en charge | 20 | 50 | 50 | 120 |

Même activité, même argent dépensé, même total. Pourtant, la première année, celle qui immobilise affiche un bénéfice deux fois plus grand. Elle montre aussi plus d'actifs et des résultats plus réguliers. Et sa dépense sera classée comme un investissement, et non comme une dépense d'exploitation, ce qui flatte un autre document que nous verrons au chapitre 30. Les années suivantes, l'effet sur le bénéfice s'inverse.

En 2002, on a découvert que l'opérateur téléphonique américain WorldCom avait inscrit comme investissements des milliards de dollars de frais courants. C'était l'une des plus grosses fraudes comptables de l'histoire. Elle reposait sur le tableau ci-dessus.

::: info
Un cas particulier : quand une entreprise emprunte pour **construire** un bâtiment pendant plusieurs années, les intérêts payés pendant la construction s'ajoutent au coût du bâtiment. Un analyste qui veut savoir si l'entreprise peut payer ses intérêts doit penser à les remettre avec les autres.
:::

### Ce qui se répétera, et ce qui n'arrive qu'une fois

Nous lisons le passé pour deviner l'avenir. Si Merisier a gagné 5 millions en vendant un immeuble, ces 5 millions ne reviendront pas l'an prochain. Il faut donc les mettre à part.

Les normes imposent de présenter séparément les **activités abandonnées** (*discontinued operations*) : une branche entière que l'entreprise a vendue ou va vendre. Son résultat apparaît tout en bas, après impôt.

Les autres événements **inhabituels ou peu fréquents**, comme une restructuration ou un incendie, restent dans le résultat ordinaire. C'est à l'analyste de les repérer et de se demander s'ils se reproduiront. Certaines entreprises annoncent des « charges exceptionnelles » tous les ans ; à force, elles n'ont plus rien d'exceptionnel.

Il peut aussi arriver que l'entreprise change sa façon de compter. Trois cas sont à distinguer.

- Elle change de **méthode**, par exemple pour évaluer ses stocks. Pour que les années restent comparables, elle recalcule aussi le passé : le changement est **rétrospectif**.
- Elle change une **estimation** : une machine prévue pour dix ans n'en durera que huit. On ne pouvait pas le savoir avant, donc on ne touche pas au passé. Le changement est **prospectif**, il ne vaut que pour la suite.
- Elle corrige une **erreur** : elle rectifie les années concernées.

### À l'examen

{{drill:ch027}}

Merisier a gagné 15 millions. Mais si vous possédez cent actions, combien vous revient-il ? C'est l'objet du prochain chapitre, et la division est moins simple qu'elle n'en a l'air.

::: summary
- Ventes → bénéfice brut → EBITDA → résultat opérationnel (EBIT) → avant impôt → résultat net.
- **Marge** : ce qui reste pour 100 euros de ventes. Le compte en pourcentage (*common-size*) permet les comparaisons.
- Revenu en **cinq étapes** : contrat, promesses, prix, répartition, promesse tenue.
- Contrat long : à l'avancement. Agent : seulement la commission.
- **Immobiliser** une dépense augmente le bénéfice d'aujourd'hui et réduit celui des années suivantes. Le total est le même.
- Activités abandonnées : à part, après impôt.
- Changement de méthode : rétrospectif. Changement d'estimation : prospectif.
:::
