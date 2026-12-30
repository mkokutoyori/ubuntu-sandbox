# Avant-propos {.frontmatter}

Marché de Lons-le-Saunier, un samedi de décembre. Une vieille dame revient au stand de la Fruitière de Combelune, un morceau de fromage à la main et l'œil noir. « C'est du caoutchouc, votre douze mois d'affinage. » Anselme, le maître affineur, prend le morceau, le retourne, le sent. Ce n'est pas son fromage. L'étiquette, elle, est parfaite : le logo, le nom, le numéro de meule, et même sa signature.

Le lundi suivant, on découvre le reste. Quelque part sur Internet, une boutique en ligne porte le nom de la Fruitière, ses photos, ses prix, et encaisse les cartes bancaires de ses clients. Elle n'envoie rien, ou elle envoie du caoutchouc.

Personne n'a piraté la Fruitière. Personne n'a volé de mot de passe. Quelqu'un a simplement dit « je suis Combelune », et **rien ne permettait aux clients de vérifier**.

Deux suites sont possibles.

Dans la première, on ajoute un hologramme sur l'étiquette et une phrase en rouge sur le site : « Méfiez-vous des contrefaçons ». Le faussaire copie l'hologramme, et recopie la phrase en rouge.

Dans la seconde, une personne lève la main et dit : « Je sais fabriquer des preuves d'identité que l'on peut vérifier et que l'on ne peut pas imiter. Pour le site, pour les serveurs, pour les gens. Donnez-moi un ordinateur sans réseau et un coffre. »

**Ce cours a un seul objectif : faire de vous la personne qui lève la main.**

### À qui s'adresse ce cours ?

À vous, si vous avez déjà cliqué sur « Accepter le risque et poursuivre » en vous disant qu'un jour, il faudrait comprendre. Étudiante, administrateur système, développeuse, technicien réseau, responsable de la sécurité qui n'ose plus demander ce que veut dire « chaîne incomplète » : peu importe. Ce cours part de **zéro**.

Voici ce que je suppose que vous savez déjà :

- ce qu'est une adresse IP et un nom de domaine, en gros ;
- vous déplacer dans un terminal Linux : `cd`, `ls`, `cat`, ouvrir un fichier.

Et c'est tout. Vous n'avez **pas** besoin de connaître la cryptographie : la première partie est là pour cela. Vous n'avez pas besoin non plus d'aimer les mathématiques, je vous promets qu'aucune démonstration ne vous sautera dessus au détour d'une page.

::: question
Et d'abord, PKI, ça veut dire quoi ?
:::

*Public Key Infrastructure*, en français **infrastructure à clés publiques** (on rencontre aussi le sigle IGC, pour *infrastructure de gestion de clés*). Derrière ces mots un peu ronflants, il y a une idée très simple, que vous connaissez depuis toujours : quelqu'un en qui tout le monde a confiance délivre des papiers d'identité, tient un registre, et raye les papiers volés. Une PKI, c'est cela, mais pour des machines.

### Et « héros », alors ?

À la fin de ce cours, vous saurez :

- lire un certificat ligne par ligne, et dire à quoi il a droit ;
- bâtir une autorité de certification complète, avec une racine hors ligne et une autorité émettrice, **commande par commande** ;
- mettre un site en HTTPS, comprendre pourquoi le navigateur du voisin proteste, et réparer ;
- faire entrer des personnes par certificat, sans mot de passe ;
- révoquer un certificat volé, et prouver qu'il est révoqué ;
- renouveler sans panne, automatiser, surveiller les dates ;
- et garder la tête froide le jour où l'autorité elle-même est compromise.

Pas mal pour quelqu'un qui part de zéro, non ?

### Un laboratoire dans votre navigateur

Une autorité de certification, cela se construit avec plusieurs machines : une que l'on garde au coffre, un serveur qui signe, un autre qui vend du fromage, des clients, et un faussaire pour vérifier que tout cela sert à quelque chose.

Tout ce cours se pratique dans **Ubuntu Sandbox**, un simulateur de réseau et de machines qui fonctionne entièrement dans votre navigateur. Vous y casserez des certificats, vous usurperez des identités et vous perdrez des clés sans réveiller personne : un clic, et le laboratoire repart de zéro.

Toutes les commandes de ce cours ont été tapées dans ce laboratoire, et **toutes les sorties que vous lirez ont été produites par le simulateur**, dans l'ordre où vous allez les taper. Vous obtiendrez la même chose, à deux exceptions près. Les dates seront les vôtres. Et les clés, les signatures, les empreintes et les numéros de série sont tirés au hasard : s'ils étaient identiques chez vous et chez moi, il faudrait refermer ce livre et courir.

::: info
Les certificats que fabrique le simulateur sont de vrais certificats : même format, mêmes algorithmes. Copiez-en un sur votre propre machine, votre `openssl` le lira. En revanche, un simulateur reste un simulateur : je vous signalerai, le moment venu, ce qui diffère de la réalité et ce qui n'existe pas ici.
:::

### Comment lire ce cours

Le cours est découpé en huit parties, qu'il vaut mieux lire dans l'ordre :

1. **La confiance, avant les certificats.** L'empreinte, les deux clés, la signature, et le trou qui reste quand on a tout cela.
2. **Le certificat sous la loupe.** Ce qu'il contient, ce qu'il autorise, et sous quels déguisements on le rencontre.
3. **Bâtir l'autorité.** La cérémonie des clés, la racine au coffre, l'émettrice au travail, et la confiance que l'on distribue.
4. **TLS.** La boutique passe en HTTPS, on regarde la poignée de main, on durcit, et les personnes entrent avec leur certificat.
5. **Révoquer.** Un portable volé dans un train, et tout ce que l'on doit savoir faire dans l'heure qui suit.
6. **Valider comme une machine.** L'algorithme qui dit oui ou non, et les contraintes qui tiennent une autorité en laisse.
7. **Au-delà du Web.** Le courrier signé, l'horodatage, SSH, les routeurs, Windows.
8. **Faire vivre une PKI.** Inventorier, renouveler, automatiser, protéger, gouverner, et survivre à la catastrophe.

Quatre parties se terminent par un vrai travail pratique, les autres par un exercice plus court, annoncé par « À vous de jouer ». Cherchez avant de lire le corrigé : on apprend très peu en regardant quelqu'un d'autre manger du fromage.

Le dossier `labs/` contient le laboratoire de départ et des **points de reprise** : si vous vous perdez, importez celui du chapitre où vous en êtes, et continuez.

### Les encadrés

::: question
Ici, je pose la question que vous êtes peut-être en train de vous poser.
:::

::: info
Ici, un complément. Vous pouvez le sauter, revenir, ou le raconter à table.
:::

::: warning
Ici, un piège. Quelqu'un est déjà tombé dedans, et c'était souvent moi.
:::

::: remember
Ici, ce qu'il faut garder quand on a tout oublié.
:::

Prenez un morceau de pain. Nous partons dans le Jura.
