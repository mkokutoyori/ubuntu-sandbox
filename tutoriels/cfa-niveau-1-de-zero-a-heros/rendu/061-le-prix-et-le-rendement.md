## Le prix d'une obligation

Au chapitre 58, Camille vendait son obligation à un voisin pour 950 euros, alors que le nominal était de 1 000. Pourquoi a-t-elle accepté ? Et comment le voisin a-t-il su que 950 était un prix correct ?

Nous avons tous les outils pour répondre. Une obligation n'est qu'une liste de sommes à recevoir, à des dates connues. Or nous savons depuis le chapitre 5 ce que vaut aujourd'hui une somme future.

### Calculer le prix

Dans ce métier, on cote les obligations pour **100 de nominal**. Un prix de 95 signifie 95 % du nominal, donc 950 euros pour une obligation de 1 000.

Prenons une obligation de nominal 100, avec un coupon de 6 % par an et 5 ans devant elle. Elle versera 6, 6, 6, 6, puis 106. Aujourd'hui, les obligations comparables rapportent 7 % par an. Combien accepteriez-vous de la payer ?

Vous voulez, vous aussi, gagner 7 %. Vous actualisez donc chaque somme à 7 %.

| Année | Vous recevez | On divise par | Valeur aujourd'hui |
|:---:|:---:|:---:|:---:|
| 1 | 6 | 1,07 | 5,607 |
| 2 | 6 | 1,07² | 5,241 |
| 3 | 6 | 1,07³ | 4,898 |
| 4 | 6 | 1,07⁴ | 4,577 |
| 5 | 106 | 1,07⁵ | 75,577 |
| | | **Total** | **95,900** |

Vous paieriez donc 95,90. C'est tout. **Le prix d'une obligation est la valeur actuelle de ce qu'elle versera.** Remarquez que la dernière ligne représente presque 80 % du total : l'essentiel de la valeur est dans le remboursement final.

La calculatrice fait la même chose d'un coup : `N` 5, `I/Y` 7, `PMT` 6, `FV` 100, `CPT` `PV`.

### Pourquoi moins de 100 ?

L'obligation verse 6 alors que les nouvelles en versent 7. À prix égal, personne n'en voudrait. Son prix doit donc baisser jusqu'à ce qu'elle rapporte, elle aussi, 7 %. C'est exactement ce qui est arrivé à Camille : les taux avaient monté depuis son achat.

Calculons le prix pour trois niveaux de taux.

| Le marché exige | Prix | On dit que l'obligation est |
|:---:|:---:|--------|
| 5 % | 104,329 | **au-dessus du pair** (*at a premium*) |
| 6 % | 100,000 | **au pair** (*at par*) |
| 7 % | 95,900 | **sous le pair** (*at a discount*) |

Le « pair » désigne le nominal. Quand le coupon est égal au rendement exigé, le prix est de 100. S'il est plus généreux, elle vaut plus. S'il l'est moins, elle vaut moins.

::: remember
Quand les taux **montent**, le prix des obligations existantes **baisse**. Quand ils baissent, il monte. Toute la suite de cette partie repose sur cette phrase.
:::

### Dans l'autre sens : trouver le rendement

Le plus souvent, on connaît le prix, affiché par un négociant, et l'on se demande ce que le placement rapporte. L'obligation est à 98. Quel taux d'actualisation redonne 98 ? C'est le **rendement à l'échéance** (*yield-to-maturity*, YTM). Vous l'avez reconnu : c'est le TRI du chapitre 5. À la calculatrice, on entre `PV` −98 (vous payez), `PMT` 6, `FV` 100, `N` 5, puis `CPT` `I/Y` : 6,48 %.

Est-ce vraiment ce que vous gagnerez ? Seulement si trois conditions sont réunies : vous gardez l'obligation jusqu'au bout, l'emprunteur paie tout, et vous **replacez chaque coupon au même taux**. La troisième est presque toujours oubliée. Voyons ce qu'elle change.

Vous avez payé 95,90, pour un rendement annoncé de 7 %. Mais les taux tombent, et vous ne pouvez replacer vos coupons qu'à 3 %. Au bout de cinq ans, les cinq coupons et leurs intérêts valent 6 × (1,03⁵ − 1) ÷ 0,03 = 31,85. Avec le remboursement de 100, vous possédez 131,85. Quel taux annuel mène de 95,90 à cette somme en cinq ans ? **6,58 %**, et non 7. L'emprunteur a pourtant tout payé.

### Quelles obligations bougent le plus ?

Toutes ne réagissent pas avec la même force. Comparons-en trois, qui rapportent toutes 6 %, et faisons bouger leur rendement d'un point.

| Obligation | Le rendement passe à 5 % | Il passe à 7 % |
|------------|:---:|:---:|
| 5 ans, coupon de 6 % | +4,33 % | −4,10 % |
| 5 ans, coupon de 2 % | +4,64 % | −4,39 % |
| 20 ans, coupon de 6 % | +12,46 % | −10,59 % |

Trois observations.

**La plus longue bouge beaucoup plus** (troisième ligne). Une somme lointaine est divisée par (1 + r) un grand nombre de fois ; un petit changement de r se répète donc à chaque fois.

**À durée égale, le plus petit coupon bouge un peu plus** (deuxième ligne). Avec un petit coupon, presque tout l'argent arrive à la fin, donc loin.

**Sur chaque ligne, la hausse est plus grande que la baisse.** Le prix n'est pas une droite mais une courbe creuse, comme le montre la figure. Cette forme s'appelle la **convexité**, et nous l'utiliserons au chapitre 65.

<figure><img src="figures/prix-rendement.svg" alt="Le prix d'une obligation selon son rendement"/><figcaption>Plus le rendement exigé est élevé, plus le prix est bas ; la courbe est de moins en moins pentue</figcaption></figure>

### Le temps passe : retour vers 100

Vous avez acheté l'obligation 95,90. Les taux ne bougent plus. Que devient son prix ? L'an prochain, il ne restera que quatre ans, et le même calcul donnera un peu plus : 96,61. Puis 97,38, et enfin 100 le jour du remboursement. Ce chemin s'appelle la **trajectoire à rendement constant** (*constant-yield price trajectory*). Une obligation au-dessus du pair fait le chemin inverse et descend vers 100. Ce rapprochement est l'**attraction du pair** (*pull to par*).

### Acheter entre deux coupons

Le coupon de 6 est versé le 1^er^ janvier. Camille vend son obligation le 1^er^ mai. Elle l'a gardée quatre mois, mais c'est l'acheteur qui recevra le coupon entier en janvier prochain. Il doit donc lui rembourser sa part : quatre mois sur douze, soit 6 × 4/12 = 2. Ce sont les **intérêts courus** (*accrued interest*).

L'acheteur paie donc le **prix plein** (*full price*, ou *dirty price*), qui comprend ces intérêts. Mais le prix affiché par les négociants les exclut : c'est le **prix pied de coupon** (*flat price*, *clean price* ou *quoted price*). Sinon, le prix affiché monterait un peu chaque jour et tomberait brutalement à chaque coupon, sans qu'il se soit rien passé.

Comment calculer le prix plein ? On part de la valeur au moment du dernier coupon, puis on la fait grandir au rendement du marché pendant le temps écoulé :

$$ \text{prix plein} = PV \times (1 + r)^{t/T} $$

PV est la valeur juste après le dernier coupon, r le rendement par période, t le nombre de jours écoulés, et T le nombre de jours entre deux coupons.

Avec notre obligation à 7 %, et 120 jours écoulés sur 360 :

1. valeur au dernier coupon : 95,900 ;
2. prix plein : 95,900 × 1,07^120/360^ = **98,087** ;
3. intérêts courus : 6 × 120/360 = **2,000** ;
4. prix affiché : 98,087 − 2 = **96,087**.

::: warning
Deux taux différents servent dans ce calcul. La ligne 2 utilise le rendement du **marché** (7 %). La ligne 3 utilise le **coupon** (6 %). Les mélanger est l'erreur la plus fréquente.
:::

Comment compte-t-on les jours ? C'est une convention (*day count*). Pour beaucoup de titres d'État, on compte les jours réels (*actual/actual*). Pour beaucoup d'entreprises, on fait comme si chaque mois avait 30 jours et chaque année 360 (30/360).

### Et si personne n'a acheté l'obligation récemment ?

Nous avons vu que certaines ne s'échangent pas pendant des semaines. Leur prix affiché ne veut plus rien dire. On regarde alors des obligations semblables.

Vous cherchez le prix d'une obligation notée BBB, de 4 ans, au coupon de 5 %. Vous trouvez deux titres BBB qui s'échangent : l'un à 3 ans rapporte 5,40 %, l'autre à 5 ans rapporte 6,00 %. À 4 ans, à mi-chemin, on suppose **5,70 %**. On calcule ensuite le prix à ce taux : **97,558**. Cette méthode s'appelle l'**évaluation matricielle** (*matrix pricing*). Elle sert aussi à fixer le taux d'une nouvelle obligation avant sa vente.

### À l'examen

::: exam-question
**Question 1.** Une obligation de 8 ans verse un coupon annuel de 4 %. Son rendement est de 5 %. Quel est son prix pour 100 de nominal ?

**A.** 106,73\
**B.** 93,54\
**C.** 67,68
:::

::: exam-question
**Question 2.** Une obligation à 10 ans, au coupon annuel de 8 %, cote 110. Quel est son rendement à l'échéance ?

**A.** 8,00 %\
**B.** 7,27 %\
**C.** 6,60 %
:::

::: exam-question
**Question 3.** Laquelle de ces obligations verra son prix bouger le plus pour une même variation de rendement ?

**A.** 20 ans, coupon de 2 %\
**B.** 20 ans, coupon de 8 %\
**C.** 5 ans, coupon de 2 %
:::

::: exam-question
**Question 4.** Une obligation au coupon annuel de 9 % a versé son dernier coupon il y a 60 jours (base 360). Son prix plein est de 104,20. Quel prix est affiché ?

**A.** 102,70\
**B.** 105,70\
**C.** 104,20
:::

::: exam-answer
**Question 1, réponse B** *(O5)*. On cherche la valeur actuelle des flux : N = 8, I/Y = 5, PMT = 4, FV = 100, puis PV. Le coupon est sous le rendement, donc le prix est sous 100.

**A** : On a inversé le coupon et le rendement.\
**C** : On a oublié les coupons.
:::

::: exam-answer
**Question 2, réponse C** *(O5)*. On cherche le taux qui égalise le prix et les flux : PV = −110, PMT = 8, FV = 100, N = 10, puis I/Y. Le prix dépasse 100, donc le rendement est sous le coupon.

**A** : C'est le taux du coupon.\
**B** : On a seulement divisé le coupon par le prix, en oubliant la perte de 10 à l'échéance.
:::

::: exam-answer
**Question 3, réponse A** *(O5)*. C'est celle dont l'argent revient le plus tard : la plus longue, avec le plus petit coupon.

**B** : Un gros coupon rend une partie de l'argent plus tôt.\
**C** : Une échéance courte réduit la sensibilité.
:::

::: exam-answer
**Question 4, réponse A** *(O5)*. Le prix affiché ne comprend pas les intérêts courus, soit 60 jours sur 360 : 104,20 − 9 × 60/360.

**B** : On a ajouté les intérêts courus au lieu de les retirer.\
**C** : C'est le montant réellement payé.
:::

Le rendement à l'échéance paraît maintenant bien défini. Pourtant, trois professionnels peuvent annoncer trois rendements différents pour la même obligation, au même prix. Le prochain chapitre explique pourquoi.

::: summary
- Prix = valeur actuelle des coupons et du nominal. Taux en hausse → prix en baisse.
- Coupon < rendement : sous le pair. Coupon = rendement : au pair. Coupon > rendement : au-dessus.
- **YTM** : le taux qui redonne le prix. Il n'est atteint que si l'on garde le titre, si l'emprunteur paie, et si les coupons sont replacés au même taux.
- Plus sensible : échéance **longue** et **petit coupon**. Le prix monte plus qu'il ne baisse pour un même écart (convexité).
- Prix plein = PV × (1 + r)^t/T^. Prix affiché = prix plein − intérêts courus (calculés sur le coupon).
- *Matrix pricing* : interpoler le rendement de titres comparables.
:::
