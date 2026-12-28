## Construire le programme de travail

Tout est prêt : objectifs, périmètre, critères, risques classés. Il reste à écrire la recette que l'équipe suivra. C'est le **programme de travail** (*engagement work program*), et un bon programme a une qualité étonnante : quelqu'un d'autre pourrait le suivre à votre place.

### Ce qu'il contient

La Norme 13.6 en donne la liste :

- les **critères** pour évaluer chaque objectif ;
- les **tâches** à réaliser ;
- les **méthodes** et les outils, y compris les procédures analytiques ;
- les **auditeurs affectés** à chaque tâche.

Le responsable de l'audit interne le **relit et l'approuve avant** son application, et approuve **rapidement** toute modification. *Avant* : le mot fait souvent la différence entre deux réponses.

### Conception, efficacité, efficience

Trois questions, dans cet ordre :

| | La question | Comment le savoir |
|---|---|---|
| **conception** (*design adequacy*) | si le contrôle est appliqué, réduit-il vraiment le risque ? | entretiens, lecture de la procédure, **test de cheminement** (*walk-through*) d'une opération de bout en bout |
| **efficacité** (*operating effectiveness*) | est-il **réellement** appliqué, toujours, par la bonne personne ? | inspection d'un échantillon, observation, **réexécution** |
| **efficience** (*efficiency*) | est-il obtenu au juste coût ? | mesure du temps, comparaison, recherche de contrôles en double |

::: remember
On teste la conception **d'abord**. Tester l'efficacité d'un contrôle mal conçu, c'est vérifier avec soin que tout le monde ferme bien une porte qui n'a pas de mur.
:::

Notre blocage des doublons est **appliqué** à chaque facture : efficace, donc ? Non : il compare un numéro que chacun tape à sa façon. Il est **mal conçu**. Inutile de le tester sur mille factures.

L'efficience est la grande oubliée. Trois personnes signent la même demande de 40 euros : contrôle inefficient. Recommander de **supprimer** un contrôle inutile est un excellent service à rendre, et surprend toujours agréablement l'audité.

### Quelle procédure pour quel objectif ?

| Procédure | Elle prouve | Elle ne prouve pas |
|-----------|-------------|--------------------|
| **entretien** (*inquiry*) | ce que les gens pensent faire | qu'ils le font |
| **observation** | ce qui se fait **pendant que vous regardez** | ce qui se fait le reste du temps |
| **inspection** de documents | qu'une trace existe | que le contrôle a été fait avec attention |
| **confirmation** par un tiers | l'accord d'une source extérieure | la valeur ou le recouvrement |
| **réexécution** (*reperformance*) | que le contrôle donne le bon résultat | |
| **recalcul** | l'exactitude d'un calcul | la justesse des données de départ |
| **procédure analytique** | qu'un chiffre est **plausible** | la cause d'un écart |

Et le **sens** du test compte beaucoup :

- partir de l'**enregistrement** et remonter à la pièce (*vouching*) : l'opération enregistrée a-t-elle **existé** ?
- partir de la **pièce** et descendre vers l'enregistrement (*tracing*) : tout a-t-il été **enregistré** ?

::: warning
Le grand classique : *« L'auditeur veut savoir si toutes les livraisons ont été facturées. D'où part-il ? »* Des **bons de livraison**. S'il part des factures, il ne verra jamais une livraison sans facture. Pour trouver ce qui **manque**, on part toujours de là où cela **devrait** apparaître en premier.
:::

### Quelle approche ?

| Approche | Principe | Quand ? |
|----------|----------|---------|
| **traditionnelle** (*waterfall*) | planifier, puis réaliser, puis rapporter | sujet stable et bien connu, exigences réglementaires |
| **agile** | de courts cycles (*sprints*), des résultats au fil de l'eau, priorités revues à chaque tour | sujet mouvant, projet en cours, besoin de réponses rapides |
| **intégrée** (*integrated*) | une équipe mêlant finance, opérations, informatique, conformité | processus entier, risques liés entre eux |
| **à distance** (*remote*) | entretiens en visio, données transmises | sites lointains, déplacements impossibles, bon accès aux données |

Aucune n'est la meilleure en général. L'agile, par exemple, ne dispense ni de documenter, ni de superviser, ni de respecter les Normes. Et l'audit à distance rend plus difficile de **voir** : compter un stock par caméra interposée laisse beaucoup de coins d'ombre.

Pour nos achats, l'approche **intégrée** s'impose : la cause est à la fois dans l'ERP, dans la procédure et dans les habitudes des agences.

### Une mission est un petit projet

Un début, une fin, un budget, un résultat. Le syllabus attend donc quelques notions de **gestion de projet** :

- le trio **périmètre, délai, coût** : si l'un bouge, un autre bouge aussi, ou la qualité trinque ;
- le découpage en tâches (*work breakdown structure*) ;
- le **diagramme de Gantt** : des barres sur un calendrier ;
- le **chemin critique** (*critical path*) : la plus longue suite de tâches dépendantes. Un retard sur ce chemin retarde **tout** ; ailleurs, il y a de la marge ;
- les jalons, et le suivi des heures.

Un petit exemple. Tâche A : 3 jours. Puis B (5 jours) et C (2 jours), qui peuvent se faire en même temps. Puis D, 4 jours, qui attend les deux. Le chemin critique est A-B-D, soit 3 + 5 + 4 = **12 jours**. C dispose de 3 jours de marge.

### Les ressources

La Norme 13.5 demande d'évaluer si les moyens **financiers, humains et technologiques** sont **appropriés et suffisants**, compte tenu de la complexité et du délai. S'ils ne le sont pas, l'auditeur en discute avec le **responsable de l'audit interne**. Les solutions :

- ajouter du temps ou des personnes ;
- faire venir un spécialiste ;
- réduire le périmètre, avec l'accord du responsable de l'audit, et en le **disant** ;
- reporter la mission.

La seule qui soit interdite est de faire semblant.

### Le programme est-il bon ?

Avant de l'envoyer à Irène, relisez-le avec ces questions :

1. chaque **objectif** a-t-il au moins un test ?
2. chaque **risque majeur** aussi ?
3. les tests donneront-ils des preuves **suffisantes** ?
4. y a-t-il des tests **inutiles**, hérités de l'an dernier ?
5. un collègue comprendrait-il quoi faire ?

::: error
« Reprendre le programme de l'année précédente garantit la cohérence. » Il garantit surtout de retrouver les mêmes choses. Un programme se construit sur l'évaluation des risques d'**aujourd'hui**.
:::

### À l'examen

::: exam-question
**Question.** Un auditeur veut vérifier que toutes les marchandises expédiées ont bien été facturées. Quel test est le plus approprié ?

**A.** Demander au responsable des expéditions s'il transmet tous ses bons à la facturation.\
**B.** Choisir des bons d'expédition et rechercher les factures correspondantes.\
**C.** Choisir des factures et rechercher les bons d'expédition correspondants.\
**D.** Recalculer le montant des factures émises pendant le dernier mois de la période.
:::

::: exam-answer
**Question, réponse B** *(C6, Norme 13.6)*. Pour tester l'exhaustivité, on part de la source : une expédition sans facture ne peut apparaître que dans ce sens.

**A** : Un entretien seul n'est pas une preuve suffisante.\
**C** : Ce sens vérifie que les factures correspondent à de vraies expéditions, pas que toutes ont été facturées.\
**D** : Ce test porte sur l'exactitude, pas sur l'exhaustivité.
:::

::: summary
- Le programme indique **critères, tâches, méthodes et personnes**. Le responsable de l'audit l'approuve **avant** l'exécution, puis chaque changement.
- **Conception** d'abord, **efficacité** ensuite, et n'oubliez pas l'**efficience**.
- L'entretien ne suffit jamais seul ; la **réexécution** est la plus probante.
- Existence : de l'enregistrement vers la pièce. **Exhaustivité** : de la pièce vers l'enregistrement.
- Agile, traditionnelle, intégrée, à distance : on choisit selon le sujet, et les Normes s'appliquent toujours.
- Le **chemin critique** est la plus longue suite de tâches dépendantes.
:::
