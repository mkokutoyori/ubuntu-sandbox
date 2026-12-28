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

{{let y = 0.05+0.02-ln(77/80)/0.5}}
Souvent, l'examen vous demande de **déduire** *y*. Pétrole à 80, futures à six mois à 77, taux de 5 %, stockage de 2 % : y = 0,05 + 0,02 − ln(77 ÷ 80) ÷ 0,5 = **{{= y*100 ; 1}} %**. Du pétrole très demandé.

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

{{let xF = (2000+30*exp(-0.05))*exp(0.05)}}
L'or vaut 2 000, son stockage coûte 30 par an et par once, payés à la fin, le taux est de 5 %. Prix à terme juste : on traite le stockage comme un revenu **négatif**. Sa valeur présente U s'ajoute au comptant :

$$ F = (S+U)\,e^{rT} $$

U = 30 e^−0,05^, donc F = 2 000 e^0,05^ + 30 = **{{= xF ; 2}}**.

- Le marché cote **2 170** ? On emprunte, on achète l'or, on le stocke, on vend à terme : {{= 2170-xF ; 2}} de gain par once.
- Il cote **2 090** ? Il faudrait vendre l'or aujourd'hui et le racheter à terme. Celui qui en **possède** le fera volontiers. Mais pour le blé ou le pétrole, celui qui en possède en a **besoin** : il ne le vendra pas. L'arbitrage ne marche que dans un sens.

Voilà la vraie raison d'être du *convenience yield*. Pour une marchandise que l'on consomme, on a seulement F ≤ (S + U)e^rT^. Et *y* n'est que le nom que l'on donne à l'écart.

### Ce que coûte un renouvellement

{{let xroll = (82.4/81-1)*100}}
Un fonds « investi dans le pétrole » ne possède pas un seul baril. Il détient le futures du mois, et le remplace chaque mois par le suivant. Si le premier vaut 81 et le suivant 82,40, chaque passage coûte 82,40 ÷ 81 − 1 = **{{= xroll ; 2}} %**. Sur un an de contango régulier, plus de {{= 18 ; 0}} % s'évaporent, même si le pétrole n'a pas bougé. En déport, c'est l'inverse : le renouvellement **rapporte**. C'est le **rendement de renouvellement** (*roll yield*).

### La marge du raffineur

Une raffinerie achète du pétrole et vend de l'essence et du gazole. Son vrai risque n'est pas le prix du baril : c'est l'**écart** entre les deux, le ***crack spread***. L'usage courant est 3-2-1 : trois barils de pétrole donnent deux barils d'essence et un de distillat.

{{let xcr = (2*42*2.3+42*2.6-3*75)/3}}
Pétrole à 75 dollars le baril, essence à 2,30 le gallon, distillat à 2,60, et 42 gallons par baril : (2 × 42 × 2,30 + 42 × 2,60 − 3 × 75) ÷ 3 = **{{= xcr ; 2}} dollars** par baril. Pour verrouiller cette marge, elle achète des futures sur le pétrole, et vend des futures sur les produits.

### Vendre de la pluie

{{let xhdd = 12*31}}
Un fabricant de chauffages craint un hiver doux. En janvier, la température moyenne est de 53 °F chaque jour : chaque journée compte 65 − 53 = 12 HDD, soit **{{= xhdd ; 0}} HDD** pour le mois. Il avait acheté un *put* sur les HDD, au prix d'exercice de 420, qui paie 5 000 dollars par degré-jour : il reçoit (420 − {{= xhdd ; 0}}) × 5 000 = **{{= (420-xhdd)*5000 ; 0}} dollars**. Remarquez : personne n'a eu besoin de prouver une perte. C'est ce qui distingue un **dérivé climatique** d'une assurance.

### La marchandise de papier

{{let xs = 80*exp(-0.05)}}
On veut du cuivre dans un an, sans hangar. On signe aujourd'hui un contrat à terme à 80, et l'on place 80 e^−0,05^ = **{{= xs ; 2}}** en zéro-coupon à 5 %. Dans un an, le placement rapporte juste de quoi payer. Contrat à terme + zéro-coupon = une **marchandise synthétique** (*synthetic commodity*).

Ce que l'on a payé aujourd'hui, {{= xs ; 2}}, est donc la valeur présente d'une livraison de cuivre dans un an. C'est ce lien qui permet de comparer le prix à terme au prix **attendu**, actualisé au rendement *k* exigé pour ce risque.

### À l'examen

{{drill:ch24}}

::: summary
- **F = S e^(r+u−y)T^** : taux et stockage augmentent, confort diminue.
- Rareté : *convenience yield* élevé, courbe en **déport**. Abondance : **contango**.
- Location : S e^(r−l)T^.
- L'électricité ne se stocke pas : pas d'arbitrage, prix explosifs.
- F = E(S~T~)e^(r−k)T^ : risque systématique positif, prix à terme sous le prix attendu.
- Stockage en montant : **F = (S + U)e^rT^**. Bien de consommation : seulement F **≤** cette valeur.
- Contango : le renouvellement **coûte**. Déport : il **rapporte**.
:::
