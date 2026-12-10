# Front Alize Chain (Next.js + Tailwind)

Utiliser les contrats  `../backend/contracts` pour générer une interface frontend basée sur Next.js (App Router), Tailwind CSS, wagmi et viem.

# Address des contrats déployés

| Contract | Address |
| ---: | --- |
| `Alize` | 0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0 |
| `AlizeTreasury` | 0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9 |
| `WalletFactory` | 0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9 |
| `ResilienceIndex` | 0x5FC8d32690cc91D4c39d9d3abcBD16989F875707 |
| `MembershipCard` | 0x0165878A594ca255338adfa4d48449f69242Eb8F |
| `MembershipRegistry` | 0xa513E6E4b8f2a923D98304ec87F64353C4D5C853 |
| `AlizeStaking` | 0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6 |
| `ImpactCertificate` | 0x8A791620dd6260079BF849Dc5567aDC3F2FdC318 |
| `ActionValidator` | 0x610178dA211FEF7D417bC0e6FeD39F05609AD788 |
| `SupportCoupon` | 0xB7f8BC63BbcaD18155201308C8f3540b07f84F5e |

# Analyses et propositions techniques avant écriture de code

1. Adhésion

- Analyse les images dans `./docs/img/adhesion` et renvoies la liste des contracts `../backend/contracts` concernée en détaillant les interactions entre front et back. 
- Vérifier que l'on a accès à toutes les informations nécessaires et si ce n'est pas le cas proposer une manière de les stocker sans engendrer de frais de gas supplémentaire et en préservant la sécurité. 
- Vérifier si le MembershipRegistry dispose d'un stockage déporté dans un fichier json distant utilisant _baseTokenURI et optimisé en frais de gas.
- Je propose de stocker les QR Codes au format svg dans ces fichier json. Fait des propositions alternatives et détaillées sur des méthodes alternatives. Fais un classement probable des propositions par frais de gas. Les liens vers les images intégrées aux écrans `./docs/img/adhesion` pourrais également être stocker dans le même fichier json.



- Tu as raison concernant le chemin d'accès aux images. C'est corrigé.

# Cadrage

Nous travaillons sur les premiers écrans d'adhésion, il manque les formulaires de la dernière étape, différent selon le memberType, avant paiement fiat. Dans cette première étape proof of concept le paiement fiat sera simulé de manière minimale.

# Réponse aux deux points d'attention fonctionnels Front ↔ Contrats détectés

- J'ai également modifié les images pour les remettre en cohérence avec les spec. La encore tu as raison. la maquette ne montre que trois memberType, mais cette liste peu être scrollé et les 11 memberType doivent y figurer. Le scroll ne doit concerner que le block des memberType. "Sélectionner votre profil" en haut et le bouton "Continuer" doivent rester en place.
- Concernant le 2. Ambiguïté "Parrainer" j'ai également mis à (jour écran 5). Lors de l'adhésion il s'agit bien exclusivement du `collectivelyBoost`.

# Sécurité & séparation des données

- pour ce proof of concept les données les métadonnées publiques des acteurs seront stoqué sous forme de fichier json sur un serveur debian 13 classique.

- pour ce proof of concept les Notes / Votes seront simulées avec une petite function aléatoire.

# Optimisations possibles

La mise à jour et le redéploiement de MemberShipCard est possible avant production. L'option maximale (1) est retenu pour intégration.

# QR Code

Tu as tout a fait raison sur le fait qu'il y ai deux usages totalement différents des QR Codes dans Alize Chain. la proposition A. Génération 100% coté client est retenu pour intégratioin.

As tu d'autres questions pour affinée ta vision de cette étape de développement ?
Si non, tu peux commencer à code.


Voici un retour complet
- Pourquoi le saisi du code postal fonctionne partiellement, n'est-elle pas connectée à geo.api.gouv.fr ?


AJOUT

Tout les memberType exepté Member, c'est à dire tous ceux qui peuvent bénéficier de `parrainageBonusAmount` ou/et `collectivelyBoost` sont initialisé avec MemberProfile > isActive à false en attendant la validation par la fondation.

Corriger : lorsque tu cliques sur le bouton parainer de la page Sélectionner votre parrainage, toutes les structures présente dans la liste sont sélectionnées.

Il faut prévoir 

bc1qk556zzjpzjzkhphmkgv5c3kp2etgl2gy6x56cu


Le choix du Parrainage
Le parrainage d'adhésion est le point de départ de l'écosystème Alize. 25% de votre adhésion vous sera restitué afin que vous puissiez participer à la fabrique de l'Indice de Résilience Culturelle. 35% sera placé pendant 321 jours. Cette part vous pouvez décider de la rétrocéder intégralement ou partiellement au partenaire culturelle de votre choix (0%, 25%, 50% où 100%). Les 40% restant contribueront au fonctionnement du réseau. 

Dernière correction concernant l'écran ‘Sélectionner votre Parrainage‘.
  1.


 N'oubions pas que nous travaillons sur le processus d'adhésion. Mais que ce processus sera intégré à une Dapp complète. Et maintenant que je commence à comprendre comment tu travailles, nous allons reprendre à la base. 
Nous sommes sur un abstract account, la première étape de l'incription c'est la saisie du mail avec google, Apple ou l'utilisation d'un autre mail avec mot de passe.
Je t'envoi donc une image.

