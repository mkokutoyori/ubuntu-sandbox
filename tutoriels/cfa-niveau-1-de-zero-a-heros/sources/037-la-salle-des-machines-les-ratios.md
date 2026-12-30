## La salle des machines : les ratios

Vous supervisez un serveur avec quatre familles de métriques : charge, mémoire, erreurs, temps de réponse. Une entreprise aussi a ses quatre familles : **activité**, **liquidité**, **solvabilité**, **rentabilité**. Un ratio tout seul ne dit rien. Comparé à l'an dernier et aux concurrents, il parle.

::: info
Quand un ratio mélange un **film** (résultat) et une **photo** (bilan), on prend la **moyenne** des deux photos. Celles de Merisier : créances {{= 23.5 ; 1}}, stocks {{= 28 ; 0}}, fournisseurs {{= 19.5 ; 1}}, actifs {{= 160 ; 0}}, capitaux propres {{= 64.5 ; 1}}.
:::

{{let recm = 23.5}}
{{let paym = 19.5}}
{{let purch = b.costOfSales+4}}
{{let dso = recm/b.sales*365}}
{{let dohm = 28/b.costOfSales*365}}
{{let dpo = paym/purch*365}}

### Activité : est-ce que ça tourne ?

| Ratio | Calcul | Merisier |
|-------|--------|:---:|
| Rotation des stocks (*inventory turnover*) | coût des ventes ÷ stock moyen | {{= b.costOfSales/28 ; 1}} |
| Jours de stock (*DOH*) | 365 ÷ rotation | {{= dohm ; 0}} |
| Rotation des créances (*receivables turnover*) | ventes ÷ créances moyennes | {{= b.sales/recm ; 1}} |
| Délai client (*DSO*) | 365 ÷ rotation | {{= dso ; 0}} |
| Rotation des fournisseurs (*payables turnover*) | achats ÷ dettes fournisseurs moyennes | {{= purch/paym ; 1}} |
| Délai fournisseur | 365 ÷ rotation | {{= dpo ; 0}} |
| Rotation des immobilisations (*fixed asset turnover*) | ventes ÷ PP&E moyens | {{= b.sales/89.5 ; 2}} |
| Rotation des actifs (*total asset turnover*) | ventes ÷ actifs moyens | {{= b.sales/160 ; 2}} |

Une rotation des stocks élevée signifie une bonne gestion… ou des rayons vides. Pour savoir, regardez si les ventes grandissent aussi.

### Liquidité : passera-t-on l'hiver ?

- **Liquidité générale** (*current ratio*) = actifs courants ÷ dettes courantes = {{= b.currentAssets/28 ; 2}} ;
- **liquidité réduite** (*quick ratio*) = (trésorerie + titres + créances) ÷ dettes courantes = **{{= 35/28 ; 2}}** ;
- **liquidité immédiate** (*cash ratio*) = (trésorerie + titres) ÷ dettes courantes = **{{= 10/28 ; 2}}** ;
- **intervalle défensif** (*defensive interval*) = (trésorerie + titres + créances) ÷ dépenses **quotidiennes** en argent ;
- **cycle de conversion** (*cash conversion cycle*) = jours de stock + délai client − délai fournisseur = {{= dohm ; 0}} + {{= dso ; 0}} − {{= dpo ; 0}} = **{{= dohm+dso-dpo ; 0}} jours** (les arrondis expliquent l'écart d'un jour).

Entre le jour où Merisier paie l'acier et celui où elle encaisse le vélo, il s'écoule plus de deux mois. Quelqu'un doit financer ces deux mois.

### Solvabilité : tiendra-t-on dix ans ?

| Ratio | Calcul | Merisier |
|-------|--------|:---:|
| Dette ÷ actifs | *debt-to-assets* | {{= b.debt/b.assets*100 ; 1}} % |
| Dette ÷ capital | dette ÷ (dette + capitaux propres) | {{= b.debt/(b.debt+b.equity)*100 ; 1}} % |
| Dette ÷ capitaux propres | *debt-to-equity* | {{= b.debt/b.equity ; 2}} |
| Levier financier | actifs moyens ÷ capitaux propres moyens | {{= 160/64.5 ; 2}} |
| Dette ÷ EBITDA | années d'EBITDA pour rembourser | {{= b.debt/b.ebitda ; 1}} |
| Couverture des intérêts (*interest coverage*) | EBIT ÷ intérêts | {{= b.ebit/b.interest ; 1}} × |
| Couverture des charges fixes | (EBIT + loyers) ÷ (intérêts + loyers) | |

« Dette », ici, veut dire dette **qui porte intérêt**. Pas les fournisseurs.

### Rentabilité : est-ce que ça vaut le coup ?

Sur les **ventes** : marges brute, opérationnelle, avant impôt, nette. Sur les **capitaux** :

- **ROA** = résultat net ÷ actifs moyens = {{= 15/160*100 ; 1}} % ;
- **rendement du capital total** (*return on total capital*) = EBIT ÷ (dette + capitaux propres) moyens = {{= 25/((72+60+80+69)/2)*100 ; 1}} % ;
- **ROE** = résultat net ÷ capitaux propres moyens = **{{= 15/64.5*100 ; 1}} %**.

23 % ! Octave exulte. D'où vient ce chiffre ?

### DuPont : démonter le ROE

Un ingénieur de la société DuPont a eu, il y a un siècle, une idée de développeur : **décomposer**.

$$ ROE = \underbrace{\frac{\text{résultat net}}{\text{ventes}}}_{\text{marge}} \times \underbrace{\frac{\text{ventes}}{\text{actifs}}}_{\text{rotation}} \times \underbrace{\frac{\text{actifs}}{\text{capitaux propres}}}_{\text{levier}} $$

{{= 7.5 ; 1}} % × {{= 1.25 ; 2}} × {{= 160/64.5 ; 2}} = **{{= 7.5*1.25*160/64.5 ; 1}} %**.

La marge et la rotation sont moyennes. C'est le **levier** qui fait le travail. Avec un levier de 1,5, le même ROE serait de {{= 7.5*1.25*1.5 ; 1}} %.

**En cinq morceaux :**

$$ ROE = \underbrace{\frac{NI}{EBT}}_{\text{impôt}} \times \underbrace{\frac{EBT}{EBIT}}_{\text{intérêts}} \times \underbrace{\frac{EBIT}{\text{ventes}}}_{\text{marge op.}} \times \text{rotation} \times \text{levier} $$

{{= 0.75 ; 2}} × {{= 0.8 ; 2}} × {{= 12.5 ; 1}} % × {{= 1.25 ; 2}} × {{= 160/64.5 ; 2}} = **{{= 0.75*0.8*12.5*1.25*160/64.5 ; 1}} %**.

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

{{drill:ch037}}

::: summary
- **Activité** : rotations et jours. **Liquidité** : *current* > *quick* > *cash*. **Solvabilité** : dette et couverture. **Rentabilité** : marges, ROA, ROE.
- Cycle de conversion = jours de stock + délai client − délai fournisseur.
- **DuPont** : marge × rotation × levier. En cinq : impôt × intérêts × marge opérationnelle × rotation × levier.
- Un ROE élevé peut ne venir que de la dette.
- Moyenne des bilans quand on mélange film et photo.
:::
