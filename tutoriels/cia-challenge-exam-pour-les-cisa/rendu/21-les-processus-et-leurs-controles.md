## Les processus et leurs contrôles

Retour à notre mission. Vous voici face au processus d'achat, et il va falloir trouver **où** cela peut casser. Aucune entreprise ne vous attend avec la liste. Heureusement, les processus se ressemblent tous un peu, et leurs points faibles aussi.

### Trois questions pour comprendre une activité

Avant les contrôles, les **objectifs**. Pour toute activité, on demande :

1. que doit-elle **réussir** ? (l'objectif, et son lien avec la stratégie)
2. comment **sait**-elle qu'elle réussit ? (les indicateurs)
3. qu'est-ce qui pourrait l'en **empêcher** ? (les risques)

Le service achats de Tamarin a pour objectif d'acheter au bon prix, à temps, à des fournisseurs fiables. Son seul indicateur est… le montant des remises obtenues. Vous voyez le danger ? Un acheteur payé sur les remises négociera de belles remises, sur des prix gonflés.

::: audit
Un indicateur mal choisi est un **risque**. On obtient toujours ce que l'on mesure, et rarement ce que l'on voulait.
:::

### Les familles de contrôles

| Classement | Types | Exemple |
|------------|-------|---------|
| selon le moment | **préventif** (*preventive*) : avant | approbation, séparation des tâches |
| | **détectif** (*detective*) : après | rapprochement, inventaire |
| | **correctif** (*corrective*) : répare | restauration, régularisation |
| | **directif** (*directive*) : oriente | politique, formation |
| selon la forme | **manuel** ou **automatisé** | signature ; blocage par le système |
| selon l'importance | **clé** ou secondaire | celui sans lequel l'objectif tombe |
| selon l'étendue | niveau **entité** ou niveau processus | code de conduite ; validation d'une facture |

Un contrôle **compensatoire** (*compensating control*) en remplace un autre qu'on ne peut pas mettre en place. Trop petite pour séparer les tâches, l'agence fait relire les opérations chaque semaine par le siège.

::: remember
La **séparation des tâches** (*segregation of duties*) : personne ne doit cumuler **autoriser**, **enregistrer** et **garder** les biens. Cherchez ces trois verbes dans chaque question de contrôle.
:::

### Le référentiel COSO

Le cadre de contrôle interne le plus connu s'appelle **COSO**. Ses cinq composantes sont à savoir :

1. l'**environnement de contrôle** : l'intégrité, le ton donné par la direction, la structure ;
2. l'**évaluation des risques** ;
3. les **activités de contrôle** : c'est là que les informaticiens s'arrêtent d'habitude ;
4. l'**information et la communication** ;
5. le **pilotage** (*monitoring*).

Il vise trois sortes d'objectifs : les **opérations**, le **reporting** et la **conformité**. Et la première composante porte toutes les autres. Dans un mauvais environnement, un excellent contrôle est contourné dès que le chef a le dos tourné.

### De l'achat au paiement

Voici notre processus, avec ses risques et ses contrôles :

| Étape | Ce qui peut mal tourner | Le contrôle attendu |
|-------|-------------------------|---------------------|
| demande | achat inutile ou personnel | approbation selon la **délégation de pouvoirs** |
| choix du fournisseur | favoritisme, fournisseur fictif | mise en concurrence ; création du fournisseur par **quelqu'un d'autre** |
| commande | mauvais prix, commande fractionnée pour rester sous un seuil | bon de commande numéroté, revue des commandes proches des seuils |
| réception | marchandise absente ou incomplète | comptage par une personne indépendante de l'achat |
| facture | erreur, **doublon** | **rapprochement à trois** : commande, réception, facture |
| paiement | mauvais bénéficiaire | double validation, contrôle des changements de coordonnées bancaires |

Le **rapprochement à trois** (*three-way match*) répond à une question toute bête : avons-nous commandé, reçu, et payé la **même chose** ?

Et la facture de Port-Sable ? Elle a été saisie trois fois, sous les numéros `F-2214`, `F2214` et `2214`. Le système bloque les doublons… quand le numéro est **exactement** le même. Et personne n'avait relié la facture à un bon de commande, car l'agence achète « en urgence » sans en établir. Voilà la cause racine qui pointe son nez.

### Les autres grands processus

| Processus | Risque typique | Contrôle typique |
|-----------|----------------|------------------|
| **ventes et encaissements** | vente à un client insolvable, détournement d'encaissements | limite de crédit fixée hors du service des ventes ; séparer encaissement et comptabilité |
| **stocks** | vol, obsolescence, rupture | inventaire tournant, accès limité, comptage par un tiers au magasin |
| **immobilisations** | bien introuvable, cession sans autorisation | registre, étiquetage, inventaire physique |
| **paie** | salarié fantôme, heures gonflées | séparer ressources humaines et paie, rapprocher les effectifs |
| **chaîne d'approvisionnement** | dépendance à un seul fournisseur | deuxième source, stock de sécurité |
| **conformité** | loi nouvelle ignorée | veille, responsable désigné |

Les **systèmes** qui les portent ont eux aussi leurs risques propres, vus par un généraliste :

- **ERP** (*enterprise resource planning*) : un seul système pour toute l'entreprise. Une seule erreur de droits touche tout ;
- **CRM** (*customer relationship management*) : la relation client, donc les **données personnelles** ;
- **GRC** (*governance, risk, and compliance*) : l'outil qui suit risques, contrôles et actions. Il ne vaut que par ce qu'on y saisit.

### L'informatique, à la bonne altitude

Vous attendiez ce moment. Je serai bref, car le danger ici est d'en faire **trop**. Le syllabus vous demande de **reconnaître** :

| Notion | Ce qu'un CIA doit savoir en dire |
|--------|----------------------------------|
| **contrôles généraux** (*ITGC*) | accès, changements, exploitation, développement. S'ils sont faibles, **aucun contrôle automatisé n'est fiable** |
| contrôles **applicatifs** | saisie, traitement, sortie, dans une application précise |
| **référentiel informatique** (COBIT, ISO 27001…) | un langage commun, des critères reconnus, une couverture complète. On l'**adapte**, on ne le recopie pas |
| **protection des données** | collecter le nécessaire, pour un but annoncé, garder le temps utile, respecter les droits des personnes |
| **continuité** (*business continuity*) | maintenir l'**activité** |
| **reprise** (*disaster recovery*) | rétablir l'**informatique** |
| **analyse d'impact** (*BIA*) | elle vient **en premier** : quelles activités sont critiques, combien de temps peuvent-elles attendre ? |
| **RTO / RPO** | durée d'arrêt acceptable / quantité de données qu'on accepte de perdre |
| **test des sauvegardes** | une sauvegarde jamais restaurée est une hypothèse |

::: warning
Une question sur la continuité dont les réponses sont « acheter un second centre de données », « réaliser l'analyse d'impact », « tester le plan », « former le personnel » demande presque toujours **l'ordre**. L'analyse d'impact précède tout le reste.
:::

### À l'examen

::: exam-question
**Question.** Un même employé crée les fournisseurs dans le système et approuve le paiement de leurs factures. Quel risque cette organisation fait-elle surtout courir ?

**A.** Des paiements à un fournisseur fictif.\
**B.** Des livraisons incomplètes non signalées.\
**C.** Des achats inutiles pour l'organisation.\
**D.** Des remises commerciales insuffisantes.
:::

::: exam-answer
**Question, réponse A** *(C3)*. Il peut créer un faux fournisseur, puis se payer lui-même : deux tâches incompatibles sont réunies.

**B** : Ce risque concerne la réception, qu'il n'assure pas.\
**C** : Ce risque relève de la demande et de son approbation.\
**D** : Il relève de la négociation et de la mise en concurrence.
:::

::: summary
- D'abord l'**objectif** de l'activité, puis ses indicateurs, puis ses risques, enfin ses contrôles.
- Préventif, détectif, correctif, directif ; manuel ou automatisé ; clé ; compensatoire.
- Séparer **autoriser, enregistrer, garder**.
- **COSO** : environnement de contrôle, évaluation des risques, activités de contrôle, information et communication, pilotage.
- Achats : rapprochement à trois, création des fournisseurs séparée, revue des seuils.
- Des contrôles généraux informatiques faibles **fragilisent** les contrôles automatisés. L'**analyse d'impact** ouvre toute démarche de continuité.
:::
