## D'où vient le gain ?

Le cours monte, et l'on touche un dividende. C'est tout ? Presque. Mais l'entreprise a plusieurs façons de rendre l'argent, et certaines ne rendent rien du tout, malgré les apparences.

### Le dividende en argent

Un **dividende ordinaire** est régulier. Un dividende **exceptionnel** (*special dividend*) ne promet pas de se répéter. Un dividende de **liquidation** rend le capital lui-même.

Quand Merisier verse 0,60 euro, son compte en banque baisse de 0,60 par action. Le cours aussi, à peu près. **Un dividende n'enrichit pas** : il déplace l'argent d'une poche à l'autre. Mais il envoie un message : couper un dividende inquiète plus que n'importe quel communiqué.

### Quatre dates

| Date | Anglais | Que se passe-t-il ? |
|------|---------|---------------------|
| **Annonce** | *declaration date* | l'entreprise s'engage |
| **Détachement** | *ex-dividend date* | **premier jour où l'acheteur n'aura pas** le dividende |
| **Enregistrement** | *record date* | la liste des bénéficiaires est arrêtée |
| **Paiement** | *payment date* | l'argent arrive |

L'ordre ne change jamais. Pour toucher le dividende, il faut acheter **avant** la date de détachement. Ce matin-là, le cours ouvre plus bas, du montant du dividende environ.

::: info
Le détachement tombe avant ou le même jour que l'enregistrement, selon la vitesse du règlement-livraison : un jour ouvré avant quand les échanges se règlent en deux jours, le **même** jour quand ils se règlent en un jour, comme aux États-Unis depuis 2024.
:::

### Ceux qui ne donnent rien

- **Dividende en actions** (*stock dividend*) : une action gratuite pour dix.
- **Division** (*stock split*) : une action devient deux.
- **Regroupement** (*reverse split*) : dix deviennent une.

La pizza ne change pas de taille. Prix × nombre est constant, votre part aussi. Division « 3 pour 1 » d'une action à 90 : trois actions à 30. L'EPS et le dividende par action sont divisés par trois, le PER ne bouge pas.

Alors, pourquoi ? Pour rendre le prix plus accessible ; ou, avec un regroupement, pour éviter d'être exclue de la bourse quand le cours est trop bas. Une division est vue comme un signe de confiance, un regroupement comme un signe de faiblesse.

### Le rachat d'actions

Au lieu de verser, l'entreprise **rachète** ses propres actions (*share repurchase*, *buyback*) et les annule. Les actionnaires restants ont une plus grosse part.

Une entreprise : résultat de 20 M€, 10 millions d'actions, cours de 30. EPS de 2,00. Elle rachète 1 million d'actions.

| Financement | Résultat | Actions | EPS |
|---|:---:|:---:|:---:|
| Trésorerie dormante (sans revenu) | 20,0 | 9 | **2,22** |
| Dette à 5 % après impôt | 20 − 1,5 | 9 | **2,06** |
| Dette à 8 % après impôt | 20 − 2,4 | 9 | **1,96** |

La règle : l'EPS monte si le coût **après impôt** de l'argent est inférieur au **rendement bénéficiaire** (*earnings yield*) E ÷ P = 2 ÷ 30 = 6,7 %.

::: warning
Un EPS qui monte n'est pas une valeur qui monte. Racheter des actions **trop chères** appauvrit ceux qui restent. Les entreprises rachètent souvent quand tout va bien, donc quand c'est cher.
:::

À montant égal, sans impôt, un rachat au prix du marché et un dividende laissent l'actionnaire aussi riche. Les différences : la fiscalité, la **souplesse** (un rachat n'engage pas pour l'an prochain), le **signal** (« nous jugeons notre action bon marché »), et l'absorption des actions données aux salariés.

Méthodes : achats en bourse au fil du temps (*open market*), offre à prix fixé (*tender offer*), enchère, ou négociation directe avec un gros actionnaire.

### Prix et rendement total

- **Rendement en prix** (*price return*) = (P~1~ − P~0~) ÷ P~0~.
- **Rendement total** (*total return*) = (P~1~ − P~0~ + D) ÷ P~0~.

Merisier passait de 21 à 24 en versant 0,60 : prix **14,3 %**, total **17,1 %**.

Sur la durée, le réinvestissement des dividendes fait l'essentiel. Une action à 100 dont le cours monte de 4 % par an, avec un rendement du dividende de 3 % :

```python
prix, total = 100.0, 100.0
for an in range(1, 41):
    prix *= 1.04
    total *= 1.04 + 0.03
    if an in (10, 20, 40):
        print(f"{an} ans : cours seul {prix:6.0f} | dividendes réinvestis {total:6.0f}")
```

```text
10 ans : cours seul    148 | dividendes réinvestis    197
20 ans : cours seul    219 | dividendes réinvestis    387
40 ans : cours seul    480 | dividendes réinvestis   1497
```

Trois petits points par an, et le résultat est multiplié par plus de trois. Le dividende est ennuyeux. L'ennui compose bien.

### Deux ratios

- **Rendement du dividende** (*dividend yield*) = D ÷ P = 0,60 ÷ 24 = **2,5 %**.
- **Taux de distribution** (*payout ratio*) = dividendes ÷ résultat net = 6 ÷ 15 = **40 %**. Son complément, le **taux de rétention**, vaut 60 %.

Un rendement du dividende de 12 % n'est pas une aubaine : c'est en général un cours effondré, avant une coupe.

### À l'examen

::: exam-question
**Question 1.** À quelle date le cours d'une action baisse-t-il normalement du montant du dividende ?

**A.** À la date de détachement\
**B.** À la date d'annonce\
**C.** À la date de paiement
:::

::: exam-question
**Question 2.** Une entreprise a un cours de 50 euros et un EPS de 4 euros. Elle emprunte à 9 % après impôt pour racheter des actions. Que devient l'EPS ?

**A.** Il monte.\
**B.** Il ne change pas.\
**C.** Il baisse.
:::

::: exam-question
**Question 3.** Une action cote 120 euros, avec un PER de 20 et un dividende de 3 euros. Elle est divisée à raison de 4 pour 1. Que valent ensuite le PER et le dividende par action ?

**A.** 20 et 3 euros\
**B.** 20 et 0,75 euro\
**C.** 5 et 0,75 euro
:::

::: exam-answer
**Question 1, réponse A** *(A4)*. À partir de ce jour, l'acheteur ne touche plus le dividende.

**B** : Le marché réagit à l'information, mais l'action donne encore droit au dividende.\
**C** : Le bénéficiaire est connu depuis longtemps à cette date.
:::

::: exam-answer
**Question 2, réponse C** *(A4)*. Le coût de 9 % dépasse le rendement bénéficiaire de 8 %.

**A** : Il faudrait un coût inférieur à 4 ÷ 50 = 8 %.\
**B** : Il faudrait un coût exactement égal à 8 %.
:::

::: exam-answer
**Question 3, réponse B** *(A4)*. Le prix et le bénéfice par action sont divisés par le même nombre.

**A** : Le dividende total est réparti sur quatre fois plus d'actions.\
**C** : Le bénéfice par action est lui aussi divisé par quatre : le PER ne change pas.
:::

::: summary
- Dates : annonce, **détachement**, enregistrement, paiement. Acheter **avant** le détachement.
- Dividende en actions, division, regroupement : aucune valeur créée.
- Rachat : l'EPS monte si le coût après impôt < E ÷ P. Au prix du marché, il équivaut à un dividende.
- Rendement total = variation du cours + dividendes, sur le prix de départ.
- Taux de distribution = dividendes ÷ résultat net.
:::
