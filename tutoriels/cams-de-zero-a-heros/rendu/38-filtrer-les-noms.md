## Filtrer les noms

Une liste de sanctions contient « Mohammed al-Khatib ». Un client s'appelle « Muhamad Alkhateeb ». Est-ce la même personne ?

Pour vous, peut-être. Pour l'ordinateur, une comparaison lettre à lettre répond **non**, sans hésiter : les deux textes sont différents. Et le client passe.

Tout le problème du **filtrage** (*screening*) est là. On veut reconnaître un nom **malgré** ses déguisements, sans arrêter la moitié de l'annuaire.

### Filtrer quoi, contre quoi ?

- Les **clients**, leurs dirigeants et bénéficiaires effectifs : à l'ouverture, puis à **chaque mise à jour** des listes. C'est le *customer screening*.
- Les **paiements**, au moment où ils passent : donneur d'ordre, bénéficiaire, banques, pays, navires. C'est le *payment screening*. Il est **en temps réel** : une fois l'argent parti, il est trop tard.

Contre : les listes de sanctions, les listes de PPE, les médias défavorables, et la liste noire interne.

::: remember
Ne confondez pas **filtrage** et **surveillance**. Le filtrage demande *« qui est-ce ? »* et agit **avant**. La surveillance des opérations (chapitre 39) demande *« que fait-il ? »* et regarde le plus souvent **après**.
:::

### Mesurer une ressemblance

Puisque l'égalité exacte est trop stricte, on calcule un **score de similarité**. C'est la **correspondance approximative** (*fuzzy matching*).

L'idée la plus simple est la **distance de Levenshtein** : combien de lettres faut-il ajouter, enlever ou changer pour passer d'un nom à l'autre ? De *Kovac* à *Kovacs*, il faut une seule opération. Plus la distance est petite devant la longueur du nom, plus le score est haut.

Avant de comparer, on **normalise** : majuscules, accents, tirets et ordre des mots ne doivent pas compter. Essayons.

```python
import unicodedata

def normalize(name):
    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return " ".join(sorted(plain.replace("-", " ").replace(",", " ").split()))

def distance(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        previous, row = row, [i]
        for j, y in enumerate(b, 1):
            row.append(min(previous[j] + 1, row[-1] + 1, previous[j - 1] + (x != y)))
    return row[-1]

def score(a, b):
    a, b = normalize(a), normalize(b)
    return 1 - distance(a, b) / max(len(a), len(b))

listed = "Karim Dossanov"
for name in ["DOSSANOV, Karim", "Karím Dosanov", "Karim Dossanow", "Karima Dossan", "Karim Dossier", "Maya Terrien"]:
    print(f"{name:<18} {score(listed, name):.0%}")
```

```text
DOSSANOV, Karim    100%
Karím Dosanov      93%
Karim Dossanow     93%
Karima Dossan      79%
Karim Dossier      71%
Maya Terrien       14%
```

Lisez le tableau de haut en bas. Le premier nom est inversé, en majuscules, avec une virgule : la normalisation suffit. Les deux suivants ont une lettre de différence. Et puis vient la zone grise : *Karima Dossan* et *Karim Dossier* ressemblent, mais sont-ils la même personne ?

### Le réglage du seuil

Où placer la limite ? C'est la vraie question, et elle n'a pas de réponse parfaite.

| | Seuil **bas** (large) | Seuil **haut** (strict) |
|---|---|---|
| on arrête | beaucoup de monde | peu de monde |
| **faux positifs** (*false positives*) : innocents arrêtés | nombreux | rares |
| **faux négatifs** (*false negatives*) : coupables manqués | rares | plus nombreux |

Un faux positif coûte dix minutes à un analyste. Un faux négatif peut coûter une amende, et laisser passer un crime. On n'accorde donc pas le même poids aux deux, mais on ne peut pas non plus noyer l'équipe : épuisée, elle finira par cliquer sans lire. On choisit un seuil, on le **teste** avec des noms volontairement déformés, on écrit pourquoi, et l'on recommence régulièrement.

### Quand le nom ne suffit pas

Deux noms identiques ne font pas une personne. On compare des **identifiants secondaires** : date de naissance, nationalité, adresse, numéro de passeport, sexe.

- Client : *Karim Dossanov*, né en 1994, étudiant. Liste : *Karim Dossanov*, né en 1961. **Écarté**, et l'on note pourquoi.
- Même année, même ville : la correspondance est **probable**, on remonte.
- Tout colle : correspondance **réelle** (*true match*). On bloque et on déclare, comme au chapitre 20.

Une fois un homonyme écarté, on peut l'inscrire sur une liste de clients validés (*good guy list*, *whitelist*), pour ne pas recommencer chaque matin. Danger : ces listes vieillissent. On les revoit quand le client **ou** la liste officielle change.

### Les pièges de l'orthographe

- **Translittération** : un nom arabe, russe ou chinois s'écrit de dix façons en alphabet latin.
- **Ordre** : nom de famille d'abord dans beaucoup de pays.
- **Alias**, surnoms, noms de jeune fille.
- **Mots courants** : la rue de Cuba, le restaurant *Iran Palace*.
- **Fautes volontaires** : un zéro à la place d'un O.

La distance entre lettres ne règle pas tout. Les outils ajoutent la **phonétique**, des dictionnaires de prénoms équivalents et, de plus en plus, l'apprentissage automatique.

### Tenir les listes à jour

Une liste publiée à midi s'applique à midi. L'outil doit l'importer **vite**, prouver qu'il l'a fait, et repasser **toute** la base de clients. Un filtre dernier cri avec une liste vieille de trois semaines est une alarme débranchée.

### À l'examen

::: exam-question
**Question 1.** A bank raises its name-matching threshold from 80% to 95%. What is the most likely effect?

**A.** A guarantee that every remaining alert is a true match\
**B.** No change, because the sanctions lists remain the same\
**C.** More alerts and fewer missed matches in the same period\
**D.** Fewer false positives, but a higher chance of missing a true match
:::

::: exam-question
**Question 2.** A customer's name matches a sanctioned person's name exactly, but the customer was born 33 years later. What should the analyst do?

**A.** Clear the alert and document the discriminating factor\
**B.** Delete the alert so that it does not clutter the queue\
**C.** Ask the customer to change his name before the next screening\
**D.** Freeze the account immediately, because the names are identical
:::

::: exam-answer
**Question 1, answer D** *(D2)*. Un filtre plus strict arrête moins, y compris parfois à tort.

**A** : Un score élevé reste une probabilité.\
**B** : Le seuil décide de ce qui remonte.\
**C** : Ce serait l'effet d'un seuil abaissé.
:::

::: exam-answer
**Question 2, answer A** *(D2)*. L'identifiant secondaire écarte l'homonyme ; la trace explique la décision.

**B** : Aucune trace : la décision serait injustifiable.\
**C** : Absurde, et cela ne règle rien.\
**D** : Un nom seul ne suffit pas.
:::

::: summary
- Filtrage : **qui est-ce ?**, avant. Surveillance : **que fait-il ?**, après.
- *Fuzzy matching* : un score de ressemblance, après **normalisation**.
- Seuil bas : beaucoup de **faux positifs**. Seuil haut : risque de **faux négatifs**.
- Trancher avec des identifiants **secondaires**, et noter pourquoi.
- Listes à jour, base **entière** refiltrée, listes blanches revues.
:::
