## Peut-on croire ces chiffres ?

Vous achetez une voiture d'occasion. L'annonce dit : « entretien régulier, aucune panne ». C'est peut-être vrai. Le vendeur a peut-être aussi oublié de mentionner la boîte de vitesses. Avant de payer, vous regardez le carnet d'entretien et vous posez des questions.

Un dirigeant qui publie ses comptes est dans la position du vendeur. Il choisit les méthodes, les estimations et la présentation. La plupart sont honnêtes. Mais nous avons rencontré dans les derniers chapitres assez de choix possibles pour savoir qu'un bénéfice peut être arrangé sans enfreindre la moindre règle. Ce chapitre explique comment juger la fiabilité des comptes, et quels signes surveiller.

### Deux questions différentes

Il faut d'abord séparer deux choses.

La première est : **l'information est-elle fidèle ?** Les comptes décrivent-ils la réalité complètement, sans la déformer ? On parle de **qualité du reporting** (*reporting quality*).

La seconde est : **le bénéfice est-il bon ?** Vient-il de l'activité normale, se répétera-t-il, est-il accompagné d'argent, suffit-il à récompenser les investisseurs ? On parle de **qualité des résultats** (*earnings quality*).

Une entreprise peut annoncer très honnêtement qu'elle va mal : le reporting est bon, les résultats sont mauvais. L'inverse n'existe pas vraiment : si l'information n'est pas fiable, on ne peut **rien conclure** sur les résultats. La première question passe donc toujours avant la seconde.

### Du meilleur au pire

Entre l'honnêteté parfaite et la fraude, il y a des étapes intermédiaires. Le programme en retient six.

1. Les comptes respectent les normes, sont utiles, et les résultats sont **durables**.
2. Ils respectent les normes et sont utiles, mais les résultats sont **peu durables**, par exemple parce qu'ils viennent de la vente d'un immeuble.
3. Ils respectent les normes, mais les choix sont tous orientés dans le même sens : ils sont **biaisés**.
4. Ils respectent les normes, mais les dirigeants prennent des décisions dans le but d'atteindre un chiffre, comme repousser des dépenses de recherche. On parle de **gestion des résultats** (*earnings management*).
5. Ils **ne respectent pas** les normes.
6. Ils décrivent des opérations qui n'ont pas existé : ils sont **fictifs**.

Un biais peut aller dans deux sens. Des choix **agressifs** (*aggressive*) gonflent le bénéfice d'aujourd'hui, aux dépens de demain. Des choix **prudents** (*conservative*) font l'inverse.

::: question
Être prudent est une qualité, non ?
:::

Pas en comptabilité. Une entreprise qui déprécie trop ses stocks et constitue des provisions trop fortes cette année aura moins de charges l'an prochain. Son bénéfice bondira et l'on croira à un redressement. Le but est d'être **neutre**, ni optimiste ni pessimiste.

### Pourquoi quelqu'un trafique-t-il ses comptes ?

En étudiant les fraudes, on y retrouve presque toujours trois ingrédients réunis. On les appelle le **triangle de la fraude**.

- Une **pression**. Un bonus dépend du bénéfice, ou un prêt doit être remboursé immédiatement si un certain ratio n'est pas respecté.
- Une **occasion**. Personne ne contrôle vraiment, le conseil d'administration fait confiance, la règle est vague.
- Une **justification**. « C'est temporaire, nous rattraperons au prochain trimestre. »

Des garde-fous existent : les autorités de marché, les auditeurs, les prêteurs. Aucun n'est parfait. L'autorité ne peut pas tout examiner. L'auditeur travaille sur des échantillons, et il est **payé par l'entreprise** qu'il contrôle.

### Les moyens les plus utilisés

Vous les connaissez déjà presque tous. Les voici réunis, avec le chapitre où chacun a été expliqué.

| Où | Pour gonfler le bénéfice ou le flux d'exploitation | Chapitre |
|--------|--------------------------|:---:|
| Ventes | compter la vente trop tôt | 27 |
| Dépenses | les immobiliser au lieu de les passer en charge | 27 |
| Stocks | oublier de les déprécier | 32 |
| Machines | allonger leur durée de vie, gonfler leur valeur résiduelle | 33 |
| Goodwill | retarder la dépréciation | 29 |
| Impôts | réduire la provision sur les impôts différés actifs | 35 |
| Flux | payer plus tard, vendre ses créances, reclasser les intérêts | 31 |

Trois autres méritent une explication.

*Remplir les entrepôts des revendeurs* (*channel stuffing*). En décembre, l'entreprise pousse ses distributeurs à commander bien plus que nécessaire, contre une remise. Les ventes de l'année sont excellentes. Celles de janvier seront désastreuses. Une variante, le *bill-and-hold*, consiste à facturer des produits qui restent dans son propre entrepôt.

*Sous-estimer les mauvais payeurs.* Toute entreprise doit estimer la part de ses créances qui ne sera jamais payée et la compter en charge. En étant optimiste, elle augmente son bénéfice.

*Vider une réserve cachée.* L'entreprise a constitué, une bonne année, une provision trop grande. Une mauvaise année, elle annonce que le risque a disparu et la reprend. Le bénéfice paraît régulier alors que l'activité ne l'est pas.

### Les bénéfices « ajustés »

Les entreprises publient souvent, en plus des chiffres officiels, des mesures de leur invention : « EBITDA ajusté », « bénéfice sous-jacent ». On les appelle des mesures **non-GAAP**, car aucune norme ne les définit. Elles peuvent être utiles, par exemple pour retirer l'effet d'un incendie. Elles peuvent aussi servir à faire oublier des dépenses gênantes.

Quand elle publie une telle mesure, l'entreprise doit en général montrer comment on passe du chiffre officiel au chiffre ajusté. Lisez ce passage, et demandez-vous : ne retire-t-on que des charges, jamais des produits ? Les charges dites exceptionnelles reviennent-elles chaque année ?

### Des signaux d'alerte

Un informaticien ne surveille pas un serveur en lisant tous ses journaux. Il écrit quelques règles qui se déclenchent quand un chiffre sort de l'ordinaire. On peut faire la même chose avec des comptes.

```python
alertes = {
    "créances plus vite que les ventes": lambda e: e["creances"] > e["ventes"],
    "stocks plus vite que les ventes": lambda e: e["stocks"] > e["ventes"],
    "CFO inférieur au résultat net": lambda e: e["cfo"] < e["net"],
    "amortissement moins lourd que le secteur": lambda e: e["amort"] < e["amort_secteur"],
}
merisier = {"ventes": 11.1, "creances": 13.6, "stocks": 15.4, "cfo": 21, "net": 15, "amort": 11.9, "amort_secteur": 12.5}
for nom, regle in alertes.items():
    print("ALERTE" if regle(merisier) else "  ok  ", nom)
```

```text
ALERTE créances plus vite que les ventes
ALERTE stocks plus vite que les ventes
  ok   CFO inférieur au résultat net
ALERTE amortissement moins lourd que le secteur
```

(Les ventes, créances et stocks sont des croissances en pourcentage. L'amortissement est exprimé en pourcentage de la valeur des machines au début de l'année. Le chiffre du secteur est inventé pour l'exemple.)

Trois alertes se déclenchent. Est-ce une preuve que Merisier triche ? Non. Une alerte dit seulement où poser une question. L'analyste appelle donc l'entreprise.

*Pourquoi les créances ont-elles augmenté de 13,6 % quand les ventes n'augmentaient que de 11,1 % ?* Une ville a commandé une flotte de vélos livrée fin décembre et payée en janvier. Il demande à voir le virement, et il l'obtient. *Pourquoi les stocks ?* Ce sont les pièces du vélo cargo, nous l'avons vu au chapitre 32. *Pourquoi un amortissement plus léger que chez les concurrents ?* Les machines sont récentes et conçues pour durer plus longtemps. Il note ces réponses, pour vérifier l'an prochain qu'elles étaient vraies.

D'autres signes méritent la même attention :

- un bénéfice qui dépasse le flux d'exploitation, année après année ;
- un bond des ventes au dernier trimestre, dans un métier sans saison ;
- des marges qui s'améliorent pendant que tous les concurrents souffrent ;
- des ventes entre sociétés d'un même groupe ;
- un changement de méthode, d'auditeur ou de directeur financier sans explication claire ;
- des rachats d'entreprises si nombreux que l'on ne peut plus comparer deux années.

### À l'examen

::: exam-question
**Question 1.** Une entreprise surestime cette année ses dépréciations et ses provisions. Quel est l'effet probable l'an prochain ?

**A.** Un bénéfice gonflé\
**B.** Aucun effet, car ces charges ne coûtent pas d'argent\
**C.** Un bénéfice réduit
:::

::: exam-question
**Question 2.** Un dirigeant touchera un bonus si le bénéfice atteint 2 euros par action. Quel élément du triangle de la fraude est décrit ?

**A.** L'occasion\
**B.** La justification\
**C.** La pression
:::

::: exam-question
**Question 3.** Quel constat inquiète le plus sur la qualité du chiffre d'affaires ?

**A.** Un flux d'exploitation supérieur au résultat net\
**B.** Des créances clients qui croissent bien plus vite que les ventes\
**C.** Une politique d'amortissement plus rapide que le secteur
:::

::: exam-answer
**Question 1, réponse A** *(C10)*. Les charges ont été avancées, et les provisions pourront être reprises.

**B** : Elles déplacent le bénéfice d'une année à l'autre, même sans argent.\
**C** : Il est réduit cette année, pas la suivante.
:::

::: exam-answer
**Question 2, réponse C** *(C10)*. C'est une incitation à atteindre un chiffre.

**A** : Elle viendrait d'un contrôle faible.\
**B** : Elle est le discours que l'on se tient pour excuser l'acte.
:::

::: exam-answer
**Question 3, réponse B** *(C10)*. Les ventes constatées ne se transforment pas en argent.

**A** : C'est plutôt un signe rassurant.\
**C** : Elle est prudente, et ne concerne pas les ventes.
:::

Nous pouvons maintenant nous fier à peu près aux chiffres de Merisier. Il est temps de les faire parler tous ensemble, et de comprendre d'où vient sa rentabilité.

::: summary
- Qualité du **reporting** : l'information est-elle fidèle ? Qualité des **résultats** : le bénéfice est-il durable ? La première question passe avant la seconde.
- **Agressif** : gonfle aujourd'hui. **Prudent** : gonfle demain. Le but est la neutralité.
- Fraude : **pression**, **occasion**, **justification**.
- Mesures non-GAAP : lire le passage entre le chiffre officiel et le chiffre ajusté.
- Alertes : créances et stocks plus rapides que les ventes, flux d'exploitation sous le bénéfice, estimations différentes de celles du secteur. Une alerte est une question, pas une preuve.
:::
