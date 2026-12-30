## Les banques des banques, et les très riches

Deux mondes feutrés, moquette épaisse et café excellent. Ce sont aussi deux des secteurs les plus exposés de la banque.

### La banque correspondante

La Banque Tamarin n'a pas d'agence à New York. Pour payer en dollars, elle ouvre un compte chez une banque américaine, qui exécute à sa place. C'est la **correspondance bancaire** (*correspondent banking*) : une banque, la **correspondante**, rend service à une autre, la **cliente** (*respondent*).

<figure><img src="figures/correspondance.svg" alt="La chaîne des banques correspondantes"/><figcaption>La correspondante ne voit que sa cliente directe. Les étages suivants restent dans le brouillard</figcaption></figure>

Où est le risque ? La correspondante exécute des virements pour les **clients de sa cliente**, qu'elle ne connaît pas. En réseau, vous diriez qu'elle fait confiance à toutes les machines derrière un routeur, sur la seule parole du routeur.

Tant que la cliente est une banque sérieuse, tout va bien. Le danger vient des situations où l'on s'éloigne encore d'un étage. Première situation : la cliente prête son accès à une autre banque, plus petite, sans vous en parler. Deuxième : elle donne carrément à ses propres clients un carnet de chèques sur *votre* compte. Troisième, la pire : la banque en question n'existe que sur le papier. Pas de bureau, pas d'employés, personne pour la surveiller. Chacune a un nom :

| Terme | Définition |
|---|---|
| **correspondance imbriquée** (*nested* ou *downstream*) | la cliente ouvre elle-même l'accès à d'autres banques, plus petites, parfois sans le dire |
| **compte de passage pour clients** (*payable-through account*) | les clients de la cliente tirent **directement** sur le compte, comme s'il était le leur |
| **banque fictive** (*shell bank*) | une banque sans présence physique et sans rattachement à un groupe surveillé |

::: remember
Avec une **banque fictive**, aucune relation. Jamais. Et il faut s'assurer que ses propres banques clientes n'en ont pas non plus. C'est la **recommandation 13** du GAFI. Un cas à choix multiples adore cette phrase.
:::

Puisqu'on ne verra jamais les clients d'en face, on doit se poser la question suivante : *cette banque fait-elle bien son travail à notre place ?* C'est tout le sens des vérifications que la recommandation 13 demande avant d'ouvrir une relation avec une banque étrangère :

1. de comprendre l'activité de la banque cliente, sa réputation, la qualité de sa surveillance ;
2. d'évaluer ses contrôles contre le blanchiment ;
3. d'obtenir l'**accord de la direction** (*senior management approval*) ;
4. de fixer clairement qui fait quoi ;
5. pour un compte de passage, de s'assurer que la cliente a identifié les utilisateurs et peut fournir les informations sur demande.

::: warning
Faut-il connaître chaque client de sa cliente ? **Non**. Le GAFI l'a clarifié : pas d'obligation générale de vigilance sur les clients des clients (*know your customer's customer*). On évalue la cliente, on surveille les flux, et on pose des questions sur ce qui surprend.
:::

Comment évaluer une banque à l'autre bout du monde ? On lui envoie des questions. Pour éviter que chacun invente les siennes, une association de grandes banques, le groupe de Wolfsberg (chapitre 17), en a rédigé une série commune.

L'outil courant est le questionnaire du groupe de Wolfsberg, le **CBDDQ**. Et les messages passent par **Swift**, un réseau de messagerie : il transporte des instructions, pas de l'argent.

Une fois la relation ouverte, on surveille. Une petite banque dont les volumes dépassent soudain ceux d'une grande, des virements toujours ronds, un pays nouveau, des expéditeurs dont le nom manque, dix sociétés à la même adresse : ce sont les **signaux d'alerte** habituels, et chacun mérite une question à la banque cliente.

### La réduction des risques

Une petite banque des îles coûte cher à surveiller et rapporte peu. Tentation : couper. Cette **réduction des risques** en bloc (*de-risking*) pousse des pays entiers hors du système, vers des circuits sans contrôle. Le GAFI la désapprouve : le risque se gère **au cas par cas**.

### La banque privée

Victor vous reçoit dans un fauteuil trop bas. Ses clients possèdent plus d'un million. Pourquoi est-ce risqué ?

- une culture de la **discrétion**, parfois confondue avec le secret ;
- des sociétés, des fondations, des trusts à plusieurs étages ;
- des montants énormes, donc un grand virement ne surprend personne ;
- un banquier **payé pour garder** le client, et qui finit par le défendre.

::: error
« C'est mon meilleur client, je réponds de lui. » Le banquier doit connaître son client ; il ne peut pas être son avocat **et** son contrôleur. La décision revient à quelqu'un d'indépendant.
:::

### Les personnes politiquement exposées

Une **personne politiquement exposée** (**PPE**, *politically exposed person*, PEP) occupe une haute fonction publique : chef d'État, ministre, juge suprême, général, dirigeant d'entreprise publique. Son pouvoir l'expose à la corruption. La règle s'étend à sa **famille** et à ses **proches associés**.

Être PPE n'est pas un délit, ni un soupçon. C'est une raison de regarder mieux. Le détail des mesures nous attend au chapitre 27.

### Une affaire réelle

Sani Abacha a dirigé le Nigeria de 1993 à 1998. Des milliards de dollars publics ont quitté le pays vers des banques européennes et américaines, au nom de ses fils et de proches. Les restitutions ont pris plus de vingt ans. Des banques prestigieuses avaient ouvert ces comptes sans trop poser de questions : l'affaire a contribué à la création du **groupe de Wolfsberg**, en 2000.

### À l'examen

::: exam-question
**Question 1.** A correspondent bank discovers that three small foreign banks have been sending payments through its respondent's account without having been disclosed. What is this called?

**A.** A relationship with a shell bank\
**B.** Nested correspondent banking\
**C.** A payable-through account opened for retail customers\
**D.** A concentration account used for internal settlement
:::

::: exam-question
**Question 2.** Which TWO steps does FATF Recommendation 13 require before a cross-border correspondent relationship starts? (Choose two.)

**A.** Senior management approval\
**B.** Full due diligence on every customer of the respondent\
**C.** An assessment of the respondent's AML/CFT controls\
**D.** A guarantee from the respondent's central bank covering losses
:::

::: exam-answer
**Question 1, answer B** *(A6)*. Des banques en aval utilisent l'accès de la cliente, à l'insu de la correspondante.

**A** : Rien ne dit que ces petites banques soient fictives, sans bureaux ni surveillance.\
**C** : Là, ce sont les clients de la banque cliente qui utilisent directement le compte.\
**D** : C'est un compte interne de regroupement.
:::

::: exam-answer
**Question 2, answers A and C** *(A6)*.

**A** : L'accord de la direction est explicitement demandé.\
**C** : La qualité des contrôles de la cliente est au cœur de la décision.

**B** : Le GAFI a précisé que ce n'est pas exigé de façon générale.\
**D** : Aucune garantie de ce type n'est prévue.
:::

::: summary
- Correspondance : la banque traite pour des clients qu'elle **ne voit pas**.
- *Nested* : d'autres banques cachées derrière la cliente. *Payable-through* : ses clients utilisent directement le compte.
- **Banque fictive** : interdit, y compris indirectement. Accord de la **direction** pour ouvrir.
- Pas de vigilance générale sur les clients des clients.
- Banque privée : discrétion, structures complexes, banquier trop proche.
- *De-risking* en bloc : déconseillé ; on gère au cas par cas.
:::
