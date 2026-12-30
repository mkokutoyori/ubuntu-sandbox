# Partie 5 : Les outils {.part}

::: part-intro
Domaine D, 20 % de l'examen, et le plus récent. Si vous venez de l'informatique, vous allez sourire souvent. Méfiez-vous quand même : l'examen ne demande pas de coder. Il demande de choisir un outil, de comprendre ses limites, et de savoir qui en répond.
:::

## Des données propres

Naïma Ferrand pose une question à l'équipe : « Combien de clients avons-nous dont la nationalité est *inconnue* ? »

Silence. Elle affiche la réponse : 11 300. Puis elle affiche les valeurs du champ « pays » : *France*, *FR*, *FRA*, *france*, *Farnce*, *à compléter*, et, 214 fois, *01/01/1900*.

Tout ce que nous avons appris jusqu'ici suppose qu'une machine lise ces champs. Le filtre des sanctions cherche un pays. La note de risque utilise un pays. Si le pays est faux, l'outil le plus cher du monde répondra faux, et avec aplomb. Voilà pourquoi le domaine des outils commence par les **données**, et non par l'intelligence artificielle.

### Qu'est-ce qu'une bonne donnée ?

On la juge sur plusieurs qualités. Chacune se comprend par ce qui arrive quand elle manque.

| Qualité | Ce qui arrive sans elle |
|---|---|
| **complète** (*complete*) | date de naissance vide : impossible d'écarter un homonyme |
| **exacte** (*accurate*) | une faute dans le nom : le filtre passe à côté |
| **cohérente** (*consistent*) | *FR* ici, *France* là : deux clients pour la même personne |
| **à jour** (*timely*) | l'ancien actionnaire est toujours inscrit |
| **unique** | trois fiches pour un client : trois petits comportements au lieu d'un gros |

### Suivre la donnée à la trace

Une opération naît dans l'application mobile, passe par le système de paiement, puis par un entrepôt de données, avant d'arriver dans l'outil de surveillance. À chaque passage, quelque chose peut se perdre.

La **traçabilité des données** (*data lineage*) est la carte de ce voyage : d'où vient chaque champ, par où il passe, qui le transforme. Elle répond à une question terrible : *toutes nos opérations sont-elles bien surveillées ?*

Ce n'est pas une question théorique. En 2024, FinCEN a reproché à TD Bank d'avoir laissé des **milliers de milliards** de dollars d'opérations par an sans surveillance adéquate : des types entiers d'opérations n'entraient pas dans l'outil. Personne n'avait menti. Personne n'avait vérifié la carte.

Le contrôle le plus rentable du métier tient donc en une ligne : compter les opérations au départ, compter à l'arrivée, et **comparer**. C'est un **rapprochement** (*reconciliation*).

```python
source = {"virements": 48210, "espèces": 6120, "cartes": 190334, "mobile": 71508}
monitored = {"virements": 48210, "espèces": 6120, "cartes": 190334}

for channel, sent in source.items():
    received = monitored.get(channel, 0)
    gap = sent - received
    print(f"{channel:<10} envoyées {sent:>7}  reçues {received:>7}  manquantes {gap:>6}{'  <- ALERTE' if gap else ''}")
```

```text
virements  envoyées   48210  reçues   48210  manquantes      0
espèces    envoyées    6120  reçues    6120  manquantes      0
cartes     envoyées  190334  reçues  190334  manquantes      0
mobile     envoyées   71508  reçues       0  manquantes  71508  <- ALERTE
```

Les paiements mobiles n'ont jamais été branchés. Naïma l'a découvert un mardi. Mieux vaut elle que le superviseur.

### Qui possède la donnée ?

Quand un champ est faux, qui doit le corriger ? Si la réponse est « l'informatique », rien ne changera : Naïma ne sait pas où habite le client. La **gouvernance des données** désigne pour chaque donnée un **propriétaire**, en général le métier qui la recueille, et des règles de saisie. Un champ obligatoire et une liste déroulante évitent plus d'ennuis que dix projets de nettoyage.

### Structurée ou non

Un montant dans une colonne est une donnée **structurée**. Un article de presse, un contrat numérisé, le libellé « cadeau tante » sont **non structurés** : plus riches, plus durs à exploiter. On y applique la lecture automatique des images (*OCR*) et l'analyse du langage, avec prudence.

### À l'examen

::: exam-question
**Question 1.** A bank discovers that mobile payments were never sent to its monitoring system. Which control would have revealed this earliest?

**A.** A more advanced machine learning model on the current data\
**B.** A larger team of analysts assigned to closing existing alerts\
**C.** A lower alert threshold for all the payments already monitored\
**D.** A reconciliation between source systems and the monitoring tool
:::

::: exam-question
**Question 2.** Who should normally own the accuracy of customer data such as occupation and country?

**A.** The business unit that collects the data from the customer\
**B.** The internal audit team that samples the data once a year\
**C.** The IT department that stores the data on the bank's servers\
**D.** The vendor that supplies the transaction monitoring software
:::

::: exam-answer
**Question 1, answer D** *(D1)*. On compte au départ et à l'arrivée.

**A** : Le meilleur modèle ne sait rien des données manquantes.\
**B** : Ils traitent des alertes, pas des absences.\
**C** : Un seuil ne voit pas ce qui n'arrive jamais.
:::

::: exam-answer
**Question 2, answer A** *(D1)*. Elle seule peut poser la question au client.

**B** : Elle contrôle ; elle ne possède pas.\
**C** : Elle garantit la conservation, pas la vérité.\
**D** : Il ne connaît pas vos clients.
:::

::: summary
- Le meilleur outil échoue sur de mauvaises données.
- Complète, exacte, cohérente, à jour, unique.
- *Data lineage* : la carte du voyage. Comparer ce qui part et ce qui arrive.
- Le **métier** possède la donnée ; l'informatique la transporte.
:::
