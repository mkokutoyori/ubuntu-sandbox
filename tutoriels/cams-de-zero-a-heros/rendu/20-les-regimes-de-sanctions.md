## Les régimes de sanctions

Vendredi, seize heures. Un virement de 80 000 euros est arrêté par le filtre. Le bénéficiaire est une société inconnue de toutes les listes. Lucas s'apprête à le libérer. Clémence pose la main sur la souris.

« Qui sont les actionnaires ? »

Deux personnes sanctionnées. L'une détient 30 %, l'autre 25 %.

### Qui sanctionne ?

Il n'existe pas « la » liste des sanctions. Chaque autorité tient la sienne, pour ses propres raisons politiques, et les noms ne sont pas toujours les mêmes. Voici les quatre que vous croiserez sans arrêt :

| Autorité | Outil |
|---|---|
| **Conseil de sécurité de l'ONU** | s'impose à tous les États membres |
| **Union européenne** | règlements directement applicables |
| **États-Unis** : **OFAC** | liste **SDN** (*Specially Designated Nationals*), programmes par pays et secteurs |
| **Royaume-Uni** : **OFSI** | sa propre liste, depuis 2020 |

Une banque internationale les filtre **toutes** à la fois. Et, en cas de conflit entre deux régimes, elle appelle un juriste, pas un ami.

### Qui est une « US person » ?

Les règles de l'OFAC s'appliquent aux citoyens et résidents permanents américains, **où qu'ils soient**, aux sociétés de droit américain et à leurs succursales étrangères, et à toute personne **présente** aux États-Unis. Une entreprise étrangère peut aussi être poursuivie si elle **provoque** (*causes*) une violation, par exemple en faisant passer un paiement interdit par New York.

### La règle des 50 %

Le problème de Lucas est celui-ci : une liste contient des noms, et rien n'est plus facile que de créer une société au nom tout neuf. Si seul le nom comptait, les sanctions tiendraient une demi-journée. L'OFAC a donc posé une règle qui regarde **derrière** le nom.

Revenons à notre virement. Selon elle, une société détenue à **50 % ou plus**, directement ou indirectement, par une ou plusieurs personnes bloquées est **elle-même bloquée**, même absente de la liste. Et les parts **s'additionnent** : 30 + 25 = 55 %. Virement bloqué.

Les règles exactes, lues sur le site de l'OFAC :

- les participations de **toutes** les personnes bloquées se cumulent, même si elles relèvent de programmes différents ;
- la règle parle de **propriété**, pas de contrôle : une société dirigée par une personne bloquée, qui en possède 20 %, n'est pas automatiquement bloquée. L'OFAC appelle à la **prudence** ;
- mais on ne peut pas signer un contrat **avec** cette personne, même si elle signe au nom d'une société libre.

::: warning
L'Union européenne et le Royaume-Uni ajoutent un critère de **contrôle** : une participation minoritaire peut suffire, si la personne sanctionnée dirige en pratique la société. Question type : *« même dossier, trois régimes, trois réponses »*.
:::

### Bloquer ou rejeter ?

Le filtre a arrêté un paiement, et l'opération est interdite. Que fait-on de l'argent ? Le réflexe naturel est de le renvoyer d'où il vient. Mais réfléchissez : si cet argent appartient à une personne sanctionnée, le renvoyer, c'est le lui **rendre**. Il y a donc deux gestes différents, et il ne faut pas se tromper :

| | **Bloquer** (*block*, *freeze*) | **Rejeter** (*reject*) |
|---|---|---|
| quand ? | une personne bloquée a un **intérêt** dans les fonds | l'opération est interdite, mais sans intérêt bloqué |
| que fait-on ? | l'argent va sur un compte **bloqué**, rémunéré | l'argent **retourne** à l'expéditeur |
| rapport à l'OFAC | sous **10 jours ouvrés**, puis un état annuel au 30 septembre | sous **10 jours ouvrés** |

::: error
« Dans le doute, je renvoie l'argent. » Erreur grave si une personne bloquée a un intérêt : rendre les fonds, c'est les **libérer**. On bloque.
:::

Les fonds bloqués restent la **propriété** de la personne. Elle ne peut simplement plus y toucher, sauf **licence** : *générale*, publiée pour tous, ou *spécifique*, accordée sur demande.

### Un programme de sanctions

L'OFAC a publié en 2019 un cadre en cinq éléments :

1. engagement de la **direction** ;
2. évaluation des **risques** ;
3. contrôles **internes** ;
4. **tests** et audit ;
5. **formation**.

Vous retrouverez presque les mêmes au chapitre 25.

Ajoutez un chiffre récent : depuis avril 2024, le délai de prescription des violations américaines est passé de cinq à **dix ans** ; la durée de conservation des dossiers a suivi, en mars 2025.

### À l'examen

::: exam-question
**Question 1.** Blocked person X owns 25% of a company and blocked person Y owns another 25%. Neither controls it, and the company is not on the SDN List. Under OFAC rules, the company is:

**A.** not blocked, because its name does not appear on the SDN List.\
**B.** blocked, because the stakes are aggregated to 50 percent.\
**C.** blocked only if X and Y were designated under the same program.\
**D.** not blocked, because no single blocked person holds 50 percent.
:::

::: exam-question
**Question 2.** A US bank stops a wire in which a blocked person has an interest. What must it do?

**A.** Place the funds in a blocked account and report to OFAC.\
**B.** Return the funds to the originator and close the case.\
**C.** Hold the wire until the customer supplies a new beneficiary.\
**D.** Transfer the funds to the US Treasury as state property.
:::

::: exam-answer
**Question 1, answer B** *(B5)*. C'est l'exemple même donné par l'OFAC dans sa FAQ 399.

**A** : La règle s'applique justement aux sociétés absentes de la liste.\
**C** : Les programmes différents se cumulent aussi.\
**D** : Les participations s'additionnent.
:::

::: exam-answer
**Question 2, answer A** *(B5)*. On gèle et on déclare sous dix jours ouvrés.

**B** : Ce serait libérer des fonds qui doivent être gelés.\
**C** : Ce serait aider à contourner la mesure.\
**D** : Ils restent la propriété de la personne.
:::

::: summary
- ONU, UE, OFAC, OFSI : on filtre toutes les listes utiles.
- **50 % ou plus, en cumulant** : bloqué, même hors liste. OFAC : propriété. UE et Royaume-Uni : propriété **ou contrôle**.
- **Bloquer** : intérêt d'une personne bloquée. **Rejeter** : opération interdite sans intérêt bloqué. Rapport : **10 jours ouvrés**.
- Fonds bloqués : toujours sa propriété, sans accès. Licences générales et spécifiques.
- Conservation OFAC : **10 ans**.
:::
