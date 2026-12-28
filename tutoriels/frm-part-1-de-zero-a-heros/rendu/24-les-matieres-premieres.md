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

### À l'examen

::: exam-question
**Question 1.** Une marchandise vaut 50. Le taux est de 4 %, le stockage de 3 % et le rendement d'opportunité de 1 % par an, tous continus. Quel est le prix à terme à neuf mois ?

**A.** 50,00\
**B.** 52,30\
**C.** 51,14\
**D.** 53,09
:::

::: exam-question
**Question 2.** Une vague de froid vide les stocks de gaz. Que devient, en général, la courbe des prix à terme ?

**A.** Elle passe en contango, car le coût de stockage augmente.\
**B.** Elle ne bouge pas, car le taux d'intérêt n'a pas changé.\
**C.** Elle passe en déport, car le rendement d'opportunité augmente.\
**D.** Elle passe en contango, car le gaz sera plus cher plus tard.
:::

::: exam-answer
**Question 1, réponse B** *(M11)*. 50 × e^(0,04+0,03−0,01)×0,75^.

**A** : Le stockage est un coût : il augmente le prix à terme.\
**C** : Ce calcul oublie le coût du stockage.\
**D** : Le rendement d'opportunité se retranche.
:::

::: exam-answer
**Question 2, réponse C** *(M11)*. Disposer du gaz tout de suite vaut plus cher qu'une promesse de livraison.

**A** : Quand les stocks sont vides, ce n'est pas l'espace qui manque.\
**B** : Le confort de détenir la marchandise compte aussi.\
**D** : C'est maintenant qu'il est rare.
:::

::: summary
- **F = S e^(r+u−y)T^** : taux et stockage augmentent, confort diminue.
- Rareté : *convenience yield* élevé, courbe en **déport**. Abondance : **contango**.
- Location : S e^(r−l)T^.
- L'électricité ne se stocke pas : pas d'arbitrage, prix explosifs.
- F = E(S~T~)e^(r−k)T^ : risque systématique positif, prix à terme sous le prix attendu.
:::
