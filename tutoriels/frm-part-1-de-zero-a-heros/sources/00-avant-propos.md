# Avant-propos {.frontmatter}

Mardi, sept heures cinquante. La salle des marchés de la Banque Tamarin s'éveille. Malik Sorel, le trader, vous fait signe depuis son mur d'écrans.

« Ah, le nouveau des risques ! J'ai besoin d'un accord avant l'ouverture. Je veux acheter pour cinquante millions d'obligations à dix ans. C'est de l'État, c'est garanti, il n'y a **aucun risque**. Tu signes ? »

Deux scénarios sont possibles à partir de là.

Dans le premier, vous signez. L'État remboursera, c'est vrai. Le lendemain, les taux d'intérêt montent d'un point, et la position a perdu près de quatre millions. Personne n'a fait faillite. Personne n'a triché. Et vous, vous n'avez rien vu venir.

Dans le second, vous prenez une feuille et vous posez cinq questions. Combien perd-on si les taux montent d'un centième de point ? Et d'un point entier ? Quelle perte ne devrait être dépassée qu'un jour sur cent ? Peut-on se couvrir, avec quoi, et combien cela coûte-t-il ? À qui revendra-t-on tout cela si le marché se fige ? Dix minutes plus tard, vous rendez votre réponse, avec des chiffres.

**Ce cours a un seul objectif : faire de vous la personne du second scénario, et le prouver le jour de l'examen.**

### À qui s'adresse ce cours ?

À vous, si vous préparez la **première partie du FRM** (*Financial Risk Manager*), la certification des gestionnaires de risques financiers délivrée par le GARP. Contrôleur des risques, auditeur, étudiant, comptable, trader curieux : peu importe. Comme son nom l'indique, ce cours part de **zéro**.

Voici ce que je suppose que vous savez déjà :

- additionner, multiplier, prendre un pourcentage ;
- lire une fraction et une puissance, même si c'est rouillé ;
- vous servir d'une calculatrice.

C'est tout. Vous n'avez besoin ni de connaître les options, ni d'avoir déjà vu un logarithme, ni d'avoir travaillé dans une banque. Chaque notion sera expliquée au moment où elle devient utile, ni avant, ni après.

::: question
J'ai entendu dire que le FRM était un examen de mathématiques…
:::

C'est un examen de **risque**, qui parle la langue des chiffres. Les calculs eux-mêmes tiennent sur une petite calculatrice de bureau : des additions, des racines, des exponentielles. Ce qui est difficile, c'est de savoir **lequel** faire, et ce que veut dire le résultat. Et beaucoup de questions ne demandent aucun calcul.

### La Banque Tamarin

Nous n'apprendrons pas les formules en les récitant : nous les ferons travailler. Pendant tout ce cours, vous serez analyste à la direction des risques de la **Banque Tamarin**, une banque qui n'existe que dans ces pages : des agences, une petite salle des marchés, et beaucoup de gens persuadés de ne prendre aucun risque.

| Personnage | Fonction | Son trait de caractère |
|------------|----------|------------------------|
| Hugo Delmas | directeur des risques | a une matrice pour tout |
| Inès Varga | analyste quantitative | répond « ça dépend de l'hypothèse » |
| Malik Sorel | trader | n'a jamais tort, seulement « trop tôt » |
| Bastien Roux | directeur financier | compte tout, même les trombones |
| Solange Prévost | présidente du comité des risques du Conseil | lit tout, même les annexes |
| Lucas Merle | votre voisin de bureau | enthousiaste, et parfois trop rapide |

### Le plan

Le programme officiel compte quatre livres. Nous les suivrons dans l'ordre, avec leur poids à l'examen :

1. **Premiers pas.** L'examen, la calculatrice, et les trois outils mathématiques dont tout le reste a besoin.
2. **Fondations de la gestion des risques** (20 %). À quoi sert un gestionnaire de risques, comment on compense le risque par du rendement, et ce que nous apprennent les grandes catastrophes.
3. **Analyse quantitative** (20 %). Probabilités, statistiques, régressions, séries temporelles, simulation, apprentissage automatique.
4. **Marchés et produits financiers** (30 %). Banques, bourses, contrats à terme, options, obligations, swaps.
5. **Évaluation et modèles de risque** (30 %). La valeur en risque, le risque de crédit, les obligations de près, et le prix des options.
6. **Le grand jour.** La méthode, un programme de révision, et deux examens blancs de 100 questions **en anglais**, corrigés en français.

Chaque chapitre se termine par quelques questions « à l'examen » et un résumé. Chaque partie se termine par un **TP** chronométré.

Tout au long du cours, vous croiserez ces encadrés :

::: info
Une information complémentaire, un détail intéressant, une précision.
:::

::: warning
Attention, piège ! C'est souvent là que se perdent les points.
:::

::: question
Une question que vous êtes sans doute en train de vous poser.
:::

::: error
Un raisonnement faux, mais séduisant. L'examinateur l'aime beaucoup.
:::

::: remember
À retenir absolument, souvent une formule.
:::

### Le français et l'anglais

Le FRM se passe **en anglais** (la Chine continentale propose aussi le chinois). Ce cours est en français, parce qu'on comprend mieux une idée nouvelle dans sa langue. Mais je vous donnerai **toujours** le terme anglais, *en italique*, à la première rencontre : c'est lui que vous lirez à l'écran. L'examen blanc est en anglais, et un glossaire bilingue vous attend à la fin.

::: warning
Une conséquence amusante : en français, on écrit 1 234,5 ; en anglais, 1,234.5. Dans les chapitres, les nombres sont écrits à la française. Dans les examens blancs, à l'anglaise. Ne prenez pas une virgule pour une autre.
:::

### D'où vient ce que vous allez lire

Le format de l'examen, les dates, les tarifs et les règles viennent des pages publiques du GARP, lues le **28 décembre 2026**. Le plan suit les quatre domaines officiels et leurs chapitres.

::: info
Le document détaillé des objectifs d'apprentissage (*FRM Learning Objectives*) est mis à jour chaque 1ᵉʳ décembre. Il se télécharge gratuitement sur `garp.org`, après avoir rempli un petit formulaire. Je ne l'ai **pas** reproduit. J'ai comparé ce livre, objectif par objectif, à l'édition **2024** ; celle de 2027 garde les mêmes chapitres et les mêmes poids, mais un organisme de préparation signale **six objectifs révisés**, souvent pour demander un calcul là où l'on demandait une description. Je n'ai pas pu lire leur texte exact : téléchargez la dernière édition, et cochez-y vos progrès. En cas de différence, c'est elle qui a raison.
:::

Une autre précision, dont je suis assez fier. **Les résultats de calcul de ce livre n'ont pas été tapés à la main** : ils sont produits par un programme au moment de fabriquer le PDF, y compris ceux des mauvaises réponses. Si vous trouvez un autre résultat que moi, cherchez d'abord un arrondi.

Enfin, aucune question ne vient d'un véritable examen : elles sont confidentielles. Toutes ont été écrites pour vous entraîner. Ce livre est indépendant ; ni le GARP ni personne d'autre ne l'a relu ou approuvé. FRM et GARP sont des marques de la *Global Association of Risk Professionals*.

Malik attend toujours sa signature. Laissons-le patienter un peu : nous y reviendrons, et bien armés. Commençons par faire connaissance avec l'examen.
