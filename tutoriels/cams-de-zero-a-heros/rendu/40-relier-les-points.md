## Relier les points

Reprenons le dossier *Lagon Bleu*. Vu seul, le lavage auto est une petite façade. *Nacre Import*, vue seule, est une bijouterie qui achète trop cher. Une cliente, Lena Voss, a un compte personnel sans histoire. Trois alertes, trois analystes, trois dossiers classés « à suivre ».

Samir les pose côte à côte et prend un feutre. Même numéro de téléphone ici et là. Même adresse. Un virement. Un trait, puis un autre. Au bout de dix minutes, il n'y a plus trois dossiers. Il y en a un.

### Penser en graphe

Un **graphe** est un dessin de points reliés. Les points, ou **nœuds**, sont des personnes, des sociétés, des comptes, des téléphones. Les traits, ou **liens**, disent « possède », « a viré », « partage la même adresse ». L'**analyse de réseau** (*network* ou *link analysis*) cherche les groupes que personne n'a déclarés.

Une question suffit pour commencer : *qui est relié à qui, même de loin ?* Voici de quoi y répondre.

```python
LINKS = [
    ("Lagon Bleu", "tél. 0611"), ("Nacre Import", "tél. 0611"),
    ("Lagon Bleu", "Nacre Import"), ("Nacre Import", "Coral Holdings"),
    ("Coral Holdings", "Lena Voss"), ("Lena Voss", "12 rue du Port"),
    ("SCI Belvédère", "12 rue du Port"),
    ("Atelier Maya", "tél. 0644"), ("Maya Terrien", "tél. 0644"),
]

neighbours = {}
for a, b in LINKS:
    neighbours.setdefault(a, set()).add(b)
    neighbours.setdefault(b, set()).add(a)

def group_of(start):
    seen, queue = {start}, [start]
    while queue:
        for other in neighbours[queue.pop()] - seen:
            seen.add(other)
            queue.append(other)
    return seen

remaining = set(neighbours)
while remaining:
    group = group_of(min(remaining))
    remaining -= group
    print(len(group), "éléments :", ", ".join(sorted(group)))
```

```text
7 éléments : 12 rue du Port, Coral Holdings, Lagon Bleu, Lena Voss, Nacre Import, SCI Belvédère, tél. 0611
3 éléments : Atelier Maya, Maya Terrien, tél. 0644
```

Maya et son atelier forment leur petit monde, sans rapport avec l'affaire. Mais regardez l'autre groupe : la **SCI Belvédère** vient d'y entrer. C'est elle qui veut acheter la villa à deux millions. Personne ne l'avait rapprochée du lavage auto. Le lien passait par une adresse.

::: warning
Un lien n'est pas une preuve. Cinquante sociétés partagent l'adresse d'un centre d'affaires. Un étudiant partage un appartement avec trois inconnus. Avant de conclure, on se demande si le lien est **rare** et s'il a une explication banale.
:::

### L'enquête en sources ouvertes

Le **renseignement en sources ouvertes** (*open-source intelligence*, OSINT) exploite ce qui est public : registres du commerce, cadastres, presse, réseaux sociaux, images satellites, registres de navires. Samir a trouvé la photo de Lena Voss sur le bateau du gérant de la station de lavage. Publiée par lui-même, avec un cœur.

Quelques règles : noter **la source, la date et l'adresse** de la page, garder une copie, recouper. Et rester légal : pas de faux profil, pas de demande d'ami, pas de contournement de mot de passe. Rappelez-vous aussi que votre visite peut laisser une trace visible.

### L'analyse de blockchain

Pour les crypto-actifs, le graphe est déjà public. Des outils spécialisés (*blockchain analytics*) font deux choses :

- **regrouper** des adresses (*clustering*) qui appartiennent probablement à la même personne, par exemple parce qu'elles ont payé ensemble dans une même transaction ;
- **étiqueter** (*attribution*) des groupes : telle plateforme, tel mélangeur, tel rançongiciel.

Ils donnent un **score** et une **exposition** : *directe*, si les fonds viennent d'une adresse criminelle, *indirecte*, s'ils y sont passés trois sauts plus tôt. Ces étiquettes sont des **probabilités**, produites par un fournisseur privé, avec sa méthode. On s'en sert pour orienter, pas pour condamner.

### L'identité réelle derrière les fiches

Avant de tracer un graphe, il faut savoir que « L. Voss », « Lena Voss-Aster » et « Voss, Léna » sont une seule personne. C'est la **résolution d'entités** (*entity resolution*). Vous reconnaissez le chapitre 38, appliqué cette fois à nos propres fichiers.

### Le dossier se referme

La conformité a envoyé une déclaration complémentaire, avec le schéma. Un seul récit au lieu de trois : les espèces, les colliers, l'écran, la villa. Le notaire, assujetti lui aussi, avait déclaré la même semaine. À la CRF, les deux morceaux se sont rejoints.

Nous ne saurons pas la suite avant longtemps. C'est l'une des frustrations du métier. Mais la villa, elle, n'a pas été vendue.

### À l'examen

::: exam-question
**Question 1.** Three separate alerts concern customers who share a phone number and an address. Which technique best shows whether they form one scheme?

**A.** Simplified due diligence\
**B.** Network or link analysis\
**C.** Fuzzy name matching\
**D.** Above-the-line threshold testing
:::

::: exam-question
**Question 2.** A blockchain analytics tool reports that a deposit has "indirect exposure" to a darknet market. How should the analyst treat this?

**A.** As a lead to be weighed with other facts about the customer\
**B.** As proof that the customer bought illegal goods on that market\
**C.** As a reason to publish the customer's wallet address online\
**D.** As irrelevant, since only direct exposure can ever matter
:::

::: exam-answer
**Question 1, answer B** *(D4)*. Il montre les relations entre des dossiers traités isolément.

**A** : Elle allège, elle ne relie rien.\
**C** : Elle rapproche des orthographes ; ici, les noms sont différents.\
**D** : Il mesure la qualité des alertes d'une règle.
:::

::: exam-answer
**Question 2, answer A** *(D4)*. L'étiquette est probabiliste, et l'exposition indirecte peut être innocente.

**B** : Les fonds ont pu passer par de nombreuses mains.\
**C** : Ce serait une faute, et une violation du secret.\
**D** : Elle compte, avec moins de poids.
:::

::: summary
- Graphe : des **nœuds** et des **liens**. Il révèle un groupe que chaque dossier isolé cachait.
- Un lien peut être banal : adresse de domiciliation, colocation.
- OSINT : public et légal, avec source, date et copie.
- Blockchain : *clustering* et *attribution*, exposition **directe** ou **indirecte**. Des probabilités, pas des preuves.
- *Entity resolution* : une personne, plusieurs orthographes.
:::
