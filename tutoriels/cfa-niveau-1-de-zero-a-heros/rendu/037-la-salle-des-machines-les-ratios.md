## La salle des machines : les ratios

Vous supervisez un serveur avec quatre familles de métriques : charge, mémoire, erreurs, temps de réponse. Une entreprise aussi a ses quatre familles : **activité**, **liquidité**, **solvabilité**, **rentabilité**. Un ratio tout seul ne dit rien. Comparé à l'an dernier et aux concurrents, il parle.

::: info
Quand un ratio mélange un **film** (résultat) et une **photo** (bilan), on prend la **moyenne** des deux photos. Celles de Merisier : créances 23,5, stocks 28, fournisseurs 19,5, actifs 160, capitaux propres 64,5.
:::


### Activité : est-ce que ça tourne ?

| Ratio | Calcul | Merisier |
|-------|--------|:---:|
| Rotation des stocks (*inventory turnover*) | coût des ventes ÷ stock moyen | 4,2 |
| Jours de stock (*DOH*) | 365 ÷ rotation | 87 |
| Rotation des créances (*receivables turnover*) | ventes ÷ créances moyennes | 8,5 |
| Délai client (*DSO*) | 365 ÷ rotation | 43 |
| Rotation des fournisseurs (*payables turnover*) | achats ÷ dettes fournisseurs moyennes | 6,3 |
| Délai fournisseur | 365 ÷ rotation | 58 |
| Rotation des immobilisations (*fixed asset turnover*) | ventes ÷ PP&E moyens | 2,23 |
| Rotation des actifs (*total asset turnover*) | ventes ÷ actifs moyens | 1,25 |

Une rotation des stocks élevée signifie une bonne gestion… ou des rayons vides. Pour savoir, regardez si les ventes grandissent aussi.

### Liquidité : passera-t-on l'hiver ?

- **Liquidité générale** (*current ratio*) = actifs courants ÷ dettes courantes = 2,32 ;
- **liquidité réduite** (*quick ratio*) = (trésorerie + titres + créances) ÷ dettes courantes = **1,25** ;
- **liquidité immédiate** (*cash ratio*) = (trésorerie + titres) ÷ dettes courantes = **0,36** ;
- **intervalle défensif** (*defensive interval*) = (trésorerie + titres + créances) ÷ dépenses **quotidiennes** en argent ;
- **cycle de conversion** (*cash conversion cycle*) = jours de stock + délai client − délai fournisseur = 87 + 43 − 58 = **71 jours** (les arrondis expliquent l'écart d'un jour).

Entre le jour où Merisier paie l'acier et celui où elle encaisse le vélo, il s'écoule plus de deux mois. Quelqu'un doit financer ces deux mois.

### Solvabilité : tiendra-t-on dix ans ?

| Ratio | Calcul | Merisier |
|-------|--------|:---:|
| Dette ÷ actifs | *debt-to-assets* | 47,1 % |
| Dette ÷ capital | dette ÷ (dette + capitaux propres) | 53,7 % |
| Dette ÷ capitaux propres | *debt-to-equity* | 1,16 |
| Levier financier | actifs moyens ÷ capitaux propres moyens | 2,48 |
| Dette ÷ EBITDA | années d'EBITDA pour rembourser | 2,3 |
| Couverture des intérêts (*interest coverage*) | EBIT ÷ intérêts | 5,0 × |
| Couverture des charges fixes | (EBIT + loyers) ÷ (intérêts + loyers) | |

« Dette », ici, veut dire dette **qui porte intérêt**. Pas les fournisseurs.

### Rentabilité : est-ce que ça vaut le coup ?

Sur les **ventes** : marges brute, opérationnelle, avant impôt, nette. Sur les **capitaux** :

- **ROA** = résultat net ÷ actifs moyens = 9,4 % ;
- **rendement du capital total** (*return on total capital*) = EBIT ÷ (dette + capitaux propres) moyens = 17,8 % ;
- **ROE** = résultat net ÷ capitaux propres moyens = **23,3 %**.

23 % ! Octave exulte. D'où vient ce chiffre ?

### DuPont : démonter le ROE

Un ingénieur de la société DuPont a eu, il y a un siècle, une idée de développeur : **décomposer**.

$$ ROE = \underbrace{\frac{\text{résultat net}}{\text{ventes}}}_{\text{marge}} \times \underbrace{\frac{\text{ventes}}{\text{actifs}}}_{\text{rotation}} \times \underbrace{\frac{\text{actifs}}{\text{capitaux propres}}}_{\text{levier}} $$

7,5 % × 1,25 × 2,48 = **23,3 %**.

La marge et la rotation sont moyennes. C'est le **levier** qui fait le travail. Avec un levier de 1,5, le même ROE serait de 14,1 %.

**En cinq morceaux :**

$$ ROE = \underbrace{\frac{NI}{EBT}}_{\text{impôt}} \times \underbrace{\frac{EBT}{EBIT}}_{\text{intérêts}} \times \underbrace{\frac{EBIT}{\text{ventes}}}_{\text{marge op.}} \times \text{rotation} \times \text{levier} $$

0,75 × 0,80 × 12,5 % × 1,25 × 2,48 = **23,3 %**.

::: warning
Le « poids de l'impôt » vaut 0,75 : c'est ce qui **reste** après l'impôt. Plus il est élevé, mieux c'est. Même logique pour les intérêts : 0,80 veut dire que les prêteurs prennent 20 %.
:::

Deux entreprises à 20 % de ROE peuvent n'avoir rien en commun : une bijouterie (forte marge, rotation lente) et un supermarché (marge infime, rotation folle).

### Des ratios de métier

| Secteur | Ratio |
|---------|-------|
| Distribution | ventes au m², ventes à magasins **comparables** (*same-store sales*) |
| Hôtels | revenu par chambre disponible, taux d'occupation |
| Banques | ratio de fonds propres, marge nette d'intérêt, réserves |
| Abonnements logiciels | revenu récurrent, taux d'attrition (*churn*) |

### Limites

- les entreprises diversifiées n'ont pas de « secteur » unique ;
- les méthodes comptables diffèrent ;
- un ratio peut être bon pour de mauvaises raisons ;
- une photo du 31 décembre peut être maquillée pour la fête.

Un ratio est un symptôme. L'analyste cherche la **maladie**.

### Des ratios vers une prévision

Si les marges, les délais et la rotation restent stables, il suffit de prévoir les **ventes** : le reste suit. C'est exactement l'idée du chapitre suivant.

### À l'examen

::: exam-question
**Question 1.** Une entreprise a une marge nette de 5 %, une rotation des actifs de 1,6 et un levier financier de 2,5. Quel est son ROE ?

**A.** 8 %\
**B.** 20 %\
**C.** 12,5 %
:::

::: exam-question
**Question 2.** Les jours de stock sont de 60, le délai client de 45, le délai fournisseur de 40. Quel est le cycle de conversion de trésorerie ?

**A.** 65 jours\
**B.** 145 jours\
**C.** 55 jours
:::

::: exam-question
**Question 3.** Une entreprise paie ses fournisseurs avec sa trésorerie. Son ratio de liquidité générale était de 1,8. Que devient-il ?

**A.** Il augmente.\
**B.** Il diminue.\
**C.** Il ne change pas.
:::

::: exam-question
**Question 4.** Le ROE augmente, alors que la marge nette et la rotation des actifs n'ont pas bougé. Que s'est-il passé ?

**A.** L'entreprise a émis des actions pour rembourser sa dette.\
**B.** La marge brute a augmenté.\
**C.** Le levier financier a augmenté.
:::

::: exam-answer
**Question 1, réponse B** *(C11)*. 5 % × 1,6 × 2,5.

**A** : C'est le ROA : on a oublié le levier.\
**C** : On a oublié la rotation des actifs.
:::

::: exam-answer
**Question 2, réponse A** *(C11)*. 60 + 45 − 40.

**B** : Le délai fournisseur est un financement gratuit : il se retranche.\
**C** : Les signes du délai client et du délai fournisseur sont inversés : 60 − 45 + 40.
:::

::: exam-answer
**Question 3, réponse A** *(C11)*. On retire la même somme en haut et en bas d'un ratio supérieur à 1.

**B** : Ce serait le cas d'un ratio inférieur à 1.\
**C** : La même soustraction ne laisse le ratio inchangé que s'il vaut 1.
:::

::: exam-answer
**Question 4, réponse C** *(C11)*. C'est le seul facteur restant de la décomposition : plus de dettes par euro de fonds propres.

**A** : Le levier diminuerait, et le ROE avec lui.\
**B** : Cela se verrait dans la marge nette, sauf compensation.
:::

::: summary
- **Activité** : rotations et jours. **Liquidité** : *current* > *quick* > *cash*. **Solvabilité** : dette et couverture. **Rentabilité** : marges, ROA, ROE.
- Cycle de conversion = jours de stock + délai client − délai fournisseur.
- **DuPont** : marge × rotation × levier. En cinq : impôt × intérêts × marge opérationnelle × rotation × levier.
- Un ROE élevé peut ne venir que de la dette.
- Moyenne des bilans quand on mélange film et photo.
:::
