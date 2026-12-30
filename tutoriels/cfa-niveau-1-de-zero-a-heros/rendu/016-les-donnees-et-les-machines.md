## Les données et les machines

Pour une fois, c'est vous qui expliquez. Théo entre dans votre bureau : « J'ai trouvé un réseau de neurones qui prédit la bourse à 97 % ! » Vous soupirez. Ce chapitre vous semblera facile. Lisez-le quand même : l'examen emploie **ses** mots, pas les vôtres.

### Les trois V, plus un

La **donnée massive** (*big data*) se reconnaît à :

- son **volume** (*volume*) ;
- sa **vitesse** (*velocity*) : du temps réel au lot nocturne ;
- sa **variété** (*variety*) : données **structurées** (tables), **semi-structurées** (HTML, JSON), **non structurées** (textes, images, voix).

Et, dès qu'on s'en sert pour décider, sa **véracité** (*veracity*) : peut-on s'y fier ?

À côté des comptes et des cours, on trouve les **données alternatives** (*alternative data*), selon leur origine :

- les **personnes** : réseaux sociaux, avis, recherches ;
- les **entreprises** (*exhaust data*) : tickets de caisse, relevés de cartes, factures ;
- les **capteurs** : images satellites, géolocalisation, objets connectés.

Compter les voitures sur les parkings de Merisier avant la publication du chiffre d'affaires : voilà l'idée.

::: warning
Une donnée alternative peut être illégale à collecter, contenir des informations personnelles, ou constituer une **information privilégiée**. Techniquement accessible ne veut pas dire permis. Jeanne passera vous voir (chapitre 97).
:::

### Apprendre : supervisé, non supervisé, profond

**L'apprentissage automatique** (*machine learning*) cherche des motifs dans des données, sans qu'on lui dicte la règle.

| Type | On fournit | Exemple en finance |
|------|-----------|--------------------|
| **supervisé** | des exemples **avec** la réponse | prévoir un défaut de paiement |
| **non supervisé** | des données **sans** réponse | regrouper des entreprises semblables |
| **par renforcement** | une récompense | exécuter un ordre au meilleur prix |
| **profond** (*deep learning*) | des couches de neurones, supervisées ou non | lire une image, un texte |

On découpe les données en trois : **entraînement**, **validation** (réglages), **test** (jugement final). Le jeu de test ne sert qu'une fois.

- **Surapprentissage** (*overfitting*) : le modèle a appris le bruit par cœur. Excellent à l'entraînement, mauvais au test.
- **Sous-apprentissage** (*underfitting*) : le modèle est trop simple, mauvais partout.

::: question
Et le modèle de Théo, à 97 % ?
:::

Trois soupçons, dans l'ordre : a-t-il testé sur ses données d'entraînement ? A-t-il utilisé, sans le vouloir, une donnée **future** ? Combien de modèles a-t-il essayés ? En finance, le signal est faible, le bruit énorme, et le monde change dès qu'on l'exploite. Un modèle à 97 % est presque toujours un bogue.

### Lire des milliers de pages

Le **traitement du langage naturel** (*natural language processing*, NLP) permet de :

- mesurer le **ton** d'un rapport annuel ou d'une conférence de résultats (*sentiment analysis*) ;
- repérer ce qui a **changé** d'une année sur l'autre dans une note de bas de page ;
- transcrire, traduire, résumer.

L'**IA générative**, et ses grands modèles de langage, produit du texte et du code. Elle accélère la recherche documentaire. Elle invente aussi, avec aplomb. Règle de Nadia : une source vérifiée par un humain, ou rien.

### Ce que la *fintech* change

- Le **conseil automatisé** (*robo-advisor*) : un questionnaire, une allocation, un rééquilibrage automatique, à faible coût. Certains sont entièrement automatiques, d'autres assistés par un humain.
- Le **négoce algorithmique** (*algorithmic trading*) : découper un gros ordre pour ne pas bousculer le carnet, arbitrer, tenir un marché.
- L'**analyse de risque** : des milliers de scénarios, en continu.
- Les **registres distribués** (*distributed ledger*) : nous y reviendrons au chapitre 84.

### La chaîne de traitement

Votre métier, vu par l'examen, tient en cinq mots anglais :

1. ***capture*** : collecter, avec une latence faible si l'on négocie, moins critique si l'on analyse ;
2. ***curation*** : nettoyer, corriger, compléter ;
3. ***storage*** : stocker ;
4. ***search*** : retrouver ;
5. ***transfer*** : acheminer vers l'outil d'analyse.

Puis viennent l'analyse et la **visualisation** : une carte de chaleur (*heat map*) pour des corrélations, un nuage de mots (*word cloud*) pour un texte, un graphique en ligne pour une évolution.

::: info
Le dernier maillon est humain. Un résultat que l'on ne sait pas expliquer à un client est un problème, même s'il est juste. On parle de modèle **boîte noire** (*black box*).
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

::: summary
- Données massives : **volume, vitesse, variété**, et véracité.
- Données alternatives : des personnes, des entreprises, des capteurs.
- **Supervisé** : avec réponses. **Non supervisé** : sans. **Profond** : réseaux de neurones, les deux possibles.
- **Surapprentissage** : bon à l'entraînement, mauvais ailleurs.
- Traitement : capture, nettoyage, stockage, recherche, transfert.
:::
