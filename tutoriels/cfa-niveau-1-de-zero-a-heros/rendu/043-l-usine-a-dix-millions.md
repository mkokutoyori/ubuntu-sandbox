## Faut-il construire l'usine ? Choisir un investissement

Le dossier tient sur une page. L'usine de vélos cargos coûte 10 millions d'euros, à payer aujourd'hui. Elle devrait rapporter, impôts déduits, 2 millions la première année, puis 3,0, 3,5, 3,5 et 3,0 millions. Ensuite, le modèle sera dépassé. Total : 15 millions. On dépense 10, on reçoit 15. Faut-il signer ?

Vous savez depuis le chapitre 5 que l'on ne peut pas additionner ainsi des sommes reçues à des dates différentes. Vous avez donc déjà l'essentiel de la réponse. Il reste à en faire une règle de décision, à comprendre ses limites et à apprendre ce qu'il faut compter ou non dans le calcul.

### La valeur actuelle nette

Ceux qui financent l'usine attendent 9 % par an, compte tenu du risque. (Nous verrons au chapitre suivant d'où vient ce taux.) Ramenons chaque somme à aujourd'hui en la divisant par 1,09 autant de fois qu'il y a d'années à attendre.


| Année | Somme | Valeur aujourd'hui |
|:---:|:---:|:---:|
| 0 | −10,0 | −10,00 |
| 1 | 2,0 | 1,83 |
| 2 | 3,0 | 2,53 |
| 3 | 3,5 | 2,70 |
| 4 | 3,5 | 2,48 |
| 5 | 3,0 | 1,95 |
| **Total** | | **1,49** |

Le total est la **valeur actuelle nette** du projet (*net present value*, NPV). La formule résume ce tableau :

$$ NPV = \sum_{t=0}^{n} \frac{CF_t}{(1+r)^t} $$

CF~t~ (*cash flow*) est la somme reçue ou payée l'année t, r est le taux exigé, n la dernière année. Avec votre calculatrice, la feuille `CF` donne le même résultat.

Que veut dire ce 1,49 million ? Imaginez que l'usine rembourse les 10 millions et verse 9 % par an à ceux qui les ont apportés. Après tout cela, il reste encore l'équivalent de 1,49 million d'aujourd'hui. C'est ce dont les actionnaires s'enrichissent. Divisé par 10 millions d'actions, cela fait environ 15 centimes par action.

::: remember
NPV positive : on accepte. NPV négative : on refuse. C'est la règle de référence de toute la finance d'entreprise.
:::

### Le taux de rendement interne, et ses pièges

Une autre façon de présenter les choses consiste à demander : quel taux l'usine rapporte-t-elle ? Nous avons vu au chapitre 5 que c'est le taux qui rend la valeur actuelle nette égale à zéro, le **taux de rendement interne** (IRR). La calculatrice donne **14,22 %**. C'est plus que les 9 % exigés. On accepte.

Pour un projet ordinaire, une dépense au départ puis des recettes, les deux règles donnent toujours la même réponse. Beaucoup de dirigeants préfèrent même l'IRR, car un pourcentage se comprend tout de suite. Mais il peut induire en erreur dans trois cas.

**Quand il faut choisir entre deux projets.** Merisier n'a qu'un terrain. Elle peut y installer un petit atelier ou une grande usine, pas les deux. On dit que les projets sont **mutuellement exclusifs** (*mutually exclusive*).

| | Aujourd'hui | Dans un an | IRR | NPV à 9 % |
|---|:---:|:---:|:---:|:---:|
| Petit atelier | −1 | 1,4 | **40 %** | 0,28 |
| Grande usine | −10 | 12 | 20 % | **1,01** |

L'atelier a le meilleur taux. L'usine rend plus riche : elle crée un million, contre 0,28. Que préférez-vous : gagner 40 % sur un euro, ou 20 % sur mille ? On choisit la **NPV** la plus élevée.

**Quand on oublie ce que devient l'argent reçu.** L'IRR suppose que chaque somme encaissée est aussitôt replacée au même taux. Pour l'atelier, il faudrait retrouver un placement à 40 %. La NPV suppose un replacement au taux exigé, 9 %, ce qui est bien plus raisonnable.

**Quand les flux changent plusieurs fois de signe.** Une mine coûte 10, rapporte 25 l'année suivante, puis il faut dépenser 15,4 pour remettre le site en état. Cherchons son IRR.

```python
flux = [-10, 25, -15.4]
van = lambda r: sum(f / (1 + r) ** t for t, f in enumerate(flux))
for r in (0.0, 0.10, 0.20, 0.30, 0.40, 0.50):
    print(f"{r:4.0%} : NPV = {van(r):+.3f}")
```

```text
  0% : NPV = -0.400
 10% : NPV = +0.000
 20% : NPV = +0.139
 30% : NPV = +0.118
 40% : NPV = -0.000
 50% : NPV = -0.178
```

La NPV est nulle à 10 % **et** à 40 %. Il y a donc deux taux de rendement interne, et aucun n'a de sens. À 9 %, la NPV, elle, donne une réponse claire.

### Que faut-il mettre dans le calcul ?

Le calcul est facile. Choisir les bons montants l'est moins. Une seule question permet de trancher à chaque fois : **cette somme change-t-elle si l'on fait le projet ?**

*L'étude de marché.* Merisier a déjà payé 200 000 euros pour savoir si le vélo cargo plairait. Que l'on construise ou non, cet argent est parti. On ne le compte **pas**. Une dépense passée et irrécupérable s'appelle un **coût irrécupérable** (*sunk cost*, au pluriel *sunk costs*).

::: error
« Nous avons déjà dépensé 3 millions dans ce logiciel, nous ne pouvons plus reculer. » Vous avez sûrement déjà entendu cette phrase. Les 3 millions sont perdus dans tous les cas. La seule question est de savoir si ce qu'il reste à dépenser rapportera davantage.
:::

*Le terrain.* Merisier le possède déjà, donc il paraît gratuit. Mais elle pourrait le louer 40 000 euros par an. En construisant, elle y renonce. C'est un coût d'opportunité (chapitre 4), et on le **compte**.

*Les ventes perdues.* Certains clients achèteront un vélo cargo **à la place** d'un vélo de ville Merisier. Ces ventes perdues doivent être déduites. On parle de **cannibalisation** (*cannibalization*). Plus généralement, tous les effets du projet sur le reste de l'entreprise, bons ou mauvais, comptent. On les appelle des **externalités** (*externalities*).

*Les intérêts de l'emprunt.* On ne les déduit **pas**. Le taux de 9 % représente déjà ce que réclament ceux qui apportent l'argent. Les retirer aussi des flux reviendrait à les compter deux fois.

*Le bénéfice comptable.* On ne l'utilise pas directement. On prend l'**argent** réellement reçu et payé, après impôt.

### Et vu de l'extérieur ?

Un investisseur ne connaît pas les projets de Merisier un par un. Il n'a que les comptes. Peut-il savoir si, dans l'ensemble, elle investit bien ? Oui, avec le **rendement du capital investi** (*return on invested capital*, ROIC). Il rapporte ce que gagne l'activité, après impôt, à tout l'argent apporté par les prêteurs et les actionnaires.

$$ ROIC = \frac{EBIT \times (1 - t)}{\text{capital investi moyen}} $$

Le résultat opérationnel est de 25 millions. Après 25 % d'impôt, il reste 18,75. Le capital investi, emprunts plus capitaux propres, est passé de 132 à 149 millions, soit 140,5 en moyenne. Le ROIC est de **13,3 %**.

Si ce nombre est plus grand que ce que réclament ceux qui ont apporté l'argent, l'entreprise crée de la valeur en grandissant. S'il est plus petit, elle en détruit, même si son bénéfice augmente. Nous ferons la comparaison au chapitre suivant.

### Pourquoi investit-on, et comment s'y prend-on ?

Tous les projets n'ont pas le même but. Certains servent à **continuer** l'activité (*going concern*), comme remplacer une machine usée. D'autres sont **obligatoires**, comme mettre une cheminée aux normes : ils ne rapportent rien, mais on n'a pas le choix. D'autres servent à **s'agrandir**, comme notre usine. D'autres enfin sont des paris dans un métier **nouveau**. Le risque augmente de la première catégorie à la dernière.

Une entreprise sérieuse suit toujours les mêmes étapes : rassembler des idées, les analyser, choisir en fonction du budget total, puis **vérifier après coup** si les prévisions étaient justes (*post-audit*). Cette dernière étape est souvent oubliée. C'est pourtant ainsi que l'on apprend.

Les erreurs les plus fréquentes sont faciles à reconnaître : reconduire le budget de l'an dernier par habitude ; se croire dispensé de rentabilité parce que l'argent vient des bénéfices et non de la banque ; n'étudier qu'une seule solution ; laisser passer sans examen le projet préféré du patron ; rechercher la hausse du bénéfice par action de l'année plutôt que la NPV ; appliquer le même taux à un projet sûr et à un projet risqué ; mélanger des flux qui tiennent compte de l'inflation avec un taux qui l'ignore.

### Le droit de changer d'avis a une valeur

Le calcul suppose que l'on décide aujourd'hui et que l'on n'y touche plus pendant cinq ans. En réalité, on s'adapte. Si le vélo cargo est un triomphe, Merisier ajoutera une ligne de production. S'il est un échec, elle vendra l'usine. Cette liberté limite les pertes et augmente les gains. Elle a donc une valeur, et on l'appelle une **option réelle** (*real option*, au pluriel *real options*), par ressemblance avec l'option financière du chapitre 7 : le droit, sans l'obligation, de faire quelque chose.

Merisier peut disposer de quatre libertés de ce genre :

- **attendre.** Si elle peut acheter le terrain et construire l'an prochain, elle saura d'ici là si les clients aiment son prototype. C'est l'option de **calendrier** (*timing*) ;
- **changer la taille.** Elle ajoute une ligne en cas de succès : c'est une option de **croissance** (*growth option*). Elle ferme ou revend l'usine en cas d'échec : c'est une option d'**abandon** (*abandonment option*). Toutes deux sont des options de **taille** (*sizing*) ;
- **changer la façon de faire.** Elle peut augmenter ses prix ou faire travailler une seconde équipe quand la demande est forte. C'est l'option de **flexibilité** ;
- **ne lancer le projet que si un prix monte.** Ce cas concerne surtout les mines : un gisement ne vaut rien au cours actuel du métal, mais il deviendra rentable si le cours double. Tout le projet est une option. On parle d'option **fondamentale** (*fundamental*).

Combien vaut une telle liberté ? Prenons un exemple, avec des montants déjà ramenés à aujourd'hui. Merisier peut ouvrir un petit atelier d'essai à Lyon. Pris seul, il fait perdre 1 million : sa NPV est de −1. Le calcul ordinaire dit donc non.

Mais l'atelier apprend quelque chose. Il y a une chance sur deux que le vélo plaise. Dans ce cas, Merisier construira une grande usine dont la NPV est de +6. Il y a une chance sur deux qu'il ne plaise pas. Construire l'usine ferait alors perdre 5, mais elle n'y est pas obligée : elle s'arrête, et cette suite lui rapporte 0.

La liberté de choisir vaut donc 0,5 × 6 + 0,5 × 0 = **3 millions**. L'ensemble vaut −1 + 3 = **+2 millions**. Il faut ouvrir l'atelier.

Si Merisier avait dû s'engager dès le départ à construire l'usine, le calcul serait −1 + 0,5 × 6 − 0,5 × 5 = −0,5 million. Ce n'est donc pas l'usine qui rend le projet intéressant : c'est le droit de **ne pas** la construire.

On écrit en général :

$$ NPV_{\text{totale}} = NPV + \text{valeur des options} - \text{coût des options} $$

Comme on n'est jamais obligé de se servir d'une option, sa valeur ne peut pas être négative. Un informaticien reconnaîtra le prototype : on accepte de perdre un peu pour acheter le droit de faire grand ensuite.

### À l'examen

::: exam-question
**Question 1.** Un projet coûte 500 et rapporte 150, 200 et 280. Le coût du capital est de 10 %. Quelle est sa NPV ?

**A.** 130,0\
**B.** 10,9\
**C.** 12,0
:::

::: exam-question
**Question 2.** Deux projets s'excluent. A : NPV de 12, IRR de 18 %. B : NPV de 9, IRR de 25 %. Le coût du capital est de 10 %. Lequel choisir ?

**A.** Les deux\
**B.** A\
**C.** B
:::

::: exam-question
**Question 3.** Avant de lancer un produit, une entreprise a payé une étude de marché 80 000 euros. Elle utilisera un entrepôt qu'elle loue aujourd'hui 40 000 euros par an à un tiers. Que faut-il compter dans l'analyse ?

**A.** Le loyer perdu, mais pas l'étude\
**B.** L'étude, mais pas le loyer\
**C.** Les deux
:::

::: exam-question
**Question 4.** Une entreprise peut revendre une usine à bon prix si la demande déçoit. Quelle option réelle possède-t-elle ?

**A.** Une option d'abandon\
**B.** Une option de calendrier\
**C.** Une option fondamentale
:::

::: exam-answer
**Question 1, réponse C** *(F5)*. On actualise chaque flux selon sa date, puis on retire la dépense : −500 + 150 ÷ 1,10 + 200 ÷ 1,10² + 280 ÷ 1,10³.

**A** : C'est la somme des flux, sans actualisation.\
**B** : La dépense initiale a lieu aujourd'hui : on ne l'actualise pas.
:::

::: exam-answer
**Question 2, réponse B** *(F5)*. Il crée plus de valeur ; la NPV l'emporte en cas de conflit.

**A** : Ils s'excluent : il faut en choisir un seul.\
**C** : Un meilleur taux sur une plus petite somme enrichit moins.
:::

::: exam-answer
**Question 3, réponse A** *(F5)*. Le loyer est un coût d'opportunité ; l'étude est irrécupérable.

**B** : L'étude est payée quoi qu'on décide.\
**C** : Seuls comptent les flux qui dépendent de la décision.
:::

::: exam-answer
**Question 4, réponse A** *(F5)*. Elle limite la perte, donc elle augmente la valeur du projet.

**B** : Elle permettrait de retarder l'investissement.\
**C** : Elle existe quand le projet lui-même ne vaut que si un prix sous-jacent monte.
:::

L'usine vaut la peine d'être construite, **si** 9 % est le bon taux. À 15 %, elle ferait perdre de l'argent. Tout repose donc sur ce nombre, et il est temps de le calculer.

::: summary
- **NPV** : somme des flux actualisés. Positive : on accepte. Entre deux projets exclusifs : la plus élevée.
- **IRR** : taux qui annule la NPV. Il ignore la taille, suppose un replacement au même taux et peut avoir plusieurs valeurs.
- On compte seulement ce qui **change** avec le projet : coût d'opportunité et cannibalisation oui ; coûts irrécupérables et intérêts non.
- **ROIC** = EBIT × (1 − t) ÷ capital investi moyen, à comparer au coût du capital.
- Options réelles : calendrier, taille, flexibilité, fondamentale. Leur valeur n'est jamais négative.
:::
