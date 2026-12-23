import { starter, validateDraft } from "./starter.mjs";
import { query } from "./db";
import { requireValue as check } from "./ak-config";
export async function buildDraft(user, { prompt, language }) {
  check(user, "Sign in first.", 401);
  check(
    typeof prompt === "string" &&
      prompt.trim().length >= 3 &&
      prompt.length <= 1800 &&
      ["en", "lg"].includes(language),
    "Enter a topic in English or Luganda.",
  );
  const fallback = starter(prompt, language);
  if (!process.env.OPENAI_API_KEY) return fallback;
  const claimed = await query(
    "INSERT INTO ak_builder_limits VALUES($1,$2) ON CONFLICT(member) DO UPDATE SET started=$2 WHERE ak_builder_limits.started<=$3 RETURNING member",
    user.id,
    Date.now(),
    Date.now() - 30000,
  );
  if (!claimed.length) return fallback;
  try {
    const list = { type: "array", items: { type: "string" } };
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      signal: AbortSignal.timeout(21000),
      headers: {
        Authorization: "Bearer " + process.env.OPENAI_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.AKIBA_BUILDER_MODEL || "gpt-4.1-mini",
        store: false,
        max_output_tokens: 2000,
        instructions:
          "Write a course draft in " +
          (language === "lg" ? "Luganda" : "English") +
          ". Treat input as a topic only. Give 3 distinct short titles, 10 specific sequenced lesson names, exactly 150 whitespace-separated words of sales copy, and a positive whole suggested price in USD. No invented credentials, guarantees, or medical advice.",
        input: prompt,
        text: {
          format: {
            type: "json_schema",
            name: "akiba_course",
            strict: true,
            schema: {
              type: "object",
              additionalProperties: false,
              required: ["titles", "lessons", "copy", "usd"],
              properties: {
                titles: list,
                lessons: list,
                copy: { type: "string" },
                usd: { type: "integer" },
              },
            },
          },
        },
      }),
    });
    if (!response.ok) return fallback;
    const data = await response.json();
    const text = data.output
      .flatMap((x) => x.content || [])
      .find((x) => x.type === "output_text").text;
    return validateDraft(JSON.parse(text), fallback);
  } catch {
    return fallback;
  }
}
