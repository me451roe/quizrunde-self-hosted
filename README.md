# Quizrunde

Quizrunde ist eine selbst hostbare Live-Quiz-App mit QR-Beitritt, privaten Host-Bibliotheken und Rangliste. Hosts melden sich an. Gäste spielen per PIN oder QR-Code im Browser mit.

**[Aktuelle Version und ZIP-Download](https://github.com/me451roe/quizrunde-self-hosted/releases/latest)** · **[Installation mit Microsoft-SSO](#installation)**

## Installation

Du brauchst Docker Compose und eine HTTPS-Adresse, die Hosts und Gäste erreichen. Hosts melden sich mit Microsoft Entra ID oder einem anderen OpenID-Connect-Anbieter an.

1. Das ZIP von der Release-Seite entpacken und im Projektordner `cp .env.example .env` ausführen.
2. In `.env` `PUBLIC_ORIGIN` auf die eigene HTTPS-Adresse setzen. Für Microsoft drei Werte aus der [Entra-App-Registrierung](docs/MICROSOFT-SSO.md) übernehmen. Als Web-Rücksprungadresse die eigene URL mit `/auth/callback` hinterlegen.
3. **Mit vorhandenem HTTPS-Proxy** `docker compose up -d --build --wait` starten. Den Proxy auf `http://127.0.0.1:3000` weiterleiten und den ursprünglichen `Host`-Header weiterreichen. Bei einem Proxy in Docker die Dienste über ein gemeinsames internes Netz verbinden und auf Port 3000 des Quizrunde-Containers weiterleiten.
4. **Auf einem Server mit freien Ports 80 und 443** alternativ `docker compose --profile https up -d --build --wait` starten. Caddy besorgt und erneuert das Zertifikat. Dafür muss die Domain auf den Server zeigen und müssen beide Ports von außen erreichbar sein.
5. Die eigene HTTPS-Adresse öffnen, als Host anmelden und eine Runde starten. Den QR-Code mit einem zweiten Gerät testen.

Compose bindet den Anwendungsport standardmäßig nur an Loopback. `GET /healthz` prüft den Betrieb. Ein einzelner Node-Prozess verwaltet die SQLite-Daten und den Live-Spielstand. Die Daten bleiben im Volume `quiz-data` bei Updates und `docker compose down` erhalten. Eine vollständige externe Sicherung umfasst SQLite und den Ordner `media`. Die App erstellt regelmäßig SQLite-Snapshots unter `/data/backups` auf demselben Volume.

[Caddy HTTPS-Dokumentation](https://caddyserver.com/docs/automatic-https)

### Weitere OpenID-Connect-Anbieter

Für einen Anbieter wie Keycloak `OIDC_ISSUER` auf dessen Issuer-URL setzen und Client-ID und Secret angeben. Der Client braucht `client_secret_post`, Authorization Code mit PKCE S256, die Scopes `openid profile` und die exakte Web-Rücksprungadresse aus Schritt 2. `OIDC_SIGN_IN_LABEL` legt den sichtbaren Anbieternamen fest. Registrierung, OTP und Passkeys werden beim Identitätsanbieter eingerichtet. Quizrunde legt für zugelassene Identitäten nach der ersten Anmeldung ein Host-Konto an.

[Keycloak Server Administration Guide](https://www.keycloak.org/docs/latest/server_admin/index.html)

## Designs, Logo und Freigaben

Im Quiz-Editor stehen **Standard**, **Christmas Spark** und **Summer Club** mit Vorschau zur Wahl. Das Design wird pro Quiz gespeichert und gilt für Host und Teilnehmende in der gestarteten Runde.

- Für ein eigenes Installationslogo `QUIZ_BRAND_NAME` setzen, die Datei im Ordner `branding` ablegen und beispielsweise `QUIZ_BRAND_LOGO_FILE=/branding/logo.svg` eintragen. Das Quizrunde-Zeichen ist die Voreinstellung.
- Pro Quiz können Hosts das Installationslogo, das Quizrunde-Zeichen, ein eigenes hochgeladenes Logo oder eine Anzeige ohne Logo wählen.
- Zum Teilen kopiert der empfangende Host seine **Freigabe-ID** aus **Konto**. Der Besitzer trägt sie in **Teilen** beim Quiz ein. Der Empfänger kann eine eigene Live-Runde starten. Bearbeitung, weitere Freigaben und Löschen bleiben beim Besitzer. Ein Widerruf wirkt für neue Runden. Bereits gestartete Spiele behalten ihren Stand.

## MCP für GitHub Copilot

Im **Konto** einen Quizrunde-Token erstellen und den HTTPS-Endpunkt `/mcp` verbinden. Der Token ist standardmäßig lesend und kann zusätzlich Erstellen und Bearbeiten erlauben. Er wird einmal gezeigt, läuft nach sieben Tagen ab und ist widerrufbar. Die Tools greifen auf die eigenen Quizze des ausstellenden Kontos zu. `QUIZ_ENABLE_MCP=false` deaktiviert den Endpunkt.

[Copilot-, VS-Code- und OpenAI-Konfiguration](docs/MCP.md)

## Entwicklung und Quiz-Import

- Ohne Docker mit Node.js 24 bereitstellen. `npm ci` installiert die Abhängigkeiten und `npm start` liest die lokale `.env`. Dafür einen beschreibbaren Datenpfad und bei Bedarf `BIND=127.0.0.1` konfigurieren.
- `npm test` startet die Spiel- und SQLite-Regressionstests.
- Ein Quiz als JSON mit `title`, `language`, `questions` und optional `id` importieren. Nach dem ersten Login des Ziel-Hosts die Freigabe-ID aus dem Konto kopieren. Lokal `node --env-file-if-exists=.env import-quiz.mjs <freigabe-id> <datei.json>` verwenden. In Docker die Datei mit `docker compose cp <datei.json> quizrunde:/tmp/quiz.json` kopieren und `docker compose exec quizrunde node import-quiz.mjs <freigabe-id> /tmp/quiz.json` ausführen. Referenzierte Bilder müssen im Medienordner der Zielinstanz vorhanden sein.

Quizrunde steht unter der MIT-Lizenz. Die Bibliothek zur QR-Erstellung enthält die MIT-Lizenz von Project Nayuki.
