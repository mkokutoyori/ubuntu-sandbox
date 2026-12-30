# Volet 3 : les questions portent sur ce qui a été enseigné

## La règle

Quand le lecteur arrive à une question, tout ce qu'elle emploie a été expliqué, dans ce chapitre ou avant : l'énoncé, la bonne réponse, **les mauvaises réponses** et les corrections. Une mauvaise réponse inconnue ne s'élimine que par hasard ; elle n'apprend rien.

Repères selon la place de la question :

- **fin de chapitre** : ce chapitre et les précédents ;
- **TP** : tout ce qui précède le TP ;
- **examen blanc** : tout le livre.

Dans les livres sans banque de questions, applique la même règle aux exercices, aux TP et à leurs corrigés écrits dans les chapitres : chaque commande demandée a été montrée avant.

## La méthode

1. **Lis toutes les questions**, sans les corrections : `review_book.py <livre> questions`. Une sortie longue est coupée ; demande les banques par lots (`questions ch0 ch1`) et assure-toi d'avoir vu la fin des examens.
2. **Repère les mots nouveaux** : `review_book.py <livre> unseen`. Il ne garde que les mots que le livre met un jour en gras ou en italique, avec le chapitre où ils apparaissent ; il reste des mots ordinaires à écarter. `--all` montre aussi les mots que le livre n'emploie jamais, utile seulement si les questions et le cours sont dans la même langue.
3. **Dresse la liste des notions** de chaque question, mauvaises réponses comprises, dans un fichier du scratchpad. Une ligne par banque, des expressions régulières séparées par `;`, avec les deux langues :

```
ch12: valeur critique|critical value;puissance|power
tp-derives: contrepartie centrale|chambre de compensation
```

4. **Compare** : `review_book.py <livre> check <fichier>` n'affiche que les écarts. `ABSENT` : nulle part dans le livre. `TROP TÔT` : expliqué seulement plus loin. Ajoute `--context` pour lire les passages trouvés.
5. **Juge en lisant.** Un mot trouvé ne prouve pas que l'idée est expliquée, car il peut avoir un autre sens ou n'être que cité. Un mot absent ne prouve pas l'inverse, car le chapitre peut le dire autrement. Pour les questions de raisonnement, relis le passage.

## Quel côté corriger ?

| Situation | Correction |
|---|---|
| La notion est au programme et manque au chapitre | l'ajouter au chapitre, selon `clarte.md`, et au résumé si elle compte |
| Le chapitre l'explique avec un autre mot | reprendre le mot du chapitre dans la question |
| L'examen est en anglais et le terme anglais manque | l'ajouter en italique à côté du terme français |
| La mauvaise réponse cite une notion vue plus tard, ou hors sujet | la remplacer par une notion déjà vue, plausible et nettement fausse |
| L'examen réel emploie ce terme comme leurre, et la correction l'explique en une phrase | la garder dans un examen blanc, et le dire dans le compte rendu |

Avant d'ajouter une notion, cherche-la dans tout le livre : elle existe peut-être sous un autre nom.

## Ce qu'il ne faut pas casser

- La bonne réponse et son calcul restent les mêmes, sauf erreur avérée, que l'on signale alors à part.
- Une nouvelle mauvaise réponse ne doit pas devenir défendable. Relis l'énoncé en essayant de la justifier.
- Format d'une question : `# CODE`, l'énoncé, puis `+ bonne réponse | explication` et `- mauvaise réponse | explication`. Les choix sont mélangés au rendu : une explication ne renvoie donc jamais à « la réponse précédente ».
- Les tests refusent que la bonne réponse se devine à sa longueur ; donne aux choix des tailles comparables.

## Les corrections

Une correction réduite à une opération n'explique rien. Elle dit d'abord quelle idée on applique, puis donne le calcul ; pour une mauvaise réponse, elle nomme l'erreur qui y mène. `review_book.py <livre> bare` liste celles qui n'ont presque aucun mot.

> Avant : `80 + 15.`
> Après : `La réserve LIFO est l'écart entre les deux méthodes. On l'ajoute au stock LIFO : 80 + 15.`
