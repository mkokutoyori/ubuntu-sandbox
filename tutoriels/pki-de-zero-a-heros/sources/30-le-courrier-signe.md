# Partie 7 : Au-delà du Web {.part}

::: part-intro
Les certificats ne servent pas qu'aux sites. Ils signent des lettres, datent des documents, ouvrent des serveurs, relient des routeurs. Dans cette partie, la même autorité, les mêmes idées, et cinq métiers nouveaux. Vous verrez qu'on ne réapprend presque rien.
:::

## Le courrier signé

Vendredi, un fournisseur appelle : « J'ai bien reçu votre message, le Comté 18 mois passe à 12 euros ! » Personne n'a écrit cela. L'expéditeur était pourtant *ines@combelune.example*.

Le champ « De : » d'un message est comme l'adresse au dos d'une enveloppe : on y écrit ce que l'on veut. TLS n'y change rien. Il protège le **transport**, d'un serveur de courrier à l'autre. Une fois la lettre posée, elle ne prouve plus rien.

Il faut signer la lettre elle-même. Le format s'appelle **CMS** (*Cryptographic Message Syntax*), et son usage dans le courrier, **S/MIME**.

### Deux cartes pour écrire

Un nouveau métier, donc un nouveau profil. Nous en ajoutons deux au règlement de l'émettrice, le second servira au chapitre suivant :

{{step:ch30-profils}}

Dans le premier, `emailProtection` est le métier du courrier. `digitalSignature` sert à signer, et `keyAgreement` à recevoir des messages chiffrés avec une clé à courbe elliptique.

Les demandes portent une **adresse de courrier** dans le SAN. C'est elle, et non le nom, que le logiciel compare avec l'expéditeur.

{{step:ch30-demandes}}

{{step:ch30-emettre}}

::: warning
En vrai, chacun fabrique sa clé sur **son** poste. Ici, pour ne pas multiplier les machines, vous jouez Inès et Blanche sur `PC-ADMIN`. Et avant de signer, le guichet vérifie que la personne lit bien le courrier de cette adresse, en lui envoyant un code par exemple.
:::

### Signer

{{step:ch30-signer}}

Regardez la structure : un message en deux morceaux. D'abord le texte, **lisible par tous**, même par un vieux logiciel qui ne connaît pas S/MIME. Ensuite, la signature, dans une pièce jointe nommée `smime.p7s`. Vous en avez sûrement déjà reçu une, sans savoir quoi en faire.

Le certificat d'Inès et celui de l'émettrice voyagent avec : le destinataire a tout ce qu'il faut pour vérifier, sauf la racine, qu'il doit déjà avoir.

{{step:ch30-verifier}}

`openssl` a extrait le certificat du signataire. C'est à **nous** de comparer son adresse avec celle de l'expéditeur. Un logiciel de courrier le fait tout seul, et affiche un petit sceau.

### Le prix du fournisseur

{{step:ch30-falsifier}}

Un chiffre changé, et la signature tombe.

::: question
Et si le Faussaire enlève simplement la signature ?
:::

Alors le message arrive nu, comme tous les autres. Rien ne crie. Une signature ne protège que des gens habitués à la **voir**, et surpris de ne plus la voir. C'est la vraie difficulté de S/MIME, et elle n'est pas technique.

### Chiffrer

Pour qu'une lettre ne soit lue que de Blanche, il faut **le certificat de Blanche**. On n'écrit pas avec sa propre clé, on ferme avec le cadenas de l'autre. Nous chiffrons ici le message déjà signé :

{{step:ch30-chiffrer}}

L'objet, lui, reste en clair ! C'est un défaut connu du format : ne mettez rien de secret dans l'objet.

{{step:ch30-dechiffrer}}

Blanche ouvre, puis vérifie la signature à l'intérieur. Inès, elle, ne peut plus relire son propre message. Les logiciels de courrier chiffrent donc aussi pour l'expéditeur.

::: info
Chiffrer sans signer est imprudent, et l'on en a eu la preuve en 2018. Des chercheurs ont montré, sous le nom d'**EFAIL**, que l'on pouvait modifier un message chiffré intercepté, sans le lire, pour que le logiciel de la victime le déchiffre *et* en envoie le contenu à l'attaquant, en chargeant une image par exemple. La faiblesse exploitée est celle du chapitre 4 : en `cbc`, personne ne remarque les coups de tournevis. Trois défenses : un logiciel à jour, pas de chargement automatique des images distantes, et un chiffrement qui protège aussi l'intégrité.
:::

::: warning
Une clé de **signature** perdue n'est pas un drame : on en refait une. Une clé de **chiffrement** perdue emporte tous les anciens messages avec elle. Dans une entreprise, on sépare les deux, et l'on garde une copie protégée de la seconde. Jamais de la première : une copie de votre clé de signature, c'est quelqu'un d'autre qui peut signer à votre place.
:::

### Avant de se lancer

S/MIME fonctionne, et peu de gens s'en servent. La raison n'est pas la cryptographie. Pour chiffrer, il faut **d'abord** avoir le certificat du destinataire : dans une entreprise, l'annuaire le fournit, ailleurs on se le procure en recevant une lettre signée. Il faut une carte par personne, sur chaque appareil, téléphone compris. Et l'antivirus du serveur de courrier ne peut plus examiner ce qu'il ne sait pas lire.

Un projet raisonnable commence donc par **signer seulement**, et par les quelques personnes dont la parole vaut de l'argent : la comptable, la présidente, celle qui annonce les prix.

### Signer autre chose que du courrier

CMS signe n'importe quel fichier. La signature peut vivre à côté, on dit qu'elle est **détachée** :

{{step:ch30-detacher}}

La recette est intacte, sa signature est dans un second fichier. Les signatures des documents PDF et celles de beaucoup de logiciels reposent sur ce même format.

Et tiens, il y a une heure dans la signature, `signingTime`. Pratique. Mais qui l'a écrite ? L'ordinateur d'Inès. Elle peut y mettre l'heure qu'elle veut…

::: summary
- TLS protège le transport, **S/MIME** la lettre elle-même.
- Signer : avec **ma** clé. Chiffrer : avec le certificat **du destinataire**.
- Le nom vérifié est l'adresse de courrier, dans le SAN.
- L'objet d'un message chiffré reste lisible.
- On sauvegarde une clé de chiffrement, jamais une clé de signature.
:::
