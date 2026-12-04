# Microsoft-SSO mit Entra ID

1. Im Microsoft Entra Admin Center unter **App registrations → New registration** eine App für **Accounts in this organizational directory only** erstellen.
2. Unter **Authentication** die Plattform **Web** wählen und genau `https://<eure-domain>/auth/callback` als Redirect-URI eintragen. Die Adresse vor `/auth/callback` muss `PUBLIC_ORIGIN` entsprechen.
3. Aus **Overview** die Directory (tenant) ID und die Application (client) ID übernehmen. Unter **Certificates & secrets → Client secrets** ein Secret erstellen und den **Wert** in der Server-Konfiguration hinterlegen.
4. In der **Enterprise application** die Zuweisung verlangen und die vorgesehenen Hosts oder Gruppen zuweisen. Für MFA bzw. Microsoft Authenticator die Conditional-Access-Richtlinie eurer IT auf diese Anwendung anwenden.
5. Quizrunde starten. Den Login mit einem zugewiesenen Konto und den Beitritt als Gast in einem privaten Browserfenster prüfen.

Die Serverdatei `.env` enthält diese Felder. `OIDC_ISSUER` bleibt für Entra leer.

```dotenv
PUBLIC_ORIGIN=https://quiz.example.org
ENTRA_TENANT_ID=<directory-tenant-id>
OIDC_CLIENT_ID=<application-client-id>
OIDC_CLIENT_SECRET=<client-secret-value>
```

Die App nutzt OpenID Connect mit Authorization Code und PKCE. Microsoft prüft die Anmelderichtlinie des Tenants. Quizrunde identifiziert Hosts über die bestätigte Anbieteridentität und braucht keine Microsoft-Graph-Berechtigungen. Schütze die `.env` als Server-Geheimnis und erneuere das Client-Secret vor seinem Ablauf. Quizrunde-Sitzungen gelten bis zu acht Stunden. Separat ausgestellte MCP-Tokens sind bis zu sieben Tage gültig und im Konto widerrufbar.

[Microsoft Entra App-Registrierung](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app) · [Redirect-URI](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri) · [Zuweisung und MFA](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/tutorial-manage-access-security)
