## Les taux de change : le prix d'une monnaie

Merisier commande des cadres à un fournisseur qui veut être payé en dollars : 110 000 dollars, dans trois mois. Aujourd'hui, un euro s'échange contre 1,10 dollar, donc la facture représente 100 000 euros. Trois mois plus tard, un euro ne vaut plus que 1,03 dollar. Pour obtenir 110 000 dollars, il faut maintenant 106 796 euros. La facture a augmenté de presque 7 % alors que le prix des cadres, lui, n'a pas bougé.

Une entreprise peut donc voir disparaître son bénéfice à cause d'un nombre qu'elle ne contrôle pas. Ce chapitre explique comment lire ce nombre, comment mesurer ses variations, ce qui le fait bouger, et ce que les États essaient d'en faire.

### Le marché des changes

Le prix d'une monnaie exprimé dans une autre s'appelle un **taux de change**, ou un cours. Il se forme sur le **marché des changes** (*foreign exchange*, abrégé FX), le plus grand marché du monde. Il n'a pas de bâtiment : ce sont surtout des banques reliées par des réseaux, jour et nuit.

On y vient pour payer un achat, pour investir à l'étranger, pour se protéger d'une variation (on dit **se couvrir**, *hedge*), ou pour parier sur une variation (on dit **spéculer**).

Trois sortes d'opérations y sont courantes. L'échange immédiat se fait **au comptant** (*spot*) ; en pratique, l'argent arrive deux jours plus tard. On peut aussi fixer aujourd'hui le cours d'un échange qui aura lieu dans trois mois : c'est une opération **à terme** (*forward*), que nous avons découverte au chapitre 7. Enfin, le **swap de change** (*FX swap*) combine les deux : on échange des euros contre des dollars aujourd'hui, et l'on convient en même temps du cours auquel on fera l'échange inverse plus tard. C'est une façon d'emprunter une monnaie en prêtant l'autre.

### Lire un cours

Voici une source inépuisable d'erreurs : un cours peut s'écrire dans les deux sens. « 1,10 dollar par euro » et « 0,91 euro par dollar » disent la même chose.

Le programme du CFA écrit USD/EUR = 1,10. (USD est le code du dollar américain, EUR celui de l'euro, GBP celui de la livre, JPY celui du yen, CHF celui du franc suisse.) Lisez la barre comme le mot « par » : 1,10 dollar **par** euro.

La monnaie du bas, dont on prend une unité, s'appelle la monnaie de **base** (*base currency*). La monnaie du haut, dans laquelle on exprime le prix, s'appelle la monnaie de **prix** (*price currency*). C'est comme le prix des pommes : 2 euros **par** kilo ; le kilo est la base, l'euro donne le prix.

::: warning
Les professionnels écrivent souvent « EUR/USD = 1,10 » pour dire la même chose, dans l'ordre inverse. À l'examen, fiez-vous à la convention de l'énoncé, et surtout à la phrase « tant de … par … » quand elle est donnée.
:::

### De combien une monnaie a-t-elle monté ?

USD/EUR passe de 1,10 à 1,21. Il faut maintenant plus de dollars pour obtenir un euro : l'euro s'est **apprécié**. De combien ? 1,21 ÷ 1,10 − 1 = **+10 %**. Le calcul est direct, parce que le cours donne justement le prix de l'euro.

Et le dollar, de combien s'est-il **déprécié** ? On voudrait répondre 10 %. Vérifions. Avant, un dollar valait 1 ÷ 1,10 = 0,9091 euro. Maintenant, il vaut 1 ÷ 1,21 = 0,8264 euro. La variation est de 0,8264 ÷ 0,9091 − 1 = **−9,09 %**. Ce n'est pas la même chose. Vous reconnaissez le phénomène du chapitre 4 : une hausse de 25 % est effacée par une baisse de 20 %.

::: remember
Un cours donne le prix de la monnaie de **base**. Pour connaître la variation de l'**autre** monnaie, on retourne d'abord les deux cours (1 divisé par le cours), puis on calcule.
:::

### Ce que l'on peut vraiment acheter : le cours réel

Une Européenne prépare un voyage aux États-Unis. En un an, l'euro a pris 10 % face au dollar : chaque euro lui donne 10 % de dollars en plus. Son voyage sera-t-il 10 % moins cher ? Pas si les prix américains ont augmenté entre-temps.

Le taux de change ordinaire est dit **nominal**. Le taux de change **réel** tient compte des prix dans les deux pays :

$$ \text{réel}_{A/B} = \text{nominal}_{A/B} \times \frac{CPI_B}{CPI_A} $$

CPI (*consumer price index*) est l'indice des prix à la consommation d'un pays : il mesure le coût d'un panier de courses type. Avec A pour les États-Unis et B pour l'Europe, supposons que les prix aient monté de 6 % là-bas et de 2 % ici. Le cours réel varie de 1,10 × 1,02 ÷ 1,06 − 1 = **5,8 %**. L'euro a donc gagné environ 6 % de pouvoir d'achat, et non 10. Le reste a été mangé par la hausse des prix américains.

Une théorie en découle. Si les prix montent plus vite dans un pays, sa monnaie devrait perdre de la valeur dans la même proportion, de sorte que le même panier coûte à peu près la même chose partout. C'est la **parité des pouvoirs d'achat** (*purchasing power parity*, PPP). Elle se vérifie assez bien sur dix ou vingt ans, et très mal sur quelques mois.

### Laisser flotter, ou fixer ?

Certains pays laissent le marché décider de la valeur de leur monnaie. D'autres veulent la fixer, pour que leurs entreprises sachent à quoi s'attendre. Entre les deux, il existe toute une échelle. La voici du plus rigide au plus souple.

- **Renoncer à sa monnaie.** Le pays utilise celle d'un autre, comme le dollar, ou une monnaie partagée, comme l'euro. Il n'y a plus de cours à défendre.
- **Garantir chaque billet.** Le pays garde sa monnaie, mais n'émet un billet que s'il possède en réserve la quantité de dollars correspondante. Tout le monde peut donc échanger, et la promesse est crédible. C'est la **caisse d'émission** (*currency board*).
- **Promettre un cours.** Le pays annonce : « un dollar vaudra 10 ». Il intervient pour tenir parole, sans avoir de quoi échanger tous les billets. C'est la **parité fixe** (*fixed peg*).
- **Promettre un intervalle.** Le cours peut varier entre 9,8 et 10,2, par exemple. C'est la **bande de fluctuation** (*target zone*).
- **Promettre un cours qui bouge.** Si les prix montent plus vite que dans les autres pays, le cours est ajusté un peu chaque mois. C'est la **parité glissante** (*crawling peg*).
- **Ne rien promettre, mais intervenir parfois.** Le marché décide, et la banque centrale agit quand les mouvements sont trop brusques. C'est le **flottement géré** (*managed float*).
- **Ne rien promettre et ne pas intervenir.** C'est le **flottement libre** (*independently floating*).

Pour vous repérer, demandez ce que le pays **promet**. Plus la promesse est forte, plus le système est rigide.

Pourquoi ne pas tous choisir un cours fixe, si rassurant ? Nous l'avons vu au chapitre 21 : il oblige à copier les taux d'intérêt de l'autre pays. Plus généralement, trois choses sont désirables : un change **fixe**, des capitaux qui circulent **librement**, et une politique monétaire **indépendante**. Un pays ne peut en avoir que **deux** à la fois. S'il fixe son change et choisit ses taux librement, les capitaux partiront vers les taux plus élevés, sauf s'il ferme ses frontières aux mouvements de capitaux.

### Une monnaie faible aide-t-elle à exporter ?

Un pays importe plus qu'il n'exporte : il a un **déficit commercial**. Son gouvernement a une idée : faire baisser la valeur de la monnaie. Les vélos du pays deviendront moins chers pour les étrangers, qui en achèteront plus, et les produits importés deviendront plus chers, donc on en achètera moins. Le déficit devrait se réduire.

Est-ce certain ? Faisons le compte. Le pays exporte pour 100 et importe pour 100. Sa monnaie perd 10 %. Deux effets se produisent en même temps : on vend un peu plus et on achète un peu moins, mais chaque produit importé coûte 10 % de plus.

**Premier cas : les gens changent peu leurs habitudes.** Les étrangers achètent 3 % de plus : les exportations passent à 103. Les importations sont surtout du pétrole, dont on ne peut pas se passer. On en achète seulement 4 % de moins, mais 10 % plus cher : 100 × 0,96 × 1,10 = 105,6. Le solde était nul ; il est maintenant de 103 − 105,6 = **−2,6**. La baisse de la monnaie a **aggravé** la situation.

**Second cas : les gens réagissent fortement.** Les importations sont des sacs de luxe, dont on se passe facilement. Les exportations augmentent de 8 %, donc 108. Les importations diminuent de 9 % : 100 × 0,91 × 1,10 = 100,1. Le solde devient **+7,9**. Le but est atteint.

Tout dépend donc de la réaction des quantités au prix, que l'on appelle l'**élasticité** : le pourcentage de variation des quantités pour 1 % de variation du prix. Pour une monnaie qui baisse de 10 %, elle était de 0,3 et 0,4 dans le premier cas, de 0,8 et 0,9 dans le second. La limite entre les deux situations s'appelle la **condition de Marshall-Lerner** :

$$ \omega_X \varepsilon_X + \omega_M(\varepsilon_M - 1) > 0 $$

ω~X~ et ω~M~ sont les parts des exportations et des importations dans le commerce total, ε~X~ et ε~M~ leurs élasticités. Le −1 représente le renchérissement des importations, qu'il faut d'abord compenser. Quand exportations et importations sont égales, comme ici, la condition devient simplement ε~X~ + ε~M~ > 1. Dans le premier cas, 0,3 + 0,4 = 0,7 : le déficit se creuse. Dans le second, 0,8 + 0,9 = 1,7 : il se réduit.

Il faut aussi de la patience. Au moment où la monnaie baisse, les contrats sont déjà signés : on importe les mêmes quantités, mais plus cher. Le déficit commence donc par **s'aggraver**. Quelques mois plus tard, les acheteurs s'adaptent et il se réduit. La courbe descend d'abord, puis remonte, en dessinant un J : c'est la **courbe en J** (*J-curve*).

<figure><img src="figures/courbe-en-j.svg" alt="La balance commerciale après une dépréciation"/><figcaption>Après la baisse de la monnaie, le solde commercial commence par se dégrader avant de s'améliorer.</figcaption></figure>

Il y a une autre façon de regarder le problème, dite de l'**absorption**. Un pays qui importe plus qu'il n'exporte consomme, au total, plus qu'il ne produit. Pour réduire le déficit, il faut qu'il produise plus ou qu'il dépense moins. Si toutes les usines tournent déjà à plein, une monnaie plus faible ne peut pas faire augmenter la production : elle ne fera que monter les prix.

Vérifions avec des nombres. Au cours de l'année, les ménages et les entreprises épargnent 150, et les entreprises investissent 200 en machines : il leur manque 50. L'État reçoit 300 d'impôts et dépense 330 : il lui manque 30. Au total, le pays a dépensé 80 de plus qu'il n'a gagné. Ces biens en plus, il a bien fallu les acheter ailleurs : son déficit commercial est de 80. Et comme il ne les a pas payés avec ses revenus, c'est l'étranger qui lui a prêté 80.

On résume cela par une égalité toujours vraie :

$$ X - M = (S - I) + (T - G) $$

À gauche, le solde commercial : exportations moins importations. À droite, S − I est l'épargne privée moins l'investissement, ici 150 − 200 = −50. T − G est ce que l'État prélève moins ce qu'il dépense, ici 300 − 330 = −30. Un déficit commercial et une entrée de capitaux sont donc les deux faces de la même chose.

On voit aussi pourquoi un pays ne règle pas son déficit seulement en agissant sur sa monnaie : il faut que quelqu'un, ménages, entreprises ou État, épargne davantage ou dépense moins.

### Empêcher l'argent de sortir

Lors d'une crise, tout le monde veut quitter une monnaie en même temps, ce qui précipite sa chute. Un pays peut alors limiter les mouvements de capitaux. Il le fait aussi pour garder des taux bas tout en maintenant un change fixe, pour protéger certains secteurs, ou pour calmer un afflux d'argent étranger qui fait flamber les prix. Ces mesures soulagent pendant un temps. Ensuite, on apprend à les contourner, et les investisseurs étrangers hésitent à revenir.

### À l'examen

::: exam-question
**Question 1.** Le cours CHF/GBP passe de 1,10 à 1,20. De combien le franc suisse (CHF) a-t-il varié par rapport à la livre ?

**A.** −8,33 %\
**B.** −9,09 %\
**C.** 9,09 %
:::

::: exam-question
**Question 2.** Le cours nominal, en devise nationale par devise étrangère, monte de 5 %. L'inflation est de 8 % dans le pays, de 3 % à l'étranger. Que devient le cours réel ?

**A.** Il varie de 10,10 %.\
**B.** Il varie de 5,00 %.\
**C.** Il varie de 0,14 %.
:::

::: exam-question
**Question 3.** Un pays dévalue sa monnaie, et son déficit commercial s'aggrave pendant quelques mois avant de se réduire. Comment l'expliquer ?

**A.** Par une élasticité de la demande devenue infinie\
**B.** Par des contrats déjà signés, qui figent les quantités\
**C.** Par une hausse immédiate de l'épargne nationale
:::

::: exam-answer
**Question 1, réponse A** *(M7)*. Le cours donne le prix d'une livre en francs. On l'inverse pour obtenir le prix du franc : (1 ÷ 1,20) ÷ (1 ÷ 1,10) − 1.

**B** : On ne peut pas simplement changer le signe : la base du calcul change aussi.\
**C** : C'est la hausse de la livre, la devise de base.
:::

::: exam-answer
**Question 2, réponse C** *(M7)*. On corrige le cours par les prix des deux pays : 1,05 × 1,03 ÷ 1,08 − 1. L'inflation nationale a presque tout absorbé.

**A** : Les deux indices de prix sont inversés.\
**B** : C'est la variation nominale, sans tenir compte des prix.
:::

::: exam-answer
**Question 3, réponse B** *(M7)*. C'est la courbe en J : les prix s'ajustent avant les quantités.

**A** : Des quantités très sensibles amélioreraient le solde tout de suite.\
**C** : Une épargne plus forte réduirait le déficit, elle ne l'aggraverait pas.
:::

Vous savez lire un cours et expliquer ses mouvements. Il reste deux calculs pratiques, que l'examen demande presque à chaque session : obtenir un cours à partir de deux autres, et calculer un cours à terme.

::: summary
- A/B se lit « A **par** B » : unités de A (prix) pour une unité de B (base). Le cours mesure la monnaie de **base**.
- Pour la variation de l'autre monnaie, on **retourne** d'abord les cours.
- Cours réel = nominal × CPI de la base ÷ CPI du prix.
- Impossible d'avoir à la fois change fixe, capitaux libres et politique monétaire indépendante.
- Une dépréciation réduit le déficit si les quantités réagissent assez (**Marshall-Lerner**), et après un délai (**courbe en J**).
- X − M = (S − I) + (T − G).
:::
