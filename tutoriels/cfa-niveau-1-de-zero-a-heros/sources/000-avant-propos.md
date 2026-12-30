# Avant-propos {.frontmatter}

Imaginez la scène. Vous êtes informaticien chez **Cormoran Gestion**, une société dont le métier est de placer l'argent que d'autres lui confient. Vous avez écrit le logiciel qui affiche les placements des clients. Un lundi matin, vous entrez dans la salle de réunion pour réparer le vidéoprojecteur, et vous tombez au milieu d'une discussion.

Un gérant propose d'investir deux millions d'euros dans une entreprise qui fabrique des vélos, les **Ateliers Merisier**. Ses arguments sont simples : les vélos sont magnifiques, le bénéfice a augmenté de 18 % en un an, et l'action coûte 24 euros, ce qu'il trouve bon marché. Nadia Ferrand, la directrice des investissements, l'écoute, puis se tourne vers vous : « Vous qui voyez passer tous nos chiffres, qu'en pensez-vous ? »

Aujourd'hui, vous répondriez sans doute que ce n'est pas votre métier. C'est normal : pour répondre, il faudrait savoir ce qu'est exactement une action, comment on calcule un bénéfice, pourquoi une entreprise peut annoncer un gros bénéfice et ne plus avoir d'argent sur son compte, et ce que veut dire « bon marché » quand on parle d'un morceau d'entreprise.

Ce livre vous apprend tout cela, en partant de rien. À la dernière page, vous saurez répondre à Nadia, avec des arguments et des chiffres. Et vous serez prêt pour un examen reconnu dans le monde entier, qui vérifie justement que l'on sait le faire : le **niveau I du CFA** (*Chartered Financial Analyst*, que l'on peut traduire par « analyste financier agréé »).

### À qui s'adresse ce livre ?

À vous, si vous préparez cet examen, ou si vous voulez simplement comprendre la finance, et que vous **ne venez pas de ce milieu**. Je pars vraiment de zéro. Voici tout ce que je suppose :

- vous savez calculer un pourcentage et lire une fraction ;
- vous acceptez de voir une lettre à la place d'un nombre dans une formule, à condition que l'on vous dise ce qu'elle représente ;
- vous avez déjà écrit un peu de code. Une boucle et un `if` suffisent. Si ce n'est pas le cas, vous pouvez sauter les petits programmes sans perdre le fil.

Vous n'avez pas besoin de posséder des actions, ni d'avoir déjà lu les comptes d'une entreprise, ni de comprendre les pages économiques du journal.

::: question
Je suis informaticien. Est-ce que cela va me gêner, ou m'aider ?
:::

Cela va surtout vous aider. La finance est faite de mécanismes : une règle, des entrées, une sortie. La comptabilité, par exemple, est un journal où l'on inscrit chaque opération dans l'ordre, puis que l'on résume : vous avez déjà conçu des systèmes de ce genre. Quand un mécanisme ressemble vraiment à quelque chose que vous connaissez, je vous le signalerai. Mais je l'expliquerai toujours d'abord pour lui-même.

Il y a tout de même une habitude à changer. Un programme donne une réponse exacte, et la même à chaque exécution. En finance, on travaille sur l'avenir, et personne ne le connaît. La plupart des résultats seront donc des **estimations**. On apprendra à les calculer, mais aussi à se demander de combien on peut se tromper.

### Comment le livre explique

Chaque chapitre suit le même chemin. On part d'une question que l'on ne sait pas encore résoudre. On la traite d'abord sur un exemple minuscule, avec des nombres que l'on peut calculer à la main. Une fois l'idée comprise, je lui donne son nom, en français puis en anglais. La formule ne vient qu'ensuite : elle résume un raisonnement que vous aurez déjà fait.

Les chapitres se suivent, et chacun se sert des précédents. Si vous débutez, lisez-les dans l'ordre. Quand une notion ancienne revient après une longue absence, je la rappelle en une phrase et j'indique le chapitre où elle a été expliquée.

Des encadrés de couleur ponctuent le texte. En voici la légende.

::: info
Une précision ou un complément. On peut le sauter à la première lecture.
:::

::: question
Une question que vous vous posez probablement à cet endroit. La réponse suit.
:::

::: warning
Un piège. Prenez le temps de lire ces encadrés : c'est souvent là que l'on perd des points à l'examen.
:::

::: error
Un raisonnement qui a l'air juste et qui ne l'est pas, avec l'explication de ce qui cloche.
:::

::: remember
Ce qu'il faut absolument garder en mémoire, par exemple une formule.
:::

Les petits programmes en **Python** n'utilisent aucune bibliothèque. Ils refont, sous une autre forme, un calcul déjà expliqué dans le texte. Le jour de l'examen, vous n'aurez pas d'ordinateur, seulement une calculatrice : ce sont donc les calculs écrits en toutes lettres qu'il faut savoir refaire.

### Ceux que vous allez croiser

Pour ne pas rester dans l'abstrait, le livre suit deux histoires.

La première est celle de **Camille**, une cliente. Elle a économisé 10 000 euros et se demande quoi en faire. À travers elle, on se posera les questions d'une personne qui place son argent : combien puis-je gagner ? que puis-je perdre ? à qui faire confiance ?

La seconde est celle des **Ateliers Merisier**, le fabricant de vélos. L'entreprise est fictive, mais ses comptes sont complets et cohérents. On les lira ligne par ligne, on jugera ses dettes, on estimera la valeur de son action. C'est elle qui nous permettra de répondre à la question du lundi matin.

Quelques collègues de Cormoran Gestion passeront aussi une tête : Nadia, la directrice, qui demande toujours ce qui se passera si l'on se trompe ; Octave, le gérant enthousiaste qui veut acheter Merisier ; Idriss, qui épluche les comptes ; Salomé, spécialiste des prêts aux entreprises et aux États ; Jeanne, qui veille au respect des règles. Inutile de retenir leurs noms : je rappellerai leur rôle quand ils parleront.

### Le plan

Le programme officiel de l'examen compte **dix matières**. Il les présente dans un ordre qui suppose que l'on connaît déjà un peu la finance. Je les ai donc rangées autrement, pour que chaque partie s'appuie sur ce que vous aurez appris juste avant. Voici ce que chacune vous apportera. Si certains mots vous sont inconnus, c'est normal : ils seront tous expliqués le moment venu.

1. **Premiers pas.** À quoi ressemble l'examen, à quoi sert la finance, comment utiliser la calculatrice.
2. **Méthodes quantitatives.** Mesurer un gain, comparer des sommes reçues à des dates différentes, et raisonner sur ce que l'on ne peut pas prévoir.
3. **Économie.** Comment une entreprise fixe ses prix, pourquoi l'activité d'un pays monte et descend, ce que font les États et les banques centrales, comment les monnaies s'échangent.
4. **Analyse des états financiers.** Lire les comptes d'une entreprise, et voir ce qu'ils montrent mal.
5. **Finance d'entreprise.** Qui décide dans une entreprise, comment choisir un projet, où trouver l'argent.
6. **Actions.** Estimer ce que vaut un morceau d'entreprise.
7. **Obligations.** Estimer ce que vaut un prêt, et ce que l'on risque en prêtant.
8. **Dérivés.** Comprendre les contrats qui fixent aujourd'hui les conditions d'un échange futur.
9. **Investissements alternatifs.** L'immobilier, les entreprises qui ne sont pas en Bourse, les matières premières, les cryptoactifs.
10. **Construction de portefeuille.** Assembler des placements différents pour une personne donnée.
11. **Éthique.** Les règles de conduite du métier, et les situations où l'on se trompe de bonne foi.
12. **Le grand jour.** Une méthode de révision, et deux examens blancs complets.

Presque tous les chapitres se terminent par quelques questions semblables à celles de l'examen, puis par un résumé. Chaque grande partie se termine par une série de questions chronométrées, appelée **TP** (travaux pratiques).

### Le français et l'anglais

L'examen se passe **en anglais**. Ce livre est en français, parce qu'une idée nouvelle se comprend mieux dans sa propre langue. À la première apparition d'un terme important, vous trouverez son équivalent anglais *en italique* : c'est lui que vous lirez à l'écran le jour de l'examen. Les examens blancs sont en anglais avec des corrections en français, et l'annexe B contient un glossaire des deux langues.

::: warning
Les nombres ne s'écrivent pas de la même façon. Mille deux cent trente-quatre et demi s'écrit 1 234,5 en français et 1,234.5 en anglais. Les chapitres suivent l'usage français ; les examens blancs et les programmes Python suivent l'usage anglais.
:::

### D'où viennent les informations

Le format de l'examen et la liste des sujets viennent des pages publiques du CFA Institute, l'association qui organise l'examen, consultées le **30 décembre 2026**. Le livre suit, module par module, le plan officiel du niveau I pour 2027 (*2027 Level I Topic Outlines*), que vous pouvez télécharger gratuitement sur `cfainstitute.org`. L'annexe D indique dans quel chapitre chaque module est traité.

::: info
Le programme change en 2027 : les méthodes quantitatives prennent plus de place (11 à 14 % des questions, contre 6 à 9 % auparavant) et l'éthique un peu moins (10 à 15 %, contre 15 à 20 %). Un livre plus ancien reste utile, mais ses proportions ne sont plus les bonnes.
:::

**Les résultats des calculs n'ont pas été tapés à la main.** Un programme les calcule au moment où le livre est fabriqué, et les sorties des programmes Python sont de vraies sorties. Si vous trouvez un résultat légèrement différent, la cause la plus probable est un arrondi en cours de route.

Les questions de ce livre ont toutes été écrites pour lui. Aucune ne vient d'un véritable examen, car celles-là sont confidentielles. Le CFA Institute n'a ni relu ni approuvé cet ouvrage, qui ne remplace pas le programme officiel remis à l'inscription. *CFA* et *Chartered Financial Analyst* sont des marques du CFA Institute.

Enfin, tout ce que vous lirez ici sert à apprendre. Rien n'est un conseil pour placer votre propre argent.

Commençons par le plus concret : l'examen lui-même.
