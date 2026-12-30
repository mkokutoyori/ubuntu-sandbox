# Partie 1 : Premiers pas {.part}

::: part-intro
Avant de coder, on lit le cahier des charges, et l'on installe son environnement. Cette courte partie fait exactement cela : le cahier des charges, c'est l'examen ; l'environnement, c'est une carte du monde de la finance et une calculatrice que vos doigts connaîtront bientôt par cœur.
:::

## L'examen en face

### Trois niveaux, un titre

Le CFA est une suite de **trois examens**, à passer dans l'ordre.

| Niveau | Ce qu'on vous demande | Forme |
|--------|-----------------------|-------|
| **I** | connaître et comprendre les outils | questions à choix multiples indépendantes |
| **II** | analyser une situation | études de cas, puis questions à choix multiples |
| **III** | décider pour un client | études de cas, réponses rédigées et choix multiples |

Le titre lui-même demande en plus **4 000 heures** d'expérience professionnelle liée à l'investissement, sur au moins **trois ans**, et l'adhésion au CFA Institute. Cette expérience peut s'acquérir avant, pendant ou après les examens. Développer un outil qui sert directement aux décisions d'investissement peut compter : c'est à vous de le démontrer. Mais une chose à la fois.

### La fiche d'identité du niveau I

| | |
|---|---|
| Questions | **180**, à choix multiples, **trois** propositions (A, B, C) |
| Durée | deux séances de **135 minutes**, 90 questions chacune |
| Langue | anglais |
| Sessions | en général février, mai, août et novembre |
| Mauvaise réponse | **aucune pénalité** |
| Formulaire | aucun : les formules sont à connaître |
| Calculatrice | deux familles de modèles autorisées, et rien d'autre |
| Résultat | réussi ou échoué, en 5 à 9 semaines |

Faisons la division. 135 minutes pour 90 questions : **90 secondes** par question.

C'est court. Une question de définition se règle en vingt secondes. Un calcul en quatre étapes en demande cent vingt. Les questions faciles **paient** donc le temps des difficiles.

::: remember
**90 secondes par question.** Pas de pénalité : on répond **toujours**, même au hasard. Avec trois propositions, une réponse au hasard a une chance sur trois. En éliminant une proposition absurde, une sur deux.
:::

### Ce qui sera testé

<figure><img src="figures/poids-des-matieres.svg" alt="Le poids des dix matières"/><figcaption>Les dix matières du niveau I en 2027 (milieu des fourchettes officielles)</figcaption></figure>

Les deux séances n'ont pas le même contenu :

- **première séance** : éthique, méthodes quantitatives, économie, états financiers, finance d'entreprise ;
- **seconde séance** : actions, obligations, dérivés, investissements alternatifs, construction de portefeuille.

Aucune matière ne dépasse 15 %. On ne réussit donc pas grâce à **une** spécialité : on réussit en n'ayant pas de trou. Un informaticien brillant en statistiques et muet en comptabilité échoue.

::: question
Quelle note faut-il obtenir ?
:::

Le CFA Institute ne la donne pas. Le seuil (*minimum passing score*, MPS) est fixé par ses responsables, puis **ajusté** à la difficulté de chaque épreuve, pour qu'une session difficile ne pénalise personne. Avec votre résultat, vous recevez un score global à comparer à ce seuil, et votre niveau dans chaque matière. Sur dix ans, le taux moyen de réussite au niveau I est de **41 %**. À l'entraînement, beaucoup de candidats visent 70 % pour avoir de la marge. C'est un repère de bon sens, pas une règle officielle.

### S'inscrire

Il faut d'abord remplir les **conditions d'inscription** du programme : en résumé, des études supérieures terminées ou bien avancées, **ou** assez d'expérience professionnelle, et un **passeport** valide. Les conditions exactes et les dates changent : vérifiez-les sur la page officielle avant de payer.

Quelques règles à connaître :

- l'examen coûte **à partir de 1 140 dollars** au tarif anticipé. S'inscrire tôt est le placement le plus sûr de ce livre ;
- des frais d'entrée dans le programme peuvent s'ajouter la première fois ;
- on peut se présenter **deux fois par an au plus**, et pas à deux sessions qui se suivent de moins de six mois ;
- s'inscrire ne suffit pas : il faut ensuite **réserver** une date et un centre d'examen.

### Le module pratique : une bonne nouvelle pour vous

Depuis quelques années, il faut aussi terminer un **module pratique** (*Practical Skills Module*, PSM) à chaque niveau. Sans lui, votre résultat est **annulé**, même si l'examen est réussi.

Parmi les sujets proposés au niveau I figurent les bases de la programmation en **Python**. Un informaticien y verra peut-être une promenade. Ne la remettez pas à la veille des résultats pour autant.

### Le jour de l'examen

- Un **passeport** international, original, en cours de validité et lisible par machine. Votre nom doit être **exactement** le même que sur votre compte, deuxième prénom compris. Sinon, c'est la porte, et les frais sont perdus.
- Votre **calculatrice**. On ne vous en prêtera pas.
- Éventuellement de l'eau, dans une bouteille transparente et sans étiquette.

Pas de montre, pas de téléphone, pas de brouillon personnel : on vous en fournit. Arrivez trente minutes en avance.

Les calculatrices autorisées sont la Texas Instruments **BA II Plus** (et *Professional*) et la Hewlett Packard **12C** (et ses variantes). Achetez la vôtre cette semaine, et n'utilisez plus qu'elle. Dans ce livre, je décris les gestes de la BA II Plus, la plus répandue.

### Combien de travail ?

Les candidats qui réussissent déclarent **plus de 300 heures** en moyenne. Vous partez sans bases en finance : comptez un peu plus, disons 350.

| Rythme | Durée |
|--------|-------|
| 8 heures par semaine | environ dix mois |
| 12 heures par semaine | environ sept mois |
| 20 heures par semaine | quatre à cinq mois |

Réservez les **six dernières semaines** aux révisions et aux examens blancs. C'est la phase de tests, et vous savez ce qui arrive aux projets qui la suppriment.

::: error
« Je lis tout d'abord, je ferai des exercices ensuite. » On oublie la moitié de ce qu'on a seulement lu. Faites les questions **à chaque chapitre**, et refaites une semaine plus tard celles que vous avez ratées.
:::

### À l'examen

Les questions de fin de chapitre ont trois propositions, comme le jour J. Cachez la suite, choisissez, puis lisez **toutes** les explications.

::: exam-question
**Question 1.** Il vous reste deux minutes et cinq questions sans réponse dans la première séance. Que faire ?

**A.** Les laisser pour la seconde séance.\
**B.** Traiter une seule question à fond et laisser les autres vides.\
**C.** Cocher une réponse à chacune des cinq.
:::

::: exam-question
**Question 2.** Un candidat réussit l'examen du niveau I, mais n'a pas terminé son module pratique quand les résultats sont publiés. Que se passe-t-il ?

**A.** Son résultat est annulé.\
**B.** Il reçoit son résultat, et termine le module au niveau II.\
**C.** Il est déclaré admis sous réserve pendant un an.
:::

::: exam-answer
**Question 1, réponse C** *(E1)*. Une mauvaise réponse ne coûte rien : l'espérance est de 5 × 1/3, soit presque deux points.

**A** : Les deux séances sont séparées : on ne revient pas sur la première.\
**B** : On renonce à des points gratuits : une case vide vaut toujours zéro.
:::

::: exam-answer
**Question 2, réponse A** *(E1)*. La règle officielle est sans détour : il faudra se réinscrire, payer et repasser le même niveau.

**B** : Chaque niveau exige son propre module, terminé avant la publication.\
**C** : Aucune admission sous réserve n'est prévue.
:::

::: summary
- **180 questions** en deux séances de 135 minutes : **90 secondes** chacune, trois propositions, aucune pénalité.
- Dix matières, aucune au-dessus de 15 % : pas de spécialité qui sauve, pas de matière à sauter.
- En 2027, le quantitatif monte (11–14 %) et l'éthique baisse (10–15 %).
- Le **module pratique** est obligatoire pour recevoir son résultat.
- Le jour J : passeport au nom exact, et calculatrice BA II Plus ou HP 12C.
- Prévoyez plus de 300 heures, dont six semaines de révisions.
:::
