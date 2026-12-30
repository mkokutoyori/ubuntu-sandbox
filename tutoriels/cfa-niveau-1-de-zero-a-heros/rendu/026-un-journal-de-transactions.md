# Partie 4 : Lire les comptes d'une entreprise {.part}

::: part-intro
Depuis le début, nous disons que l'action Merisier vaut 24 euros, et que l'entreprise gagne 15 millions d'euros par an. D'où sort ce nombre ? Peut-on s'y fier ? Pour le savoir, il faut ouvrir les comptes. Cette partie ne suppose aucune connaissance en comptabilité. Nous partirons d'une boîte vide, nous y ferons entrer de l'argent, et nous finirons par lire les comptes complets d'une entreprise de 200 millions d'euros de ventes. C'est la partie la plus longue du livre avec celle des obligations, parce que tout le reste s'appuie dessus. Elle représente 11 à 14 % de l'examen.
:::

## Comment une entreprise tient ses comptes

Une amie vous propose d'acheter la moitié de son atelier de réparation de vélos. Elle vous dit : « J'ai 40 000 euros sur le compte, l'affaire marche bien. » Est-ce suffisant pour vous décider ?

Non, bien sûr. Vous aimeriez savoir ce qu'elle possède d'autre, ce qu'elle doit à la banque, et si ces 40 000 euros viennent de ses clients ou d'un prêt reçu la veille. La comptabilité répond à ces trois questions. Ce chapitre montre comment, en construisant les comptes d'une petite entreprise ligne par ligne.

### Tout ce que l'on possède a été payé par quelqu'un

Deux amis créent une entreprise et y mettent 50 000 euros de leur poche. La banque en prête 30 000. L'entreprise possède maintenant 80 000 euros. D'où viennent-ils ? 50 000 de ses propriétaires, 30 000 d'un prêteur. Il n'y a pas d'autre possibilité : tout ce qu'elle possède a été financé soit par quelqu'un à qui elle doit le rendre, soit par ses propriétaires.

Donnons un nom à chacun de ces trois éléments.

- Un **actif** (*asset*) est une chose que l'entreprise contrôle et qui lui sera utile : de l'argent, des machines, des vélos à vendre, mais aussi l'argent que ses clients lui doivent.
- Une **dette** (*liability*) est une obligation envers quelqu'un : rembourser la banque, payer un fournisseur, livrer un vélo déjà payé.
- Les **capitaux propres** (*equity*) sont ce qui revient aux propriétaires. On les obtient par différence : tout ce que l'on possède, moins tout ce que l'on doit.

On peut donc toujours écrire :

$$ \text{Actifs} = \text{Dettes} + \text{Capitaux propres} $$

Ici, 80 000 = 30 000 + 50 000. Cette égalité reste vraie après chaque opération, sans exception. Si elle est fausse, c'est que l'on s'est trompé.

### Chaque opération change au moins deux choses

L'entreprise achète une machine à 40 000 euros. Elle a une machine de plus, et 40 000 euros de moins sur son compte. Elle ne possède ni plus ni moins qu'avant : un actif en a remplacé un autre. L'égalité tient toujours.

Pour que l'égalité tienne, chaque opération doit être notée à **au moins deux endroits**. Cette règle, vieille de plus de cinq siècles, s'appelle la **partie double** (*double entry*). Si vous connaissez les bases de données, c'est une transaction : ou bien toutes les écritures passent, ou bien aucune.

Suivons cinq opérations (les montants sont en milliers d'euros). Le programme refuse d'avancer si l'égalité est rompue.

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

Les deux premières opérations font entrer de l'argent. Les deux suivantes ne changent pas le total : l'argent s'est transformé en machine et en pièces.

La cinquième est la plus importante du chapitre. L'entreprise vend pour 35 des pièces qui lui avaient coûté 20. Elle reçoit 35 en argent et perd 20 de stock. Elle possède donc 15 de plus. À qui reviennent ces 15 ? Pas à la banque, à qui l'on doit toujours 30. Ils reviennent aux propriétaires. Les capitaux propres augmentent de 15.

::: remember
Un **bénéfice** est une augmentation de ce qui revient aux propriétaires, obtenue par l'activité. Ce n'est pas la même chose que de l'argent sur un compte. Une bonne partie de cette partie du livre consiste à comprendre cette différence.
:::

### Quatre documents pour résumer l'année

Merisier effectue des milliers d'opérations par jour. Personne ne peut en lire la liste. Une fois par an au moins, on en tire donc quatre résumés, appelés **états financiers**.

Le **bilan** (*balance sheet*) donne la liste de ce que l'entreprise possède et doit, à une date précise, par exemple le 31 décembre à minuit. C'est une photo.

Le **compte de résultat** (*income statement*) raconte comment elle a gagné ou perdu de l'argent pendant l'année. Il couvre une période : c'est un film. Il explique pourquoi les capitaux propres ont changé grâce à l'activité.

Le **tableau des flux de trésorerie** (*cash flow statement*) explique pourquoi l'argent sur les comptes a augmenté ou baissé pendant la même période.

La **variation des capitaux propres** (*statement of changes in equity*) montre ce qui a fait bouger la part des propriétaires : le bénéfice, mais aussi les dividendes qu'on leur a versés et les actions émises.

Les trois films relient donc la photo de l'année dernière à celle de cette année. Nous consacrerons un ou plusieurs chapitres à chacun.

### Quand compter une vente ?

En décembre, Merisier livre des vélos pour 100 000 euros. Le client paiera en février. La vente appartient-elle à cette année ou à l'année prochaine ?

On pourrait répondre : « à l'année du paiement ». C'est la **comptabilité de caisse** (*cash basis*). Elle est simple, mais trompeuse. L'atelier a travaillé en décembre, et ses comptes de décembre ne montreraient que des dépenses. Ceux de février montreraient une recette tombée du ciel.

Les entreprises comptent donc la vente au moment où elle est **réalisée**, ici à la livraison, même si le paiement vient plus tard. C'est la **comptabilité d'engagement** (*accrual basis*). Elle décrit mieux l'activité. Mais elle a une conséquence : le bénéfice de l'année et l'argent encaissé dans l'année ne sont plus égaux.

Où va la différence ? Elle doit être notée quelque part, puisque l'égalité doit tenir. Ces écritures s'appellent des **ajustements d'engagement** (*accruals*). Il en existe quatre sortes, que l'on comprend mieux avec un exemple pour chacune.

1. **Merisier a livré, le client n'a pas encore payé.** Le client lui doit 100 000 euros. C'est un actif, appelé **créance client** (*receivable*).
2. **Le client a payé, Merisier n'a pas encore livré.** Une cliente verse 1 000 euros en décembre pour un vélo à livrer au printemps. L'argent est là, mais Merisier lui doit un vélo. C'est une **dette**, appelée **produit constaté d'avance** (*deferred revenue*).
3. **Merisier a consommé, mais n'a pas encore payé.** Les heures de décembre des salariés seront payées début janvier. C'est une dette, appelée **charge à payer** (*accrued expense*).
4. **Merisier a payé, mais n'a pas encore consommé.** Elle règle le 1ᵉʳ décembre une année entière d'assurance. Au 31 décembre, il lui reste onze mois de protection. C'est un actif, appelé **charge constatée d'avance** (*prepaid expense*).

::: error
« Nous avons reçu 1 000 euros, donc nous avons gagné 1 000 euros. » C'est l'erreur la plus fréquente à l'examen. Tant que le vélo n'est pas livré, cet argent n'est pas gagné : si Merisier ne livre pas, elle devra le rendre.
:::

### Selon quelles règles ?

Pour comparer deux entreprises, il faut qu'elles comptent de la même façon. Il existe deux grands recueils de règles, appelés **normes comptables**.

Les **IFRS** sont écrites par un organisme international, l'IASB. Elles s'appliquent dans la plupart des pays, dont ceux d'Europe. Elles énoncent surtout des principes. Les **US GAAP** sont écrites par le FASB pour les entreprises américaines. Elles contiennent davantage de règles détaillées.

Les deux sont proches. Là où elles diffèrent, comparer une entreprise française et une entreprise américaine demande une correction. À l'examen, **on suppose les IFRS sauf indication contraire**. Je signalerai les différences importantes au fur et à mesure, et l'annexe A les rassemble.

Les règles évoluent. Une nouvelle norme, IFRS 18, s'applique par exemple aux années ouvertes à partir de 2027 et change la présentation du compte de résultat. Il faut donc toujours vérifier selon quelle version les comptes ont été établis.

### Qui vérifie, et où trouver les détails ?

L'entreprise écrit elle-même ses comptes. Comment savoir s'ils sont honnêtes ? Un cabinet indépendant les contrôle : c'est l'**audit**. À la fin, l'auditeur rend l'une de ces quatre opinions.

- **« Ces comptes sont sincères. »** C'est l'opinion **sans réserve** (*unqualified*), le cas normal.
- **« Ils sont sincères, sauf sur un point. »** Par exemple, l'entreprise refuse de baisser la valeur d'un vieux stock. L'auditeur précise lequel, et l'analyste peut corriger lui-même. C'est l'opinion **avec réserve** (*qualified*).
- **« Dans l'ensemble, ils ne sont pas sincères. »** On ne peut plus s'y fier. C'est l'opinion **défavorable** (*adverse*).
- **« Je ne peux pas me prononcer. »** Les documents manquent, ou l'entreprise n'a pas voulu les montrer. C'est l'**impossibilité** d'exprimer une opinion (*disclaimer of opinion*).

Lisez donc cette page avant toutes les autres. Dans les deux derniers cas, les calculs faits à partir de ces comptes n'auraient guère de sens.

L'auditeur signale aussi les sujets les plus délicats qu'il a examinés, les **questions clés de l'audit** (*key audit matters*). Il travaille sur des échantillons : il apporte une assurance **raisonnable**, jamais une certitude.

Les états financiers tiennent sur quelques pages, mais le rapport annuel en compte des centaines. Les **notes** (*footnotes*) expliquent les méthodes choisies et détaillent chaque ligne ; les analystes expérimentés commencent souvent par elles. Le **commentaire de la direction** (*management commentary*, ou MD&A aux États-Unis) raconte l'année du point de vue des dirigeants : instructif, mais pas neutre. Aux États-Unis, les entreprises cotées déposent aussi des formulaires officiels, le 10-K une fois par an et le 10-Q chaque trimestre. On complète avec les comptes des concurrents, les données du secteur et les entretiens.

### La démarche de l'analyste

Face à cette masse d'informations, il est facile de se noyer. Le programme de l'examen décrit une démarche en six étapes, qui relève du bon sens.

1. **Définir la question** : décide-t-on d'acheter une action, de prêter, de noter une dette ? Pour quand ?
2. **Rassembler** les données utiles.
3. **Les traiter** : corriger ce qui n'est pas comparable, calculer des ratios, tracer des courbes.
4. **Les interpréter** : que disent ces nombres ?
5. **Conclure et communiquer** une recommandation.
6. **Suivre** : recommencer quand de nouvelles informations arrivent.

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
**Question 1, réponse A** *(C1)*. L'argent est encaissé, mais le service reste à rendre. C'est un produit constaté d'avance, inscrit parmi les dettes.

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

Nous savons comment les comptes sont tenus. Ouvrons maintenant le premier film, celui qui explique comment Merisier a gagné ses 15 millions.

::: summary
- **Actifs = Dettes + Capitaux propres**, après chaque opération. Chaque opération touche au moins deux comptes.
- Un bénéfice augmente les capitaux propres ; ce n'est pas la même chose que de l'argent encaissé.
- **Bilan** : une photo à une date. **Résultat**, **flux de trésorerie**, **variation des capitaux propres** : des films sur une période.
- Comptabilité d'**engagement** : la vente compte à la livraison. Un acompte reçu est une **dette**.
- IFRS par défaut à l'examen ; US GAAP pour les entreprises américaines.
- Opinions d'audit : sans réserve, avec réserve, défavorable, impossibilité. Assurance **raisonnable**.
- Six étapes : question, collecte, traitement, interprétation, conclusion, suivi.
:::
