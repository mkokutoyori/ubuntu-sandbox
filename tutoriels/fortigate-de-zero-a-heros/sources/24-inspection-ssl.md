## Lire dans le trafic chiffré : l'inspection SSL

Au chapitre 12, nous avons appris à filtrer le contenu. Il y a pourtant une ombre au tableau, et je vous avais promis d'y revenir. Aujourd'hui, plus de neuf pages web sur dix voyagent en **HTTPS**, donc chiffrées. Que vaut un filtre qui n'inspecte que ce que plus personne n'envoie ?

### La démonstration qui fait mal

Donnons un antivirus à nos agents. Pour l'essayer sans danger, il existe un fichier de test, **EICAR** : une simple ligne de texte, inoffensive, que tous les antivirus du monde ont convenu de reconnaître comme un virus. Le journal en ligne de notre laboratoire en héberge une copie, déguisée en `facture.txt`.

Si vous avez réimporté le laboratoire, le FortiGate a oublié qui est qui : le carnet des identités vit en mémoire, pas dans la configuration. Rosalie s'identifie donc à nouveau :

{{step:ch23-login}}

Créons le profil antivirus et attachons-le à la politique des agents :

{{step:ch23-antivirus}}

Nous passons cette fois la politique en mode **proxy** (chapitre 12) : le FortiGate reçoit la réponse en entier avant de la transmettre : pas un morceau du fichier n'atteint le poste avant le verdict. Premier essai, en HTTP :

{{step:ch23-http-bloque}}

Bravo ! Le virus est arrêté, et Rosalie sait pourquoi. Le même fichier, sur le même site, mais en HTTPS :

{{step:ch23-https-passe}}

Aïe. Le « virus » est arrivé intact sur le poste. Notre antivirus n'est pas en panne : il est **aveugle**. Entre le site et le navigateur, il n'a vu passer que du bruit.

::: remember
Un profil de sécurité ne protège que ce qu'il peut lire. Sur du trafic chiffré, sans inspection SSL, l'antivirus et le filtre de fichiers ne servent à rien.
:::

### Deux niveaux d'inspection

FortiOS propose deux façons de traiter HTTPS :

- **`certificate-inspection`**, que nous utilisons depuis le chapitre 12 : le FortiGate regarde l'**enveloppe**, c'est-à-dire le nom du site demandé et son certificat, présentés en clair au début de la conversation. C'est suffisant pour bloquer un site par son nom, pas pour voir un fichier.
- **`deep-inspection`**, l'inspection en profondeur : le FortiGate **ouvre** l'enveloppe.

Mais si HTTPS est bien conçu, ouvrir l'enveloppe devrait être impossible ! Comment fait-il ?

### L'interprète au milieu

Il ne casse pas le chiffrement : il **s'interpose**. Quand Rosalie demande le journal, le FortiGate se fait passer pour le journal auprès de Rosalie, et pour Rosalie auprès du journal. Il y a désormais deux conversations chiffrées, et entre les deux, dans la mémoire du pare-feu, le texte en clair.

<figure><img src="figures/inspection-ssl.svg" alt="Deux conversations chiffrées, et le contenu en clair entre les deux"/><figcaption>Deux conversations chiffrées, et le contenu en clair entre les deux</figcaption></figure>

Imaginez un interprète entre deux personnes qui ne parlent pas la même langue : chacune croit parler à l'autre, et l'interprète entend tout. Les spécialistes ont un nom pour cela : une attaque de l'**homme du milieu**. C'est bien la même technique ; la différence tient dans l'autorisation.

::: question
Mais le navigateur vérifie le certificat du site ! Il va bien voir que ce n'est pas le vrai ?
:::

Excellente remarque. Souvenez-vous du chapitre 16 : un certificat est une carte d'identité, et ce qui compte, c'est l'**autorité** qui l'a signée. Regardons la carte d'identité actuelle du journal :

{{step:ch23-emetteur-avant}}

Émetteur (*issuer*) : `Autorite Publique de Test`, une autorité que nos postes connaissent. En inspection profonde, le FortiGate fabriquera à la volée un certificat au même nom, signé par **sa propre** autorité. Pour que tout se passe bien, deux conditions :

1. le FortiGate doit faire confiance à l'autorité **du site**, sinon il ne peut pas savoir s'il parle au vrai journal ;
2. le poste doit faire confiance à l'autorité **du FortiGate**, sinon il criera à l'imposture.

### Première condition : le FortiGate reconnaît le vrai site

Sur un vrai boîtier, les autorités publiques sont déjà connues. La nôtre est fictive, il faut l'importer. Nous utilisons le transfert TFTP déjà rencontré au chapitre 16 :

{{step:ch23-tftp-sites}}

{{step:ch23-importer-ca}}

L'autorité est enregistrée sous le nom `CA_Cert_1`.

### Activer l'inspection profonde

Nous créons **notre** profil, plutôt que de modifier ceux d'origine :

{{step:ch23-profil}}

`caname "Fortinet_CA_SSL"` désigne l'autorité du FortiGate qui signera les certificats fabriqués. Rosalie retourne sur son journal :

{{step:ch23-alerte}}

Le poste refuse de continuer : `unable to get local issuer certificate`, « je ne connais pas l'autorité qui a signé ce certificat ». Dans un navigateur, ce serait la fameuse page rouge.

::: warning
Notez bien ce comportement, c'est le but du système : **le poste a détecté qu'on s'interposait**. N'apprenez jamais à vos utilisateurs à cliquer sur « continuer quand même ». Le jour où l'homme du milieu ne sera pas votre pare-feu, ils cliqueront aussi.
:::

### Seconde condition : le poste reconnaît le FortiGate

Il faut installer l'autorité du FortiGate sur les postes. Préparons `PC-GUICHET` à recevoir un fichier :

{{step:ch23-tftp-guichet}}

Exportons le certificat de l'autorité. Seulement le certificat, jamais la clé privée :

{{step:ch23-exporter}}

Et installons-le dans le magasin de confiance du poste :

{{step:ch23-installer}}

::: info
Sur un parc Windows, personne ne passe de poste en poste : une **stratégie de groupe** distribue ce certificat à toutes les machines du domaine en une fois.
:::

Nouvel essai :

{{step:ch23-emetteur-apres}}

Plus d'alerte. Mais lisez la ligne `issuer` : le journal est maintenant signé `FortiGate CA`. C'est la **signature visible** d'une inspection SSL. Retenez l'astuce : pour savoir si votre propre navigation est inspectée, il suffit d'afficher le certificat d'un site connu.

Et notre virus ?

{{step:ch23-https-bloque}}

Arrêté, en HTTPS. Les journaux le confirment :

{{step:ch23-journal}}

Deux lignes pour le même virus : la première fois en `service="HTTP"`, la seconde en `service="HTTPS"`, avec le poste, le site, le profil et le verdict.

### La ligne rouge : ce qu'on ne déchiffre pas

Nous avons maintenant un pouvoir considérable. Regardez ce que voit le FortiGate quand Rosalie consulte, à sa pause, son compte personnel :

{{step:ch23-banque-avant}}

`issuer: … FortiGate CA`. Son mot de passe bancaire, son solde, ses virements sont passés **en clair** dans la mémoire de notre pare-feu. Nous n'avons aucune raison de voir cela, et dans la plupart des pays, aucun droit.

On exclut donc certaines destinations du déchiffrement :

{{step:ch23-exemption}}

{{step:ch23-banque-apres}}

L'émetteur est redevenu l'autorité d'origine : la conversation avec la banque traverse le pare-feu sans être ouverte. Vérifions, comme toujours, que nous n'avons pas tout désactivé au passage :

{{step:ch23-temoin}}

Le journal, lui, est toujours inspecté.

Sur un vrai boîtier, l'exemption se fait plutôt par **catégorie** FortiGuard, sans avoir à lister toutes les banques du monde. Les familles à exclure presque partout sont la banque et la santé. On y ajoute les applications qui embarquent leur propre certificat et refusent tout autre (mises à jour de systèmes, certaines applications mobiles) : le déchiffrement les casse, tout simplement.

::: audit
L'inspection SSL se contrôle sur cinq points :

1. une **décision écrite** de la direction, et l'information des employés ;
2. une **liste d'exemptions** comprenant au moins banque et santé ;
3. la **clé privée** de l'autorité : qui y a accès ? Qui la possède peut se faire passer pour n'importe quel site auprès de tous les postes de l'entreprise ;
4. le sort des certificats **invalides** : un site dont le certificat est périmé ou inconnu doit rester signalé à l'utilisateur, sinon l'inspection *affaiblit* la sécurité ;
5. les **journaux** : le contenu déchiffré ne doit pas s'y retrouver.
:::

### Exercices

1. Un utilisateur vous appelle : depuis ce matin, tous les sites lui affichent une alerte de certificat, sauf celui de sa banque. Que s'est-il passé ?
2. Pourquoi n'exporte-t-on jamais la clé privée de `Fortinet_CA_SSL` pour « faciliter » l'installation sur les postes ?
3. L'inspection est active, mais la borne des visiteurs télécharge toujours `facture.txt` en HTTPS. Pourquoi ? Faut-il y remédier de la même façon ?

::: summary
- Sans inspection SSL, les profils de contenu sont **aveugles** au trafic HTTPS.
- `certificate-inspection` lit le nom du site ; `deep-inspection` **s'interpose** et lit le contenu.
- L'inspection profonde exige que le FortiGate connaisse l'autorité des sites, **et** que les postes connaissent celle du FortiGate.
- L'émetteur du certificat (*issuer*) révèle une inspection en cours.
- On **exempte** la banque, la santé et ce que la loi protège ; on écrit la décision et on informe les employés.
:::
