# Rapport de contrôle — Facturation v17.8 (version de lancement)

## Corrections apportées par rapport à v17.7.1
1. **Hors ligne** : la version 17.7.1 passait en lecture seule dès que le serveur était injoignable (même 1 minute). Un client sans réseau ne pouvait plus créer une facture. v17.8 autorise les modifications pendant **72 h** après la dernière vérification serveur réussie (dates d'essai / d'abonnement recalculées localement : un essai expiré reste expiré). Au-delà, ou sans vérification connue : lecture seule. Réglage : `OFFLINE_WRITE_GRACE` dans `js/plan-limits.js` (0 = comportement strict d'avant).
2. **Bouton « Supprimer mes données du cloud »** retiré : la migration v17-3 retire le droit DELETE sur la table de synchronisation, le bouton aurait échoué (403). La suppression passe par « Supprimer mon compte » (Edge Function `delete-account`). Le texte de l'Aide est mis à jour.
3. **Politique de sécurité du contenu (CSP)** ajoutée (`index.html` + fichier `_headers` pour Netlify / Cloudflare Pages) : scripts uniquement de l'application, connexions seulement vers Supabase et GitHub, pas de plugin, pas de cadre extérieur. Réduit fortement l'impact d'une éventuelle faille XSS. Le code ne contient aucun script ni gestionnaire d'événement en ligne, donc aucune régression.
4. **GUIDE-LANCEMENT.md** réécrit : ordre exact des migrations v17-1 → v17-5, déploiement de la fonction `delete-account`, tests de sécurité alignés sur le fonctionnement réel (essai à quotas, lecture seule, suspension), hébergement.

## Contrôles automatisés exécutés (navigateur réel, Supabase simulé, CSP stricte active)
- Essai actif : création autorisée ; **quota d'essai** appliqué (4e facture refusée avec message clair).
- **Hors ligne** réel (réseau coupé) : écriture autorisée dans les 72 h, refusée au-delà.
- **Essai terminé** : écriture refusée, bannière « lecture seule », historique lisible, **export JSON toujours possible**.
- **Abonnement suspendu** : écriture refusée avec message dédié. **Abonné actif** : aucun quota.
- Aperçu des factures sur Android (canvas, sans visionneuse PDF), sélecteur de modèle dans la facture commerciale, page Aide, support.
- Aucune erreur JavaScript, **aucune violation de la CSP**.
- Contrôles statiques : 38 fichiers JavaScript sans erreur de syntaxe ; tous les imports et toutes les ressources du service worker existent ; aucun domaine externe hormis Supabase, GitHub (sauvegarde) et wa.me (liens WhatsApp).
- Revue du code : les données saisies par un utilisateur et affichées à un autre (écrans administrateur : références, e-mails, notes) sont échappées ; titres de fenêtres et messages sont échappés.

## Ce qui n'a PAS pu être vérifié ici (à tester sur votre environnement réel)
- **Les scripts SQL n'ont pas été exécutés** (pas de PostgreSQL disponible) : relire les résultats de contrôle affichés en fin de chaque script et dérouler les tests de sécurité du guide avec un compte non administrateur.
- Envoi réel des e-mails (confirmation, réinitialisation) et SMTP.
- Déploiement et exécution de la fonction `delete-account`.
- Synchronisation sur deux appareils réels, PWA sur iPhone, validation d'un paiement de bout en bout.
- Aucune validation juridique ou fiscale n'est prétendue : modèles de factures, CGV, confidentialité, CNDP à faire valider par des professionnels.


## Contrôles complémentaires v17.8.3
- Ajout des champs RC et TP/Patente dans les fiches entreprises et le modèle CSV.
- Inclusion des nouvelles mentions dans les instantanés des factures et dans les PDF ; les coordonnées historiques déjà émises ne sont pas réécrites.
- Horodatage d'émission et journal des opérations sur les nouvelles factures, avoirs, paiements et statuts d'envoi.
- Suppression et modification directe des factures/avoirs émis désactivées ; correction par avoir puis nouvelle facture.
- Vérification syntaxique Node.js exécutée sur tous les fichiers JavaScript de l'archive : réussite.
- Aucun test réel de navigateur/Supabase ni validation juridique externe n'a été réalisé dans cette session.


## Contrôle complémentaire v17.8.4 — numérotation centrale

- Ajout de `js/numbering.js` : réservation authentifiée via RPC Supabase.
- Les séries F, FC, AV et BL passent toutes par la réservation centrale.
- Migration SQL avec reprise des compteurs synchronisés existants.
- Réservation atomique par compte, entreprise, série et mois ; aucun numéro réservé n'est réattribué.
- Contrôle syntaxique Node.js effectué sur les modules modifiés.
- La migration doit être exécutée sur le projet Supabase avant le déploiement du frontend. Aucun test d'intégration en direct sur le projet Supabase n'a été effectué.
