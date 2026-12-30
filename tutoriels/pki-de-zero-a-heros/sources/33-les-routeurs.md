## Les routeurs du chalet

Le chalet d'alpage est relié à Internet par `R-ALPAGE`. La responsable veut que sa balance parle au siège, comme si elle était dans le bureau d'à côté. Il faut un **VPN** : un tunnel chiffré entre les deux routeurs.

La façon habituelle consiste à écrire le même mot de passe des deux côtés. Cela marche. Avec deux routeurs. Avec vingt, on se retrouve avec le même secret dans vingt armoires, et personne n'ose le changer. Avec des certificats, chaque routeur a **sa** clé, et l'on en exclut un sans toucher aux dix-neuf autres.

::: info
Les détails d'IPsec ont leur propre livre dans cette collection. Ici, nous regardons le côté certificats, et nous recopions le reste.
:::

### Un profil de plus

Pour nos routeurs, des Cisco, gardons les clés RSA que l'on rencontre partout. Pas de problème : l'émettrice a une clé à courbe elliptique, mais elle peut signer n'importe quelle clé publique. Un profil pour eux, et le certificat que nous allons leur confier :

{{step:ch33-profil}}

Notez l'empreinte SHA-1 sur un papier. Cisco l'affiche encore, à côté de MD5. Ce sont de vieilles empreintes, cassées pour qui veut fabriquer *deux* documents jumeaux, mais acceptables pour recopier et comparer celle-ci à la main.

### Le point de confiance

Chez Cisco, tout ce qui concerne une autorité se range dans un **trustpoint**, un point de confiance :

{{step:ch33-point}}

- `enrollment terminal` : on échangera par copier-coller ;
- `subject-name` et `fqdn` : le nom, et le SAN ;
- `rsakeypair` : la clé à utiliser ;
- `revocation-check crl` : vérifier la liste. C'est écrit, et nous allons voir si c'est vrai.

::: info
Un Cisco sait aussi fabriquer une clé à courbe elliptique : `crypto key generate ec keysize 256 label VPN-EC`, puis `eckeypair VPN-EC` à la place de `rsakeypair`. Le reste du chapitre ne change pas, sauf dans le profil du tunnel : `ecdsa-sig` remplace `rsa-sig`.
:::

### L'ancre d'abord

{{step:ch33-authentifier}}

Voilà LA question. Le routeur a reçu un certificat par un chemin quelconque, et demande à un être humain : « est-ce bien votre autorité ? » Sortez le papier, comparez, **puis** répondez.

::: remember
Tapée sans regarder, cette réponse annule tout le reste. Celui qui aurait glissé sa propre autorité à cet endroit pourrait signer un faux siège. Sur un vrai réseau, on peut aussi écrire l'empreinte attendue d'avance dans la configuration, avec la commande `fingerprint` : le routeur compare tout seul.
:::

Remarquez l'ancre choisie : c'est l'**émettrice**, pas la racine. Pour Cisco, un certificat déjà accepté suffit, et l'on ne remonte pas plus haut. C'est l'autre habitude dont parlait le chapitre 27.

### La demande

{{step:ch33-demander}}

Quatre questions avant de vous donner la demande :

- le **numéro de série** du routeur et son **adresse IP** dans le nom ? Non, sauf si votre autorité l'exige : une adresse finit toujours par changer ;
- **afficher** la demande à l'écran ? Oui, c'est elle que l'on copie ;
- la **réafficher** ? Non, une fois suffit.

La clé privée, elle, reste dans le routeur : la demande ne la contient pas. On signe au guichet :

{{step:ch33-signer}}

{{step:ch33-importer}}

{{step:ch33-voir}}

### Le même travail au siège

Mêmes commandes, un autre nom :

{{step:ch33-point-siege}}

{{step:ch33-authentifier-siege}}

{{step:ch33-demander-siege}}

{{step:ch33-signer-siege}}

{{step:ch33-importer-siege}}

Pour deux routeurs, le copier-coller passe. Pour deux cents, il existe **SCEP**, un protocole où le routeur envoie sa demande lui-même par HTTP, et revient chercher la réponse : on remplace `enrollment terminal` par `enrollment url`. Pratique, mais l'autorité doit alors décider si elle accepte les yeux fermés. On s'en sort avec un mot de passe à usage unique dans la demande. Son successeur plus sûr s'appelle **EST**.

### Le tunnel

{{step:ch33-tunnel}}

{{step:ch33-tunnel-siege}}

Trois lignes nous intéressent d'abord : `authentication remote rsa-sig`, `authentication local rsa-sig` et `pki trustpoint COMBELUNE`. « Je me présente avec mon certificat, et j'exige le tien. » C'est du mTLS, sans TLS.

Une quatrième mérite un arrêt : `match certificate EN-FACE`. Elle renvoie au petit filtre écrit juste au-dessus, une **certificate map** : « le nom du certificat doit contenir `cn=r-combelune.combelune.example` ». Sans elle, *tout* certificat signé par notre émettrice ouvrirait le tunnel, y compris celui du courrier d'Inès. L'autorité dit **qui** se présente ; c'est à vous de dire **qui** peut entrer.

{{step:ch33-ping}}

{{step:ch33-session}}

`Auth sign: RSA, Auth verify: RSA` : chacun a prouvé qu'il a sa clé. Et les compteurs montrent que les paquets sont bien passés dans le tunnel, chiffrés.

Le routeur vérifie-t-il la liste, comme promis ?

{{step:ch33-listes}}

Il l'a téléchargée tout seul, à l'adresse écrite dans le certificat. Bien.

### Le chalet est cambriolé

Fin de saison. Le routeur du chalet a disparu de son armoire. Vous connaissez la chanson :

{{step:ch33-revoquer}}

Cette fois, le routeur vérifie les révocations depuis le premier jour. On coupe la session en cours, et l'on essaie :

{{step:ch33-encore-la}}

{{step:ch33-ping-encore}}

::: question
Encore ! Mais qu'est-ce qui ne va pas, maintenant ?
:::

Relisez la liste affichée plus haut : `NextUpdate`, dans sept jours. Le routeur a une liste valable en mémoire, il ne va pas en chercher une autre. Il a raison : c'est exactement ce que nous lui avons écrit. **La date de péremption de votre CRL est aussi le délai pendant lequel vos clients ont le droit de ne rien savoir.**

On peut lui demander de se dépêcher :

{{step:ch33-rafraichir}}

{{step:ch33-ping-refuse}}

{{step:ch33-journal}}

Dehors, et le journal dit pourquoi.

Deux réglages découlent de cette histoire. D'abord, une liste plus courte pour ce qui compte : un ou deux jours au lieu de sept. Ensuite, une ligne dans la fiche « incident » : *penser aux caches*.

::: question
À vous de jouer. Le chalet reçoit un routeur neuf. Quelles étapes de ce chapitre faut-il refaire, et lesquelles non ?
:::

Toutes celles de `R-ALPAGE`, avec une **nouvelle** clé. Aucune au siège. C'est toute la différence avec un mot de passe partagé.

::: summary
- Un **trustpoint** réunit une autorité, une clé, un nom et une règle de révocation.
- `authenticate` pose la question qui fonde tout : comparez l'empreinte avant de répondre.
- `enroll` produit la demande, `import` range la réponse. SCEP et EST automatisent l'échange.
- « Signé par mon autorité » ne suffit pas pour entrer : une **certificate map** exige aussi le bon nom.
- Un client garde une CRL jusqu'à `NextUpdate`. C'est votre vrai délai de révocation.
:::
