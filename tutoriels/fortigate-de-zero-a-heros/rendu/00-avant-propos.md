# Avant-propos {.frontmatter}

Il est dix-sept heures vingt un vendredi. Vous quittez le bureau quand le directeur d'agence vous rattrape dans le couloir : « Le site de réservation est tombé. Les clients ne peuvent plus prendre rendez-vous, et le pare-feu, personne ne sait comment il est configuré. L'ancien prestataire est parti en emportant ses notes. Vous pouvez regarder ? »

Deux scénarios sont possibles à partir de là.

Dans le premier, vous vous asseyez devant un terminal, vous tapez trois ou quatre commandes, vous lisez la configuration comme on lit une phrase, vous repérez la règle qui bloque ou la route qui manque, vous corrigez, vous vérifiez. Vingt minutes plus tard, tout fonctionne et vous savez **pourquoi** cela fonctionne.

Dans le second, vous découvrez une interface graphique aux cent menus, vous cliquez au hasard, vous ajoutez une règle « autoriser tout » pour que « ça marche », et vous partez en week-end en laissant derrière vous un pare-feu qui ne protège plus rien.

**Ce cours a un seul objectif : faire de vous la personne du premier scénario.**

### À qui s'adresse ce cours ?

À vous, si vous allez administrer, auditer ou simplement comprendre un pare-feu **FortiGate**, le produit de la société Fortinet. Administrateur système qui hérite du réseau, technicien d'une PME, étudiant en réseaux, auditeur informatique qui doit juger la sécurité d'un équipement qu'il ne sait pas encore lire : peu importe. Comme son nom l'indique, ce cours part de **zéro**.

Concrètement, voici ce que je suppose que vous savez déjà :

- ce qu'est une adresse IP et un masque de sous-réseau, même si vous hésitez encore un peu sur les calculs ;
- vous servir d'un terminal : taper une commande, lire ce qu'elle répond.

Et c'est tout. Vous n'avez **pas** besoin d'avoir déjà vu un pare-feu, ni de connaître la moindre commande Fortinet. Le fonctionnement de TCP/IP sera rappelé au fil des chapitres, juste ce qu'il faut, au moment où il devient utile.

::: question
Et « héros », alors, ça veut dire quoi ?
:::

Ça veut dire qu'à la fin de ce cours, vous saurez :

- mettre en service un FortiGate et lire n'importe quelle configuration comme un texte ;
- écrire des politiques de sécurité justes, ni trop larges ni trop étroites, et expliquer chacune d'elles ;
- publier un serveur sur Internet, traduire des adresses et suivre un paquet de bout en bout ;
- activer l'inspection du contenu : filtrage web, antivirus, contrôle des applications, prévention d'intrusion ;
- relier deux sites par un tunnel chiffré et donner accès au réseau à un télétravailleur ;
- assurer la continuité de service avec la haute disponibilité et plusieurs liaisons Internet ;
- identifier les personnes, inspecter le trafic chiffré, parler BGP avec deux opérateurs et superviser l'ensemble ;
- dépanner méthodiquement, durcir la configuration et la sauvegarder, et surtout **prouver** qu'elle est conforme.

Pas mal pour quelqu'un qui part de zéro, non ?

### Un laboratoire dans votre navigateur

Apprendre à configurer un pare-feu en lisant, c'est comme apprendre à nager en lisant : on n'avance pas. Pour comprendre, il faut régler, tester, se tromper, recommencer. Or un vrai FortiGate coûte cher, se licencie, et on ose rarement y casser des choses.

Tout ce cours se pratique donc dans **Ubuntu Sandbox**, un simulateur de réseau qui fonctionne entièrement dans votre navigateur. Vous y trouverez un FortiGate qui exécute FortiOS 7.6, un routeur d'opérateur, des postes de travail Linux et Windows et un serveur web, reliés par de vrais câbles virtuels. Vous pourrez y bloquer votre propre accès, supprimer une politique, débrancher un câble : un clic, et le laboratoire repart de zéro.

Toutes les commandes de ce cours ont été tapées dans ce laboratoire, et **toutes les sorties que vous lirez ont été produites par le simulateur**, dans l'ordre où vous allez les taper. Si vous suivez le cours pas à pas, vous devez obtenir exactement la même chose (aux dates, heures, numéros de série et durées près, qui changent forcément d'une fois sur l'autre).

::: info
Le simulateur reproduit le comportement de FortiOS 7.6 aussi fidèlement que possible : mêmes commandes, mêmes messages, mêmes invites. Mais un simulateur reste un simulateur. Quand un détail diffère de ce que vous verriez sur un vrai boîtier, je vous le signalerai.
:::

### Comment lire ce cours

Le cours est découpé en huit parties, qu'il vaut mieux lire dans l'ordre :

1. **Les fondations.** À quoi sert un pare-feu, ce qu'est un FortiGate, comment on lui parle, et comment on lui donne une première connectivité.
2. **Le cœur du pare-feu.** Objets, politiques de sécurité, traduction d'adresses et outils d'observation.
3. **Au-delà du filtrage.** Les services rendus au réseau (adresses, noms, heure) et les premiers filtres de contenu : sites web et types de fichiers.
4. **Relier les sites et les personnes.** Les VPN IPsec, entre deux agences et depuis chez soi, puis le SSL-VPN pour les réseaux qui ne laissent passer que le web.
5. **Continuité et routage avancé.** Routage dynamique, plusieurs liens Internet, haute disponibilité.
6. **Au plus près des usages.** VLAN et zones, authentification des personnes, publication de services, inspection du trafic chiffré, attaques et applications.
7. **Le siège de Port-Aurel.** IPv6, deux opérateurs reliés en BGP, plusieurs pare-feu virtuels dans un seul boîtier, supervision et alertes automatiques.
8. **Exploiter, durcir, auditer.** Journaux, dépannage, sauvegardes, durcissement, et un audit complet : preuves, constats, plan d'action.

Chaque chapitre se termine par un petit résumé et, le plus souvent, par trois **exercices** courts dont les corrigés sont réunis au dernier chapitre. Chaque partie comporte aussi un **TP** : un exercice plus long, que je vous encourage vivement à faire *avant* de lire la correction. C'est en se trompant qu'on apprend, et dans le laboratoire, se tromper ne coûte rien.

Tout au long du cours, vous croiserez ces encadrés :

::: info
Une information complémentaire, un détail intéressant, une précision.
:::

::: warning
Attention, piège ! Lisez bien ces encadrés : ils vous éviteront des nuits blanches.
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

::: audit
L'œil de l'auditeur : ce qu'il vient contrôler, et la preuve qu'il demande. Même si vous n'êtes pas auditeur, un jour, il en viendra un.
:::

Les commandes sont présentées dans des cadres comme celui-ci, avec l'**invite** (le début de ligne que le terminal affiche avant ce que vous tapez) :

```fortios
FGT-01 # execute date
current date is: 2026-12-22
```

L'invite vous dit **où** taper la commande :

| Invite | Où êtes-vous ? |
|--------|----------------|
| `FGT-01 #` | sur le FortiGate, au niveau principal de la CLI |
| `FGT-01 (interface) #` | sur le FortiGate, à l'intérieur d'une table de configuration (ici, celle des interfaces) |
| `FGT-01 (port1) #` | sur le FortiGate, en train de modifier un élément précis (ici, `port1`) |
| `FGT-SRG (root) #` | sur un FortiGate découpé en plusieurs domaines, à l'intérieur du domaine `root` |
| `R-ISP#` | sur le routeur Cisco de l'opérateur |
| `root@pc-admin:~#` | dans le terminal du poste Linux `pc-admin` |
| `PS C:\Users\Administrator>` | dans PowerShell, sur un poste Windows |

Vous ne tapez évidemment que ce qui suit l'invite ; le reste, c'est ce que la machine vous répond.

### Le fil rouge : la Caisse locale de Brumevent

Un cours de pare-feu sans réseau à protéger, ce serait un peu triste. Tout au long de ce cours, nous allons donc sécuriser le réseau d'une petite banque coopérative, **la Caisse locale de Brumevent**. Une douzaine de postes de travail, un serveur web qui présente l'agence et permet de prendre rendez-vous, un accès Internet, et beaucoup de données que les clients ne voudraient surtout pas voir sur la place publique.

Vous venez d'être recruté pour vous occuper de l'informatique. Votre première mission, confiée par le directeur : « Fais en sorte que personne ne puisse entrer sans y être invité, et que nous puissions prouver à l'auditeur que c'est le cas. »

Au travail !
