## Analyser les flux de trésorerie

Deux entreprises ont toutes les deux un flux d'exploitation de 21 millions d'euros. La première a bien vendu, et ses clients ont payé. La seconde a cessé de payer ses fournisseurs. Le même nombre annonce un bel avenir pour l'une, de gros ennuis pour l'autre.

Au chapitre précédent, nous avons appris à construire le tableau des flux. Nous allons maintenant l'interpréter. Nous y chercherons trois choses : l'argent vient-il d'une source durable ? combien en reste-t-il réellement pour ceux qui ont financé l'entreprise ? et le bénéfice affiché est-il crédible ?

### D'où vient l'argent, et où va-t-il ?

Un particulier peut trouver de l'argent de trois façons : en travaillant, en vendant ses meubles ou en empruntant. Seule la première peut durer toute la vie. Pour une entreprise, c'est pareil : à long terme, l'argent doit venir de l'**exploitation**.

Le signe des trois flux donne donc déjà un portrait.

- Une jeune entreprise dépense plus qu'elle n'encaisse, achète des machines et vit de l'argent des investisseurs : exploitation négative, investissement négatif, financement positif.
- Une entreprise en **croissance** gagne de l'argent, en investit beaucoup et emprunte le complément : positif, négatif, positif. C'est le cas de Merisier.
- Une entreprise **installée** gagne assez pour investir et pour rendre de l'argent à ses prêteurs et actionnaires : positif, négatif, négatif.
- Une entreprise **en difficulté** perd de l'argent, vend ses biens et rembourse des banques inquiètes : négatif, positif, négatif.

On peut aussi rapporter chaque flux aux ventes. Pour Merisier, le flux d'exploitation représente 10,5 % des ventes, et les achats de machines tout autant. Autrement dit, tout l'argent produit par l'activité est réinvesti.

### Ce qui reste vraiment : le flux disponible

Un chauffeur de taxi encaisse 3 000 euros par mois. Peut-il tout dépenser ? Non : il doit mettre de côté de quoi remplacer sa voiture, sans quoi il ne travaillera plus. Ce qui reste après cela est réellement disponible.

Pour une entreprise, on fait le même calcul : on part du flux d'exploitation et on retire les achats de machines. Le résultat s'appelle le **flux de trésorerie disponible** (*free cash flow*). C'est l'un des nombres les plus utilisés de la finance, car c'est de lui que dépend la valeur de l'entreprise, comme nous le verrons au chapitre 51.

Il faut encore préciser : disponible **pour qui** ? Deux groupes ont apporté de l'argent, les prêteurs et les actionnaires. Il y a donc deux versions.

**Pour tout le monde.** On cherche ce que l'activité peut verser à l'ensemble des prêteurs et des actionnaires. Il s'appelle le *free cash flow to the firm*, **FCFF**.

$$ FCFF = CFO + \text{intérêts} \times (1 - t) - \text{capex} $$

Pourquoi ajouter les intérêts ? Parce qu'ils ont été retirés du flux d'exploitation alors qu'ils sont justement versés à l'un des deux groupes. Pourquoi multiplier par (1 − t), où t est le taux d'impôt ? Parce qu'ils font économiser de l'impôt, comme nous l'avons vu avec les obligations convertibles au chapitre 28.

Pour Merisier : 21 + 5 × (1 − 0,25) − 21 = **3,75 millions d'euros**.

**Pour les seuls actionnaires.** Les intérêts sont déjà payés, on n'y touche pas. En revanche, l'argent des nouveaux emprunts est à leur disposition, et celui des remboursements ne l'est plus. C'est le *free cash flow to equity*, **FCFE**.

$$ FCFE = CFO - \text{capex} + \text{emprunts nets} $$

Les emprunts nets sont les nouveaux emprunts moins les remboursements. Pour Merisier : 21 − 21 + 8 = **8 millions d'euros**.

Que nous apprennent ces nombres ? Merisier a versé 6 millions de dividendes, et elle avait 8 millions de disponibles : tout semble aller. Mais regardez d'où viennent ces 8 millions : 21 − 21 = 0, plus 8 d'emprunt. Sans la banque, il ne serait rien resté. Les dividendes de cette année ont donc été financés par la dette. Ce n'est pas forcément grave pour une entreprise qui s'agrandit, mais cela ne peut pas durer toujours.

::: info
On peut aussi calculer le FCFF en partant du résultat net, si l'énoncé ne donne pas le CFO. On ajoute les charges qui ne sont pas de l'argent et les intérêts après impôt, on retire le capex et l'argent absorbé par les stocks et les créances, net des fournisseurs : 15 + 10 + 3,75 − 21 − 4 = 3,75. Le résultat est identique.
:::

::: warning
Si une entreprise IFRS a classé ses intérêts payés en **financement**, ils n'ont jamais été retirés du CFO. Il ne faut donc pas les ajouter. Vérifiez ce point avant de calculer.
:::

### Le bénéfice est-il suivi d'argent ?

Une entreprise dont le bénéfice augmente chaque année alors que son flux d'exploitation stagne a un problème : elle compte des ventes que personne ne paie, ou elle remplit ses entrepôts. On compare donc les deux. Pour Merisier, le flux d'exploitation divisé par le résultat opérationnel donne 21 ÷ 25 = **0,84** (*cash-to-income*). Et le flux d'exploitation (21) dépasse le résultat net (15) : c'est bon signe.

D'autres rapports répondent à d'autres questions. Ceux-ci mesurent la **performance**, c'est-à-dire l'argent produit par rapport aux moyens employés.

| On rapporte le CFO… | Merisier | Lecture |
|-------|:---:|--------|
| aux ventes | 10,5 % | encaissé pour 100 euros vendus |
| aux actifs moyens | 13,1 % | produit par 100 euros d'actifs |
| aux capitaux propres moyens | 32,6 % | produit pour 100 euros des actionnaires |
| au nombre d'actions | 2,10 € | après retrait des dividendes de préférence |

Et ceux-ci mesurent la **solidité** : l'argent produit suffit-il à faire face aux engagements ?

| Rapport | Merisier | Lecture |
|-------|:---:|--------|
| CFO ÷ dette totale (*debt coverage*) | 26,3 % | part de la dette remboursable en un an |
| (CFO + intérêts + impôts payés) ÷ intérêts | 6,2 | combien de fois on peut payer les intérêts |
| CFO ÷ capex | 1,00 | l'activité paie-t-elle les machines ? |
| CFO ÷ dividendes | 3,5 | l'activité paie-t-elle les dividendes ? |

Il faudrait presque quatre ans de flux d'exploitation, sans acheter aucune machine, pour rembourser toute la dette. Les intérêts, en revanche, sont largement couverts.

### Comment embellir un flux d'exploitation

On entend souvent que « le bénéfice s'arrange, mais l'argent ne ment pas ». C'est en partie faux. Plusieurs moyens permettent de gonfler le flux d'exploitation d'une année.

- **Payer les fournisseurs plus tard.** L'argent reste sur le compte au 31 décembre. Mais il faudra bien les payer en janvier.
- **Vendre ses créances à une banque.** Elle verse tout de suite ce que les clients auraient payé l'an prochain. L'argent de l'année suivante est donc déjà consommé.
- **Immobiliser des dépenses courantes**, comme au chapitre 27 : la dépense passe de l'exploitation à l'investissement.
- **Classer les intérêts en financement**, quand les normes le permettent.

Les deux premiers moyens ne fonctionnent qu'une fois. On les repère en regardant plusieurs années et en observant si les fournisseurs, les créances ou les stocks ont bougé de façon inhabituelle.

::: error
« Le flux disponible est négatif, donc l'entreprise va mal. » Pas forcément. Un opérateur qui installe la fibre dans tout un pays dépense énormément avant d'encaisser ses premiers abonnements. La vraie question est de savoir si ce qu'il investit rapportera assez. Nous y répondrons au chapitre 43.
:::

### À l'examen

::: exam-question
**Question 1.** Une entreprise a un flux d'exploitation de 90, des intérêts payés de 20 (classés en exploitation), un taux d'impôt de 30 %, un capex de 50 et un remboursement net de dette de 10. Quel est son FCFF ?

**A.** 60\
**B.** 54\
**C.** 30
:::

::: exam-question
**Question 2.** Une entreprise a un CFO positif, un CFI négatif et un CFF négatif depuis cinq ans. Quel portrait est le plus probable ?

**A.** Une jeune pousse en forte croissance\
**B.** Une entreprise en détresse\
**C.** Une entreprise mature qui s'autofinance
:::

::: exam-question
**Question 3.** Le résultat net augmente depuis quatre ans, pendant que le flux d'exploitation stagne. Quelle explication faut-il examiner d'abord ?

**A.** Des créances et des stocks qui gonflent\
**B.** Des amortissements en hausse\
**C.** Des délais fournisseurs plus longs
:::

::: exam-answer
**Question 1, réponse B** *(C5)*. Le FCFF revient à tous les apporteurs de fonds. On rajoute donc les intérêts après impôt, et l'on ignore le remboursement de la dette : 90 + 20 × 0,70 − 50.

**A** : On a remis les intérêts sans retirer l'économie d'impôt.\
**C** : C'est le FCFE : 90 − 50 − 10.
:::

::: exam-answer
**Question 2, réponse C** *(C5)*. Elle investit et rend de l'argent à ses financeurs grâce à son activité.

**A** : Elle aurait en général besoin de financements extérieurs, donc un CFF positif.\
**B** : Elle aurait un CFO négatif et vendrait ses actifs.
:::

::: exam-answer
**Question 3, réponse A** *(C5)*. Le bénéfice est alors constaté sans que l'argent rentre.

**B** : Ils réduisent le résultat sans toucher au flux : l'écart irait dans l'autre sens.\
**C** : Ils augmenteraient le flux d'exploitation.
:::

Nous avons fait le tour des grands documents. Il est temps d'entrer dans les détails. Certaines lignes des comptes dépendent d'un **choix** de l'entreprise, et la première est celle des stocks.

::: summary
- À long terme, l'argent doit venir de l'**exploitation**. Le signe des trois flux esquisse le portrait de l'entreprise.
- **FCFF** = CFO + intérêts × (1 − t) − capex : disponible pour les prêteurs et les actionnaires.
- **FCFE** = CFO − capex + emprunts nets : disponible pour les actionnaires.
- Intérêts classés en financement : ne pas les ajouter.
- Un CFO durablement inférieur au bénéfice est un signe inquiétant.
- On peut embellir un CFO en payant plus tard, en vendant ses créances, en immobilisant des frais ou en reclassant.
:::
