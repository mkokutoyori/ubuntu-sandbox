# Partie 3 : Analyse quantitative {.part}

::: part-intro
Deuxième livre du programme, *Quantitative Analysis*, encore 20 %. C'est la partie qui fait peur, et c'est la plus honnête de toutes : les mêmes calculs reviennent, encore et encore. Nous partirons d'une pièce de monnaie, et nous arriverons à l'apprentissage automatique. Entre les deux, chaque outil sera présenté avec un problème qui le réclame.
:::

## Les probabilités, et comment changer d'avis

Lucas Merle a une théorie : « l'alerte fraude a sonné sur ce client, donc c'est un fraudeur ». L'outil est fiable à 95 %, après tout. À la fin de ce chapitre, vous saurez pourquoi Lucas a presque sûrement **tort**.

### Le vocabulaire

- Une **expérience** a plusieurs résultats possibles. Un **événement** est un ensemble de résultats.
- Une **probabilité** est un nombre entre 0 et 1. Celles de tous les résultats possibles font 1.
- Deux événements sont **incompatibles** (*mutually exclusive*) s'ils ne peuvent pas arriver ensemble : P(A et B) = 0.
- Ils sont **indépendants** (*independent*) si l'un n'apprend rien sur l'autre : P(A et B) = P(A) × P(B).

::: warning
Incompatible n'est pas indépendant ! Si A et B ne peuvent pas arriver ensemble, apprendre que A s'est produit m'apprend **tout** sur B : il n'arrivera pas. Ce sont presque des contraires.
:::

### Trois règles

La Banque Tamarin a 100 clients. Parmi eux, 30 ont déjà payé en retard, 20 sont à découvert, et 12 sont dans les deux cas.

**« Ou ».** Combien sont en retard **ou** à découvert ? 30 + 20 = 50 ? Non : les 12 qui sont dans les deux cas ont été comptés deux fois. Il y en a 30 + 20 − 12 = **38**, soit 38 %. On additionne, puis on retire ce qu'on a compté deux fois :

$$ P(A \cup B) = P(A) + P(B) - P(A \cap B) $$

Le signe ∪ se lit « ou », le signe ∩ se lit « et ».

**« Sachant ».** Vous regardez seulement les 20 clients à découvert. Parmi eux, 12 ont déjà payé en retard : 12 ÷ 20 = **60 %**. Dans toute la banque, c'était 30 %. Savoir qu'un client est à découvert change donc votre avis. C'est la **probabilité conditionnelle** (*conditional probability*). Elle se place dans le petit monde où B est vrai :

$$ P(A \mid B) = \frac{P(A \cap B)}{P(B)} $$

La barre verticale se lit « sachant ».

**« Au total ».** On découpe selon les cas possibles, on calcule dans chacun, et l'on additionne. La barre au-dessus de B veut dire « B n'arrive pas » :

$$ P(A) = P(A \mid B)\,P(B) + P(A \mid \bar{B})\,P(\bar{B}) $$

Exemple. L'économie entre en récession avec une probabilité de 20 %. Verrières SA fait défaut avec une probabilité de 10 % en récession, de 1 % sinon. Au total : 0,10 × 0,20 + 0,01 × 0,80 = **{{= (0.1*0.2+0.01*0.8)*100 ; 1}} %**.

### Bayes : la flèche à l'envers

On connaît P(défaut sachant récession). On voudrait l'**inverse** : si Verrières vient de faire défaut, quelle est la probabilité que nous soyons en récession ? C'est la **règle de Bayes** (*Bayes' rule*) :

$$ P(B \mid A) = \frac{P(A \mid B)\,P(B)}{P(A)} $$

Ici : 0,10 × 0,20 ÷ 0,028 = **{{= 0.02/0.028*100 ; 1}} %**. Nous croyions à la récession à 20 %. Un défaut a suffi pour monter à 71 %. Bayes, c'est la façon rationnelle de **changer d'avis**.

- 20 % : la probabilité **a priori** (*prior*) ;
- 71 % : la probabilité **a posteriori** (*posterior*).

### Lucas et l'alerte fraude

Un client sur mille est un fraudeur. L'outil sonne pour 95 % des fraudeurs, mais aussi pour 5 % des honnêtes gens. Il sonne. Que vaut l'alerte ?

::: question
Bah, 95 % !
:::

Plutôt que la formule, prenons **100 000 clients** et comptons :

| | L'alerte sonne | Elle se tait | Total |
|---|---:|---:|---:|
| Fraudeurs | 95 | 5 | 100 |
| Honnêtes | 4 995 | 94 905 | 99 900 |
| **Total** | **5 090** | 94 910 | 100 000 |

Sur 5 090 alertes, 95 fraudeurs : **{{= 95/5090*100 ; 1}} %**. Plus de 98 % des clients signalés sont honnêtes ! L'outil n'est pas mauvais. Les fraudeurs sont simplement **rares**, et une petite erreur sur beaucoup d'honnêtes gens fait beaucoup de monde.

::: remember
Une question de Bayes ? Imaginez **100 000 cas** et remplissez le tableau. Plus d'erreur de sens, et pas de formule à retenir.
:::

### L'indépendance conditionnelle

Un piège discret du programme : deux événements peuvent être **dépendants**, et devenir **indépendants** une fois un troisième connu. Les défauts de deux entreprises semblent liés… parce qu'elles souffrent toutes deux de la récession. **Sachant** que l'économie va bien (ou mal), l'un n'apprend plus rien sur l'autre. On parle d'**indépendance conditionnelle** (*conditional independence*). Le modèle de crédit que nous verrons au chapitre 34 repose tout entier sur cette idée.

### Talent ou chance ? Bayes, trois années de suite

Un gérant a battu le marché trois années d'affilée. Un génie ? Supposons que 10 % des gérants soient vraiment bons, et battent le marché 7 années sur 10. Les autres tirent à pile ou face.

{{let xg = 0.1*0.7**3}}
{{let xb = 0.9*0.5**3}}
| | Part au départ | Trois succès | Produit |
|---|:---:|:---:|:---:|
| Bon | 0,10 | 0,7³ = {{= 0.7**3 ; 3}} | {{= xg ; 4}} |
| Ordinaire | 0,90 | 0,5³ = {{= 0.5**3 ; 3}} | {{= xb ; 4}} |
| **Total** | | | **{{= xg+xb ; 4}}** |

Probabilité qu'il soit bon : {{= xg ; 4}} ÷ {{= xg+xb ; 4}} = **{{= xg/(xg+xb)*100 ; 1}} %**. Trois ans de triomphe, et il y a encore trois chances sur quatre pour qu'il soit… ordinaire.

Le tableau à quatre colonnes ci-dessus résout **toutes** les questions de Bayes : la part de départ, la probabilité de ce que l'on a vu, le produit, et la division par le total. On peut même recommencer : la probabilité a posteriori d'aujourd'hui devient la probabilité a priori de l'année prochaine.

### L'indépendance conditionnelle, en chiffres

Deux entreprises font chacune défaut avec une probabilité de 10 % en récession et de 1 % sinon. La récession a une probabilité de 20 %. **Une fois l'état de l'économie connu**, elles sont indépendantes.

- Défaut de l'une : {{= 0.028*100 ; 1}} %, nous l'avons calculé.
- Défaut des **deux** : 0,10² × 0,20 + 0,01² × 0,80 = **{{= (0.01*0.2+0.0001*0.8)*100 ; 3}} %**.
- Si elles étaient tout simplement indépendantes : 0,028² = **{{= 0.028**2*100 ; 3}} %**.

Le vrai chiffre est presque **trois fois** plus grand. Personne n'a pourtant copié sur personne : elles ont seulement la même météo. Voilà la corrélation des défauts, fabriquée sous vos yeux.

### À l'examen

{{drill:ch11}}

::: summary
- **Ou** : P(A) + P(B) − P(A et B). **Indépendants** : P(A et B) = P(A)P(B). **Incompatibles** : P(A et B) = 0.
- **Sachant** : P(A et B) ÷ P(B). **Au total** : on découpe et on additionne.
- **Bayes** renverse la condition. En pratique : 100 000 cas et un tableau.
- Un événement **rare** donne beaucoup de fausses alertes, même avec un bon test.
:::
