## Combien exiger ? Le CAPM et ses rivaux

Tous nos calculs dépendent d'un nombre : le rendement exigé. Nous avons pris 9,5 % pour Merisier, sur la foi d'une régression. Un point de plus, et la valeur perd deux euros. Regardons ce nombre dans les yeux.

### Le CAPM, version longue

$$ E(R_i) = R_f + \beta_i\,[E(R_m) - R_f] $$

L'idée : un investisseur diversifié ne supporte plus que le risque **commun** à tout le marché (*systematic risk*). Le risque **propre** à une entreprise (*idiosyncratic risk*, le rappel de freins) se dilue dans le portefeuille. Le marché ne **paie** donc que le premier. Le bêta le mesure.

- β = 1 : comme le marché ;
- β > 1 : il amplifie (Merisier : 1,3) ;
- β < 1 : il amortit (eau, électricité) ;
- β < 0 : il va en sens contraire. Rare et précieux, comme une assurance.

**Où trouver les trois nombres ?**

- **R~f~** : une obligation d'État, de durée comparable à l'investissement.
- **Prime de marché** (*equity risk premium*) : historique (moyenne sur cent ans, au risque d'être hors sujet), ou prospective (déduite des prix d'aujourd'hui, au risque d'être fausse).
- **β** : par régression.

### Le modèle de marché

En pratique, on régresse souvent sans retirer le taux sans risque :

$$ R_i = \alpha_i + \beta_i R_m + \varepsilon_i $$

C'est le **modèle de marché** (*market model*). Il **décrit**, sans prétendre expliquer. On s'en sert pour estimer le bêta et mesurer un rendement **anormal** : le jour d'une annonce, l'action fait +6 % et le marché +2 %. Avec α = 0 et β = 1,3, on attendait 2,6 %. Anormal : **{{= 3.4 ; 1}} %**.

Un bêta estimé est bruité. Il dépend de la durée, de la fréquence et de l'indice. Et, d'une période à l'autre, les bêtas extrêmes se rapprochent de 1. D'où un ajustement classique :

$$ \beta_{\text{ajusté}} = \frac{2}{3}\,\beta_{\text{brut}} + \frac{1}{3} $$

{{let badj = 1.3*2/3+1/3}}
Merisier : {{= badj ; 2}}, soit 3 + {{= badj ; 2}} × 5 = **{{= 3+badj*5 ; 1}} %**.

**Pour une entreprise non cotée**, pas de régression possible. On prend le bêta d'une société comparable, on retire l'effet de **sa** dette, on remet l'effet de la **nôtre** :

$$ \beta_{actif} = \frac{\beta_{E}}{1 + (1-t)\frac{D}{E}} $$

{{let bu = 1.2/(1+0.75*0.5)}}
{{let bl = bu*(1+0.75*0.2)}}
Vélocité : β = 1,20, D/E = 0,5, impôt de 25 %. Sans dette : **{{= bu ; 3}}**. Une entreprise privée au D/E de 0,2 : {{= bu ; 3}} × (1 + 0,75 × 0,2) = **{{= bl ; 2}}**.

### Ce que l'on reproche au CAPM

- il suppose des investisseurs rationnels, d'accord entre eux, sans impôts ni frais, qui empruntent tous au même taux ;
- le « portefeuille de marché » contient **tout** (immobilier, talents…) et ne s'observe pas ;
- il n'a qu'**une** période ;
- dans les données, les actions à faible bêta ont rapporté **plus** que prévu, et les petites entreprises et les actions bon marché aussi.

Il survit parce qu'il est simple, et qu'il pose la bonne question.

### Plusieurs moteurs : l'APT

Et si plusieurs risques communs étaient payés ? La **théorie de l'arbitrage** (*arbitrage pricing theory*, APT) dit :

$$ E(R_i) = R_f + \beta_{i,1}\lambda_1 + \beta_{i,2}\lambda_2 + \dots + \beta_{i,K}\lambda_K $$

λ est la **prime** de chaque facteur ; β, la sensibilité au facteur. Trois hypothèses seulement : des facteurs expliquent les rendements, les risques propres se diversifient, et il ne reste **pas d'arbitrage**. Elle ne dit pas **quels** facteurs. Le CAPM en est un cas particulier, avec un seul : le marché.

{{let apt = 3+1.3*5+0.4*2-0.2*3}}
Exemple : R~f~ = 3 % ; marché (β = 1,3 ; prime de 5 %), taille (0,4 ; 2 %), valeur (−0,2 ; 3 %). Rendement exigé : 3 + 6,5 + 0,8 − 0,6 = **{{= apt ; 1}} %**.

Trois sortes de facteurs :

- **macroéconomiques** : surprises de croissance, d'inflation, de taux ;
- **fondamentaux** : taille, valorisation, rentabilité ;
- **statistiques** : extraits des données par le calcul, difficiles à nommer.

Le plus célèbre est celui de **Fama et French**, à trois facteurs : marché, **taille** (petites moins grandes, SMB), **valeur** (bon marché moins chères, HML). On y a ajouté l'**élan** (*momentum* : ce qui a monté continue un peu), puis la **rentabilité** et l'**investissement**.

À quoi servent-ils ? À estimer un rendement exigé, à comprendre un portefeuille (« ton talent, Octave, c'est d'acheter des petites entreprises »), et à bâtir des fonds qui visent un facteur (*smart beta*).

::: warning
Vous savez ce que donne la recherche de motifs dans cinquante ans de données : on en trouve. On a publié des **centaines** de facteurs. Un facteur sérieux a une explication économique, et survit hors de l'échantillon où on l'a découvert.
:::

### À l'examen

{{drill:ch056}}

::: summary
- **CAPM** : R~f~ + β × prime. Seul le risque **systématique** est payé.
- **Modèle de marché** : régression descriptive ; sert à estimer β et un rendement anormal.
- Bêta ajusté = 2/3 × brut + 1/3.
- Sans dette : β ÷ [1 + (1 − t)D/E]. On remet ensuite la dette cible.
- **APT** : plusieurs facteurs, pas d'arbitrage, facteurs non précisés.
- Fama-French : marché, taille, valeur.
:::
