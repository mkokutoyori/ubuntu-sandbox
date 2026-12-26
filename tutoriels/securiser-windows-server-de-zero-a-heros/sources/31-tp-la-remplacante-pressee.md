## TP : la remplaçante pressée

Le domaine tourne, les postes obéissent, les vieux mots de passe sont morts. Il faut donc que quelqu'un vienne tout casser. Vous connaissez la règle : l'énoncé, les indices, la correction, dans cet ordre.

### Le cahier des charges

Vous partez trois jours en formation. Une remplaçante assure l'intérim, pleine de bonne volonté et débordée. Paul n'arrive pas à installer un logiciel, Marie se plaint d'une imprimante, un prestataire réclame un accès « tout de suite ». Elle dépanne tout le monde, vite.

C'est vous qui jouez son rôle. D'abord sur `SRV-DOMAINE` :

{{step:ch31-visite}}

Puis sur `PC-COMPTA` :

{{step:ch31-visite-poste}}

Oubliez tout, revenez de formation. Votre mission :

1. **Les chefs.** Qui est aujourd'hui tout-puissant dans le domaine ? Qui ne devrait pas l'être ?
2. **Les éternels.** Quels comptes ont un mot de passe qui n'expire jamais ? Un compte vous est inconnu : depuis quand existe-t-il ?
3. **Le poste.** Marie dit que « ça marche beaucoup mieux ». Mauvais signe. Que s'est-il passé sur `PC-COMPTA` ?
4. **La cause.** Pourquoi la stratégie `Postes - protections` ne fait-elle plus son travail ?
5. **Réparez** le domaine et le poste, sans empêcher personne de travailler.
6. **Une embauche.** Hugo Perrin arrive lundi à la comptabilité. Préparez son compte.
7. **Le contrôle du matin.** Écrivez un script qui surveille l'annuaire comme celui du chapitre 21 surveille le serveur, et prouvez qu'il voit clair.
8. **La contre-visite.** Marie travaille-t-elle ? Que voit le pirate ?

### Indices

- quatre groupes commandent tout : `Domain Admins`, `Enterprise Admins`, `Schema Admins` et `Administrators` ;
- un groupe peut contenir un groupe : `Get-ADGroupMember -Recursive` va jusqu'aux personnes ;
- `Search-ADAccount` cherche les comptes par leur **état** ;
- `gpresult /r /scope computer` montre les stratégies appliquées, `Get-GPInheritance` montre celles qui **devraient** l'être ;
- `whenCreated` est une propriété que `Get-ADUser` n'affiche que si on la demande ;
- `-ChangePasswordAtLogon` oblige à choisir un nouveau mot de passe à la première ouverture de session.

### Correction

#### 1. Les chefs

{{step:ch31-chefs}}

Le chapitre 28 avait laissé deux personnes dans `Domain Admins`. Elles sont trois : `paul` est devenu maître du cabinet, pour installer **un** logiciel. Et une inconnue, `assistance`, est dans `Enterprise Admins`, le seul groupe plus puissant encore.

La liste `Administrators` les répète tous, puisque les deux autres groupes y sont contenus. Sans `-Recursive`, vous n'y auriez vu que des noms de groupes, tous légitimes. Retenez cette commande : ces quatre groupes se relisent **chaque semaine**, et la liste doit tenir sur les doigts d'une main.

#### 2. Les éternels

{{step:ch31-eternels}}

Paul cumule : tout-puissant, et avec un mot de passe qui n'expirera jamais. Quant à `assistance`, elle est rangée parmi le personnel, elle est active, et sa date de création tombe pendant votre absence. Un compte au nom vague, créé pour un prestataire dont personne n'a noté le nom : `stagiaire` a fait des petits.

#### 3. Le poste

{{step:ch31-poste}}

Trois anomalies :

- `gpresult` ne cite plus que `Postes - LAPS` et la stratégie du domaine : `Postes - protections` a disparu ;
- `ARPEGE\marie` est administratrice de son poste. Le prochain programme qu'elle ouvrira par erreur aura tous les droits ;
- les ports 5353 et 5355 parlent de nouveau.

#### 4. La cause

La GPO n'a pas été supprimée, sinon quelqu'un l'aurait remarqué. Demandons au tiroir ce qui s'applique à lui :

{{step:ch31-heritage}}

`Enabled : False`. Le lien existe toujours, mais il est **débranché**. C'est ce qu'on fait pour tester (« est-ce la stratégie qui bloque l'imprimante ? »), et ce qu'on oublie de défaire. L'écran, d'ailleurs, ne se verrouillait plus non plus après dix minutes. Voilà ce qui « marchait beaucoup mieux ».

#### 5. Réparer

Le domaine d'abord : c'est là que se trouve le danger.

{{step:ch31-reparer}}

`assistance` est désactivée **avant** d'être retirée du groupe : on coupe d'abord l'accès, on range ensuite. Nous la gardons quelques jours, le temps d'identifier le prestataire et de lire ce qu'il a fait.

::: question
Et Paul, avec son logiciel ?
:::

Il l'aura. Le dépanneur passera l'installer, avec le compte `depannage` ou le mot de passe LAPS de la machine. Il y a presque toujours une façon de rendre service sans donner les clés du bâtiment. Et comme Paul a été administrateur du domaine pendant trois jours, on lui demande aussi de changer son mot de passe.

Le poste ensuite :

{{step:ch31-reparer-poste}}

`Postes - protections` est revenue dans la liste, et les deux ports se sont tus. Une dernière précaution, si vous êtes prudent : le compte `krbtgt`. Quelqu'un qui a été administrateur du domaine a pu en copier le secret et fabriquer ses propres bracelets. Dans une vraie enquête, on renouvelle son mot de passe **deux fois**, puisque l'annuaire accepte encore le précédent.

#### 6. Bienvenue, Hugo

{{step:ch31-embauche}}

Deux commandes, et Hugo a son poste, son partage et toutes les règles du cabinet : le groupe lui donne les droits, le tiroir lui donne les réglages. `-ChangePasswordAtLogon $true` fait du mot de passe provisoire un mot de passe jetable : vous ne connaîtrez pas le vrai, et c'est très bien ainsi.

#### 7. Le contrôle du matin

Même recette qu'au chapitre 21 : une photographie du domaine en bonne santé, et un script qui compare.

{{step:ch31-controle}}

Trois lignes, qui doivent rester vides. Chacune correspond à une bêtise de la remplaçante. C'est une bonne méthode, d'ailleurs : après chaque incident, on ajoute au contrôle la ligne qui l'aurait vu.

On le confie à la tâche de 6 heures, et l'on provoque une anomalie :

{{step:ch31-planifier}}

Le lendemain matin :

{{step:ch31-lendemain}}

`Schema Admins : depannage`. Le rapport nomme le groupe et l'intrus. Nous le retirons, et la ligne redevient vide.

::: info
`Schema Admins` devrait d'ailleurs être **vide** en temps normal. On y met quelqu'un le jour où l'on modifie le schéma, comme pour LAPS, et on l'en retire le soir. Si vous avez envie de le faire, n'oubliez pas de refaire la photographie !
:::

#### 8. La contre-visite

Marie, depuis son poste où elle n'est plus administratrice :

{{step:ch31-marie}}

Et l'adversaire, devant le contrôleur :

{{step:ch31-pirate}}

### Bilan de la partie

Où sont passés nos problèmes de machines solitaires ?

| Avant | Maintenant |
|-------|------------|
| un compte par personne **et par machine** | un compte par personne |
| chaque serveur gardait une empreinte du mot de passe | un ticket Kerberos, valable quelques heures |
| les réglages se faisaient à la main, poste par poste | des GPO, maintenues toutes seules |
| `Arpege2020` ouvrait tous les postes | LAPS : une clé par poste, renouvelée |
| un départ oublié laissait un compte actif | `Disable-ADAccount`, une ligne |

En échange, nous avons mis tous nos œufs dans le même panier. Celui qui prend le contrôleur prend tout. C'est pourquoi `SRV-DOMAINE` ne fait qu'un métier, n'ouvre que ses ports, ne reçoit que `adm-domaine`, et se fait surveiller tous les matins. Une entreprise un peu plus grande en installerait un **deuxième**, copie conforme du premier, pour que le cabinet ne s'arrête pas le jour où celui-ci tombera en panne.

Il reste un angle mort. Le contrôleur, le serveur et les postes sont protégés tant qu'ils sont **allumés et debout**. Que se passe-t-il si quelqu'un emporte le disque sous le bras ? C'est la question de la partie suivante.

La fin du laboratoire est enregistrée dans `labs/31-fin-de-la-partie-7.json`.

::: summary
- `Domain Admins`, `Enterprise Admins`, `Schema Admins`, `Administrators` : quatre listes à relire souvent, avec `-Recursive`.
- `Search-ADAccount` trouve les comptes désactivés, verrouillés, ou dont le mot de passe n'expire jamais.
- Une GPO qui « ne marche plus » : `gpresult` d'abord, puis `Get-GPInheritance`. Un lien peut être **débranché** sans être supprimé.
- Un utilisateur n'est pas administrateur de son poste, même pour rendre service.
- On coupe l'accès d'un compte suspect **avant** de le ranger, et on ne le supprime pas tout de suite.
- Une arrivée : un compte dans le bon tiroir, dans le bon groupe, avec un mot de passe provisoire à changer.
- Après chaque incident, on ajoute au **contrôle du matin** la ligne qui l'aurait vu.
:::
