## Émettre et échanger des actions

Merisier est entrée en Bourse il y a quelques années. Avant ce jour, ses actions n'avaient pas de prix public. Comment a-t-on décidé du premier ? Et aujourd'hui, si un fonds veut en acheter pour 2 millions d'euros, peut-il simplement passer un ordre ?

Le chapitre 2 a montré comment deux personnes échangent une action grâce au carnet d'ordres. Ce chapitre reprend le sujet là où nous l'avions laissé, avec les problèmes de ceux qui manipulent de grandes quantités : vendre des millions d'actions d'un coup, acheter sans faire monter le prix, ou acheter avec de l'argent emprunté.

### Vendre des actions nouvelles

La toute première vente au public s'appelle l'**introduction en Bourse** (IPO, chapitre 40). L'entreprise s'adresse à une banque. Pour fixer le prix, la banque appelle de gros investisseurs et leur demande combien d'actions ils prendraient, et à quel prix. En rassemblant les réponses, elle construit un livre d'ordres (*book building*) et choisit un prix.

Et si les actions ne se vendent pas ? Deux contrats sont possibles. Si l'émission est **garantie** (*underwritten*), la banque achète toutes les actions elle-même, puis les revend. C'est elle qui prend le risque. Si elle est faite **au mieux** (*best efforts*), la banque vend ce qu'elle peut, et l'entreprise supporte le risque.

::: info
Le jour de l'introduction, le cours bondit parfois de 40 %. Les journaux parlent de succès. Mais l'entreprise vient de vendre 20 euros des actions que l'on était prêt à payer 28. Cet argent est allé aux premiers acheteurs, pas à elle.
:::

Une fois cotée, elle peut revenir chercher de l'argent. Il existe plusieurs procédés.

Merisier, déjà cotée, veut 20 millions de plus. La solution la plus simple est de vendre de nouvelles actions au public : c'est l'**émission complémentaire** (*seasoned* offering). On parle aussi de *secondary offering*, surtout quand ce sont de gros actionnaires qui vendent les leurs.

Mais Camille, qui possède déjà des actions, s'inquiète. Avec plus d'actions en circulation, sa part de l'entreprise va diminuer. Merisier peut alors proposer d'abord les nouvelles actions à ses actionnaires, avec une réduction. Si Camille participe, elle garde la même part. C'est l'émission avec **droits de souscription** (*rights issue*).

Si l'entreprise est pressée, elle peut éviter une partie des formalités en vendant directement à quelques investisseurs professionnels. C'est le **placement privé** (*private placement*).

Enfin, si elle prévoit d'avoir besoin d'argent plusieurs fois, elle prépare tous les documents une seule fois, puis vend par morceaux quand le moment lui convient. C'est l'**émission préenregistrée** (*shelf registration*).

### Les différents lieux d'échange

Une fois émises, les actions circulent entre investisseurs. Le lieu le plus connu est la **Bourse** (*exchange*), où tout le monde voit les ordres. Mais il en existe d'autres.

Imaginez un fonds qui veut vendre 5 millions d'actions. S'il l'affiche, tous ceux qui voient l'ordre comprennent que le prix va baisser et vendent avant lui. Il préfère donc une plateforme qui n'affiche rien avant que l'échange soit conclu, appelée ***dark pool***. C'est pratique pour lui. Si tout le monde faisait de même, le prix affiché en Bourse ne voudrait plus dire grand-chose.

Pour des titres peu échangés, comme beaucoup d'obligations et de petites entreprises, il n'y a pas de carnet public. On appelle un négociant, qui annonce un prix. C'est le marché de **gré à gré** (*over-the-counter*, OTC).

Derrière ces lieux, une même question reçoit trois réponses : qui se trouve en face de vous quand vous achetez ?

- **Un autre investisseur.** Un programme associe automatiquement les acheteurs et les vendeurs, comme le carnet du chapitre 2. Le marché est **dirigé par les ordres** (*order-driven*). C'est le cas des grandes actions, qui attirent toujours du monde.
- **Un négociant.** Il affiche ses prix et vous vend un titre qu'il possède. Le marché est **dirigé par les prix** (*quote-driven*). C'est utile pour les obligations, car un acheteur et un vendeur du même titre se présentent rarement au même moment.
- **Personne pour l'instant.** Pour un immeuble ou un très gros bloc d'actions, un intermédiaire doit chercher un acheteur. C'est un marché **de courtage** (*brokered*).

Moins un titre s'échange, plus on descend dans cette liste.

### Limiter une perte : l'ordre stop

Nous connaissons l'ordre au marché et l'ordre à cours limité. Il en existe un troisième. Vous possédez une action à 24 euros et ne voulez pas perdre trop. Vous donnez l'instruction : « si le cours descend à 20 euros, vendez ». C'est un **ordre stop** (*stop order*).

Attention, il ne garantit pas 20 euros. Quand le seuil est touché, il devient un ordre au marché et s'exécute au prix du moment. Si une mauvaise nouvelle tombe pendant la nuit et que le cours ouvre à 16 euros, vous vendez à 16 euros.

Un ordre contient donc toujours trois sortes d'instructions : à quel prix l'**exécuter**, jusqu'à quand il est **valable**, et comment il sera **réglé**.

### Acheter avec de l'argent emprunté

Vous avez 20 000 euros et vous voulez acheter pour 40 000 euros d'actions. Votre courtier peut prêter le reste. On dit que vous achetez **sur marge** (*margin*) : la **marge initiale** est la part que vous apportez, ici 50 %.

Vous achetez 1 000 actions à 40 euros. Le cours monte à 46 euros, soit +15 %. Vous gagnez 6 000 euros sur vos 20 000, soit **+30 %** (sans compter les intérêts). C'est l'effet de levier du chapitre 4 : le vôtre est de 1 ÷ 0,50 = 2.

Le courtier, lui, s'inquiète quand le cours baisse. Vos actions garantissent son prêt. Il exige que votre part ne descende jamais sous un certain pourcentage de leur valeur, par exemple 30 %. C'est la **marge de maintien** (*maintenance margin*). À quel cours cette limite est-elle atteinte ?

Il a prêté 20 euros par action. Si le cours est P, votre part est P − 20. On cherche P tel que cette part fasse 30 % de P :

$$ \frac{P - 20}{P} = 0{,}30 \quad\Rightarrow\quad P = \frac{20}{1 - 0{,}30} $$

Cela donne **28,57 euros**. En dessous, le courtier vous demande de verser de l'argent : c'est l'**appel de marge** (*margin call*). Si vous ne pouvez pas, il vend vos actions, souvent au pire moment.

::: remember
Cours de l'appel de marge = somme empruntée par action ÷ (1 − marge de maintien).
:::

### Combien de temps faut-il pour acheter, ou pour sortir ?

Revenons au fonds qui veut 2 millions d'euros d'actions Merisier. À 24 euros, cela fait 83 333 actions. Y en a-t-il assez à vendre ?

Merisier a 10 millions d'**actions en circulation** (*shares outstanding*), c'est-à-dire émises et non rachetées par elle. Les sœurs en gardent 3,5 millions, qu'elles ne vendront pas. Il reste un **flottant** de 6,5 millions. Mais ce qui compte vraiment, c'est ce qui s'échange chaque jour. Sur les cinq derniers jours : 18 000, 22 000, 15 000, 30 000 et 25 000 actions. La moyenne est de **22 000** : c'est le **volume quotidien moyen** (*average daily volume*, ADV).

S'il achetait tout en un jour, il ferait exploser le prix. Il se fixe donc une limite : pas plus de 20 % du volume, soit 4 400 actions par jour. Il lui faudra 83 333 ÷ 4 400 = **19 jours de Bourse**. Presque un mois.

::: remember
Nombre de jours = quantité ÷ (volume quotidien moyen × part maximale). Le même calcul vaut pour la **sortie**. Si une mauvaise nouvelle survient, il faudra près d'un mois pour vendre, et peut-être plus, car les acheteurs disparaissent quand on a le plus besoin d'eux. C'est un vrai risque, même pour une excellente entreprise.
:::

### Suivre des familles d'actions : les indices

Au chapitre 6, nous avons appris à construire un indice. Il en existe pour tous les besoins. Un indice **de marché** (*broad market*) couvre plus de 90 % de la valeur des actions d'un pays. D'autres réunissent plusieurs pays, ou un seul **secteur**.

Les indices **de style** regroupent des actions qui se ressemblent aux yeux des investisseurs : petites ou grandes entreprises, actions de **croissance** (*growth*), chères parce que l'on attend beaucoup d'elles, ou actions **décotées** (*value*), bon marché par rapport à leurs bénéfices ou à leur bilan. Ces derniers changent souvent de composition : une action décotée dont le cours double n'est plus décotée, et doit quitter l'indice.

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
**Question 1, réponse C** *(A3)*. Il apporte 24 et emprunte 36. L'appel arrive quand la dette représente 75 % du cours : 36 ÷ 0,75.

**A** : On a pris la mise, 24, au lieu de l'emprunt.\
**B** : On a retiré 25 % du prix d'achat, ce qui ne tient pas compte de l'emprunt.
:::

::: exam-answer
**Question 2, réponse B** *(A3)*. Il peut vendre 15 % de 100 000, soit 15 000 actions par jour : 600 000 ÷ 15 000.

**A** : On a supposé qu'il pouvait être l'unique vendeur du marché.\
**C** : On a multiplié par la part au lieu de diviser.
:::

::: exam-answer
**Question 3, réponse A** *(A3)*. Un ordre visible ferait bouger le prix contre lui.

**B** : Ces plateformes sont réglementées ; seul l'affichage diffère.\
**C** : L'exécution y est au contraire incertaine.
:::

::: summary
- Marché **primaire** : introduction, émission complémentaire, droits de souscription, placement privé, émission préenregistrée. Émission **garantie** : la banque porte le risque. **Au mieux** : l'entreprise.
- Marché **secondaire** : Bourse, *dark pool* (ordres cachés), gré à gré (négociants).
- Ordre stop : se déclenche à un seuil, s'exécute au prix du moment.
- Levier = 1 ÷ marge initiale. Appel de marge à : emprunt par action ÷ (1 − marge de maintien).
- Jours pour vendre = quantité ÷ (volume moyen × part maximale).
- Indices de style : composition instable.
:::
