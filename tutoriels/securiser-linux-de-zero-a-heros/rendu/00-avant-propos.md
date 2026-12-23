# Avant-propos {.frontmatter}

Vendredi, dix-neuf heures quarante. La clinique vétérinaire des Tilleuls a fermé ses portes, le dernier chat est reparti dans sa caisse en protestant, et le docteur Camille Roussel s'apprête à éteindre la lumière quand son téléphone vibre. C'est un message d'un inconnu :

« Bonsoir docteur. Les dossiers de vos 3 000 patients et les coordonnées de leurs propriétaires sont entre nos mains. Pour qu'ils ne se retrouvent pas en ligne lundi, merci de nous verser… »

Comment en est-on arrivé là ? Personne n'a « piraté » la clinique au sens où on l'imagine dans les films, avec des lignes de code vertes qui défilent sur un écran noir. Il a suffi de trois fois rien :

- le serveur de la clinique acceptait les connexions de **n'importe qui sur Internet** ;
- le compte de l'administrateur avait pour mot de passe… `tilleuls` ;
- le fichier des patients pouvait être lu (et modifié !) par **tous** les utilisateurs de la machine.

Trois petites négligences, que l'on retrouve chaque jour sur des milliers de serveurs. Trois portes laissées entrouvertes, qu'un programme automatique, de l'autre côté de la planète, a trouvées en quelques minutes.

**Ce cours a un seul objectif : faire en sorte que cette histoire n'arrive jamais à votre serveur.**

### À qui s'adresse ce cours ?

À vous, si vous avez (ou allez avoir) la responsabilité d'un serveur Linux : technicien d'une PME, étudiant en informatique, développeur qui vient de louer sa première machine chez un hébergeur, administrateur qui découvre qu'on lui a confié « aussi la sécurité », ou simple curieux qui se demande ce que font vraiment ces fameux pirates. Peu importe. Comme son nom l'indique, ce cours part de **zéro**.

Voici ce que je suppose que vous savez déjà :

- vous servir d'un ordinateur, d'un clavier et d'une souris (je plaisante à peine) ;
- avoir une vague idée de ce qu'est une adresse IP, comme `192.168.1.10`.

Et c'est tout ! Vous n'avez **pas** besoin de connaître Linux, ni d'avoir déjà tapé une commande dans un terminal, ni de savoir ce qu'est un pare-feu. Tout ce dont nous aurons besoin sera expliqué au moment où il devient utile, ni avant, ni après. Si vous avez déjà quelques notions, tant mieux : relisez quand même les premiers chapitres, ça ne peut pas vous faire de mal.

::: question
Et « héros », alors, ça veut dire quoi ? Je vais devenir pirate ?
:::

Pas tout à fait ! Ça veut dire qu'à la fin de ce cours, vous saurez :

- regarder un serveur et dresser la liste de ses faiblesses, comme le ferait un attaquant ;
- gérer proprement les comptes, les mots de passe et les droits, pour que chacun n'ait accès qu'à ce dont il a besoin ;
- transformer SSH, la porte d'entrée de tout serveur Linux, en porte blindée : clés, restrictions, bannissement automatique des importuns ;
- monter un pare-feu sur le serveur **et** sur le routeur Cisco qui le protège ;
- éteindre tout ce qui ne sert à rien, appliquer les mises à jour, régler le noyau ;
- chiffrer les échanges, pour que personne ne puisse lire ce qui circule sur le réseau ;
- surveiller la machine, repérer une intrusion, en retrouver les traces et **réagir**.

Vous allez aussi, de temps en temps, **jouer le rôle du pirate**. Ce n'est pas pour le plaisir de casser (enfin, un peu quand même) : on ne protège bien que ce que l'on sait attaquer. Rassurez-vous, toutes ces attaques se déroulent dans un laboratoire fermé, contre des machines qui ne demandent que ça.

::: warning
Tout ce que vous apprendrez ici, vous ne l'utiliserez que sur **vos** machines, ou sur celles dont le propriétaire vous a donné une autorisation écrite. Scanner ou attaquer le serveur de quelqu'un d'autre, même « pour voir », est un délit dans la plupart des pays (en France, l'article 323-1 du Code pénal prévoit jusqu'à trois ans de prison). Le laboratoire est là pour ça : profitez-en.
:::

### Un laboratoire dans votre navigateur

Apprendre la sécurité en lisant un livre, c'est comme apprendre à nager par correspondance : on comprend l'idée, mais on boit la tasse au premier plongeon. Il faut configurer, attaquer, se défendre, regarder ce qui arrive (ou ce qui n'arrive pas), se tromper et recommencer. Or monter chez soi un routeur Cisco, deux commutateurs, des serveurs Linux, des postes Windows et une machine d'attaque, ça coûte cher, ça prend de la place, et vos colocataires risquent de ne pas apprécier.

Tout ce cours se pratique donc dans **Ubuntu Sandbox**, un simulateur de réseau qui fonctionne entièrement dans votre navigateur. Vous y trouverez un routeur et deux commutateurs **Cisco** (IOS 15), des serveurs et des postes **Linux** (Ubuntu 22.04), et un poste **Windows 11**, reliés par de vrais câbles virtuels. Les paquets qui circulent entre eux sont de vrais paquets, que vous pourrez capturer et décortiquer ; les connexions SSH sont de vraies connexions chiffrées ; les règles de pare-feu laissent vraiment passer ou bloquent vraiment le trafic.

Toutes les commandes de ce cours ont été tapées dans ce laboratoire, et **toutes les sorties que vous lirez ont été produites par le simulateur**, dans l'ordre où vous allez les taper. Si vous suivez le cours pas à pas, vous devez obtenir la même chose, aux dates, heures, numéros de processus et empreintes de clés près, qui changent forcément d'une fois sur l'autre.

::: info
Le simulateur reproduit aussi fidèlement que possible le comportement des vrais systèmes : mêmes commandes, mêmes fichiers de configuration, mêmes messages. Mais un simulateur reste un simulateur. Quand un détail diffère de ce que vous verriez sur une vraie machine, je vous le signalerai.
:::

### Comment lire ce cours

Le cours est découpé en huit parties, qu'il vaut mieux lire dans l'ordre, car chacune s'appuie sur les précédentes :

1. **Comprendre avant de protéger.** Ce qu'est la sécurité, ce qui menace un serveur, la prise en main du laboratoire et du terminal, et un premier état des lieux de notre serveur, vu par les yeux d'un attaquant.
2. **Les comptes et les droits.** Qui a le droit de se connecter, avec quel mot de passe, et pour faire quoi.
3. **SSH, la porte d'entrée.** Comment on administre un serveur à distance, et comment on empêche les autres de le faire.
4. **Le pare-feu.** Décider, paquet par paquet, ce qui a le droit d'entrer et de sortir, sur le serveur comme sur le routeur.
5. **Réduire la surface d'attaque.** Moins il y a de choses qui tournent, moins il y a de choses à attaquer.
6. **Chiffrer.** Rendre illisible ce qui circule sur le réseau.
7. **Surveiller et réagir.** Voir venir l'attaque, en garder la trace, et savoir quoi faire le jour où elle réussit.
8. **Aller plus loin.** Travailler de l'extérieur par un VPN, passer par un bastion, demander un code en plus de la clé, mettre les services en cage, et surveiller chaque fichier.

Chaque chapitre se termine par un petit résumé, et chaque partie par un **TP** : un exercice plus long, que je vous encourage vivement à faire *avant* de lire la correction. C'est en se trompant qu'on apprend, et dans le laboratoire, se tromper ne coûte rien. Sur un vrai serveur, en revanche…

Tout au long du cours, vous croiserez ces encadrés :

::: info
Une information complémentaire, un détail intéressant, une précision.
:::

::: warning
Attention, piège ! Lisez bien ces encadrés : ils vous éviteront de vous enfermer dehors (ça arrive aux meilleurs).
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
root@srv-tilleuls:~# hostname
srv-tilleuls
```

L'invite vous dit **où** et **qui** vous êtes au moment de taper la commande, ce qui, en sécurité, est capital :

| Invite | Où êtes-vous ? |
|--------|----------------|
| `root@srv-tilleuls:~#` | dans le terminal du serveur `srv-tilleuls`, en tant qu'administrateur (`root`) : le `#` final le rappelle |
| `camille@srv-tilleuls:~$` | sur le même serveur, mais en tant qu'utilisatrice ordinaire `camille` : le `$` final le rappelle |
| `root@pc-pirate:~#` | sur la machine de l'attaquant (oui, c'est vous) |
| `R-TILLEULS#` | sur le routeur Cisco, en mode privilégié |
| `R-TILLEULS(config)#` | sur le routeur Cisco, en mode de configuration |
| `PS C:\Users\User>` | dans PowerShell, sur le poste Windows de l'accueil |

Vous ne tapez évidemment que ce qui suit l'invite ; le reste, c'est ce que la machine vous répond.

### Le fil rouge : la Clinique vétérinaire des Tilleuls

Un cours sur la sécurité sans rien à protéger, ce serait un peu triste. Tout au long de ce cours, nous allons donc nous occuper de l'informatique d'une petite clinique vétérinaire, **la Clinique des Tilleuls**. Deux vétérinaires, un assistant, une secrétaire à l'accueil, quelques milliers de chiens, de chats et de lapins dans le fichier, et un serveur Linux qui fait tout : il garde les dossiers des patients, il fait tourner le site web où les propriétaires prennent rendez-vous, et il reçoit les fichiers que le laboratoire d'analyses envoie chaque soir.

Ce serveur a été installé il y a quelques années par un neveu du docteur Roussel, « qui s'y connaît ». Il marche. Personne n'y a touché depuis. Et c'est bien là le problème.

Vous venez d'être recruté pour reprendre l'informatique de la clinique. Votre première mission, griffonnée sur un post-it collé à l'écran : « Fais en sorte qu'on ne se fasse jamais pirater. »

Au travail !
