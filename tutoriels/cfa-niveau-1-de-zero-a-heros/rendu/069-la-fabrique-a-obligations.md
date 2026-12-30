## La fabrique à obligations

Une banque a prêté 200 millions à dix mille automobilistes. Elle voudrait prêter encore, mais son argent dort dans ces crédits. Peut-on les revendre ? Un par un, non. Tous ensemble, découpés autrement, oui. C'est la **titrisation** (*securitization*).

### La chaîne de montage

1. La banque (**initiatrice**, *originator*, *seller*) accorde les crédits.
2. Elle les vend à une société créée pour l'occasion, un **véhicule** (*special purpose entity*, SPE, *issuer*).
3. Le SPE émet des obligations, garanties par **ces crédits et rien d'autre** : des **ABS** (*asset-backed securities*).
4. Un **gestionnaire** (*servicer*), souvent la banque elle-même, encaisse les mensualités et les transmet.
5. Un **fiduciaire** (*trustee*) veille sur les droits des investisseurs.

Pourquoi un véhicule à part ? Parce qu'il est **à l'abri de la faillite** (*bankruptcy-remote*) de la banque. Si elle s'effondre, ses créanciers ne peuvent pas toucher les crédits. C'est un conteneur isolé. Le SPE peut donc être **mieux noté** que la banque qui l'a créé.

### Qui y gagne ?

- **La banque** : elle récupère ses fonds, prête à nouveau, diversifie ses ressources, allège ses exigences de capital.
- **L'investisseur** : il accède à des crédits auto, avec le niveau de risque de son choix.
- **L'économie** : plus de crédit, moins cher, et un risque mieux réparti.

::: question
Alors, pourquoi le mot fait-il peur ?
:::

Parce que celui qui accorde un prêt et le revend le lendemain n'a plus de raison d'être **prudent**. Avant 2008, on a prêté à n'importe qui, empilé, redécoupé, renoté. Depuis, beaucoup de pays obligent l'initiateur à **garder une part** (*skin in the game*).

### Trancher le risque

Prenons 100 millions de crédits. On émet trois **tranches** :

| Tranche | Montant | Marge | Perd en… |
|---------|:---:|:---:|:---:|
| **Senior** (A) | 80 | faible | dernier |
| **Mezzanine** (B) | 14 | moyenne | deuxième |
| **Première perte** (*equity*, C) | 6 | forte | **premier** |

L'argent coule du haut vers le bas ; les pertes montent du bas vers le haut. C'est la **cascade** (*waterfall*). Ce découpage s'appelle la **subordination**, ou *credit tranching*.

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

Avec 10 % de pertes sur les crédits, la tranche senior dort tranquille. C'est ainsi que l'on fabrique du AAA avec des crédits ordinaires. La magie cesse quand **tous** les emprunteurs défaillent en même temps : la corrélation, toujours elle.

### Autres rehaussements

- **Internes** (*internal credit enhancement*) : la subordination ; le **surdimensionnement** (*overcollateralization* : 105 de crédits pour 100 d'obligations) ; l'**excédent de marge** (*excess spread* : les crédits rapportent 7, les obligations coûtent 5).
- **Externes** : la garantie d'une banque ou d'un assureur. Elle ne vaut que ce que vaut le garant.

### L'obligation sécurisée

Une **obligation sécurisée** (*covered bond*) ressemble à un ABS, avec trois différences :

| | *Covered bond* | ABS |
|---|---|---|
| Les crédits… | **restent** au bilan de la banque | sont vendus au SPE |
| Recours | **double** : le gage **et** la banque | le gage seulement |
| Crédits douteux | **remplacés** (*dynamic cover pool*) | gardés |
| Tranches | une seule en général | plusieurs |

Plus sûre, donc moins rémunératrice. Très répandue en Europe.

### Ce que l'on titrise

- **Crédits auto** : amortissables. Le principal revient mois après mois. Risques : défaut, remboursement anticipé (faible), valeur de la voiture.
- **Cartes de crédit** : **non amortissables**. Pendant la **période de blocage** (*lockout*, *revolving period*), les remboursements servent à acheter de nouvelles créances ; les investisseurs ne reçoivent que des intérêts. Puis vient l'amortissement. Si les défauts montent trop, un **amortissement anticipé** se déclenche.
- **Crédits de panneaux solaires**, étudiants, loyers…

### Les CDO

Un **CDO** (*collateralized debt obligation*) titrise un paquet de dettes **géré activement** : un gérant achète et vend. Si ce sont des prêts à des entreprises endettées, c'est un **CLO** (*loan*). Tranches senior, mezzanine, *equity* ; tests de couverture qui coupent l'argent des juniors si le paquet se dégrade.

L'investisseur *equity* gagne la différence entre ce que rapportent les prêts et ce que coûtent les autres tranches. Beaucoup, ou rien.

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
**Question 1, réponse A** *(O12)*. Ses créanciers n'y ont pas accès.

**B** : Le véhicule isole le risque, il ne le supprime pas.\
**C** : Un *servicer* continue d'encaisser et de relancer.
:::

::: exam-answer
**Question 2, réponse B** *(O12)*. 22 − 15 = 7, sur 25.

**A** : On a imputé toute la perte à la mezzanine.\
**C** : La première perte n'absorbe que 15.
:::

::: exam-answer
**Question 3, réponse C** *(O12)*. Il a un double recours : le gage et l'émetteur.

**A** : Ils y restent, c'est l'ABS qui les en sort.\
**B** : Elle n'en a en général qu'une.
:::

::: summary
- Initiateur → **SPE** (à l'abri de sa faillite) → investisseurs. *Servicer* : encaisse. *Trustee* : surveille.
- Pertes : première perte → mezzanine → senior.
- Rehaussement interne : subordination, surdimensionnement, excédent de marge. Externe : un garant.
- *Covered bond* : au bilan, **double recours**, crédits remplacés.
- Auto : amortissable. Cartes : *lockout*, puis amortissement. **CDO** : gérant actif.
:::
