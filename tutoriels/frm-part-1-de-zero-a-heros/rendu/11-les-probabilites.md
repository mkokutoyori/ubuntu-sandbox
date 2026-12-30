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

Exemple. L'économie entre en récession avec une probabilité de 20 %. Verrières SA fait défaut avec une probabilité de 10 % en récession, de 1 % sinon. Au total : 0,10 × 0,20 + 0,01 × 0,80 = **2,8 %**.

### Bayes : la flèche à l'envers

On connaît P(défaut sachant récession). On voudrait l'**inverse** : si Verrières vient de faire défaut, quelle est la probabilité que nous soyons en récession ? C'est la **règle de Bayes** (*Bayes' rule*) :

$$ P(B \mid A) = \frac{P(A \mid B)\,P(B)}{P(A)} $$

Ici : 0,10 × 0,20 ÷ 0,028 = **71,4 %**. Nous croyions à la récession à 20 %. Un défaut a suffi pour monter à 71 %. Bayes, c'est la façon rationnelle de **changer d'avis**.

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

Sur 5 090 alertes, 95 fraudeurs : **1,9 %**. Plus de 98 % des clients signalés sont honnêtes ! L'outil n'est pas mauvais. Les fraudeurs sont simplement **rares**, et une petite erreur sur beaucoup d'honnêtes gens fait beaucoup de monde.

::: remember
Une question de Bayes ? Imaginez **100 000 cas** et remplissez le tableau. Plus d'erreur de sens, et pas de formule à retenir.
:::

### L'indépendance conditionnelle

Un piège discret du programme : deux événements peuvent être **dépendants**, et devenir **indépendants** une fois un troisième connu. Les défauts de deux entreprises semblent liés… parce qu'elles souffrent toutes deux de la récession. **Sachant** que l'économie va bien (ou mal), l'un n'apprend plus rien sur l'autre. On parle d'**indépendance conditionnelle** (*conditional independence*). Le modèle de crédit que nous verrons au chapitre 34 repose tout entier sur cette idée.

### Talent ou chance ? Bayes, trois années de suite

Un gérant a battu le marché trois années d'affilée. Un génie ? Supposons que 10 % des gérants soient vraiment bons, et battent le marché 7 années sur 10. Les autres tirent à pile ou face.

| | Part au départ | Trois succès | Produit |
|---|:---:|:---:|:---:|
| Bon | 0,10 | 0,7³ = 0,343 | 0,0343 |
| Ordinaire | 0,90 | 0,5³ = 0,125 | 0,1125 |
| **Total** | | | **0,1468** |

Probabilité qu'il soit bon : 0,0343 ÷ 0,1468 = **23,4 %**. Trois ans de triomphe, et il y a encore trois chances sur quatre pour qu'il soit… ordinaire.

Le tableau à quatre colonnes ci-dessus résout **toutes** les questions de Bayes : la part de départ, la probabilité de ce que l'on a vu, le produit, et la division par le total. On peut même recommencer : la probabilité a posteriori d'aujourd'hui devient la probabilité a priori de l'année prochaine.

### L'indépendance conditionnelle, en chiffres

Deux entreprises font chacune défaut avec une probabilité de 10 % en récession et de 1 % sinon. La récession a une probabilité de 20 %. **Une fois l'état de l'économie connu**, elles sont indépendantes.

- Défaut de l'une : 2,8 %, nous l'avons calculé.
- Défaut des **deux** : 0,10² × 0,20 + 0,01² × 0,80 = **0,208 %**.
- Si elles étaient tout simplement indépendantes : 0,028² = **0,078 %**.

Le vrai chiffre est presque **trois fois** plus grand. Personne n'a pourtant copié sur personne : elles ont seulement la même météo. Voilà la corrélation des défauts, fabriquée sous vos yeux.

### À l'examen

::: exam-question
**Question 1.** Un modèle signale 80 % des entreprises qui feront défaut dans l'année, et 10 % de celles qui ne feront pas défaut. Le taux de défaut est de 2 %. Une entreprise est signalée. Quelle est la probabilité qu'elle fasse défaut ?

**A.** 1,6 %\
**B.** 14,0 %\
**C.** 88,9 %\
**D.** 80,0 %
:::

::: exam-question
**Question 2.** P(A) = 0,4, P(B) = 0,3, et la probabilité que l'un des deux au moins se produise est de 0,58. Que peut-on dire de A et B ?

**A.** Ils sont indépendants.\
**B.** Ils sont dépendants.\
**C.** On ne peut pas conclure.\
**D.** Ils sont incompatibles.
:::

::: exam-question
**Question 3.** Une urne contient deux dés. L'un est normal, l'autre porte un six sur trois faces. On tire un dé au hasard, on le lance deux fois : deux six. Quelle est la probabilité que ce soit le dé truqué ?

**A.** 50,0 %\
**B.** 75,0 %\
**C.** 25,0 %\
**D.** 90,0 %
:::

::: exam-question
**Question 4.** Deux événements ont chacun une probabilité de 0,3 et sont incompatibles. Que vaut P(A sachant B), et sont-ils indépendants ?

**A.** 0,3 ; oui.\
**B.** 0,09 ; oui.\
**C.** 0 ; non.\
**D.** 1 ; non.
:::

::: exam-answer
**Question 1, réponse B** *(Q1)*. Sur 100 000 entreprises : 1 600 bons signaux et 9 800 fausses alertes, donc 1 600 ÷ 11 400.

**A** : C'est la probabilité d'être signalée ET de faire défaut, sans diviser par celle d'être signalée.\
**C** : Ce calcul applique les fausses alertes aux 2 % de défauts au lieu des 98 % d'entreprises saines.\
**D** : C'est la probabilité d'être signalée sachant le défaut, soit la condition inverse.
:::

::: exam-answer
**Question 2, réponse A** *(Q1)*. P(A et B) = 0,4 + 0,3 − 0,58 = 0,12, et le produit 0,4 × 0,3 donne aussi 0,12 : c'est la définition de l'indépendance.

**B** : La probabilité conjointe égale le produit : l'un n'apprend rien sur l'autre.\
**C** : Les trois probabilités suffisent à calculer P(A et B).\
**D** : Il faudrait P(A et B) = 0, donc une réunion à 0,70.
:::

::: exam-answer
**Question 3, réponse D** *(Q1)*. Deux chemins mènent à deux six : ½ × ¼ avec le dé truqué, ½ × 1/36 avec le dé normal. La part du truqué est ½ × ¼ ÷ (½ × ¼ + ½ × 1/36).

**A** : C'est la probabilité avant d'avoir lancé le dé.\
**B** : C'est la réponse après un seul six.\
**C** : C'est la probabilité de deux six avec le dé truqué.
:::

::: exam-answer
**Question 4, réponse C** *(Q1)*. Si B s'est produit, A est impossible : B renseigne totalement sur A.

**A** : Ce serait le cas d'événements indépendants, qui peuvent arriver ensemble.\
**B** : C'est la probabilité que deux événements indépendants arrivent ensemble.\
**D** : Ce serait le cas si B entraînait toujours A.
:::

::: summary
- **Ou** : P(A) + P(B) − P(A et B). **Indépendants** : P(A et B) = P(A)P(B). **Incompatibles** : P(A et B) = 0.
- **Sachant** : P(A et B) ÷ P(B). **Au total** : on découpe et on additionne.
- **Bayes** renverse la condition. En pratique : 100 000 cas et un tableau.
- Un événement **rare** donne beaucoup de fausses alertes, même avec un bon test.
:::
