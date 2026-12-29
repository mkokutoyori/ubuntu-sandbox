# Partie 6 : Le grand jour {.part}

::: part-intro
Vous savez. Il reste à le montrer en quatre heures, en anglais, devant un écran. Cette partie contient un plan de révision, quelques règles de conduite, et surtout **deux examens blancs complets**, dans les conditions du vrai.
:::

## La dernière ligne droite

Lucas a acheté trois livres, une boîte de surligneurs et un tapis de yoga. Il n'a encore fait aucune question. Ne soyez pas Lucas.

### Un plan sur vingt semaines

Le GARP parle d'environ 240 heures. À douze heures par semaine :

| Semaines | Quoi | Comment |
|:--------:|------|---------|
| 1 et 2 | premiers pas, fondations | lire ; refaire les calculs du MEDAF |
| 3 à 6 | analyse quantitative | un chapitre tous les trois jours, crayon en main |
| 7 à 11 | marchés et produits | beaucoup de calculs courts, tous les jours |
| 12 à 16 | évaluation et modèles | la partie qui rapporte le plus de points |
| 17 | premier examen blanc, puis analyse des erreurs | quatre heures d'affilée |
| 18 | reprise des points faibles | formules, TP refaits de zéro |
| 19 | second examen blanc, dernières corrections | quatre heures d'affilée, encore |
| 20 | révision légère, sommeil | non, on n'apprend pas GARCH la veille |

::: remember
Une heure de **questions** vaut deux heures de **lecture**. On ne retient pas ce que l'on lit, mais ce que l'on a dû aller chercher.
:::

### Le cahier d'erreurs

Pour chaque question manquée, une ligne et une seule raison :

- **C** : je ne **connaissais** pas la notion ;
- **L** : j'ai mal **lu** (un *not*, une composition des taux, une durée en mois) ;
- **F** : j'ai oublié la **formule** ;
- **T** : erreur de **touche**.

Au bout de cinquante lignes, votre vrai problème saute aux yeux. Et ce n'est presque jamais celui que vous croyiez.

### Trois tours de piste

Cent questions, 240 minutes. Ne les faites pas dans l'ordre jusqu'au mur.

1. **Premier tour**, environ 120 minutes : tout ce qui se règle en moins de deux minutes. On répond, on avance. Le reste est marqué.
2. **Deuxième tour**, environ 80 minutes : les questions marquées, en commençant par celles que l'on sait faire.
3. **Troisième tour**, environ 40 minutes : les vérifications, et une réponse **partout**. Une mauvaise réponse ne coûte rien de plus qu'une case vide.

### Lire une question en anglais

| Le mot | Ce qu'il change |
|--------|-----------------|
| *most likely*, *best* | plusieurs réponses tiennent debout, une seule est la meilleure |
| ***not***, ***except***, ***least*** | tout s'inverse : entourez-le sur le brouillon |
| *continuously compounded* / *semiannual* | la formule change |
| *per contract*, *per share* | un facteur 100, ou 5 000 |
| *short* / *long* | le signe change |
| *all else equal* | une seule chose bouge |

### Éliminer avant de calculer

{{let est = 50*exp(0.02)}}
Un exemple. Prix à terme d'une action à 50, taux de 4 %, six mois, sans dividende. Avant tout calcul : il faut un peu **plus** que 50, d'environ 2 %. Vers 51. Parmi 48,99, 50,00, 51,01 et 52,04, il n'en reste qu'une. Le calcul exact, {{= est ; 2}}, n'est plus qu'une vérification.

Les mauvaises réponses ne sont **pas** des nombres au hasard. Chacune est le résultat d'une erreur classique : la racine oubliée, le *put* à la place du *call*, l'année à la place du semestre. Trouver **votre** nombre dans la liste ne prouve donc rien.

### La veille, et le matin

- Pièce d'identité originale, confirmation **imprimée**, au même nom.
- La calculatrice autorisée, réglages vérifiés : `P/Y` à 1, cinq décimales, mode **END**. Des piles neuves.
- Le trajet reconnu, une marge d'une heure.
- Un vrai repas. Le cerveau est un gros mangeur.

::: warning
Relisez les consignes sur le site du GARP dans les jours qui précèdent. Les règles changent, et c'est toujours le règlement du jour qui a raison, pas un livre.
:::

::: summary
- Des **questions**, plus que de la lecture. Un cahier d'erreurs : C, L, F, T.
- **Trois tours** : facile, difficile, vérification. Aucune case vide.
- Encadrez *not*, *except*, *least*, la **composition** et la **durée**.
- **Estimez** avant de calculer.
:::
