## Usages et prix d'un contrat à terme

Le négociant a accepté de vendre à Merisier son aluminium de juin à 2 400 euros. D'où vient ce prix ? Est-ce sa prévision pour le mois de juin ? On pourrait le croire. Ce chapitre montre que non, et c'est l'idée la plus importante de la partie.

Mais voyons d'abord pourquoi tant de gens signent ces contrats, et quels ennuis ils y trouvent.

### Trois bonnes raisons

**Se protéger.** C'est le cas de Merisier : elle fixe un prix et se consacre à ses vélos. On dit qu'elle se **couvre** (*to hedge*).

**Investir plus simplement.** Un gérant reçoit ce matin 50 millions à placer en actions mondiales. Acheter mille actions lui prendra des semaines. En attendant, il signe un seul contrat sur un indice et suit immédiatement le marché, en déposant peu d'argent. Il pourrait aussi, tout aussi facilement, parier sur une baisse.

**S'informer.** Les prix de ces contrats reflètent ce que pensent des milliers de participants. Le prix des options indique, par exemple, à quel point ils s'attendent à des secousses.

### Les ennuis possibles

**Le levier.** On dépose 5 000 euros et l'on contrôle un contrat de 180 000. Une petite variation du prix efface donc toute la mise.

**Une protection imparfaite.** Merisier utilise un alliage. Le contrat porte sur de l'aluminium pur. Leurs prix se ressemblent, sans être identiques. L'écart entre les deux s'appelle le **risque de base** (*basis risk*).

**Le manque d'argent au mauvais moment.** Certains contrats demandent des versements tout de suite quand le prix évolue contre vous, même si vous êtes sûr de gagner à la fin.

**La défaillance de l'autre partie**, vue au chapitre précédent.

**La contagion.** Quand beaucoup de gens utilisent beaucoup de levier dans le même sens, la panique d'un seul peut les entraîner tous.

### Et dans les comptes ?

La protection de Merisier crée une bizarrerie. En mars, l'aluminium baisse. Le contrat perd de la valeur, et cette perte apparaît dans les comptes. Mais l'économie qu'elle fera sur ses autres achats n'apparaîtra que plus tard. Le bénéfice fait alors des bonds sans raison.

La **comptabilité de couverture** (*hedge accounting*) règle ce problème : elle permet d'enregistrer les deux effets en même temps. On distingue trois cas, selon ce que l'on protège.

- **On protège une valeur.** Merisier a emprunté à taux fixe. Si les taux bougent, la valeur de sa dette change. Elle transforme donc son taux fixe en taux variable. C'est une couverture de **juste valeur** (*fair value hedge*).
- **On protège des paiements futurs.** Merisier a emprunté à taux variable et ne sait pas combien elle paiera l'an prochain. Elle transforme ce taux en taux fixe. Fixer d'avance le prix de l'aluminium répond au même besoin. C'est une couverture de **flux de trésorerie** (*cash flow hedge*).
- **On protège une filiale étrangère.** Merisier possède une société au Japon, dont la valeur en euros varie avec le yen. C'est une couverture d'**investissement net** (*net investment hedge*).

Demandez-vous donc ce qui est incertain : la valeur de ce que l'on a déjà, ou la somme que l'on paiera ?

### D'où vient le prix à terme ?

Prenons un exemple plus simple que l'aluminium. Je veux posséder une action dans un an. Elle vaut 24 euros aujourd'hui et ne versera aucun dividende. On peut emprunter ou placer de l'argent sans risque à 3 %. Quel prix devrait-on me proposer pour l'acheter dans un an ?

Il existe deux façons d'arriver au même résultat.

**Façon 1.** J'emprunte 24 euros, j'achète l'action tout de suite, je la range. Dans un an, je rembourse 24 × 1,03 = 24,72 euros. J'ai l'action, et elle m'a coûté 24,72.

**Façon 2.** Je signe un contrat à terme. Dans un an, je paie le prix convenu et je reçois l'action.

Dans les deux cas, je ne sors rien de ma poche aujourd'hui et je possède l'action dans un an. Les deux doivent donc coûter la même chose. Le prix à terme est de **24,72 euros** :

$$ F_0(T) = S_0 (1 + r)^T $$

S~0~ est le prix d'aujourd'hui, r le taux sans risque, T la durée en années.

::: question
Et si quelqu'un me propose 26 ?
:::

Vous devriez être ravi, mais comme **vendeur**. Aujourd'hui, empruntez 24 euros, achetez l'action, et signez pour la vendre à 26 dans un an. Un an plus tard, livrez l'action, encaissez 26, remboursez 24,72. Il vous reste **1,28 euro**, sans avoir rien mis et sans avoir pris le moindre risque. D'autres vont faire pareil, et le prix va redescendre.

À 23 euros, on ferait l'inverse : vendre l'action à découvert, placer l'argent, et signer pour la racheter.

Relisez la formule. L'opinion de qui que ce soit sur le cours futur n'y apparaît **pas**. Le prix à terme n'est **pas une prévision**. C'est le prix d'aujourd'hui, augmenté de ce que coûte l'attente.

La technique utilisée, reproduire un contrat avec d'autres opérations, s'appelle la **réplication** (*replication*). Elle marche dans tous les sens. Par exemple, posséder l'action et s'être engagé à la vendre à prix fixe, c'est avoir un résultat certain : c'est donc un placement sans risque.

### Quand la garder rapporte, ou coûte

L'action ne versait rien. Que se passe-t-il si elle verse un dividende ?

Dans la façon 1, je possède l'action pendant l'année, donc je touche le dividende. Dans la façon 2, non. Pour que les deux restent équivalentes, le prix à terme doit être **plus bas**.

Et pour l'aluminium ? Dans la façon 1, il faut louer un entrepôt et une assurance. Dans la façon 2, c'est le négociant qui s'en charge. Le prix à terme doit donc être **plus élevé**.

$$ F_0(T) = \big[S_0 - PV(\text{avantages}) + PV(\text{coûts})\big](1 + r)^T $$

PV désigne la valeur actuelle. Appliquons-le à l'action Merisier, qui verse 0,60 euro dans six mois. Valeur actuelle : 0,60 ÷ 1,03^0,5^ = 0,591. Prix à terme : (24 − 0,591) × 1,03 = **24,11 euros**.

Il existe un avantage plus subtil. Une raffinerie qui a du pétrole dans ses cuves peut continuer à tourner pendant une pénurie. Ce confort a une valeur, que l'on appelle le **rendement de commodité** (*convenience yield*). Il abaisse le prix à terme, comme un dividende.

Pour un indice ou une monnaie, les avantages arrivent en continu. On utilise alors la composition continue du chapitre 4 :

$$ F_0 = S_0\,e^{(r + c - i)T} $$

c représente les coûts et i les avantages, exprimés en taux annuels. Pour une monnaie étrangère, l'avantage est l'intérêt que l'on touche en la plaçant : on retrouve le change à terme des chapitres 7 et 24.

Selon ce qui l'emporte, le prix à terme est au-dessus ou au-dessous du prix d'aujourd'hui.

- Au-dessus : on parle de **report** (*contango*).
- Au-dessous : on parle de **déport** (*backwardation*). Pour une matière première, c'est souvent le signe d'une pénurie : on paie cher pour l'avoir tout de suite.

### À l'examen

::: exam-question
**Question 1.** Une action sans dividende cote 80. Le taux sans risque est de 4 %. Un forward à 6 mois se négocie à 83. Que fait un arbitragiste ?

**A.** Il vend l'action à découvert et achète le forward.\
**B.** Il ne fait rien : le forward est à son prix.\
**C.** Il achète l'action à crédit et vend le forward.
:::

::: exam-question
**Question 2.** Le pétrole coûte 70 au comptant. Le stockage coûte 3 en valeur actuelle, le taux est de 5 % et l'échéance d'un an. Sans autre avantage, quel est le prix à terme ?

**A.** 73,50\
**B.** 76,65\
**C.** 70,35
:::

::: exam-question
**Question 3.** Une entreprise emprunte à taux variable et entre dans un swap pour payer un taux fixe. De quelle couverture s'agit-il ?

**A.** Une couverture de flux de trésorerie\
**B.** Une couverture d'investissement net\
**C.** Une couverture de juste valeur
:::

::: exam-answer
**Question 1, réponse C** *(D2)*. Le prix sans arbitrage est de 80 × 1,04^0,5^, soit 81,58. Le forward à 83 est trop cher : on le vend, et on achète l'action.

**A** : Ce serait la bonne opération si le forward était trop bas.\
**B** : Il est trop cher de plus d'un euro.
:::

::: exam-answer
**Question 2, réponse B** *(D2)*. Il faut financer l'achat et le stockage pendant un an : (70 + 3) × 1,05.

**A** : On a oublié le stockage.\
**C** : Les coûts s'ajoutent, ce sont les avantages qui se retranchent.
:::

::: exam-answer
**Question 3, réponse A** *(D2)*. Elle stabilise des paiements incertains.

**B** : Elle concerne une filiale étrangère.\
**C** : Elle protège la valeur d'un actif ou d'une dette à taux fixe.
:::

Le prix est fixé à la signature. Mais que vaut le contrat trois mois plus tard, quand l'action a monté ?

::: summary
- Usages : se couvrir, investir vite, s'informer. Risques : levier, **base**, liquidité, contrepartie.
- Couverture de **juste valeur** : fixe → variable. De **flux** : variable → fixe. D'**investissement net** : filiale étrangère.
- Prix à terme : F~0~ = S~0~(1 + r)^T^. On retire la valeur actuelle des avantages, on ajoute celle des coûts.
- Trop cher : acheter au comptant à crédit et vendre à terme. Trop bas : l'inverse.
- Le prix à terme n'est **pas** une prévision.
- *Contango* : à terme > comptant. *Backwardation* : à terme < comptant.
:::
