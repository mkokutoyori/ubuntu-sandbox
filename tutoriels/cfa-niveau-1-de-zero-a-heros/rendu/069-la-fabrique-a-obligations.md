## La titrisation

Une banque a prêté 200 millions d'euros à dix mille automobilistes. Ils vont la rembourser pendant cinq ans. D'autres clients attendent un crédit, mais elle n'a plus d'argent. Elle aimerait donc vendre les crédits déjà accordés. Seulement, qui voudrait acheter le crédit de monsieur Untel, 8 400 euros, trente-sept mensualités restantes ?

Personne, pour un seul. Mais dix mille crédits rassemblés rapportent un flux d'argent assez régulier. On peut alors fabriquer des obligations qui seront remboursées avec cet argent. C'est la **titrisation** (*securitization*) : transformer des crédits en titres.

### Comment cela se passe

Suivons les étapes.

1. La banque accorde les crédits. On l'appelle l'**initiatrice** (*originator*, ou *seller*).
2. Elle les vend à une société créée uniquement pour cela, le **véhicule** (*special purpose entity*, SPE). La banque reçoit son argent et peut prêter à nouveau.
3. Pour payer la banque, le véhicule émet des obligations et les vend à des investisseurs. Ce sont des **titres adossés à des actifs** (*asset-backed securities*, ABS).
4. Chaque mois, les automobilistes paient. Un **gestionnaire** (*servicer*), souvent la banque elle-même, encaisse l'argent et le transmet. Il relance aussi ceux qui sont en retard.
5. Un **fiduciaire** (*trustee*) vérifie que chacun reçoit son dû.

Pourquoi créer une société séparée ? Pour protéger les investisseurs. Si la banque fait faillite, ses créanciers voudront saisir tout ce qui lui appartient. Les crédits auto ne lui appartiennent plus : ils sont hors de portée. On dit que le véhicule est **à l'abri de la faillite** (*bankruptcy-remote*). Il peut donc obtenir une meilleure note que la banque elle-même.

Tout le monde semble y gagner. La banque prête davantage. Les investisseurs accèdent à des crédits qu'ils n'auraient jamais pu accorder eux-mêmes. Les emprunteurs trouvent de l'argent plus facilement.

::: question
Alors pourquoi ce mot fait-il penser à une catastrophe ?
:::

À cause d'une question de motivation. Si vous gardez un prêt vingt ans, vous vérifiez soigneusement que le client pourra payer. Si vous le revendez le lendemain, vous êtes moins regardant. Avant 2008, beaucoup de crédits immobiliers ont été accordés à des gens qui ne pouvaient pas les rembourser, puis titrisés. Depuis, de nombreux pays obligent la banque à conserver une partie du risque (*skin in the game*).

### Fabriquer du sûr avec de l'incertain

Sur dix mille automobilistes, certains ne paieront pas. Un assureur prudent n'en veut pas. Un fonds audacieux accepterait ce risque contre un bon rendement. Peut-on satisfaire les deux avec les mêmes crédits ? Oui, en décidant à l'avance **qui supportera les premières pertes**.

Prenons 100 millions de crédits, financés par trois groupes d'investisseurs. Chaque groupe achète une **tranche**.

| Tranche | Montant | Supporte les pertes | Rendement |
|---------|:---:|:---:|:---:|
| **Senior** | 80 | en dernier | faible |
| **Mezzanine** | 14 | en deuxième | moyen |
| **Première perte** (*equity*) | 6 | en premier | élevé |

Supposons que 4 millions de crédits ne soient pas remboursés. La tranche de première perte absorbe tout. Les deux autres ne sentent rien. Si 10 millions sont perdus, la première perte disparaît entièrement (6), et la mezzanine perd les 4 suivants. Le programme refait ce calcul.

```python
tranches = [("Première perte", 6), ("Mezzanine", 14), ("Senior", 80)]
for perte in (4, 10, 25):
    reste, ligne = perte, []
    for nom, taille in tranches:
        touche = min(reste, taille)
        reste -= touche
        ligne.append(f"{nom} -{touche / taille:.0%}")
    print(f"pertes de {perte:>2} : " + ", ".join(ligne))
```

```text
pertes de  4 : Première perte -67%, Mezzanine -0%, Senior -0%
pertes de 10 : Première perte -100%, Mezzanine -29%, Senior -0%
pertes de 25 : Première perte -100%, Mezzanine -100%, Senior -6%
```

L'argent des emprunteurs coule d'abord vers la tranche senior, puis déborde vers la suivante, comme dans une fontaine à étages. On parle donc de **cascade** (*waterfall*). Le procédé s'appelle la **subordination** : les uns acceptent de passer après les autres.

C'est ainsi que l'on obtient un titre noté AAA à partir de crédits ordinaires. Mais cela repose sur une hypothèse : que les emprunteurs ne cessent pas **tous** de payer en même temps. Une petite récession, et quelques-uns ont des difficultés. Une grande crise, et ils en ont tous. C'est la corrélation du chapitre 13, et c'est ce qui a été sous-estimé en 2008.

### Ajouter d'autres protections

La subordination est un **rehaussement de crédit interne** : la protection vient des crédits eux-mêmes. Il en existe deux autres.

- Le **surdimensionnement** (*overcollateralization*) : on place 105 millions de crédits pour n'émettre que 100 millions d'obligations. Les 5 premiers millions de pertes ne touchent personne.
- L'**excédent de marge** (*excess spread*) : les automobilistes paient 7 %, les obligations coûtent 5 %. Les 2 % de différence servent de réserve.

Un rehaussement **externe** vient d'un tiers, par exemple la garantie d'un assureur. Il ne vaut que ce que vaut ce tiers.

### Une version plus prudente : l'obligation sécurisée

En Europe, les banques utilisent beaucoup une formule voisine, l'**obligation sécurisée** (*covered bond*). La banque met de côté un ensemble de crédits de bonne qualité et émet une obligation garantie par eux. Mais elle **ne les vend pas** : ils restent à son bilan.

Cela change trois choses pour l'investisseur. Si les crédits ne suffisent pas, il peut se retourner **contre la banque** ; il a donc deux recours, contre un seul dans un ABS. Si un crédit devient douteux, la banque doit le **remplacer** par un bon. Enfin, il n'y a généralement qu'une seule catégorie d'investisseurs. L'obligation sécurisée est donc plus sûre et rapporte un peu moins.

### Deux sortes de crédits

**Les crédits auto** se remboursent petit à petit. Les investisseurs récupèrent donc leur capital mois après mois.

**Les cartes de crédit** fonctionnent autrement. Un client rembourse 300 euros et en dépense 200 le lendemain. Le montant dû monte et descend sans calendrier. On organise donc deux périodes. Pendant la **période de rechargement** (*revolving period*, ou *lockout period*), l'argent remboursé sert à acheter de nouvelles créances, et les investisseurs ne touchent que des intérêts. Ensuite commence la période de remboursement. Si trop de clients cessent de payer, le contrat prévoit de rembourser tout de suite : c'est l'**amortissement anticipé**.

On titrise aussi des prêts étudiants, des panneaux solaires, des loyers. Tout ce qui rapporte un flux assez prévisible peut convenir.

### Quand un gérant choisit les crédits

Dans un **CDO** (*collateralized debt obligation*), l'ensemble n'est pas fixé une fois pour toutes. Un gérant achète et vend des dettes. Quand il s'agit de prêts à des entreprises endettées, on parle de **CLO** (*collateralized loan obligation*). On y retrouve les trois tranches.

Celui qui achète la première perte reçoit ce qui reste quand les autres tranches ont été payées. Si peu de prêts échouent, il gagne beaucoup. S'il y en a trop, il ne gagne rien. Des tests réguliers protègent la tranche senior : si l'ensemble se dégrade, l'argent destiné aux tranches du bas est détourné vers le haut.

### À l'examen

::: exam-question
**Question 1.** Pourquoi les crédits titrisés sont-ils vendus à un véhicule distinct ?

**A.** Pour les protéger d'une faillite de la banque initiatrice\
**B.** Pour garantir qu'aucun emprunteur ne fera défaut\
**C.** Pour échapper au suivi des paiements
:::

::: exam-question
**Question 2.** Un ensemble de 200 M€ de crédits est financé par 160 de senior, 25 de mezzanine et 15 de première perte. Les pertes atteignent 22 M€. Quelle part la tranche mezzanine perd-elle ?

**A.** 88 %\
**B.** 28 %\
**C.** 0 %
:::

::: exam-question
**Question 3.** Qu'est-ce qui distingue une obligation sécurisée (*covered bond*) d'un ABS classique ?

**A.** Les crédits sont sortis du bilan de la banque.\
**B.** Elle comporte de nombreuses tranches de risque.\
**C.** L'investisseur a aussi un recours contre la banque.
:::

::: exam-answer
**Question 1, réponse A** *(O12)*. Si la banque fait faillite, ses créanciers ne peuvent pas saisir les prêts, qui ne lui appartiennent plus.

**B** : Le véhicule isole le risque, il ne le supprime pas.\
**C** : Un *servicer* continue d'encaisser et de relancer.
:::

::: exam-answer
**Question 2, réponse B** *(O12)*. La première tranche absorbe 15. Il reste 22 − 15 = 7 de pertes, que la mezzanine supporte sur ses 25.

**A** : On a imputé toute la perte à la mezzanine.\
**C** : La première perte n'absorbe que 15.
:::

::: exam-answer
**Question 3, réponse C** *(O12)*. Il a un double recours : le gage et l'émetteur.

**A** : Ils y restent, c'est l'ABS qui les en sort.\
**B** : Elle n'en a en général qu'une.
:::

Avec les crédits auto, la seule grande crainte est le défaut. Avec les crédits immobiliers, une autre surprise attend l'investisseur : être remboursé **trop bien**.

::: summary
- Initiatrice → véhicule (**SPE**, à l'abri de sa faillite) → investisseurs. *Servicer* : encaisse. *Trustee* : surveille.
- Subordination : pertes pour la première perte, puis la mezzanine, puis la senior.
- Rehaussement interne : subordination, surdimensionnement, excédent de marge. Externe : garantie d'un tiers.
- *Covered bond* : crédits au bilan de la banque, **double recours**, crédits douteux remplacés.
- Crédits auto : amortis. Cartes : période de rechargement, puis remboursement.
- **CDO** : ensemble de dettes géré activement.
:::
