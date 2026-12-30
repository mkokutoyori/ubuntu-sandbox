## L'identité numérique

La filiale mobile ouvre un compte en quatre minutes. Le client photographie sa carte d'identité, se filme en tournant la tête, et c'est fini. Aucun humain ne l'a vu.

« Et si le visage est faux ? » demande Lucas.

« Bonne question, dit Naïma. Le mois dernier, douze visages différents avaient la même oreille gauche. »

### Vérifier sans se voir

À distance, il faut répondre à trois questions successives. La pièce est-elle **authentique** ? Celui qui la présente en est-il le **titulaire** ? Est-il **réellement là** ?

| Étape | Ce qu'on fait | L'attaque |
|---|---|---|
| **preuve d'identité** (*identity proofing*) | lire la pièce, contrôler la puce et les sécurités | document retouché ou volé |
| **comparaison du visage** | rapprocher le selfie et la photo | masque, sosie |
| **détection du vivant** (*liveness detection*) | demander un mouvement, analyser la texture | vidéo rejouée, **hypertrucage** (*deepfake*) |

Le GAFI a publié en 2020 un guide sur l'identité numérique. Son message central : une ouverture à distance n'est **pas forcément** à haut risque. Avec un système d'identité **fiable et indépendant**, elle peut être de risque normal, voire faible. Tout dépend du niveau de confiance (*assurance level*) du système.

### Authentifier, ensuite

Vérifier l'identité se fait **une fois**. S'assurer que c'est toujours la bonne personne se fait **chaque jour** : c'est l'**authentification**. Vous connaissez les trois facteurs : ce que je **sais**, ce que j'**ai**, ce que je **suis**. Deux au moins, et de familles différentes.

S'y ajoute la **biométrie comportementale** : la façon de taper, de tenir le téléphone. Et les signaux techniques : appareil, adresse IP, langue, heure. Une cliente de 80 ans qui colle son mot de passe à trois heures du matin depuis un émulateur Android mérite une petite vérification.

### Le client toujours à jour

Au chapitre 29, nous avons croisé la **connaissance permanente du client** (*perpetual KYC*, pKYC). Le calendrier dit : « on relira ce dossier dans trois ans ». La vie, elle, n'attend pas. Avec le pKYC, des sources branchées en continu préviennent quand un fait **change** : dirigeant, actionnaire, adresse, liste, presse, comportement.

Ce qui change peut être sans intérêt. Il faut donc définir quels événements comptent (**matérialité**), ce que la machine traite seule, et ce qui réveille un humain. Un pKYC mal réglé remplace un arriéré de revues par un arriéré de notifications.

Conditions du succès : des **données propres** (chapitre 37), des sources fiables, une piste d'audit, et l'accord du superviseur sur le principe.

### Partager une identité ?

Pourquoi montrer son passeport à neuf banques ? On imagine des identités **réutilisables**, des portefeuilles numériques (l'Union européenne en déploie un), des registres communs. Gros avantage : on ne montre que le nécessaire, « j'ai plus de 18 ans », sans donner sa date de naissance. Gros risque : si l'identité commune est compromise, elle l'est **partout**.

::: remember
Un système d'identité numérique aide à répondre à « est-ce bien elle ? ». Il ne dit rien de « pourquoi ce compte ? » ni de « d'où vient l'argent ? ». Il remplace une partie de la vigilance, pas la vigilance.
:::

### N'oublier personne

Certains n'ont pas de téléphone récent, pas de papiers biométriques, ou un visage que l'algorithme reconnaît mal parce qu'il en a peu vu de semblables. Un parcours entièrement automatique les exclut en silence. On garde une **autre voie**, avec un humain.

### À l'examen

::: exam-question
**Question 1.** According to FATF guidance, how should a bank rate remote onboarding that relies on a trustworthy digital ID system?

**A.** It is prohibited unless the customer later visits a branch.\
**B.** It is always low risk, because machines do not make mistakes.\
**C.** It may present standard or even lower risk, depending on assurance.\
**D.** It must always be rated as high risk, whatever the system.
:::

::: exam-question
**Question 2.** What is the main idea behind perpetual KYC?

**A.** Due diligence ends once the customer has been verified once.\
**B.** Reviews are triggered by relevant changes as they occur.\
**C.** Customers must submit their passport again every single month.\
**D.** All customer information is kept forever without any limit.
:::

::: exam-answer
**Question 1, answer C** *(D5)*. Le niveau de confiance du système décide.

**A** : Aucune interdiction de ce type.\
**B** : Les attaques par faux visages montrent le contraire.\
**D** : C'est l'idée que le guide de 2020 a corrigée.
:::

::: exam-answer
**Question 2, answer B** *(D5)*. On passe du calendrier à l'événement, en continu.

**A** : C'est l'inverse.\
**C** : Ce serait un calendrier, et un calvaire.\
**D** : « Permanent » qualifie la mise à jour, pas la conservation.
:::

::: summary
- À distance : pièce **authentique**, bon **titulaire**, personne **vivante**.
- Une ouverture à distance n'est **pas automatiquement** à haut risque (guide du GAFI, 2020).
- Authentification : au moins deux facteurs de **familles différentes**.
- **pKYC** : on revoit quand un fait change, selon des événements définis.
- L'identité numérique ne remplace pas la compréhension du client.
:::
