## Et si l'on ne me rend rien ?

Jusqu'ici, l'emprunteur payait toujours. Voici Rouvière, le fabricant de freins. Ses ventes chutent, son échéance approche. Salomé a deux questions : **quelle probabilité** qu'il ne paie pas ? Et **combien** récupérerait-on ?

### Les pièces du risque

- **Probabilité de défaut** (*probability of default*, POD), par an ;
- **exposition** (*exposure at default*, EAD) : ce qui est dû ce jour-là ;
- **taux de recouvrement** (*recovery rate*, RR) ;
- **perte en cas de défaut** (*loss given default*, LGD) = 1 − RR, en pourcentage.

$$ \text{perte attendue} = POD \times LGD $$

Rouvière : POD de 3 %, recouvrement de 40 %. Perte attendue : 3 % × 60 % = **1,8 %** par an.

Traduisons en obligations. Vous en détenez 1 000 du même genre, de 1 000 euros chacune, soit un million. En un an, 30 ne paient pas. Sur chacune, vous récupérez 400 euros et vous en perdez 600. Perte totale : 30 × 600 = 18 000 euros, soit bien 1,8 % du million. Aucune obligation n'a perdu 1,8 % : 970 n'ont rien perdu, 30 ont perdu 60 %. La perte **attendue** est une moyenne, pas un événement.

Il faut donc que les 970 autres paient assez pour couvrir les 30. C'est le rôle de la **marge de crédit**. Si celle qui est offerte est de 2,5 %, elle fait plus que compenser la perte attendue. De quoi payer aussi l'incertitude et le manque de liquidité.

Le risque de crédit ne se limite pas au défaut. L'émetteur peut être **dégradé** (*downgrade risk*, *credit migration*), et sa **marge** peut s'écarter. Vous perdez de l'argent sans qu'il ait manqué un seul paiement.

Une obligation de duration 7 et convexité 70 voit sa marge monter de 80 points de base : −7 × 0,8 + ½ × 70 × 0,008² × 100 = **−5,38 %**. Mêmes formules, avec la marge à la place du taux.

### D'où vient le danger ?

**De l'emprunteur.** On regardait autrefois les « quatre C » (parfois cinq) : **capacité** à payer, **capital**, **garanties** (*collateral*), **clauses** (*covenants*), et **caractère** de la direction. **Du dehors** : le cycle, le secteur, le pays, la monnaie.

Et deux origines à ne pas confondre : ne pas **pouvoir** payer (capacité), ou ne pas **vouloir** (volonté), un cas plutôt réservé aux États.

Un ordre de grandeur suffit souvent pour juger. Divisez la marge par la perte en cas de défaut : 2,5 % ÷ 60 % = **4,2 %**. C'est, à peu près, la probabilité de défaut annuelle qui rendrait le prêt tout juste neutre. Salomé estime celle de Rouvière à 3 %. Il lui reste donc un coussin d'un point environ. Si ses doutes la font monter à 5 %, la marge ne paie plus le risque, et elle vend. La question n'est jamais « va-t-il faire défaut ? », mais « suis-je assez payée pour ce doute ? ».

### Les notes

Trois grandes **agences de notation** (*credit rating agencies*) : Moody's, S&P, Fitch.

| | S&P, Fitch | Moody's |
|---|---|---|
| La meilleure | AAA | Aaa |
| Très bonne | AA | Aa |
| Bonne | A | A |
| Correcte | **BBB** | **Baa** |
| *— limite de l'investment grade —* | | |
| Spéculative | BB, B | Ba, B |
| Très risquée | CCC, CC, C | Caa, Ca, C |
| Défaut | D | C |

On note l'**émetteur** (*issuer rating*), puis chaque **émission** (*issue rating*), qui peut différer d'un ou deux crans selon son rang et ses garanties : c'est l'**échelonnement** (*notching*).

**À quoi servent-elles ?** Comparer vite des milliers de titres, respecter une règle de placement, déclencher une clause.

**Leurs limites** :

- elles **traînent** : le marché dégrade une entreprise avant l'agence ;
- elles se **trompent** : en 2008, des titres AAA adossés à des crédits immobiliers se sont effondrés ;
- certains risques leur échappent : procès, catastrophe, rachat à crédit ;
- l'émetteur **paie** pour être noté ;
- elles sont peu prédictives d'un titre à l'autre au sein d'une même note.

::: remember
Une note est une opinion, pas une garantie. Un analyste s'en sert comme point de départ, jamais comme point d'arrivée.
:::

### Pourquoi les marges bougent

| Niveau | La marge s'élargit quand… |
|--------|---------------------------|
| **Économie** | la croissance faiblit : plus de défauts attendus |
| **Marché** | les négociants réduisent leur activité, les émissions affluent, la liquidité disparaît |
| **Émetteur** | sa dette monte, ses profits baissent, sa note est menacée |

Trois régularités :

- la marge est plus forte pour une moins bonne note ;
- elle est aussi plus **agitée** ;
- dans une crise, le *high yield* bondit, et sa courbe de crédit peut même **s'inverser** : le danger est maintenant.

Rendement = taux sans risque + marge de crédit + **marge de liquidité** + effet fiscal. Un écart achat-vente large augmente la troisième, même pour un excellent débiteur.

### À l'examen

::: exam-question
**Question 1.** Un prêt a une probabilité annuelle de défaut de 2 % et un taux de recouvrement de 35 %. Quelle est la perte attendue par an ?

**A.** 2,00 %\
**B.** 1,30 %\
**C.** 0,70 %
:::

::: exam-question
**Question 2.** Une obligation de duration 5 et de convexité 30 voit sa marge de crédit augmenter de 1 %. Que devient son prix ?

**A.** −5,15 %\
**B.** 5,15 %\
**C.** −4,85 %
:::

::: exam-question
**Question 3.** Laquelle est une limite des notes de crédit ?

**A.** Elles changent souvent après le marché.\
**B.** Elles empêchent de comparer deux émetteurs.\
**C.** Elles n'existent que pour les États.
:::

::: exam-answer
**Question 1, réponse B** *(O10)*. 2 % × (1 − 0,35).

**A** : Ce serait le cas si l'on ne récupérait rien.\
**C** : On a multiplié par le recouvrement au lieu de la perte.
:::

::: exam-answer
**Question 2, réponse C** *(O10)*. −5 × 0,01 + ½ × 30 × 0,01².

**A** : Le terme de convexité est positif.\
**B** : Une hausse de la marge fait baisser le prix.
:::

::: exam-answer
**Question 3, réponse A** *(O10)*. Les marges ont déjà bougé quand l'agence se prononce.

**B** : La comparaison rapide est au contraire leur principal intérêt.\
**C** : Elles couvrent aussi les entreprises et les titrisations.
:::

::: summary
- Perte attendue = POD × LGD, avec LGD = 1 − recouvrement.
- Une hausse de marge fait perdre : ≈ −duration × Δmarge + ½ × convexité × Δmarge².
- *Investment grade* : jusqu'à BBB−/Baa3.
- Notes : utiles pour comparer, mais **lentes** et faillibles.
- Marges : elles montent en récession, quand la liquidité manque, ou quand l'émetteur s'affaiblit.
:::
