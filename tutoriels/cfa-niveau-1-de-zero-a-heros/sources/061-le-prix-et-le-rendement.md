## Le prix d'une obligation

Au chapitre 58, Camille vendait son obligation à un voisin pour 950 euros, alors que le nominal était de 1 000. Pourquoi a-t-elle accepté ? Et comment le voisin a-t-il su que 950 était un prix correct ?

Nous avons tous les outils pour répondre. Une obligation n'est qu'une liste de sommes à recevoir, à des dates connues. Or nous savons depuis le chapitre 5 ce que vaut aujourd'hui une somme future.

### Calculer le prix

Dans ce métier, on cote les obligations pour **100 de nominal**. Un prix de 95 signifie 95 % du nominal, donc 950 euros pour une obligation de 1 000.

Prenons une obligation de nominal 100, avec un coupon de 6 % par an et 5 ans devant elle. Elle versera 6, 6, 6, 6, puis 106. Aujourd'hui, les obligations comparables rapportent 7 % par an. Combien accepteriez-vous de la payer ?

Vous voulez, vous aussi, gagner 7 %. Vous actualisez donc chaque somme à 7 %.

| Année | Vous recevez | On divise par | Valeur aujourd'hui |
|:---:|:---:|:---:|:---:|
| 1 | 6 | 1,07 | {{= 6/1.07 ; 3}} |
| 2 | 6 | 1,07² | {{= 6/1.07**2 ; 3}} |
| 3 | 6 | 1,07³ | {{= 6/1.07**3 ; 3}} |
| 4 | 6 | 1,07⁴ | {{= 6/1.07**4 ; 3}} |
| 5 | 106 | 1,07⁵ | {{= 106/1.07**5 ; 3}} |
| | | **Total** | **{{= bond({face:100,coupon:0.06,yield:0.07,years:5}) ; 3}}** |

Vous paieriez donc 95,90. C'est tout. **Le prix d'une obligation est la valeur actuelle de ce qu'elle versera.** Remarquez que la dernière ligne représente presque 80 % du total : l'essentiel de la valeur est dans le remboursement final.

La calculatrice fait la même chose d'un coup : `N` 5, `I/Y` 7, `PMT` 6, `FV` 100, `CPT` `PV`.

### Pourquoi moins de 100 ?

L'obligation verse 6 alors que les nouvelles en versent 7. À prix égal, personne n'en voudrait. Son prix doit donc baisser jusqu'à ce qu'elle rapporte, elle aussi, 7 %. C'est exactement ce qui est arrivé à Camille : les taux avaient monté depuis son achat.

Calculons le prix pour trois niveaux de taux.

| Le marché exige | Prix | On dit que l'obligation est |
|:---:|:---:|--------|
| 5 % | {{= bond({face:100,coupon:0.06,yield:0.05,years:5}) ; 3}} | **au-dessus du pair** (*at a premium*) |
| 6 % | {{= bond({face:100,coupon:0.06,yield:0.06,years:5}) ; 3}} | **au pair** (*at par*) |
| 7 % | {{= bond({face:100,coupon:0.06,yield:0.07,years:5}) ; 3}} | **sous le pair** (*at a discount*) |

Le « pair » désigne le nominal. Quand le coupon est égal au rendement exigé, le prix est de 100. S'il est plus généreux, elle vaut plus. S'il l'est moins, elle vaut moins.

::: remember
Quand les taux **montent**, le prix des obligations existantes **baisse**. Quand ils baissent, il monte. Toute la suite de cette partie repose sur cette phrase.
:::

### Dans l'autre sens : trouver le rendement

Le plus souvent, on connaît le prix, affiché par un négociant, et l'on se demande ce que le placement rapporte. L'obligation est à 98. Quel taux d'actualisation redonne 98 ? C'est le **rendement à l'échéance** (*yield-to-maturity*, YTM). Vous l'avez reconnu : c'est le TRI du chapitre 5. À la calculatrice, on entre `PV` −98 (vous payez), `PMT` 6, `FV` 100, `N` 5, puis `CPT` `I/Y` : {{= irr([-98,6,6,6,6,106])*100 ; 2}} %.

Est-ce vraiment ce que vous gagnerez ? Seulement si trois conditions sont réunies : vous gardez l'obligation jusqu'au bout, l'emprunteur paie tout, et vous **replacez chaque coupon au même taux**. La troisième est presque toujours oubliée. Voyons ce qu'elle change.

Vous avez payé {{= bond({face:100,coupon:0.06,yield:0.07,years:5}) ; 2}}, pour un rendement annoncé de 7 %. Mais les taux tombent, et vous ne pouvez replacer vos coupons qu'à 3 %. Au bout de cinq ans, les cinq coupons et leurs intérêts valent 6 × (1,03⁵ − 1) ÷ 0,03 = {{= 6*(1.03**5-1)/0.03 ; 2}}. Avec le remboursement de 100, vous possédez {{= 100+6*(1.03**5-1)/0.03 ; 2}}. Quel taux annuel mène de {{= bond({face:100,coupon:0.06,yield:0.07,years:5}) ; 2}} à cette somme en cinq ans ? **{{= (((100+6*(1.03**5-1)/0.03)/bond({face:100,coupon:0.06,yield:0.07,years:5}))**0.2-1)*100 ; 2}} %**, et non 7. L'emprunteur a pourtant tout payé.

### Quelles obligations bougent le plus ?

Toutes ne réagissent pas avec la même force. Comparons-en trois, qui rapportent toutes 6 %, et faisons bouger leur rendement d'un point.

| Obligation | Le rendement passe à 5 % | Il passe à 7 % |
|------------|:---:|:---:|
| 5 ans, coupon de 6 % | +{{= bond({face:100,coupon:0.06,yield:0.05,years:5})-100 ; 2}} % | {{= bond({face:100,coupon:0.06,yield:0.07,years:5})-100 ; 2}} % |
| 5 ans, coupon de 2 % | +{{= (bond({face:100,coupon:0.02,yield:0.05,years:5})/bond({face:100,coupon:0.02,yield:0.06,years:5})-1)*100 ; 2}} % | {{= (bond({face:100,coupon:0.02,yield:0.07,years:5})/bond({face:100,coupon:0.02,yield:0.06,years:5})-1)*100 ; 2}} % |
| 20 ans, coupon de 6 % | +{{= bond({face:100,coupon:0.06,yield:0.05,years:20})-100 ; 2}} % | {{= bond({face:100,coupon:0.06,yield:0.07,years:20})-100 ; 2}} % |

Trois observations.

**La plus longue bouge beaucoup plus** (troisième ligne). Une somme lointaine est divisée par (1 + r) un grand nombre de fois ; un petit changement de r se répète donc à chaque fois.

**À durée égale, le plus petit coupon bouge un peu plus** (deuxième ligne). Avec un petit coupon, presque tout l'argent arrive à la fin, donc loin.

**Sur chaque ligne, la hausse est plus grande que la baisse.** Le prix n'est pas une droite mais une courbe creuse, comme le montre la figure. Cette forme s'appelle la **convexité**, et nous l'utiliserons au chapitre 65.

<figure><img src="figures/prix-rendement.svg" alt="Le prix d'une obligation selon son rendement"/><figcaption>Plus le rendement exigé est élevé, plus le prix est bas ; la courbe est de moins en moins pentue</figcaption></figure>

### Le temps passe : retour vers 100

Vous avez acheté l'obligation 95,90. Les taux ne bougent plus. Que devient son prix ? L'an prochain, il ne restera que quatre ans, et le même calcul donnera un peu plus : {{= bond({face:100,coupon:0.06,yield:0.07,years:4}) ; 2}}. Puis {{= bond({face:100,coupon:0.06,yield:0.07,years:3}) ; 2}}, et enfin 100 le jour du remboursement. Ce chemin s'appelle la **trajectoire à rendement constant** (*constant-yield price trajectory*). Une obligation au-dessus du pair fait le chemin inverse et descend vers 100. Ce rapprochement est l'**attraction du pair** (*pull to par*).

### Acheter entre deux coupons

Le coupon de 6 est versé le 1^er^ janvier. Camille vend son obligation le 1^er^ mai. Elle l'a gardée quatre mois, mais c'est l'acheteur qui recevra le coupon entier en janvier prochain. Il doit donc lui rembourser sa part : quatre mois sur douze, soit 6 × 4/12 = 2. Ce sont les **intérêts courus** (*accrued interest*).

L'acheteur paie donc le **prix plein** (*full price*, ou *dirty price*), qui comprend ces intérêts. Mais le prix affiché par les négociants les exclut : c'est le **prix pied de coupon** (*flat price*, *clean price* ou *quoted price*). Sinon, le prix affiché monterait un peu chaque jour et tomberait brutalement à chaque coupon, sans qu'il se soit rien passé.

Comment calculer le prix plein ? On part de la valeur au moment du dernier coupon, puis on la fait grandir au rendement du marché pendant le temps écoulé :

$$ \text{prix plein} = PV \times (1 + r)^{t/T} $$

PV est la valeur juste après le dernier coupon, r le rendement par période, t le nombre de jours écoulés, et T le nombre de jours entre deux coupons.

{{let pvc = bond({face:100,coupon:0.06,yield:0.07,years:5})}}
{{let full = pvc*1.07**(120/360)}}
Avec notre obligation à 7 %, et 120 jours écoulés sur 360 :

1. valeur au dernier coupon : {{= pvc ; 3}} ;
2. prix plein : {{= pvc ; 3}} × 1,07^120/360^ = **{{= full ; 3}}** ;
3. intérêts courus : 6 × 120/360 = **{{= 2 ; 3}}** ;
4. prix affiché : {{= full ; 3}} − 2 = **{{= full-2 ; 3}}**.

::: warning
Deux taux différents servent dans ce calcul. La ligne 2 utilise le rendement du **marché** (7 %). La ligne 3 utilise le **coupon** (6 %). Les mélanger est l'erreur la plus fréquente.
:::

Comment compte-t-on les jours ? C'est une convention (*day count*). Pour beaucoup de titres d'État, on compte les jours réels (*actual/actual*). Pour beaucoup d'entreprises, on fait comme si chaque mois avait 30 jours et chaque année 360 (30/360).

### Et si personne n'a acheté l'obligation récemment ?

Nous avons vu que certaines ne s'échangent pas pendant des semaines. Leur prix affiché ne veut plus rien dire. On regarde alors des obligations semblables.

Vous cherchez le prix d'une obligation notée BBB, de 4 ans, au coupon de 5 %. Vous trouvez deux titres BBB qui s'échangent : l'un à 3 ans rapporte 5,40 %, l'autre à 5 ans rapporte 6,00 %. À 4 ans, à mi-chemin, on suppose **{{= 5.7 ; 2}} %**. On calcule ensuite le prix à ce taux : **{{= bond({face:100,coupon:0.05,yield:0.057,years:4}) ; 3}}**. Cette méthode s'appelle l'**évaluation matricielle** (*matrix pricing*). Elle sert aussi à fixer le taux d'une nouvelle obligation avant sa vente.

### À l'examen

{{drill:ch061}}

Le rendement à l'échéance paraît maintenant bien défini. Pourtant, trois professionnels peuvent annoncer trois rendements différents pour la même obligation, au même prix. Le prochain chapitre explique pourquoi.

::: summary
- Prix = valeur actuelle des coupons et du nominal. Taux en hausse → prix en baisse.
- Coupon < rendement : sous le pair. Coupon = rendement : au pair. Coupon > rendement : au-dessus.
- **YTM** : le taux qui redonne le prix. Il n'est atteint que si l'on garde le titre, si l'emprunteur paie, et si les coupons sont replacés au même taux.
- Plus sensible : échéance **longue** et **petit coupon**. Le prix monte plus qu'il ne baisse pour un même écart (convexité).
- Prix plein = PV × (1 + r)^t/T^. Prix affiché = prix plein − intérêts courus (calculés sur le coupon).
- *Matrix pricing* : interpoler le rendement de titres comparables.
:::
