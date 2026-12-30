## La bourse, côté machines

Le chapitre 2 vous a montré un carnet d'ordres. Il est temps de visiter toute la salle des serveurs.

### Vendre des actions neuves : le primaire

- **Introduction** (*IPO*) : la première fois. Une ou plusieurs banques, les **chefs de file**, fixent le prix en interrogeant les gros investisseurs (*book building*).
  - **garantie** (*underwritten*) : la banque achète tout et revend. Elle porte le risque ;
  - **au mieux** (*best efforts*) : elle fait ce qu'elle peut.
- **Émission complémentaire** (*seasoned*, ou *secondary offering*) : l'entreprise déjà cotée revient.
- **Droits de souscription** (*rights issue*) : on propose d'abord aux actionnaires actuels, avec une remise, pour qu'ils ne soient pas dilués.
- **Placement privé** (*private placement*) : à quelques investisseurs qualifiés, moins de formalités.
- **Émission préenregistrée** (*shelf registration*) : on s'enregistre une fois, puis on vend par morceaux, au bon moment.

Un prix d'introduction trop bas fait bondir le cours le premier jour. Les journaux applaudissent. Les fondateurs, eux, ont vendu trop bon marché.

### Échanger : le secondaire

| Lieu | Principe |
|------|----------|
| **Bourse** (*exchange*) | un carnet public, des règles, une surveillance |
| **Hors bourse** (*off-exchange*) | plateformes alternatives, *dark pools*, ordres exécutés par le courtier lui-même (*internalization*) |
| **Gré à gré** (*over-the-counter*, OTC) | des négociants affichent leurs prix ; petites sociétés, obligations |

Un ***dark pool*** ne montre pas les ordres avant exécution. Pourquoi s'y cacher ? Parce qu'un fonds qui vend 5 millions d'actions ne veut pas crier son intention. L'inconvénient : si trop d'échanges s'y cachent, le prix public perd de l'information.

Trois mécaniques :

- marché **dirigé par les ordres** (*order-driven*) : des règles apparient acheteurs et vendeurs ;
- marché **dirigé par les prix** (*quote-driven*) : un négociant s'engage à acheter et à vendre ;
- marché **de courtage** (*brokered*) : un courtier cherche une contrepartie, pour un gros bloc ou un immeuble.

Un ordre a trois instructions : **exécution** (à quel prix ?), **validité** (jusqu'à quand ?), **règlement** (comment ?). L'ordre **stop** (*stop order*) se déclenche quand le prix atteint un seuil : on s'en sert pour limiter une perte, mais il s'exécute au prix du moment, parfois bien pire que prévu.

Un bon marché est **complet**, **liquide** (peu coûteux), et **efficient** en information.

### Acheter à crédit, vendre à découvert

**Sur marge** (*margin*). Vous achetez 1 000 actions à 40 euros. Vous mettez 50 %, soit 20 000 ; le courtier prête 20 000. Le cours passe à 46 : gain de 6 000 sur 20 000, soit **30 %**, pour une hausse de 15 %. Levier de 2.

La **marge de maintien** (*maintenance margin*) est de 30 %. À quel cours le courtier rappelle-t-il ? Quand votre part ne vaut plus que 30 % du total :

$$ \frac{P - 20}{P} = 0{,}30 \quad\Rightarrow\quad P = \frac{20}{0{,}70} $$

soit **28,57 euros**. En dessous : **appel de marge** (*margin call*). Versez, ou l'on vend pour vous.

### Combien de temps pour sortir ?

La liquidité se mesure.

- **Actions en circulation** (*shares outstanding*) : émises, moins celles que l'entreprise a rachetées.
- **Flottant** (*free float*) : en circulation, moins les blocs figés.
- **Volume quotidien moyen** (*average daily volume*, ADV).
- **Fourchette** : (vente − achat) ÷ milieu.

Merisier : 10 millions d'actions, dont 3,5 millions aux deux sœurs. Flottant : **6,5 millions**, soit 65 %. Volumes des cinq derniers jours : 18 000, 22 000, 15 000, 30 000, 25 000. ADV : **22 000**.

Octave veut 2 millions d'euros d'actions, soit 83 333 titres. Sans dépasser 20 % du volume, pour ne pas faire bouger le prix : 83 333 ÷ 4 400 = **19 jours de bourse**. Un mois pour entrer. Et un mois pour sortir, si tout va bien. Quand tout va mal, l'acheteur d'en face disparaît.

::: remember
Jours pour liquider = position ÷ (ADV × part maximale du volume). Une position trop grosse pour son marché est un **risque**, même si l'entreprise est excellente.
:::

### Les indices d'actions

Vous savez déjà les pondérer (chapitre 6). Voici leurs familles :

- **de marché** (*broad market*) : plus de 90 % de la valeur d'un pays ;
- **multi-marchés** : développés, émergents, monde ;
- **sectoriels** ;
- **de style** : taille (petites, moyennes, grandes), **valeur** (*value*) ou **croissance** (*growth*).

Les indices de style changent souvent de membres : une action *value* qui monte beaucoup finit par devenir *growth*. Ils demandent donc plus de rotation.

### À l'examen

::: exam-question
**Question 1.** Un investisseur achète une action 60 euros avec 40 % de marge initiale. La marge de maintien est de 25 %. À quel cours recevra-t-il un appel de marge ?

**A.** 32 euros\
**B.** 45 euros\
**C.** 48 euros
:::

::: exam-question
**Question 2.** Un fonds possède 600 000 actions d'une société dont le volume quotidien moyen est de 100 000. Il ne veut pas dépasser 15 % du volume. Combien de jours lui faut-il pour vendre ?

**A.** 6\
**B.** 40\
**C.** 90
:::

::: exam-question
**Question 3.** Pourquoi un gros investisseur utilise-t-il un *dark pool* ?

**A.** Pour cacher la taille de son ordre avant l'exécution\
**B.** Pour échapper à toute réglementation\
**C.** Pour obtenir la garantie d'être exécuté
:::

::: exam-answer
**Question 1, réponse C** *(A3)*. Il emprunte 36 ; 36 ÷ 0,75.

**A** : On a pris la mise, 24, au lieu de l'emprunt.\
**B** : On a retiré 25 % du prix d'achat, ce qui ne tient pas compte de l'emprunt.
:::

::: exam-answer
**Question 2, réponse B** *(A3)*. 600 000 ÷ 15 000.

**A** : On a supposé qu'il pouvait être l'unique vendeur du marché.\
**C** : On a multiplié par la part au lieu de diviser.
:::

::: exam-answer
**Question 3, réponse A** *(A3)*. Un ordre visible ferait bouger le prix contre lui.

**B** : Ces plateformes sont réglementées ; seul l'affichage diffère.\
**C** : L'exécution y est au contraire incertaine.
:::

::: summary
- Primaire : IPO, complémentaire, droits de souscription, placement privé. Garantie : la banque porte le risque.
- Secondaire : bourse, hors bourse (*dark pool*), gré à gré.
- Levier = 1 ÷ marge initiale. Prix d'appel = emprunt par action ÷ (1 − marge de maintien).
- Flottant = en circulation − blocs. Jours pour liquider = position ÷ (ADV × part).
- Indices de style : forte rotation.
:::
