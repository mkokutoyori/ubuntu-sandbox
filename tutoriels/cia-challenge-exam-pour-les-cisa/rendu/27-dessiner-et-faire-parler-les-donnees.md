## Dessiner le processus, faire parler les données

Vous avez trois heures d'entretiens dans votre carnet, et chacun raconte une histoire légèrement différente. Pour y voir clair, prenez une feuille blanche. On va **dessiner**.

### Cartographier

Une **cartographie de processus** (*process map*) montre qui fait quoi, dans quel ordre, et surtout **où** se trouvent les décisions et les contrôles. On découpe d'abord le processus en **segments** (*workflow segments*) : une entrée, une transformation, une sortie, un responsable. Pour les achats : demander, commander, recevoir, facturer, payer.

| Outil | Il montre bien |
|-------|----------------|
| **logigramme** (*flowchart*) | l'enchaînement des étapes et des décisions |
| **couloirs** (*swimlanes*) | **qui** fait chaque étape, et les passages de main en main |
| **récit** (*narrative*) | un processus simple, en quelques phrases |
| **matrice RACI** | qui réalise, qui répond, qui est consulté, qui est informé |

Dans un logigramme, un rectangle est une action et un losange est une question : « la facture a-t-elle un bon de commande ? ». De chaque losange doivent partir au moins deux flèches, une pour « oui », une pour « non ». Si vous n'en voyez qu'une, demandez ce qui se passe dans l'autre cas. À Port-Sable, personne n'avait de réponse.

Regardez les **passages de main en main** : c'est là que les choses tombent. Et cherchez aussi les boucles, les doubles saisies, et les étapes que personne ne sait expliquer (« on a toujours fait comme ça »).

### RACI, ou la chasse aux trous

La **matrice d'attribution des responsabilités** (*responsibility assignment matrix*) utilise quatre lettres :

- **R** (*Responsible*) : réalise la tâche ;
- **A** (*Accountable*) : en **répond**. Il en faut **un, et un seul** ;
- **C** (*Consulted*) : donne son avis **avant** ;
- **I** (*Informed*) : prévenu **après**.

| Étape | Agence | Achats | Comptabilité | Directeur |
|-------|--------|--------|--------------|-----------|
| demander | R | C | | A |
| commander | I | R, A | | |
| recevoir | R, A | I | I | |
| **vérifier le doublon** | | C | **R** | |
| payer | I | | R | A |

Vous voyez la quatrième ligne ? Un **R**, pas de **A**. Tout le monde pense que quelqu'un d'autre en répond. Notre cause racine se précise.

::: remember
Une ligne sans **A** : personne n'en répond. Une ligne avec deux **A** : personne n'en répond non plus.
:::

### Les données

Deux grandes familles :

- **structurées** (*structured*) : des lignes et des colonnes. Factures, écritures, journaux ;
- **non structurées** (*unstructured*) : tout le reste. Courriels, contrats, photos, enregistrements.

On estime que la seconde représente la plus grande part de ce que les organisations possèdent, et la plus petite part de ce que les auditeurs regardent.

### Les cinq temps d'une analyse

Le syllabus les donne dans l'ordre. L'ordre **est** la question :

1. **définir l'objectif** : à quelle question veut-on répondre ?
2. **obtenir** les données pertinentes : complètes, exactes, avec l'accord nécessaire ;
3. **normaliser** : nettoyer, mettre au même format, supprimer les faux doublons ;
4. **analyser** ;
5. **communiquer** les résultats.

::: error
« Commencer par extraire toutes les données disponibles, puis chercher ce qu'elles ont d'intéressant. » Tentant, coûteux, et rarement utile. On commence par la **question**.
:::

Et l'étape 2 cache un piège : comment savez-vous que l'extraction est **complète** ? On rapproche le nombre de lignes et le total avec une source indépendante, le grand livre par exemple. Une analyse parfaite sur la moitié des factures est une analyse fausse.

### Notre analyse

Appliquons. *Question : combien de factures ont été payées plus d'une fois ?* Lucas extrait les 41 318 paiements de l'année, vérifie que leur total correspond au grand livre, puis **normalise** les numéros : il retire les tirets, les espaces et les lettres. `F-2214`, `F2214` et `2214` deviennent la même chose. Il compare ensuite fournisseur, montant et numéro.

Résultat : **37 factures** payées plusieurs fois, dans **onze** agences, pour 84 millions de francs. Port-Sable n'était pas un accident. Et sans la normalisation ? Il n'aurait rien trouvé. Quand deux numéros sont strictement identiques, le système bloque déjà la seconde facture. Toutes celles qui sont passées avaient donc un numéro écrit autrement, et une comparaison brute les aurait déclarées différentes.

### Cinq sortes d'analyse

| Analyse | Question | Exemple |
|---------|----------|---------|
| **descriptive** | que s'est-il passé ? | 37 doublons cette année |
| **diagnostique** (*diagnostic*) | **pourquoi** ? | ils viennent tous d'achats sans bon de commande |
| **prédictive** (*predictive*) | que va-t-il se passer ? | combien l'an prochain, au même rythme ? |
| **prescriptive** | que faudrait-il faire ? | bloquer les factures sans commande, à partir de tel montant |
| **détection d'anomalies** (*anomaly detection*) | qu'est-ce qui sort de l'ordinaire ? | un fournisseur payé le dimanche |

Ajoutez l'**analyse de texte** (*text analysis*), pour les données non structurées : chercher « urgent, comme d'habitude » dans mille courriels, par exemple.

::: warning
Une anomalie est une **question**, pas une réponse. Et une **corrélation** n'est pas une cause. Les agences qui achètent le plus de café ont le plus de doublons : supprimez-vous le café ?
:::

### La technologie au service de l'auditeur

| Outil | Ce qu'il apporte | Sa limite |
|-------|------------------|-----------|
| **intelligence artificielle**, apprentissage automatique | lit des milliers de contrats, repère des motifs | erreurs plausibles, biais, difficulté d'explication |
| **robotisation** (RPA) | répète un test chaque mois sans fatigue | ne sait pas s'étonner |
| **surveillance continue** (*continuous monitoring*) | alerte vite | c'est un outil de la **direction** |
| **tableaux de bord** (*dashboards*) | une vue d'un coup d'œil | cachent ce qu'on n'y a pas mis |
| **modules d'audit intégrés** (*embedded audit modules*) | capturent des opérations **dans** l'application, au moment où elles passent | coûteux à installer, touchent au système audité |

Choisir se fait sur trois critères : l'outil répond-il à l'**objectif** ? Son coût vaut-il le bénéfice ? L'équipe sait-elle s'en servir **et** en vérifier le résultat ? L'auditeur reste responsable de ses conclusions, même quand une machine les a suggérées.

### À l'examen

::: exam-question
**Question.** Un auditeur a reçu un fichier de 80 000 ventes pour rechercher des remises non autorisées. Que doit-il faire avant de lancer son analyse ?

**A.** Demander au directeur commercial la liste des remises qu'il juge anormales.\
**B.** Rapprocher le nombre et le total des ventes avec le grand livre.\
**C.** Trier les ventes par montant, afin de concentrer son attention sur les plus importantes.\
**D.** Supprimer les ventes sans remise, qui alourdissent inutilement le fichier à traiter.
:::

::: exam-answer
**Question, réponse B** *(D4)*. Il doit s'assurer que les données sont complètes et exactes ; sinon, toute conclusion est fragile.

**A** : Cela remplacerait l'analyse par l'opinion de l'audité.\
**C** : C'est déjà de l'analyse, sur des données dont il ne sait rien.\
**D** : Il ferait disparaître une partie de la population avant de l'avoir vérifiée.
:::

::: summary
- Cartographier montre **qui** fait quoi et où sont les contrôles ; surveillez les **passages de main en main**.
- **RACI** : un seul **A** par ligne.
- Analyse : **objectif, obtention, normalisation, analyse, communication**. Vérifiez que les données sont **complètes** avant de les croire.
- Descriptive (quoi), diagnostique (pourquoi), prédictive (demain), prescriptive (que faire), anomalies, texte.
- Une anomalie est une question ; une corrélation n'est pas une cause.
- La technologie se choisit selon l'objectif, et ses résultats se vérifient.
:::
