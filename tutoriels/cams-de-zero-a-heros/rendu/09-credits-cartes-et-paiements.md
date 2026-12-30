## Crédits, cartes et téléphones

La filiale de paiement par téléphone de la Banque Tamarin a gagné quarante mille clients en trois mois. Adrien, le directeur général, est aux anges. Naïma l'est moins : « On a trois mille comptes ouverts le même dimanche, avec huit adresses de courriel qui se suivent. »

### Le crédit

On imagine mal un criminel emprunter. Pourtant :

- il emprunte, puis **rembourse par anticipation**, en espèces ou depuis un tiers inconnu ;
- il garantit le prêt par un dépôt sale, et **fait défaut** : la banque se paie sur le dépôt, et il garde un prêt tout propre ;
- il obtient un prêt immobilier avec de faux revenus.

::: remember
Un remboursement anticipé n'est pas suspect en soi. La question est : **par qui**, et **avec quel argent** ?
:::

### Les cartes

La **carte de crédit** sert peu au placement, puisqu'on ne peut guère y verser d'espèces. Elle sert surtout à l'empilement : on **paie trop**, puis on demande le remboursement du trop-perçu. La banque renvoie un chèque impeccable.

La **carte prépayée** est plus dangereuse : chargée d'avance, parfois anonyme, minuscule, et transportable. Facteurs de risque : rechargeable, en espèces, sans plafond, utilisable à l'étranger, plusieurs cartes par personne.

### Les commerçants et leurs intermédiaires

Quand vous payez votre pain par carte, votre argent n'arrive pas directement chez la boulangère. Une banque spécialisée le recueille pour elle, puis le lui reverse. Le criminel qui tient un faux commerce en ligne a besoin de ce service comme tout le monde. Il va donc chercher à y entrer déguisé.

Un **acquéreur** (*acquirer*) encaisse les cartes pour les commerçants. Entre les deux se glissent souvent des **prestataires de paiement** (*third-party payment processors*). La banque voit le prestataire, pas ses commerçants. Vous reconnaissez le problème de la correspondance bancaire, avec un terminal de paiement en plus.

Le **blanchiment de transactions** (*transaction laundering*) en profite : un site de vente de tasses encaisse en réalité pour un site de médicaments illégaux.

Signaux d'alerte :

- taux de **rétrofacturation** (*chargebacks*) élevé : beaucoup de clients contestent leur achat, et la banque les rembourse. Certains le font de mauvaise foi, après avoir bien reçu l'objet ; c'est la *friendly fraud* ;
- prix ronds, identiques, pour un catalogue varié ;
- un trafic web ridicule, des ventes énormes ;
- un prestataire qui change souvent de banque, ou en utilise plusieurs sans le dire.

### Le paiement mobile et la monnaie électronique

Il a apporté un compte à des millions de personnes qui n'en avaient pas : c'est de l'**inclusion financière**, et c'est aussi une arme contre le crime, car un paiement tracé vaut mieux qu'un billet. Mais :

- l'ouverture se fait à distance, donc avec de fausses identités ;
- des **agents** (l'épicerie du coin) encaissent les espèces ;
- les virements sont immédiats et souvent irrévocables ;
- un même téléphone peut servir vingt comptes.

### Virements : la règle de voyage

Souvenez-vous : un virement est un message. Si le message ne dit pas **qui** envoie, la banque d'arrivée est aveugle, et la police aussi. Or, d'une banque à l'autre, il est facile de perdre un champ en route, par négligence ou exprès. Il fallait donc une règle.

L'information doit **voyager avec** l'argent. C'est la **recommandation 16** du GAFI, dite *travel rule*. Un virement transfrontière porte le nom et le compte du donneur d'ordre et du bénéficiaire, et une information qui permet d'identifier le premier.

En juin 2025, le GAFI l'a révisée en profondeur : pour les paiements transfrontières entre personnes au-dessus de **1 000** dollars ou euros, il faudra le nom, l'adresse et la date de naissance du donneur d'ordre ; la chaîne de paiement commence chez l'institution qui reçoit l'instruction du client ; des contrôles de concordance devront repérer les virements mal dirigés. Les pays ont jusqu'à **fin 2030**.

Trois rôles, trois devoirs :

| Rôle | Devoir |
|---|---|
| banque du **donneur d'ordre** (*ordering*) | mettre l'information, complète et vérifiée |
| banque **intermédiaire** (*intermediary*) | la transmettre sans la perdre |
| banque du **bénéficiaire** (*beneficiary*) | repérer ce qui manque, et décider : exécuter, rejeter, suspendre |

Et un détail technique que vous aimerez : avec la norme **ISO 20022**, ces informations quittent les champs de texte libre pour des balises structurées. On peut enfin filtrer un **pays** sans tomber sur la rue de Cuba.

### Les comptes du dimanche

Naïma a tiré le fil. Trois mille comptes, onze téléphones, une série d'adresses de courriel. Un robot. Quelqu'un fabriquait des comptes de mules en gros, avant même d'avoir les victimes. On a bloqué les ouvertures, conservé les traces, et déclaré.

### À l'examen

::: exam-question
**Question 1.** A cardholder pays USD 40,000 toward a credit card balance of USD 3,000, then asks for the difference by cashier's check. What is the main concern?

**A.** The customer may not understand how the billing cycle works.\
**B.** The bank will lose interest income on the unpaid balance.\
**C.** The refund gives illicit funds a clean origin.\
**D.** The overpayment proves that the customer committed card fraud.
:::

::: exam-question
**Question 2.** An online store selling mugs processes card payments for an undisclosed site that sells illegal medicines. What is this called?

**A.** Friendly fraud committed by the store's own customers\
**B.** Merchant onboarding under simplified due diligence\
**C.** Account takeover of the merchant by an outside attacker\
**D.** Transaction laundering
:::

::: exam-answer
**Question 1, answer C** *(A7)*. Le chèque de la banque devient l'explication ; c'est de l'empilement.

**A** : Une erreur est possible, mais pas à cette échelle, et elle n'est pas le principal souci.\
**B** : C'est une question commerciale, pas un risque de criminalité.\
**D** : Rien n'est prouvé : c'est un signal, pas une preuve.
:::

::: exam-answer
**Question 2, answer D** *(A7)*. Un commerçant de façade encaisse pour une activité cachée.

**A** : C'est la contestation abusive d'un achat réel.\
**B** : C'est une façon d'entrer en relation, pas un montage.\
**C** : Le commerçant est ici complice, pas victime.
:::

::: summary
- Crédit : remboursement anticipé par un tiers, défaut volontaire sur dépôt nanti.
- Carte : **trop-perçu** remboursé. Prépayée : anonymat, rechargement, plafonds.
- Prestataires de paiement : on ne voit pas les commerçants. *Chargebacks* élevés, *transaction laundering*.
- **Recommandation 16** : l'information voyage avec l'argent. Révision de juin 2025, applicable au plus tard fin **2030**.
- Donneur d'ordre, intermédiaire, bénéficiaire : chacun son contrôle.
:::
