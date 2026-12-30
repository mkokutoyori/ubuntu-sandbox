## Le risque de crédit

Un fournisseur de freins de Merisier a émis des obligations. Ses ventes baissent, et il doit rembourser l'an prochain. Ses obligations rapportent 2,5 points de plus que celles de l'État. Est-ce assez pour accepter le risque ?

Pour répondre, il ne suffit pas de se demander s'il va faire faillite. Il faut aussi se demander combien on récupérerait dans ce cas. Ce chapitre met ces deux questions en chiffres, puis présente les agences qui y répondent pour nous, avec leurs qualités et leurs défauts.

### Combien vais-je perdre, en moyenne ?

Supposons que vous possédiez non pas une, mais 1 000 obligations de ce genre, à 1 000 euros chacune. Cela fait un million d'euros. L'expérience passée montre qu'en un an, 3 % des emprunteurs de cette catégorie ne paient pas. Trente obligations feront donc défaut. Sur chacune, on récupère en général 40 % de la somme due, en vendant ce que l'entreprise possède encore. Vous perdez donc 600 euros sur chacune des trente, soit 18 000 euros. Rapporté à votre million, c'est 1,8 %.

Mettons des noms sur ces nombres.

- 3 % est la **probabilité de défaut** (*probability of default*, POD).
- 40 % est le **taux de recouvrement** (*recovery rate*, RR).
- 60 %, le reste, est la **perte en cas de défaut** (*loss given default*, LGD) : LGD = 1 − RR.
- La somme due le jour du défaut est l'**exposition** (*exposure at default*, EAD).

$$ \text{perte attendue} = POD \times LGD $$

3 % × 60 % = **1,8 %** par an. Attention à ce que cela signifie : aucune obligation ne perd 1,8 %. La plupart ne perdent rien, quelques-unes perdent 60 %. La perte **attendue** est une moyenne.

### Suis-je assez payé ?

La marge offerte est de 2,5 %, la perte attendue de 1,8 %. La différence, 0,7 %, rémunère l'incertitude et la difficulté de revendre. C'est positif, mais pas énorme.

On peut poser la question autrement. Quelle probabilité de défaut rendrait la marge tout juste suffisante ? On divise : 2,5 % ÷ 60 % = **4,2 %**. Si vous estimez que le risque est de 3 % par an, vous êtes à peu près payé. Si de mauvaises nouvelles vous font penser à 5 %, vous ne l'êtes plus, et il faut vendre. On ne cherche donc pas à savoir si l'entreprise fera défaut, ce que personne ne peut prédire. On cherche à savoir si l'on est **assez payé pour ce doute**.

### Perdre sans défaut

On peut perdre de l'argent alors que l'emprunteur paie tout à l'heure. Il suffit que les autres investisseurs s'inquiètent. Ils exigent une marge plus élevée, donc un rendement plus élevé, donc le prix baisse. Cela arrive souvent quand la note de l'emprunteur est abaissée : c'est le **risque de dégradation** (*downgrade risk*, ou *credit migration*).

La perte se calcule avec les outils du chapitre 65 : la marge fait partie du rendement.

Une obligation a une duration de 7 et une convexité de 70. Sa marge augmente de 0,8 point : −7 × 0,8 + ½ × 70 × 0,008² × 100 = **−5,38 %**.

### D'où peut venir le danger ?

Revenons à notre fournisseur de freins, et faisons le travail d'un banquier.

1. L'entreprise gagne-t-elle assez ? Elle encaisse 5 millions par an et doit en rembourser 12 l'an prochain. C'est sa **capacité** à payer, et elle inquiète.
2. A-t-elle des réserves ? Ses actionnaires ont laissé 20 millions dans l'entreprise, qui absorberont les premières pertes. C'est son **capital**.
3. Que peut-on saisir ? L'atelier est déjà promis à une banque. Il ne reste pas de **garantie** (*collateral*) pour nous.
4. Que lui interdit le contrat ? Elle ne peut pas verser de dividende tant que sa dette est élevée. C'est l'effet des **clauses** (*covenants*).
5. Ses dirigeants sont-ils honnêtes et prudents ? Ils ont toujours payé à l'heure et publié leurs mauvais résultats sans attendre. C'est le **caractère**.

Ces cinq points s'appellent les « cinq C » : *capacity*, *capital*, *collateral*, *covenants*, *character*. Ici, le refinancement de l'an prochain est le vrai danger : c'est donc là qu'il faut chercher davantage.

Le danger peut aussi venir de l'extérieur. Une récession réduit les ventes de vélos, donc celles de freins. Un pays peut aussi bloquer les paiements vers l'étranger.

Enfin, distinguons celui qui ne **peut** pas payer et celui qui ne **veut** pas. Le second cas concerne surtout les États, que l'on ne peut pas facilement traîner devant un tribunal.

### Les agences de notation

Vous ne pouvez pas analyser vous-même des milliers d'emprunteurs. Des **agences de notation** (*credit rating agencies*) le font et résument leur avis par une note. Les trois plus grandes sont Moody's, S&P et Fitch.

| | S&P et Fitch | Moody's |
|---|---|---|
| Qualité exceptionnelle | AAA | Aaa |
| Très bonne | AA | Aa |
| Bonne | A | A |
| Correcte | BBB | Baa |
| *limite de la catégorie investissement* | | |
| Spéculative | BB, B | Ba, B |
| Très risquée | CCC, CC, C | Caa, Ca, C |
| En défaut | D | C |

Des signes affinent la note : BBB+, BBB, BBB− chez les unes ; Baa1, Baa2, Baa3 chez l'autre.

Une agence note d'abord l'**émetteur** dans son ensemble (*issuer rating*). Puis elle note chacune de ses obligations (*issue rating*). Pourquoi deux notes ? Parce que, si une obligation est garantie par une usine et l'autre par rien du tout, on ne récupérera pas la même chose. L'agence ajoute ou retire donc un ou deux crans : c'est l'**ajustement par cran** (*notching*).

Ces notes sont très utiles pour comparer rapidement. Beaucoup de règlements et de contrats s'y réfèrent. Mais elles ont des limites qu'il faut connaître.

- Elles arrivent **tard**. Le prix de l'obligation a souvent baissé avant la dégradation officielle.
- Elles se **trompent** parfois. En 2008, des titres notés AAA, adossés à des crédits immobiliers, se sont effondrés.
- Elles prévoient mal certains événements, comme un procès ou un rachat financé par la dette.
- C'est en général l'**émetteur** qui paie l'agence, ce qui pose un problème d'indépendance.

Une note est donc une opinion informée. Elle aide à commencer une analyse, elle ne la remplace pas.

### Pourquoi les marges bougent

La marge d'une obligation change pour trois sortes de raisons.

L'**économie** : en période de récession, on attend plus de défauts, et toutes les marges s'élargissent. Celles des emprunteurs fragiles augmentent beaucoup plus que les autres.

Le **marché** : si les négociants ont moins envie d'acheter, ou si beaucoup d'obligations nouvelles arrivent en même temps, il devient plus difficile de vendre. La part de la marge qui rémunère la liquidité augmente, même pour un excellent emprunteur.

L'**émetteur** : sa dette grossit, ses profits baissent, sa note est menacée.

Un phénomène étrange peut se produire dans une crise grave. D'ordinaire, on demande une marge plus forte pour prêter plus longtemps. Mais pour une entreprise au bord du gouffre, le danger est **maintenant**. Si elle passe l'année, elle ira mieux. La marge à un an devient alors plus élevée que la marge à dix ans : la courbe de crédit s'**inverse**.

### À l'examen

::: exam-question
**Question 1.** Un prêt a une probabilité annuelle de défaut de 2 % et un taux de recouvrement de 35 %. Quelle est la perte attendue par an ?

**A.** 2,00 %\
**B.** 1,30 %\
**C.** 0,70 %
:::

::: exam-question
**Question 2.** Une obligation de duration 5 et de convexité 30 voit sa marge de crédit augmenter de 1 %. Que devient son prix ?

**A.** −5,15 %\
**B.** 5,15 %\
**C.** −4,85 %
:::

::: exam-question
**Question 3.** Laquelle est une limite des notes de crédit ?

**A.** Elles changent souvent après le marché.\
**B.** Elles empêchent de comparer deux émetteurs.\
**C.** Elles n'existent que pour les États.
:::

::: exam-answer
**Question 1, réponse B** *(O10)*. On multiplie la probabilité de défaut par la part que l'on ne récupère pas : 2 % × (1 − 0,35).

**A** : Ce serait le cas si l'on ne récupérait rien.\
**C** : On a multiplié par le recouvrement au lieu de la perte.
:::

::: exam-answer
**Question 2, réponse C** *(O10)*. Une hausse de la marge agit sur le prix comme une hausse du taux : −5 × 0,01 + ½ × 30 × 0,01².

**A** : Le terme de convexité est positif.\
**B** : Une hausse de la marge fait baisser le prix.
:::

::: exam-answer
**Question 3, réponse A** *(O10)*. Les marges ont déjà bougé quand l'agence se prononce.

**B** : La comparaison rapide est au contraire leur principal intérêt.\
**C** : Elles couvrent aussi les entreprises et les titrisations.
:::

Nous avons supposé que l'emprunteur avait une probabilité de défaut de 3 %. Encore faut-il l'estimer. Le chapitre suivant ouvre les comptes d'un emprunteur avec les yeux d'un prêteur.

::: summary
- Perte attendue = probabilité de défaut × perte en cas de défaut ; perte en cas de défaut = 1 − taux de recouvrement.
- On compare cette perte à la **marge** offerte.
- Hausse de la marge : %ΔP ≈ −duration × Δmarge + ½ × convexité × (Δmarge)².
- Catégorie investissement : jusqu'à BBB−/Baa3.
- Note de l'émetteur, puis note de l'émission (*notching*). Les notes sont utiles mais lentes et faillibles.
- Les marges s'élargissent en récession, quand la liquidité diminue ou quand l'emprunteur s'affaiblit.
:::
