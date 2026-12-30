## La forme des flux

L'obligation la plus simple (*plain vanilla*, comme la glace) verse des coupons, puis rend tout à la fin. On dit qu'elle est ***bullet***. Mais on peut demander d'autres parfums.

### Rembourser petit à petit

| Structure | Le principal est rendu… | Dernier paiement |
|-----------|-------------------------|:---:|
| ***Bullet*** | en une fois, à la fin | énorme |
| **Totalement amortie** (*fully amortizing*) | un peu à chaque échéance | comme les autres |
| **Partiellement amortie** (*balloon*) | en partie en route, le reste à la fin | gros |
| **Fonds d'amortissement** (*sinking fund*) | selon un calendrier, souvent par tirage au sort | réduit |
| **Cascade** (*waterfall*) | selon l'ordre des tranches | chapitre 69 |

Un crédit de 1 000 à 5 % sur 5 ans, totalement amorti, coûte `PV` 1000, `I/Y` 5, `N` 5, `PMT` = **230,97** par an.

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

Le paiement est constant ; la part d'intérêts fond, celle du principal grossit. C'est votre crédit immobilier. Pour le prêteur, amortir **réduit** le risque de crédit (il reste moins à perdre), mais **augmente** le risque de réinvestissement (il faut replacer plus tôt).

### Des coupons qui changent

- **Variable** (*floating-rate note*, FRN) : taux de référence du marché (*market reference rate*, MRR) + une marge. MRR de 3 %, marge de 1,5 % : coupon de 4,5 %, révisé chaque trimestre.
- **Progressif** (*step-up*) : il augmente à des dates prévues, ou si la note baisse (*credit-linked*).
- **En nature** (*payment-in-kind*, PIK) : payé en obligations supplémentaires. Un emprunteur qui n'a plus d'argent pour les intérêts : prudence.
- **Vert** (*green*), ou lié à des objectifs de développement durable : le coupon monte si l'objectif est manqué.
- **Indexé sur l'inflation** (*index-linked*, *linker*) : deux formes.
  - **capital indexé** : le **principal** grossit avec l'inflation, le taux du coupon reste fixe. Principal 1 000, coupon 2 %, inflation 5 % : principal 1 050, coupon **21** ;
  - **intérêts indexés** : seul le coupon bouge.
- **Différé** (*deferred*) : rien pendant quelques années, puis des coupons plus gros.
- **Zéro-coupon** : rien avant la fin ; acheté sous le nominal.

### Des libertés cachées

| Clause | Qui décide ? | Quand ? | Effet pour le porteur |
|--------|--------------|---------|------------------------|
| **Rachetable** (*callable*) | l'**émetteur** | taux en **baisse** : il refinance moins cher | rendement plus élevé, prix plus bas |
| **Remboursable** (*putable*) | le **porteur** | taux en **hausse** : il replace mieux | rendement plus faible, prix plus haut |
| **Convertible** | le **porteur** | l'action **monte** | rendement plus faible, prix plus haut |

Valeur d'une *callable* = valeur sans option − valeur de l'option. Valeur d'une *putable* = valeur sans option + valeur de l'option.

**La convertible**, à la loupe. Une obligation de 1 000 euros peut être échangée contre des actions à 32 euros (*conversion price*).

- **ratio de conversion** = 1 000 ÷ 32 = **31,25 actions** ;
- **valeur de conversion** au cours de 24 : 31,25 × 24 = **750 euros**. On n'échange pas ;
- si l'action monte à 40 : 31,25 × 40 = **1 250 euros**. Là, oui.

Le porteur dort comme un prêteur et rêve comme un actionnaire. En échange, il accepte un coupon plus faible. Un **bon de souscription** (*warrant*) est l'option seule, détachable. Une **convertible contingente** (*CoCo*), émise surtout par des banques, se transforme en actions **automatiquement** quand les fonds propres s'effondrent. Ici, c'est le porteur qui absorbe le choc.

### Droit et impôts

- **Nationale** (*domestic*) : un emprunteur local, dans la monnaie locale. **Étrangère** (*foreign*) : un emprunteur étranger, sur le marché local. **Euro-obligation** (*eurobond*) : émise hors de la juridiction de la monnaie. Rien à voir avec l'euro ! Une **globale** se vend sur plusieurs marchés à la fois.
- **Impôts** : les coupons sont d'ordinaire imposés comme un revenu ; les plus-values, parfois moins. Un zéro-coupon peut être imposé chaque année sur des intérêts **non encore reçus** (*original issue discount*). Certaines obligations de villes américaines sont exonérées.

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
**Question 1, réponse A** *(O2)*. Il peut alors réemprunter moins cher.

**B** : Cela concerne les porteurs d'obligations convertibles.\
**C** : Son ancien emprunt est alors avantageux : il le garde.
:::

::: exam-answer
**Question 2, réponse A** *(O2)*. 1 000 × 1,04 × 3 %.

**B** : On ajoute l'inflation au principal, pas au taux.\
**C** : Le principal n'aurait pas été ajusté.
:::

::: exam-answer
**Question 3, réponse B** *(O2)*. 1 000 ÷ 50 = 20 actions, × 58.

**A** : C'est la valeur nominale, pas la valeur des actions reçues.\
**C** : Le rapport entre les deux prix est inversé.
:::

::: exam-answer
**Question 4, réponse C** *(O2)*. Le principal revient plus tôt.

**A** : Seul le second augmente.\
**B** : Le capital exposé diminue avec le temps.
:::

::: summary
- *Bullet*, amortie, *balloon*, *sinking fund*. Amortir : moins de crédit, plus de réinvestissement.
- FRN = MRR + marge. Capital indexé : le **principal** suit l'inflation.
- *Callable* : l'émetteur l'exerce quand les taux **baissent**. *Putable* : le porteur, quand ils **montent**.
- Convertible : ratio = nominal ÷ prix de conversion ; valeur = ratio × cours.
- *Eurobond* : hors de la juridiction de la monnaie, pas « en euros ».
:::
