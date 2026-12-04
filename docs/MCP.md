# Quizrunde mit GitHub Copilot verbinden

Das Protokoll ist MCP Streamable HTTP. Die URL ist `https://quiz.example.org/mcp`. VS Code oder Copilot CLI müssen die URL aus ihrer Laufzeit erreichen können. Für eine interne Instanz funktioniert das etwa aus dem Firmennetz. Der cloudbasierte Copilot benötigt eine von seiner Laufzeit erreichbare Adresse.

Der Zugang wird in Quizrunde unter **Konto → GitHub Copilot / MCP** ausgestellt. Verwende den Lesetoken für `list_quizzes` und `get_quiz`. Ein Schreibtoken stellt außerdem `create_quiz` und `update_quiz` bereit. Bearbeitungen prüfen `expected_updated` aus dem letzten Lesezugriff. MCP bietet keine Freigabe-, Account- oder Hosting-Tools. Bei ausgetretenen Benutzern können bestehende App-Sitzungen und Tokens bis zum Ablauf weiter gelten. Tokens im Konto widerrufen oder den MCP-Endpunkt für die Instanz deaktivieren.

## GitHub Copilot in VS Code und Copilot CLI

In VS Code **Chat: Open Customizations → MCP Servers** öffnen. Für die portable Copilot-Konfiguration sowie in Copilot CLI das folgende Muster verwenden. `QUIZRUNDE_MCP_TOKEN` in der Umgebung des Prozesses oder des Remote-Hosts bereitstellen.

```json
{
  "mcpServers": {
    "quizrunde": {
      "type": "http",
      "url": "https://quiz.example.org/mcp",
      "headers": {
        "Authorization": "Bearer ${QUIZRUNDE_MCP_TOKEN}"
      },
      "tools": ["list_quizzes", "get_quiz"]
    }
  }
}
```

Für einen bewusst eingerichteten Schreibzugang die beiden Schreibtools ergänzen. VS Codes editorverwaltete MCP-Konfiguration ist eine eigene Variante. Sie verwendet `servers` und kann separat einen maskierten `inputs`-Dialog nutzen. Der portable Copilot-Harness liest Tokens über die Umgebung.

[VS Code MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) · [GitHub Copilot CLI MCP](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers)

## GitHub Copilot Cloud Agent

Für Repository-weiten Zugriff unter **Settings → Copilot → MCP servers** den gleichen Eintrag mit einem Agents Secret verwenden. Beispiel für den Header in der Konfiguration.

```json
{
  "Authorization": "Bearer ${COPILOT_MCP_QUIZRUNDE_TOKEN}"
}
```

Für gemeinsam verwendete Agents Secrets einen getrennten, lesenden Quizrunde-Zugang mit den dafür vorgesehenen Quizzen nutzen. Den Tokenwert im Secret ablegen, damit er nicht im Repository landet.

[GitHub: Configure MCP servers for your repository](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/configure-mcp-servers)

## OpenAI-Clients

Codex unterstützt diesen Endpunkt per `bearer_token_env_var`. In der Responses API kann der Quizrunde-Token über `authorization` des MCP-Tools übergeben werden. Ein direkt in ChatGPT installierter Custom Connector benötigt die MCP-OAuth-Integration von ChatGPT. Der statische Copilot-Token ist dafür ungeeignet.

[Codex MCP](https://learn.chatgpt.com/docs/extend/mcp) · [OpenAI Responses API MCP](https://developers.openai.com/api/docs/guides/tools-connectors-mcp) · [ChatGPT Plugin-Authentifizierung](https://developers.openai.com/plugins/build/auth)
