## Prévoir les comptes de l'année prochaine

Toute cette partie parlait du passé. Mais quand vous achetez une action aujourd'hui, les bénéfices de l'an dernier ont déjà été distribués ou réinvestis. Vous payez ceux qui viendront. Il faut donc les estimer.

Personne ne connaît l'avenir. On peut pourtant faire mieux que deviner : dire clairement ce que l'on suppose, en déduire les comptes de l'année suivante, puis regarder ce qui se passe si l'on s'est trompé. C'est ce que l'on appelle un **modèle**. Nous allons en écrire un petit pour Merisier.

### Tout part des ventes

Le point de départ est la remarque qui terminait le chapitre précédent. Si Merisier vend plus de vélos, elle achète plus de pièces, garde plus de stock et attend plus d'argent de ses clients. La plupart des lignes suivent donc les ventes. Un modèle construit ainsi s'appelle un modèle **pro forma fondé sur les ventes** (*sales-based pro forma model*). « Pro forma » signifie ici « comptes tels qu'ils seraient si nos hypothèses se réalisaient ».

On suit l'ordre du compte de résultat, puis celui du bilan.

1. Prévoir les **ventes**.
2. Prévoir le **coût des ventes**, en pourcentage des ventes.
3. Prévoir les frais **commerciaux et administratifs**, dont une partie est fixe.
4. Prévoir les **intérêts**, à partir de la dette.
5. Prévoir l'**impôt**, avec le taux effectif du chapitre 35.
6. Prévoir les stocks, les créances et les dettes envers les fournisseurs, avec les délais du chapitre 37.
7. Prévoir les achats de **machines** et leur amortissement.
8. Assembler le tout et vérifier que le **bilan s'équilibre**. S'il manque de l'argent, il faudra emprunter ; s'il en reste, la trésorerie augmente.

### Estimer les ventes

On peut s'y prendre de deux manières.

En partant **d'en haut** (*top-down*) : l'économie du pays devrait croître de 2 %, le marché du vélo grandit d'habitude un peu plus vite, et Merisier y gagne des parts de marché. On descend de l'économie vers l'entreprise.

En partant **d'en bas** (*bottom-up*) : Merisier a 40 magasins, chacun vend tant de vélos à tel prix. On additionne.

Les bons analystes font les deux (approche **hybride**) et cherchent à comprendre la différence. Si l'on obtient +10 % d'un côté et +3 % de l'autre, l'une des hypothèses est fausse.

Il est aussi utile de se demander d'où viendra la croissance : plus de vélos vendus (le **volume**), des vélos plus chers (le **prix**), davantage de modèles haut de gamme (le **mix**), ou un taux de change favorable.

### Si les coûts augmentent, qui paie ?

Le prix de l'acier monte de 10 %. L'acier représente 30 % du coût des ventes de Merisier, soit {{= 0.3*b.costOfSales ; 1}} millions. La facture augmente donc de {{= 0.03*b.costOfSales ; 2}} millions.

Si Merisier **garde ses prix**, sa marge brute passe de 82 à 82 − {{= 0.03*b.costOfSales ; 2}} = {{= 82-0.03*118 ; 2}} millions, soit de 41,0 à {{= (82-0.03*118)/200*100 ; 1}} % des ventes. Si elle veut tout **répercuter** sur les clients, elle doit augmenter ses prix de {{= 0.03*118 ; 2}} ÷ 200 = {{= 0.03*118/200*100 ; 1}} %. Mais les clients resteront-ils ? Si une hausse de 1 % fait perdre 2 % des ventes en volume, l'opération se retourne contre elle.

Pour en juger, il faut comprendre le rapport de force entre l'entreprise et ce qui l'entoure. L'économiste Michael Porter a proposé de passer en revue **cinq forces**. Appliquons-les à Merisier.

- La **rivalité** entre concurrents : se fait-on la guerre des prix ? Assez, oui.
- Les **nouveaux entrants** : est-il facile de créer une marque de vélos ? Oui, il en naît chaque année.
- Les **substituts** : que peut faire un client qui renonce au vélo ? Prendre une trottinette ou le bus.
- Le **pouvoir des clients** : peuvent-ils aller ailleurs ? Facilement, sauf les plus fidèles.
- Le **pouvoir des fournisseurs** : peut-on s'en passer ? Il n'y a que quelques fabricants de moteurs électriques.

Plus ces forces sont puissantes, plus il est difficile de garder ses marges. Pour Merisier, elles le sont assez : supposons qu'elle ne pourra répercuter qu'une partie de la hausse.

### Écrire le modèle

Voici nos hypothèses pour 2027, dans le cas que nous jugeons le plus probable. Ventes : +10 %. Coût des ventes : 59 % des ventes. Frais commerciaux : 20 %. Recherche : 3,5 %. Amortissement : 11. Intérêts : 5,5. Impôt : 25 %. Stocks et créances, moins les dettes fournisseurs : 17 % des ventes, contre 34 millions aujourd'hui. Achats de machines : 20. Dividendes : 7.

Le programme en tire le résultat opérationnel, le résultat net, le flux d'exploitation et la somme à emprunter. Nous le lançons aussi avec des hypothèses plus pessimistes et plus optimistes.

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

{{output}}

Comparons le scénario prudent au scénario central. Les ventes ne baissent que de 6 %, mais le bénéfice net chute d'environ 30 %. Pourquoi un tel écart ?

Il y a deux raisons. D'abord, le coût des ventes prend deux points de plus : sur 206 millions de ventes, cela retire environ 4 millions. Ensuite, avec moins de ventes, l'amortissement et les intérêts restent les mêmes. Ils pèsent donc plus lourd. Plus une entreprise a de charges fixes, plus une petite variation des ventes provoque une grosse variation du bénéfice. On appelle cela un **effet de levier**, et nous y reviendrons au chapitre 44.

::: remember
Un modèle ne donne pas l'avenir. Il montre **à quelle hypothèse le résultat est le plus sensible**. Ici, c'est le coût des ventes. C'est donc là qu'il faut concentrer ses recherches : interroger des fournisseurs, suivre le prix de l'acier.
:::

### Jusqu'où prévoir ?

Prévoir l'an prochain est difficile ; prévoir dans dix ans, année par année, n'a guère de sens. On choisit donc une période de prévision détaillée. Merisier étant une entreprise **cyclique** (chapitre 19), il faut couvrir au moins un cycle économique entier. Sinon, on risque de prolonger indéfiniment une année exceptionnelle.

Pour ce qui vient après, on se contente d'une seule valeur globale, la **valeur terminale**. On la calcule à partir d'un bénéfice **normalisé**, celui d'une année ni bonne ni mauvaise. Nous apprendrons à le faire au chapitre 51.

Et l'on garde en tête qu'une nouvelle technologie ou une nouvelle loi peut tout changer. Une courbe du passé ne montre jamais ces **points d'inflexion**.

### Les erreurs que commet l'analyste lui-même

Un modèle parfait peut donner un mauvais résultat si celui qui le remplit se trompe de façon systématique. Les psychologues ont identifié plusieurs de ces erreurs. En voici cinq, et ce qui permet de les limiter.

**L'excès de confiance** (*overconfidence*). Vous annoncez des ventes « entre 218 et 222 millions » alors que la réalité peut aller de 190 à 240. Remède : noter ses prévisions, les comparer plus tard à la réalité, et élargir ses fourchettes en conséquence.

**L'illusion de contrôle.** Vous ajoutez quarante onglets à votre feuille de calcul et vous vous sentez plus sûr de vous. Le modèle n'est pas meilleur pour autant. Remède : ne garder que les variables qui comptent.

**Le conservatisme** (*conservatism*). Une mauvaise nouvelle tombe, et vous baissez votre prévision de 1 % alors qu'il faudrait la baisser de 10. Vous restez attaché à votre premier chiffre. Remède : refaire de temps en temps l'estimation à partir de zéro.

**La représentativité** (*representativeness*). « Cette jeune entreprise me rappelle un géant du Web à ses débuts. » Oui, comme des milliers d'autres qui ont disparu. Remède : partir du taux de réussite habituel, comme avec la formule de Bayes au chapitre 9.

**Le biais de confirmation** (*confirmation bias*). Vous lisez volontiers les articles qui vous donnent raison. Remède : chercher activement les arguments contraires.

### À l'examen

{{drill:ch038}}

::: summary
- Un modèle fondé sur les ventes suit l'ordre des comptes : ventes, coûts, intérêts, impôt, stocks et créances, machines, puis équilibre du bilan.
- Ventes estimées d'en haut (*top-down*), d'en bas (*bottom-up*), ou les deux. Croissance = volume, prix, mix, change.
- Cinq forces de Porter : rivaux, nouveaux entrants, substituts, clients, fournisseurs. Plus elles sont fortes, moins on peut répercuter une hausse des coûts.
- Un modèle sert à trouver les hypothèses auxquelles le résultat est **sensible**.
- Horizon : au moins un cycle complet pour une entreprise cyclique, puis une valeur terminale à partir d'un bénéfice normalisé.
- Biais : excès de confiance, illusion de contrôle, conservatisme, représentativité, confirmation.
:::
