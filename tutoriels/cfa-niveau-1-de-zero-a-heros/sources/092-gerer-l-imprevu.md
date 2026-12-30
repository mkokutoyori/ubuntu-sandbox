## Gérer l'imprévu

Gérer le risque, ce n'est pas l'**éviter**. Un navire est plus sûr au port, mais ce n'est pas pour cela qu'on construit des navires.

### Définir

La **gestion des risques** (*risk management*) : décider quel risque on **veut**, mesurer celui que l'on **a**, et ajuster le second au premier. Ni minimiser, ni prédire.

- **Risque** (*risk*) : l'incertitude elle-même.
- **Exposition** (*risk exposure*) : à quel point elle peut vous toucher.

### Le cadre

1. **gouvernance** ;
2. **identification et mesure** ;
3. **infrastructure** : données, modèles, gens. (Vous !) ;
4. **politiques et procédures** ;
5. **surveillance**, atténuation ;
6. **communication** ;
7. **analyse stratégique** : quels risques nous rapportent vraiment ?

### La gouvernance

Elle vient d'**en haut**. Le conseil fixe la direction : c'est la gouvernance des risques à l'échelle de l'**entreprise** (*enterprise risk management*), et non chacun dans son coin. Un **responsable des risques** (*chief risk officer*), avec un accès direct au sommet, et un **comité**.

Il fixe la **tolérance au risque** (*risk tolerance*) : quelles pertes pouvons-nous supporter, et lesquelles, non ? À décider **avant** la crise. Elle dépend des objectifs, du savoir-faire, de la capacité d'adaptation, de l'environnement.

Puis le **budget de risque** (*risk budgeting*) la traduit en nombres et la **répartit** : tant de bêta, tant de VaR, tant de duration, par équipe. Son vrai mérite : obliger à **choisir**. Un risque pris ici ne peut plus l'être là. Vous connaissez les quotas.

### La carte des risques

| **Financiers** | **Non financiers** |
|----------------|---------------------|
| **marché** : prix, taux, change | **règlement** : je livre, l'autre non |
| **crédit** : on ne me paie pas | **modèle** : la formule est fausse, ou mal utilisée |
| **liquidité** : je vends, mais à quel prix ? | **opérationnel** : gens, procédures, systèmes, **cyberattaques** |
| | **juridique, réglementaire, fiscal** |
| | **solvabilité** : plus d'argent, bien que « rentable » |
| | **extrême** (*tail risk*) : plus fréquent que ne le dit la loi normale |

Et pour une personne : la **mortalité** (mourir trop tôt) et la **longévité** (vivre plus longtemps que son épargne).

**Ils interagissent**, et c'est là le danger. Un marché chute → les marges sont appelées → il faut vendre → la liquidité manque → une contrepartie fait défaut → un procès. Une cascade de pannes : chaque composant avait passé ses tests unitaires.

### Mesurer

- **écart type**, **bêta**, **duration** ;
- dérivés : **delta** (sensibilité au sous-jacent), **gamma** (sensibilité du delta), **vega** (à la volatilité), **rho** (au taux) ;
- **valeur en risque** (*value at risk*, VaR) : « une VaR à 5 % sur un jour de 3 millions » veut dire : 5 % du temps, on perd **au moins** 3 millions. Ce n'est **pas** la perte maximale !
- **VaR conditionnelle** (*CVaR*, *expected shortfall*) : la perte **moyenne** dans ces mauvais jours ;
- **scénarios** et **tests de résistance** (*stress tests*) : et si 2008 revenait ?

{{let vr = (1.645*1.2-0.03)*50/100}}
Portefeuille de 50 millions, rendement quotidien moyen de 0,03 %, écart type de 1,2 %, loi normale. VaR à 5 % : (1,645 × 1,2 − 0,03) % × 50 = **{{= vr ; 2}} million**.

```python
import random
random.seed(7)
jours = sorted(random.gauss(0.0003, 0.012) * (1 if random.random() > 0.03 else 4) for _ in range(100_000))
seuil = len(jours) // 20
print(f"VaR à 5 % : {-jours[seuil] * 50:.2f} M")
print(f"perte moyenne au-delà : {-sum(jours[:seuil]) / seuil * 50:.2f} M")
print(f"pire jour : {-jours[0] * 50:.2f} M")
```

{{output}}

Trois jours sur cent, la volatilité est multipliée par quatre. La VaR ne change presque pas. Le pire jour, si. Voilà ce que la VaR ne dit pas.

### Agir

Quatre réponses :

| | Exemple |
|---|---------|
| **Prévenir, éviter** | ne pas investir dans ce pays |
| **Accepter** (*self-insurance*, diversification) | mettre une réserve de côté |
| **Transférer** (*risk transfer*) | une **assurance** |
| **Déplacer** (*risk shifting*) | un **dérivé** : change la distribution des résultats |

Comment choisir ? Comparer le **coût** et le **bénéfice**, à la lumière de la tolérance. On garde les risques que l'on sait gérer et qui rapportent. On se débarrasse des autres. Merisier garde le risque de concevoir de mauvais vélos : c'est son métier. Celui du cours de l'aluminium, non.

### À l'examen

{{drill:ch092}}

::: summary
- Gérer le risque : aligner le risque **pris** sur le risque **voulu**. Pas le minimiser.
- Gouvernance d'en haut → tolérance → **budget de risque**.
- Financiers : marché, crédit, liquidité. Les autres : opérationnel, modèle, juridique, solvabilité… Ils **interagissent**.
- **VaR** : perte **minimale** dans les pires x %. **CVaR** : moyenne au-delà.
- Éviter, accepter, **transférer** (assurance), **déplacer** (dérivé).
:::
