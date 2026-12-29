# Partie 1 : La confiance, avant les certificats {.part}

::: part-intro
On ne comprend pas un certificat en commençant par un certificat. On le comprend en se demandant d'abord comment on fait, dans la vie, pour croire quelqu'un que l'on ne connaît pas. Ensuite viennent trois outils : l'empreinte, la paire de clés, la signature. Et enfin, un faussaire, qui va passer tranquillement au travers des trois.
:::

## Le fromage en caoutchouc

La Fruitière de Combelune est une coopérative de fromagers, quelque part entre un lac et une forêt d'épicéas. Dix-sept fermes, une cave, un maître affineur, et une boutique en ligne qui marche bien. Trop bien, manifestement.

Blanche Perrodin, la présidente, vous a fait venir. Autour de la table, il y a aussi **Inès**, qui a monté la boutique en ligne, et **Anselme**, qui affine depuis trente ans et qui regarde votre ordinateur portable comme on regarde un fromage sous plastique. Sur la table, il y a le morceau de caoutchouc.

— Comment les gens peuvent-ils savoir que c'est bien nous ? demande Blanche.

C'est la question du livre entier. Ne touchons pas tout de suite au clavier, et regardons comment la Fruitière y répond déjà.

### La plaque, le cahier et le tampon

Le jour où une meule est fabriquée, on incruste dans sa croûte une petite **plaque**. Elle porte un numéro, une date, l'identifiant de l'atelier. Elle fait corps avec la meule : pour la décoller, il faut abîmer le fromage.

En même temps, on écrit une ligne dans le **cahier d'affinage** : le numéro, la date, la ferme, qui a contrôlé. Si une meule est mauvaise, on la raye dans le cahier. Elle a beau garder sa plaque, elle ne sera plus vendue.

Enfin, une fois l'an, l'**interprofession** passe. Elle a vérifié que la Fruitière existe, qu'elle respecte le cahier des charges, et c'est elle qui lui donne le droit de poser des plaques. Le crémier de Lille ne connaît pas Anselme. Il connaît l'interprofession.

Relisez ces trois paragraphes : vous venez de lire la description complète d'une PKI. Il ne manque que les noms.

| À la fruitière | Dans une PKI |
| --- | --- |
| la plaque incrustée dans la meule | le **certificat** |
| ce qui rend la meule impossible à échanger | la **clé privée** |
| le numéro de la plaque | le **numéro de série** |
| le cahier d'affinage | le **registre** de l'autorité |
| les meules rayées | la **liste de révocation** |
| la Fruitière, qui pose les plaques | l'**autorité émettrice** |
| l'interprofession, qui donne le droit d'en poser | l'**autorité racine** |
| le crémier, qui sait à quoi ressemble une vraie plaque | le **client**, et son **magasin de confiance** |

Gardez ce tableau dans un coin. Nous y reviendrons à chaque fois que le vocabulaire deviendra trop sec.

### Trois façons de croire quelqu'un

— Moi, dit Anselme, je reconnais mes clients à leur tête. Pas besoin d'informatique.

Il a raison, et c'est la première façon : la **connaissance directe**. Vous connaissez la personne, vous l'avez déjà vue. C'est la meilleure des preuves, et la seule qui ne passe pas à l'échelle : Anselme reconnaît deux cents clients, la boutique en ligne en a quarante mille.

La deuxième est le **secret partagé** : un mot de passe, une phrase convenue. « Dis-moi le code de la cave. » C'est mieux, mais chaque nouveau client demande un nouveau secret, transmis à l'avance, et celui qui le vérifie le connaît aussi. S'il se le fait voler, on peut se faire passer pour vous.

La troisième est le **tiers de confiance**. Je ne vous connais pas, vous ne me connaissez pas, mais nous connaissons tous les deux quelqu'un, et ce quelqu'un vous a donné un papier. La carte d'identité fonctionne ainsi. Le permis de conduire, le diplôme, la plaque du fromage aussi.

::: question
Et si le tiers se trompe, ou s'il est malhonnête ?
:::

Alors tout ce qu'il a signé devient douteux, d'un seul coup. C'est la faiblesse de ce modèle, et ne la perdez jamais de vue : **une PKI ne crée pas la confiance, elle la concentre**. Au lieu de faire confiance à quarante mille inconnus, on fait confiance à un seul organisme, et on le surveille de très près. Le chapitre 40 racontera ce qui se passe quand on l'a mal surveillé.

### Pourquoi l'étiquette ne suffit pas

Le faussaire a copié l'étiquette. Pourquoi est-ce si facile ? Parce qu'une étiquette est **montrée**. Tout ce que l'on montre peut être photographié, puis imprimé.

La plaque résiste mieux, parce qu'elle est liée à la meule. Mais dans le monde numérique, rien n'est incrusté dans rien. Un fichier se copie à l'octet près, un logo aussi, un site entier aussi. Il nous faut donc un objet étrange : quelque chose qui **prouve sans se montrer**. Un secret dont on peut démontrer qu'on le possède, sans jamais le révéler, à quelqu'un que l'on n'a jamais rencontré.

Énoncé comme cela, on dirait une devinette pour enfants. Cet objet existe pourtant : il a été décrit en 1976 par Whitfield Diffie et Martin Hellman, et vous en utilisez des dizaines par jour. C'est la **paire de clés**, et ce sera notre chapitre 4.

### Ce que Combelune veut

Blanche a pris un feutre et noté au tableau :

1. que les clients puissent vérifier qu'ils sont bien sur **notre** boutique ;
2. que les artisans qui livrent la Fruitière entrent dans leur espace **sans mot de passe** à recopier sur un post-it ;
3. que nos serveurs se reconnaissent entre eux ;
4. que l'on puisse **annuler** tout cela le jour où un ordinateur est volé ;
5. et que cela tienne encore debout quand vous serez partis.

Le cinquième point est le plus difficile. Presque toutes les PKI naissent bien, un après-midi, dans l'enthousiasme. Elles meurent deux ans plus tard, un dimanche, parce qu'un certificat a expiré et que personne ne savait qu'il existait.

— Et ça va coûter combien, votre affaire ? demande Anselme.

Un ordinateur que l'on ne branchera jamais, un coffre que vous avez déjà, et un peu de discipline.

— C'est le troisième qui m'inquiète, dit Blanche.

::: summary
- Une **PKI** délivre des papiers d'identité à des machines et à des personnes, tient un registre, et annule ce qui doit l'être.
- Le **certificat** est la plaque, la **clé privée** est ce qui la rend impossible à transplanter, l'**autorité** est celle qui a le droit d'en poser.
- On croit quelqu'un parce qu'on le connaît, parce qu'on partage un secret avec lui, ou parce qu'un **tiers de confiance** s'en porte garant. La PKI industrialise la troisième façon.
- Une PKI ne crée pas la confiance : elle la **concentre**. C'est sa force, et c'est ce qu'il faudra protéger.
:::
