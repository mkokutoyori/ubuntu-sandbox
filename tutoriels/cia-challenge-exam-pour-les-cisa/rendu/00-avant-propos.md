# Avant-propos {.frontmatter}

Un lundi de janvier, neuf heures. Vous entrez dans le bureau d'Irène Valmont, la responsable de l'audit interne de la Banque Tamarin. Sur le mur, votre certificat CISA est déjà encadré : elle l'a fait accrocher elle-même. Vous venez de passer six ans à auditer des serveurs, des sauvegardes et des droits d'accès, et vous êtes bon dans votre métier.

Irène vous tend un dossier.

« L'agence de Port-Sable a payé trois fois la même facture. Le directeur dit que c'est un détail, le directeur financier dit que ce n'est pas votre sujet, et la présidente du comité d'audit veut savoir si elle doit s'inquiéter. Vous me dites quoi ? »

Deux scénarios sont possibles à partir de là.

Dans le premier, vous cherchez la faille informatique. Vous demandez la matrice des droits du progiciel comptable, vous trouvez un contrôle de doublon désactivé, vous recommandez de le réactiver, et vous rentrez déjeuner. Techniquement, vous avez raison. Et vous êtes passé à côté de l'essentiel.

Dans le second, vous posez d'autres questions. Quel objectif de la banque est menacé ? Qui porte ce risque ? Quel critère devait être respecté, et pourquoi ne l'a-t-il pas été ? Est-ce une erreur, ou une fraude ? Est-ce que cela arrive dans les vingt-trois autres agences ? À qui faut-il le dire, dans quel ordre, et que fait-on si le directeur hausse les épaules ?

**Ce cours a un seul objectif : faire de vous la personne du second scénario, et le prouver le jour de l'examen.**

### À qui s'adresse ce cours ?

À vous, si vous détenez la certification **CISA** et que vous visez le titre de **CIA**, *Certified Internal Auditor*, celui des auditeurs internes. L'IIA, l'institut qui le délivre, propose aux détenteurs du CISA un raccourci : au lieu des trois examens du parcours classique, **un seul**. C'est le *CIA Challenge Exam*.

Voici ce que je suppose que vous savez déjà :

- conduire une mission d'audit informatique, de la réunion d'ouverture au rapport ;
- ce qu'est un contrôle, une preuve, un échantillon, un contrôle général informatique ;
- lire une question à choix multiples posée par un examinateur retors. Vous avez survécu à celles de l'ISACA.

Et voici ce que je **ne** suppose **pas** : que vous sachiez lire un bilan, que vous connaissiez les Normes de l'IIA, que vous ayez déjà parlé à un conseil d'administration, ni que vous ayez dirigé un service d'audit. Tout cela est au programme, et tout cela sera expliqué au moment où nous en aurons besoin, ni avant, ni après.

::: question
Un raccourci ? Donc c'est plus facile ?
:::

Non. C'est plus **court**, et la nuance est de taille. L'IIA présente cet examen comme une épreuve d'un niveau avancé, qui teste l'application pratique des connaissances. On ne vous demandera presque jamais « quelle est la définition de… ». On vous racontera une situation gênante en trois phrases, et on vous demandera ce que vous faites **en premier**.

### Le piège qui vous attend

Je préfère vous prévenir tout de suite : votre principal adversaire ne sera pas ce que vous ignorez. Ce sera ce que vous savez **trop bien**.

Un détenteur du CISA a des réflexes. Devant une base de données mal protégée, il pense chiffrement, droits, journalisation. À l'examen du CIA, la bonne réponse sera plus souvent « en discuter avec la direction de l'activité auditée », « en informer le Conseil » ou « réévaluer le risque ». Il faut lever les yeux de la machine, et regarder l'organisation tout entière.

Le chapitre 2 est consacré à ces réflexes. Lisez-le deux fois.

### La Banque Tamarin

Nous n'apprendrons pas les Normes en les récitant : nous les ferons travailler. Pendant tout ce cours, vous serez auditeur interne à la **Banque Tamarin**, une banque de détail qui n'existe que dans ces pages : un siège, vingt-quatre agences, une filiale de paiement par téléphone, et beaucoup de papier. Voici les personnes que vous allez croiser :

| Personnage | Fonction | Son trait de caractère |
|------------|----------|------------------------|
| Irène Valmont | responsable de l'audit interne | ne répond jamais à une question sans en poser une autre |
| Solange Prévost | présidente du comité d'audit du Conseil | lit tout, même les annexes |
| Adrien Castel | directeur général | pressé, optimiste, et sincère |
| Bastien Roux | directeur financier | trouve que l'audit coûte cher |
| Naïma Ferrand | directrice des systèmes d'information | votre ancienne interlocutrice favorite |
| Hugo Delmas | directeur des risques | a une matrice pour tout |
| Lucas Merle | auditeur interne junior | enthousiaste, et parfois trop rapide |

Nous passerons une année avec eux : la charte, le plan d'audit, une mission complète sur les achats, son rapport, et le suivi des promesses de la direction. À la fin de l'année, vous passerez l'examen.

### Le plan

Le programme officiel compte cinq sections, et ce cours les suit **dans l'ordre**, avec leur poids à l'examen :

1. **Premiers pas.** L'examen, vos réflexes à corriger, et la carte des Normes.
2. **Section A : Professionnalisme et qualité** (20 %). Le mandat, l'indépendance, l'objectivité, la qualité.
3. **Section B : La fonction et son plan d'audit** (15 %). Diriger une équipe, un budget, une stratégie, et choisir quoi auditer.
4. **Section C : Planifier une mission** (20 %). Objectifs, critères, risques, programme de travail, et ce qu'il faut savoir de comptabilité.
5. **Section D : Réaliser la mission** (25 %). Preuves, analyses, constats, dossiers de travail, supervision.
6. **Section E : Résultats et suivi** (20 %). Rapport, plans d'actions, risque accepté, escalade.
7. **Le grand jour.** La méthode, le programme de révision, et deux examens blancs complets de 150 questions, corrigées une à une.

Chaque chapitre se termine par une question « à l'examen » et un résumé. Chaque partie se termine par un **TP** : une série de questions, que je vous encourage vivement à faire *avant* de lire la correction, sur une feuille, montre en main.

Tout au long du cours, vous croiserez ces encadrés :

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
Une réponse fausse, mais séduisante. L'examinateur l'aime beaucoup.
:::

::: remember
À retenir absolument. Si vous ne deviez relire que ces encadrés la veille de l'examen…
:::

::: audit
Le réflexe CISA, et ce qu'il devient dans la peau d'un CIA.
:::

### D'où vient ce que vous allez lire

Trois documents font autorité, tous publiés par l'IIA sur `theiia.org`, et tous lus pour écrire ce livre :

- le **syllabus** du CIA Challenge Exam, en vigueur depuis juin 2026 ;
- les **Normes internationales de l'audit interne** (*Global Internal Audit Standards*), publiées en janvier 2024 et applicables depuis janvier 2025. Je les cite par leur numéro : « Norme 7.1 » ;
- les **Exigences Thématiques** (*Topical Requirements*), et le manuel du candidat.

Je les explique avec mes mots. Le texte des Normes se télécharge gratuitement sur le site de l'IIA : lisez-le au moins une fois en entier, c'est le meilleur investissement de toute votre préparation.

::: warning
Aucune question de ce livre ne vient d'un véritable examen. Les vraies questions sont confidentielles, et chaque candidat signe un engagement à ne pas les divulguer. Celles d'ici ont été écrites pour vous entraîner, à partir du programme officiel. Si quelqu'un vous propose « les vraies questions », fuyez : un futur auditeur interne qui triche à l'examen d'éthique, avouez que ce serait dommage.
:::

Ce livre est un cours indépendant : ni l'IIA ni l'ISACA ne l'ont écrit, relu ou approuvé. CIA est une marque de l'IIA, CISA une marque de l'ISACA. Les tarifs, les dates et les règles d'inscription ont été relevés le **28 décembre 2026** ; ils changent, vérifiez-les toujours sur le site avant de payer.

### Et l'anglais ?

Depuis 2026, l'examen se passe au choix en anglais, en français ou en espagnol. Ce cours est en français, mais je vous donnerai toujours le terme anglais, *en italique*, à la première rencontre. Même si vous composez en français, une traduction peut être maladroite, et reconnaître l'original derrière la formule sauve des points. Un glossaire bilingue vous attend à la fin, ainsi qu'une série de questions en anglais pour ceux qui choisiront cette langue.

Irène vous attend toujours, avec sa facture payée trois fois. Promis, nous y reviendrons. Mais d'abord, voyons à quoi ressemble ce fameux examen.
