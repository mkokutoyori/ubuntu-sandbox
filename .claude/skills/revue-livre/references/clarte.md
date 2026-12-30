# Volet 2 : la clarté pour un débutant

## Le test

Un ami qui ne connaît rien au domaine lit le chapitre une seule fois, sans dictionnaire. Peut-il ensuite réexpliquer la notion et refaire l'exemple ? Sinon, le passage est à réécrire, même si chaque phrase est exacte.

## La forme qui marche

Pour chaque notion, dans cet ordre :

1. **Une question naturelle**, que le lecteur se pose vraiment à cet endroit. Il doit savoir pourquoi on en parle avant d'en lire le nom.
2. **Un petit cas chiffré**, déroulé pas à pas avec des nombres faciles. Dans un livre technique, c'est une machine, une commande et sa sortie.
3. **Une personne par cas**, s'il y a plusieurs variantes. Trois définitions deviennent trois personnages dont on compare la situation.
4. **Le terme**, seulement maintenant : en français, puis en anglais en italique, *puisque l'examen ou l'outil l'emploie*.
5. **À quoi cela sert** : la décision que l'on prend grâce à cette notion, ou ce qu'il faut reconnaître à l'examen.

Une formule vient après le cas. On définit chaque symbole, on la lit en français, puis on l'applique ligne par ligne.

## Ce qui rend un passage difficile

- plusieurs termes en gras définis à la chaîne, sans que l'on sache à quoi ils servent ;
- un tableau ou une liste qui remplace l'explication au lieu de la résumer ;
- un mot technique employé avant d'être expliqué ;
- des phrases télégraphiques, des formules chocs ou une plaisanterie qui porte le sens à la place du raisonnement ;
- un exemple annoncé mais jamais calculé ;
- un résumé final qui contient une notion absente du chapitre ;
- une annexe sans mode d'emploi : dis à quoi elle sert et comment la lire.

`review_book.py <livre> dense` signale les premiers cas. C'est une liste de passages à relire, pas une liste de fautes : un rappel dense de notions déjà vues peut être très bien. Et l'absence de signalement ne dispense pas de lire.

## Exemple

**Avant.** Exact, mais le lecteur ne sait ni pourquoi on tronque, ni ce que cela change :

> Un dernier souci peut se présenter. Si, sur trente ans, une seule année a rapporté 300 % à cause d'un événement exceptionnel, elle fausse la moyenne arithmétique. On peut alors écarter les valeurs les plus extrêmes avant de calculer : c'est la **moyenne tronquée** (*trimmed mean*). On peut aussi les remplacer par la valeur limite que l'on accepte : c'est la **moyenne winsorisée** (*winsorized mean*).

**Après.** Le cas montre le problème, les deux remèdes partent des mêmes nombres, et la fin dit quoi en faire :

> Il reste un cas où la moyenne arithmétique trompe. Un fonds a gagné 5 % par an pendant neuf ans et 300 % la dixième année, parce qu'une petite entreprise de son portefeuille a été rachetée à prix d'or. Sa moyenne est (9 × 5 + 300) ÷ 10 = 34,5 %. Aucune de ses années ne ressemble à ce nombre.
>
> On peut réagir de deux façons.
>
> - **Écarter les extrêmes.** On retire la plus haute et la plus basse des dix valeurs, et l'on fait la moyenne des huit autres : 5 %. C'est la **moyenne tronquée** (*trimmed mean*).
> - **Les ramener à une limite.** On garde les dix années, mais on remplace la valeur extrême par la plus grande que l'on juge normale, disons 15 %. La moyenne devient 6 %. C'est la **moyenne winsorisée** (*winsorized mean*).
>
> Ces deux moyennes décrivent mieux une année ordinaire. Elles ne disent pas ce que l'investisseur a réellement gagné. Si un vendeur vous montre l'une d'elles, demandez toujours ce qui a été retiré.

Autre exemple, à lire dans le livre du CFA : la section « Le prix a-t-il toujours raison ? » du chapitre 2. L'utilisateur l'avait signalée comme incompréhensible. Elle suit maintenant un prix minute par minute, puis trois personnes et ce que chacune sait. C'est après l'avoir lue qu'il a demandé la même approche pour tout le livre.

## Mesure

Ne réécris pas ce qui passe déjà le test : un passage clair que l'on change est un risque sans gain. Garde le ton du livre (vouvoiement, on parle au lecteur, on avance pas à pas) et ses personnages.
