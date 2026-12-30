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

Comment la banque peut-elle se protéger d'une facture payée deux fois ? Il y a quatre moments pour agir :

- **Avant.** Le logiciel refuse d'enregistrer une facture dont le numéro existe déjà. L'erreur n'a pas lieu : c'est un contrôle **préventif**.
- **Après.** Chaque mois, une comptable compare la liste des paiements avec le relevé de la banque, ligne par ligne. C'est un **rapprochement bancaire** (*bank reconciliation*). Elle voit le même montant partir deux fois : le contrôle est **détectif**. L'erreur a eu lieu, mais on le sait.
- **Pour réparer.** On demande au fournisseur de rembourser et l'on corrige l'écriture : c'est un contrôle **correctif**.
- **Pour guider.** La politique d'achat explique à chacun ce qu'il doit faire : c'est un contrôle **directif**.

Un contrôle préventif coûte en général moins cher que la réparation. Mais aucun n'est parfait, et l'on en combine donc plusieurs. Le tableau ajoute trois autres façons de les classer :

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

Une liste de bons contrôles suffit-elle à protéger une entreprise ? Non. Encore faut-il que les chefs les respectent, que l'on ait pensé aux bons risques, que l'information circule et que quelqu'un vérifie de temps en temps. Le cadre de contrôle interne le plus connu, **COSO**, range tout cela en cinq composantes. Pour chacune, voici ce qui pourrait clocher à Port-Sable :

| Composante | Ce qu'elle recouvre | Une faiblesse à Port-Sable |
|---|---|---|
| 1. **environnement de contrôle** (*control environment*) | l'intégrité, l'exemple donné par la direction, la structure | le chef d'agence félicite celui qui a contourné la règle pour aller plus vite |
| 2. **évaluation des risques** (*risk assessment*) | chercher ce qui pourrait empêcher de réussir | personne ne s'est demandé ce que change un nouveau fournisseur |
| 3. **activités de contrôle** (*control activities*) | approbations, rapprochements, séparation des tâches | personne ne rapproche la facture de la commande |
| 4. **information et communication** | la bonne information, à la bonne personne, à temps | la comptable a vu le doublon, mais ne sait pas à qui le dire |
| 5. **pilotage** (*monitoring*) | vérifier que l'ensemble fonctionne encore | le blocage des doublons n'a pas été revu depuis son installation |

Les informaticiens pensent spontanément à la troisième ligne. L'examen, lui, vous décrit une situation et vous demande **de quelle composante** il s'agit. Demandez-vous alors : est-ce l'état d'esprit, la recherche des risques, le contrôle lui-même, la circulation de l'information, ou la vérification d'ensemble ?

COSO vise trois sortes d'objectifs : les **opérations**, le **reporting** et la **conformité**. Et la première composante porte toutes les autres. Dans un mauvais environnement, un excellent contrôle est contourné dès que le chef a le dos tourné.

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
| **résilience** (*business resilience*) | absorber le choc et s'**adapter**. Elle englobe continuité et reprise |
| **gestion des incidents** (*incident management*) | détecter, classer par priorité, contenir, rétablir, puis **tirer les leçons** |
| **analyse d'impact** (*BIA*) | elle vient **en premier** : quelles activités sont critiques, combien de temps peuvent-elles attendre ? |
| **RTO / RPO** | durée d'arrêt acceptable / quantité de données qu'on accepte de perdre |
| **test des sauvegardes** | une sauvegarde jamais restaurée est une hypothèse |

Deux lignes de ce tableau méritent un exemple.

**Pourquoi des contrôles généraux faibles fragilisent-ils tout le reste ?** Le logiciel de la banque bloque chaque paiement de plus de 10 millions tant qu'un second directeur ne l'a pas validé. C'est un contrôle applicatif, et il fonctionne très bien aujourd'hui. Mais dix développeurs peuvent modifier ce seuil sans demander l'accord de personne. Était-il encore à 10 millions en mars ? Rien ne le prouve. Tester le blocage aujourd'hui ne dit donc rien du reste de l'année. Le contrôle général manquant (approuver chaque changement) a rendu douteux un contrôle automatique pourtant bien écrit.

**Comment lire RTO et RPO ?** La dernière sauvegarde a été faite mardi à 2 heures. Le serveur tombe à 10 heures, et le service revient à 16 heures.

- Entre 2 heures et 10 heures, **8 heures de données** sont perdues. La limite acceptée pour cette perte est le **RPO** (*recovery point objective*). Il regarde en arrière, vers la dernière sauvegarde.
- Entre 10 heures et 16 heures, le service a été **arrêté 6 heures**. La limite acceptée pour cet arrêt est le **RTO** (*recovery time objective*). Il regarde en avant, vers la reprise.

Si l'analyse d'impact a fixé un RPO de 1 heure et un RTO de 4 heures, les deux sont dépassés. Il faudra sauvegarder plus souvent, et peut-être prévoir un **site de secours**, un second lieu prêt à prendre le relais. Vous voyez pourquoi l'analyse d'impact vient en premier : sans elle, on ne sait pas de quel site ni de quelles sauvegardes on a besoin.

Le dernier point de la gestion des incidents est le plus oublié. Le service est rétabli, tout le monde souffle, et personne ne demande **pourquoi** c'est arrivé. Le mois suivant, on recommence.

### La cybersécurité, pour un généraliste

Le syllabus cite les risques de cybersécurité « existants et émergents », et les contrôles courants. Vous en savez dix fois plus que lui. L'enjeu est de répondre avec **ses** mots, en reliant chaque risque à l'activité :

| Risque | Ce qu'il fait à l'activité | Contrôles courants |
|--------|----------------------------|--------------------|
| **hameçonnage** (*phishing*) | un comptable donne son mot de passe, ou paie un faux fournisseur | sensibilisation, authentification à plusieurs facteurs, rappel du fournisseur à un numéro connu |
| **rançongiciel** (*ransomware*) | tout s'arrête | correctifs, sauvegardes **isolées** et testées, réponse aux incidents |
| accès excessifs | fraude, fuite de données | moindre privilège, revue périodique, retrait au départ |
| faille chez un **fournisseur** | l'attaque arrive par la porte de service | vérification préalable, clauses, suivi |
| **intelligence artificielle** | messages et voix imités à la perfection ; données confiées à un outil public | confirmation par une autre voie, règles d'usage |

Et les **politiques de sécurité des données** ? L'auditeur cherche cinq choses : les données sont-elles **classées** selon leur sensibilité ? qui peut y **accéder** ? comment sont-elles **protégées**, au repos et en transit ? combien de temps sont-elles **gardées** ? comment sont-elles **détruites** ?

::: warning
Une question sur la continuité dont les réponses sont « acheter un second centre de données », « réaliser l'analyse d'impact », « tester le plan », « former le personnel » demande presque toujours **l'ordre**. L'analyse d'impact précède tout le reste.
:::

### À l'examen

::: exam-question
**Question 1.** Un même employé crée les fournisseurs dans le système et approuve le paiement de leurs factures. Quel risque cette organisation fait-elle surtout courir ?

**A.** Des achats inutiles pour l'organisation.\
**B.** Des paiements à un fournisseur fictif.\
**C.** Des livraisons incomplètes non signalées.\
**D.** Des remises commerciales insuffisantes.
:::

::: exam-question
**Question 2.** Une attaque a bloqué les serveurs d'une société pendant deux jours. Tout fonctionne de nouveau, et l'équipe est passée au projet suivant. Quelle étape de la gestion des incidents manque ?

**A.** Le confinement de l'incident.\
**B.** La détection de l'incident.\
**C.** L'analyse de l'incident et de ses leçons.\
**D.** Le rétablissement des serveurs.
:::

::: exam-question
**Question 3.** Un courriel, qui semble venir d'un fournisseur connu, demande de payer désormais sur un nouveau compte bancaire. Quel contrôle est le plus efficace ?

**A.** Payer un petit montant d'abord, puis le reste.\
**B.** Répondre au courriel pour demander une confirmation.\
**C.** Vérifier que le logo et la signature sont corrects.\
**D.** Appeler le fournisseur au numéro déjà enregistré.
:::

::: exam-answer
**Question 1, réponse B** *(C3)*. Il peut créer un faux fournisseur, puis se payer lui-même : deux tâches incompatibles sont réunies.

**A** : Ce risque relève de la demande et de son approbation.\
**C** : Ce risque concerne la réception, qu'il n'assure pas.\
**D** : Il relève de la négociation et de la mise en concurrence.
:::

::: exam-answer
**Question 2, réponse C** *(C3)*. Sans elle, la cause demeure et l'incident peut se reproduire.

**A** : Il précède la remise en service, qui a été réussie.\
**B** : Elle a eu lieu : l'équipe a réagi à l'attaque.\
**D** : L'énoncé dit que tout fonctionne de nouveau.
:::

::: exam-answer
**Question 3, réponse D** *(C3)*. La vérification passe par une autre voie, que l'expéditeur du courriel ne maîtrise pas.

**A** : Un fraudeur encaissera le premier paiement, puis le second.\
**B** : La réponse arriverait à celui qui a envoyé le courriel, donc peut-être au fraudeur.\
**C** : Ils se copient sans peine.
:::

::: summary
- D'abord l'**objectif** de l'activité, puis ses indicateurs, puis ses risques, enfin ses contrôles.
- Préventif, détectif, correctif, directif ; manuel ou automatisé ; clé ; compensatoire.
- Séparer **autoriser, enregistrer, garder**.
- **COSO** : environnement de contrôle, évaluation des risques, activités de contrôle, information et communication, pilotage.
- **RPO** : données que l'on accepte de perdre. **RTO** : durée d'arrêt que l'on accepte.
- Achats : rapprochement à trois, création des fournisseurs séparée, revue des seuils.
- Des contrôles généraux informatiques faibles **fragilisent** les contrôles automatisés. L'**analyse d'impact** ouvre toute démarche de continuité.
- Un incident se détecte, se classe, se contient, se répare, puis **s'analyse**. La **résilience** englobe continuité et reprise.
:::
