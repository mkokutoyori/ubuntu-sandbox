## Connaître les personnes : comptes, annuaire et portail

Nos politiques disent « ce qui vient du VLAN des guichets a le droit de… ». C'est mieux que rien, mais ce n'est pas ce que demande la direction. Elle dit : « **Rosalie** a le droit de… ». Et si Rosalie s'assoit au bureau d'un conseiller ? Et si quelqu'un d'autre s'assoit au sien ?

Une adresse IP désigne une machine, pas une personne. Dans ce chapitre, nous allons apprendre au FortiGate à demander : « Qui êtes-vous ? », et à tenir compte de la réponse.

### Les comptes locaux

La façon la plus simple est de créer les comptes sur le pare-feu lui-même. Nous l'avons fait au chapitre 16 pour les télétravailleurs. Un stagiaire arrive lundi ? Un compte, un groupe :

{{step:ch21-local}}

Pour un stagiaire, c'est parfait. Pour deux cents employés, c'est un cauchemar : deux cents mots de passe de plus à retenir, et surtout, le jour où quelqu'un quitte la Caisse, il faut **penser** à supprimer son compte sur chaque pare-feu. On n'y pense jamais.

::: audit
Les comptes locaux d'un pare-feu qui n'appartiennent à aucun employé actuel sont l'un des constats les plus fréquents. Le contrôle est simple : on rapproche `show user local` de la liste du personnel.
:::

### L'annuaire : une seule source de vérité

La Caisse possède déjà la liste de ses employés, avec leurs mots de passe et leurs services : c'est l'**annuaire**. Chez Clairval, comme dans la plupart des entreprises, il s'agit d'**Active Directory**, sur le serveur Windows `SRV-AD`. Autant le lui demander !

On lui parle avec un protocole standard, **LDAP** (*Lightweight Directory Access Protocol*). Un annuaire LDAP est un arbre, et chaque objet y a une adresse complète, son **DN** (*Distinguished Name*). Celle de Rosalie se lit de droite à gauche, comme une adresse postale :

```text
CN=Rosalie Menard,OU=Agence,DC=clairval,DC=lan
   la personne     le service   le domaine clairval.lan
```

Déclarons l'annuaire au FortiGate :

{{step:ch21-ldap}}

Ligne à ligne :

- `server` : l'adresse de l'annuaire ;
- `dn` : la branche où chercher. Ici, la racine du domaine : on cherche partout ;
- `cnid "sAMAccountName"` : l'attribut qui contient l'identifiant de connexion. Rosalie ne tape pas `Rosalie Menard`, elle tape `rosalie.menard`, et c'est dans cet attribut que Windows le range ;
- `type regular` : la façon de procéder. Le FortiGate se présente d'abord avec un **compte de service**, cherche l'utilisateur, puis vérifie son mot de passe ;
- `username` et `password` : ce compte de service.

::: warning
Ce compte de service est enregistré dans la configuration du pare-feu, donc dans toutes ses sauvegardes. Il ne doit servir qu'à **lire** l'annuaire. On voit régulièrement `Administrator` à cet endroit : une sauvegarde de pare-feu égarée, et c'est tout le domaine qui est perdu.
:::

FortiOS propose une commande pour essayer sans déranger personne. Profitons-en : c'est là qu'on règle les problèmes, pas devant le guichet un lundi matin.

{{step:ch21-test-ok}}

Le mot de passe est bon, et l'annuaire a répondu bien plus : la liste des **groupes** de Rosalie. Gardez-la en tête, elle va nous servir dans une minute. Avec un mauvais mot de passe :

{{step:ch21-test-ko}}

::: info
En cas d'échec, la commande ne dit pas *pourquoi*. Il y a quatre suspects : le serveur ne répond pas, le compte de service est refusé, l'utilisateur est introuvable sous le `dn` indiqué, ou son mot de passe est faux. On les élimine dans cet ordre, en commençant par un simple `execute ping`.
:::

### Pas de mots de passe en clair

Il y a un détail gênant. En LDAP simple, sur le port 389, le mot de passe de Rosalie voyage **en clair** entre le pare-feu et l'annuaire. Quiconque écoute le câble le lit. La version chiffrée s'appelle **LDAPS** ; une ligne suffit :

{{step:ch21-ldaps}}

FortiOS nous prévient qu'il a changé le port tout seul : LDAPS utilise le **636**. Et le test passe toujours.

::: warning
Le trafic est maintenant chiffré, mais **avec qui** ? Tant qu'on n'a pas indiqué d'autorité de certification (`set ca-cert`), le FortiGate accepte n'importe quel certificat, y compris celui d'un imposteur. En production, on importe l'autorité qui a signé le certificat de l'annuaire et on la désigne ici. Le contrôle `server-identity-check`, actif par défaut, vérifie alors aussi que le **nom** correspond.
:::

### Des groupes de l'annuaire aux groupes du pare-feu

Le FortiGate sait vérifier un mot de passe. Il reste à lui dire **qui a droit à quoi**. Nous n'allons pas nommer les gens un par un : nous allons nous appuyer sur les groupes que l'annuaire tient déjà à jour, `GG-Guichet` et `GG-Conseil`.

{{step:ch21-groupes}}

Un groupe du pare-feu contient un **serveur** (`member "AD-CLAIRVAL"`) et, dans `config match`, le DN du groupe demandé. Traduction : « est membre de `GRP-Guichet` toute personne que l'annuaire reconnaît **et** range dans `GG-Guichet` ».

::: warning
Oublier le `config match` est une erreur redoutable : le groupe contient alors **tous** les comptes de l'annuaire. Tout fonctionne, personne ne se plaint, et l'agent d'entretien a les droits du guichet.
:::

Appliquons ce groupe à la politique de sortie :

{{step:ch21-politique}}

Une ligne de plus, `set groups "GRP-Guichet"`, et tout change : la politique ne se contente plus d'une adresse, elle exige une identité. (Nous en profitons pour porter à huit heures, soit une journée de travail, la durée au bout de laquelle un poste inactif doit se réidentifier.)

### Le portail captif

Rosalie ouvre son journal habituel :

{{step:ch21-redirection}}

Pas de journal : une **redirection** vers `10.60.10.1:1000`, une page servie par le FortiGate lui-même. Dans un navigateur, Rosalie verrait apparaître un formulaire lui demandant son identifiant. C'est le **portail captif**, le même principe que dans les hôtels et les gares.

Répondons au formulaire. Nous le faisons ici avec `curl`, mais c'est exactement ce que fait le bouton « Continuer ». D'abord avec un mauvais mot de passe :

{{step:ch21-mauvais}}

Puis avec le bon, et dans la foulée, le journal :

{{step:ch21-bon}}

Bienvenue, Rosalie. Le FortiGate a interrogé l'annuaire, puis noté dans un carnet que l'adresse `10.60.10.10` est, pour l'instant, celle de Rosalie. Elle n'aura plus à s'identifier tant qu'elle travaille.

Au tour de Hugo, qui est conseiller :

{{step:ch21-hors-groupe}}

Voilà un cas intéressant. Son mot de passe est bon, le portail l'accueille… et le journal ne s'affiche pas. Hugo est bien **authentifié** (on sait qui il est), mais il n'est pas **autorisé** (il n'est pas dans le bon groupe). Ces deux mots se ressemblent, et toute la sécurité tient dans leur différence. Le carnet du FortiGate montre les deux :

{{step:ch21-liste}}

Chacun avec son adresse, son annuaire et son groupe. Les conseillers ont bien sûr droit au web : ajoutons leur groupe, ainsi que celui des stagiaires.

{{step:ch21-politique-deux}}

{{step:ch21-conseil}}

### Des journaux qui portent un nom

C'est ici que l'auditeur sourit. Au chapitre 9, nos journaux disaient « `192.168.10.10` a visité… ». Voyons ce qu'ils racontent maintenant. D'abord les identifications :

{{step:ch21-journal-auth}}

Un échec, puis des succès, avec le nom, le poste et l'heure. Dix échecs en une minute sur le même nom, et vous tenez une tentative d'intrusion. Et le trafic lui-même ?

{{step:ch21-guichet-encore}}

{{step:ch21-journal-trafic}}

`user="rosalie.menard" group="GRP-Guichet"` : la ligne ne désigne plus une machine, mais une personne.

::: audit
Un journal nominatif est une donnée personnelle. Avant de l'activer, l'entreprise doit informer ses employés, fixer une durée de conservation et limiter le nombre de personnes qui peuvent le lire. L'auditeur vérifie les deux côtés : que la trace existe, **et** qu'elle est protégée.
:::

### Trois questions qu'on me pose souvent

**Le formulaire est en HTTP, donc le mot de passe passe en clair entre le poste et le pare-feu ?** Oui, par défaut. `config user setting`, puis `set auth-secure-http enable`, fait basculer le portail en HTTPS. En production, c'est obligatoire.

**Et RADIUS ?** C'est l'autre grand protocole d'authentification, très utilisé pour le Wi-Fi et les accès des administrateurs. On déclare le serveur avec `config user radius`, on le met dans un groupe exactement comme l'annuaire, et le reste du chapitre ne change pas d'une ligne. La correspondance se fait alors sur un nom de groupe que le serveur renvoie dans sa réponse.

**Les employés ont déjà tapé leur mot de passe en ouvrant Windows. Faut-il vraiment recommencer ?** Non : **FSSO** (*Fortinet Single Sign-On*) lit les ouvertures de session dans l'annuaire et remplit le carnet tout seul. Il demande un agent installé côté Windows, que nous n'avons pas ici ; mais les groupes et les politiques, eux, s'écrivent de la même manière.

### Exercices

1. Un guichetier change de service et rejoint les conseillers. Que faut-il modifier sur le FortiGate ?
2. La commande `diagnose test authserver` réussit, mais le portail laisse l'utilisateur dehors. Où cherchez-vous ?
3. Le voisin de Rosalie s'assoit à son poste pendant sa pause et navigue. Sous quel nom apparaît-il ? Citez deux mesures, dont une qui ne touche pas au pare-feu.

::: summary
- Une adresse IP désigne une machine ; pour connaître la **personne**, il faut une authentification.
- Les **comptes locaux** conviennent aux exceptions ; pour les employés, on interroge l'**annuaire** (LDAP, de préférence **LDAPS**) avec un compte de service en lecture seule.
- Un groupe du pare-feu s'appuie sur un groupe de l'annuaire grâce à `config match` ; sans `match`, il contient **tout le monde**.
- `set groups` dans une politique déclenche le **portail captif**, et les journaux deviennent nominatifs.
- **Authentifié** n'est pas **autorisé** : le mot de passe dit qui vous êtes, le groupe dit ce que vous pouvez faire.
- `diagnose test authserver ldap` et `diagnose firewall auth list` sont les deux outils du dépannage.
:::
