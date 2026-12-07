# Rapport de contrôle — Facturation v17.12.6

## Navigation ordinateur
- Remplacement du menu latéral vertical par une barre supérieure horizontale.
- Regroupement des pages en Accueil, Ventes, Répertoire, Stock, Comptabilité et Configuration.
- Menus déroulants pour les rubriques qui contiennent plusieurs pages.
- Mise en évidence du groupe et de la page actuellement ouverte.
- Adaptation de la barre pour les écrans intermédiaires (ordinateur/tablette).

## Compatibilité mobile
- La navigation mobile existante est conservée : barre du bas et feuille « Plus ».

## Aide
- Ajout d'une explication sur la nouvelle navigation dans la section Aide.

## Contrôles effectués
- `node --check` sur app.js, aide.js, version.js et service-worker.js : OK.
- Aucune migration SQL.
- Aucune modification des données, de l'authentification, des abonnements ou des règles d'accès.
- Contrôle visuel réel dans le navigateur non effectué.
