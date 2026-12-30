## Les pannes, les fraudes et les tempêtes imaginaires

Deux risques qui refusent de rentrer dans une cloche bien lisse.

### Le risque opérationnel

La définition de Bâle : le risque de pertes dues à des **processus, des personnes ou des systèmes** internes inadéquats ou défaillants, ou à des **événements extérieurs**. Elle inclut le risque **juridique**, mais **exclut** les risques stratégique et de réputation.

Les sept catégories officielles, avec un exemple chacune :

| Catégorie | À la Banque Tamarin |
|-----------|---------------------|
| fraude **interne** | un trader cache ses pertes |
| fraude **externe** | un faux virement |
| pratiques en matière d'**emploi** et de sécurité au travail | une condamnation pour discrimination |
| **clients**, produits et pratiques commerciales | un produit vendu à qui n'aurait pas dû l'acheter |
| dommages aux **actifs** physiques | une inondation |
| interruption d'activité et **pannes** de systèmes | la plateforme en rade un lundi matin |
| exécution, **livraison** et gestion des processus | un zéro de trop |

Trois grands sujets reviennent : le **cyber**, la **conformité**, et le **trader indélicat** (*rogue trader*).

### Mettre un chiffre : fréquence et gravité

L'**approche par distribution des pertes** (*loss distribution approach*) sépare deux questions :

- **combien** d'incidents par an ? La **fréquence**, en général une loi de **Poisson** ;
- **quelle** taille, chacun ? La **gravité** (*severity*), en général une loi **lognormale**, à longue queue.

On les combine par **Monte-Carlo** : tirer un nombre d'incidents, tirer une taille pour chacun, additionner, recommencer dix mille fois. Perte attendue : fréquence moyenne × gravité moyenne. Huit incidents par an à 25 000 euros en moyenne : **200 000 euros**.

Pour la fréquence, on utilise ses propres données. Pour la gravité, on n'a jamais assez de grosses pertes : on complète avec des données **externes** (consortiums, bases publiques), ajustées à la taille de la banque, et avec des **scénarios** d'experts.

::: warning
Les bases publiques contiennent surtout les pertes **énormes** et médiatisées : elles faussent la gravité si on les utilise brutes. Les données partagées entre banques sont plus équilibrées.
:::

Et les catastrophes ? Avec une cloche, une perte quatre fois plus grande serait pratiquement impossible. Dans la réalité, elle est seulement un peu plus rare. Les pertes les plus grandes suivent souvent une **loi de puissance** (*power law*) : P(perte > x) = K x^−α^. Chaque fois que l'on multiplie la perte par 4, la probabilité est divisée par 4^α^, toujours le même nombre.

Si α = 0,9 et que la probabilité de dépasser 20 millions est de 5 %, celle de dépasser 80 millions est de 5 % × 4^−0,9^ = **1,44 %**. Nul besoin de connaître K : il se simplifie.

### Le capital réglementaire

- **Approche de l'indicateur de base** (*basic indicator approach*) : 15 % du produit brut moyen des trois dernières années. Les années **négatives** sont exclues, au numérateur comme au dénominateur.
- **Approche standardisée** (*standardized approach*) : un pourcentage différent par métier (12, 15 ou 18 %).
- **Approche avancée** (*AMA*) : le modèle interne, à 99,9 % sur un an.
- La réforme de Bâle III les remplace toutes par une nouvelle **approche standardisée** (*standardized measurement approach*, SMA), qui combine un indicateur d'activité et l'historique des pertes.

Exemple : produits bruts de 120, −30 et 180. Capital : 15 % × (120 + 180) ÷ **2** = **22,5**.

Comment **réduire** ces pertes ? À la Banque Tamarin, quatre personnes s'y emploient.

- Une fois par an, chaque responsable répond à deux questions : « Qu'est-ce qui pourrait mal tourner chez vous ? Et qu'est-ce qui l'empêche ? » C'est l'**auto-évaluation des risques et des contrôles** (*risk control self-assessment*, **RCSA**).
- Inès suit chaque mois trois nombres : les départs de personnel, les opérations en échec, les postes vacants. Quand ils montent, rien n'est encore arrivé, mais cela se prépare. Ce sont des **indicateurs clés de risque** (*key risk indicators*, **KRI**).
- Une collègue forme les nouveaux à reconnaître un faux courriel.
- Le service juridique **assure** la banque contre certaines pertes. Une banque assurée fait parfois moins attention : c'est l'aléa moral du chapitre 20.

### Les tests de résistance

La VaR décrit les jours **ordinaires**, même mauvais. Le **test de résistance** (*stress test*) demande : « et si le pire arrivait ? »

| | VaR, ES | *Stress test* |
|---|---|---|
| Regarde | surtout le passé | l'avenir, imaginé |
| Probabilité | oui | rarement |
| Nombre de scénarios | des milliers | quelques-uns |
| Horizon | court | souvent plusieurs années |

D'où viennent les scénarios ?

- **historiques** : rejouer 1987, 2008, mars 2020 ;
- **hypothétiques** : une panne d'électricité de dix jours et une cyberattaque ;
- **sur les variables clés** : tous les taux montent de 2 points ;
- **inversés** (*reverse stress testing*) : on part de la **ruine**, et l'on cherche ce qui la provoquerait. C'est souvent là que l'on apprend le plus.

Une fois le scénario choisi, on n'oublie pas les effets **en chaîne** : tout le monde vend en même temps, les contreparties tombent, la liquidité s'évapore.

On peut aussi calculer une **VaR stressée** (*stressed VaR*) : la VaR ordinaire, mais sur l'historique d'une année de **crise**.

### Qui s'en occupe ?

Le Conseil et la direction **approuvent** les scénarios, en **discutent** les résultats, et surtout **agissent**. Un test dont personne ne change rien est une décoration. Il faut des règles écrites, une validation **indépendante**, une vue de **toute** l'entreprise, et une documentation des hypothèses. L'audit interne vérifie l'ensemble.

Aux États-Unis, les grandes banques passent chaque année les tests de la Réserve fédérale (**DFAST**, et leur lien avec le plan de capital, **CCAR**). La première édition, le **SCAP** de 2009, a rassuré les marchés parce qu'elle publiait des résultats crédibles.

::: question
Si la banque choisit ses propres scénarios, ne va-t-elle pas les choisir gentils ?
:::

C'est bien pour cela que le superviseur fournit aussi les siens. Et c'est pour cela que le *reverse stress test* est si utile : on ne peut pas y répondre « tout va bien ».

### Emprunter les catastrophes des autres

Une banque voisine a perdu 8 millions dans une fraude. Elle a 10 milliards de produit brut ; Tamarin, 2. Quel montant retenir ? Pas 8 × 2/10 : les pertes grandissent avec la taille, mais **beaucoup moins vite**. Des études ont mesuré un exposant proche de 0,23 :

$$ \text{perte ajustée} = \text{perte observée}\times\left(\frac{\text{produit de Tamarin}}{\text{produit de l'autre}}\right)^{0{,}23} $$

Soit 8 × 0,2^0,23^ = **5,52 millions**. Une banque cinq fois plus petite peut presque perdre autant. Une fraude ne demande pas le bilan avant d'entrer.

### Une année simulée à la main

Voici **un** tirage de Monte-Carlo sur les dix mille :

1. **Fréquence**. Loi de Poisson de moyenne 3. Nombre uniforme tiré : 0,40. Les probabilités cumulées sont de 0,050 pour 0 incident, 0,199 pour 1 ou moins, 0,423 pour 2 ou moins. Donc **2 incidents** cette année-là.
2. **Gravité**. Loi lognormale de paramètres μ = 10 et σ = 1,5. Deux nombres uniformes, 0,30 et 0,90 :
   - e^10+1,5×(−0,524)^ = 10 031 euros ;
   - e^10+1,5×1,282^ = 150 592 euros.
3. **Total de l'année** : **160 622 euros**.

On recommence dix mille fois, on classe, et la dixième pire année donne le quantile à 99,9 %. Vous remarquerez que la seconde perte vaut quinze fois la première. Avec une lognormale, une seule mauvaise journée écrit le résultat de l'année.

### Le stress test de Malik

Solange Prévost pose la question que la VaR évite : « et si les taux montaient de deux points, comme en 1994, mais en une seule semaine ? »

| Effet | Calcul | Millions |
|-------|--------|---------:|
| baisse des obligations | prix à 5,75 % : 85,10 | −7,4 |
| liquidité : écart de prix élargi | 0,5 % de 50 millions | −0,3 |
| appels de marge sur les autres positions | estimation des équipes | −2,0 |
| **Total** | | **−9,7** |

La VaR à 99 % était de 0,6 million. Le scénario en coûte plus de **quinze** fois plus. Les deux chiffres sont justes ; ils ne répondent pas à la même question. Et le second appelle une décision : réduire, se couvrir, ou prévoir les liquidités. Ne rien faire est aussi une décision, à condition de l'écrire.

::: warning
Un bon scénario est **cohérent**. Si les taux montent de deux points, que font les actions, le crédit, les dépôts ? Bouger une seule variable et laisser les autres immobiles donne un chiffre précis, pour un monde qui n'existe pas.
:::

### À l'examen

::: exam-question
**Question 1.** Une banque a réalisé des produits bruts de 90, 60 et −15 millions sur les trois dernières années. Quel capital exige l'approche de l'indicateur de base ?

**A.** 22,50 millions\
**B.** 11,25 millions\
**C.** 6,75 millions\
**D.** 7,50 millions
:::

::: exam-question
**Question 2.** Une banque part de l'hypothèse qu'elle fait faillite, puis cherche quels événements pourraient y conduire. Comment s'appelle cette démarche ?

**A.** Une VaR stressée.\
**B.** Un contrôle rétrospectif (*backtesting*).\
**C.** Un scénario historique.\
**D.** Un test de résistance inversé.
:::

::: exam-question
**Question 3.** Une banque dont le produit brut est de 4 milliards veut utiliser une perte de 10 millions subie par une banque dont le produit brut est de 16 milliards. Avec un exposant de 0,23, quelle perte retenir ?

**A.** 7,3 millions\
**B.** 13,8 millions\
**C.** 10,0 millions\
**D.** 2,5 millions
:::

::: exam-question
**Question 4.** Un test de résistance suppose une chute de 40 % des actions, et laisse inchangés les écarts de crédit et la volatilité. Quel est son principal défaut ?

**A.** Le scénario n'a jamais été observé.\
**B.** Le scénario est trop peu probable.\
**C.** Le scénario n'est pas cohérent.\
**D.** Le scénario n'indique pas de VaR.
:::

::: exam-answer
**Question 1, réponse B** *(V7)*. 15 % × (90 + 60) ÷ 2 : l'année négative est exclue des deux termes.

**A** : Il faut une moyenne, pas une somme.\
**C** : L'année négative ne doit pas réduire la moyenne.\
**D** : Il faut aussi la retirer du nombre d'années.
:::

::: exam-answer
**Question 2, réponse D** *(V8)*. Il part du résultat et remonte aux causes.

**A** : C'est une VaR calculée sur une période de crise.\
**B** : Il compare les prévisions de la VaR aux pertes réelles.\
**C** : Il rejoue une crise passée.
:::

::: exam-answer
**Question 3, réponse A** *(V7)*. La banque est quatre fois plus petite, mais les pertes varient beaucoup moins vite que la taille : 10 × (4 ÷ 16)^0,23^.

**B** : Le rapport est inversé : la banque est plus petite.\
**C** : Il faut tout de même tenir compte de la taille.\
**D** : Les pertes ne sont pas proportionnelles à la taille.
:::

::: exam-answer
**Question 4, réponse C** *(V8)*. Une telle chute s'accompagnerait d'écarts plus larges et d'une volatilité plus forte.

**A** : Les scénarios hypothétiques sont permis, et utiles.\
**B** : Un test de résistance n'a pas besoin d'être probable, mais plausible.\
**D** : Un test de résistance ne donne pas de niveau de confiance.
:::

::: summary
- Opérationnel : processus, personnes, systèmes, extérieur. Juridique **inclus** ; stratégie et réputation **exclues**.
- **Fréquence** (Poisson) × **gravité** (lognormale), combinées par **Monte-Carlo**.
- Indicateur de base : **15 %** du produit brut moyen, années négatives exclues.
- **RCSA**, **KRI**, assurance.
- *Stress test* : historique, hypothétique, **inversé**. Il complète la VaR, il ne la remplace pas.
- Perte externe : × (rapport des tailles)^0,23^. Un scénario doit être **cohérent**, et mener à une décision.
:::
