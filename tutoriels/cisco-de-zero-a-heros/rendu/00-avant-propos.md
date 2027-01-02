# Avant-propos {.frontmatter}

Un dimanche de décembre, au Musée des Automates d'Orvalle. Dans la grande galerie, un garçon de treize ans attend que ses parents finissent de regarder un canard mécanique du dix-huitième siècle. Il s'ennuie. Il a son ordinateur portable, et il y a une prise réseau dans le mur, juste sous la vitrine de l'écrivain à plume. Il branche son câble.

Dix minutes plus tard, Adèle Montreuil, la directrice du musée, reçoit un message sur l'adresse de contact : « Bonjour madame, je suis dans votre galerie et je vois votre caisse. Je n'ai rien touché. Vous devriez faire quelque chose. » En pièce jointe, une capture d'écran du logiciel de billetterie.

Deux suites sont possibles.

Dans la première, on bouche la prise avec du ruban adhésif, et on recommence quand quelqu'un trouve la suivante.

Dans la seconde, une personne lève la main et dit : « Le problème n'est pas la prise. Le problème, c'est que tout le musée vit dans la même pièce. Je sais mettre des murs, des portes et des serrures. Donnez-moi les clés du local technique. »

**Ce cours a un seul objectif : faire de vous la personne à qui l'on donne les clés.**

### À qui s'adresse ce cours ?

À vous, si l'on vous a confié (ou si l'on va vous confier) un réseau : quelques commutateurs, un ou deux routeurs, des gens qui travaillent dessus et qui n'ont pas envie d'en entendre parler. Étudiant, technicien, administrateur système à qui l'on a dit « tu t'occuperas aussi du réseau », auditeur qui veut comprendre ce qu'il contrôle : peu importe. Comme son nom l'indique, ce cours part de **zéro**.

Concrètement, voici ce que je suppose que vous savez déjà :

- à quoi ressemble une adresse IP, même si le masque vous paraît encore un peu mystérieux ;
- ouvrir un terminal et y taper une commande sans trembler.

Et c'est tout. Vous n'avez **pas** besoin d'avoir déjà vu un équipement Cisco. Je vous donnerai chaque commande, et je vous dirai ce qu'elle fait, pourquoi on la tape, et ce qui arrive quand on l'oublie.

::: question
Et « héros », alors, ça veut dire quoi ?
:::

Ça veut dire qu'à la fin de ce cours, vous saurez :

- sortir du carton un routeur et un commutateur Cisco, et les mettre au travail ;
- découper un réseau en zones étanches, les relier proprement, et les faire sortir sur Internet ;
- faire survivre ce réseau à la mort d'un câble, d'un routeur, puis de l'opérateur lui-même, sans que personne ne lève la tête de son écran ;
- administrer tout cela à distance, à plusieurs, en sachant qui a fait quoi et quand ;
- fermer la porte aux attaques classiques, celles que l'on fait depuis une prise dans le mur, et **prouver** qu'elle est fermée ;
- arriver devant un réseau en panne avec une méthode, au lieu d'une prière.

Pas mal pour quelqu'un qui part de zéro, non ?

### Un laboratoire dans votre navigateur

Pour apprendre tout cela, il faudrait idéalement trois routeurs, quatre commutateurs, une demi-douzaine de postes, un opérateur, et un bâtiment où l'on a le droit de tout débrancher un lundi matin. Le budget de la plupart des lecteurs n'y suffit pas, et la patience de leurs collègues non plus.

Tout ce cours se pratique donc dans **Ubuntu Sandbox**, un simulateur de réseau et de machines qui fonctionne entièrement dans votre navigateur. Vous y trouverez le musée au grand complet : ses routeurs, ses commutateurs, ses câbles, ses postes, et des terminaux dans lesquels on tape pour de bon. Vous pourrez y débrancher, attaquer, saturer et casser sans aucun scrupule : un clic, et le laboratoire repart de zéro.

Toutes les commandes de ce cours ont été tapées dans ce laboratoire, et **toutes les sorties que vous lirez ont été produites par le simulateur**, dans l'ordre où vous allez les taper. Si vous suivez le cours pas à pas, vous devez obtenir la même chose, aux heures et aux valeurs tirées au hasard près.

::: info
Le simulateur reproduit le comportement des équipements réels aussi fidèlement que possible : mêmes commandes, mêmes messages, mêmes trames sur le câble. Mais un simulateur reste un simulateur. Les temps de réponse, par exemple, y sont ridiculement courts. Quand un détail qui compte diffère de la réalité, je vous le signalerai.
:::

### Comment lire ce cours

Le cours est découpé en cinq parties, qu'il vaut mieux lire dans l'ordre :

1. **Les fondations.** Ce que voit un curieux branché dans la galerie, comment on parle à un équipement Cisco, et à quoi servent vraiment un commutateur et un routeur.
2. **Construire.** Les réseaux virtuels, les liens qui les transportent, les boucles et ce qui les empêche, l'adressage automatique, le routage, la sortie sur Internet, et le routeur de secours qui prend le relais.
3. **Administrer.** L'accès à distance, les comptes et les droits, l'heure, les journaux, la supervision, les sauvegardes, et une méthode pour dépanner.
4. **Sécuriser.** Nous passerons du côté de l'attaquant, prise par prise, et nous fermerons chaque porte après l'avoir franchie. Puis un pare-feu, un tunnel chiffré, un audit, et un grand TP.
5. **S'ouvrir sur le monde.** Un second opérateur, des adresses à nous, et BGP, le protocole qui relie entre eux les réseaux d'Internet.

Chaque chapitre se termine par un résumé et un petit exercice corrigé, et chaque partie par un **TP**. Au fil du texte, vous croiserez cinq sortes d'encadrés :

::: question
Une question que vous vous posez peut-être, ou que vous auriez pu poser.
:::

::: info
Un complément pour les curieux. Vous pouvez le sauter sans perdre le fil.
:::

::: warning
Un piège. Lisez-le même si vous êtes pressé, surtout si vous êtes pressé.
:::

::: remember
À retenir. C'est ce qui doit rester quand vous aurez tout oublié.
:::

::: error
Une erreur classique, avec son message exact, sa cause, et sa réparation.
:::

Les commandes sont présentées comme sur votre écran, avec le nom de la machine dans l'invite. Quand l'invite dit `root@pc-reseau`, tapez sur `PC-RESEAU` ; quand elle dit `R-ORVALLE#`, tapez sur le routeur :

```console
root@pc-reseau:~# hostname
pc-reseau
```

::: warning
Tout ce que nous ferons ici, nous le ferons dans **notre** laboratoire. Balayer un réseau, inonder un commutateur ou se faire passer pour un routeur chez quelqu'un d'autre, sans son autorisation écrite, est un délit dans la plupart des pays. Le but de ce livre est de savoir défendre ce qui nous est confié.
:::

Un dernier mot avant de commencer. Le musée d'Orvalle n'existe pas, pas plus qu'Adèle, sa directrice, Basile, le restaurateur d'automates qui « s'y connaît un peu en informatique », Nour, à la billetterie, ou Firmin, le gardien de nuit. Mais des réseaux comme le leur, il y en a derrière une porte sur deux.

La clé du local technique est sur la table. On y va ?
