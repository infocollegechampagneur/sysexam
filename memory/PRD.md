# ÉxamSécure — PRD

## Original problem statement
App web d'examens pour élèves en environnement contrôlé : pas de copier-coller, pas de changement de page (IA), anti-plagiat. Écriture dynamique Word/PDF, formulaires type Microsoft Forms, outils permis : WordQ, Antidote, Lexibar, usito.usherbrooke.ca, WordReference. Le responsable choisit ce qu'il accepte. Blocage d'Internet sauf outils permis. L'enseignant choisit le type d'examen et peut téléverser son fichier Word/PDF.

## User choices
- Auth : enseignant avec compte (JWT) ; élèves = code d'examen + nom
- Types : formulaire + rédaction (+ document téléversé)
- Infractions : avertissement + journal + verrouillage après X (réglable)
- Outils : Usito/WordReference en fenêtre contrôlée ; WordQ/Antidote/Lexibar « permis »
- Correction manuelle par l'enseignant

## Architecture
FastAPI (server.py, auth.py, storage.py, seed.py) + MongoDB + React (Tiptap editor, html2pdf). Emergent Object Storage for exam files; mammoth converts .docx to HTML.

## Implemented (2026-06)
- Teacher auth (register/login/refresh/logout), seeded teacher lynchs2757@gmail.com
- Dashboard, exam builder (3 types, questions MCQ/short/long, file upload PDF/DOCX, tools & security settings, status)
- Student join, intro rules, locked exam shell: fullscreen gate, clipboard/contextmenu/shortcut block, tab/blur/fullscreen detection, violations counter, auto-lock, timer + auto-submit, autosave
- Allowed web tools open in popup (not counted); desktop tools tolerated on blur
- Live monitoring (5s polling), event timeline, unlock, manual grading per question, export PDF/Word
- Limitation: web app cannot block internet/OS apps — recommend Safe Exam Browser for full lockdown
- Iteration 2: class rosters (import CSV/paste, roster-restricted join by name/matricule), extra time % per student + teacher-granted minutes, group export (all copies PDF/Word), write directly in uploaded docs (DOCX editable in editor; PDF text boxes via pdf.js + annotated PDF export via pdf-lib)

## Backlog
- Iteration 3: PDF highlight & underline marks (drag), shown to teacher and burned into annotated PDF export
- Iteration 4: 5 highlighter colors (in UI + annotated PDF), rebrand to MonExamEnLigne, landing reduced to centered student join card
- Iteration 5: "Nom de l'enseignant" field on join (auto-filled + read-only when exam uses a class list), stored on session & shown in copies; teacher can edit display name (PUT /api/auth/me)
- Iteration 6: clearer "signalements" threshold + block setting with rule preview, "locked" event in history, locked alerts (banner + toast) on results page, locked count on dashboard, history filter for flags only
- Iteration 7: unlock dialog (grant +1/+2 signalements keeping counter, or reset), teacher message shown to student on unlock (must confirm reading), detailed history: pasted/copied text snippets, time away per exit, activity summary by category
- Iteration 8: surveillance report PDF (summary table + per-student timeline), live teacher warnings to student during exam (presets, read receipt)
- Iteration 9: Emergent independence — files moved to MongoDB GridFS (Emergent storage removed), CORS multi-origin, requirements-prod.txt, render.yaml, .htaccess for SiteGround, Electron Windows app (desktop/) with kiosk + content protection + nav lock + tool child windows, GitHub Actions build, "Application Windows obligatoire" setting, client badge; guide in /app/DEPLOIEMENT.md
- Iteration 10: MSI target (GPO, fixed upgradeCode), optional signing via GitHub secrets, external config C:\ProgramData\MonExamEnLigne\config.json, desktop tool launch buttons + running detection (tasklist) logged in history, keep-awake workflow + UptimeRobot guide
- Iteration 11: forbidden apps detection (desktop, visible windows), emergency exit code (per exam + offline fallback), teacher lock/reopen/lock-all/unlock-all, class broadcast; deployment checklist in DEPLOIEMENT.md
- P1: Safe Exam Browser config file (.seb) export per exam
- P2: Statistics per question, server-side export with watermark

## 2026-06 — Correctif Antidote / outils de bureau
- Quand Antidote/WordQ/Lexibar sont permis : copier/coller autorisé dans la zone de réponse (`[data-answer-zone]`, événement `clipboard_tool` non compté), sortie plein écran → `fullscreen_exit_tool` (non compté). Copier depuis l'énoncé reste bloqué/compté.
- Note affichée à l'enseignant dans les réglages (desktop-tools-notice). Détection des logiciels seulement dans l'app Windows (.msi).
- Testé : iteration_5.json (62/62 backend, E2E OK).

## 2026-06 — Bouton Antidote + historique des collages
- Bouton « Corriger avec Antidote » dans l'éditeur (si Antidote permis) : copie le texte, ouvre Antidote dans l'app Windows, événement `antidote_correct` (non compté).
- Les collages dans la zone de réponse envoient le texte (`text`, max 3000 car.) ; `PasteHistory.jsx` l'affiche à l'enseignant dans la fiche élève.
- Instructions de déploiement (Siteground + Atlas + Render + .msi) remises dans le chat ; détails dans /app/DEPLOIEMENT.md.
- Testé : iteration_6.json (66/66 backend, E2E OK).

## 2026-06 — Alerte collage, comparaison, guide Antidote, production écrite
- Backend : `clipboard_tool` stocke words/similarity/before_words/suspect (≥40 mots) ; `text_similarity()`.
- Surveillance en direct (Results.jsx) : toast « Collage important » + badge ambre sur la carte élève.
- PasteHistory : verdict par collage (correction / remanié / texte nouveau / zone vide).
- ExamIntro : guide Antidote en 5 étapes si Antidote permis.
- Section « Production écrite » avec compteur de mots (SessionDetail + export CopyContent), compteur sur réponses longues.
- Testé : iteration_7.json (70/70 backend, E2E OK).

## 2026-06 — Comptes gérés par l'admin
- Inscription publique supprimée (`/auth/register` retiré). `ADMIN_EMAIL` = rôle `admin` (forcé au démarrage).
- Page `/enseignant/comptes` (admins) : créer des comptes (mot de passe temporaire généré), nommer/retirer admin, désactiver/réactiver, réinitialiser le mot de passe. Protections : pas d'auto-rétrogradation/désactivation.
- Changement de mot de passe obligatoire à la 1re connexion (`must_change_password`, page `/enseignant/mot-de-passe`), aussi accessible via icône clé dans la nav.
- Comptes désactivés : 403 au login et sur toutes les routes.
- Testé : iteration_8.json (17/17 backend, E2E OK).

## 2026-06 — Courriel de bienvenue, import, journal admin
- `mailer.py` : SMTP (smtp2go, STARTTLS 2525) via env SMTP_HOST/PORT/USERNAME/PASSWORD, MAIL_FROM(_NAME). Envoi à la création d'un compte et à la réinitialisation (`email_sent` dans la réponse). GET /admin/mail-status.
- POST /admin/users/import (Nom;courriel par ligne) → comptes + mots de passe générés + courriels.
- Journal : collection `login_log` (à chaque login) ; GET /admin/activity (examens par enseignant, connexions). Onglet « Journal d'activité » dans la page Comptes.
- Testé : iteration_9.json.

## 2026-06 — Navigation + outils de bureau (desktop 1.1.0)
- Boutons retour : Login → accueil ; en-tête enseignant → « Espace élève » ; accueil → « Retour à l'espace enseignant » si connecté.
- Antidote : flux Ctrl+C+C (Agent Antidote) ; bouton sélectionne le texte ; plus de lancement d'Antidote.exe (ouvrait les dictionnaires).
- Desktop : détection des exécutables par jokers (`search`), WordQ 5/6 et Lexibar ; processus multiples (`processes`) ; auto-ouverture WordQ/Lexibar au début de l'examen (`autoLaunchTools`) ; `tools-installed` IPC ; avertissement si outil non trouvé.
- Anti-triche desktop : fenêtre recouverte (document.hidden) avec outils permis → `external_focus` non compté.
- Testé : iteration_10.json (frontend OK). Desktop non testable ici.

## 2026-06 — Pré-vérification des applications (desktop 1.1.1)
- PreCheck.jsx (desktop seulement) : liste les applications interdites ouvertes avant le démarrage, bouton « Fermer automatiquement » (IPC close-forbidden → taskkill), démarrage bloqué tant que non propre.
- main.js : filtre des fenêtres cachées (OleMainThreadWndName, Default IME…) pour éviter les faux positifs Edge/Teams en arrière-plan ; WordQ → WordQ.exe/WordQ6.exe (plus WordQMouse.exe) ; tri des exécutables par nom le plus court.
- Antidote : bouton barre d'outils = rappel Ctrl+C+C ; indication pour activer l'Agent Antidote (Réglages → Connectix).
- Testé : iteration_11.json (mock window.monExam).

## 2026-06 — Intégration Antidote Connectix (desktop 1.2.0)
- `lib/antidote.js` : AgentTexteur TipTap via `@druide-informatique/antidote-api-js` (WebSocket ws://localhost:PORT d'AgentConnectix) ; corrections appliquées directement dans l'éditeur.
- main.js : IPC `antidote-port` (registre HKLM\SOFTWARE\Druide informatique inc.\Connectix → AgentConnectixConsole.exe --api), cache 60 s.
- Bouton « Corriger avec Antidote » : API Connectix si disponible, sinon repli Ctrl+C+C.
- Testé : iteration_12.json (replis). WebSocket réel non testable ici.

## 2026-06 — Dictionnaires/Guides Antidote + rapport outils
- RichEditor : boutons « Dictionnaires » et « Guides » (desktop + Connectix) via lanceDictionnaires/lanceGuides sur le mot sélectionné ; événements antidote_dict / antidote_guide.
- `lib/toolUsage.js` : agrégation durée d'ouverture (tool_opened/closed), consultations web (tool_focus/returned), actions Antidote, collages. Affiché dans SessionDetail (ToolUsageCard) et dans le rapport PDF (colonne + bloc par élève).
- Testé : iteration_13.json.

## 2026-06 — Fermeture des applis + avant-plan WordQ (desktop 1.2.1)
- close-forbidden : taskkill en parallèle avec timeout 6 s, repli PowerShell Stop-Process ; PreCheck : timeout 20 s + avertissement si applis restantes.
- Filtre fenêtres cachées élargi (OLE*, *Broker*, Push Notifications).
- bringToFront (PowerShell SetForegroundWindow) après lancement ; IPC focus-tool ; bouton outil déjà ouvert → avant-plan ; alwaysOnTop relâché quand des outils desktop sont permis.
- Testé : iteration_14.json (mocks).

## 2026-06 — Scan rapide + temps/outils en direct (desktop 1.2.2)
- scanForbidden : PowerShell Get-Process limité aux processus interdits (bien plus rapide que tasklist /v) ; PreCheck sans scans concurrents (6 s).
- Enseignant : +5/+10/+15 min pendant l'examen ; panneau « Outils permis pour cet élève » (PUT /sessions/{id}/tools → tools_override, fusionné dans GET /student/session). Élève : toast + outil ajouté dans la barre en ≤5 s.
- Testé : iteration_15.json.

## 2026-06 — Correctifs Antidote reconnexion + scan robuste (desktop 1.2.3)
- antidote.js : reconnexion automatique quand la WebSocket Connectix est fermée (impl.estInitialise), cache réinitialisé à sessionTerminee, erreur explicite au lieu d'un clic muet.
- main.js : scanForbidden PowerShell (chemin complet, -ExecutionPolicy Bypass) avec repli tasklist /v en cas d'échec ; journalisation détaillée.
- Testé : iteration_16.json (WebSocket simulée).

## 2026-06 — Pause (examen, élève, tous les examens) + Lexibar (desktop 1.2.4)
- Backend : exam.paused_at/pause_message, session.paused_at/paused_seconds ; deadline_of ajoute le temps de pause ; POST /exams/{id}/pause|resume, /exams/pause-many|resume-many, /sessions/{id}/pause|resume ; GET /student/session → paused, pause_message.
- Frontend : PausedOverlay (élève, chronomètre figé, anti-triche inactif) ; PauseControls.jsx (ExamPauseControl dans ClassControls, SessionPauseControl dans SessionDetail, AllExamsPauseControl dans Dashboard) ; badges « En pause ».
- Lexibar : chemins LexibarLP5X / Haylem ajoutés (config.json).
- Testé : iteration_17.json.

## 2026-06 — Confirmation de remise (desktop 1.2.5)
- POST /student/submit retourne un reçu (code 8 car., heure, questions répondues, mots, annotations) ; idempotent.
- SubmittedScreen : reçu + bouton « Fermer l'application » (IPC quit-app) ; dialogue de remise : questions sans réponse + nb de mots ; remise avec 6 tentatives et avertissement « NE FERMEZ PAS ».
- Testé : iteration_18.json.

## 2026-06 — Bonnes réponses QCM (multi) + consignes/corrigé
- Question: `correct` (indices, plusieurs possibles), `hint` (élève), `expected` (enseignant). Masqués côté élève (`public_exam`), flag `multi` exposé.
- Élève : cases à cocher si plusieurs bonnes réponses (réponse = liste), sinon radio ; `hint` affiché.
- Enseignant : badge ✓/✗ auto + points/score préremplis dans SessionDetail ; corrigé affiché. Testé iteration_19 (6/6 backend, e2e OK).

## 2026-06 — Barème partiel, mélange des choix, statistiques, banque de questions
- Réglages d'examen : `partial_credit` (points × max(0, bonnes − mauvaises)/nb bonnes) et `shuffle_options` (mélange déterministe par session côté serveur dans `exam_for_session`).
- `GET /api/exams/{id}/stats` + onglet « Statistiques par question » (StatsPanel) dans Résultats : taux de réussite, répartition des choix.
- Banque de questions (collection `question_bank`) : auto-remplie à chaque sauvegarde d'examen (`sync_bank`), ajout manuel (signet), retrait (hidden), import via BankDialog. Endpoints `/api/bank`.
- Testé iteration_20 : backend 11/11, e2e OK.

## 2026-06 — Correctif bouton « Fermer » après remise (web)
- `window.close()` est ignoré par les navigateurs pour un onglet non ouvert par script. Désormais : token de session effacé, puis redirection vers l'accueil « / » si la fenêtre n'est pas fermée (app Windows : quitApp inchangé). Vérifié par screenshot e2e.

## 2026-06 — Demandes d'aide élèves + alertes Teams + destinataires (desktop 1.2.6)
- Élève : bouton « J'ai besoin d'aide » (motif facultatif) → `POST /api/student/help` ; une seule demande ouverte ; annulation `DELETE`. `help_pending` dans `/student/session`.
- Enseignant : cloche HelpBell (toutes pages, poll 10 s, toast) + bannière Résultats, « Pris en charge » (`PUT /api/help-requests/{id}/handle`). Events `help_request`/`help_handled`.
- Teams : webhook Workflows par enseignant (`PUT /auth/me {teams_webhook}`, jamais renvoyé, `teams_configured`), test `POST /auth/me/teams-test`, carte Adaptive Card envoyée à chaque destinataire (`send_teams`). Instructions pas-à-pas dans le profil.
- Destinataires : `exams.help_recipients` (éditeur, onglet 1) + surveillants par défaut admin (`app_settings.default_help_recipients`) + édition par examen (Comptes → Alertes d'aide). `GET /api/teachers`.
- Marque : titre/description « Collège Champagneur », scripts Emergent/PostHog retirés de index.html, author desktop mis à jour.
- Testé iteration_21 : backend 6/6, e2e OK.
- Correctif déploiement Render : `httpx==0.28.1` ajouté à `backend/requirements-prod.txt` (ModuleNotFoundError au démarrage). Import de `server.py` vérifié dans un venv propre avec requirements-prod.

## 2026-06 — Sonnerie, Teams par courriel, bouton d'aide optionnel, chemins Lexibar (desktop 1.2.7)
- Sonnerie : `GET /api/alert-sound` (perso > défaut admin > 204 → bip WebAudio), `POST/DELETE /auth/me/alert-sound`, `GET/POST/DELETE /admin/alert-sound` (GridFS, 2 Mo). HelpBell joue le son + clignote le titre (`lib/alertSound.js`).
- Teams : remplacement du webhook par l'envoi courriel vers l'adresse du canal (`users.teams_email`) + option courriel perso (`notify_email`), via SMTP (`send_help_alert`). Test `POST /auth/me/teams-test`.
- `settings.help_button` (défaut true) : interrupteur onglet 3 ; 403 côté API et bouton masqué si désactivé.
- Chemins outils : `app_settings.tool_paths` (`GET /api/tool-paths` public, `PUT /admin/tool-paths`) → envoyés à Electron via `setToolPaths` et essayés en premier. main.js : découverte via registre Uninstall (DisplayIcon/InstallLocation) + raccourcis menu Démarrer/Bureau (`discoverViaWindows`), patterns `LexibarLP5X\*.exe` ajoutés.
- Testé iteration_22 : backend 8/8, e2e OK.

## 2026-06 — Copier-coller interne + diagnostic des postes (desktop 1.2.8)
- `settings.clipboard_internal` (défaut true, sous « Bloquer copier/coller ») : copier/couper dans l'examen permis (event `clipboard_internal`), collage permis seulement si le texte correspond au dernier texte copié dans l'examen ; collage externe bloqué + `paste_attempt` compté. Règle adaptée dans ExamIntro.
- Diagnostic postes : Electron `machine-info` (hostname, user, version, OS) ; PreCheck envoie `POST /api/student/device` (outils détectés + chemins, apps fermées/restantes) → `session.device`, event `device_check`, collection `devices` (upsert par hostname). Admin : Comptes → « Postes » (DevicesPanel : recherche, filtres « X manquant »). SessionDetail : bloc `session-device`. PreCheck affiche ✓/✗ des logiciels permis.
- Testé iteration_23 : backend 8/8, e2e OK.

## 2026-06 — Vider les copies + pagination des exports
- `DELETE /api/exams/{id}/sessions` (toutes les copies, help_requests, pause) et `DELETE /api/sessions/{id}`. UI : « Vider les copies » (confirmation en tapant SUPPRIMER) dans Résultats ; « Supprimer » dans le détail d'une copie.
- Exports : `exportUtils.js` — html2pdf en mode css+legacy avec `avoid` sur p/li/h/tr/[data-avoid-break] et styles `.export-root` injectés ; Word avec `@page`, `page-break-inside: avoid`, `keep-with-next`. CopyContent : blocs courts insécables, en-têtes collés au contenu, réponses longues coupées entre paragraphes seulement.

## 2026-06 — Guide de l'enseignant (PDF)
- Source HTML `/app/docs/guide-enseignant.html` → PDF via Chrome headless : `/app/docs/Guide-enseignant-MonExamEnLigne.pdf` (16 pages, 15 sections : fonctionnement, panneau, création en 3 étapes, test comme élève, surveillance, aide/Teams, correction, réutilisation, classes, admin, FAQ). Servi à `/guide-enseignant.pdf` (frontend/public) + lien « Guide » dans l'en-tête enseignant. Régénérer : `google-chrome --headless=new --no-sandbox --no-pdf-header-footer --print-to-pdf=... file:///app/docs/guide-enseignant.html`.

## 2026-06 — Gestionnaires, plages horaires, export annoté groupé, barre d'annotation fixe
- `exams.managers` : accès via `exam_access()` ($or teacher_id/managers) dans `own_exam`, `/exams`, pause/resume-many ; `is_manager`/`owner_name` dans la liste ; suppression réservée au propriétaire (403). Picker dans l'éditeur (étape 1), badge « Géré · nom » au tableau de bord.
- `exams.windows` [{start,end} ISO] : `window_state()` (ouvert si aucune plage ou si now dans une plage) ; `/student/join` → 403 « Prochaine ouverture : … » (fuseau APP_TIMEZONE, défaut America/Toronto) sauf reprise d'une copie en cours. `WindowsEditor` (datetime-local, bouton +) ; résumé au tableau de bord.
- Export : `annotatedPdfBytes` + `downloadAllAnnotatedMerged` (page séparatrice par élève) + `downloadAllAnnotatedZip` (jszip) ; boutons « Toutes annotées (PDF) » et « Annotées (ZIP) » dans Suivi (examens document/inline/PDF).
- PdfAnnotator : conteneur `overflow-clip` + barre `sticky top-16` → suit le défilement.
- Testé iteration_25 : backend 11/11, e2e OK.

## 2026-06 — Quota Render gratuit (750 h/mois)
- Cause : ping 24/7 (UptimeRobot 5 min) = ~744 h/mois → suspension. Solution documentée (DEPLOIEMENT.md 4.1) : éveil uniquement lun-ven 7 h-17 h (≈240 h) via fenêtres de maintenance UptimeRobot et/ou `keep-awake.yml` (cron `*/10 11-21 * * 1-5`).
- Frontend : `ServerWarmup` (App.js) affiche une bannière « Le serveur démarre… » si `/api/` met > 2,5 s à répondre (réveil Render), puis « Serveur prêt ».
- keep-awake.yml final : `*/5 13-22 * * 1-5` + `*/5 12-22 * * 6` (lun-ven 9h-17h30, sam 8h-17h Est, ≈250 h/mois). UptimeRobot abandonné (fenêtres de maintenance payantes). Reset Render : 1er du mois (UTC).

## 2026-06 — Hébergement à l'école (remplacement de Render)
- Fichiers : `backend/Dockerfile` (uvicorn 4 workers, proxy headers), `backend/.dockerignore`, `docker-compose.yml` (mongo:7 + api + caddy HTTPS auto), `Caddyfile`, `ecole.env.exemple`, `sauvegarde.sh` (mongodump quotidien, 30 j), `mise-a-jour.sh` (git pull + rebuild). `ecole.env` et `sauvegardes/` ignorés par git.
- Guide `DEPLOIEMENT-ECOLE.md` : VM Ubuntu 24.04 recommandée, DNS A, ports 80/443, Docker, config, migration Atlas → local (mongodump/restore), rebranchement SiteGround (workflow site-web input backend_url) + desktop config.json, exploitation, plan B ; annexes Atlas, Cloudflare Tunnel, Windows Server.
- Vérifié : import de server.py avec requirements-prod dans un venv propre ; compose YAML valide. Build Docker non testable ici (pas de Docker dans le pod).
- Guide débutant « Installer le serveur à l'école » : `/app/docs/guide-installation-ecole.html` → `Guide-installation-serveur-ecole.pdf` (20 pages : VM/Ubuntu, SSH, DNS/pare-feu, Docker, jeton GitHub, config, démarrage/HTTPS, migration Atlas, SiteGround/desktop, sauvegardes, quotidien, 12 dépannages, annexes). Servi à `/guide-installation-serveur-ecole.pdf`.
- Ports 80/443 indisponibles : `docker-compose.yml` avec profils `https` (caddy) et `tunnel` (cloudflared, `CF_TUNNEL_TOKEN` dans ecole.env) ; `mise-a-jour.sh` choisit le profil automatiquement. Guide PDF (18 p.) : Étape C = option 1 (ports) / option 2 (Cloudflare Tunnel pas à pas), Étape G avec `--profile`, dépannage 12b.

- 2026-06: Guide installation serveur école (22 pages) — nouveau chapitre C2 : migration DNS SiteGround → Cloudflare (nuage gris, liste de contrôle MX/SPF/DKIM, ne rien supprimer chez SiteGround, retour arrière), dépannage 12a. PDF : /app/docs + /app/frontend/public/guide-installation-serveur-ecole.pdf.

- 2026-06: Aide-mémoire mise à jour (3 pages) — /app/docs/aide-memoire-mise-a-jour.html → PDF, servi à /aide-memoire-mise-a-jour.pdf. Tableau de décision (backend→VM ./mise-a-jour.sh ; frontend→workflow Site web + FTP SiteGround ; desktop→.msi). Variable tunnel renommée TUNNEL_TOKEN (cloudflared la lit nativement). Seed admin tolérant au DuplicateKeyError (4 workers). Déploiement école réel : VM OK, tunnel HEALTHY, api-examen.champagneur.qc.ca → VM, Atlas conservé.

- 2026-06 (iter 26, tests 100%): Dupliquer un examen (POST /exams/{id}/duplicate, bouton CopyPlus sur carte → brouillon « (copie) », nouveau code, fichier GridFS recopié, propriétaire source ajouté aux gestionnaires). Sélection d'élèves dans Suivi (cases + Tout sélectionner) : exports PDF/Word/annotés/ZIP portent sur la sélection. Onglet admin « État du serveur » (GET /admin/health : base, tunnel via API_DOMAIN, disque, sauvegardes /sauvegardes monté ro, SMTP, version GIT_SHA build arg). Scripts VM : sauvegarde.sh (mongodump --uri MONGO_URL, courriel si échec via backend/alerte.py → mailer.send_ops_alert → ADMIN_EMAIL), surveillance.sh (cron 10 min : conteneurs + API locale + https API_DOMAIN, restart tunnel auto, courriel panne/rétabli, état sauvegardes/.etat-surveillance). Workflow site-web.yml : auto sur push frontend/**, vars BACKEND_URL/FTP_DIR, secrets FTP_SERVER/FTP_USERNAME/FTP_PASSWORD → FTP-Deploy-Action (ftps) ; sinon artefact. Aide-mémoire v2 (4 pages) documente tout.
- 2026-06: Mise à jour Windows automatique — workflow desktop-windows.yml auto-incrémente la version (à partir du dernier tag vX.Y.Z), construit et publie une Release GitHub (electron-builder --publish always, publish provider github, releaseType release, latest.yml). main.js : electron-updater (autoDownload, quitAndInstall si !locked, désactivable via config autoUpdate=false). Postes élèves GPO : desktop/deploy/MiseAJour-MonExamEnLigne.ps1 (SYSTEM, compare DisplayVersion registre vs release, msiexec /qn, pas pendant un examen) + Installer-TachePlanifiee.ps1 (tâche au démarrage + 7h15).
- 2026-11: Guide enseignant mis à jour (18 pages) : dupliquer, gestionnaires, plages de disponibilité, sélection d'élèves/exports groupés annotés (PDF/ZIP), diagnostics postes, État du serveur, capacité serveur école.
- 2026-11: Guide PDF ouvrable dans l'app Windows (setWindowOpenHandler autorise les .pdf same-origin hors verrouillage, fenêtre enfant plugins:true). Distribution app Windows par le serveur école : upload chunké admin (POST /admin/desktop/upload/{id}/chunk + finish → GridFS, settings.desktop_release), GET /desktop/latest + /desktop/download publics, GET/DELETE /admin/desktop/release (+ postes en retard). DesktopReleaseCard dans Postes. MiseAJour-MonExamEnLigne.ps1 interroge d'abord le serveur école puis GitHub.
- 2026-11: outils/test-charge.py (httpx, simule N élèves : join + poll 5 s + save 8 s, p95/p99, verdict). Base de l'école migrée Atlas → MongoDB local (203 docs), cron sauvegarde 2h30 + surveillance 10 min en place, alerte courriel testée OK. VM 4 vCPU/7 Go → ~1000 élèves simultanés.
- 2026-11: Couche de texte sélectionnable sur les PDF (pdf.js getTextContent → spans transparents positionnés, lib/pdf.js extractTextItems + TextLayer dans PdfAnnotator ; active quand aucun outil n'est choisi ; .lockdown autorise la sélection dans .pdf-text-layer) → lecture WordQ/Lexibar. Badge « PDF numérisé » si aucun texte.
- 2026-11: Surligner/souligner la sélection (markSelection : getClientRects → marques par ligne). OCR automatique des PDF numérisés au téléversement (pymupdf détecte l'absence de texte → ocrmypdf fra+eng en tâche de fond, file.ocr none|pending|done|failed|unavailable, POST /exams/{id}/file/ocr pour réessayer ; OcrStatus dans FilePanel avec polling). Dockerfile : apt ocrmypdf tesseract-ocr-fra/eng ; pymupdf dans requirements-prod.
- 2026-11: Barre PDF : boutons « Sélectionner » (mode par défaut, surbrillance au survol via .pdf-text-layer.is-active) et « Lire / Arrêter » (Web Speech API, voix fr-CA Windows, actif quand une sélection existe dans le PDF).
- 2026-11: Réglage d'examen pdf_read_aloud (défaut true) → bouton Lire du PDF optionnel (SettingsPanel, ExamBody → PdfAnnotator readAloud).
- 2026-11: Couche texte PDF refaite avec pdf.js renderTextLayer (polices/ascent réels, --scale-factor), items remis en ordre de lecture (readingOrder), sélection pilotée (caretRangeFromPoint + mot le plus proche, Range programmatique, pointer capture). Bug corrigé : tâche renderTextLayer précédente non annulée au resize → spans dupliqués en désordre → sélection éparpillée. Testé sur PDF réel HIS1_CH2.
- 2026-11: Marques (surligner/souligner la sélection) calculées depuis la géométrie PDF des mots (itemRect via Util.transform, fractions de caractères pour les bouts), spans tagués data-i → alignement exact au texte imprimé.
- 2026-11: Couche texte : échelle mesurée sur la largeur réelle du calque (ResizeObserver) au lieu de width-32 → plus de dérive verticale/horizontale (sélection bleue = texte imprimé à 1 px près).

## 2026-06 — Outils par défaut, verrouillage total, suppression du temps (desktop 1.3.0)
- Antidote/WordQ/Lexibar cochés par défaut (backend `ExamSettings` + `ExamBuilder`).
- Temps supprimé partout : `deadline_of` retourne toujours None, champ durée retiré, `ExamTimer` plus affiché, panneau « temps supp. », colonne % temps du roster, textes « Il reste X minutes » retirés. Backend accepte encore `duration_minutes` (ignoré).
- Electron : `applyLock()` — kiosk + alwaysOnTop + non minimisable/fermable + skipTaskbar, `globalShortcut` sur Alt+Tab/Win/Ctrl+Esc/Alt+F4…, `blur/minimize/hide` → `reclaimFocus()` qui ramène la fenêtre sauf si l'avant-plan est un outil permis (WordQ/Lexibar/Antidote). Sortie uniquement par code d'urgence (Ctrl+Alt+Shift+U). Limite : Ctrl+Alt+Suppr reste géré par Windows (GPO).
- Journal sorties : Electron envoie `exit-attempt` (raison) → preload `onExitAttempt` → StudentExam émet `exit_attempt` (compté, dans COUNTED/COUNTED_EVENTS, libellé « Tentative de sortie bloquée », regroupé sous « Autre fenêtre ou application » dans ActivitySummary).
- Guide enseignant régénéré (17 p.) : durée/temps supp. retirés, outils par défaut, encadré « Verrouillage total ».
- 1.3.1 : `desktop/verrou-clavier.ps1` = hook clavier bas niveau (WH_KEYBOARD_LL via PowerShell/C#) lancé par `startKeyHook()` pendant le verrouillage ; bloque Alt+Tab, Win, Alt/Ctrl+Échap, Alt+F4, Alt+Espace, Win+… et écrit `BLOCK <raison>` → envoyé au renderer comme `exit_attempt`. Se termine seul si Electron disparaît. `reclaimFocus` force alwaysOnTop brièvement (contourne le verrou de premier plan Windows). Ctrl+Alt+Suppr reste impossible à bloquer (SAS noyau).
- 1.3.2 : log 1.3.1 montrait READY mais aucun BLOCK → hook retiré silencieusement par Windows (délai >300 ms au 1er appel, JIT PowerShell). Correctif : pré-JIT (PrepareMethod + appels à blanc), sortie console déplacée hors du callback (file + timer), réinstallation du hook toutes les 2 s, priorité haute, `LowLevelHooksTimeout=5000` (HKCU) écrit au démarrage, ligne ALIVE/min dans le log.
- 1.3.3 : `reassertKiosk()` (toggle kiosk/fullscreen + moveTop, alwaysOnTop temporaire) appelé sur `focus`, dans `reclaimFocus`, et via `powerMonitor` (unlock-screen/resume) → la barre des tâches disparaît d'elle-même au retour de Ctrl+Alt+Suppr/Annuler.
- 1.3.4 : reassertKiosk() aussi à l'entrée en verrouillage (80/500/1500 ms) → barre des tâches masquée dès le « Commencer » sans clic.
- 1.3.5 : barre des tâches (Shell_TrayWnd + secondaires) masquée par le processus verrou pendant l'examen (re-masquée toutes les 2 s), restaurée à la sortie (Taskbar(true) côté PS si fin propre + restoreTaskbar() côté Electron à l'arrêt/quit). Après lancement WordQ/Lexibar, reassertKiosk à 1,2 s et 2,5 s.

## 2026-06 — Teams simplifié (Workflows webhook)
- Méthode principale = lien « flux de travail » Teams (Power Automate Workflows, canal OU clavardage de groupe), payload Adaptive Card enveloppe `type:message`. Courriel de canal relégué en « autre méthode ».
- Nouveau champ `Exam.teams_webhook` (validé https) + `POST /exams/{id}/teams-test` (propriétaire/gestionnaire). `notify_help_teams` publie aussi sur le lien de l'examen. Toute personne membre du canal/clavardage voit l'alerte.
- `TeamsLinkField.jsx` (étapes), `TeamsSettings.jsx` refondu, section Teams dans ExamBuilder (onglet général). Erreurs de test renvoyées en 400 (l'ingress remplace les 502 par du HTML).
- Teams méthode B (sans admin) : objet courriel préfixé « [MonExam] » ; flux Power Automate « Lorsqu'un nouveau courriel arrive (V3) » filtre [MonExam] → « Publier un message dans une conversation ou un canal » (clavardage de groupe). Étapes dans TeamsLinkField.jsx (EMAIL_STEPS).
- Ciblage par examen : `Exam.alert_key` (8 car., généré à la création/duplication, ou à la 1re lecture pour les anciens examens) + `Exam.relay_email`. Une seule alerte courriel relais par demande, objet `[MonExam:CLÉ] …` ; courriels personnels restent `[MonExam] …` (pas de doublon dans le flux filtré sur la clé). `POST /exams/{id}/relay-test`. UI : `ExamRelayField` + étiquette copiable + étapes Power Automate.
- Pivot final Teams : relay_email = adresse courriel du canal Teams standard (par examen). Étapes + dépannage admin (Intégration de la messagerie, domaines SMTP autorisés, canaux privés sans adresse) dans TeamsLinkField.jsx.
- Heure des alertes d'aide : LOCAL_TZ (APP_TIMEZONE, défaut America/Toronto) au lieu de l'heure du conteneur (UTC → +5 h).
- Anti-triche + outils (WordQ/Lexibar/Antidote permis) : copier/couper hors zone de réponse (lecture de la question/PDF par WordQ) n'est plus bloqué ni compté → journalisé clipboard_tool ; coller hors zone ignoré silencieusement ; dans la zone de réponse inchangé (clipboard_tool avec texte collé pour relecture).
- 1.3.6 : faux « exit_attempt: changement de fenêtre » (clic WordQ puis retour rapide : le contrôle PowerShell arrivait après le retour, avant-plan = examen). reclaimFocus : abandon si win.isFocused() ou si l'avant-plan est l'app elle-même ; le motif blur n'émet plus jamais exit-attempt (seuls hook clavier, minimize, hide le font).

## 2026-06 — Documents multiples (max 5) + consigne visible
- Backend : `extra_files` (liste) sur l'examen ; `build_file_doc()` partagé ; routes `POST/DELETE/GET /exams/{id}/files[/{fid}]`, `GET /student/files/{fid}` ; OCR généralisé (`extra=True`, positional `$`) ; `retry_ocr?file_id=` ; duplication clone les extras ; suppression d'examen purge les extras ; `public_exam` expose `extra_files`. Document principal requis avant les extras ; MAX_EXAM_FILES=5.
- Frontend : `ExtraFilesPanel.jsx` (éditeur), `DocTabs.jsx` (onglets élève, Document 1 = principal avec son rendu existant, suivants = DocumentViewer), `DocumentViewer` prop `selectable` (texte Word sélectionnable quand WordQ/Lexibar/Antidote permis), `OcrStatus` prop `extra`. Consigne (`writing_prompt`) désormais affichée aussi en mode PDF « écrire dans le document ».
- Titres d'onglets : champ `label` (≤40 car.) sur file/extra_files via `PATCH /exams/{id}/files/{primary|fid}` ; `TabLabelInput.jsx` dans FilePanel/ExtraFilesPanel ; DocTabs affiche label || filename. Guide enseignant régénéré (18 p.) : onglets/5 documents (p.8), Teams par adresse de canal + compte membre (p.14).
- DocTabs : tous les documents restent montés (grid-area 1/1, inactifs en visibility:hidden) → position de lecture/défilement conservée par onglet.
- Rafraîchissement 8 s des onglets : le polling remplaçait exam → nouvel objet file → effet DocumentViewer rejoué. Fix : deps stables (id/filename/kind) + fetchBlob mémorisé par document (ExtraDoc).
- Écriture dans les documents supplémentaires (mode inline) : `session.extra_work = {fileId: {annotations: [...]} | {html}}` (AnswersIn, save/submit). DocTabs props editable/extraWork/onWork/readOnly ; ExtraDoc rend PdfAnnotator (pdf) ou RichEditor (docx, préchargé avec le HTML du fichier) ; mode inline+docx principal : l'éditeur principal est l'onglet 1. Enseignant : SessionDetail affiche les onglets en lecture seule + bouton « PDF annoté · <nom> » par PDF extra ; CopyContent exporte les textes/HTML des extras. Test iteration_27 : 100 %. pdf.js : fs par défaut 0.018 si absent (fix testing agent).
- Barre d'onglets DocTabs sticky (top 69px sous l'en-tête 65px, z-30, fond translucide).
- Onglets collants : la barre d'outils PdfAnnotator (sticky) recouvrait les onglets → top calc(65px + var(--doc-tabs-h)) fourni par DocTabs (58px si >1 doc), z-index onglets 30 > toolbar 20. Vérifié par capture après défilement.

## 2026-06 — Correctifs : app 1.3.7, police/taille, Chrome
- Desktop 1.3.7 : plus de quitAndInstall au lancement (cause des fermetures à l'ouverture sur les postes sans droits : l'installateur échouait après la fermeture). autoUpdate désactivé par défaut (config.json) — distribution par GPO ; si activé, l'installation se fait seulement à la fermeture.
- RichEditor : sélecteurs Police (Verdana par défaut, Arial, Calibri, Tahoma, Trebuchet, Georgia, Times, Comic Sans) et Taille (12–28 pt, 14 par défaut), mémorisés par poste (localStorage) ; .ProseMirror hérite police/taille. ExamBody : bouton « Agrandir la zone » (largeur 1500px, mémorisé).
- Chrome : login renvoie aussi `access_token` ; api.js l'envoie en Authorization Bearer (sessionStorage) en plus du cookie → fonctionne même si Chrome bloque les cookies tiers/SameSite=None.

## 2026-06 — Aperçu élève + export PDF groupé
- `ExamPreview.jsx` (route `/enseignant/examens/:id/apercu`) : rend ExamBody avec les données enseignant (fichiers via /exams/{id}/file[s]), état local non sauvegardé, bandeau ambre « Aperçu élève » + outils permis. Bouton « Voir comme l'élève » dans ExamBuilder (enregistre d'abord).
- Export « Toutes/Sélection (PDF) » : pages blanches causées par la hauteur max du canvas html2canvas quand toutes les copies étaient rendues ensemble. `exportPdfMany` : un PDF par copie (clone sans page-break) fusionnés avec pdf-lib, progression « PDF i/n… ».
- Rouvrir en lot : POST /exams/{id}/sessions/reopen {session_ids:[]} (vide = toutes les remises) ; bouton reopen-bulk-btn dans Results (AlertDialog). RichEditor : @tiptap/extension-text-align (gauche/centre/droite/justifié) sur paragraphes et titres.

## 2026-06 — Examens en cours (admin)
- `sessions.last_seen` mis à jour à chaque poll élève (GET /student/session, statut in_progress). `exam_activity()` : élèves actifs < 10 min groupés par examen (titre, code, enseignant) ; exposé dans `/admin/health.activity` et `GET /admin/live`. Carte « Examens en cours » en tête de l'État du serveur : rouge = ne pas mettre à jour (liste des examens), vert = OK.

## 2026-06 — Documents de lecture non remis
- `extraHasWork` / `workedExtras` (lib/tools.js) : un document supplémentaire compte comme « travaillé » si PDF avec ≥1 annotation, ou Word dont le texte diffère de l'original. Appliqué dans SessionDetail (onglets + boutons PDF annoté, note « n document(s) de lecture non modifié(s), non inclus ») et CopyContent (exports PDF/Word). Testé iteration_31 (tout passe).
- Suivi (Results.jsx) : `docProgress` → badge « n/X documents annotés » sous chaque élève (examens document inline) ; pastille rouge à côté du nom + badge rouge si 0 document annoté. Vérifié par capture (0/3, 1/3, 2/3).

## 2026-06 — SMTP de secours (Office 365)
- mailer.py : `smtp_servers()` lit SMTP_* (principal) et SMTP2_* (secours, défaut smtp.office365.com:587, expéditeur SMTP2_FROM ou SMTP2_USERNAME) ; `send_mail` essaie le principal puis bascule sur le secours. `GET /admin/mail-status` renvoie `servers`; `POST /admin/mail-test {server}` envoie un test à l'admin connecté (400 si échec). Comptes admin : liste des serveurs + bouton « Tester ». ecole.env.exemple mis à jour.
- desktop/package.json : publish.releaseType = prerelease (les vieilles versions ≤1.3.6 n'utilisent que /releases/latest → plus de fermeture auto si toutes les releases sont marquées pre-release).

## 2026-06 — Groupe « Examen décembre / juin »
- app_settings key `exam_group` {members, active}. `exam_access` est désormais async : membres du groupe = gestionnaires de tous les examens si `active`, sinon des examens avec `group_exam: true` (case par examen, champ ExamIn). `help_recipient_ids` inclut les membres quand le groupe s'applique. Routes : GET /exam-group (enseignants, avec member_names), PUT /admin/exam-group. UI : HelpSettings (section ExamGroupSettings), ExamBuilder (ExamGroupToggle, verrouillée+cochée quand l'admin a activé globalement). Vérifié : membre voit 39 examens quand actif, 0 quand inactif.

## 2026-06 — Lexibar (desktop 1.3.8)
- main.js : `--force-renderer-accessibility`, `enable-features=UiaProvider`, `app.setAccessibilitySupportEnabled(true)` → l'arbre d'accessibilité Chromium est exposé à Lexibar (prédiction + lecture). config.json : processus et chemins de recherche Lexibar élargis (Haylem*, Program Files (x86)\*, LOCALAPPDATA\Programs\*). package.json 1.3.8. Aucun changement à l'auto-update (toujours désactivé) : 1.3.7 continue de fonctionner.
- Lexibar 1.3.11 : findExe/discover excluent les désinstalleurs (NOT_APP regex) et préfèrent les exe portant le nom du processus ; UiaProvider retiré (plantage au démarrage en 1.3.9/1.3.10) ; `"accessibility": false` dans ProgramData config.json désactive le forçage.
- Lexibar 1.3.12 : protection de capture (setContentProtection) désactivée par défaut quand un logiciel d'aide est permis (config `contentProtection: true/false` force) ; hook PS signale les touches injectées (INJ vk) si `logInjectedKeys: true`. Hypothèse: Lexibar lit par Ctrl+C injecté + presse-papiers (cf. SEB #1284) ; test Chrome demandé à l'utilisateur pour isoler Electron vs page web.
- Lexibar 1.3.13 : exécutable renommé `chrome.exe` (build.executableName) car Lexibar reconnaît l'application par nom de processus (fonctionne dans Chrome, pas dans MonExamEnLigne.exe). main.js : SELF_EXE/isSelf (chemin), scanForbidden/taskkill excluent notre propre chemin pour ne pas nous auto-détecter/tuer ; foregroundProcess renvoie "nom|chemin".
- 1.3.14 : config ProgramData `uia: true/false` (enable/disable-features UiaProvider), `accessibilityMode` (valeur de --force-renderer-accessibility). Lexibar fonctionne en 1.3.13 (chrome.exe) sauf prédiction figée au 1er mot → test UIA demandé.
- Diagnostic Lexibar : Chrome suit les mots, app 1.3.14 (sans config) figée au 1er mot → différence moteur (Electron 33). 1.3.15 : addFeature fusionne enable/disable-features (bug : appendSwitch remplaçait la liste d'Electron, cassait Lexibar). Test demandé : config.json {"uia": true}. Plan B : monter Electron (UIA par défaut).
- Plan B Lexibar (1.3.16) : Electron ^45.7.0 (Chromium 156, UIA natif) + electron-builder ^26.18, workflow node 22, console-message compat nouvelle signature. UIA forcé via config n'a pas réglé la prédiction figée sur Electron 33.
- ✅ Utilisateur confirme : 1.3.16 (Electron 45) règle Lexibar (prédiction suit les mots + lecture). Version de référence pour postes Lexibar.

## 2026-12 — Éditeur façon Word, clavier, outils (desktop 1.3.17)
- RichEditor : ruban à onglets Accueil/Insertion (components/editor/Ribbon.jsx, ToolbarBits.jsx, extensions.js). Ajouts : barré, indice/exposant, couleur texte (palette), surlignage multicolore, effacer mise en forme, retrait ±, interligne (attribut paragraphe), tableau 3×3 (+/- ligne/colonne, supprimer), ligne horizontale. Police/taille : appliquées à la sélection si elle existe (mémorisée au focus du select), sinon défaut global. `shouldRerenderOnTransaction: true`.
- Desktop : `keyboard-layouts` / `set-keyboard` (LoadKeyboardLayout + WM_INPUTLANGCHANGEREQUEST vers la fenêtre), KeyboardPicker dans ExamTopBar (Electron seulement), disposition initiale restaurée à la fin (quit-app / déverrouillage).
- Outils : bringToFront énumère toutes les fenêtres visibles des processus de l'outil ou de son dossier et force l'avant-plan (AttachThreadInput+Alt) ; focus-tool relance le programme si fermé ; fenêtres de configuration (même dossier que l'outil) tolérées par reclaimFocus ; hideTaskbar() sans vol de focus remplace reassertKiosk après lancement ; outils web : popup.focus().
- PdfAnnotator : zone de texte créée jusqu'à la marge droite (w = min(0.95 − x, 0.92)) + poignée de redimensionnement horizontal (annotation-resize-{i}). Export pdf.js utilise déjà a.w.
- pdf.js readingOrder : ordre de lecture par blocs/colonnes (segments séparés par une gouttière > 1,6×fh, rattachés au bloc aligné au-dessus ; items blancs ignorés). La sélection multi-lignes reste dans la colonne/l'encadré.

## 2026-12 — Correcteur orthographique + grammatical (LanguageTool)
- docker-compose : service `languagetool` (erikvl87/languagetool, port 8010 interne, Xmx 1,5 Go). ecole.env : `LANGUAGETOOL_URL=http://languagetool:8010` (preview : api.languagetool.org, public, limité).
- Backend : `GET /spell/status`, `POST /spell/check {text, language}` (session élève X-Session-Token ou jeton enseignant) → matches {offset,length,message,detail,kind spelling|grammar,replacements}. ExamSettings.spell_language (fr-CA|en-CA|auto).
- Frontend : extension Tiptap `SpellCheck` (components/editor/spellcheck.js : décorations .sp-miss rouge / .sp-gram bleu, vérification 1,2 s après la frappe) + `SpellPopover` (suggestions cliquables, Ignorer). Actif si settings.browser_spellcheck (renommé « Correcteur orthographique et grammatical » + langue dans SettingsPanel). Natif navigateur désactivé.

## 2026-12 — Crayon (dessin libre) PDF et Word
- components/student/InkLayer.jsx : InkLayer (SVG, points normalisés x/W,y/W, modes pen/eraser, vectorEffect non-scaling) + PenTools (Crayon, Gomme, 4 couleurs). PDF : annotations kind "pen" {points,color,size,page} rendues par page, exportées dans pdf.js (drawLine). Word supplémentaire : work.strokes (DocxWork dans DocTabs) ; Word principal inline : strokes dans session.annotations (kind pen). Vues enseignant/export : InkedHtml (DocTabs) superpose les traits sur le HTML. extraHasWork compte les traits.

## 2026-12 — Applications intruses en arrière-plan (desktop 1.3.18)
- main.js : foregroundProcess renvoie aussi le hwnd ; reclaimFocus sur « blur » identifie la fenêtre qui a volé le focus : si ce n'est ni l'examen ni un outil permis → hideIntruder (ShowWindow SW_MINIMIZE), rappel de l'examen, IPC `background-app` (nom du processus). preload : onBackgroundApp.
- useAntiCheat : événement `background_app` (non compté, libellé « Application en arrière-plan (masquée) ») ; en Electron, le blur attend 2,5 s et est ignoré si une intrusion vient d'être signalée ou si le focus est revenu.
- Intrus : fermés d'office (taskkill /PID /T /F) sauf processus système (SYSTEM_SAFE) et `config.neverClose` (winlab, veyon, lanschool…) → réduits seulement. Événement `background_app` « fermée ». StudentExam : toast « vous permet maintenant » corrigé (toolsRef au lieu de `data` périmé dans l'intervalle).

## 2026-12 — Export PDF annoté fidèle à l'écran
- Cause du décalage : export en Helvetica (pdf-lib) alors que l'écran utilise Public Sans → espaces/largeurs différents, retours à la ligne différents (élèves qui alignent des mots avec des espaces dans une grande zone).
- pdf.js : police Public Sans embarquée (public/fonts/PublicSans-Regular.ttf, @pdf-lib/fontkit), découpe `wrapLike` identique au textarea (pre-wrap), ligne de base calculée avec ascent/descent de la police et interligne 1,3, padding proportionnel. Repli Helvetica si la police ne charge pas.
- DocTabs : position de défilement de la page mémorisée par onglet (scrollMemo) ; au changement d'onglet, retour à la position propre au document (ou au haut du document la 1re fois). Vérifié : doc1 2500 → doc2 101 → doc2 1301 → doc1 2500.
- Zoom : components/student/ZoomCtl.jsx (60–200 %). PDF : largeur du cahier 900×zoom px avec défilement horizontal (annotations/couche texte normalisées, inchangées) ; aussi en lecture enseignant. Éditeur : CSS `zoom` sur EditorContent (affichage seulement, HTML sauvegardé inchangé), contrôle dans le ruban.

## 2026-12 — Tableau de bord : recherche, vue admin, zoom mémorisé
- Zoom : `useStoredZoom(key)` (localStorage monexam_zoom_pdf / _editor), partagé entre documents et conservé après rafraîchissement.
- Dashboard : recherche (titre, code, matière, propriétaire ; insensible aux accents/casse), case admin « Tous les examens de l'école » (`GET /exams?all=1`, champ `admin_only` → carte avec suppression seulement). `DELETE /exams/{id}` autorisé à l'admin pour tout examen. Groupe « Examen décembre / juin » : vérifié 39 examens visibles quand actif → 0 après décochage (créateurs non affectés).

## 2026-12 — Ouverture/fermeture automatiques par plage horaire
- `auto_schedule()` (boucle 60 s au démarrage + à chaque liste d'examens) : brouillon avec plage → `open` + `auto_opened` au début de la plage ; examen auto-ouvert → `closed` quand toutes les plages sont finies et aucune session in_progress vue depuis 10 min. Examens ouverts manuellement : jamais fermés automatiquement. Dashboard : mentions « Ouverture automatique… » / « Ouvert automatiquement… » ; WindowsEditor : note. Testé : draft→open, reste open avec élève actif, →closed sans élève.
- `POST /sessions/{id}/submit` (enseignant/gestionnaire) : remet une copie in_progress/locked avec les dernières réponses sauvegardées (événement « Copie remise par l'enseignant »). Bouton « Remettre pour l'élève » dans la copie (SubmitSessionButton, TeacherControls.jsx). Testé : submit → submitted, 2e appel refusé, reopen OK.
- Volume (desktop 1.3.19) : IPC `volume` up/down/mute via keybd_event VK_VOLUME_* (5 pressions ≈ 10 %) ; VolumeCtl dans ExamTopBar (Electron seulement, testids volume-down/mute/up-btn).
- Dashboard : bouton-filtre « Voir les examens en cours » (live-exams-filter-btn, compteur) basé sur `active_count` (sessions in_progress vues < 10 min, calculé dans list_exams) ; carte : « n élève(s) en train de composer ».
- Carte « Examens en cours » : bouton +/− par examen → liste des copies non remises (in_progress/locked) avec pastille verte (actif) ou grise (inactif), statut, # élève, heure « vu ». Données `pending`/`pending_total` dans exam_activity().
- Carte « Examens en cours » : bouton « Remettre pour l'élève » par copie non remise (live-submit-{code}-{i}), confirmation, rafraîchit la carte. `POST /sessions/{id}/submit` autorisé à l'admin pour toute copie.
- `DELETE /admin/users/{id}[?transfer=true]` : refuse (409) si le compte possède des examens, sauf transfert à l'admin connecté (teacher_id réassigné) ; retire l'utilisateur des managers/help_recipients/groupe/surveillants par défaut. Bouton « Supprimer » + dialogue (DeleteUserButton, Users.jsx). Testé par curl.

## 2026-12 — Présences + rôle Secrétariat ; Antidote dans les PDF
- Antidote : lib/antidote.js généralisé (AgentTexteurGeneric + tiptapAdapter + textareaAdapter) ; PdfAnnotator : barre « Dictionnaires / Guides / Corriger avec Antidote » agissant sur la zone de texte PDF active (visible quand Connectix est dispo dans l'app Windows).
- Présences : ExamIn.attendance_roster (liste de noms ; repli sur la classe) ; collection `attendance` {exam_id,date,period AM|PM,name,status,marked_by…} ; GET/PUT /exams/{id}/attendance (dates dérivées des plages, période par défaut selon l'heure de la plage, « connecté » si session démarrée à cette date/période) ; GET /secretariat/attendance (filtres date/période/statut). Rôle `secretary` : current_teacher bloque tout sauf /api/secretariat et /api/auth ; redirection /secretariat côté front ; exclu de /teachers. UI : onglet « Présences » dans Results (AttendancePanel), champ liste dans ExamBuilder, page Secretariat (imprimer, CSV). Testé iteration_33 ; correctifs : course de requêtes (reqId), badge/toggle rôle Secrétariat, secrétaires hors listes gestionnaires.
- Secrétariat v2 : filtres enseignant/examen (listes dérivées des présences + examens planifiés à la date), export PDF (exportPdf + classes pdf-only / print:hidden via body.pdf-exporting), bloc « examens planifiés sans présences » (`pending`) avec « Envoyer un rappel » → POST /secretariat/remind (courriel à l'enseignant + gestionnaires, journal dans attendance_reminders). Admin : lien « Présences » dans la barre enseignant, mêmes droits que le secrétariat (current_secretary).
- Guide enseignant (décembre 2026, 22 p.) : sections 3/4/5/6/8/9/11 mises à jour (recherche, examens en cours, ouverture auto, liste présences, éditeur façon Word, correcteur, crayon, zoom, clavier/volume, intrusions, Remettre pour l'élève, réouverture en lot), nouvelles sections 14 Présences et 15 Administrateurs, FAQ Lexibar/correcteur. PDF régénéré via chromium → frontend/public/guide-enseignant.pdf.
- Fiches 1 page : docs/fiche-secretariat.html/.pdf (lettre portrait) et docs/fiche-eleve.html/.pdf (lettre paysage, 6 cartes) → frontend/public ; liens « Fiche d'aide » (en-tête Secrétariat) et « Fiche élève » (barre enseignant).
- Correctifs : impression Secrétariat (index.css `body:not(.print-allowed)` masqué à l'impression ; la page ajoute `print-allowed`) ; barre Antidote PDF : cible résolue via `document.activeElement` / `textarea[data-ann-id]` (l'autoFocus de la zone ne déclenchait pas onFocus), bouton « Corriger avec Antidote » vert lisible.

## 2026-12 — Remise automatique (desktop 1.3.20)
- Backend : `POST /student/submit-auto?reason=` (X-Session-Token, remet avec la dernière sauvegarde, événement « Remise automatique : … », champ `auto_submitted`) ; `ExamSettings.auto_submit_minutes` (défaut 20, 0 = off) ; `auto_submit_idle()` dans la boucle 60 s : sessions in_progress/locked d'examens ouverts sans poll depuis N min (champ last_seen requis).
- Desktop : IPC `exam-state` {active, token, api} ; `autoSubmit(reason)` via net.request sur powerMonitor shutdown / session-end et before-quit (preventDefault puis quit) ; quit-app après remise désactive. StudentExam : setExamState + `pagehide` → fetch keepalive (Electron seulement). SettingsPanel : réglage minutes.
- Dialogue « Remettre » : pour un PDF annoté en ligne, remplace « 0 mots » par « Travail dans le document : n zone(s)/marque(s)/trait(s) » (prop annotationCount) ; le compte de mots reste pour rédaction, Word inline et réponses à part.
- Présences par liste de classe : ExamIn.attendance_class_id (repli class_id, puis ancienne liste manuelle) + attendance_exempt [noms]. ExamBuilder : sélecteur de classe + cases « Exempté » par élève. AttendancePanel : badge Exempté, pas de bouton Absent, statut par défaut `exempt`, Présent possible. Secrétariat : statut/filtre/compteur « Exemptés ». Vérifié par API et captures.
- Classes : admin peut lister/créer/modifier les classes d'un enseignant (`GET/POST /classes?teacher_id=`, own_class ouvert à l'admin ; sélecteur « gérer les classes de » dans Classes.jsx). Présences multi-listes : ExamIn.attendance_class_ids (repli attendance_class_id → class_id → liste manuelle), roster avec `group` (nom de classe), colonne Classe dans AttendancePanel quand > 1 liste. Guide mis à jour.
- Import de listes (admin) : GET /admin/classes/template (xlsx gabarit + instructions, openpyxl), POST /admin/classes/import (xlsx/csv ; colonnes Courriel enseignant·Classe·Élève·Matricule ; remplace la liste homonyme ; erreurs listées). UI dans Classes.jsx (ImportClasses). Duplication : POST /exams/{id}/duplicate accepte {title} ; documents supplémentaires clonés même sans document principal ; invite de nom dans le Dashboard. Guide mis à jour.
- Duplication multiple : POST /exams/{id}/duplicate {groups:[…]} → un examen « Titre — groupe » par groupe (clone_exam factorisé). DuplicateDialog.jsx (Une copie / Un examen par groupe) remplace le prompt. Guide §12 mis à jour.
- ⚠️ Prod Docker installe `backend/requirements-prod.txt` (pas requirements.txt) : toute nouvelle dépendance doit y être ajoutée (openpyxl ajouté).
