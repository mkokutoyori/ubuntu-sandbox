## Mesurer le risque de crédit

Au chapitre 3, nous avons distingué la perte **attendue**, qui se met dans le prix, et l'**inattendue**, qui réclame du capital. Il est temps de calculer la seconde.

### Un seul prêt

Un prêt perd LGD × EAD avec une probabilité PD, et rien sinon. C'est une loi de Bernoulli. Si l'on note L la perte en cas de défaut :

$$ EL = PD\times L \qquad \sigma = L\,\sqrt{PD\,(1-PD)} $$

{{let s1 = 0.6*sqrt(0.02*0.98)}}
Un prêt de 1 million, PD de 2 %, LGD de 60 % : perte attendue de {{= 12000 ; 0}} euros, écart type de 600 000 × √(0,02 × 0,98) = **{{= s1*1e6 ; 0}} euros**. L'écart type est **sept** fois plus grand que la moyenne. Le crédit, c'est cela : presque toujours rien, parfois beaucoup.

### Un portefeuille

Mille prêts, est-ce mille fois plus dangereux qu'un seul ? Si les malheurs tombent au hasard, non : une mauvaise année ici, une bonne là, et tout se compense. Mais si les mille emprunteurs travaillent pour la même usine, ils tomberont ensemble. La corrélation ρ des défauts mesure cette différence. Pour *n* prêts identiques :

$$ \sigma_P = \sigma\,\sqrt{n + n(n-1)\,\rho} $$

{{let sp0 = s1*sqrt(1000)/1000}}
{{let sp = s1*sqrt(1000+1000*999*0.05)/1000}}
Mille prêts comme le précédent. En proportion du portefeuille :

- corrélation **nulle** : écart type de **{{= sp0*100 ; 2}} %** ;
- corrélation de **5 %** : **{{= sp*100 ; 2}} %**.

Une toute petite corrélation multiplie le risque par sept. Et ajouter mille prêts n'y changera presque rien : ce risque-là **ne se diversifie pas**.

### Vasicek : un seul coupable, l'économie

Pourquoi des entreprises qui ne se connaissent pas font-elles défaut la même année ? Parce qu'elles vivent dans la même économie. Un restaurant peut fermer à cause de son cuisinier : c'est son affaire à lui. Il peut aussi fermer parce qu'une récession vide toutes les tables de la ville.

Le modèle **à un facteur** (*one-factor Gaussian copula*, **Vasicek**) écrit exactement cela. Chaque entreprise a une « santé », faite de deux morceaux :

$$ U_i = \sqrt{\rho}\,F + \sqrt{1-\rho}\,Z_i $$

- *F* : l'état de l'**économie**, commun à tous ;
- *Z~i~* : la chance **propre** à chacune ;
- ρ : la part de l'économie dans le mélange. À zéro, chacun vit sa vie ; à 1, tous vivent la même.

L'entreprise fait défaut si sa santé tombe trop bas. Où placer la limite ? Là où elle sera franchie avec la bonne probabilité. Pour une PD de 2 %, la table de la loi normale donne −2,054 : deux cas sur cent tombent en dessous. Cette lecture de la table à l'envers se note N^−1^(PD).

**Sachant** *F*, les défauts sont indépendants : c'est l'indépendance conditionnelle du chapitre 11. Il suffit alors d'imaginer une économie **catastrophique**, celle d'une année sur mille, pour obtenir le **pire taux de défaut** (*worst-case default rate*, WCDR) :

$$ WCDR = N\left(\frac{N^{-1}(PD) + \sqrt{\rho}\;N^{-1}(0{,}999)}{\sqrt{1-\rho}}\right) $$

{{let W = N((z(0.02)+sqrt(0.15)*z(0.999))/sqrt(0.85))}}
PD de 2 %, corrélation de 15 % : (−2,054 + 0,387 × 3,090) ÷ 0,922 = {{= (z(0.02)+sqrt(0.15)*z(0.999))/sqrt(0.85) ; 3}}, d'où WCDR = **{{= W*100 ; 1}} %**. Une année sur mille, ce n'est plus 2 % des clients qui tombent, mais presque neuf fois plus.

Le **capital** est alors la perte **inattendue** :

$$ \text{capital} = (WCDR - PD)\times LGD \times EAD $$

Pour 1 milliard de prêts avec une LGD de 60 % : ({{= W*100 ; 1}} % − 2 %) × 60 % × 1 000 = **{{= (W-0.02)*600 ; 0}} millions**. C'est l'esprit de la formule réglementaire dite **IRB** (*internal ratings-based*) de Bâle. Elle choisit 99,9 % sur un an.

::: remember
La perte attendue se paie par la marge ; le capital couvre **ce qui dépasse**. D'où la soustraction de PD.
:::

### Les autres familles

- **« Je n'attends pas le défaut pour perdre. »** Une obligation passe de A à BB : elle est toujours payée, mais ne vaut plus que 91. Le modèle **CreditMetrics** compte aussi ces **changements de note**. Il en simule des milliers, corrélés entre eux.
- **« Regardez ce que l'entreprise possède. »** Ses actifs valent 100, sa dette 70. S'il restait 60 d'actifs, les actionnaires partiraient en laissant les clés. Leurs actions sont donc un ***call*** sur les actifs, dont le prix d'exercice est la dette. C'est l'idée de **Merton**, à la base des modèles **structurels** (*structural models*). La **distance au défaut** compte combien d'écarts types nous séparent de ce point.
- **« Je ne sais pas pourquoi elle tombera, mais le marché sait à quel rythme. »** Dans les modèles **à intensité** (*reduced-form models*), le défaut est une surprise qui arrive au rythme λ. On le lit dans l'écart de crédit. Si un prêt rapporte 1,8 % de plus que l'État, et que l'on perd 60 % en cas de défaut, il faut environ 3 défauts pour 100 prêts par an pour manger ce supplément. À peu près :

$$ \lambda \approx \frac{\text{écart de crédit}}{1 - \text{taux de recouvrement}} $$

Écart de 180 points de base, recouvrement de 40 % : λ ≈ 1,8 ÷ 0,6 = **{{= 1.8/0.6 ; 1}} %** par an.

Ces probabilités tirées des **prix** sont dites **risque-neutre**. Elles sont **plus élevées** que celles observées dans l'histoire, car le marché exige aussi une prime pour prendre ce risque.

### Répartir le risque

Un portefeuille réclame 100 de capital. Combien revient à **chaque** prêt ? Les parts doivent faire 100, ni plus ni moins. Voici le raisonnement d'**Euler** : on augmente un prêt de 1 % et l'on regarde de combien monte le risque total. Un prêt qui ressemble à tous les autres le fait monter beaucoup ; un prêt très différent, presque pas. On multiplie cet effet par la taille du prêt, et l'on obtient sa **contribution au risque**. La somme des contributions redonne exactement le total, et chacune est inférieure ou égale au risque du prêt pris seul.

Les limites de ces modèles : les PD changent avec le cycle, la LGD **monte** quand les défauts montent (les garanties ne valent plus rien quand tout le monde vend), et les corrélations se mesurent très mal.

### Euler, avec deux prêts

Deux prêts ont des écarts types de pertes de 3 et 4 millions, et une corrélation de 0,2.

{{let xsg = sqrt(9+16+2*0.2*12)}}
{{let xc1 = (9+0.2*12)/xsg}}
{{let xc2 = (16+0.2*12)/xsg}}
Risque total : √(9 + 16 + 2 × 0,2 × 3 × 4) = **{{= xsg ; 2}}**. La contribution de chacun est sa covariance avec le **total**, divisée par le risque total :

- prêt 1 : (9 + 2,4) ÷ {{= xsg ; 2}} = **{{= xc1 ; 2}}** ;
- prêt 2 : (16 + 2,4) ÷ {{= xsg ; 2}} = **{{= xc2 ; 2}}**.

La somme redonne {{= xsg ; 2}} : rien ne se perd. Et chaque contribution est plus petite que le risque du prêt pris seul (3 et 4). La différence est ce que la diversification a offert à chacun. On répartit ensuite le capital dans les mêmes proportions : {{= xc1/xsg*100 ; 0}} % et {{= xc2/xsg*100 ; 0}} %.

### Merton, en une image

Une entreprise possède des actifs de 100 et doit rembourser 70 dans un an. Ses actionnaires peuvent soit payer 70 et garder le reste, soit s'en aller. Ils ont exactement un *call* de prix d'exercice 70.

{{let xdd = (ln(100/70)+(0.05-0.5*0.2**2))/0.2}}
Volatilité des actifs de 20 %, croissance attendue de 5 % :

$$ \text{distance au défaut} = \frac{\ln(V/D) + (\mu - \sigma^2/2)\,T}{\sigma\sqrt{T}} $$

Ici, ({{= ln(100/70) ; 4}} + 0,03) ÷ 0,2 = **{{= xdd ; 2}}** écarts types. La probabilité de défaut serait de N(−{{= xdd ; 2}}) = **{{= N(-xdd)*100 ; 2}} %**. Et si la dette passe à 90 ? La distance tombe à {{= (ln(100/90)+0.03)/0.2 ; 2}}, et la probabilité monte à {{= N(-(ln(100/90)+0.03)/0.2)*100 ; 0}} %.

::: question
Et les banquiers, alors ? Que possèdent-ils ?
:::

Une dette sans risque, **moins** un *put* : si l'entreprise vaut moins que sa dette, ils encaissent la perte. Actionnaires et créanciers n'ont donc pas les mêmes goûts. Les premiers aiment la volatilité, puisqu'ils détiennent une option. Les seconds la détestent, puisqu'ils en ont vendu une. Toute l'histoire des conflits entre actionnaires et créanciers est dans cette phrase.

### Quand l'exposition est un mouvement

Pour un prêt, l'EAD est connue. Pour une **ligne de crédit**, le client en difficulté tire tout ce qui reste juste avant de tomber : on ajoute à l'encours une part de la ligne inutilisée. 6 millions tirés sur 10, et 70 % du reste attendu avant un défaut : EAD = 6 + 0,7 × 4 = **{{= 8.8 ; 1}} millions**. Pour un **dérivé**, l'exposition change chaque jour, et peut même s'inverser.

### À l'examen

{{drill:ch34}}

::: summary
- Un prêt : σ = L√(PD(1 − PD)). Portefeuille : √(n + n(n − 1)ρ). La **corrélation** ne se diversifie pas.
- **Vasicek** : un facteur commun ; sachant ce facteur, les défauts sont indépendants.
- **Capital = (WCDR − PD) × LGD × EAD**, à 99,9 % sur un an.
- **CreditMetrics** : aussi les changements de note. **Merton** : les actions sont un *call* sur les actifs.
- λ ≈ écart ÷ (1 − recouvrement) ; probabilités risque-neutre > historiques.
- **Euler** : contribution = covariance avec le total ÷ risque total ; la somme redonne le total.
- Ligne de crédit : EAD = tiré + part du **non tiré**.
:::
