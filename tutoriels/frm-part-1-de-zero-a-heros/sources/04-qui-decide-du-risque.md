## Qui décide du risque ?

Malik voudrait prendre plus de risque. Bastien Roux, moins. Les clients, eux, voudraient ne rien savoir. Qui tranche ?

Après la crise de 2008, les enquêtes ont montré que beaucoup de banques avaient de bons modèles et de mauvais **organigrammes** : le directeur des risques n'était pas invité aux réunions, ou l'était pour la forme. D'où ce chapitre, sur la **gouvernance** (*risk governance*).

### Chacun son étage

| Qui | Son rôle |
|-----|----------|
| **Conseil** (*board*) | représente les actionnaires, approuve la stratégie et l'**appétence pour le risque**, surveille |
| **comité des risques** (*risk committee*) | un petit groupe du Conseil, qui suit les risques de près |
| **comité d'audit** (*audit committee*) | vérifie l'exactitude des comptes et la qualité des contrôles |
| **comité des rémunérations** (*compensation committee*) | s'assure que les primes n'encouragent pas les folies |
| **direction générale** | applique la stratégie dans les limites fixées |
| **directeur des risques** (*chief risk officer*, CRO) | conçoit et anime le dispositif ; accès direct au Conseil |
| **lignes de métier** | prennent les risques, et en répondent |
| **audit interne** | vérifie le tout, de façon indépendante |

::: remember
Le directeur des risques doit être **indépendant** de ceux qui prennent les risques, et pouvoir parler au Conseil **sans filtre**.
:::

Et les primes ? Un trader payé sur le gain de l'année gagne tout si le pari réussit, et ne rend rien s'il échoue l'an prochain. Les remèdes : verser la prime en plusieurs années, prévoir de la **reprendre** (*clawback*), et tenir compte du risque pris, pas du seul gain.

### L'appétence pour le risque

Une banque peut perdre 900 millions sans être en danger. Va-t-elle risquer 900 millions pour autant ? Son Conseil décide que non : jamais plus de 400. Les 900 sont ce qu'elle **peut** supporter ; les 400, ce qu'elle **veut** risquer.

L'**appétence pour le risque** (*risk appetite*) dit combien, et quels risques, l'entreprise **veut** prendre. Elle s'écrit dans une déclaration (*risk appetite statement*), avec des mots et des chiffres. Elle se tient toujours en dessous de la **capacité** (*risk capacity*), c'est-à-dire du maximum que l'entreprise peut supporter sans se briser.

Notre banque a donc une capacité de 900, et une appétence de 400.

Pour qu'elle descende jusqu'au bureau de Malik, on la traduit en **limites** :

- limite de **perte**, ou *stop-loss* : « si tu as perdu 1,5 million ce mois-ci, tu fermes la position » ;
- limite de **taille**, ou de **notionnel** (*notional*), c'est-à-dire du montant sur lequel portent les contrats : « pas plus de 50 millions d'obligations » ;
- limite sur une **sensibilité** : « si les taux montent d'un centième de point, tu ne dois pas perdre plus de 50 000 euros » ;
- limite de **valeur en risque** (*value at risk*, **VaR**) : « ta perte d'une journée ne doit dépasser 700 000 euros qu'un jour sur cent ». Le chapitre 31 montre comment calculer ce montant.

Aucune ne suffit seule. La taille ignore la volatilité, la perte regarde le passé, la valeur en risque ignore les catastrophes. On les empile, comme les ingrédients d'un club sandwich.

### Des données que l'on peut croire

En septembre 2008, plusieurs grandes banques ont mis des jours à répondre à une question simple : « combien nous doit Lehman Brothers ? » Les réponses étaient éparpillées dans des dizaines de systèmes.

Le Comité de Bâle a publié en 2013 des **principes** sur l'agrégation des données de risque et leur communication (*risk data aggregation and risk reporting*, le texte **BCBS 239**). Retenez les quatre familles :

| Famille | L'idée | Mots clés de l'examen |
|---------|--------|------------------------|
| **gouvernance et infrastructure** | le Conseil s'en occupe, les systèmes suivent, même en crise | *governance, data architecture* |
| **agrégation** des données | justes, complètes, rapides, souples | *accuracy, completeness, timeliness, adaptability* |
| **communication** des risques | exacte, globale, claire, à la bonne fréquence, aux bonnes personnes | *accuracy, comprehensiveness, clarity, frequency, distribution* |
| **superviseurs** | ils vérifient, exigent des corrections, coopèrent | *review, remedial actions, cooperation* |

Reprenons la question : « combien nous doit Lehman ? » Quatre banques répondent.

- La première annonce 80 millions. C'était 60 : une ligne a été comptée deux fois. Il lui manque l'**exactitude** (*accuracy*).
- La deuxième annonce un chiffre juste, mais oublie sa filiale de Londres. Il lui manque l'**exhaustivité** (*completeness*).
- La troisième répond parfaitement… huit jours plus tard. Il lui manque la **rapidité** (*timeliness*).
- La quatrième répond le soir même. Mais quand on lui demande « et les banques islandaises ? », elle en est incapable : son programme ne sait traiter que Lehman. Il lui manque l'**adaptabilité** (*adaptability*), la capacité de répondre à une question **imprévue**.

Et la fréquence des rapports doit **augmenter** en période de crise.

::: warning
*Accuracy* signifie peu d'erreurs, *completeness* signifie que rien ne manque. Un rapport peut être exact et incomplet. C'est même le plus dangereux, car tout ce qu'on y lit est vrai.
:::

### Tout regarder ensemble : l'ERM

Traditionnellement, chaque service gère son risque dans son coin. On appelle cela des **silos**. Le crédit ne parle pas au marché, qui ne parle pas à l'informatique.

L'**ERM** (*enterprise risk management*) regarde l'entreprise **entière**. Ses bénéfices, à connaître :

- voir les **concentrations** qui traversent les services : la même entreprise est cliente du crédit, contrepartie de la salle, et fournisseur de l'informatique ;
- voir les **compensations** : une division gagne quand l'euro monte, une autre perd. Pourquoi payer deux couvertures ?
- comparer les activités avec la même règle, et placer le capital au bon endroit ;
- préparer des **scénarios** qui touchent tout le monde à la fois ;
- des décisions stratégiques qui tiennent compte du risque.

::: info
L'ERM n'est pas un logiciel ni un super-rapport. Les auteurs du programme insistent sur la **culture du risque** (*risk culture*) : ce que les gens font réellement quand personne ne regarde. On l'observe avec des indices simples : les limites sont-elles respectées ? les mauvaises nouvelles remontent-elles ? qui est promu ?
:::

### Ce que la crise a changé

En 2008, des banques jugées solides sont tombées. Les régulateurs ont corrigé une faiblesse après l'autre :

- **Trop peu de coussin.** On exige plus de capital, et de meilleure qualité.
- **Des modèles trop optimistes.** Une banque pouvait déclarer ses actifs presque sans risque, et garder presque rien en réserve. Le **ratio de levier** (*leverage ratio*) divise simplement le capital par la taille du bilan, sans demander l'avis d'aucun modèle.
- **Plus d'argent disponible.** Les banques doivent garder des réserves de **liquidité**, pour tenir plusieurs semaines si plus personne ne leur prête.
- **Des mauvaises surprises.** Chaque année, des **tests de résistance** (*stress tests*) posent la question : « et si le chômage doublait, et que l'immobilier perdait un tiers ? »
- **Des contrats signés entre deux banques, invisibles aux autres.** On fait passer beaucoup de dérivés par une **chambre de compensation** (*clearing house*). Elle se place entre l'acheteur et le vendeur, et les paie si l'autre fait défaut.
- **Des banques qui jouaient avec leur propre argent.** La règle **Volcker** limite aux États-Unis ce négoce pour compte propre.

Les deux derniers points viennent, aux États-Unis, de la loi **Dodd-Frank** (2010). En Europe, c'est le règlement **EMIR** qui encadre les dérivés.

### Les trois lignes de défense

Une façon simple de répartir le travail s'est imposée partout, et l'examen y fait souvent allusion :

<figure><img src="figures/trois-lignes.svg" alt="Les trois lignes de défense"/><figcaption>Chaque ligne surveille la précédente, et personne ne se surveille seul</figcaption></figure>

1. la **première ligne** (*first line of defence*) : les métiers. Malik **prend** le risque, donc il en répond ;
2. la **deuxième** : la direction des risques et la conformité. Elles fixent le cadre, mesurent, contestent. C'est vous ;
3. la **troisième** : l'audit interne. Il vérifie que les deux premières font ce qu'elles disent.

Le symptôme d'une ligne malade est toujours le même : elle fait le travail d'une autre. Un service des risques payé au résultat du trading passe discrètement en première ligne. Un auditeur qui conçoit les contrôles vérifiera plus tard… son propre travail.

### Une matinée de limites

Hugo reçoit chaque matin un tableau comme celui-ci :

| Limite de Malik | Autorisé | Utilisé | |
|-----------------|---------:|--------:|---|
| sensibilité aux taux (euros par point de base) | 50 000 | 41 000 | {{= 41/50*100 ; 0}} % |
| valeur en risque 99 % à 1 jour | 700 000 | 605 000 | {{= 605/700*100 ; 0}} % |
| perte cumulée du mois | 1 500 000 | 1 560 000 | **{{= 1560/1500*100 ; 0}} %** |
| part d'un seul émetteur | 40 % | 38 % | {{= 38/40*100 ; 0}} % |

::: question
Une seule limite dépassée, et de peu. On laisse passer ?
:::

Non, et ce n'est pas de la mesquinerie. Un dépassement se **signale** tout de suite, à la personne prévue par la procédure. On réduit la position, ou quelqu'un d'habilité accorde une dérogation **écrite**, avec une date de fin. Ce qui tue une limite, ce n'est pas d'être dépassée : c'est d'être dépassée en silence.

### L'ERM en cinq dimensions

Hugo présente fièrement son dispositif à Solange Prévost. Elle pose cinq questions, et chacune vise une **dimension** de l'ERM :

- « Quel risque voulons-nous prendre ? » Ce sont les **objectifs** (*targets*) : l'appétence, reliée à la stratégie.
- « Qui décide, et qui surveille ? » C'est l'**organisation** (*structure*).
- « Comment le mesurez-vous ? » Ce sont les **mesures** (*metrics*), les mêmes pour tous les services.
- « Que faites-vous quand le risque est trop grand ? » Ce sont les **stratégies** : éviter, réduire, transférer, au niveau du groupe.
- « Et le soir, quand le règlement n'a rien prévu et que personne ne regarde ? » C'est la **culture** (*culture*).

Quand une question demande ce qui « manque » dans un dispositif, posez ces cinq questions. Les quatre premières réponses s'achètent. La cinquième, non. C'est donc souvent la bonne réponse.

### À l'examen

{{drill:ch04}}

::: summary
- Le **Conseil** approuve l'appétence ; la direction l'applique ; le **directeur des risques** est indépendant et parle au Conseil.
- **Appétence** : ce que l'on veut prendre. **Capacité** : ce que l'on peut supporter.
- L'appétence devient des **limites**, qui se complètent.
- **BCBS 239** : gouvernance, agrégation (exacte, complète, rapide, adaptable), communication, supervision.
- L'**ERM** casse les silos : concentrations, compensations, scénarios communs, culture.
- Les primes doivent tenir compte du risque et du temps.
- **Trois lignes** : les métiers prennent, les risques surveillent, l'audit vérifie. Un dépassement de limite se signale tout de suite.
:::
