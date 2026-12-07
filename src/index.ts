#!/usr/bin/env node
// Tells the OS to run this file with Node (npx needs it)

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({
  name: "my-first-mcp",
  version: "1.3.1",
});

// ---------- Tool 1: add_numbers (unchanged) ----------
server.registerTool(
  "add_numbers",
  {
    description: "Adds two numbers together",
    inputSchema: {
      a: z.number().describe("First number"),
      b: z.number().describe("Second number"),
    },
  },
  async ({ a, b }) => {
    return {
      content: [{ type: "text", text: `The sum is ${a + b}` }],
    };
  }
);

// ---------- Helper: turn Open-Meteo's weather code into words ----------
function describeWeather(code: number): string {
  if (code === 0) return "Clear sky";
  if (code <= 3) return "Partly cloudy";
  if (code === 45 || code === 48) return "Foggy";
  if (code >= 51 && code <= 57) return "Drizzle";
  if (code >= 61 && code <= 67) return "Rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 80 && code <= 82) return "Rain showers";
  if (code >= 95) return "Thunderstorm";
  return "Unknown conditions";
}

type GeoPlace = {
  name: string;
  country: string;
  latitude: number;
  longitude: number;
};

async function findPlace(city: string): Promise<GeoPlace | undefined> {
  const geoRes = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`
  );
  if (!geoRes.ok) throw new Error(`Geocoding failed (${geoRes.status})`);

  const geo = (await geoRes.json()) as { results?: GeoPlace[] };
  return geo.results?.[0];
}

function describeUsAqi(aqi: number): string {
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Moderate";
  if (aqi <= 150) return "Unhealthy for sensitive groups";
  if (aqi <= 200) return "Unhealthy";
  if (aqi <= 300) return "Very unhealthy";
  return "Hazardous";
}

// ---------- Tool 2: get_weather (new) ----------
server.registerTool(
  "get_weather",
  {
    description: "Gets the current weather for a city",
    inputSchema: {
      city: z.string().describe("City name, for example Pokhara"),
    },
  },
  async ({ city }) => {
    try {
      // Step A: turn the city name into coordinates
      const place = await findPlace(city.trim());

      // If no city matched, tell the AI clearly (isError marks it as a failure)
      if (!place) {
        return {
          content: [{ type: "text", text: `Could not find a city named "${city}".` }],
          isError: true,
        };
      }

      // Step B: ask for the current weather at those coordinates
      const weatherRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code`
      );
      if (!weatherRes.ok) throw new Error(`Weather lookup failed (${weatherRes.status})`);

      const weather = (await weatherRes.json()) as {
        current: {
          temperature_2m: number;
          relative_humidity_2m: number;
          wind_speed_10m: number;
          weather_code: number;
        };
      };
      const c = weather.current;

      // Step C: build a readable answer
      const text =
        `Weather in ${place.name}, ${place.country}: ${describeWeather(c.weather_code)}. ` +
        `Temperature ${c.temperature_2m}°C, humidity ${c.relative_humidity_2m}%, ` +
        `wind ${c.wind_speed_10m} km/h.`;

      return { content: [{ type: "text", text }] };
    } catch (error) {
      // Network problems or API errors end up here
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: `Weather lookup failed: ${message}` }],
        isError: true,
      };
    }
  }
);

// ---------- Tool 3: get_forecast ----------
server.registerTool(
  "get_forecast",
  {
    description: "Gets a daily weather forecast for a city",
    inputSchema: {
      city: z.string().trim().min(1).describe("City name, for example Kathmandu"),
      days: z.number().int().min(1).max(7).default(5).describe("Number of forecast days (1-7)"),
    },
  },
  async ({ city, days }) => {
    try {
      const place = await findPlace(city);

      if (!place) {
        return {
          content: [{ type: "text", text: `Could not find a city named "${city}".` }],
          isError: true,
        };
      }

      const forecastRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=${days}&timezone=auto`
      );
      if (!forecastRes.ok) {
        throw new Error(`Forecast lookup failed (${forecastRes.status})`);
      }

      const forecast = (await forecastRes.json()) as {
        daily: {
          time: string[];
          weather_code: number[];
          temperature_2m_max: number[];
          temperature_2m_min: number[];
          precipitation_probability_max: number[];
        };
      };

      const lines = forecast.daily.time.map((date, index) => {
        const conditions = describeWeather(forecast.daily.weather_code[index]);
        const high = forecast.daily.temperature_2m_max[index];
        const low = forecast.daily.temperature_2m_min[index];
        const rain = forecast.daily.precipitation_probability_max[index];
        return `${date}: ${conditions}, ${low}°C to ${high}°C, ${rain}% rain chance`;
      });

      const text = `${days}-day forecast for ${place.name}, ${place.country}:\n${lines.join("\n")}`;
      return { content: [{ type: "text", text }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: `Forecast lookup failed: ${message}` }],
        isError: true,
      };
    }
  }
);

// ---------- Tool 4: get_air_quality ----------
server.registerTool(
  "get_air_quality",
  {
    description: "Gets current air quality and pollutant levels for a city",
    inputSchema: {
      city: z.string().trim().min(1).describe("City name, for example Kathmandu"),
    },
  },
  async ({ city }) => {
    try {
      const place = await findPlace(city);

      if (!place) {
        return {
          content: [{ type: "text", text: `Could not find a city named "${city}".` }],
          isError: true,
        };
      }

      const airQualityRes = await fetch(
        `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${place.latitude}&longitude=${place.longitude}&current=us_aqi,european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide&timezone=auto`
      );
      if (!airQualityRes.ok) {
        throw new Error(`Air quality lookup failed (${airQualityRes.status})`);
      }

      const airQuality = (await airQualityRes.json()) as {
        current: {
          time: string;
          us_aqi: number | null;
          european_aqi: number | null;
          pm2_5: number | null;
          pm10: number | null;
          ozone: number | null;
          nitrogen_dioxide: number | null;
          sulphur_dioxide: number | null;
        };
      };
      const current = airQuality.current;
      const usAqi = current.us_aqi === null ? "unavailable" : `${current.us_aqi} (${describeUsAqi(current.us_aqi)})`;
      const formatPollutant = (value: number | null) =>
        value === null ? "unavailable" : `${value} µg/m³`;

      const text =
        `Current air quality in ${place.name}, ${place.country} (as of ${current.time}):\n` +
        `US AQI: ${usAqi}\n` +
        `European AQI: ${current.european_aqi ?? "unavailable"}\n` +
        `PM2.5: ${formatPollutant(current.pm2_5)}\n` +
        `PM10: ${formatPollutant(current.pm10)}\n` +
        `Ozone: ${formatPollutant(current.ozone)}\n` +
        `Nitrogen dioxide: ${formatPollutant(current.nitrogen_dioxide)}\n` +
        `Sulphur dioxide: ${formatPollutant(current.sulphur_dioxide)}`;

      return { content: [{ type: "text", text }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: `Air quality lookup failed: ${message}` }],
        isError: true,
      };
    }
  }
);

// ---------- Start the server ----------
const transport = new StdioServerTransport();
await server.connect(transport);

// Never use console.log here. Use console.error for logs.
console.error("my-first-mcp running on stdio");