## Données massives et apprentissage automatique

Un stagiaire entre dans votre bureau, très excité : « J'ai trouvé un réseau de neurones qui prédit la Bourse à 97 % ! » Pour une fois, le sujet est de votre côté. Vous flairez sans doute déjà le problème.

Ce chapitre explique comment la finance utilise les grandes quantités de données et les programmes qui apprennent. Vous connaissez peut-être une partie des idées, mais l'examen les nomme à sa façon, et il s'intéresse surtout à leurs usages et à leurs limites. Il n'y a presque pas de calcul.

### De nouvelles données

Pendant longtemps, un analyste travaillait avec deux sources : les comptes publiés par les entreprises et les prix de la Bourse. Tout tenait dans un tableur. Aujourd'hui, il peut aussi consulter des millions de tickets de caisse, d'avis de clients ou d'images prises par satellite. On parle de **donnée massive** (*big data*), et l'on résume ce qui la distingue par des mots en V.

Le **volume** (*volume*), d'abord : la quantité dépasse ce que les outils ordinaires peuvent traiter. La **vitesse** (*velocity*) ensuite : les données arrivent parfois en continu, à la seconde. La **variété** (*variety*) enfin : à côté des données **structurées**, bien rangées dans des tables, on trouve des données **semi-structurées**, comme une page web, et des données **non structurées**, comme un texte, une photo ou un enregistrement de voix.

Dès que l'on veut décider à partir de ces données, un quatrième V compte plus que les autres : la **véracité** (*veracity*), c'est-à-dire la confiance qu'on peut leur accorder. Un million d'avis de clients ne valent rien si la moitié sont faux.

Les données qui ne viennent pas des sources habituelles s'appellent des **données alternatives** (*alternative data*). On les classe selon ce qui les produit :

- des **personnes**, quand elles écrivent sur un réseau social ou cherchent un produit sur internet ;
- des **entreprises**, dont l'activité laisse des traces, comme les tickets de caisse ou les paiements par carte (on parle d'*exhaust data*, « données d'échappement », comme les gaz d'une voiture) ;
- des **capteurs**, comme les satellites ou les objets connectés.

Un exemple concret : un fonds achète des photos satellites des parkings d'une chaîne de magasins. En comptant les voitures, il estime les ventes du trimestre plusieurs semaines avant leur publication.

::: warning
Qu'une donnée soit accessible ne signifie pas qu'on ait le droit de l'utiliser. Elle peut contenir des informations personnelles, avoir été collectée illégalement, ou révéler un secret d'entreprise. Utiliser un tel secret pour acheter ou vendre des actions est interdit, comme nous le verrons au chapitre 97.
:::

### Des programmes qui apprennent

Dans un programme classique, vous écrivez les règles : « si le client a plus de trois retards de paiement, refuser le prêt ». Dans un programme d'**apprentissage automatique** (*machine learning*), vous fournissez des exemples, et le programme cherche les règles lui-même. On distingue plusieurs situations, selon ce que contiennent les exemples.

Une banque possède les dossiers de 100 000 anciens clients et sait, pour chacun, s'il a remboursé ou non. Le programme cherche ce qui distingue les deux groupes, puis donne un avis sur un nouveau client. Les exemples contenaient la réponse : c'est l'apprentissage **supervisé**. Vous en avez déjà fait un, puisque la régression du chapitre 15 en est la forme la plus simple.

Un analyste a les données de 3 000 entreprises et voudrait les ranger en familles qui se ressemblent, sans savoir d'avance lesquelles. Personne ne donne la réponse au programme ; il cherche une structure. C'est l'apprentissage **non supervisé**.

Un programme doit vendre un million d'actions sans faire baisser le prix. Il essaie, reçoit une bonne note quand le résultat est bon, une mauvaise sinon, et s'améliore. C'est l'apprentissage **par renforcement**.

Enfin, l'apprentissage **profond** (*deep learning*) désigne une technique, celle des réseaux de neurones à nombreuses couches. Elle est particulièrement efficace sur les images et les textes, et peut être utilisée avec ou sans réponses fournies.

### Pourquoi un modèle peut échouer après avoir réussi

Revenons au stagiaire et à ses 97 %. Imaginez un élève qui apprend par cœur les réponses des examens des années passées. Si on lui redonne les mêmes sujets, il obtient 20 sur 20. Devant un sujet nouveau, il est perdu. Il n'a pas appris la matière, il a appris les réponses.

Un modèle peut faire la même chose. S'il est assez compliqué, il retient les moindres détails de ses exemples, y compris ceux qui sont dus au hasard. Il est excellent sur eux et mauvais sur tout le reste. C'est le **surapprentissage** (*overfitting*). L'erreur inverse est le **sous-apprentissage** (*underfitting*) : le modèle est trop simple pour saisir la relation, et il est mauvais partout.

Pour s'en apercevoir, on partage les données en trois paquets. Le premier sert à l'**entraînement**. Le deuxième, la **validation**, sert à comparer plusieurs réglages. Le troisième, le **test**, n'est ouvert qu'une seule fois, à la fin, pour connaître la performance réelle.

::: question
Alors, que faut-il penser des 97 % ?
:::

Posez trois questions. Le modèle a-t-il été évalué sur des données qu'il n'avait jamais vues ? Une information du futur s'est-elle glissée dans ses données (c'est le biais d'anticipation du chapitre 11) ? Combien de modèles a-t-il essayés avant celui-ci (c'est la fouille de données) ? En finance, la part de hasard est énorme, et une régularité que tout le monde peut exploiter disparaît vite. Un résultat aussi beau est presque toujours une erreur de méthode.

### Faire lire des textes à une machine

Un rapport annuel compte 300 pages, et il y a des milliers d'entreprises. Aucune équipe ne peut tout lire. Le **traitement du langage naturel** (*natural language processing*, NLP) regroupe les techniques qui font travailler des programmes sur du texte ou de la parole.

On peut leur demander si le ton d'un discours est optimiste ou inquiet : c'est l'**analyse de sentiment** (*sentiment analysis*). On peut leur demander ce qui a changé dans un rapport par rapport à celui de l'an dernier, ce qui est souvent révélateur, car les entreprises signalent rarement leurs mauvaises nouvelles en gras. On peut aussi transcrire, traduire et résumer.

L'**intelligence artificielle générative**, qui produit du texte ou du code, accélère ce travail. Elle peut aussi affirmer des choses fausses avec beaucoup d'assurance. Toute information qu'elle fournit doit donc être vérifiée à la source par une personne avant de servir à une décision.

### Où ces techniques sont-elles utilisées ?

On appelle **fintech** l'application de ces technologies aux services financiers. Quatre usages reviennent à l'examen.

Le **conseiller automatisé** (*robo-advisor*) pose quelques questions à un client sur son âge, ses projets et son goût du risque. Il propose ensuite un portefeuille et l'entretient tout seul, pour un coût faible. Certains sont entièrement automatiques, d'autres gardent un conseiller humain disponible.

Le **négoce algorithmique** (*algorithmic trading*) confie à un programme l'exécution des ordres. Nous avons vu au chapitre 2 qu'un gros achat fait monter le prix : le programme le découpe donc en petits morceaux étalés dans la journée.

L'**analyse de risque** profite de la puissance de calcul pour simuler en continu des milliers de scénarios, comme au chapitre 14.

Enfin, un **registre distribué** (*distributed ledger*) est une base de données partagée entre de nombreux participants, sans autorité centrale. C'est la technique des cryptoactifs, que nous étudierons au chapitre 84.

### Le trajet d'une donnée

Une analyste veut savoir si les clients de Merisier sont satisfaits. Elle décide d'étudier les avis laissés sur Internet. Suivons son travail, car l'examen demande de reconnaître chaque étape.

Elle récupère d'abord cent mille avis : c'est la collecte (*capture*). Beaucoup sont en double, certains sont vides. Elle les retire et corrige les dates mal écrites : c'est le nettoyage (*curation*). Elle range le tout dans une base de données : c'est le stockage (*storage*). Elle prépare un index pour retrouver vite les avis qui parlent des freins : c'est la recherche (*search*). Enfin, elle envoie les avis choisis au programme qui les analysera : c'est le transfert (*transfer*).

Le nettoyage prend souvent plus de temps que tout le reste, et c'est là que se joue la véracité dont nous venons de parler.

Il reste à montrer le résultat. Le bon dessin dépend de la question : une courbe pour une évolution, une grille colorée (*heat map*) pour un tableau de corrélations, un nuage de mots (*word cloud*) pour voir de quoi parle un texte.

::: info
Certains modèles donnent de bonnes réponses sans que l'on puisse dire pourquoi. On les appelle des **boîtes noires**. C'est un vrai problème dans ce métier : un client à qui l'on refuse un prêt, ou dont on vend les actions, est en droit de demander une explication.
:::

### À l'examen

::: exam-question
**Question 1.** Un modèle prédit très bien les données qui ont servi à le construire, et très mal les nouvelles. De quoi souffre-t-il ?

**A.** De sous-apprentissage\
**B.** D'un manque de vitesse des données\
**C.** De surapprentissage
:::

::: exam-question
**Question 2.** Un analyste regroupe 3 000 entreprises en familles, sans fournir aucune étiquette de départ. Quelle technique emploie-t-il ?

**A.** Un apprentissage par renforcement\
**B.** Un apprentissage non supervisé\
**C.** Un apprentissage supervisé
:::

::: exam-question
**Question 3.** Laquelle de ces données est produite par les processus d'une entreprise (*exhaust data*) ?

**A.** Les tickets de caisse d'une chaîne de magasins\
**B.** Les commentaires sur un réseau social\
**C.** Les images d'un satellite
:::

::: exam-answer
**Question 1, réponse C** *(Q9)*. Il a appris le bruit de l'échantillon comme s'il était un signal.

**A** : Un modèle trop simple serait mauvais partout, même sur ses données d'origine.\
**B** : La vitesse décrit le débit des données, pas la qualité de la généralisation.
:::

::: exam-answer
**Question 2, réponse B** *(Q9)*. Le regroupement (*clustering*) cherche une structure sans réponse connue.

**A** : Il suppose un agent qui reçoit des récompenses.\
**C** : Il demanderait des exemples déjà étiquetés.
:::

::: exam-answer
**Question 3, réponse A** *(Q9)*. Ils sont un sous-produit de l'activité normale.

**B** : Ils viennent des personnes.\
**C** : Elles viennent de capteurs.
:::

Vous avez terminé le programme de méthodes quantitatives. Avant de passer à l'économie, un entraînement en conditions réelles vous attend.

::: summary
- Données massives : **volume**, **vitesse**, **variété**, et la **véracité** dès que l'on décide.
- Données alternatives : produites par des personnes, des entreprises ou des capteurs.
- **Supervisé** : exemples avec la réponse. **Non supervisé** : sans réponse. **Par renforcement** : récompenses. **Profond** : réseaux de neurones.
- **Surapprentissage** : excellent sur les exemples, mauvais sur le reste. **Sous-apprentissage** : mauvais partout.
- Le jeu de **test** ne sert qu'une fois, à la fin.
- Étapes d'une donnée : collecte, nettoyage, stockage, recherche, transfert.
:::
