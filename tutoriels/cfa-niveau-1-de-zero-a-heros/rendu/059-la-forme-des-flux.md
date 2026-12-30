## Les différentes formes d'obligations

Camille reçoit 60 euros par an, puis 1 000 euros d'un coup la cinquième année. Mettez-vous à la place de Merisier : cette dernière année, il faudra trouver 50 millions en une seule fois. Que faire si les banques ne prêtent plus à ce moment-là ?

Quelqu'un d'autre s'inquiète pour l'inflation : dans quinze ans, que pourra-t-on acheter avec 1 000 euros ? Un troisième voudrait prêter, mais aussi profiter du succès de l'entreprise. Chaque inquiétude a donné naissance à une forme particulière d'obligation. Ce chapitre en fait le tour, en partant à chaque fois du problème à résoudre.

### Comment rendre l'argent

L'obligation de Camille rend tout à la fin. On la dit ***bullet*** (« remboursement en une fois »).

Votre crédit immobilier, lui, fonctionne autrement. Chaque mois, vous payez des intérêts **et** vous rendez un peu du capital. À la fin, il ne reste rien à rembourser. Un tel prêt est **totalement amorti** (*fully amortizing*).

Prenons 1 000 euros empruntés à 5 % sur 5 ans, à rembourser par cinq paiements égaux. C'est une annuité, comme au chapitre 5. À la calculatrice : `PV` 1000, `I/Y` 5, `N` 5, `CPT` `PMT` donne **230,97 euros** par an. Voyons ce que contient chaque paiement.

```python
reste, taux, annees = 1000.0, 0.05, 5
paiement = reste * taux / (1 - (1 + taux) ** -annees)
print("an  paiement  intérêts  principal   reste")
for an in range(1, annees + 1):
    interets = reste * taux
    principal = paiement - interets
    reste -= principal
    print(f"{an}   {paiement:7.2f}   {interets:6.2f}    {principal:6.2f}  {abs(reste):7.2f}")
```

```text
an  paiement  intérêts  principal   reste
1    230.97    50.00    180.97   819.03
2    230.97    40.95    190.02   629.00
3    230.97    31.45    199.52   429.48
4    230.97    21.47    209.50   219.98
5    230.97    11.00    219.98     0.00
```

La première année, on doit 1 000 euros, donc 50 euros d'intérêts ; le reste du paiement rembourse le capital. L'année suivante, on doit moins, donc on paie moins d'intérêts et l'on rembourse davantage. Le paiement total ne change pas.

Est-ce mieux pour le prêteur ? D'un côté, oui : il récupère son argent peu à peu, donc il perd moins si l'emprunteur fait faillite en cours de route. C'est moins de **risque de crédit**. D'un autre côté, il doit replacer ces sommes plus tôt, peut-être à un taux plus faible. C'est plus de **risque de réinvestissement**.

Entre ces deux extrêmes, on trouve d'autres possibilités. Un prêt **partiellement amorti** rembourse une partie en route et garde un gros paiement pour la fin, appelé *balloon*. Avec un **fonds d'amortissement** (*sinking fund*), l'emprunteur rachète chaque année une partie des obligations selon un calendrier, souvent par tirage au sort. Enfin, avec une **cascade** (*waterfall*), l'argent remboursé va d'abord à un groupe de prêteurs, puis au suivant ; nous la verrons au chapitre 69.

### Des coupons qui s'adaptent

**Et si les taux montent ?** Le coupon de 6 % de Camille paraîtra faible. Pour l'éviter, le coupon peut suivre le marché. Une **obligation à taux variable** (*floating-rate note*, FRN) verse un **taux de référence du marché** (*market reference rate*, MRR), augmenté d'une marge fixe. Si le MRR est de 3 % et la marge de 1,5 %, le coupon annuel est de 4,5 %. Il est recalculé à chaque période, par exemple tous les trimestres.

**Et si l'inflation s'envole ?** Une obligation **indexée** (*index-linked bond*, ou *linker*) suit les prix. Dans la forme la plus répandue, c'est le **nominal** qui augmente. Nominal de 1 000, coupon de 2 %, inflation de 5 % : le nominal passe à 1 050 et le coupon à 2 % × 1 050 = **21 euros**. L'inflation est donc compensée sur les coupons et sur le remboursement final. Il existe une autre forme où seul le coupon augmente.

**Et si l'emprunteur devient plus fragile ?** Le contrat peut prévoir une hausse du coupon si sa note de crédit baisse (*credit-linked*). Plus simplement, un coupon **progressif** (*step-up*) augmente à des dates fixées d'avance.

**Et si l'emprunteur n'a pas encore d'argent ?** Avec un coupon **différé** (*deferred coupon*), il ne paie rien les premières années, puis davantage ensuite. Avec un coupon **en nature** (*payment-in-kind*, PIK), il paie avec des obligations supplémentaires au lieu d'argent. Méfiance dans ce cas : un emprunteur qui n'a pas de quoi payer ses intérêts n'est pas rassurant.

**Et si l'on veut encourager un comportement ?** Une obligation **verte** (*green bond*) finance des projets utiles à l'environnement. D'autres sont liées à un objectif de développement durable : si l'emprunteur ne l'atteint pas, son coupon augmente.

### Le droit de changer d'avis

Certaines obligations donnent à l'une des deux parties le droit de modifier le déroulement prévu. Pour les comprendre, il suffit de se demander **qui a ce droit, et quand il s'en servira**.

**L'émetteur peut rembourser plus tôt.** L'obligation est **rachetable** (*callable*). Merisier a emprunté à 6 %. Trois ans plus tard, les taux tombent à 3 %. Elle rembourse tout de suite et réemprunte à 3 %. Pour Camille, c'est dommage : elle récupère son argent quand les placements rapportent peu. Comme ce droit la désavantage, elle demande un rendement plus élevé.

**Le prêteur peut se faire rembourser plus tôt.** L'obligation est **remboursable à la demande** (*putable*). Si les taux montent à 9 %, Camille rend son obligation, récupère 1 000 euros et les replace à 9 %. Ce droit lui profite, donc elle accepte un rendement plus faible.

En termes de valeur :

- valeur d'une *callable* = valeur de la même obligation sans ce droit **−** valeur du droit ;
- valeur d'une *putable* = valeur de la même obligation sans ce droit **+** valeur du droit.

### Prêter, et profiter du succès

Revenons à celui qui veut les deux. Une obligation **convertible** peut être échangée contre des actions, si son porteur le souhaite.

Une obligation de 1 000 euros peut être convertie au **prix de conversion** (*conversion price*) de 32 euros par action. Combien d'actions cela donne-t-il ? 1 000 ÷ 32 = **31,25 actions**. C'est le **ratio de conversion** (*conversion ratio*).

Faut-il convertir ? On compare. Si l'action vaut 24 euros, on obtiendrait 31,25 × 24 = **750 euros** : c'est la **valeur de conversion**. On garde l'obligation. Si l'action monte à 40 euros, on obtient 31,25 × 40 = **1 250 euros**. La conversion devient intéressante.

Le porteur a donc la sécurité d'un prêt et une chance de profiter d'une hausse. Il le paie par un coupon plus faible.

Deux cousins existent. Le **bon de souscription** (*warrant*) est le droit d'acheter des actions, donné avec l'obligation mais que l'on peut vendre séparément. La **convertible contingente** (*contingent convertible*, ou *CoCo*) est émise surtout par des banques. Elle se transforme en actions **automatiquement**, quand la banque va mal. Personne ne demande l'avis du porteur, et c'est lui qui absorbe la perte.

### Dans quel pays, avec quels impôts ?

Merisier, une entreprise française, cherche des prêteurs. Elle peut emprunter en euros auprès d'investisseurs français : c'est une obligation **nationale** (*domestic*).

Elle peut aussi aller chercher les épargnants américains chez eux. Elle emprunte alors en dollars, aux États-Unis, et suit les règles américaines. Pour ces épargnants, c'est une obligation **étrangère** (*foreign*).

Elle peut enfin emprunter des dollars à Londres, à des investisseurs du monde entier. L'opération échappe en grande partie aux règles américaines, puisqu'elle n'a pas lieu aux États-Unis. C'est une **euro-obligation** (*eurobond*) : une obligation émise en dehors du pays dont elle utilise la monnaie. Elle demande en général moins de formalités.

Pour les distinguer, comparez toujours trois pays : celui de l'emprunteur, celui de la monnaie et celui de la vente.

::: warning
Le mot *eurobond* n'a aucun rapport avec l'euro. Il est plus ancien que la monnaie européenne.
:::

Du côté des impôts, les coupons sont en général imposés comme un revenu, et les gains à la revente parfois moins. Un zéro-coupon pose une question amusante : on n'encaisse rien pendant des années, mais certains États imposent quand même chaque année les intérêts qui s'accumulent. C'est la règle de la **décote d'émission** (*original issue discount*). À l'inverse, certaines obligations de villes américaines ne sont pas imposées.

### À l'examen

::: exam-question
**Question 1.** Quand un émetteur rachète-t-il ses obligations *callable* ?

**A.** Quand les taux ont baissé\
**B.** Quand son action a fortement monté\
**C.** Quand les taux ont monté
:::

::: exam-question
**Question 2.** Une obligation à capital indexé a un nominal de 1 000 et un coupon annuel de 3 %. L'inflation de l'année est de 4 %. Quel coupon verse-t-elle ?

**A.** 31,20\
**B.** 70,00\
**C.** 30,00
:::

::: exam-question
**Question 3.** Une convertible de 1 000 euros a un prix de conversion de 50 euros. L'action cote 58. Quelle est sa valeur de conversion ?

**A.** 1 000\
**B.** 1 160\
**C.** 862
:::

::: exam-question
**Question 4.** Par rapport à une obligation *bullet* identique, une obligation totalement amortie présente…

**A.** plus de risque de crédit et plus de risque de réinvestissement\
**B.** plus de risque de crédit et moins de risque de réinvestissement\
**C.** moins de risque de crédit et plus de risque de réinvestissement
:::

::: exam-answer
**Question 1, réponse A** *(O2)*. L'émetteur peut alors emprunter à nouveau, à un taux plus bas.

**B** : Cela concerne les porteurs d'obligations convertibles.\
**C** : Son ancien emprunt est alors avantageux : il le garde.
:::

::: exam-answer
**Question 2, réponse A** *(O2)*. L'inflation augmente le nominal, et le coupon se calcule sur ce nouveau montant : 1 000 × 1,04 × 3 %.

**B** : On ajoute l'inflation au principal, pas au taux.\
**C** : Le principal n'aurait pas été ajusté.
:::

::: exam-answer
**Question 3, réponse B** *(O2)*. L'obligation donne droit à 1 000 ÷ 50 = 20 actions, qui valent chacune 58.

**A** : C'est la valeur nominale, pas la valeur des actions reçues.\
**C** : Le rapport entre les deux prix est inversé.
:::

::: exam-answer
**Question 4, réponse C** *(O2)*. Le capital revient plus tôt. On risque donc moins de ne pas être remboursé, mais il faut replacer l'argent plus souvent.

**A** : Seul le second augmente.\
**B** : Le capital exposé diminue avec le temps.
:::

::: summary
- *Bullet* : tout à la fin. **Amortie** : un peu à chaque paiement ; moins de risque de crédit, plus de réinvestissement. *Balloon* : gros solde final. *Sinking fund* : rachats programmés.
- Taux variable = MRR + marge. Capital indexé : le **nominal** suit l'inflation, le coupon aussi par conséquent.
- *Callable* : l'émetteur s'en sert quand les taux **baissent** ; rendement plus élevé. *Putable* : le porteur s'en sert quand ils **montent** ; rendement plus faible.
- Convertible : ratio = nominal ÷ prix de conversion. Valeur de conversion = ratio × cours de l'action.
- *CoCo* : conversion automatique quand la banque va mal.
- *Eurobond* : émise hors du pays de sa monnaie.
:::
