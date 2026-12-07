# my-first-mcp

A simple MCP server with one tool, `add_numbers`, that adds two numbers.

## Usage

Add this to your MCP client config (for example Claude Desktop):

```json
{
  "mcpServers": {
    "my-first": {
      "command": "npx",
      "args": ["-y", "@rajan21045/my-first-mcp"]
    }
  }
}
```

## Tools

- `add_numbers`: adds two numbers (`a`, `b`)
- `get_weather`: gets the current weather for a city (`city`)
- `get_forecast`: gets a 1–7 day daily forecast for a city (`city`, `days`)
- `get_air_quality`: gets current AQI and pollutant levels for a city (`city`)

The weather and air-quality tools use the free Open-Meteo API and do not require an API key. Air pollutant concentrations are reported in µg/m³.