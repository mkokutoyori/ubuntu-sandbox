## Chance ou talent ? Les tests d'hypothèse

Un gérant a une nouvelle stratégie. Pendant 36 mois, elle a rapporté en moyenne 0,4 % de plus par mois que l'indice. Il est convaincu d'avoir trouvé quelque chose. Mais une pièce de monnaie bien équilibrée peut donner sept fois pile sur dix lancers, sans que personne n'ait de talent particulier. Et si son avantage n'était que de la chance ?

Au chapitre précédent, nous avons appris à mesurer l'incertitude d'une moyenne. Nous allons maintenant nous en servir pour **décider**. La méthode s'appelle un **test d'hypothèse** (*hypothesis test*). Elle est la même pour toutes les questions de ce genre, et vous la rencontrerez jusque dans les essais de médicaments.

### Un raisonnement de tribunal

Au tribunal, on suppose l'accusé innocent, puis on examine les preuves. Si elles rendent l'innocence vraiment difficile à croire, on le condamne. Sinon, on le relâche.

Un test fait la même chose. On suppose d'abord qu'**il ne se passe rien** : la stratégie du gérant ne vaut rien, et son avantage véritable est de 0 %. Puis on se demande : si c'était vrai, serait-il étonnant d'observer une moyenne de 0,4 % sur 36 mois ? Si c'est très étonnant, on abandonne la supposition. Si ce n'est pas étonnant, on ne peut rien reprocher au hasard.

La supposition de départ s'appelle l'**hypothèse nulle** (*null hypothesis*), notée H~0~. Ici, H~0~ : « le véritable avantage est nul ». Ce que l'on conclut si on la rejette s'appelle l'**hypothèse alternative** (*alternative hypothesis*), notée H~a~ : « l'avantage n'est pas nul ». Le signe « égal » est toujours du côté de H~0~.

### Est-ce étonnant ? La statistique t

Les 36 rendements du gérant ont un écart type de 1,8 %. L'erreur standard est donc 1,8 ÷ √36 = 0,3 %. Autrement dit, même si la stratégie ne valait rien, sa moyenne sur 36 mois s'écarterait typiquement de zéro d'environ 0,3 %, par le seul jeu du hasard.

Elle s'en écarte de 0,4 %. À combien d'erreurs standards est-ce ? 0,4 ÷ 0,3 = **1,33**.

$$ t = \frac{\bar X - \mu_0}{s/\sqrt n} = \frac{0{,}4 - 0}{1{,}8/6} $$

X̄ est la moyenne observée, μ~0~ la valeur supposée par H~0~, et le dénominateur l'erreur standard. Ce nombre t s'appelle la **statistique de test**. Il répond à la question « à quelle distance de l'hypothèse sommes-nous, comptée en erreurs standards ? ».

À partir de quand est-ce trop loin ? Il faut fixer une limite. L'usage est de considérer comme étonnant ce qui n'arriverait que 5 fois sur 100. Ce pourcentage s'appelle le **seuil de signification** (*level of significance*), noté α. Avec 35 degrés de liberté, la table de Student indique que 95 % des valeurs de t se trouvent entre −2,03 et +2,03 quand H~0~ est vraie. Ces bornes sont les **valeurs critiques**.

Notre t de 1,33 est entre les deux. Un tel résultat n'a donc rien d'exceptionnel sous l'effet du hasard. On **ne rejette pas** H~0~ : les données du gérant ne prouvent pas que sa stratégie fonctionne.

::: warning
On ne dit jamais « on accepte H~0~ ». Un accusé relâché faute de preuves n'est pas forcément innocent. De même, la stratégie du gérant vaut peut-être quelque chose ; 36 mois ne suffisent pas à le montrer. On dit « on ne rejette pas H~0~ ».
:::

Récapitulons les étapes, car l'examen peut vous demander leur ordre : formuler les hypothèses, choisir la statistique, fixer le seuil, écrire la règle de décision, faire le calcul, décider.

### Regarder un seul côté, ou les deux ?

Nous avons rejeté H~0~ si t était trop grand **ou** trop petit. C'est un test **bilatéral** (*two-tailed*), adapté à la question « l'avantage est-il différent de zéro ? ». Les 5 % de cas étonnants sont partagés : 2,5 % de chaque côté.

On peut aussi demander seulement « l'avantage est-il **positif** ? ». Seules les grandes valeurs comptent alors, et les 5 % sont tous du même côté. C'est un test **unilatéral** (*one-tailed*). La limite descend à 1,69 au lieu de 2,03 : il devient plus facile de rejeter. Il faut choisir **avant** de regarder les données. Choisir après, en fonction du résultat qui arrange, revient à tricher.

### Deux façons de se tromper

Un tribunal peut condamner un innocent ou relâcher un coupable. Un test aussi peut se tromper de deux façons.

L'**erreur de type I** consiste à rejeter H~0~ alors qu'elle est vraie : on applaudit une stratégie sans valeur. C'est une fausse alerte. Sa probabilité est α, le seuil que l'on a choisi. Avec 5 %, on se fera avoir environ une fois sur vingt.

L'**erreur de type II** consiste à ne pas rejeter H~0~ alors qu'elle est fausse : on passe à côté d'une bonne stratégie. Sa probabilité se note β. La probabilité de détecter une vraie stratégie, 1 − β, s'appelle la **puissance** du test.

| | H~0~ est vraie | H~0~ est fausse |
|---|---|---|
| On rejette | **erreur de type I** (α) | bonne décision : la **puissance** (1 − β) |
| On ne rejette pas | bonne décision | **erreur de type II** (β) |

Peut-on réduire les deux ? Si l'on devient plus exigeant, avec un seuil de 1 % au lieu de 5 %, on condamne moins d'innocents, mais on relâche plus de coupables : α baisse et β monte. C'est le réglage de tout détecteur, d'un antivirus à un détecteur de fumée. La seule façon d'améliorer les deux à la fois est d'avoir **plus de données**.

### La valeur p

Plutôt que de dire « rejeté » ou « non rejeté », on publie souvent un nombre plus précis. Si H~0~ était vraie, quelle serait la probabilité d'obtenir un résultat au moins aussi éloigné que celui que l'on a observé ? Cette probabilité est la **valeur p** (*p-value*).

Pour notre gérant, elle vaut **19 %**. Même sans aucun talent, il aurait eu presque une chance sur cinq de faire aussi bien ou aussi mal. La règle est simple : on rejette H~0~ si la valeur p est **inférieure** au seuil. Ici, 19 % dépasse 5 %, donc on ne rejette pas. On arrive évidemment à la même conclusion qu'avec t.

::: error
« La valeur p est de 19 %, donc il y a 19 % de chances que la stratégie ne vaille rien. » C'est faux. La valeur p se calcule **en supposant** que la stratégie ne vaut rien. Elle donne la probabilité des données sachant H~0~, et non la probabilité de H~0~ sachant les données. C'est la confusion que nous avons rencontrée avec Bayes au chapitre 9.
:::

Gardez aussi une question en réserve : « combien d'argent cela représente-t-il ? » Avec un million d'observations, on peut démontrer qu'une stratégie rapporte 0,001 % de plus. C'est statistiquement significatif, et entièrement mangé par les frais. Un effet peut être réel sans être intéressant.

### La même méthode pour d'autres questions

Le raisonnement ne change jamais : une hypothèse, une distance, une limite. Seule la formule de la distance change selon ce que l'on teste.

**Deux moyennes.** Le fonds A bat-il le fonds B ? Voici quatre mois de rendements.

| Mois | 1 | 2 | 3 | 4 | Moyenne |
|---|:---:|:---:|:---:|:---:|:---:|
| Fonds A (%) | −6 | 5 | 1 | 4 | 1,00 |
| Fonds B (%) | −7 | 3 | 0 | 3 | −0,25 |
| Différence | 1 | 2 | 1 | 1 | 1,25 |

Si l'on compare simplement les deux moyennes, on trouve t = 0,36. C'est très peu : les rendements sautent de −7 à +5, et un écart de 1,25 se perd dans cette agitation. Pourtant, regardez la dernière ligne : A a fait mieux que B **tous les mois**. L'agitation vient de la Bourse, et elle frappe les deux fonds en même temps. En soustrayant mois par mois, on la fait disparaître. On teste alors si la moyenne des différences est nulle : t = 1,25 ÷ (0,50 ÷ √4) = **5,00**, au-delà de la limite de 3,18 (trois degrés de liberté). Cette fois, on conclut que A est meilleur.

Ce second calcul est le test sur **observations appariées** (*paired comparison*). On l'utilise dès que les deux séries concernent les mêmes mois ou les mêmes entreprises. Si les deux groupes n'ont aucun lien, il ne reste que le premier calcul.

Si les deux séries n'ont aucun lien, par exemple deux groupes d'entreprises différentes, on reste au premier calcul. Quand on pense que les deux groupes ont la même variance sans la connaître, on l'estime en réunissant leurs données. Cela s'appelle une **variance commune** (*pooled variance*).

**Une variance.** Un gérant promet un écart type de 3 % par mois au plus. Sur 25 mois, on observe 4 %. A-t-il pris trop de risque, ou a-t-il manqué de chance ? La distance se mesure avec la loi du khi-deux :

$$ \chi^2 = \frac{(n-1)\,s^2}{\sigma_0^2} $$

s² est la variance observée et σ~0~² celle qui est promise. S'il tient parole, le résultat est proche de n − 1, soit 24. Ici, 24 × 16 ÷ 9 = **42,7**. La table du khi-deux donne une limite de 36,4 pour 24 degrés de liberté et un risque d'erreur de 5 %. On la dépasse : il ne tient pas sa promesse.

**Deux variances.** Sur 31 mois, le fonds A a un écart type de 5 % et le fonds B de 4 %. A est-il vraiment plus risqué ? On divise les variances, la plus grande en haut : F = s~1~² ÷ s~2~² = 25 ÷ 16 = **1,56**. S'ils étaient aussi risqués l'un que l'autre, le rapport serait proche de 1. La table F donne une limite de 1,84 pour 30 et 30 degrés de liberté. On reste en dessous : sur une période aussi courte, l'écart peut venir du hasard.

**Une corrélation.** Deux actions ont une corrélation de 0,35 sur 30 mois. Est-ce un vrai lien ou un hasard ?

$$ t = \frac{r\sqrt{n-2}}{\sqrt{1-r^2}} $$

r est la corrélation observée. On trouve t = 0,35 × √28 ÷ √(1 − 0,1225) = **1,98**, sous la limite de 2,05 : pas de preuve. Avec 60 mois et la même corrélation, t vaudrait 2,85, et la conclusion s'inverserait. Le même lien devient convaincant quand on l'observe plus longtemps.

**Deux classements en catégories.** Les grandes entreprises versent-elles plus souvent un dividende que les petites ? On en examine 100.

| | Verse un dividende | N'en verse pas | Total |
|---|:---:|:---:|:---:|
| Petites | 20 | 30 | 50 |
| Grandes | 40 | 10 | 50 |
| Total | 60 | 40 | 100 |

Au total, 60 % des entreprises versent un dividende. Si la taille ne jouait aucun rôle, on en trouverait 60 % dans chaque ligne, donc 30 petites et 30 grandes. On en observe 20 et 40. Pour mesurer l'écart de tout le tableau, on prend dans chaque case (observé − attendu)² ÷ attendu, et l'on additionne : 100/30 + 100/20 + 100/30 + 100/20 = **16,7**. La table du khi-deux donne ici une limite de 3,84. On est bien au-delà : la taille et le dividende sont liés.

Voici le récapitulatif. Les degrés de liberté disent quelle ligne de la table utiliser.

| Question | Statistique | Degrés de liberté |
|----------|:---:|:---:|
| Une moyenne vaut-elle μ~0~ ? | t | n − 1 |
| Deux moyennes, groupes indépendants, variances supposées égales | t | n~1~ + n~2~ − 2 |
| Deux moyennes, observations appariées | t sur les différences | n − 1 |
| Une variance vaut-elle σ~0~² ? | khi-deux | n − 1 |
| Deux variances sont-elles égales ? | F | n~1~ − 1 et n~2~ − 1 |
| Une corrélation est-elle nulle ? | t | n − 2 |
| Deux classements sont-ils indépendants ? | khi-deux | (lignes − 1) × (colonnes − 1) |

### Quand les conditions ne sont pas remplies

Ces tests supposent que les données suivent une certaine loi, souvent la loi normale. On les dit **paramétriques**. Que faire si l'échantillon est petit et manifestement pas normal, si quelques valeurs aberrantes dominent, ou si l'on ne dispose que d'un classement, comme « premier, deuxième, troisième » ? On utilise des tests **non paramétriques** (*nonparametric*), qui ne supposent pas de loi particulière.

Un exemple : les fonds les plus chers sont-ils les meilleurs ? On classe cinq fonds selon leurs frais (1, 2, 3, 4, 5) et selon leur performance, où 1 est le meilleur rang (5, 3, 4, 2, 1). La **corrélation de rang de Spearman** compare les deux classements :

$$ r_S = 1 - \frac{6\sum d_i^2}{n(n^2-1)} $$

d~i~ est l'écart entre les deux rangs du fonds i. Les carrés sont 16, 1, 1, 4 et 16, soit 38 au total. Donc r~S~ = 1 − 6 × 38 ÷ (5 × 24) = **−0,90**. Il se lit comme une corrélation ordinaire : ici, les deux classements vont en sens contraire.

Pourquoi ne pas toujours utiliser ces tests ? Parce qu'en remplaçant les valeurs par des rangs, on perd de l'information. Si les conditions du test paramétrique sont remplies, celui-ci est plus **puissant**.

### Le piège des essais répétés

Imaginons vingt stratégies qui ne valent rien. On teste chacune au seuil de 5 %. La probabilité qu'aucune ne passe le test par hasard est 0,95^20^. La probabilité qu'au moins une « marche » est donc 1 − 0,95^20^ = **64 %**. En cherchant assez longtemps, on trouve presque toujours une fausse découverte. C'est le problème des **tests multiples**. On y répond en exigeant des preuves plus fortes quand on a fait beaucoup d'essais. Et devant une stratégie miraculeuse, la meilleure question reste : « combien d'autres as-tu essayées avant celle-ci ? »

### À l'examen

::: exam-question
**Question 1.** Un échantillon de 25 mois donne un rendement moyen de 1,2 % et un écart type de 2,5 %. On teste une moyenne nulle, en bilatéral à 5 % (valeur critique : 2,064). Que conclut-on ?

**A.** On rejette H~0~, car t vaut 2,40.\
**B.** On accepte H~0~, car t vaut 2,40.\
**C.** On ne rejette pas H~0~, car t vaut 0,48.
:::

::: exam-question
**Question 2.** Un analyste passe son seuil de 5 % à 1 %, sans changer l'échantillon. Quel est l'effet ?

**A.** L'erreur de type I devient plus probable.\
**B.** La puissance du test augmente.\
**C.** L'erreur de type II devient plus probable.
:::

::: exam-question
**Question 3.** La valeur p d'un test est de 0,03. Quelle décision est correcte ?

**A.** Conclure que H~0~ a 3 % de chances d'être vraie.\
**B.** Rejeter H~0~ au seuil de 5 %, pas à celui de 1 %.\
**C.** Rejeter H~0~ au seuil de 1 %, pas à celui de 5 %.
:::

::: exam-question
**Question 4.** Quelle statistique teste l'égalité des variances de deux populations normales ?

**A.** F\
**B.** Khi-deux\
**C.** t de Student
:::

::: exam-answer
**Question 1, réponse A** *(Q5)*. L'erreur standard est de 2,5 ÷ √25 = 0,5. La statistique, 1,2 ÷ 0,5, dépasse la valeur critique de 2,064.

**B** : La valeur dépasse le seuil, et l'on n'« accepte » jamais une hypothèse nulle.\
**C** : On a divisé par l'écart type, sans la racine de n.
:::

::: exam-answer
**Question 2, réponse C** *(Q5)*. Le test est plus prudent, donc il laisse passer davantage de vrais effets.

**A** : Sa probabilité est le seuil lui-même : elle baisse de 5 % à 1 %.\
**B** : Elle diminue, puisque la puissance vaut 1 − β et que β augmente.
:::

::: exam-answer
**Question 3, réponse B** *(Q5)*. On rejette quand p est inférieure au seuil : 0,03 < 0,05, mais 0,03 > 0,01.

**A** : La valeur p est calculée en supposant H~0~ vraie ; elle ne mesure pas sa probabilité.\
**C** : C'est l'inverse : un seuil plus bas exige une preuve plus forte.
:::

::: exam-answer
**Question 4, réponse A** *(Q5)*. C'est le rapport des deux variances d'échantillon.

**B** : Il teste une seule variance contre une valeur donnée.\
**C** : Il porte sur des moyennes ou sur une corrélation.
:::

Nous avons jusqu'ici jugé des placements un par un. Mais Camille ne mettra pas tout son argent au même endroit. Que devient le risque quand on mélange plusieurs placements ? La réponse est l'une des plus belles idées de la finance.

::: summary
- **H~0~** : il ne se passe rien ; elle contient le signe « = ». On la rejette ou on ne la rejette pas, on ne l'accepte jamais.
- t = (valeur observée − valeur supposée) ÷ erreur standard.
- **Type I** : fausse alerte, probabilité α. **Type II** : occasion manquée, probabilité β. **Puissance** = 1 − β.
- On rejette si la **valeur p est inférieure au seuil**.
- Moyenne ou corrélation : t. Une variance : khi-deux. Deux variances : F. Mêmes périodes : test sur les différences.
- Tests non paramétriques : petits échantillons non normaux, valeurs aberrantes, rangs.
- Significatif ne veut pas dire rentable, et vingt essais donnent souvent une fausse découverte.
:::
