# Partie 2 : Les méthodes quantitatives {.part}

::: part-intro
Voici la partie où vous partez avec une longueur d'avance. Des moyennes, des boucles, des lois de probabilité, un peu d'apprentissage automatique : rien de tout cela ne vous est étranger. Ce qui sera nouveau, c'est ce que la finance **fait** de ces outils. Un même nombre peut se calculer de trois façons, et une seule répond à la question posée. Le poids de la matière a presque doublé en 2027 : c'est ici que vous prenez de l'avance.
:::

## Mesurer un rendement

Octave affiche fièrement : « Mon fonds a gagné 25 % l'an dernier ! » Nadia répond : « Et l'année d'avant ? — Moins 20. — Donc tu as gagné combien, en tout ? » Silence. Voyons cela.

### Le rendement sur une période

On achète une action à 20 euros. Un an plus tard, elle vaut 24 et a versé 0,60 euro de dividende.

$$ R = \frac{P_1 - P_0 + D}{P_0} = \frac{24 - 20 + 0{,}60}{20} $$

soit **{{= 4.6/20*100 ; 0}} %**. C'est le **rendement sur la période de détention** (*holding period return*, HPR). Il a deux sources : la **plus-value** (*capital gain*), ici 20 %, et le **revenu** (*income yield*), ici 3 %.

Un rendement sans durée ne veut rien dire. 23 % en un an, c'est superbe ; en dix ans, c'est maigre.

Sur plusieurs périodes, on **multiplie** les facteurs. Octave, donc : −20 % puis +25 % font 0,80 × 1,25 = **{{= 0.8*1.25 ; 2}}**. Il n'a rien gagné du tout.

### Trois moyennes, trois questions

{{let rs = [0.12, -0.08, 0.2, 0.04]}}
Un fonds rapporte 12 %, −8 %, 20 % et 4 % en quatre ans.

**La moyenne arithmétique** (*arithmetic mean*) : on additionne, on divise. {{= mean(rs)*100 ; 2}} %. Elle répond à : « si je tire **une année au hasard**, que puis-je espérer ? »

**La moyenne géométrique** (*geometric mean*) : on multiplie les facteurs, puis on prend la racine.

$$ R_G = \left[(1{,}12)(0{,}92)(1{,}20)(1{,}04)\right]^{1/4} - 1 $$

soit **{{= geometricMean(rs)*100 ; 2}} %**. Elle répond à : « à quel taux constant mon argent a-t-il **réellement** grandi ? »

**La moyenne harmonique** (*harmonic mean*) : l'inverse de la moyenne des inverses. Vous investissez 1 000 euros chaque mois, à des prix de 20, 25 et 16 euros. Combien payez-vous l'action en moyenne ?

```python
prix = [20, 25, 16]
actions = sum(1000 / p for p in prix)
print("prix moyen payé :", round(3000 / actions, 3))
print("moyenne simple  :", round(sum(prix) / 3, 3))
```

{{output}}

Quand le prix est bas, vos 1 000 euros achètent **plus** d'actions : les prix bas pèsent davantage. La moyenne harmonique le sait, la moyenne simple l'ignore. On l'utilise pour les coûts moyens et les ratios du type prix ÷ bénéfice.

::: remember
**Harmonique ≤ géométrique ≤ arithmétique.** Elles ne sont égales que si toutes les valeurs le sont. L'écart entre arithmétique et géométrique grandit avec la volatilité : environ la moitié de la variance.
:::

Vérifions cette dernière phrase. La variance du fonds est {{= sampleVariance(rs)*3/4 ; 4}} (divisée par 4) ; sa moitié fait {{= sampleVariance(rs)*3/8*100 ; 2}} point. L'écart réel : {{= (mean(rs)-geometricMean(rs))*100 ; 2}} point. Belle approximation.

Quand une valeur aberrante gâche tout, deux parades : la **moyenne tronquée** (*trimmed mean*) jette les extrêmes ; la **moyenne winsorisée** (*winsorized mean*) les remplace par la valeur limite. Deux façons de nettoyer des données.

### Ramener à l'année

Pour comparer, on **annualise**. Un placement rapporte 2 % en un trimestre :

$$ R_{an} = (1{,}02)^4 - 1 $$

soit **{{= (1.02**4-1)*100 ; 2}} %**, et non 8 %. Si la durée est de 100 jours et le gain de 3 % : 1,03^365/100^ − 1 = **{{= (1.03**(3.65)-1)*100 ; 2}} %**. Dans l'autre sens, 12 % par an font 1,12^1/12^ − 1 = {{= (1.12**(1/12)-1)*100 ; 2}} % par mois.

::: warning
Annualiser suppose que la performance va **se répéter**. Un gain de 1 % en une journée donne, annualisé, des milliers de pour cent. Le calcul est juste ; la conclusion est absurde.
:::

En composition continue, c'est plus simple encore. Un cours passe de 30 à 33 : ln(33 ÷ 30) = **{{= ln(1.1)*100 ; 2}} %**. Et les rendements continus des jours s'additionnent pour donner celui de la semaine.

### Brut, net, réel, à effet de levier

Un même placement a plusieurs rendements. L'examen adore demander **lequel**.

| Rendement | Anglais | On retire |
|-----------|---------|-----------|
| brut | *gross return* | seulement les frais de transaction |
| net | *net return* | aussi les frais de gestion |
| après impôt | *after-tax nominal* | aussi l'impôt |
| réel | *real return* | aussi l'inflation |

Pour l'inflation, on **divise**, on ne soustrait pas :

$$ 1 + r_{réel} = \frac{1 + r_{nominal}}{1 + \pi} $$

{{let nat = 0.08*(1-0.3)}}
Rendement net de 8 %, impôt de 30 %, inflation de 2 %. Après impôt : 8 × 0,70 = {{= nat*100 ; 1}} %. Réel après impôt : 1,056 ÷ 1,02 − 1 = **{{= ((1+nat)/1.02-1)*100 ; 2}} %**. Voilà ce qui augmente vraiment votre pouvoir d'achat. C'est moins excitant que 8.

**Le levier** (*leverage*). On investit 100 à soi et 50 empruntés à 4 %. L'actif rapporte 10 %.

$$ R_L = R_P + \frac{V_B}{V_E}(R_P - r_D) $$

V~B~ est la dette, V~E~ votre mise. Ici : 10 % + 0,5 × (10 % − 4 %) = **{{= 10+0.5*6 ; 0}} %**. Et si l'actif perd 10 % ? −10 % + 0,5 × (−10 % − 4 %) = **{{= -10+0.5*(-14) ; 0}} %**. Le levier n'est pas un turbo : c'est un **amplificateur**, dans les deux sens.

### Le rendement exigé, une facture détaillée

Jusqu'ici, on regardait le passé. Pour décider, on se demande ce qu'un placement **devrait** rapporter : le **rendement exigé** (*required rate of return*). C'est une facture, avec plusieurs lignes :

1. le **taux réel sans risque** : le prix de la patience ;
2. l'**inflation attendue** : le maintien du pouvoir d'achat ;
3. la **prime de défaut** : l'emprunteur peut ne pas payer ;
4. la **prime de liquidité** : je pourrais avoir du mal à revendre ;
5. la **prime d'échéance** : un prêt long bouge plus quand les taux changent.

Les deux premières lignes forment le **taux nominal sans risque**, approché par les titres d'un État solide à court terme.

Exemple. Un titre d'État à un an rapporte 3 %. À échéance égale, une petite entreprise paie 5,5 %, et son titre se revend mal ; un titre identique, mais très liquide, rapporterait 5,0 %. La prime de liquidité est de 0,5 point, la prime de défaut de 2 points.

::: question
Rendement exigé, taux d'actualisation, coût d'opportunité… On parle de la même chose ?
:::

Oui, du même nombre vu de trois fauteuils. L'investisseur l'**exige**. Le calculateur s'en sert pour **actualiser**. Et celui qui y renonce le considère comme un **coût d'opportunité** (*opportunity cost*) : ce qu'il aurait gagné ailleurs, au même risque.

Le rendement **espéré** (*expected*) est ce que vous pensez obtenir. S'il dépasse le rendement exigé, vous achetez. Toute la suite du livre est dans cette phrase.

### À l'examen

{{drill:ch004}}

::: summary
- **HPR** = (P~1~ − P~0~ + revenus) ÷ P~0~. Sur plusieurs périodes, on multiplie les (1 + R).
- **Arithmétique** : une période au hasard. **Géométrique** : la croissance réelle. **Harmonique** : un prix moyen payé. H ≤ G ≤ A.
- Annualiser : (1 + R)^périodes par an^ − 1.
- Brut → net → après impôt → réel. L'inflation se **divise**.
- Levier : R~P~ + (dette ÷ mise)(R~P~ − coût de la dette).
- Rendement exigé = taux réel + inflation + primes de défaut, de liquidité et d'échéance.
:::
