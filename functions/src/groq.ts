import { loadDecryptedSecrets } from "./reddit";
import { PostType, SubredditRule, WarmupPhaseInfo } from "./types";

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "llama-3.3-70b-versatile";

export interface DraftInput {
  subreddit: string;
  topic: string;
  type: PostType;
  rules: SubredditRule[];
  phase: WarmupPhaseInfo;
  isPromotional?: boolean;
  productName?: string;
  productDescription?: string;
  parentPostTitle?: string;
  parentPostBody?: string;
}

export interface DraftOutput {
  title: string;
  body: string;
  model: string;
  phaseNotice: string;
}

export async function generateGroqDraft(input: DraftInput): Promise<DraftOutput> {
  const { groqApiKey } = await loadDecryptedSecrets();
  if (!groqApiKey) {
    throw new Error("Groq API key is not configured. Add it on the Setup screen.");
  }

  const rulesBlock =
    input.rules.length > 0
      ? input.rules
          .map(
            (r, idx) =>
              `${idx + 1}. ${r.shortName}${r.description ? `: ${r.description.slice(0, 220)}` : ""}`
          )
          .join("\n")
      : "No specific rules cached — follow standard Reddit etiquette (Reddiquette), stay on-topic, and avoid self-promotion.";

  const allowPromo = Boolean(input.isPromotional && input.phase.canMentionProduct);

  const phaseInstructions = (() => {
    switch (input.phase.phase) {
      case 1:
        return "PHASE 1 (Days 1–4, Read-Only): The account is still warming up and cannot publish yet. Draft a purely educational, curiosity-driven practice post with ZERO links and ZERO product/brand mentions.";
      case 2:
        return "PHASE 2 (Days 5–8, Text Posts Only): Write a genuine discussion, question, or personal takeaway text post. STRICTLY NO links, NO URLs, NO domain names, and NO product or brand mentions of any kind.";
      case 3:
        return "PHASE 3 (Days 9–14, Helpful Commenting): Write a concise, genuinely helpful, empathetic comment or non-promotional text post that directly helps the community. STRICTLY NO links, NO URLs, and NO product or brand mentions.";
      case 4:
        return allowPromo
          ? `PHASE 4 (Day 15+, 90/10 Rule — Subtle Mention Allowed): You may naturally and transparently mention "${input.productName || "the tool"}" (${input.productDescription || "user's project"}) ONLY as a brief, honest aside after providing substantial standalone value. Never sound like an ad, press release, or sales pitch.`
          : "PHASE 4 (Day 15+, Non-Promotional Contribution): Write a purely helpful, community-first post or comment that builds trust. Do NOT mention any product, tool, or brand.";
    }
  })();

  const systemPrompt = [
    "You are an authentic, experienced Reddit community member helping draft a natural post or comment.",
    "Voice & Style Guidelines:",
    "- Write like a real person talking to peers on Reddit — conversational, grounded, specific, and concise.",
    "- Match the culture, vocabulary, and formatting conventions of the target subreddit.",
    "- NEVER use marketing buzzwords, corporate hype, exclamation-heavy hooks, clickbait titles, or AI clichés (avoid 'game-changer', 'revolutionary', 'excited to share', 'delve', 'landscape', 'leverage', 'unlock').",
    "- Strictly obey every subreddit rule provided.",
    `- ${phaseInstructions}`,
    "",
    'Respond ONLY with a valid JSON object matching: { "title": string, "body": string }.',
    input.type === "comment"
      ? 'For comments, set "title" to an empty string "" and put the comment text in "body".'
      : 'For posts, write a natural, non-clickbait Reddit title in "title" and the post text in "body".',
  ].join("\n");

  const userLines = [
    `Target Subreddit: r/${input.subreddit.replace(/^r\//i, "")}`,
    `Content Type: ${input.type}`,
    `Warm-up Phase: Phase ${input.phase.phase} (${input.phase.name}, Day ${input.phase.dayNumber})`,
    `Topic / Angle: ${input.topic}`,
    "",
    "Subreddit Rules:",
    rulesBlock,
  ];

  if (input.type === "comment" && input.parentPostTitle) {
    userLines.push(
      "",
      `Parent Post Title: ${input.parentPostTitle}`,
      input.parentPostBody
        ? `Parent Post Excerpt: ${input.parentPostBody.slice(0, 600)}`
        : ""
    );
  }

  const response = await fetch(GROQ_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${groqApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      temperature: 0.75,
      max_tokens: 900,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userLines.filter(Boolean).join("\n") },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Groq API error (HTTP ${response.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{
      message?: { content?: string };
    }>;
  };

  const rawContent = data.choices?.[0]?.message?.content?.trim();
  if (!rawContent) {
    throw new Error("Groq returned an empty response.");
  }

  let parsed: { title?: string; body?: string } = {};
  try {
    parsed = JSON.parse(rawContent) as { title?: string; body?: string };
  } catch {
    // Fallback if model wrapped JSON in markdown fences
    const match = rawContent.match(/\{[\s\S]*\}/);
    if (match) {
      parsed = JSON.parse(match[0]) as { title?: string; body?: string };
    } else {
      parsed = { title: input.type === "comment" ? "" : input.topic, body: rawContent };
    }
  }

  return {
    title: input.type === "comment" ? "" : (parsed.title ?? "").trim(),
    body: (parsed.body ?? "").trim(),
    model: GROQ_MODEL,
    phaseNotice: `Drafted for Phase ${input.phase.phase} (${input.phase.name}, Day ${input.phase.dayNumber}).`,
  };
}
