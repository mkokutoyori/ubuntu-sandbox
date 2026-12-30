## Norme V : savoir, et le prouver

Cette norme vous sera familière. Elle dit, en somme : fais tes recherches, documente tes hypothèses, garde tes journaux.

### V(A) Diligence et base raisonnable

**La règle.** Être sérieux, indépendant et rigoureux. Fonder toute recommandation sur une base **raisonnable et suffisante**, appuyée sur de vraies recherches.

La profondeur dépend du **contexte** : conseiller un bon du Trésor ne demande pas le même travail qu'un placement dans une start-up.

- **recherche d'un tiers** : on peut l'utiliser, à condition d'avoir vérifié sa **qualité** : méthode, hypothèses, date, indépendance ;
- **recherche quantitative** : il faut comprendre le modèle, ses **hypothèses** et ses **limites**, et le tester dans des cas **extrêmes**. « La machine l'a dit » n'est pas une base raisonnable ;
- **avis de groupe** : vous n'êtes pas d'accord avec la conclusion du comité, mais son raisonnement est solide ? Vous pouvez laisser votre nom. Notez votre désaccord ;
- **gérant externe** : l'enquête porte aussi sur ses contrôles et ses équipes, pas seulement sur ses beaux rendements.

> **Cas.** Une rumeur court, un article anonyme annonce une fusion. Octave recommande l'achat dans l'heure. **Violation.** Même s'il gagne : un bon résultat ne répare pas une mauvaise méthode.

Comment reconnaître une base raisonnable ? Posez-vous les questions d'une bonne revue de code, avant de publier :

1. D'où viennent les données, et sont-elles à jour ?
2. Quelles hypothèses portent le résultat ? Que devient-il si la principale est fausse ?
3. Le modèle a-t-il été essayé sur une période qui n'a pas servi à le construire ?
4. Ai-je cherché ce qui me donnerait **tort** ?
5. Un collègue pourrait-il refaire mon calcul avec mon dossier ?

> **Cas.** Idriss reçoit l'étude d'un cabinet réputé sur le vélo cargo. Il vérifie la date, la méthode d'enquête et la taille de l'échantillon, compare deux chiffres avec une source publique, puis cite l'étude dans son rapport. **Conforme.** S'il s'était contenté de la réputation du cabinet, il aurait manqué à la norme, même avec les mêmes chiffres.

### V(B) Communiquer avec les clients

**La règle**, en cinq points :

1. révéler la **nature des services** et leurs **coûts** (un ajout récent) ;
2. décrire le **processus** d'investissement, et signaler vite tout **changement important** ;
3. révéler les **limites** et les **risques** importants ;
4. choisir et présenter les **facteurs** qui comptent ;
5. distinguer **fait** et **opinion**.

« Le chiffre d'affaires a augmenté de 11 % » : fait. « Il doublera d'ici cinq ans » : opinion. Une prévision est **toujours** une opinion, même avec trois décimales.

La frontière se joue souvent à un verbe près :

| À éviter | Correct |
|----------|---------|
| « Merisier vendra pour 220 M€ en 2027. » | « Nous **prévoyons** 220 M€ de ventes en 2027, si le marché croît de 10 %. » |
| « Le titre est sous-évalué. » | « **Selon notre modèle**, le titre est sous-évalué. » |
| « Ce fonds est peu risqué. » | « Ce fonds a varié de 9 % par an ; il peut perdre davantage, et son principal risque est la hausse des taux. » |
| « Notre algorithme choisit les titres. » | « Notre modèle classe les titres selon trois facteurs ; une analyste valide chaque achat. » |

La colonne de droite est plus longue. Elle donne au client de quoi juger, et à vous de quoi vous défendre.

Un rapport court est permis, si l'on indique que l'analyse complète est disponible. Et le média n'y change rien : un message de 280 caractères reste une communication.

> **Cas.** Salomé abandonne son modèle de sélection pour un nouvel outil d'apprentissage automatique. Les résultats sont meilleurs ; elle n'écrit à personne. **Violation** : le processus a changé, les clients devaient le savoir.

### V(C) Conserver les archives

**La règle.** Créer et garder ce qui **justifie** les analyses, les recommandations et les communications.

- notes de réunion, données, hypothèses du modèle, courriels, messages, publications en ligne ;
- sur papier ou numérique, peu importe ;
- combien de temps ? Ce que demandent le **régulateur** ou l'**employeur**. À défaut, CFA Institute recommande **sept ans** au moins ;
- les archives appartiennent à l'**employeur**. Changer de maison oblige à **refaire** le dossier, à partir de sources publiques ou avec son accord.

> **Cas.** Théo quitte la maison et emporte le tableur de Merisier « puisque c'est lui qui l'a fait ». **Violation** : le fichier appartient à son employeur. Il peut en revanche reconstruire un modèle chez le suivant, avec les comptes publiés et ce qu'il a appris.

Un analyste qui ne peut pas reproduire son résultat n'a pas de résultat. Vous versionnez déjà votre code : versionnez aussi vos **hypothèses** et vos **données**.

### À l'examen

::: exam-question
**Question 1.** Une analyste recommande un titre à partir d'un modèle acheté à un fournisseur, dont elle ignore les hypothèses. Le titre monte de 30 %. Que dire ?

**A.** Elle est en règle, puisque la recommandation était bonne.\
**B.** Elle a violé la norme sur la base raisonnable.\
**C.** Elle est en règle, puisque le fournisseur est responsable.
:::

::: exam-question
**Question 2.** Quelle phrase, dans un rapport, viole la distinction entre fait et opinion ?

**A.** « Le bénéfice sera de 1,65 euro l'an prochain. »\
**B.** « Le bénéfice a été de 1,50 euro l'an dernier. »\
**C.** « Nous estimons le bénéfice à 1,65 euro l'an prochain. »
:::

::: exam-question
**Question 3.** Ni la loi ni l'employeur ne fixent de durée de conservation. Que recommande CFA Institute ?

**A.** Aucune conservation\
**B.** Un an\
**C.** Au moins sept ans
:::

::: exam-question
**Question 4.** Un membre d'un comité désapprouve la conclusion finale, mais la juge fondée sur un travail sérieux. Que peut-il faire ?

**A.** Laisser son nom sur le rapport\
**B.** Publier un rapport contraire sans prévenir\
**C.** Retirer obligatoirement son nom
:::

::: exam-answer
**Question 1, réponse B** *(E7)*. Elle devait comprendre et vérifier le modèle, quel que soit le résultat.

**A** : Un résultat heureux ne prouve pas la qualité de la méthode.\
**C** : Celui qui recommande doit avoir vérifié sa source.
:::

::: exam-answer
**Question 2, réponse A** *(E7)*. Une prévision est présentée comme une certitude.

**B** : C'est un fait vérifiable.\
**C** : Le mot « estimons » signale une opinion.
:::

::: exam-answer
**Question 3, réponse C** *(E7)*. C'est la durée recommandée en l'absence d'autre règle.

**A** : Des archives appropriées sont exigées par la norme V(C).\
**B** : La durée serait bien trop courte pour justifier un avis ancien.
:::

::: exam-answer
**Question 4, réponse A** *(E7)*. Une base raisonnable suffit, même sans unanimité.

**B** : Il agirait contre son employeur.\
**C** : Il le peut, mais rien ne l'y oblige.
:::

::: summary
- **V(A)** : base raisonnable **avant** d'agir. Vérifier les tiers et comprendre les modèles. Le bon résultat n'excuse rien.
- Désaccord avec un groupe sérieux : on peut garder son nom.
- **V(B)** : services et **coûts**, processus et ses changements, risques, facteurs, **fait ≠ opinion**.
- **V(C)** : archives ; **7 ans** à défaut d'autre règle ; elles appartiennent à l'employeur.
:::
