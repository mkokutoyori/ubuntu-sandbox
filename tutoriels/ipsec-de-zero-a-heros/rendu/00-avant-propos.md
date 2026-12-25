# Avant-propos {.frontmatter}

Salon de la boulangerie, un samedi matin. Entre deux dégustations, Maëlle Tréval s'arrête net devant le stand d'un concurrent. Sur le comptoir, un sac de farine tout neuf. La couleur, l'odeur, le grain : c'est la sienne. La « farine de Tréval », celle que sa famille fabrique depuis 1902 et dont la recette n'a jamais quitté le coffre. Le vendeur sourit : « Une création maison. »

Personne n'a forcé de porte. Personne n'a volé de clé. Le lundi précédent, quelqu'un avait simplement envoyé la recette d'un moulin à l'autre, par Internet. Et sur le chemin, quelqu'un d'autre l'a lue.

Deux suites sont possibles.

Dans la première, on hausse les épaules : « Que voulez-vous, c'est Internet. » On change la recette. On recommence dans six mois.

Dans la seconde, une personne lève la main et dit : « Je sais comment relier nos moulins pour que plus personne ne puisse lire ce qui passe entre eux. Donnez-moi une journée. »

**Ce cours a un seul objectif : faire de vous la personne qui lève la main.**

### À qui s'adresse ce cours ?

À vous, si vous devez un jour relier deux sites, donner un accès à une personne en déplacement, ou comprendre pourquoi « le VPN est tombé ». Étudiant, technicien réseau, administrateur système, développeur à qui l'on a confié « le routeur » : peu importe. Comme son nom l'indique, ce cours part de **zéro**.

Concrètement, voici ce que je suppose que vous savez déjà :

- ce qu'est une adresse IP, un masque, une passerelle par défaut, et à quoi sert un routeur ;
- vous déplacer dans un terminal : `cd`, `ls`, `cat`, ce genre de choses.

Et c'est tout. Vous n'avez **pas** besoin de savoir configurer un routeur Cisco, un Huawei ou un FortiGate : je vous donnerai chaque commande, et je vous dirai ce qu'elle fait. Vous n'avez pas besoin non plus d'aimer les mathématiques. Il y a de la cryptographie dans ce livre, c'est vrai, mais nous la prendrons par le bon bout : en tapant des commandes et en regardant ce qui se passe.

::: question
Et « héros », alors, ça veut dire quoi ?
:::

Ça veut dire qu'à la fin de ce cours, vous saurez :

- expliquer à votre grand-tante comment deux machines qui ne se connaissent pas peuvent se fabriquer un secret, en public ;
- monter un tunnel IPsec entre deux équipements de **marques différentes**, ce qui est le vrai test dans la vraie vie ;
- lire une négociation message par message, et dire lequel des deux côtés a tort ;
- faire entrer dans le réseau de l'entreprise un ordinateur portable, sous Windows ou sous Linux, depuis le Wi-Fi d'un hôtel ;
- dépanner un tunnel mort un vendredi soir, le durcir, et l'auditer.

Pas mal pour quelqu'un qui part de zéro, non ?

### Un laboratoire dans votre navigateur

Pour apprendre IPsec, il faudrait idéalement quatre sites, quatre passerelles de quatre marques, trois opérateurs, un hôtel, et la permission d'espionner Internet. Le budget de la plupart des lecteurs n'y suffit pas (et la dernière condition est illégale).

Tout ce cours se pratique donc dans **Ubuntu Sandbox**, un simulateur de réseau et de machines qui fonctionne entièrement dans votre navigateur. Vous y trouverez un vrai petit Internet simulé, avec ses routeurs, ses câbles, et des machines sur lesquelles on ouvre un terminal. Vous pourrez y débrancher, écouter, falsifier et casser sans aucun scrupule : un clic, et le laboratoire repart de zéro.

Toutes les commandes de ce cours ont été tapées dans ce laboratoire, et **toutes les sorties que vous lirez ont été produites par le simulateur**, dans l'ordre où vous allez les taper. Si vous suivez le cours pas à pas, vous devez obtenir la même chose, à une exception près : les clés, les empreintes, les heures et les numéros tirés au hasard. Et heureusement ! Une clé qui serait la même chez vous et chez moi ne protégerait pas grand-chose.

::: info
Le simulateur reproduit le comportement des équipements réels aussi fidèlement que possible : mêmes commandes, mêmes messages, mêmes paquets sur le câble. Mais un simulateur reste un simulateur. Les temps de réponse, par exemple, y sont ridiculement courts : quelques millionièmes de seconde pour traverser « Internet ». Quand un détail qui compte diffère de la réalité, je vous le signalerai.
:::

### Comment lire ce cours

Le cours est découpé en quatre parties, qu'il vaut mieux lire dans l'ordre :

1. **Les fondations.** Ce que voit un espion sur le trajet, les outils du cryptographe, comment se mettre d'accord en public, ce qu'il y a sous le capot d'IPsec, et notre tout premier tunnel.
2. **Construire.** Les deux versions d'IKE lues message par message, le choix des algorithmes, la vie d'un tunnel, et des tunnels entre toutes les marques du laboratoire.
3. **Les nomades.** Le passage à travers la box d'un hôtel, les certificats, et les portables Windows et Linux qui se connectent de n'importe où.
4. **Dépanner, durcir, auditer.** Le tunnel qui ne monte pas, celui qui monte mais ne laisse rien passer, celui qui marche mais ne protège rien. Et un grand TP pour finir.

Suivent des annexes à garder près du clavier : quelle commande pour quelle question chez les cinq marques, un dictionnaire pour passer d'une marque à l'autre, et les messages d'erreur traduits en français.

Chaque chapitre contient un exercice et se termine par un petit résumé. Faites l'exercice *avant* de lire la correction. C'est en se trompant qu'on apprend, et dans le laboratoire, se tromper ne coûte rien.

Tout au long du cours, vous croiserez ces encadrés :

::: info
Une information complémentaire, un détail intéressant, une précision.
:::

::: warning
Attention, piège ! Lisez bien ces encadrés : ils vous éviteront des vendredis soir au téléphone.
:::

::: question
Une question que vous êtes sans doute en train de vous poser.
:::

::: error
Un message d'erreur que vous risquez de rencontrer, et ce qu'il veut dire.
:::

::: remember
Une chose à retenir absolument. Si vous ne deviez garder qu'une phrase du chapitre, ce serait celle-là.
:::

Les commandes sont présentées dans des cadres comme celui-ci, avec l'**invite** (le début de ligne que la machine affiche avant ce que vous tapez) :

```console
root@srv-erp:~# hostname
srv-erp
```

L'invite vous dit **où** taper la commande. Comme nous allons parler à cinq sortes de machines, apprenez à les reconnaître :

| Invite | Où êtes-vous ? |
|--------|----------------|
| `root@srv-erp:~#` | sur une machine **Linux** : `srv-erp`, en tant qu'administrateur (`root`) |
| `PS C:\Users\User>` | sur un poste **Windows**, dans PowerShell |
| `R-KERMARIC#` | sur le routeur **Cisco** de Kermaric |
| `<R-ANCELIN>` ou `[R-ANCELIN]` | sur le routeur **Huawei** d'Ancelin |
| `FGT-TREVAL #` | sur le pare-feu **FortiGate** de Tréval |

Vous ne tapez évidemment que ce qui suit l'invite ; le reste, c'est ce que la machine vous répond.

### Le fil rouge : les Moulins de Tréval

La famille Tréval moud du blé depuis 1902. Un moulin, puis deux, puis quatre : au fil des années, elle a racheté ses voisins, et chacun est arrivé avec ses habitudes, ses meules… et sa marque de routeur. Aujourd'hui, le groupe compte le siège de **Tréval**, et les moulins de **Kermaric**, d'**Ancelin** et de **Brézac**. Quatre sites, quatre marques, et pour les relier : rien. Quand un moulin a besoin de parler à un autre, il téléphone. Ou il envoie un fichier par Internet, en croisant les doigts.

Voici les personnes que vous croiserez :

- **Maëlle Tréval**, la directrice. Elle ne veut pas savoir comment ça marche, elle veut savoir si ça marche ;
- **Gaspard**, meunier, serviable, de bonne humeur, et doté d'un talent rare pour toucher à ce qu'il ne fallait pas ;
- **Solène**, à la comptabilité, souvent en déplacement avec son portable Windows ;
- **Yannick**, commercial, qui prend des commandes de farine depuis des chambres d'hôtel, avec un portable Linux « parce que ça impressionne les clients ».

Quant à vous, vous venez de rejoindre les Moulins pour vous occuper du réseau. C'est votre premier lundi. Sur votre bureau, il y a une tasse ébréchée, un plan du réseau dessiné au dos d'un sac de farine, et un mot de Maëlle Tréval : « Quelqu'un a notre recette. Trouvez comment. Et faites en sorte que ça n'arrive *plus jamais*. »

Au travail !
