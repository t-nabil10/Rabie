# Rapport de contrôle — v17.14.0 Bilan + CPC

## Ajouts
- États financiers simplifiés dans le Journal des écritures comptables.
- Bilan à une date donnée, avec filtre entreprise et statut.
- CPC sur une période, avec filtre entreprise et statut.
- Export CSV et PDF des deux états.
- Documentation ajoutée dans Aide.
- Aucun changement de schéma SQL ni de structure de stockage.

## Règles de calcul
- Bilan : soldes cumulés des comptes de classes 1 à 5 jusqu'à la date sélectionnée.
- Résultat provisoire : produits de classe 7 moins charges de classe 6, du 1er janvier de l'année sélectionnée à la date du bilan.
- CPC : charges de classe 6 et produits de classe 7 sur la période choisie.
- Par défaut, seules les écritures validées sont incluses ; les brouillons peuvent être inclus pour contrôle.
- Les écritures sources et leur statut ne sont pas modifiés.

## Limites importantes
Ces états sont des rapports de gestion simplifiés, pas des états légaux complets PCGE/CGNC. Les inventaires, amortissements, provisions, régularisations, stocks finaux, impôts, à-nouveaux et écritures de clôture ne sont pas automatisés. Le résultat de l'exercice est calculé sur l'année civile. Une révision par un comptable est nécessaire avant usage officiel.

## Vérifications
- À exécuter : syntaxe de tous les fichiers JavaScript, import PDF, génération de PDF d'exemple, intégrité ZIP.
- Aucun test navigateur ni test E2E Supabase n'est revendiqué.
