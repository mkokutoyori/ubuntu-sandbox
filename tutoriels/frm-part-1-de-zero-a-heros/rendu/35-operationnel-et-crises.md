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

Les pertes les plus grandes suivent souvent une **loi de puissance** (*power law*) : P(perte > x) = K x^−α^. Si α = 0,9 et que la probabilité de dépasser 20 millions est de 5 %, celle de dépasser 80 millions est de 5 % × 4^−0,9^ = **1,44 %**.

### Le capital réglementaire

- **Approche de l'indicateur de base** (*basic indicator approach*) : 15 % du produit brut moyen des trois dernières années. Les années **négatives** sont exclues, au numérateur comme au dénominateur.
- **Approche standardisée** (*standardized approach*) : un pourcentage différent par métier (12, 15 ou 18 %).
- **Approche avancée** (*AMA*) : le modèle interne, à 99,9 % sur un an.
- La réforme de Bâle III les remplace toutes par une nouvelle **approche standardisée** (*standardized measurement approach*, SMA), qui combine un indicateur d'activité et l'historique des pertes.

Exemple : produits bruts de 120, −30 et 180. Capital : 15 % × (120 + 180) ÷ **2** = **22,5**.

Pour **réduire** ces pertes : l'auto-évaluation des risques et des contrôles (*risk control self-assessment*, **RCSA**), les **indicateurs clés** (*key risk indicators*, **KRI** : rotation du personnel, opérations en échec, postes vacants), la formation, et l'assurance. Celle-ci souffre, bien sûr, d'aléa moral.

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

### À l'examen

::: exam-question
**Question 1.** Une banque a réalisé des produits bruts de 90, 60 et −15 millions sur les trois dernières années. Quel capital exige l'approche de l'indicateur de base ?

**A.** 7,50 millions\
**B.** 22,50 millions\
**C.** 6,75 millions\
**D.** 11,25 millions
:::

::: exam-question
**Question 2.** Une banque part de l'hypothèse qu'elle fait faillite, puis cherche quels événements pourraient y conduire. Comment s'appelle cette démarche ?

**A.** Un test de résistance inversé.\
**B.** Un contrôle rétrospectif (*backtesting*).\
**C.** Un scénario historique.\
**D.** Une VaR stressée.
:::

::: exam-answer
**Question 1, réponse D** *(V7)*. 15 % × (90 + 60) ÷ 2 : l'année négative est exclue des deux termes.

**A** : Il faut aussi la retirer du nombre d'années.\
**B** : Il faut une moyenne, pas une somme.\
**C** : L'année négative ne doit pas réduire la moyenne.
:::

::: exam-answer
**Question 2, réponse A** *(V8)*. Il part du résultat et remonte aux causes.

**B** : Il compare les prévisions de la VaR aux pertes réelles.\
**C** : Il rejoue une crise passée.\
**D** : C'est une VaR calculée sur une période de crise.
:::

::: summary
- Opérationnel : processus, personnes, systèmes, extérieur. Juridique **inclus** ; stratégie et réputation **exclues**.
- **Fréquence** (Poisson) × **gravité** (lognormale), combinées par **Monte-Carlo**.
- Indicateur de base : **15 %** du produit brut moyen, années négatives exclues.
- **RCSA**, **KRI**, assurance.
- *Stress test* : historique, hypothétique, **inversé**. Il complète la VaR, il ne la remplace pas.
:::
