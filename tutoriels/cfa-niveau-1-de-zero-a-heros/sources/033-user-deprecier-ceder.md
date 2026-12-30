## User, déprécier, céder : la vie d'une machine

Merisier achète un robot de soudure 1 000 000 euros. Il servira huit ans. Le compter en charge le premier jour serait absurde ; ne jamais le compter le serait aussi. On répartit.

### Trois façons d'user

Coût de 1 000 000, valeur résiduelle de 200 000, durée de 8 ans.

**Linéaire** (*straight-line*) : (1 000 000 − 200 000) ÷ 8 = **100 000** par an.

**Dégressif** (*accelerated*, par exemple *double-declining balance*) : 2 ÷ 8 = 25 % de la valeur comptable **restante**, sans retirer la valeur résiduelle au départ. Année 1 : **250 000**. Année 2 : 25 % × 750 000 = **187 500**. On s'arrête à la valeur résiduelle.

**Selon l'usage** (*units of production*) : 1 600 000 soudures prévues. 300 000 la première année : 800 000 × 300 000 ÷ 1 600 000 = **150 000**.

| Au début de la vie | Linéaire | Dégressif |
|---|:---:|:---:|
| Charge | plus faible | plus forte |
| Bénéfice | plus haut | plus bas |
| Actif au bilan | plus haut | plus bas |
| Total sur toute la vie | identique | identique |

::: remember
Deux boutons discrets : **allonger la durée** et **gonfler la valeur résiduelle**. Les deux augmentent le bénéfice d'aujourd'hui, sans fabriquer un vélo de plus. Lisez les notes et comparez aux concurrents.
:::

**Par composants.** Les IFRS demandent d'amortir séparément les grosses pièces d'un actif : le moteur d'un avion, puis sa cabine.

### Deux façons de garder l'actif au bilan

- **Le modèle du coût** (*cost model*) : coût − amortissements − dépréciations. Partout.
- **Le modèle de réévaluation** (*revaluation model*) : juste valeur. IFRS **seulement**.

En réévaluation, une hausse va dans l'OCI (*revaluation surplus*), sauf si elle efface une perte passée par le résultat. Une baisse va au résultat, sauf si elle efface une hausse passée par l'OCI. Actifs et capitaux propres montent, amortissements aussi.

### Le choc : la dépréciation

Le robot vieillit normalement : c'est l'amortissement. Puis un concurrent sort un robot deux fois meilleur. Celui-ci ne rapportera plus jamais ce que dit le bilan. Il faut l'avouer : c'est la **dépréciation** (*impairment*).

{{let vu = 120*annuity(0.08,4)}}

**En IFRS**, on compare la valeur comptable à la **valeur recouvrable** (*recoverable amount*) : la **plus grande** de

- la juste valeur moins les coûts de vente : ce que j'obtiens si je **vends** ;
- la valeur d'utilité (*value in use*) : ce que j'obtiens, actualisé, si je le **garde**.

Exemple (milliers d'euros). Valeur comptable 500. Prix de vente net : 380. Flux futurs : 120 par an pendant 4 ans, à 8 % : {{= vu ; 1}}. Recouvrable : {{= vu ; 1}}. Perte : **{{= 500-vu ; 1}}**.

**En US GAAP**, deux étapes : si la valeur comptable dépasse la somme des flux **non actualisés** (ici 480 < 500 : oui), alors on descend à la **juste valeur**.

Conséquence curieuse : avec des flux de 130 par an, leur somme serait de 520. Les US GAAP ne déprécieraient **pas**, alors que les IFRS le feraient : actualisés à 8 %, ces flux ne valent que {{= 130*annuity(0.08,4) ; 1}}.

**Revenir en arrière ?** IFRS : oui, si la situation s'améliore, sauf pour le *goodwill*. US GAAP : non, pour les actifs que l'on garde.

**Sur les ratios**, l'année de la perte : bénéfice en baisse, actifs et capitaux propres aussi, endettement relatif en hausse. **Les années suivantes** : moins d'amortissement, donc de meilleures marges ; et une base d'actifs plus petite, donc une rotation et un rendement plus beaux. L'argent, lui, ne bouge pas.

### Dire adieu

**Vendre.** Gain = prix de vente − valeur comptable. Vendu 450 alors qu'il valait 400 au bilan : gain de **50**. Et le CFI reçoit 450.

**Abandonner** : perte égale à la valeur comptable. **Échanger** : comme une vente à la juste valeur.

Un actif **destiné à être vendu** (*held for sale*) n'est plus amorti, et s'évalue au plus bas de sa valeur comptable et de sa juste valeur moins les coûts de vente.

### Lire l'âge d'une usine

Avec deux chiffres des notes, on devine l'état du parc :

- **âge moyen** ≈ amortissement cumulé ÷ charge annuelle ;
- **durée totale** ≈ valeur brute ÷ charge annuelle ;
- **durée restante** ≈ valeur nette ÷ charge annuelle.

Pour Merisier : valeur nette de {{= b.equipment ; 0}} ÷ {{= b.depreciation ; 0}} = **{{= b.equipment/b.depreciation ; 1}} ans** restants. L'usine est jeune. Comparez avec un concurrent dont il reste deux ans : bientôt, il devra tout racheter.

Comparez aussi **capex** et amortissement : {{= cf.capex ; 0}} contre {{= b.depreciation ; 0}}. Merisier fait plus que remplacer : elle s'agrandit.

### Les trois familles d'incorporels, une dernière fois

| | Acheté seul | Développé en interne | Acquis avec une entreprise |
|---|---|---|---|
| Au bilan | coût d'achat | rarement (développement, IFRS) | juste valeur + goodwill |
| CFO des premières années | plus haut | plus bas : tout passe en charge | plus haut |
| Comparaison | — | paraît moins rentable et moins riche | paraît plus riche |

Avant de comparer deux entreprises de logiciels, demandez toujours : « vous avez construit, ou acheté ? »

### À l'examen

{{drill:ch033}}

::: summary
- Linéaire : (coût − résiduelle) ÷ durée. Dégressif double : 2 ÷ durée × valeur **restante**.
- Durée plus longue ou résiduelle plus haute → bénéfice plus haut aujourd'hui.
- Réévaluation : IFRS seulement ; hausses en OCI.
- Dépréciation **IFRS** : valeur comptable contre max(vente nette, valeur d'utilité). **US GAAP** : test sur flux non actualisés, puis juste valeur. Reprise : IFRS seulement, jamais le goodwill.
- Après une dépréciation, les ratios futurs **s'embellissent**.
- Âge = amortissement cumulé ÷ charge ; durée restante = net ÷ charge.
:::
