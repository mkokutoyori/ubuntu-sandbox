# Avant-propos {.frontmatter}

Lundi, neuf heures dix. Vous êtes venu réparer le vidéoprojecteur de la salle de réunion de **Cormoran Gestion**, une société qui place l'argent des autres. Vous y êtes développeur : l'outil de suivi des portefeuilles, c'est vous.

Le comité d'investissement a commencé sans attendre. Octave Lemoine, le gérant actions, est debout.

« Les Ateliers Merisier ! Des vélos magnifiques. Le bénéfice a pris 18 % cette année. L'action est à 24 euros, c'est **donné**. On en achète pour deux millions ? »

Nadia Ferrand, la directrice des investissements, ne répond pas. Elle se tourne vers vous.

« Vous qui voyez passer tous nos chiffres… qu'en pensez-vous ? »

Deux scénarios sont possibles à partir de là.

Dans le premier, vous bredouillez que vous, vous faites « juste le logiciel ». Vous rebranchez le câble, et vous sortez.

Dans le second, vous posez des questions. Le bénéfice a pris 18 %, mais l'entreprise a-t-elle encaissé cet argent ? De combien s'est-elle endettée pour cela ? 24 euros l'action, c'est 16 fois le bénéfice : est-ce beaucoup, pour cette croissance et pour ce risque ? Et que se passe-t-il pour nos clients si vous avez tort ? Le silence se fait. Octave se rassied lentement.

**Ce livre a un seul objectif : faire de vous la personne du second scénario, et le prouver le jour de l'examen.**

### À qui s'adresse ce livre ?

À vous, si vous préparez le **niveau I du CFA** (*Chartered Financial Analyst*), la certification la plus connue des métiers de l'investissement, et si vous **ne venez pas de la finance**. Ce livre part vraiment de **zéro**. Voici tout ce que je suppose :

- vous savez calculer un pourcentage et lire une fraction ;
- vous n'avez pas peur d'une lettre dans une formule ;
- vous avez déjà écrit un peu de code. Un `if` et une boucle suffisent.

Vous n'avez besoin ni de savoir ce qu'est une obligation, ni d'avoir lu un bilan, ni de posséder la moindre action.

::: question
Je suis informaticien. Est-ce un handicap ?
:::

C'est même un avantage, et je compte bien l'exploiter. Vous savez déjà ce qu'est un journal de transactions : la comptabilité en est un. Vous savez ce qu'est une file d'attente triée par priorité : c'est un carnet d'ordres. Vous savez qu'un cas limite oublié finit toujours par arriver : c'est la gestion des risques. La finance a son jargon, comme nous avons le nôtre. Derrière les mots, il y a des **mécanismes**, et vous aimez les mécanismes.

Il y a un revers. Un informaticien cherche la réponse **exacte**. En finance, la plupart des réponses sont des **estimations**, et la bonne question est souvent « de combien puis-je me tromper ? ». Il faudra s'y faire. On s'y fait.

### Cormoran Gestion

Nous n'apprendrons pas les formules en les récitant : nous les ferons travailler. Pendant tout ce livre, vous passez du logiciel à l'investissement, chez Cormoran Gestion, une société qui n'existe que dans ces pages.

| Personnage | Fonction | Son trait de caractère |
|------------|----------|------------------------|
| Nadia Ferrand | directrice des investissements | demande toujours : « et si tu te trompes ? » |
| Octave Lemoine | gérant actions | tombe amoureux des entreprises |
| Salomé Kerr | gérante obligataire | compte tout en centièmes de point |
| Idriss Vautrin | analyste financier | lit les notes de bas de page en premier |
| Jeanne Albarède | responsable de la conformité | pose la question que personne ne veut entendre |
| Basile Moreau | conseiller des clients | promet vite, regrette ensuite |
| Théo Lang | stagiaire | enthousiaste, et parfois trop rapide |

### Les Ateliers Merisier, notre fil rouge

Une entreprise fictive nous accompagnera du début à la fin : les **Ateliers Merisier**, un fabricant de vélos. Nous lirons ses comptes ligne à ligne, nous jugerons sa dette, nous estimerons la valeur de son action, puis nous reviendrons devant le comité avec une réponse. Une vraie réponse, avec des chiffres.

### Le plan

Le programme officiel compte **dix matières**. L'ordre officiel suppose que vous connaissez déjà un peu le décor. Je l'ai donc remanié : chaque partie se sert des précédentes.

1. **Premiers pas.** L'examen, la carte du monde de la finance, et la calculatrice.
2. **Méthodes quantitatives** (11 à 14 % de l'examen). Le rendement, la valeur du temps, les statistiques. Vous serez en terrain connu.
3. **Économie** (6 à 9 %). Les entreprises, les cycles, les banques centrales, les monnaies.
4. **Analyse des états financiers** (11 à 14 %). Lire les comptes d'une entreprise, et repérer ce qu'ils cachent.
5. **Finance d'entreprise** (6 à 9 %). Qui décide, dans quoi investir, comment se financer.
6. **Actions** (11 à 14 %). Combien vaut un morceau d'entreprise ?
7. **Obligations** (11 à 14 %). Combien vaut une dette, et que risque-t-on ?
8. **Dérivés** (6 à 9 %). Les contrats sur l'avenir.
9. **Investissements alternatifs** (6 à 9 %). L'immobilier, le capital privé, les fonds spéculatifs, les cryptoactifs.
10. **Construction de portefeuille** (8 à 12 %). Tout assembler, pour quelqu'un.
11. **Éthique** (10 à 15 %). Les règles du métier, et leurs pièges.
12. **Le grand jour.** La méthode, et deux examens blancs complets de **180 questions en anglais**, corrigés en français.

Chaque chapitre se termine par quelques questions « à l'examen » et un résumé. Chaque partie se termine par un **TP** chronométré.

### Les encadrés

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

Et puisque vous êtes informaticien, vous trouverez de petits scripts **Python**, sans aucune bibliothèque. Ils servent à **comprendre**, en refaisant un calcul à la main. Le jour de l'examen, vous n'aurez que votre calculatrice : ne sautez donc jamais les calculs écrits en toutes lettres.

### Le français et l'anglais

L'examen se passe **en anglais**. Ce livre est en français, parce qu'on comprend mieux une idée nouvelle dans sa langue. Mais je vous donnerai toujours le terme anglais, *en italique*, à la première rencontre : c'est lui que vous lirez à l'écran. Les examens blancs sont en anglais, et un glossaire bilingue vous attend à la fin.

::: warning
En français, on écrit 1 234,5. En anglais, 1,234.5. Dans les chapitres, les nombres sont écrits à la française ; dans les examens blancs et dans Python, à l'anglaise. Ne prenez pas une virgule pour une autre.
:::

### D'où vient ce que vous allez lire

Le format de l'examen, les poids et les règles viennent des pages publiques du CFA Institute, lues le **30 décembre 2026**. Ce livre couvre, module par module, le **plan officiel du niveau I pour 2027** (*2027 Level I Topic Outlines*). Il est gratuit sur `cfainstitute.org` : téléchargez-le, et cochez vos progrès. L'annexe D vous dit où chaque module est traité ici.

::: info
2027 est une année de changement. Le quantitatif passe de 6–9 % à **11–14 %**, et l'éthique descend de 15–20 % à **10–15 %**. Si l'on vous prête un livre plus ancien, il reste utile, mais ses proportions sont fausses.
:::

**Les résultats de calcul n'ont pas été tapés à la main** : un programme les produit au moment de fabriquer le livre, y compris ceux des mauvaises réponses. Les sorties des scripts Python sont de vraies sorties. Si vous trouvez un autre résultat que moi, cherchez d'abord un arrondi.

Enfin, aucune question ne vient d'un véritable examen : elles sont confidentielles. Toutes ont été écrites pour vous entraîner. Ce livre est indépendant ; le CFA Institute ne l'a ni relu ni approuvé. Il ne remplace pas le programme officiel, que vous recevrez en vous inscrivant. *CFA* et *Chartered Financial Analyst* sont des marques du CFA Institute.

Une dernière chose : rien ici n'est un conseil pour placer votre argent.

Octave attend toujours ses deux millions. Laissons-le patienter : nous reviendrons, et bien armés.
