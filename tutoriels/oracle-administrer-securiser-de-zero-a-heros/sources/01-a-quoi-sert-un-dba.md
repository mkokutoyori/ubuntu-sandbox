# Partie 1 : Faire connaissance {.part}

::: part-intro
Avant de régler, de surveiller et de protéger, il faut comprendre. Dans cette première partie, nous allons découvrir à quoi sert un administrateur, installer notre laboratoire, regarder ce qu'il y a sous le capot d'une base Oracle, apprivoiser SQL*Plus, apprendre à lire le dictionnaire de données, puis arrêter et redémarrer la base. À la fin de la partie, vous serez capable de dresser l'état des lieux d'une base que vous n'aviez jamais vue.
:::

## À quoi sert un administrateur de bases de données ?

Avant de toucher au clavier, répondons à une question toute bête : pourquoi faudrait-il quelqu'un pour « s'occuper » d'une base de données ? Après tout, personne ne s'occupe de votre tableur. Vous l'ouvrez, vous le remplissez, vous le fermez.

C'est vrai. Mais la base de l'hôtel n'est pas un tableur.

### Le jour où le tableur ne suffit plus

Au début, l'Hôtel des Trois Sapins notait ses réservations dans un grand cahier. Puis dans un tableur. Et le tableur marchait très bien… jusqu'au samedi où Karim et sa collègue l'ont ouvert en même temps, chacun sur son poste. Ils ont vendu la même suite à deux couples différents. Le dernier à enregistrer a effacé le travail de l'autre, et personne ne s'en est aperçu avant l'arrivée du second couple, avec ses valises.

Une base de données existe précisément pour que cela n'arrive pas. Le logiciel qui la fait vivre, le **SGBD** (*système de gestion de bases de données*), se charge de choses qu'un simple fichier ne sait pas faire :

- **plusieurs personnes à la fois** : des dizaines, des centaines d'utilisateurs lisent et modifient les mêmes données sans se marcher dessus ;
- **tout ou rien** : une opération est enregistrée en entier, ou pas du tout. Jamais à moitié, même si le courant se coupe au milieu ;
- **la mémoire longue** : ce qui a été validé n'est plus jamais perdu ;
- **les règles** : on ne peut pas réserver une chambre qui n'existe pas ;
- **les droits** : chacun ne voit et ne modifie que ce qu'on l'a autorisé à voir et à modifier.

**Oracle Database** est l'un de ces logiciels, et l'un des plus répandus dans les banques, les hôpitaux, les administrations et les grandes entreprises. Sa première version commerciale date de 1979. C'est un logiciel puissant, vaste, et disons-le, un peu intimidant.

::: question
Et si le logiciel fait tout ça tout seul, à quoi sert l'administrateur ?
:::

Le logiciel fait tout cela *à condition qu'on s'en occupe*. Une voiture freine toute seule quand vous appuyez sur la pédale ; cela ne dispense pas de changer les plaquettes.

### Les journées d'un DBA

L'administrateur de bases de données est souvent désigné par ses initiales anglaises : **DBA**, pour *database administrator*. Je vais utiliser ce mot dans tout le cours, car tout le monde l'emploie. Voici de quoi ses journées sont faites :

| Le DBA… | Concrètement | Où dans ce cours ? |
|---------|--------------|--------------------|
| fait tourner la base | la démarrer, l'arrêter, la régler | parties 1 et 2 |
| surveille la place | agrandir les fichiers avant qu'ils soient pleins | partie 2 |
| dépanne | trouver qui bloque qui, lire les journaux d'erreurs | partie 2 |
| accélère | comprendre pourquoi une requête est lente | partie 3 |
| ouvre et ferme des accès | créer les comptes, donner et retirer les droits | partie 4 |
| protège | masquer, chiffrer, filtrer | parties 5 et 6 |
| surveille | savoir qui a fait quoi | partie 7 |
| sauvegarde | et surtout, restaure | le cours sur RMAN |

Vous remarquerez que la moitié de ce tableau parle de sécurité. Ce n'est pas un hasard.

### Pourquoi la base intéresse tant les voleurs

Mettez-vous une seconde dans la peau d'un cambrioleur. Vous pouvez fouiller les tiroirs de chaque chambre de l'hôtel, un par un, en espérant tomber sur un portefeuille. Ou bien vous pouvez aller directement au **coffre-fort**, là où tout le monde a déposé ses objets de valeur.

La base de données, c'est le coffre-fort de l'entreprise. Les noms, les adresses, les numéros de carte, les salaires : tout ce qui a de la valeur y est rangé, bien trié, facile à emporter. Une seule requête suffit pour lire six numéros de carte, ou six millions.

Et contrairement à ce qu'on voit au cinéma, celui qui vide le coffre n'est pas toujours un génie masqué à l'autre bout du monde. Regardons les cas les plus ordinaires :

- **le mot de passe trop simple**, que n'importe qui devine en trois essais ;
- **le compte oublié**, celui de quelqu'un qui est parti depuis longtemps ;
- **le droit de trop**, donné « provisoirement » un jour de panique, et jamais retiré ;
- **l'application trop bavarde**, qui laisse passer une question qu'elle n'aurait pas dû poser ;
- **l'erreur humaine**, sans aucune malveillance : on se trompe de base, on oublie une clause `WHERE`, et mille lignes disparaissent.

Vous voyez le point commun ? Aucun de ces problèmes ne demande un outil sophistiqué. Ils demandent de l'**ordre**. Et l'ordre, c'est justement le travail du DBA.

::: remember
La plupart des incidents ne viennent pas d'une attaque brillante, mais d'une négligence ordinaire : un compte oublié, un mot de passe trop simple, un droit de trop. Une base bien tenue est déjà une base à moitié protégée.
:::

### Les trois promesses

Quand les gens du métier parlent de sécurité, ils la résument souvent en trois mots. Gardez-les en tête, ils nous serviront de boussole :

- la **confidentialité** : seuls ceux qui en ont le droit peuvent *lire* une donnée. Karim n'a pas à connaître le salaire de Lucie ;
- l'**intégrité** : seuls ceux qui en ont le droit peuvent *modifier* une donnée. Personne ne doit pouvoir marquer « payée » une facture qui ne l'est pas ;
- la **disponibilité** : la donnée est *là* quand on en a besoin. Une base parfaitement secrète mais arrêtée un samedi de départs en vacances ne rend service à personne.

La troisième est souvent oubliée, et pourtant ! Quand vous ferez de la place sur un disque avant qu'il soit plein, vous ferez de la sécurité sans le savoir.

::: question
Et si deux promesses se contredisent ? Si je chiffre tout et que je perds la clé, par exemple ?
:::

Excellent réflexe. Vous aurez alors une confidentialité parfaite… et une disponibilité nulle. Tout l'art du métier est dans cet équilibre, et nous retrouverons ce cas précis dans la partie 5, au moment de ranger une clé dans un coffre.

### Les noms qu'il faut connaître

Terminons par un peu de vocabulaire, car Oracle a le sien.

- **19c** : c'est la version que nous utiliserons. Le *c* veut dire *cloud*. Oracle a sorti la 19c en 2019, et c'est une version à support long : c'est pourquoi vous la croiserez partout.
- **Enterprise Edition** : l'édition complète, celle de notre laboratoire. Il existe aussi une **Standard Edition**, moins chère, à laquelle il manque certaines fonctions. Quand nous utiliserons une fonction réservée à l'Enterprise Edition ou vendue en supplément, je vous le dirai : l'utiliser sans licence peut coûter très cher à votre employeur.
- **instance** et **base** : deux mots que l'on confond tout le temps, et qui désignent deux choses bien différentes. Ce sera le sujet du chapitre 3.
- **schéma** : l'ensemble des tables et autres objets qui appartiennent à un utilisateur. Les tables de l'hôtel appartiennent à l'utilisateur `HOTEL` : on dit qu'elles sont dans le schéma `HOTEL`.

### En résumé

- Une base de données permet à plusieurs personnes de partager les mêmes données, sans conflit, sans perte et avec des règles.
- Le **DBA** la fait tourner, surveille la place et les performances, ouvre et ferme les accès, protège les données et les sauvegarde.
- La base est le coffre-fort de l'entreprise : tout ce qui a de la valeur y est rangé.
- La plupart des incidents viennent de négligences ordinaires, pas d'attaques de génie.
- La sécurité tient en trois promesses : **confidentialité**, **intégrité**, **disponibilité**.
- Un **schéma** est l'ensemble des objets d'un utilisateur.

Assez parlé ! Au prochain chapitre, nous poussons la porte de l'hôtel.
