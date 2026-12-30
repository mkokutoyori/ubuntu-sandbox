## Un seul facteur ne suffit pas

Le MEDAF tient dans une phrase : « tout dépend du marché ». C'est élégant. C'est aussi un peu court. Une compagnie aérienne dépend du marché, mais aussi du pétrole. Une banque, des taux d'intérêt. Un exportateur, du dollar.

### L'idée de l'APT

En 1976, Stephen Ross propose l'**APT** (*arbitrage pricing theory*). Le rendement d'un actif dépend de **plusieurs facteurs**, plus une part qui lui est propre :

$$ R_i = E(R_i) + \beta_{i1}F_1 + \beta_{i2}F_2 + \dots + \beta_{ik}F_k + \varepsilon_i $$

Attention au sens de *F* : ce n'est pas la valeur du facteur, mais sa **surprise**, l'écart entre ce qui s'est passé et ce que l'on attendait. Si tout le monde attendait 2 % de croissance et qu'on en obtient 2 %, la surprise est nulle, et les prix ne bougent pas.

Exemple. Une action a un rendement attendu de 9 %, un bêta de 1,2 sur la croissance et de −0,8 sur les taux. La croissance surprend de +0,5 point, les taux de +1 point, et l'entreprise annonce une mauvaise nouvelle à −2 % :

9 % + 1,2 × 0,5 − 0,8 × 1 − 2 = **6,8 %**.

### Pourquoi « arbitrage » ?

Un **arbitrage** est un gain **sans risque et sans mise**. Si deux portefeuilles bien diversifiés ont exactement les mêmes sensibilités et des rendements espérés différents, on achète le meilleur, on vend l'autre, et l'on encaisse la différence en dormant. Tout le monde s'y précipite, et l'écart disparaît. À l'équilibre, le rendement espéré doit donc être :

$$ E(R_i) = R_f + \sum_{k} \beta_{ik}\,\lambda_k $$

où λ~k~ est la **prime de risque** du facteur *k* : ce que le marché paie pour une unité de sensibilité.

| | MEDAF | APT |
|---|---|---|
| Nombre de facteurs | un : le marché | plusieurs, non précisés par la théorie |
| Hypothèses | nombreuses, sur les investisseurs | peu : diversification possible, pas d'arbitrage |
| Faiblesse | trop simple | **quels** facteurs ? À vous de trouver |

Le MEDAF peut se voir comme un cas particulier de l'APT, avec un seul facteur.

### Les facteurs de Fama et French

En étudiant des décennies de cours, Eugene Fama et Kenneth French ont remarqué deux choses que le MEDAF n'explique pas : les **petites** entreprises et les entreprises **bon marché** rapportent, en moyenne, plus que prévu. D'où leur modèle à **trois facteurs** :

$$ E(R_i) = R_f + \beta_{M}\,(R_M-R_f) + \beta_{s}\,SMB + \beta_{v}\,HML $$

- **SMB** (*small minus big*) : le rendement des petites entreprises, moins celui des grandes ;
- **HML** (*high minus low*) : le rendement des entreprises au ratio valeur comptable ÷ valeur de marché **élevé** (les valeurs *value*), moins celles à ratio faible (*growth*).

On y a ajouté depuis l'**élan** (*momentum*, WML : les gagnants d'hier moins les perdants, modèle de **Carhart**), puis la **rentabilité** (RMW, *robust minus weak*) et l'**investissement** (CMA, *conservative minus aggressive*), dans le modèle à **cinq facteurs** de Fama et French.

Calcul type : taux sans risque 2 %, prime de marché 5 %, SMB 3 %, HML 4 %, bêtas de 1,1, 0,4 et −0,3. Le rendement attendu vaut 2 + 1,1 × 5 + 0,4 × 3 − 0,3 × 4 = **7,5 %**.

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

A et C donnent la règle du jeu. Moitié A, moitié C : un bêta de (0,5 + 1,5) ÷ 2 = **1**, et un rendement de (6 + 12) ÷ 2 = **9 %**. Le même risque que B, et un point de mieux. On achète le mélange, on vend B :

- sensibilité au facteur : 1 − 1 = **0** ;
- mise de départ : **0** ;
- gain attendu : 9 − 8 = **1 %**.

En vendant B, tout le monde fait baisser son prix, donc **monter** son rendement, jusqu'à 9 %. L'arbitrage s'autodétruit. C'est toute la démonstration de l'APT, et elle tenait dans un tableau de trois lignes.

### Moins de chiffres à estimer

Voici un bienfait des facteurs que l'on oublie. Pour calculer le risque d'un portefeuille de 100 actions avec la formule de Markowitz, il faut 100 variances et **4 950 covariances**. Bon courage.

Avec un seul facteur, il suffit, pour chaque action, d'un bêta et d'un risque propre, plus la variance du facteur : **201 nombres**. La covariance entre deux actions se déduit :

$$ \text{Cov}(R_i,R_j) = \beta_i\,\beta_j\,\sigma_F^2 $$

Deux actions de bêtas 1,2 et 0,8, et un facteur de volatilité 20 % : leur covariance vaut 1,2 × 0,8 × 0,04 = **0,0384**. Le modèle suppose qu'elles n'ont **rien d'autre** en commun que le facteur. Deux banques de la même rue pourraient ne pas être d'accord.

### D'où vient le risque d'un fonds ?

Un fonds a un bêta de 1,1, un risque spécifique de 9 %, et le marché une volatilité de 18 %. Les **variances** s'ajoutent :

- part systématique : 1,1² × 0,18² = 0,0392 ;
- part spécifique : 0,09² = 0,0081 ;
- total : 0,0473, soit une volatilité de **21,7 %**.

Le marché explique **83 %** de la variance. Ce pourcentage porte un nom que nous croiserons au chapitre 15 : le R².

### À l'examen

::: exam-question
**Question 1.** Une action a un rendement attendu de 7 %. Ses sensibilités sont de 0,9 à la croissance et de −1,5 à l'inflation. La croissance est de 3 % alors que 2 % étaient attendus. L'inflation est de 4 %, comme prévu. L'effet propre à l'entreprise est nul. Quel est le rendement réalisé selon le modèle ?

**A.** 9,7 %\
**B.** 1,9 %\
**C.** 7,9 %\
**D.** 3,7 %
:::

::: exam-question
**Question 2.** Deux portefeuilles bien diversifiés ont le même bêta de 0,8 sur l'unique facteur. L'un a un rendement attendu de 7 %, l'autre de 8,5 %. Que prévoit l'APT ?

**A.** L'écart subsiste, car il paie le risque spécifique du second.\
**B.** On achète le second, on vend le premier, et l'écart se referme.\
**C.** On achète le premier, puisque son rendement va monter.\
**D.** L'APT ne dit rien tant que le facteur n'est pas nommé.
:::

::: exam-question
**Question 3.** Un fonds a un bêta de 0,9 sur le marché, dont la volatilité est de 20 %, et un risque spécifique de 12 %. Quelle est sa volatilité totale ?

**A.** 30,0 %\
**B.** 23,3 %\
**C.** 18,0 %\
**D.** 21,6 %
:::

::: exam-question
**Question 4.** Un modèle prévoit pour un fonds : bêta de marché 1,0, bêta SMB 0,7, bêta HML −0,4. Quel portrait est le plus fidèle ?

**A.** Des petites valeurs de croissance.\
**B.** Des grandes valeurs de croissance.\
**C.** Des grandes valeurs décotées.\
**D.** Des petites valeurs décotées.
:::

::: exam-answer
**Question 1, réponse C** *(F6)*. Seules les surprises comptent : +1 point sur la croissance, 0 sur l'inflation.

**A** : La surprise sur la croissance est de 1 point, pas de 3.\
**B** : L'inflation était attendue : sa surprise est nulle.\
**D** : Ce calcul utilise les niveaux des facteurs au lieu des surprises.
:::

::: exam-answer
**Question 2, réponse B** *(F6)*. Même sensibilité, rendements différents : le gain est sans risque et sans mise.

**A** : Un portefeuille bien diversifié n'a presque plus de risque spécifique.\
**C** : C'est le second qui est trop bon marché ; on vend le premier.\
**D** : L'absence d'arbitrage s'applique quel que soit le nom du facteur.
:::

::: exam-answer
**Question 3, réponse D** *(F6)*. √(0,18² + 0,12²) : les variances s'ajoutent.

**A** : On ajoute les variances, pas les écarts types.\
**B** : Ce calcul oublie le bêta.\
**C** : C'est la seule part systématique.
:::

::: exam-answer
**Question 4, réponse A** *(F6)*. SMB positif : petites ; HML négatif : croissance.

**B** : Il faudrait un bêta SMB négatif.\
**C** : Les deux signes seraient inversés.\
**D** : Il faudrait un bêta HML positif.
:::

::: summary
- **APT** : R = E(R) + Σ β × **surprise** du facteur + part spécifique.
- Rendement attendu = R~f~ + Σ β~k~λ~k~, parce que l'**arbitrage** corrige les écarts. Peu d'hypothèses, mais les facteurs ne sont pas nommés.
- **Fama-French** : marché, **SMB** (taille), **HML** (valeur) ; puis momentum, rentabilité, investissement.
- Couvrir un facteur : vendre bêta × montant du portefeuille qui le réplique.
- Le risque de modèle demeure.
- Risque total² = **β²σ²~facteur~ + σ²~spécifique~**. Covariance de deux actions : β~i~β~j~σ²~facteur~.
:::
