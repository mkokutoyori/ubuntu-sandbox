## Le prix est ce que l'on paie

« Le prix est ce que vous payez, la valeur est ce que vous obtenez. » La phrase est attribuée à Benjamin Graham, le père de l'analyse financière. Tout le métier tient dans l'écart entre les deux.

### Deux nombres

- Le **prix** (*market price*) : ce qu'affiche l'écran. Un fait.
- La **valeur intrinsèque** (*intrinsic value*) : ce que l'action vaudrait pour quelqu'un qui comprendrait parfaitement l'entreprise. Une **estimation**.

Valeur > prix : action **sous-évaluée**, on achète. Valeur < prix : **surévaluée**, on évite ou l'on vend.

::: question
Si je trouve 26 et que l'écran dit 24, j'achète ?
:::

Pas si vite. Votre modèle a une marge d'erreur. Est-elle de 2 euros, ou de 10 ? Le marché rassemble des milliers d'avis ; pour le contredire, il faut une **bonne raison**. Demandez-vous aussi si l'écart se refermera, et quand. On exige donc une **marge de sécurité** (*margin of safety*).

Trois ingrédients rendent un écart intéressant : il est **grand**, votre modèle est **solide**, et vous savez **ce que les autres n'ont pas vu**.

### Trois mesures de taille

| Mesure | Calcul | Merisier |
|--------|--------|:---:|
| **Valeur comptable** (*book value*) | capitaux propres | {{= b.equity ; 0}} |
| **Capitalisation** (*market cap*) | prix × actions | {{= marketValue ; 0}} |
| **Valeur d'entreprise** (*enterprise value*, EV) | capitalisation + dettes + préférence + minoritaires − trésorerie | {{= enterpriseValue ; 0}} |

La **valeur comptable** regarde en arrière : des coûts, amortis. Elle approche la valeur pour une banque, moins pour un éditeur de logiciels. La **capitalisation** regarde en avant : elle contient les espoirs.

La **valeur d'entreprise** répond à : « combien pour **toute** la maison, crédit compris ? ». On achète une maison 240, avec 80 de crédit à reprendre, et 10 dans le tiroir de la cuisine : elle coûte réellement **310**. L'EV permet de comparer deux entreprises d'endettements différents.

### Quatre familles de modèles

**1. Actualiser des flux** (*present value*, *discounted cash flow*). Que vaudra tout ce que je toucherai ?

- *Pour* : fidèle à la théorie. *Contre* : très sensible aux hypothèses.

**2. Comparer** (*multiples*). Combien paie-t-on, pour un euro de bénéfice, chez les voisins ?

- *Pour* : rapide, reflète le marché du jour. *Contre* : si tout le quartier est trop cher, on ne le voit pas.

**3. Additionner les actifs** (*asset-based*). Que vaut chaque pièce, si l'on vend tout ?

- *Pour* : utile pour une banque, une foncière, une entreprise en liquidation. *Contre* : ignore ce que les pièces font **ensemble**.

**4. Le bénéfice résiduel** (*residual income*) : la valeur comptable, plus tout ce que l'entreprise gagnera **au-delà** de ce qu'exigent ses actionnaires.

Un petit calcul rend la quatrième idée concrète. Merisier a {{= b.equity ; 0}} M€ de capitaux propres et gagne 15. Supposons que ses actionnaires exigent 10 %. Ils attendent donc 6,9 par an, simplement pour être payés de leur patience. Le bénéfice **résiduel** est ce qui dépasse : 15 − 6,9 = **{{= 15-6.9 ; 1}} M€**. Une entreprise qui gagnerait exactement 6,9 ferait un bénéfice comptable, mais ne créerait aucune valeur : elle ne vaudrait que ses capitaux propres.

::: remember
Aucun modèle n'est « le bon ». On en prend **plusieurs**, choisis selon l'entreprise et les données disponibles, et l'on cherche à comprendre pourquoi ils diffèrent. Trois capteurs différents valent mieux qu'un seul très précis.
:::

### Quel modèle pour quelle entreprise ?

| Situation | On commence par… | Parce que… |
|-----------|------------------|------------|
| Dividendes réguliers, activité stable | les dividendes actualisés | le flux est visible et prévisible |
| Pas de dividende, mais des flux positifs | les flux disponibles | ils mesurent ce que l'on **pourrait** verser |
| Beaucoup de voisins cotés semblables | les multiples | le marché donne un repère |
| Actifs liquides, ou fermeture | les actifs | chaque pièce a un prix |
| Jeune pousse en perte | un multiple des ventes, avec méfiance | il n'y a encore ni bénéfice ni flux |

Merisier verse un petit dividende, investit beaucoup et a des voisins cotés. Les trois prochains chapitres lui appliqueront donc trois modèles, et ils ne tomberont pas d'accord.

### L'approche par les actifs, sur Merisier

Idriss réévalue : l'usine vaut 110 et non 95 ; les marques valent 25 et non 10 ; les stocks seulement 27 au lieu de 30. Actifs : 10 + 25 + 27 + 110 + 25 = **{{= 197 ; 0}}**. Moins 101 de dettes : **{{= 96 ; 0}} M€**, soit **{{= 9.6 ; 1}} euros** par action.

C'est très en dessous de 24. Normal : on valorise ici des murs et des roues, pas une équipe qui fait 23 % de ROE. Ce nombre est un **plancher**, à peu près ce que l'on récupérerait en fermant.

### À l'examen

{{drill:ch050}}

::: summary
- Valeur intrinsèque > prix : sous-évaluée. Il faut un écart grand, un modèle solide et une raison.
- **EV** = capitalisation + dettes + préférence + minoritaires − trésorerie.
- Familles : flux actualisés, multiples, actifs, bénéfice résiduel.
- Approche par les actifs : bonne pour des actifs liquides ou une liquidation, mauvaise pour des incorporels.
:::
