# Partie 4 : Lire les comptes d'une entreprise {.part}

::: part-intro
Voici la partie que les informaticiens redoutent, et celle qu'ils finissent souvent par préférer. Car la comptabilité est un **système d'information** : un journal en ajout seul, des contraintes d'intégrité, des vues calculées. Inventé il y a plus de cinq cents ans, et toujours en production. Les Ateliers Merisier nous ouvrent leurs livres. Nous allons les lire en entier.
:::

## Un journal de transactions vieux de cinq siècles

Idriss Vautrin pose un gros classeur sur votre bureau. « Les comptes de Merisier. Tu vas voir, c'est du code. » Il ne croit pas si bien dire.

### Une seule contrainte d'intégrité

Tout ce qu'une entreprise **possède** a été payé par quelqu'un : soit par des prêteurs, soit par des propriétaires.

$$ \text{Actifs} = \text{Dettes} + \text{Capitaux propres} $$

*Assets = Liabilities + Equity*. Cette équation est vraie à **chaque instant**. C'est la contrainte `CHECK` de la comptabilité.

- **Actif** (*asset*) : une ressource contrôlée, qui doit apporter un avantage futur. L'argent, les stocks, l'usine, un brevet, l'argent que les clients nous doivent.
- **Dette** ou passif (*liability*) : une obligation de payer ou de rendre un service.
- **Capitaux propres** (*equity*) : ce qui reste pour les propriétaires. Toujours une **différence**.

Pour que l'égalité tienne, chaque événement touche **au moins deux** comptes. C'est la **partie double** (*double entry*). Une transaction est atomique : tout passe, ou rien.

```python
comptes = {"trésorerie": 0, "stocks": 0, "usine": 0, "dettes": 0, "capitaux propres": 0}
def enregistrer(libelle, **effets):
    for compte, montant in effets.items():
        comptes[compte.replace("_", " ")] += montant
    actifs = comptes["trésorerie"] + comptes["stocks"] + comptes["usine"]
    assert actifs == comptes["dettes"] + comptes["capitaux propres"], libelle
    print(f"{libelle:<32} actifs = {actifs:>3}")

enregistrer("les fondateurs apportent 50", trésorerie=50, capitaux_propres=50)
enregistrer("la banque prête 30", trésorerie=30, dettes=30)
enregistrer("achat d'une machine à 40", trésorerie=-40, usine=40)
enregistrer("achat de pièces à 20", trésorerie=-20, stocks=20)
enregistrer("vente à 35 de pièces à 20", trésorerie=35, stocks=-20, capitaux_propres=15)
print(comptes)
```

```text
les fondateurs apportent 50      actifs =  50
la banque prête 30               actifs =  80
achat d'une machine à 40         actifs =  80
achat de pièces à 20             actifs =  80
vente à 35 de pièces à 20        actifs =  95
{'trésorerie': 55, 'stocks': 0, 'usine': 40, 'dettes': 30, 'capitaux propres': 65}
```

Prenez le temps de relire la dernière ligne. La vente fait entrer 35 et sortir 20 de stock. L'écart, 15, enrichit les propriétaires : c'est un **bénéfice**. Le bénéfice n'est pas de l'argent dans un coffre ; c'est une **augmentation des capitaux propres**.

### Les vues : quatre états financiers

Personne ne lit un journal d'un million de lignes. On en tire des vues.

| État | Anglais | Question | Durée |
|------|---------|----------|-------|
| **Bilan** | *balance sheet* | que possède-t-on, que doit-on ? | une **photo**, à une date |
| **Compte de résultat** | *income statement* | a-t-on gagné de l'argent ? | un **film**, sur une période |
| **Tableau des flux de trésorerie** | *cash flow statement* | où est passé l'argent ? | un film |
| **Variation des capitaux propres** | *statement of changes in equity* | comment la part des propriétaires a-t-elle bougé ? | un film |

Le bilan est l'état de la base à minuit, le 31 décembre. Les trois autres expliquent comment on est passé d'un minuit à l'autre.

### Le cœur du sujet : quand enregistrer ?

En décembre, Merisier livre des vélos pour 100 000 euros, payables en février. Quand compter la vente ?

- **Comptabilité de caisse** (*cash basis*) : en février, à l'encaissement.
- **Comptabilité d'engagement** (*accrual basis*) : en décembre, à la **livraison**.

Les entreprises utilisent la seconde. Elle raconte mieux l'activité, mais elle crée un décalage entre le bénéfice et l'argent. Ce décalage a un nom : les **ajustements d'engagement** (*accruals*). Il a quatre visages :

| Situation | On a… | Au bilan |
|-----------|-------|----------|
| gagné, pas encore encaissé | livré à crédit | un actif : **créance client** (*receivable*) |
| encaissé, pas encore gagné | reçu un acompte | une dette : **produit constaté d'avance** (*deferred revenue*) |
| consommé, pas encore payé | des salaires à verser | une dette : **charge à payer** (*accrued expense*) |
| payé, pas encore consommé | une assurance d'un an | un actif : **charge constatée d'avance** (*prepaid expense*) |

::: warning
L'acompte est le piège favori. Un client verse 1 000 euros pour un vélo à livrer au printemps. L'argent est là, mais Merisier **doit** un vélo. Ce n'est pas une vente : c'est une dette.
:::

### Le métier de l'analyste, en six étapes

Voici le cadre officiel. Il ressemble à un projet informatique, avec un cahier des charges et un suivi.

1. **Définir le but** : pour qui, quelle question, quelle échéance ?
2. **Collecter** : comptes, secteur, économie, entretiens.
3. **Traiter** : ajuster, calculer des ratios, tracer.
4. **Analyser et interpréter** : que disent ces chiffres ?
5. **Conclure et communiquer** : une recommandation.
6. **Assurer le suivi** : recommencer quand l'information change.

À quoi cela sert-il ? À décider d'acheter une action, de prêter, de racheter une entreprise, de noter une dette.

### Où trouver l'information

- Les **notes** (*notes* ou *footnotes*) : les méthodes choisies, les estimations, les détails. Idriss commence toujours par là. C'est la documentation technique.
- Le **commentaire de la direction** (*management commentary*, ou MD&A) : l'histoire vue par ceux qui l'ont faite. Utile, et jamais neutre.
- Les **documents réglementaires**, comme les formulaires 10-K (annuel) et 10-Q (trimestriel) aux États-Unis.
- Les communiqués, les conférences de résultats, les données du secteur, les concurrents, les fournisseurs.

**Le rapport d'audit.** Un cabinet indépendant dit si les comptes sont **sincères**. Quatre réponses possibles :

| Opinion | Signifie |
|---------|----------|
| **sans réserve** (*unqualified*) | présentation sincère : la bonne |
| **avec réserve** (*qualified*) | sincère, **sauf** sur un point |
| **défavorable** (*adverse*) | pas sincère |
| **impossibilité** (*disclaimer*) | l'auditeur n'a pas pu se prononcer |

Il cite aussi les **questions clés de l'audit** (*key audit matters*) : les zones les plus délicates. Il apporte une assurance **raisonnable**, jamais absolue. Comme une suite de tests : elle montre la présence de bogues, pas leur absence.

### Deux dialectes

- Les **IFRS**, écrites par l'IASB, utilisées dans la plupart des pays. Plutôt des **principes**.
- Les **US GAAP**, écrites par le FASB, aux États-Unis. Plutôt des **règles** détaillées.

Elles se ressemblent beaucoup. Quand elles diffèrent, comparer deux entreprises demande un ajustement. **À l'examen, sauf indication contraire, on suppose les IFRS.** Les différences à connaître seront signalées au fil des chapitres et réunies dans l'annexe A.

Les normes évoluent. IFRS 18, par exemple, s'applique aux exercices ouverts à partir de 2027 et redessine le compte de résultat. Un bon analyste lit les notes de version.

### À l'examen

::: exam-question
**Question 1.** Une entreprise encaisse en novembre un abonnement annuel qui commence en janvier. Que montre son bilan au 31 décembre ?

**A.** Une dette, pour le service encore à rendre\
**B.** Une créance sur le client\
**C.** Un produit, puisque l'argent est encaissé
:::

::: exam-question
**Question 2.** Une entreprise achète une machine de 100 en payant 30 comptant et en empruntant le reste. Quel est l'effet immédiat ?

**A.** Les actifs augmentent de 100, les capitaux propres de 30.\
**B.** Les actifs ne changent pas.\
**C.** Les actifs et les dettes augmentent de 70.
:::

::: exam-question
**Question 3.** Un auditeur estime que les comptes ne présentent pas une image sincère de l'entreprise. Quelle opinion rend-il ?

**A.** Une opinion avec réserve\
**B.** Une opinion défavorable\
**C.** Une impossibilité d'exprimer une opinion
:::

::: exam-answer
**Question 1, réponse A** *(C1)*. C'est un produit constaté d'avance.

**B** : Le client a déjà payé : il ne doit rien.\
**C** : La vente se constate quand le service est rendu.
:::

::: exam-answer
**Question 2, réponse C** *(C1)*. La machine ajoute 100, la trésorerie retire 30, la dette ajoute 70.

**A** : Payer avec sa trésorerie n'enrichit pas les propriétaires.\
**B** : Ce serait vrai si tout avait été payé comptant.
:::

::: exam-answer
**Question 3, réponse B** *(C1)*. C'est la plus sévère : les comptes ne respectent pas les normes dans leur ensemble.

**A** : Elle vise un point limité, dans des comptes par ailleurs sincères.\
**C** : Elle signifie que l'auditeur n'a pas pu réunir assez d'éléments.
:::

::: summary
- **Actifs = Dettes + Capitaux propres**, toujours. Chaque écriture touche au moins deux comptes.
- Bilan : une photo. Résultat, flux, capitaux propres : des films.
- Comptabilité d'**engagement** : la vente compte à la livraison, pas au paiement. Un acompte est une **dette**.
- Six étapes : but, collecte, traitement, analyse, conclusion, suivi.
- Audit : sans réserve, avec réserve, défavorable, impossibilité. Assurance **raisonnable**.
- IFRS par défaut à l'examen.
:::
