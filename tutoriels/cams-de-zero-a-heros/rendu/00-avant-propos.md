# Avant-propos {.frontmatter}

Lundi, huit heures quarante. L'agence de Port-Sable vient d'ouvrir. Un homme en polo bleu pose un sac de sport sur le comptoir : 9 400 euros, en billets de vingt. C'est la recette du week-end de sa station de lavage, *Lagon Bleu*. La guichetière compte, tamponne, sourit. Il revient mercredi avec 9 700 euros. Puis vendredi avec 9 600.

Il a plu toute la semaine.

Personne ne lave sa voiture sous la pluie. Quelqu'un, quelque part, aurait dû s'en étonner. Mais qui ? Et ensuite, que fait-on ? On bloque le compte ? On appelle la police ? On pose la question au client, tout simplement ?

(Surtout pas. Vous saurez bientôt pourquoi : c'est même un délit dans beaucoup de pays.)

**Ce cours a deux objectifs : faire de vous la personne qui s'étonne au bon moment et qui sait quoi faire ensuite, puis vous faire réussir l'examen CAMS.**

### CAMS, qu'est-ce que c'est ?

*Certified Anti-Money Laundering Specialist* : spécialiste certifié de la lutte contre le blanchiment. Le titre est délivré par **ACAMS**, une association internationale de professionnels. Il est demandé dans les banques, les assurances, les sociétés de paiement, les plateformes de crypto-actifs, les cabinets de conseil, et chez les autorités elles-mêmes.

### À qui s'adresse ce cours ?

À vous, si vous partez de zéro. Je suppose que vous savez vous servir d'un ordinateur, et je serais ravi que vous sachiez programmer un peu : la quatrième partie de l'examen parle de données, de filtrage et d'algorithmes, et vous y serez chez vous. En revanche, je **ne** suppose **pas** que vous connaissiez la banque, le droit, ni la finance. Un virement correspondant, une lettre de crédit, un trust : tout sera expliqué au moment où nous en aurons besoin.

::: question
Je suis informaticien. Pourquoi irais-je faire de la lutte contre le blanchiment ?
:::

Parce que le métier vous attend. Une banque surveille des millions d'opérations par jour. Aucun humain ne les lit : ce sont des règles, des modèles et des rapprochements de noms qui trient. Quand ils sont mal réglés, les conséquences se chiffrent en milliards. Il manque des gens capables de comprendre à la fois le criminel, la loi **et** la requête SQL.

### La Banque Tamarin

Nous n'allons pas réciter des recommandations : nous allons les faire travailler. Vous rejoignez la direction de la conformité de la **Banque Tamarin**, une banque qui n'existe que dans ces pages : un siège, vingt-quatre agences, une filiale de paiement par téléphone, une petite banque privée. Voici vos collègues :

| Personnage | Fonction | Son trait de caractère |
|------------|----------|------------------------|
| Clémence Aubry | responsable de la conformité et déclarante | finit toujours par demander « et d'où vient l'argent ? » |
| Samir Kessler | enquêteur, ancien policier | ne croit pas aux coïncidences, note tout |
| Lucas Merle | votre voisin de bureau | enthousiaste, et parfois trop rapide |
| Odile Fontan | directrice de l'agence de Port-Sable | connaît tous ses clients par leur prénom |
| Victor Lanier | banquier privé | « c'est un excellent client » |
| Naïma Ferrand | directrice des systèmes d'information | déteste les données sales |
| Irène Valmont | responsable de l'audit interne | répond par une question |
| Solange Prévost | présidente du comité des risques du Conseil | lit tout, même les annexes |
| Adrien Castel | directeur général | pressé, optimiste, et sincère |

Si vous avez lu mes cours sur le CIA ou le FRM, vous en connaissez déjà quelques-uns. Sinon, vous n'avez rien manqué d'indispensable.

Et puis il y a la station *Lagon Bleu*. Son dossier vous suivra tout le long du livre. Il commence par un sac de sport ; vous verrez jusqu'où il va.

### Le plan

Le programme de l'examen compte quatre domaines. Ce cours les suit dans l'ordre :

1. **Premiers pas.** L'examen, et l'argent sale expliqué simplement.
2. **Domaine A : les risques et les méthodes** (30 %). Comment les criminels s'y prennent, secteur par secteur.
3. **Domaine B : le cadre mondial** (20 %). Qui écrit les règles, qui les applique, qui punit.
4. **Domaine C : construire un programme** (30 %). Connaître ses clients, enquêter, déclarer, être contrôlé.
5. **Domaine D : les outils** (20 %). Données, filtrage, surveillance, graphes, intelligence artificielle. Avec du code Python qui tourne vraiment.
6. **Le grand jour.** Cinq affaires réelles, une méthode, et deux examens blancs de 120 questions.

::: info
Les lettres A, B, C et D sont de moi, pour repérer facilement les questions. L'examen parle de quatre domaines, sans lettre.
:::

Vous croiserez ces encadrés :

::: info
Une information complémentaire, un détail intéressant, une précision.
:::

::: warning
Attention, piège ! C'est souvent là que se perdent les points.
:::

::: question
Une question que vous êtes sans doute en train de vous poser.
:::

::: error
Une réponse fausse, mais séduisante.
:::

::: remember
À retenir absolument. Relisez ces encadrés la veille de l'examen.
:::

### Pourquoi des questions en anglais ?

Les explications sont en français. Les questions, elles, sont en **anglais**, corrigées en français. L'essentiel du vocabulaire du métier est anglais, y compris dans les banques françaises : on dit *structuring*, *tipping off*, *SAR*. Autant s'y faire dès le premier chapitre. ACAMS propose l'examen en plusieurs langues : consultez la liste à jour avant de vous inscrire, et si vous choisissez le français, le glossaire de l'annexe C fera le pont dans l'autre sens.

### D'où vient ce que vous allez lire

Voici ce que j'ai pu vérifier, et comment. Vous exercerez bientôt un métier où l'on note ses sources : commençons.

- **Lus à la source, le 30 décembre 2026** : les pages de l'OFAC sur la règle des 50 %, celles de FinCEN sur le registre des bénéficiaires effectifs, la liste des publications du groupe de Wolfsberg, la présentation du groupe Egmont.
- **Vérifiés par recoupement** : la composition des listes du GAFI d'octobre 2026, le calendrier européen, la réforme des virements, les grandes affaires.
- **Non lu directement** : le manuel du candidat d'ACAMS. Le site de l'association refuse les lectures automatiques. Le format de l'examen vient donc de plusieurs guides concordants. **Vérifiez-le sur `acams.org` avant de payer.**

::: warning
Aucune question de ce livre ne vient d'un véritable examen. Celles d'ici ont été écrites pour vous entraîner. Des sites vendent « les vraies questions » : les utiliser viole les règles de l'examen, et avouez qu'une certification sur l'argent sale obtenue en trichant aurait un petit défaut.
:::

Ce livre est un cours indépendant. ACAMS ne l'a ni écrit, ni relu, ni approuvé, et CAMS est sa marque. Ce livre n'est pas non plus un avis juridique : la loi qui compte est celle du pays où vous travaillez.

Et l'homme au sac de sport ? Il est déjà reparti. Venez, on a du retard.
