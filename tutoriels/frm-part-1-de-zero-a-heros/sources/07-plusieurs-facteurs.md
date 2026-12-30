## Un seul facteur ne suffit pas

Le MEDAF tient dans une phrase : « tout dépend du marché ». C'est élégant. C'est aussi un peu court. Une compagnie aérienne dépend du marché, mais aussi du pétrole. Une banque, des taux d'intérêt. Un exportateur, du dollar.

### L'idée de l'APT

En 1976, Stephen Ross propose l'**APT** (*arbitrage pricing theory*). Le rendement d'un actif dépend de **plusieurs facteurs**, plus une part qui lui est propre :

$$ R_i = E(R_i) + \beta_{i1}F_1 + \beta_{i2}F_2 + \dots + \beta_{ik}F_k + \varepsilon_i $$

Attention au sens de *F* : ce n'est pas la valeur du facteur, mais sa **surprise**, l'écart entre ce qui s'est passé et ce que l'on attendait. Si tout le monde attendait 2 % de croissance et qu'on en obtient 2 %, la surprise est nulle, et les prix ne bougent pas.

Exemple. Une action a un rendement attendu de 9 %, un bêta de 1,2 sur la croissance et de −0,8 sur les taux. La croissance surprend de +0,5 point, les taux de +1 point, et l'entreprise annonce une mauvaise nouvelle à −2 % :

9 % + 1,2 × 0,5 − 0,8 × 1 − 2 = **{{= 9+1.2*0.5-0.8*1-2 ; 1}} %**.

### Pourquoi « arbitrage » ?

Le même livre se vend 10 euros à gauche de la rue et 12 euros à droite. Vous achetez à gauche, vous revendez à droite, et vous gagnez 2 euros sans rien risquer. Vous recommencez, vos voisins aussi. À force d'achats, le prix monte à gauche ; à force de ventes, il baisse à droite. Bientôt, il n'y a plus rien à gagner. Un tel gain, **sans risque et sans mise**, s'appelle un **arbitrage** (*arbitrage*).

En finance, on peut même vendre ce que l'on ne possède pas. On emprunte un titre, on le vend, puis on le rachète plus tard pour le rendre. C'est la **vente à découvert** (*short sale*) : on y gagne si le prix baisse.

Deux portefeuilles qui réagissent exactement de la même façon à tous les facteurs sont, comme les deux livres, la même marchandise. S'ils promettent des rendements différents, on achète le meilleur et l'on vend l'autre à découvert, jusqu'à ce que l'écart disparaisse. Le rendement attendu ne peut donc dépendre que des **sensibilités**.

Revenons à notre action, et à ses 9 %. D'où viennent-ils ?

- Un placement sans risque rapporte 3 %.
- Le marché paie 4 % par unité de sensibilité à la croissance : 1,2 × 4 = 4,8 %.
- Pour les taux, le tarif est de −1,5 %. Il est négatif, parce qu'un actif qui **gagne** quand les taux montent protège son propriétaire, qui accepte alors d'être moins payé. Notre action, elle, y perd : −0,8 × −1,5 = +1,2 %.
- Total : 3 + 4,8 + 1,2 = **{{= 3+1.2*4+0.8*1.5 ; 0}} %**.

Ces tarifs, 4 % et −1,5 %, sont les **primes de risque** (*risk premiums*) des facteurs, notées λ, « lambda ». La formule dit la même chose :

$$ E(R_i) = R_f + \sum_{k} \beta_{ik}\,\lambda_k $$

| | MEDAF | APT |
|---|---|---|
| Nombre de facteurs | un : le marché | plusieurs, non précisés par la théorie |
| Hypothèses | nombreuses, sur les investisseurs | peu : diversification possible, pas d'arbitrage |
| Faiblesse | trop simple | **quels** facteurs ? À vous de trouver |

Le MEDAF peut se voir comme un cas particulier de l'APT, avec un seul facteur.

### Les facteurs de Fama et French

Quels facteurs choisir ? Eugene Fama et Kenneth French ont étudié des décennies de cours de bourse. Ils y ont vu deux choses que le MEDAF n'explique pas.

**Les petites entreprises rapportent souvent plus que les grandes.** Supposons que les petites aient gagné 9 % cette année, et les grandes 6 %. La différence, 3 %, est le facteur **SMB** (*small minus big*, « petites moins grandes »).

**Les entreprises bon marché rapportent souvent plus que les chères.** Une vieille usine possède pour 100 de machines et de bâtiments, d'après ses comptes. La bourse ne l'estime que 80. Le rapport 100 ÷ 80 est élevé : elle est bon marché, c'est une valeur *value*. Une jeune société de logiciels ne possède presque rien, 10, et la bourse l'estime 100, car elle parie sur son avenir. Le rapport est faible : c'est une valeur de **croissance** (*growth*). Si les premières ont gagné 10 % et les secondes 6 %, le facteur **HML** (*high minus low*, « rapport élevé moins rapport faible ») vaut 4 %.

D'où leur modèle à **trois facteurs** :

$$ E(R_i) = R_f + \beta_{M}\,(R_M-R_f) + \beta_{s}\,SMB + \beta_{v}\,HML $$

Chaque bêta dit combien l'action réagit à ces différences.

D'autres facteurs ont suivi, construits de la même façon, par une différence :

- l'**élan** (*momentum*, **WML**) : les actions qui viennent de monter, moins celles qui viennent de baisser. Ajouté aux trois premiers, il donne le modèle de **Carhart** ;
- la **rentabilité** (**RMW**, *robust minus weak*) : les entreprises très bénéficiaires, moins les autres ;
- l'**investissement** (**CMA**, *conservative minus aggressive*) : celles qui dépensent peu pour s'agrandir, moins celles qui dépensent beaucoup.

Fama et French ont ajouté les deux derniers à leurs trois facteurs : c'est leur modèle à **cinq facteurs**.

{{let ff = 2+1.1*5+0.4*3-0.3*4}}
Calcul type : taux sans risque 2 %, prime de marché 5 %, SMB 3 %, HML 4 %, bêtas de 1,1, 0,4 et −0,3. Le rendement attendu vaut 2 + 1,1 × 5 + 0,4 × 3 − 0,3 × 4 = **{{= ff ; 1}} %**.

::: question
Un bêta négatif sur HML, ça veut dire quoi ?
:::

Que l'action se comporte comme une valeur de **croissance** : elle a plutôt tendance à souffrir quand les entreprises bon marché brillent. Un bêta SMB positif, lui, annonce un comportement de **petite** entreprise. On lit la personnalité d'un fonds dans ses bêtas, quoi que dise sa brochure.

### Se couvrir facteur par facteur

Voilà l'usage le plus concret. Malik détient un portefeuille de 10 millions, de bêta 1,2 sur la croissance et 0,5 sur le pétrole. Il ne veut plus dépendre du pétrole, mais accepte la croissance. Il lui suffit de **vendre** un actif de bêta 1 sur le pétrole et 0 sur le reste (un **portefeuille répliquant le facteur**, *factor portfolio*), pour 0,5 × 10 = **5 millions**.

::: warning
La couverture est parfaite sur le papier. Dans la vie, les bêtas **bougent**, les couvertures coûtent, et il reste toujours le risque spécifique. Le programme insiste sur ce mot : *model risk*. On se croit couvert contre un facteur, et c'est le modèle qui était faux.
:::

### Attraper un arbitrage

Trois portefeuilles bien diversifiés, un seul facteur :

| Portefeuille | Bêta | Rendement attendu |
|:------------:|:----:|:-----------------:|
| A | 0,5 | 6 % |
| B | 1,0 | 8 % |
| C | 1,5 | 12 % |

A et C donnent la règle du jeu. Moitié A, moitié C : un bêta de (0,5 + 1,5) ÷ 2 = **1**, et un rendement de (6 + 12) ÷ 2 = **{{= 9 ; 0}} %**. Le même risque que B, et un point de mieux. On achète le mélange, on vend B :

- sensibilité au facteur : 1 − 1 = **0** ;
- mise de départ : **0** ;
- gain attendu : 9 − 8 = **1 %**.

En vendant B, tout le monde fait baisser son prix, donc **monter** son rendement, jusqu'à 9 %. L'arbitrage s'autodétruit. C'est toute la démonstration de l'APT, et elle tenait dans un tableau de trois lignes.

### Moins de chiffres à estimer

Voici un bienfait des facteurs que l'on oublie. Pour calculer le risque d'un portefeuille de 100 actions avec la formule de Markowitz, il faut 100 variances et **{{= 100*99/2 ; 0}} covariances**. Bon courage.

Avec un seul facteur, il suffit, pour chaque action, d'un bêta et d'un risque propre, plus la variance du facteur : **{{= 201 ; 0}} nombres**. La covariance entre deux actions se déduit :

$$ \text{Cov}(R_i,R_j) = \beta_i\,\beta_j\,\sigma_F^2 $$

Deux actions de bêtas 1,2 et 0,8, et un facteur de volatilité 20 % : leur covariance vaut 1,2 × 0,8 × 0,04 = **{{= 1.2*0.8*0.04 ; 4}}**. Le modèle suppose qu'elles n'ont **rien d'autre** en commun que le facteur. Deux banques de la même rue pourraient ne pas être d'accord.

### D'où vient le risque d'un fonds ?

{{let xsys = 1.1**2*0.18**2}}
{{let xspe = 0.09**2}}
Un fonds a un bêta de 1,1, un risque spécifique de 9 %, et le marché une volatilité de 18 %. Les **variances** s'ajoutent :

- part systématique : 1,1² × 0,18² = {{= xsys ; 4}} ;
- part spécifique : 0,09² = {{= xspe ; 4}} ;
- total : {{= xsys+xspe ; 4}}, soit une volatilité de **{{= sqrt(xsys+xspe)*100 ; 1}} %**.

Le marché explique **{{= xsys/(xsys+xspe)*100 ; 0}} %** de la variance. Ce pourcentage porte un nom que nous croiserons au chapitre 15 : le R².

### À l'examen

{{drill:ch07}}

::: summary
- **APT** : R = E(R) + Σ β × **surprise** du facteur + part spécifique.
- Rendement attendu = R~f~ + Σ β~k~λ~k~, parce que l'**arbitrage** corrige les écarts. Peu d'hypothèses, mais les facteurs ne sont pas nommés.
- **Fama-French** : marché, **SMB** (taille), **HML** (valeur) ; puis momentum, rentabilité, investissement.
- Couvrir un facteur : vendre bêta × montant du portefeuille qui le réplique.
- Le risque de modèle demeure.
- Risque total² = **β²σ²~facteur~ + σ²~spécifique~**. Covariance de deux actions : β~i~β~j~σ²~facteur~.
:::
