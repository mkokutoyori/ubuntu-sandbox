## Ne pas mourir guérie : la liquidité

Une entreprise peut être rentable, avoir un carnet plein, et mourir un mardi parce que la paie tombe le lundi. Le manque de trésorerie tue plus vite que le manque de bénéfice.

### Le cycle de conversion

Rappel du chapitre 37 :

$$ CCC = DOH + DSO - DPO $$

jours de stock + délai client − délai fournisseur. Un cycle long immobilise de l'argent. Un cycle **négatif** fait rêver : le supermarché encaisse le client tout de suite, et paie son fournisseur dans soixante jours. Ses fournisseurs financent ses magasins.

Raccourcir le cycle de Merisier de 10 jours libérerait à peu près 10 × {{= b.costOfSales ; 0}} ÷ 365 = **{{= b.costOfSales/36.5 ; 1}} M€**, par exemple en réduisant les stocks. C'est mieux qu'un emprunt : c'est gratuit, et c'est définitif.

Trois leviers, trois limites :

- moins de **stocks** : risque de rupture ;
- clients qui paient plus vite : risque de les perdre ;
- fournisseurs payés plus tard : risque de perdre la **remise**, ou le fournisseur.

### Combien coûte le crédit d'un fournisseur ?

« 2/10, net 30 » : 2 % de remise si vous payez en 10 jours, sinon le total à 30 jours. Renoncer à la remise, c'est payer 2 pour emprunter 98 pendant 20 jours.

$$ EAR = \left(1 + \frac{2}{98}\right)^{365/20} - 1 $$

soit **{{= ((1+2/98)**(365/20)-1)*100 ; 1}} %** par an. N'importe quelle banque est moins chère !

::: remember
Le taux d'un crédit fournisseur : (1 + remise ÷ (1 − remise)) puissance 365 ÷ (jours gagnés), moins 1. Tant que ce taux dépasse celui de la banque, on emprunte à la banque et l'on prend la remise.
:::

### La liquidité, en deux étages

**Sources primaires** (*primary sources*), celles de tous les jours : la caisse, les encaissements, les lignes de crédit bancaire. S'en servir ne change rien à l'activité.

**Sources secondaires** (*secondary sources*), celles des mauvais jours : reporter des investissements, couper le dividende, renégocier la dette, vendre des actifs, émettre des actions en urgence, demander la protection de la loi sur les faillites. S'en servir **change** l'entreprise, et envoie un signal.

Ce qui gêne la liquidité :

- les **freins** (*drags*) sur les entrées : clients en retard, stocks invendables, crédit bancaire qui se resserre ;
- les **ponctions** (*pulls*) sur les sorties : fournisseurs qui exigent un paiement plus rapide, ligne de crédit supprimée.

Pour comparer, on reprend les ratios *current*, *quick* et *cash*. Merisier est à {{= 65/28 ; 2}}, {{= 1.25 ; 2}} et {{= 10/28 ; 2}}.

### Trois tempéraments

| Approche | Actifs courants | Financement | Avantage | Défaut |
|----------|-----------------|-------------|----------|--------|
| **Prudente** (*conservative*) | abondants | long terme, actions | on dort bien | coûte cher |
| **Agressive** (*aggressive*) | serrés | court terme | bon marché | panne au premier choc |
| **Modérée** (*moderate*) | intermédiaires | le permanent à long terme, le saisonnier à court terme | équilibre | demande de prévoir |

Une partie du besoin en fonds de roulement est **permanente** : il y a toujours un minimum de stock. L'autre est **saisonnière** : les vélos s'entassent en février, avant le printemps. La règle de bon sens : financer le permanent avec du long, le saisonnier avec du court. Vous reconnaissez la question des instances réservées et des instances à la demande.

### Où trouver de l'argent à court terme ?

- **Ligne non confirmée** (*uncommitted*) : la banque peut refuser, justement le jour où il pleut ;
- **ligne confirmée** (*committed*) : elle s'engage, contre une commission ;
- **crédit renouvelable** (*revolver*) : confirmé, plusieurs années, le plus solide ;
- **prêt garanti** par des créances ou des stocks ;
- **affacturage** (*factoring*) : on vend ses créances ;
- **billets de trésorerie** (*commercial paper*) : les très grandes entreprises empruntent directement aux marchés.

On choisit selon la **taille**, la qualité de crédit et le droit local. Et l'on diversifie : un seul prêteur est un point de défaillance unique.

### À l'examen

{{drill:ch042}}

::: summary
- CCC = stock + clients − fournisseurs. Le réduire libère de l'argent.
- Renoncer à « 2/10, net 30 » coûte {{= ((1+2/98)**(365/20)-1)*100 ; 0}} % par an.
- Liquidité **primaire** : caisse, encaissements, lignes. **Secondaire** : vendre, couper, renégocier ; elle change l'entreprise.
- *Drags* : l'argent rentre tard. *Pulls* : il sort tôt.
- Prudente, agressive, modérée. Permanent ↔ long terme, saisonnier ↔ court terme.
:::
