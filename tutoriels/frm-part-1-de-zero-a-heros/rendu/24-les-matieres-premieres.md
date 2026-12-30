## Les matières premières : un prix que l'on range dans un hangar

Une action tient dans un tiroir. Dix mille tonnes de blé, non. Il faut un silo, une assurance, et des chats. C'est toute la différence de ce chapitre.

### Trois forces

| Force | Symbole | Effet sur le prix à terme |
|-------|:-------:|---------------------------|
| le taux d'intérêt | *r* | l'argent immobilisé coûte : **+** |
| le **stockage** (*storage cost*) | *u* | il coûte aussi : **+** |
| le **rendement d'opportunité** (*convenience yield*) | *y* | avoir la marchandise **sous la main** a une valeur : **−** |

$$ F = S\,e^{(r+u-y)T} $$

Le *convenience yield* est l'idée originale. Une raffinerie préfère le pétrole dans ses cuves à une promesse de livraison. Si la livraison tarde, elle s'arrête. Plus la marchandise est **rare**, plus ce confort vaut cher. Pour l'or ou l'argent, que l'on détient comme un placement, il est à peu près nul.

Ces trois forces réunies s'appellent le **coût de portage** (*cost of carry*).

Souvent, l'examen vous demande de **déduire** *y*. Pétrole à 80, futures à six mois à 77, taux de 5 %, stockage de 2 % : y = 0,05 + 0,02 − ln(77 ÷ 80) ÷ 0,5 = **14,6 %**. Du pétrole très demandé.

On peut aussi **emprunter** une marchandise, par exemple de l'or. Son loyer est le **taux de location** (*lease rate*), qui joue le rôle d'un rendement : F = S e^(r−l)T^.

### Contango et déport

- **Contango** : les prix à terme **montent** avec l'échéance. Le stockage et les taux dominent.
- **Déport** (*backwardation*) : ils **baissent** avec l'échéance. Le confort domine : tout le monde en veut **maintenant**.

<figure><img src="figures/contango.svg" alt="Contango et déport"/><figcaption>La même marchandise peut passer de l'un à l'autre en quelques semaines</figcaption></figure>

Et Metallgesellschaft ? Sa stratégie de renouvellement gagnait un peu chaque mois en déport : on revend cher le contrat qui arrive à échéance, on rachète moins cher le suivant. Le marché est passé en contango, et chaque mois est devenu une perte.

### Chacune son caractère

- **Produits agricoles** : saisonniers. Avant la récolte, les stocks sont bas, et les prix hauts. Le climat fait la loi.
- **Métaux** : pas de saison ; les métaux précieux se comportent comme des placements.
- **Pétrole** : stockable, mais cher à transporter. Le *Brent* et le *WTI* n'ont pas le même prix, parce qu'ils ne sont pas au même endroit.
- **Gaz naturel** : cher à stocker, donc saisonnier (chauffage, climatisation).
- **Électricité** : elle ne se **stocke** presque pas. Aucun arbitrage de portage n'est possible, et les prix peuvent être multipliés par cent en quelques heures.
- **Météo** : on la négocie par les **degrés-jours** : HDD (*heating degree days*, froid) et CDD (*cooling degree days*, chaud), l'écart d'une journée à 65 °F. Une journée à 50 °F donne 15 HDD.

### Un prix à terme prévoit-il, finalement ?

Pour une marchandise, on relie le prix à terme au comptant **attendu** par le rendement *k* que les investisseurs exigent pour porter ce risque :

$$ F = E(S_T)\,e^{(r-k)T} $$

Si l'actif a un risque systématique positif, alors *k* > *r*, et le futures est **inférieur** au prix attendu (*normal backwardation*). Si son risque est nul, les deux sont égaux.

::: warning
*Backwardation* a donc deux sens : une **courbe** qui descend (prix à terme contre comptant), et la **normal backwardation** (prix à terme contre comptant **attendu**). Regardez à quoi l'énoncé compare.
:::

### L'arbitrage passe par le hangar

L'or vaut 2 000, son stockage coûte 30 par an et par once, payés à la fin, le taux est de 5 %. Prix à terme juste : on traite le stockage comme un revenu **négatif**. Sa valeur présente U s'ajoute au comptant :

$$ F = (S+U)\,e^{rT} $$

U = 30 e^−0,05^, donc F = 2 000 e^0,05^ + 30 = **2 132,54**.

- Le marché cote **2 170** ? On emprunte, on achète l'or, on le stocke, on vend à terme : 37,46 de gain par once.
- Il cote **2 090** ? Il faudrait vendre l'or aujourd'hui et le racheter à terme. Celui qui en **possède** le fera volontiers. Mais pour le blé ou le pétrole, celui qui en possède en a **besoin** : il ne le vendra pas. L'arbitrage ne marche que dans un sens.

Voilà la vraie raison d'être du *convenience yield*. Pour une marchandise que l'on consomme, on a seulement F ≤ (S + U)e^rT^. Et *y* n'est que le nom que l'on donne à l'écart.

### Ce que coûte un renouvellement

Un fonds « investi dans le pétrole » ne possède pas un seul baril. Il détient le futures du mois, et le remplace chaque mois par le suivant. Si le premier vaut 81 et le suivant 82,40, chaque passage coûte 82,40 ÷ 81 − 1 = **1,73 %**. Sur un an de contango régulier, plus de 18 % s'évaporent, même si le pétrole n'a pas bougé. En déport, c'est l'inverse : le renouvellement **rapporte**. C'est le **rendement de renouvellement** (*roll yield*).

### La marge du raffineur

Une raffinerie achète du pétrole et vend de l'essence et du gazole. Son vrai risque n'est pas le prix du baril : c'est l'**écart** entre les deux, le ***crack spread***. L'usage courant est 3-2-1 : trois barils de pétrole donnent deux barils d'essence et un de distillat.

Pétrole à 75 dollars le baril, essence à 2,30 le gallon, distillat à 2,60, et 42 gallons par baril : (2 × 42 × 2,30 + 42 × 2,60 − 3 × 75) ÷ 3 = **25,80 dollars** par baril. Pour verrouiller cette marge, elle achète des futures sur le pétrole, et vend des futures sur les produits.

### Vendre de la pluie

Un fabricant de chauffages craint un hiver doux. En janvier, la température moyenne est de 53 °F chaque jour : chaque journée compte 65 − 53 = 12 HDD, soit **372 HDD** pour le mois. Il avait acheté un *put* sur les HDD, au prix d'exercice de 420, qui paie 5 000 dollars par degré-jour : il reçoit (420 − 372) × 5 000 = **240 000 dollars**. Remarquez : personne n'a eu besoin de prouver une perte. C'est ce qui distingue un **dérivé climatique** d'une assurance.

### La marchandise de papier

On veut du cuivre dans un an, sans hangar. On signe aujourd'hui un contrat à terme à 80, et l'on place 80 e^−0,05^ = **76,10** en zéro-coupon à 5 %. Dans un an, le placement rapporte juste de quoi payer. Contrat à terme + zéro-coupon = une **marchandise synthétique** (*synthetic commodity*).

Ce que l'on a payé aujourd'hui, 76,10, est donc la valeur présente d'une livraison de cuivre dans un an. C'est ce lien qui permet de comparer le prix à terme au prix **attendu**, actualisé au rendement *k* exigé pour ce risque.

### À l'examen

::: exam-question
**Question 1.** Une marchandise vaut 50. Le taux est de 4 %, le stockage de 3 % et le rendement d'opportunité de 1 % par an, tous continus. Quel est le prix à terme à neuf mois ?

**A.** 53,09\
**B.** 52,30\
**C.** 50,00\
**D.** 51,14
:::

::: exam-question
**Question 2.** Une vague de froid vide les stocks de gaz. Que devient, en général, la courbe des prix à terme ?

**A.** Elle passe en contango, car le gaz sera plus cher plus tard.\
**B.** Elle passe en contango, car le coût de stockage augmente.\
**C.** Elle passe en déport, car le rendement d'opportunité augmente.\
**D.** Elle ne bouge pas, car le taux d'intérêt n'a pas changé.
:::

::: exam-question
**Question 3.** Un lingot vaut 1 900. Le stockage coûte 24 payés dans un an, et le taux continu est de 4 %. Le futures à un an cote 2 030. Que doit faire un arbitragiste ?

**A.** Acheter le lingot à crédit, le stocker, et vendre le futures.\
**B.** Vendre le lingot à découvert et acheter le futures.\
**C.** Rien, car le stockage explique tout l'écart de prix.\
**D.** Acheter le lingot et le futures en même temps.
:::

::: exam-question
**Question 4.** Un fonds détient toujours le contrat à terme le plus proche et le renouvelle chaque mois. Le marché est durablement en contango, et le comptant ne bouge pas. Quel est le résultat ?

**A.** Un gain régulier.\
**B.** Un résultat égal au taux sans risque.\
**C.** Un résultat nul.\
**D.** Une perte régulière.
:::

::: exam-answer
**Question 1, réponse B** *(M11)*. Le taux et le stockage s'ajoutent, le confort de détenir se retranche, le tout sur neuf mois : 50 × e^(0,04+0,03−0,01)×0,75^.

**A** : Le rendement d'opportunité se retranche.\
**C** : Le stockage est un coût : il augmente le prix à terme.\
**D** : Ce calcul oublie le coût du stockage.
:::

::: exam-answer
**Question 2, réponse C** *(M11)*. Disposer du gaz tout de suite vaut plus cher qu'une promesse de livraison.

**A** : C'est maintenant qu'il est rare.\
**B** : Quand les stocks sont vides, ce n'est pas l'espace qui manque.\
**D** : Le confort de détenir la marchandise compte aussi.
:::

::: exam-answer
**Question 3, réponse A** *(M11)*. Le prix juste est de 2 001,5 : le futures est trop cher.

**B** : Ce serait la bonne opération avec un futures trop bon marché.\
**C** : Le stockage et l'intérêt ne justifient que 101,5 d'écart.\
**D** : Les deux positions gagneraient et perdraient ensemble.
:::

::: exam-answer
**Question 4, réponse D** *(M11)*. Chaque mois, il vend moins cher qu'il ne rachète.

**A** : Ce serait le cas en déport.\
**B** : Les intérêts de la garantie ne compensent pas forcément le renouvellement.\
**C** : Le comptant est stable, mais chaque contrat converge vers lui par la baisse.
:::

::: summary
- **F = S e^(r+u−y)T^** : taux et stockage augmentent, confort diminue.
- Rareté : *convenience yield* élevé, courbe en **déport**. Abondance : **contango**.
- Location : S e^(r−l)T^.
- L'électricité ne se stocke pas : pas d'arbitrage, prix explosifs.
- F = E(S~T~)e^(r−k)T^ : risque systématique positif, prix à terme sous le prix attendu.
- Stockage en montant : **F = (S + U)e^rT^**. Bien de consommation : seulement F **≤** cette valeur.
- Contango : le renouvellement **coûte**. Déport : il **rapporte**.
:::
