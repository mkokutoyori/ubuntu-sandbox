## L'entrepôt et ses mystères

L'entrepôt de Merisier contient trois lots du **même** moyeu, achetés à des prix différents. Un client en achète. Lequel avez-vous vendu ? La question paraît idiote. La réponse change pourtant le bénéfice.

### Trois réponses

| Achats | Quantité | Coût unitaire |
|--------|:---:|:---:|
| Janvier | 100 | 10 |
| Mai | 100 | 12 |
| Septembre | 100 | 15 |

200 moyeux sont vendus, 100 restent. Coût total des achats : 3 700.

- **FIFO** (*first in, first out*, premier entré, premier sorti) : on vend les plus **anciens**. Coût des ventes : 1 000 + 1 200 = **2 200**. Stock final : **1 500**.
- **LIFO** (*last in, first out*) : on vend les plus **récents**. Coût des ventes : 1 500 + 1 200 = **2 700**. Stock final : **1 000**.
- **Coût moyen pondéré** (*weighted average cost*) : 3 700 ÷ 300 = 12,33 l'unité. Coût des ventes : **2 467**. Stock : **1 233**.

FIFO est une file, LIFO est une pile. Vous le saviez déjà.

::: warning
Le **LIFO est interdit en IFRS**, permis en US GAAP. Et ces méthodes ne décrivent pas les cartons, seulement les **coûts** : on peut vendre physiquement les plus vieux et compter en LIFO.
:::

La **contrainte** qui sert à tout vérifier :

$$ \text{stock initial} + \text{achats} = \text{coût des ventes} + \text{stock final} $$

### L'inflation change tout

| Quand les prix **montent** | FIFO | LIFO |
|---|:---:|:---:|
| Coût des ventes | plus bas | plus haut |
| Bénéfice, impôt | plus haut | plus bas |
| Stock au bilan | plus haut, **proche du prix actuel** | plus bas, vieilli |
| Flux d'exploitation | plus bas (plus d'impôt) | **plus haut** |
| Liquidité générale | plus haute | plus basse |
| Rotation des stocks | plus basse | plus haute |

Quand les prix **baissent**, tout s'inverse. Quand ils ne bougent pas, les méthodes sont égales. Le coût moyen est toujours entre les deux.

::: remember
FIFO : le **bilan** dit vrai (stock récent). LIFO : le **résultat** dit vrai (coût récent). On ne peut pas avoir les deux avec une seule méthode.
:::

Pourquoi une entreprise choisirait-elle d'afficher moins de bénéfice ? Pour payer moins d'**impôt**. Le seul argent réel dans toute cette histoire, c'est l'impôt.

Les entreprises au LIFO publient une **réserve LIFO** : l'écart avec le FIFO. L'analyste corrige alors : stock FIFO = stock LIFO + réserve ; coût des ventes FIFO = coût LIFO − **variation** de la réserve. Et si une entreprise au LIFO laisse fondre ses stocks, elle ressort des coûts d'il y a vingt ans, et affiche un bénéfice magnifique, une seule fois (*LIFO liquidation*).

### Quand le stock vieillit mal

L'an dernier, un modèle de vélo a été rappelé. Son coût est de 400, on ne le vendra plus que 380, après 30 de réparation.

En IFRS, un stock s'évalue au plus **bas** du coût et de la **valeur nette de réalisation** (*net realisable value*, NRV) :

$$ NRV = \text{prix de vente estimé} - \text{coûts pour finir et vendre} $$

NRV = 380 − 30 = **350**. On déprécie de **50**, en charge. Si le marché remonte, les IFRS permettent de **reprendre** la dépréciation, dans la limite du coût d'origine. Les US GAAP ne le permettent **pas**.

Effet sur les ratios : marge plus faible, liquidité plus faible, dette relative plus lourde. Mais l'année suivante, ces vélos bradés auront un coût plus bas, et la marge paraîtra meilleure. Déprécier **trop**, une mauvaise année, prépare une belle surprise l'année d'après. Les analystes appellent cela un « grand bain ».

### Enquêter avec les notes

Les notes donnent la répartition : **matières premières**, **en-cours**, **produits finis**. Suivez leurs variations :

- **produits finis qui montent plus vite que les ventes** : on n'arrive plus à vendre ;
- **matières premières qui montent** : la direction prépare une hausse de production ;
- **ventes** qui bondissent en décembre avec des créances : on a peut-être « poussé » des vélos chez les revendeurs.

Merisier : ventes +11,1 %, stocks +15,4 %. Combien de jours de vente dans l'entrepôt ?

$$ DOH = \frac{\text{stock moyen}}{\text{coût des ventes}} \times 365 $$

soit 28 ÷ 118 × 365 = **87 jours** (*days of inventory on hand*). Presque trois mois de vélos. Les stocks grandissent plus vite que les ventes : Idriss veut voir le détail. Il découvre que la hausse vient surtout des pièces du futur vélo cargo. L'explication est bonne ; la question l'était aussi.

### À l'examen

::: exam-question
**Question 1.** Une entreprise commence avec 10 unités à 5, puis achète 20 unités à 6 et 10 unités à 8. Elle en vend 25. Quel est le coût des ventes en FIFO ?

**A.** 170\
**B.** 156,25\
**C.** 140
:::

::: exam-question
**Question 2.** Les prix d'achat augmentent. Par rapport au LIFO, une entreprise au FIFO présente :

**A.** un flux d'exploitation plus faible.\
**B.** un stock plus faible.\
**C.** une rotation des stocks plus élevée.
:::

::: exam-question
**Question 3.** Un stock a coûté 70. Son prix de vente estimé est de 75, avec 12 de frais pour l'achever et le vendre. Sous IFRS, à combien figure-t-il au bilan ?

**A.** 75\
**B.** 63\
**C.** 70
:::

::: exam-answer
**Question 1, réponse C** *(C6)*. 10 × 5 + 15 × 6.

**A** : C'est le coût en LIFO : 10 × 8 + 15 × 6.\
**B** : C'est le coût moyen pondéré : 25 × 250 ÷ 40.
:::

::: exam-answer
**Question 2, réponse A** *(C6)*. Son bénéfice plus élevé entraîne plus d'impôt, seule différence d'argent.

**B** : Le stock FIFO contient les coûts les plus récents, donc les plus élevés.\
**C** : Un coût des ventes plus bas et un stock plus haut donnent une rotation plus faible.
:::

::: exam-answer
**Question 3, réponse B** *(C6)*. La valeur nette de réalisation, 75 − 12, est inférieure au coût.

**A** : Il faut retirer les frais nécessaires à la vente.\
**C** : On retient le plus bas des deux montants, pas le coût.
:::

::: summary
- Stock initial + achats = coût des ventes + stock final.
- Prix en hausse : **FIFO** → bénéfice et stock plus hauts. **LIFO** → impôt plus bas, CFO plus haut. LIFO interdit en IFRS.
- FIFO : bilan à jour. LIFO : résultat à jour.
- Évaluation au plus bas du coût et de la **NRV**. Reprise possible en IFRS, pas en US GAAP.
- Stocks qui montent plus vite que les ventes : poser la question.
:::
