## TP : un certificat pour les artisans

À vous. Inès ouvre un espace en ligne pour les artisans qui livrent la Fruitière : `artisans.combelune.example`, sur `SRV-WEB`, à côté de la boutique.

### L'énoncé

1. Sur `SRV-WEB`, dans `/root/tls`, fabriquez une clé et une demande pour `artisans.combelune.example`. N'oubliez pas où l'on met le nom.
2. Faites-la passer au guichet, lisez-la, signez-la avec le bon profil.
3. Vérifiez le certificat **comme un client le ferait** : la chaîne, le nom, et le métier.
4. Préparez pour chacun des deux sites, la boutique et l'espace des artisans, un fichier unique qui contient **tout ce qu'un serveur doit présenter**.
5. Rapportez ces fichiers sur `SRV-WEB`, et prouvez que chaque certificat va avec sa clé.
6. Combien de certificats valides votre autorité a-t-elle émis ? Y en a-t-il un de trop ?

Si vous vous êtes perdu en route, importez `labs/16-confiance.json`, et repartez de là.

::: question
« Tout ce qu'un serveur doit présenter » : la racine aussi ?
:::

Bonne question. Réfléchissez-y : à quoi servirait-elle ? Le client l'a déjà, ou bien il ne la croira pas parce que vous la lui tendez. Un faussaire aussi peut tendre une racine. Le serveur présente donc **son certificat, puis l'émettrice**, et s'arrête là. Dans cet ordre, le sien d'abord.

Fermez le livre, et cherchez. Le corrigé est juste en dessous, il ne s'en ira pas.

### Le corrigé

**La demande**, sur `SRV-WEB` :

{{step:ch17-demande}}

Le nom est dans le `CN` pour les humains, et surtout dans `subjectAltName` pour les machines.

**Le trajet**, depuis `PC-ADMIN` :

{{step:ch17-porter}}

**Le guichet**, sur `SRV-AC` :

{{step:ch17-signer}}

La commande de vérification contient les trois questions d'un coup : `-untrusted` pour la chaîne, `-verify_hostname` pour le nom, `-purpose sslserver` pour le métier. Un `openssl verify` sans les deux dernières répond `OK` à un certificat parfaitement inutilisable.

Les deux `cat` fabriquent les fichiers à présenter, titulaire d'abord, émettrice ensuite.

**Le retour** :

{{step:ch17-livrer}}

(Nous avons aussi emporté `boutique.crt` tout seul, sans sa chaîne. C'est exprès. Le prochain chapitre a besoin d'une bêtise à faire.)

**La preuve**, sur `SRV-WEB` :

{{step:ch17-paire}}

Les empreintes vont deux par deux, et chaque fichier contient deux certificats.

**Le bilan**, au guichet :

{{step:ch17-bilan}}

Trois certificats valides. Et oui, il y en a un de trop : *Petit chef* est toujours là, avec son `CA:FALSE` et ses ambitions déçues. Il est inoffensif, mais il n'a rien à faire dans le registre. Vous le recroiserez.

### Le tableau d'ensemble

Prenez du recul. Vous avez construit :

- une racine hors ligne, avec un procès-verbal ;
- une émettrice en ligne, avec un règlement et un registre ;
- une vitrine qui publie certificats et listes ;
- cinq machines qui font confiance à l'ensemble ;
- deux certificats de serveur prêts à servir.

C'est une PKI complète. Beaucoup d'entreprises en ont une moins bonne. Il est temps de la mettre au travail.

::: summary
- Un serveur présente **son certificat, puis l'intermédiaire**. Jamais la racine, jamais dans l'autre ordre.
- Une vérification sérieuse pose trois questions : la chaîne (`-untrusted`), le nom (`-verify_hostname`), le métier (`-purpose`).
- Avant de livrer, on vérifie que le certificat et la clé vont ensemble.
:::
