# Partie 10 : Construire un portefeuille {.part}

::: part-intro
Nous avons étudié les placements un par un. Mais personne ne possède une seule action ou une seule obligation. On possède un ensemble, et c'est l'ensemble qui compte. Cette partie change donc de question. Nous ne demandons plus « ce placement est-il bon ? », mais « va-t-il bien avec les autres, et convient-il à cette personne ? ». Camille est de retour, avec 100 000 euros, vingt ans devant elle et l'envie de bien dormir. Cette matière représente 8 à 12 % de l'examen.
:::

## Combien de risque accepter ?

Je vous propose un jeu. On lance une pièce. Pile, vous gagnez 100 euros ; face, rien. Ou alors, sans lancer la pièce, je vous donne 50 euros tout de suite. Que choisissez-vous ?

En moyenne, les deux se valent. Pourtant, la plupart des gens prennent les 50 euros. Beaucoup les prendraient même si je n'en offrais que 40. Ils préfèrent la certitude, et acceptent de la payer.

Au chapitre 13, nous avions terminé par une phrase un peu vague : chacun choisit sa dose de risque. Comment faire ce choix autrement qu'au hasard ? Il faut un moyen de mesurer ce qu'une personne pense du risque. C'est l'objet de ce chapitre.

### Trois attitudes

Celui qui prend les 50 euros est **averse au risque** (*risk averse*). Celui à qui c'est égal est **neutre au risque** (*risk neutral*). Celui qui préfère lancer la pièce, parce que cela l'amuse, est **amateur de risque** (*risk seeking*). Les acheteurs de billets de loterie en sont un exemple.

La finance suppose que les investisseurs sont averses au risque. Cela ne veut pas dire qu'ils le refusent. Cela veut dire qu'ils veulent être **payés** pour en prendre. Et c'est bien ce que l'on observe sur de longues périodes : les actions ont rapporté plus que les obligations d'entreprise, qui ont rapporté plus que celles d'État, elles-mêmes plus que les prêts à très court terme. Le risque suit le même ordre.

### Donner une note à un portefeuille

On propose à Camille trois portefeuilles.

| Portefeuille | Rendement attendu | Écart type |
|--------------|:---:|:---:|
| Prudent | 4 % | 6 % |
| Équilibré | 7 % | 12 % |
| Offensif | 9 % | 18 % |

Lequel lui plaira le plus ? Le troisième rapporte davantage mais inquiète. Pour comparer, on donne à chacun une **note de satisfaction**. On part du rendement, et l'on retire des points à cause du risque. On retire peu à quelqu'un d'audacieux, beaucoup à quelqu'un de craintif. Cette note s'appelle l'**utilité** (*utility*) :

$$ U = E(r) - \frac{1}{2}\,A\,\sigma^2 $$

E(r) est le rendement attendu, σ l'écart type, et A l'**aversion au risque** de la personne. Plus A est grand, plus elle est craintive. A = 0 correspond à quelqu'un de neutre, et un nombre négatif à un amateur de risque.

Prenons A = 4 et le portefeuille équilibré. On écrit les pourcentages en nombres décimaux : 0,07 − ½ × 4 × 0,12² = 0,07 − 0,0288 = **0,0412**. Faisons de même pour tous.

| Portefeuille | Audacieux (A = 2) | Moyen (A = 4) | Craintif (A = 6) |
|--------------|:---:|:---:|:---:|
| Prudent | 0,0364 | 0,0328 | **0,0292** |
| Équilibré | 0,0556 | **0,0412** | 0,0268 |
| Offensif | **0,0576** | 0,0252 | −0,0072 |

Dans chaque colonne, la meilleure note est en gras. Les mêmes portefeuilles, trois personnes, trois choix différents. Aucun n'est faux.

Que signifie une note de 0,0412 ? C'est le rendement **garanti** qui plairait autant à cette personne que le portefeuille risqué. Le client moyen échangerait volontiers son portefeuille équilibré contre 4,12 % sans aucun risque. Remarquez que l'offensif donne une note négative au client craintif : il préférerait laisser son argent sous le matelas.

::: warning
Une note permet de classer des portefeuilles pour **une** personne. On ne compare pas les notes de deux personnes différentes. Et dans la formule, il faut écrire 0,12, pas 12.
:::

### Représenter ces goûts sur un dessin

Sur un graphique, plaçons le risque vers la droite et le rendement vers le haut. Un portefeuille donne une note de 0,04 à Camille. Un autre, plus risqué mais plus rentable, lui donne aussi 0,04. Un troisième également. Relions ces points : nous obtenons une **courbe d'indifférence** (*indifference curve*). Entre deux points de cette courbe, Camille n'a pas de préférence.

La courbe monte, puisqu'il faut plus de rendement pour compenser plus de risque. Elle est **plus raide** chez une personne craintive, qui réclame beaucoup de rendement pour un peu de risque supplémentaire. Et chacun cherche à atteindre la courbe la plus **haute** possible, celle des meilleures notes.

### Doser

Reprenons la droite du chapitre 13. On mélange un portefeuille risqué, qui rapporte 6,5 % avec un écart type de 10 %, et un placement sans risque à 3 %. Si l'on met la moitié dans chacun, le rendement est de 4,75 % et le risque de 5 %. Toutes les doses possibles se trouvent sur une droite, la **droite d'allocation du capital** (*capital allocation line*, CAL) :

$$ E(r_p) = r_f + \frac{E(r_i) - r_f}{\sigma_i}\,\sigma_p $$

Sa pente est le ratio de Sharpe : (6,5 − 3) ÷ 10 = 0,35.

Quel point de la droite choisir ? Celui qui donne la meilleure note, c'est-à-dire l'endroit où la droite **touche** la plus haute courbe d'indifférence. C'est le **portefeuille optimal** de cette personne. Un petit calcul de maximum donne la part y à placer dans le portefeuille risqué :

$$ y^* = \frac{E(r_i) - r_f}{A\,\sigma_i^2} $$

Pour Camille, dont l'aversion est de 4 : 0,035 ÷ (4 × 0,10²) = **87,5 %**. Elle garde le reste à l'abri. Quelqu'un de plus audacieux, avec A = 2, irait à 175 % : il emprunterait pour investir davantage.

::: remember
Nous avons répondu à deux questions séparées. **Quel** portefeuille risqué ? C'est un calcul, et tout le monde devrait trouver la même réponse. **Combien** en prendre ? C'est une affaire personnelle. Cette séparation est un résultat célèbre, le **théorème de séparation** (*two-fund separation theorem*).
:::

### À l'examen

::: exam-question
**Question 1.** Un investisseur a une aversion au risque de 5. Un portefeuille a un rendement attendu de 10 % et un écart type de 16 %. Quelle est son utilité ?

**A.** 7,4 %\
**B.** −2,8 %\
**C.** 3,6 %
:::

::: exam-question
**Question 2.** Deux investisseurs regardent la même droite d'allocation du capital. Le premier a des courbes d'indifférence plus raides. Que choisit-il ?

**A.** Plus d'actif risqué que le second\
**B.** Moins d'actif risqué que le second\
**C.** Un autre portefeuille risqué
:::

::: exam-question
**Question 3.** Un portefeuille risqué a un rendement attendu de 9 % et un écart type de 15 %. Le taux sans risque est de 3 %. Quelle est la pente de la droite d'allocation du capital ?

**A.** 0,40\
**B.** 0,60\
**C.** 2,50
:::

::: exam-answer
**Question 1, réponse C** *(P1)*. On retire du rendement une pénalité liée au risque, avec l'écart type au carré : 0,10 − ½ × 5 × 0,16².

**A** : On a pris une aversion de 2.\
**B** : On a oublié le facteur ½.
:::

::: exam-answer
**Question 2, réponse B** *(P1)*. Une courbe plus raide traduit une plus forte aversion au risque.

**A** : Ce serait le choix d'un investisseur moins peureux.\
**C** : Selon la séparation, seul le dosage change.
:::

::: exam-answer
**Question 3, réponse A** *(P1)*. La pente est le rendement supplémentaire obtenu par unité de risque : (9 − 3) ÷ 15.

**B** : On a oublié de retirer le taux sans risque.\
**C** : Le rapport est inversé.
:::

« Tout le monde devrait trouver la même réponse » : de quel portefeuille s'agit-il donc ?

::: summary
- Averse au risque : veut être payé pour en prendre (A > 0). Neutre : A = 0. Amateur : A < 0.
- **Utilité** : U = E(r) − ½ × A × σ², en décimales. Elle sert à classer pour une même personne.
- Courbe d'indifférence : même utilité partout ; plus raide = plus craintif.
- **CAL** : mélanges d'un placement sans risque et d'un portefeuille risqué ; pente = ratio de Sharpe.
- Portefeuille optimal : contact entre la CAL et la plus haute courbe d'indifférence. y = (E(r) − r~f~) ÷ (A × σ²).
- Séparation : le portefeuille risqué est commun, la dose est personnelle.
:::
