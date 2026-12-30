## L'intelligence artificielle

Un vendeur en costume bleu présente sa solution à Adrien. « Notre IA réduit les faux positifs de 70 %. »

Adrien rayonne. Irène Valmont lève la main. « Et les vrais positifs ? De combien les réduit-elle ? »

Le vendeur boit une gorgée d'eau.

### De quoi parle-t-on ?

Au chapitre 39, un humain écrivait la règle. En **apprentissage automatique** (*machine learning*), on montre des exemples à la machine, et c'est elle qui trouve la règle.

| Famille | Ce qu'on lui donne | Usage |
|---|---|---|
| **supervisé** (*supervised*) | des cas **étiquetés** : « utile », « inutile » | classer les alertes par priorité |
| **non supervisé** (*unsupervised*) | des données **sans** étiquette | trouver des groupes ou des **anomalies** inconnues |
| **traitement du langage** (NLP) | du texte | lire la presse, les libellés |
| **IA générative** | une consigne | résumer un dossier, proposer un brouillon de récit |
| **automatisation** (*robotic process automation*, RPA) | un script de clics | recopier, télécharger. Ce n'est **pas** de l'IA : elle n'apprend rien |

Le supervisé a une limite importante : il apprend **le passé**. S'il n'a jamais vu un type de fraude, il ne le cherchera pas. Pire : si les analystes d'hier classaient trop vite certains dossiers, il apprendra à les classer trop vite aussi, avec constance. Le non supervisé peut voir du nouveau, mais il dit seulement « c'est bizarre », pas « c'est criminel ».

### Pouvoir expliquer

Imaginez l'inspecteur : « Pourquoi ce client n'a-t-il pas été examiné ? » Répondre « parce que le modèle a dit 0,31 » ne suffit pas. L'**explicabilité** (*explainability*) est la capacité à donner les raisons d'un résultat en langage humain : « volume triplé, pays nouveau, compte récent ».

Un modèle simple et explicable peut valoir mieux qu'une **boîte noire** (*black box*) un peu plus précise. C'est un arbitrage, et il s'écrit.

### Gouverner un modèle

Un modèle est un outil qui peut se tromper à grande échelle, d'où la **gestion du risque de modèle** (*model risk management*). Suivez la vie d'un modèle :

1. **avant** : à quoi sert-il, avec quelles données, quelles limites ?
2. **validation indépendante** : quelqu'un d'autre que son auteur l'attaque ;
3. **mise en service** progressive, en parallèle de l'ancien système. On compare ce que chacun voit, et surtout ce que le nouveau **ne voit plus** ;
4. **suivi** : le monde change, et le modèle s'use. C'est la **dérive** (*model drift*) ;
5. **changement** tracé, version par version ;
6. **retrait**.

Un modèle acheté suit les mêmes règles. « Le fournisseur refuse de nous dire comment il marche » est une raison de ne pas l'acheter.

### Des biais

Le nom, l'adresse ou la nationalité peuvent servir de raccourci à un modèle, même si personne ne l'a voulu : un code postal en dit long sur une origine. On **teste** les résultats par groupe, on retire les variables injustifiables, et l'on garde un humain pour les décisions qui pèsent sur une personne. Le règlement européen sur l'IA et le RGPD encadrent d'ailleurs ce type de décision.

### Et l'IA générative ?

Elle rédige un brouillon de récit en dix secondes. C'est précieux, et dangereux : elle peut **inventer** un montant avec le ton le plus assuré. Trois règles simples à la Banque Tamarin :

- un **humain** vérifie chaque fait et signe ;
- aucune donnée de client, et surtout aucune déclaration, dans un outil **public** ;
- on garde la trace de ce qui a été généré.

Les criminels s'en servent aussi : courriels sans fautes, fausses voix, faux visages, faux documents en série.

### Choisir un outil

Quand un vendeur repasse, posez ces questions :

- quel **problème** à nous résout-il ? (et non : que sait-il faire ?)
- a-t-il été testé sur **nos** données ?
- que **manque**-t-il ?
- peut-on **expliquer** ses résultats ?
- comment s'intègre-t-il à nos systèmes, et comment en **sort**-on ?
- qui en est **responsable** chez nous ?

Le groupe de Wolfsberg a publié en 2022 des principes pour l'IA dans ce métier. Ils tiennent en quelques mots : but légitime, usage proportionné, compétence, responsabilité, transparence.

::: remember
La machine **propose**, l'humain **décide**, la banque **répond**. Aucun outil ne prend la responsabilité à votre place.
:::

Au fait : sur les données de la Banque Tamarin, l'outil du vendeur réduisait bien les faux positifs de 70 %. Il ratait aussi *Lagon Bleu*.

### À l'examen

::: exam-question
**Question 1.** A vendor's model cuts false positives by 70%. What should the bank examine before adopting it?

**A.** Whether it also misses activity that the current system detects\
**B.** Whether analysts can be dismissed before the model is tested\
**C.** Whether the vendor's logo appears on the bank's website\
**D.** Whether competitors have already issued a press release about it
:::

::: exam-question
**Question 2.** A supervised model was trained on past analysts' decisions, some of which wrongly dismissed a certain type of case. What is the likely result?

**A.** The model corrects the mistake without any help.\
**B.** The model refuses to run on the training data.\
**C.** The model becomes unsupervised after some time.\
**D.** The model repeats the same mistake systematically.
:::

::: exam-answer
**Question 1, answer A** *(D6)*. Réduire le bruit ne vaut rien si le signal part avec.

**B** : On décide des effectifs après la preuve, pas avant.\
**C** : Sans intérêt pour le risque.\
**D** : L'enthousiasme des autres n'est pas une validation.
:::

::: exam-answer
**Question 2, answer D** *(D6)*. Il apprend les étiquettes telles qu'elles sont.

**A** : Il ignore qu'il s'agit d'une erreur.\
**B** : Il apprend sans protester.\
**C** : La méthode ne change pas toute seule.
:::

::: summary
- **Supervisé** : apprend sur des cas étiquetés, donc sur le passé. **Non supervisé** : cherche l'inhabituel. **RPA** : répète, n'apprend pas.
- **Explicabilité** : donner les raisons. Arbitrage avec la précision.
- Cycle de vie : but, **validation indépendante**, essai en parallèle, suivi de la **dérive**, traçabilité.
- Tester les **biais**. Vérifier tout ce que produit l'IA générative.
- La banque reste **responsable**, même d'un outil acheté.
:::
