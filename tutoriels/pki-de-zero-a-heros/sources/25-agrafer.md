## Agrafer la réponse

OCSP a deux défauts : le client doit déranger l'autorité, et l'autorité sait qui il visite. On peut supprimer les deux d'un coup, avec une idée toute bête.

Au restaurant, vous ne téléphonez pas aux services d'hygiène avant de commander. Le restaurateur affiche le dernier contrôle, daté et signé, à côté de la porte. C'est **lui** qui l'a demandé.

Voilà l'**agrafage OCSP**, *OCSP stapling*. Le serveur interroge le répondeur, garde la réponse, et la joint à la poignée de main. Il ne peut pas tricher : la réponse est signée par le répondeur, pas par lui. Et elle est datée : il ne peut pas non plus garder éternellement celle du temps où tout allait bien.

### Avant

`curl` a une option qui **exige** une réponse agrafée :

{{step:ch25-avant}}

### Trois lignes

{{step:ch25-agrafer}}

- `ssl_stapling on` : demande, et agrafe ;
- `ssl_stapling_verify on` : vérifie la réponse avant de la distribuer ;
- `ssl_trusted_certificate` : la chaîne qui sert à cette vérification.

Nginx trouve l'adresse du répondeur dans le certificat de la boutique. Bien sûr, il faut qu'il puisse **sortir** pour l'atteindre. Un serveur derrière un pare-feu qui interdit toute connexion sortante n'agrafera jamais rien, et ne s'en plaindra que dans son journal d'erreurs.

### Après

{{step:ch25-apres}}

Le client n'a parlé qu'à la boutique. Une seule connexion, une preuve fraîche, et l'autorité ignore tout de la visite.

::: info
Sur un vrai Nginx, le tout premier visiteur après un redémarrage peut ne rien recevoir : la question part à ce moment-là, et la réponse sert aux suivants. Si votre premier essai échoue, recommencez avant de tout démonter. Le simulateur, lui, attend la réponse.
:::

### Que contient l'agrafe ?

Exactement la réponse du chapitre 24 : le numéro de série, l'état, l'heure, et la signature du répondeur. Regardez-la avec `openssl s_client … -status`. Le client y vérifie quatre choses : la signature remonte à la bonne autorité, le numéro est celui du certificat qu'il vient de recevoir, l'état est `good`, et l'heure du jour tombe entre `This Update` et `Next Update`.

La dernière est celle que l'on oublie. Si le répondeur se tait pendant plusieurs jours, le serveur continue de tendre une agrafe qui vieillit, puis plus d'agrafe du tout. Surveillez donc l'agrafe **depuis l'extérieur**, comme le reste.

### L'agrafe obligatoire

::: question
Un voleur qui a la clé installe son propre serveur. Il n'agrafera rien du tout, et le client continuera !
:::

Exact. L'agrafe est facultative, donc son absence ne prouve rien. On peut la rendre obligatoire en l'écrivant **dans le certificat**, avec l'extension `tlsfeature = status_request`, surnommée *must-staple*. Elle dit : « si je me présente sans agrafe, refusez-moi. »

Sur le papier, c'est parfait. En pratique, peu de navigateurs l'ont adoptée, et une panne un peu longue du répondeur coupe le site. Let's Encrypt a cessé de l'accepter en 2025, en même temps qu'elle préparait la fin d'OCSP. À connaître, mais à ne pas prendre pour base d'un projet neuf.

### L'autre idée : mourir jeune

Toutes ces machines servent à une seule chose : reprendre un certificat avant sa fin. Et si la fin était toujours proche ?

Un certificat qui ne vit que six jours n'a presque pas besoin d'être révoqué. Le temps de découvrir le vol, il est mort. C'est le certificat **de courte durée**. Les règles des autorités publiques lui ont donné un statut : depuis le 15 mars 2026, un certificat valable sept jours au plus est dispensé de CRL et d'OCSP, et l'autorité n'est plus obligée de le révoquer.

Le prix ? On ne renouvelle plus à la main. Celui qui choisit cette voie doit avoir une automatisation à toute épreuve. Ce sera le chapitre 36.

### Que choisir ?

| Situation | Un choix raisonnable |
| --- | --- |
| Site public | la CRL de votre autorité, des certificats courts, le renouvellement automatique |
| Services internes entre machines | certificats courts, ou CRL téléchargée par chaque service |
| Cartes de personnes (mTLS, VPN) | CRL ou OCSP vérifiée par le **serveur**, en *hard-fail* |
| Autorités intermédiaires | CRL de la racine, toujours |

Regardez la troisième ligne. Pour les sites, c'est le client qui vérifie, et vous ne le maîtrisez pas. Pour les cartes, c'est **votre** serveur. Là, vous n'avez aucune excuse, et… au fait, l'avons-nous fait, au chapitre 21 ?

::: summary
- L'agrafage : le serveur présente lui-même la preuve, signée et datée par le répondeur. Plus rapide, et plus discret.
- Nginx : `ssl_stapling`, `ssl_stapling_verify`, `ssl_trusted_certificate`, et un accès sortant vers le répondeur.
- Une agrafe facultative n'arrête pas un voleur ; *must-staple* devait y remédier, et n'a pas pris.
- La révocation la plus fiable est un certificat qui expire vite.
:::
