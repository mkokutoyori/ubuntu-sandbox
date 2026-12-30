## Construire le modèle

Jusqu'ici, nous avons lu le passé. Le comité, lui, achète le futur. Il est temps d'écrire un petit programme : en entrée, des hypothèses ; en sortie, les comptes de 2027. On appelle cela un **modèle pro forma**, fondé sur les ventes (*sales-based pro forma model*).

### Les huit gestes

1. prévoir les **ventes** ;
2. prévoir le **coût des ventes**, en % des ventes ;
3. prévoir les frais **commerciaux et administratifs** : une partie fixe, une partie variable ;
4. prévoir les **intérêts**, d'après la dette ;
5. prévoir l'**impôt**, avec le taux effectif ;
6. prévoir le **besoin en fonds de roulement**, avec les délais du chapitre 37 ;
7. prévoir le **capex** et l'amortissement ;
8. assembler, et vérifier que le bilan **s'équilibre**.

L'inconnue qui ferme le système est souvent la trésorerie ou la dette.

### Prévoir les ventes

- **Descendante** (*top-down*) : l'économie croît de 2 %, le marché du vélo 1,5 fois plus vite, Merisier gagne un peu de part de marché…
- **Ascendante** (*bottom-up*) : 40 magasins × ventes par magasin ; ou volumes × prix, produit par produit.
- **Hybride** : les deux, et l'on discute l'écart.

La hausse des ventes se décompose toujours en **volume**, **prix**, **mix** (vend-on plus de modèles chers ?) et **change**.

### L'inflation entre dans l'atelier

Le prix de l'acier monte de 10 %. L'acier pèse 30 % du coût des ventes, soit 35,4 M€. Que peut faire Merisier ?

- **ne rien répercuter** : le coût monte de 3,54 M€, la marge brute tombe de 41,0 à 39,2 % ;
- **tout répercuter** : il faut monter les prix de 1,8 %. Mais les clients suivront-ils ?

La réponse dépend du **pouvoir de négociation**, et l'outil pour en juger s'appelle les **cinq forces de Porter** :

| Force | Question | Merisier |
|-------|----------|----------|
| Rivalité | se bat-on à coups de prix ? | assez forte |
| Nouveaux entrants | est-ce facile d'entrer ? | des marques naissent chaque année |
| Substituts | que faire d'autre ? | trottinette, bus |
| Pouvoir des clients | peuvent-ils partir ? | oui, sauf les fidèles |
| Pouvoir des fournisseurs | peut-on s'en passer ? | peu de fabricants de moteurs |

Plus ces forces sont **vives**, plus il est difficile de garder ses marges. L'**élasticité** de la demande complète : si +1 % de prix fait perdre 2 % des volumes, monter les prix réduit les ventes.

### Écrire le programme

Hypothèses de base pour 2027 : ventes +10 % ; coût des ventes à 59 % ; frais commerciaux à 20 % ; recherche à 3,5 % ; amortissement de 11 ; intérêts de 5,5 ; impôt de 25 % ; fonds de roulement à 17 % des ventes ; capex de 20 ; dividende de 7.

```python
def projeter(croissance=0.10, cout=0.59):
    ventes = 200 * (1 + croissance)
    ebit = ventes * (1 - cout - 0.20 - 0.035) - 11
    net = (ebit - 5.5) * 0.75
    variation_bfr = 0.17 * ventes - 34
    cfo = net + 11 - variation_bfr
    besoin = 20 + 7 - cfo
    return ventes, ebit, net, cfo, besoin

for nom, g, c in [("prudent", 0.03, 0.61), ("central", 0.10, 0.59), ("optimiste", 0.15, 0.58)]:
    v, e, n, f, b = projeter(g, c)
    print(f"{nom:<10} ventes {v:5.0f} | EBIT {e:4.1f} | net {n:4.1f} | CFO {f:4.1f} | à financer {b:4.1f}")
```

```text
prudent    ventes   206 | EBIT 20.9 | net 11.6 | CFO 21.6 | à financer  5.4
central    ventes   220 | EBIT 27.5 | net 16.5 | CFO 24.1 | à financer  2.9
optimiste  ventes   230 | EBIT 31.5 | net 19.5 | CFO 25.4 | à financer  1.6
```

Trois scénarios, trois avenirs. Dans le scénario prudent, sept points de croissance en moins et deux points de coût en plus suffisent à faire fondre le bénéfice. Les deux chocs n'ont pas le même poids. Deux points de coût, sur 206 de ventes, retirent environ 4 à l'EBIT, d'un seul coup. Le recul des ventes agit autrement : la plupart des coûts baissent avec elles, mais l'amortissement et les intérêts, eux, ne bougent pas. C'est l'**effet de levier** des coûts fixes : plus ils sont lourds, plus un petit choc sur les ventes en fait un gros sur le bénéfice.

::: remember
Un modèle ne donne pas **la** réponse. Il dit à quelle hypothèse la réponse est **sensible**. C'est elle qu'il faut aller vérifier sur le terrain.
:::

### Jusqu'où prévoir ?

L'**horizon explicite** dépend de la durée de détention, de la cyclicité et de la clarté du futur. Pour une entreprise cyclique, il faut couvrir un **cycle entier**, sinon on prolonge un sommet pour l'éternité. Au-delà, on résume le reste en une **valeur terminale**, à partir d'un bénéfice **normalisé**, de milieu de cycle.

Et l'on se méfie des **points d'inflexion** : une technologie, une loi, un concurrent. Le passé n'annonce aucun d'eux.

### Déboguer l'analyste

Le composant le moins fiable du modèle est assis devant l'écran.

| Biais | Symptôme | Correctif |
|-------|----------|-----------|
| **Excès de confiance** (*overconfidence*) | des fourchettes trop étroites | noter ses prévisions, comparer aux résultats, élargir |
| **Illusion de contrôle** | un modèle de 40 onglets, pour se rassurer | ne garder que les variables qui comptent |
| **Conservatisme** (ancrage, *anchoring*) | on ajuste trop peu après une nouvelle | reconstruire à partir de zéro, de temps en temps |
| **Représentativité** (*representativeness*) | « cette jeune pousse ressemble à un géant » | partir du **taux de base** : combien y arrivent ? |
| **Confirmation** | on ne lit que ce qui nous donne raison | chercher activement l'avis contraire |

Octave coche à peu près toutes les cases. Le reconnaître est déjà un progrès.

### À l'examen

::: exam-question
**Question 1.** Une entreprise vend pour 400, avec un coût des ventes de 240. Ses coûts montent de 5 %, et elle augmente ses prix de 2 %, à volume égal. Quelle est sa nouvelle marge brute, en % des ventes ?

**A.** 38,2 %\
**B.** 40,0 %\
**C.** 41,2 %
:::

::: exam-question
**Question 2.** Un analyste prévoit les ventes d'une chaîne à partir du nombre de magasins et des ventes par magasin. Quelle approche suit-il ?

**A.** Ascendante (*bottom-up*)\
**B.** Hybride\
**C.** Descendante (*top-down*)
:::

::: exam-question
**Question 3.** Une mauvaise nouvelle paraît, et l'analyste abaisse à peine sa prévision. Quel biais le menace ?

**A.** L'illusion de contrôle\
**B.** La représentativité\
**C.** Le conservatisme
:::

::: exam-question
**Question 4.** Sur quel horizon prévoir explicitement les résultats d'un sidérurgiste très cyclique ?

**A.** Le prochain trimestre seulement\
**B.** Au moins un cycle économique complet\
**C.** La plus longue durée possible, sans valeur terminale
:::

::: exam-answer
**Question 1, réponse A** *(C12)*. (408 − 252) ÷ 408.

**B** : C'est la marge de départ.\
**C** : On a oublié la hausse des coûts.
:::

::: exam-answer
**Question 2, réponse A** *(C12)*. Il part de l'entreprise elle-même.

**B** : Il combinerait les deux points de vue.\
**C** : Il partirait de l'économie ou du marché dans son ensemble.
:::

::: exam-answer
**Question 3, réponse C** *(C12)*. Il reste ancré à sa première estimation.

**A** : Elle pousse à compliquer le modèle pour se rassurer.\
**B** : Elle consiste à juger par ressemblance, en oubliant les fréquences réelles.
:::

::: exam-answer
**Question 4, réponse B** *(C12)*. On évite ainsi de prolonger un sommet ou un creux.

**A** : Il ne dirait rien du niveau normal des bénéfices.\
**C** : La précision des années lointaines est illusoire.
:::

::: summary
- Modèle fondé sur les ventes : ventes → coûts → intérêts → impôt → fonds de roulement → capex → bilan équilibré.
- *Top-down*, *bottom-up*, hybride. Croissance = volume, prix, mix, change.
- Porter : plus les cinq forces sont vives, plus il est dur de répercuter une hausse de coûts.
- Horizon : au moins un cycle entier pour une cyclique, puis valeur terminale normalisée.
- Biais : confiance excessive, contrôle, conservatisme, représentativité, confirmation ; à chacun son correctif.
:::
