## Les VDOM : plusieurs pare-feu en un

La filiale d'assurance de la banque, trois personnes, s'installe au rez-de-chaussée du siège. Elle a son propre directeur, son propre prestataire informatique, et une exigence : « Nos règles ne regardent que nous. » De son côté, la banque ne veut pas que le prestataire de la filiale puisse lire, et encore moins modifier, les siennes.

Acheter un second pare-feu ? Pour trois personnes, ce serait cher. FortiOS propose mieux : découper le boîtier en plusieurs pare-feu indépendants, les **domaines virtuels**, ou **VDOM** (*Virtual Domains*).

### Ce qui se partage, ce qui se sépare

Imaginez un immeuble. Le bâtiment, l'électricité et le toit sont communs ; mais chaque appartement a sa porte, sa clé, ses meubles et ses habitudes.

| Commun à tout le boîtier (`config global`) | Propre à chaque VDOM (`config vdom`) |
|--------------------------------------------|--------------------------------------|
| le nom, l'heure, la version de FortiOS | les politiques et les objets |
| les interfaces (à qui on les attribue) | la table de routage |
| les comptes d'administration | les sessions et le NAT |
| la supervision, la haute disponibilité | les utilisateurs, les VPN, les journaux |

Il y a toujours au moins un VDOM : `root`. Vous l'utilisez depuis le chapitre 2 sans le savoir !

### Découper

{{step:ch29-activer}}

::: warning
Sur un vrai boîtier, cette commande vous **déconnecte** : reconnectez-vous, et rien n'a disparu, toute votre configuration se trouve dans `root`. Ce qui change, c'est la façon d'entrer. Désormais il faut dire **où** l'on travaille : `config global`, ou `config vdom` puis `edit <nom>`. Une commande tapée au mauvais endroit est l'erreur numéro un des débutants avec les VDOM.
:::

Créons celui de la filiale. Comme partout dans FortiOS, éditer ce qui n'existe pas le crée :

{{step:ch29-creer}}

::: error
Attention aux fautes de frappe ! `edit FILIALLE` ne vous répondra pas « inconnu » : il créera un second VDOM, vide, et vous chercherez longtemps pourquoi vos règles ont disparu. La ligne `new entry … added` est votre seul avertissement.
:::

Puis attribuons-lui une interface. C'est un réglage **global**, car les interfaces appartiennent à l'immeuble :

{{step:ch29-ports}}

{{step:ch29-sans-politique}}

Le poste de la filiale joint sa passerelle, et c'est tout. Le nouveau VDOM est un pare-feu neuf : aucune route, aucune politique, donc aucun trafic.

### Relier deux VDOM

Seul `root` a des liens vers les opérateurs. Il faut donc un câble entre les deux pare-feu. Un câble… virtuel, évidemment, qu'on appelle un **vdom-link** :

{{step:ch29-lien}}

Créer le lien `VL-FIL` fait apparaître **deux** interfaces, `VL-FIL0` et `VL-FIL1` : les deux bouts du câble. On en donne un à chaque VDOM, avec un petit réseau `/30` entre les deux, comme avec un opérateur.

À partir de là, oubliez que tout se passe dans un seul boîtier. Raisonnez comme avec deux pare-feu posés l'un à côté de l'autre. Celui de la filiale a besoin d'une route par défaut et d'une politique de sortie :

{{step:ch29-filiale}}

Et celui du siège a besoin d'une route **de retour** vers la filiale, et d'une politique qui laisse passer ce trafic vers Internet :

{{step:ch29-racine}}

::: question
Deux politiques pour un seul paquet ?
:::

Oui ! Le paquet traverse deux pare-feu, il est contrôlé deux fois. La filiale décide ce que ses employés ont le droit de faire ; la banque décide ce que la filiale a le droit de faire. Chacun est maître chez soi.

{{step:ch29-sortie}}

La filiale a Internet, mais ne joint pas le poste du siège : aucune politique de `root` ne le permet.

### Se déplacer sans se perdre

Pour une vérification rapide, inutile d'entrer et de sortir. `sudo` exécute une commande dans le domaine de votre choix :

{{step:ch29-routes}}

Deux tables de routage indépendantes. Deux VDOM pourraient même utiliser les **mêmes** adresses sans se gêner : c'est ainsi qu'un hébergeur loge vingt clients qui ont tous choisi `192.168.1.0/24`.

Les journaux aussi sont séparés, et chaque ligne porte le nom de son domaine (`vd="FILIALE"`) :

{{step:ch29-journaux}}

### Mettre des limites

Un immeuble où un locataire peut vider la citerne n'est pas bien géré. Si un poste de la filiale est infecté et ouvre des milliers de connexions, c'est tout le boîtier qui en souffre, banque comprise. On fixe donc des **quotas** :

{{step:ch29-limites}}

200 sessions et 20 politiques au maximum : bien assez pour trois personnes, et trop peu pour étouffer le voisin.

### Déléguer l'administration

Reste le prestataire de la filiale. Son compte ne sera valable que dans **son** VDOM :

{{step:ch29-administrateur}}

Voyons ce qu'il voit, depuis le réseau de la filiale :

{{step:ch29-delegation}}

Une seule politique, la sienne. Celles du siège n'existent pas à ses yeux.

::: audit
Un VDOM est une **séparation des responsabilités** qui se vérifie. Trois preuves : la liste des comptes et leur VDOM (`show system admin`), l'attribution des interfaces (`show system interface`), et surtout un **test** : se connecter avec le compte délégué et constater ce qu'il ne voit pas. Attention au profil `super_admin` : il ignore les VDOM et voit tout.
:::

### Supprimer un VDOM

Et si la filiale déménage ?

{{step:ch29-suppression}}

FortiOS refuse : des éléments s'en servent encore. Il faut d'abord défaire ce que nous avons fait, dans l'ordre inverse : le compte, les interfaces et le lien virtuel. C'est agaçant, et c'est très bien ainsi : on ne supprime pas un pare-feu par distraction.

À ce stade, le laboratoire est dans l'état du point de contrôle `23-siege-vdom.json`.

### Exercices

1. Vous tapez `show firewall policy` juste après vous être connecté, et le FortiGate ne montre rien de ce que vous attendiez. Pourquoi ?
2. La filiale doit consulter un serveur du siège, `10.70.10.30`, en HTTPS. Combien de politiques faut-il écrire, et où ?
3. Un VDOM par VLAN vous paraît-il une bonne idée ? Comparez avec les zones du chapitre 21.

::: summary
- Un **VDOM** est un pare-feu complet dans le pare-feu : ses politiques, ses routes, ses sessions, ses journaux.
- `config global` pour ce qui est commun, `config vdom` puis `edit <nom>` pour le reste ; `sudo <vdom> <commande>` pour un coup d'œil.
- Deux VDOM se relient par un **vdom-link** : il faut une route et une politique **de chaque côté**.
- `vdom-property` fixe des quotas pour qu'un domaine n'épuise pas les ressources des autres.
- Un administrateur peut être limité à un VDOM ; seul un `super_admin` voit tout.
:::
