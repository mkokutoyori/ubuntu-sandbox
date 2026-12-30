## Les différentes mesures du rendement

Une même obligation, au même prix. Le premier négociant annonce « 6,72 % ». Le deuxième, « 6,19 % ». Le troisième, « 6,8 % ». Aucun ne ment. Ils n'ont simplement pas calculé la même chose.

Quand on compare des vitesses, on vérifie d'abord si elles sont en kilomètres ou en miles par heure. Avec les rendements, c'est pareil. Ce chapitre passe en revue les différentes unités, puis montre comment décomposer un rendement pour savoir ce qu'il rémunère.

### Une ou deux fois par an ?

Nous avons vu au chapitre 4 que 6 % composés deux fois par an rapportent plus que 6 % composés une fois. Le nombre de compositions par an s'appelle la **périodicité** (*periodicity*). Pour comparer deux rendements, il faut les ramener à la même.

L'idée est simple : après un an, on doit avoir la même somme.

$$ \left(1 + \frac{APR_m}{m}\right)^m = \left(1 + \frac{APR_n}{n}\right)^n $$

APR~m~ est le taux annuel annoncé avec m compositions par an, APR~n~ celui avec n compositions.

Un rendement de 6 % composé tous les semestres donne, en un an, 1,03² = 1,0609. Exprimé avec **une** composition par an, il est donc de **6,09 %**. Et avec quatre ? On cherche le taux trimestriel qui, répété deux fois, donne 1,03 : √1,03 − 1. On multiplie par 4 : **5,96 %**.

Les trois nombres décrivent le même gain. Plus on compose souvent, plus le taux annoncé est petit.

### Trois mesures pour une même obligation

Prenons une obligation de 5 ans, au coupon de 6 % versé en deux fois (3 tous les six mois), au prix de 97.

**Le rendement à l'échéance.** On cherche le taux par semestre : `N` 10, `PMT` 3, `FV` 100, `PV` −97 donne 3,358 %. On le multiplie par 2 : **6,72 %**. C'est la convention américaine habituelle (*street convention*). Remarquez que l'on multiplie par deux au lieu de composer.

**Le rendement courant** (*current yield*). On divise le coupon annuel par le prix : 6 ÷ 97 = **6,19 %**. C'est rapide, mais on oublie que l'on a acheté 97 et que l'on sera remboursé 100.

**Le rendement simple** (*simple yield*). On répare un peu cet oubli en ajoutant le gain de 3 réparti sur 5 ans : (6 + 0,6) ÷ 97 = **6,80 %**.

Voilà nos trois négociants réconciliés. Deux autres variantes existent. Le **rendement vrai** (*true yield*) tient compte des jours fériés, qui retardent certains paiements ; il est donc très légèrement plus faible. L'**équivalent d'État** (*government equivalent yield*) recalcule le rendement d'une obligation d'entreprise avec le décompte des jours utilisé pour les titres d'État.

### Quand l'emprunteur peut rembourser plus tôt

Une obligation rachetable (chapitre 59) peut disparaître avant son échéance. Quel rendement annoncer ? On en calcule un pour chaque date possible de rachat, le **rendement au rachat** (*yield-to-call*), et l'on garde le plus faible de tous. C'est le **rendement le plus défavorable** (*yield-to-worst*). Il est prudent, et c'est logique : l'emprunteur choisira ce qui l'arrange, lui.

Exemple. Une obligation de 8 ans, au coupon de 7 %, coûte 105. L'émetteur peut la racheter 102 dans 3 ans.

- Si elle va jusqu'au bout : `N` 8, `PMT` 7, `FV` 100, `PV` −105 → 6,19 %.
- Si elle est rachetée dans 3 ans : `N` 3, `PMT` 7, `FV` **102**, `PV` −105 → **5,77 %**.

Le plus défavorable est 5,77 %.

### Pour quoi suis-je payé ?

Une obligation Merisier rapporte 6 %. Une obligation d'État de même durée rapporte 3,5 %. Les 2,5 points d'écart ne sont pas un cadeau. Ils paient le risque que Merisier ne rembourse pas, la difficulté de revendre, et parfois une différence d'impôt. Cet écart s'appelle la **marge** (*spread*).

On décompose donc tout rendement en deux morceaux : un **taux de référence** (*benchmark*), qui dépend de l'économie entière, et la marge, qui dépend de l'emprunteur. C'est très utile pour comprendre une variation. Si le rendement de Merisier monte à 7 %, regardez l'État. S'il est passé à 4,5 %, tout le monde est touché. S'il est resté à 3,5 %, c'est Merisier qui inquiète.

Il existe plusieurs façons de mesurer la marge, selon la référence choisie.

La plus simple compare à l'**État** : 6 − 3,5 = 2,5 points. C'est le **G-spread**, G pour *government*. S'il n'existe pas de titre d'État de la même durée, on interpole entre les deux plus proches.

Les banques, elles, se comparent plutôt au taux des **swaps**, des contrats d'échange de taux que nous étudierons au chapitre 75. Si le swap de même durée est à 3,8 %, la marge est de 6 − 3,8 = 2,2 points. C'est le **I-spread**, I pour *interpolated*.

Ces deux mesures ont un défaut commun. Elles comparent à **un seul** taux, alors que l'obligation verse des sommes à plusieurs dates et que l'État paie un taux différent pour chaque date : 2 % pour un an, 3 % pour deux ans, 4 % pour trois ans, par exemple. Le **Z-spread** (*zero-volatility spread*) en tient compte. C'est la marge **unique** que l'on ajoute à **tous** ces taux pour retrouver le prix de l'obligation.

Il n'y a pas de formule pour le trouver : on tâtonne. Le programme essaie une marge, compare le prix obtenu au vrai prix, et corrige.

```python
zero = [0.02, 0.03, 0.04]
flux = [6, 6, 106]
prix = 101.50
bas, haut = 0.0, 0.10
for _ in range(60):
    z = (bas + haut) / 2
    valeur = sum(f / (1 + r + z) ** t for t, (f, r) in enumerate(zip(flux, zero), 1))
    bas, haut = (z, haut) if valeur > prix else (bas, z)
print(f"Z-spread : {z * 10_000:.0f} points de base")
```

```text
Z-spread : 152 points de base
```

Un **point de base** vaut un centième de point, soit 0,01 %. C'est l'unité habituelle des marges : 100 points de base font 1 %.

Reste le cas d'une obligation rachetable. Une partie de sa marge ne paie pas le risque de crédit : elle dédommage l'investisseur du droit qu'il a donné à l'émetteur. On retire donc la valeur de cette option. Ce qui reste est la **marge ajustée de l'option** (*option-adjusted spread*, OAS). Si le Z-spread est de 180 points de base et l'option en vaut 50, l'OAS est de 130. C'est ce chiffre qu'il faut comparer à celui d'une obligation sans option.

### Les obligations à taux variable

Le coupon de ces obligations est le taux de référence plus une marge (chapitre 59). Cette marge, écrite dans le contrat, est la **marge affichée** (*quoted margin*). Elle ne change jamais. Mais ce que les investisseurs exigent, eux, peut changer : c'est la **marge requise** (*required margin*, ou *discount margin*).

Imaginez que la marge affichée soit de 1,5 % et que l'emprunteur devienne plus fragile. Les investisseurs veulent maintenant 2 %. L'obligation ne leur en donne que 1,5. Son prix passe donc **sous** 100. C'est le même raisonnement que pour un taux fixe : si l'on offre moins que ce qui est exigé, le prix baisse.

Calculons-le, pour 2 ans et des coupons trimestriels, avec un taux de référence de 3 % supposé constant. Coupon par trimestre : (3 + 1,5) ÷ 4 = 1,125. Taux exigé par trimestre : (3 + 2) ÷ 4 = 1,25 %. Nombre de trimestres : 8. Le prix est de **99,054**.

::: remember
Une obligation à taux variable craint peu la hausse des taux, puisque son coupon les suit. Elle craint une **dégradation de l'emprunteur**.
:::

### Le court terme et ses conventions

Pour les emprunts de moins d'un an, on n'utilise pas d'intérêts composés. Et l'on rencontre deux façons de présenter un taux.

Un bon du Trésor de 100, remboursé dans 90 jours, est vendu 98,75. L'intérêt est de 1,25.

*Première façon* : comparer 1,25 à ce que l'on **recevra**, 100. C'est le **taux d'escompte** (*discount rate*, DR).
*Deuxième façon* : comparer 1,25 à ce que l'on **paie**, 98,75. C'est le **taux à intérêt ajouté** (*add-on rate*, AOR).

La seconde correspond à ce que l'on gagne vraiment. La première donne un nombre plus petit, donc plus flatteur pour l'emprunteur. Les formules sont :

$$ PV = FV\left(1 - \frac{j}{A}\,DR\right) \qquad\qquad PV = \frac{FV}{1 + \frac{j}{A}\,AOR} $$

PV est le prix payé, FV la somme remboursée, j le nombre de jours, A le nombre de jours de l'année (360 ou 365 selon la convention).

Vérifions avec un taux d'escompte de 5 % sur 360 jours : 100 × (1 − 90/360 × 0,05) = **98,750**. C'est bien le prix de notre bon.

Pour comparer des titres présentés différemment, on les ramène tous à la seconde façon, sur 365 jours. C'est le **rendement équivalent obligataire** (*bond equivalent yield*, BEY) : 1,25 ÷ 98,75 × 365 ÷ 90 = **5,134 %**. Le taux annoncé était de 5 %, mais on gagne en réalité un peu plus.

### À l'examen

::: exam-question
**Question 1.** Un rendement est de 8 % avec composition semestrielle. Quel est l'équivalent avec composition trimestrielle ?

**A.** 8,00 %\
**B.** 8,16 %\
**C.** 7,92 %
:::

::: exam-question
**Question 2.** Un bon à 180 jours, au taux d'escompte de 4 % sur 360 jours, a un nominal de 1 000. Quel est son prix ?

**A.** 980,00\
**B.** 980,39\
**C.** 960,00
:::

::: exam-question
**Question 3.** Une obligation à taux variable a une marge affichée de 80 points de base. Sa marge requise passe à 120. Que devient son prix à la prochaine révision ?

**A.** Il passe sous le pair.\
**B.** Il passe au-dessus du pair.\
**C.** Il reste au pair.
:::

::: exam-question
**Question 4.** Une obligation *callable* a un Z-spread de 180 points de base, et son option vaut 50. Quel est son OAS ?

**A.** 230\
**B.** 130\
**C.** 180
:::

::: exam-answer
**Question 1, réponse C** *(O6)*. Le taux semestriel est de 4 %. On cherche le taux trimestriel équivalent, puis on le multiplie par quatre : 4 × (1,04^1/2^ − 1).

**A** : Le taux annoncé change avec la fréquence de composition.\
**B** : C'est l'équivalent annuel.
:::

::: exam-answer
**Question 2, réponse A** *(O6)*. Le taux d'escompte se calcule sur le nominal, pour la moitié de l'année : 1 000 × (1 − 0,04 × 180/360).

**B** : C'est la formule de l'intérêt ajouté.\
**C** : On a compté une année entière.
:::

::: exam-answer
**Question 3, réponse A** *(O7)*. Le coupon ne rémunère plus assez le risque de crédit.

**B** : Il faudrait que la marge requise soit inférieure à l'affichée.\
**C** : Le coupon s'ajuste au taux de référence, pas à la marge requise.
:::

::: exam-answer
**Question 4, réponse B** *(O7)*. L'option de l'émetteur se retranche de la marge.

**A** : On ajouterait la valeur d'une option détenue par le porteur.\
**C** : On n'a pas retiré l'effet de l'option.
:::

Le Z-spread nous a obligés à utiliser un taux différent pour chaque date. Cette idée est bien plus importante qu'un détail de calcul. Nous allons maintenant l'examiner de près.

::: summary
- Convertir une périodicité : (1 + APR~m~/m)^m^ = (1 + APR~n~/n)^n^.
- Rendement courant = coupon annuel ÷ prix. Rendement simple : on ajoute le gain vers 100, réparti par an.
- *Yield-to-worst* : le plus faible des rendements selon la date de rachat.
- Rendement = référence + marge. **G** : contre l'État. **I** : contre les swaps. **Z** : marge constante sur toute la courbe. **OAS** = Z − valeur de l'option (*callable*).
- Taux variable : marge requise > marge affichée → prix sous le pair.
- Escompte : intérêt divisé par FV. *Add-on* : divisé par PV. **BEY** : *add-on* sur 365 jours.
:::
