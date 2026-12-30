# Partie 5 : La finance d'entreprise {.part}

::: part-intro
Vous savez lire les comptes. Montons d'un étage, dans le bureau où se prennent les décisions qui les fabriquent. Qui commande ? Comment surveille-t-on ceux qui commandent ? Dans quoi investir, avec l'argent de qui ? Et combien coûte cet argent ? Les Ateliers Merisier veulent construire une usine de vélos cargos à 10 millions d'euros. Cette partie va décider si c'est une bonne idée.
:::

## À qui appartient l'entreprise ?

Deux sœurs, Agathe et Lise Merisier, ont commencé dans un garage. Aujourd'hui, 10 millions d'actions, des centaines de salariés, des banques, une bourse. Qui est le patron ? La réponse dépend d'abord d'une **forme juridique**.

### Quatre formes, un curseur

| Forme | Propriétaire | Responsable des dettes | Fiscalité | Lever de l'argent |
|-------|--------------|------------------------|-----------|-------------------|
| **Entreprise individuelle** (*sole proprietorship*) | une personne | sur **tous** ses biens | impôt sur le revenu | très limité |
| **Société en nom collectif** (*general partnership*) | des associés | sur tous leurs biens | chacun sa part | limité |
| **Société en commandite** (*limited partnership*) | un gérant (*general partner*) et des apporteurs (*limited partners*) | le gérant : tout ; les autres : leur mise | chacun sa part | moyen |
| **Société de capitaux** (*corporation*, *limited company*) | des actionnaires | **leur mise seulement** | souvent **deux fois** | immense |

La **responsabilité limitée** (*limited liability*) est une invention géniale : on peut devenir copropriétaire d'une entreprise sans risquer sa maison. Elle isole les pannes, comme un bac à sable. Sans elle, pas de bourse.

La société de capitaux a deux autres superpouvoirs : elle est une **personne juridique** séparée, qui survit à ses fondateurs ; et elle sépare la **propriété** (actionnaires) de la **gestion** (dirigeants).

Son défaut : la **double imposition**. Le bénéfice est taxé, puis le dividende l'est encore chez l'actionnaire.

{{let dt = 100*0.75*0.7}}
Bénéfice de 100, impôt sur les sociétés de 25 %, impôt sur les dividendes de 30 %. L'actionnaire garde 100 × 0,75 × 0,70 = **{{= dt ; 1}}**. Taux total : **{{= 100-dt ; 1}} %**. Certains pays corrigent cela par un crédit d'impôt.

### Publique ou privée ?

| | **Cotée** (*public*) | **Non cotée** (*private*) |
|---|---|---|
| Actions | échangées en bourse, chaque jour | négociées de gré à gré, rarement |
| Actionnaires | très nombreux | peu nombreux |
| Information | rapports publics obligatoires | presque rien d'obligatoire |
| Pression du court terme | forte | plus faible |

::: warning
« *Public company* » veut dire **cotée**, pas **appartenant à l'État**. Faux ami garanti.
:::

Le **flottant** (*free float*) est la part des actions réellement disponible sur le marché, hors blocs familiaux ou publics.

**Entrer en bourse** se fait de trois façons :

- l'**introduction** (*initial public offering*, IPO) : on vend des actions, souvent nouvelles, avec l'aide de banques qui garantissent l'opération ;
- la **cotation directe** (*direct listing*) : les actions existantes deviennent échangeables, sans argent frais, à moindre coût ;
- la fusion avec un **SPAC** : une coquille vide déjà cotée, qui a levé de l'argent pour trouver une cible.

**En sortir** : un acheteur rachète tout. S'il emprunte l'essentiel du prix, c'est un **rachat à effet de levier** (*leveraged buyout*, LBO) ; si ce sont les dirigeants, un *management buyout* (MBO).

### Prêteurs et propriétaires : deux regards

Un projet peut rapporter 0 ou 300, à une chance sur deux. Il faut 100. L'entreprise les emprunte, avec 10 d'intérêts.

- Succès : le prêteur reçoit 110, l'actionnaire garde **190**.
- Échec : le prêteur perd 100, l'actionnaire perd sa mise… qui était presque nulle.

L'actionnaire **adore** les paris risqués avec l'argent des autres : son gain est illimité, sa perte bornée. Le prêteur, lui, a un gain plafonné : il veut de la **prudence**. C'est le conflit le plus prévisible de la finance. Il se règle par des **clauses** (*covenants*), que nous retrouverons au chapitre 58.

### Tous les autres : les parties prenantes

- **Actionnaires** (*shareholders*) : rendement, droit de vote ;
- **créanciers** : être remboursés ;
- **conseil d'administration** (*board*) : représenter, surveiller ;
- **dirigeants** : leur salaire, leur carrière ;
- **salariés** : un emploi, un salaire, une sécurité ;
- **clients** : un bon produit, un service qui dure ;
- **fournisseurs** : être payés, longtemps ;
- **État** : impôts, emplois, respect des lois.

Deux philosophies s'opposent. La **théorie de l'actionnaire** (*shareholder theory*) dit : le but est de maximiser la valeur pour les actionnaires. La **théorie des parties prenantes** (*stakeholder theory*) dit : il faut tenir compte de tous. En pratique, elles se rejoignent souvent sur vingt ans, et se disputent sur trois mois.

### E, S et G

Les investisseurs regardent de plus en plus trois familles de facteurs, dits **ESG** :

- **E**nvironnement : émissions, énergie, pollution. Un risque **physique** (l'usine en zone inondable) ou de **transition** (une loi sur le carbone). Un actif qui perd sa valeur parce que le monde change s'appelle un **actif échoué** (*stranded asset*) ;
- **S**ocial : sécurité, conditions de travail, données personnelles ;
- **G**ouvernance : le chapitre suivant.

La question de l'analyste n'est pas « est-ce bien ? », mais « est-ce **significatif** (*material*) pour les flux futurs ? ». Une fuite de données ruine une banque et ne change rien pour une carrière de pierre.

### À l'examen

{{drill:ch040}}

::: summary
- **Responsabilité limitée** : on ne perd que sa mise. En commandite, le gérant répond de tout.
- Société de capitaux : personne séparée, propriété et gestion séparées, **double imposition** fréquente.
- *Public* = cotée. Entrée : IPO, cotation directe, SPAC. Sortie : LBO, MBO.
- Le prêteur a un gain plafonné, il veut la prudence. L'actionnaire a un gain illimité, il aime le risque.
- ESG : ce qui est **significatif** pour les flux.
:::
