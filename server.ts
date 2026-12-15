import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const FAST_MODEL = "gemini-3.5-flash-lite";

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error("GEMINI_API_KEY_MISSING");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes("GEMINI_API_KEY_MISSING") || raw.includes("API_KEY_INVALID")) {
    return {
      status: 400,
      message:
        "مفتاح Gemini API غير مضبوط أو غير صالح. يرجى التأكد من إعداده في لوحة Settings > Secrets.",
    };
  }
  if (raw.includes("PERMISSION_DENIED") || raw.includes("403")) {
    return {
      status: 403,
      message: "تم رفض الصلاحية لمفتاح Gemini API. يرجى التحقق من المفتاح في Settings > Secrets.",
    };
  }
  if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429")) {
    return {
      status: 429,
      message: "تم تجاوز حد الطلبات المؤقت لواجهة الذكاء الاصطناعي. انتظر قليلاً ثم أعد المحاولة.",
    };
  }
  return {
    status: 500,
    message: `تعذر إتمام التوليد عبر الذكاء الاصطناعي: ${raw}`,
  };
}

function resolveModelAndConfig(fastMode = true): {
  model: string;
  thinking_level: "minimal" | "low";
} {
  return {
    model: FAST_MODEL,
    thinking_level: fastMode ? "minimal" : "low",
  };
}

interface ModelInteractionInput {
  model: string;
  thinkingLevel: "minimal" | "low";
  input:
    | string
    | Array<{ type: "image"; mime_type: string; data: string } | { type: "text"; text: string }>;
  system_instruction?: string;
  store?: boolean;
  response_format?: {
    type: "text";
    mime_type: "application/json";
    schema: Record<string, unknown>;
  };
}

async function runInteractionWithRetry(
  params: ModelInteractionInput
): Promise<{ output_text?: string }> {
  const ai = getAiClient();
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await ai.interactions.create({
        model: params.model,
        input: params.input,
        system_instruction: params.system_instruction,
        generation_config: {
          thinking_level: params.thinkingLevel,
          max_output_tokens: 8192,
        },
        store: params.store,
        response_format: params.response_format,
        stream: false,
      });
      return res as { output_text?: string };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes("429") || msg.includes("503") || msg.includes("500") || msg.includes("fetch");
      if (!isTransient || attempt === 2) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  throw lastError;
}

interface ImageInput {
  mimeType?: string;
  data?: string;
  pageNumber?: number;
}

function buildMultimodalInput(
  promptText: string,
  images?: ImageInput[]
): string | Array<{ type: "image"; mime_type: string; data: string } | { type: "text"; text: string }> {
  const validImages = (images ?? []).filter(
    (img): img is { mimeType: string; data: string; pageNumber?: number } =>
      Boolean(img && img.data && img.mimeType)
  );
  if (validImages.length === 0) {
    return promptText;
  }
  const blocks: Array<{ type: "image"; mime_type: string; data: string } | { type: "text"; text: string }> =
    validImages.slice(0, 5).map((img) => ({
      type: "image",
      mime_type: img.mimeType,
      data: img.data,
    }));
  blocks.push({ type: "text", text: promptText });
  return blocks;
}

function parseJsonSafely(rawText: string): {
  dictationItems: unknown[];
  questions: unknown[];
} | null {
  try {
    const cleaned = rawText
      .trim()
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    if (!cleaned) return null;
    const obj = JSON.parse(cleaned);
    return {
      dictationItems: Array.isArray(obj.dictationItems) ? obj.dictationItems : [],
      questions: Array.isArray(obj.questions) ? obj.questions : [],
    };
  } catch {
    return null;
  }
}

function buildAssessmentPromptAndSchema(body: {
  sourceText?: string;
  images?: ImageInput[];
  config: Record<string, unknown>;
  selectedVocab?: Array<{ word: string; arabicMeaning: string }>;
}) {
  const { sourceText = "", config, selectedVocab = [] } = body;

  const modeLabels: Record<string, string> = {
    full_exam: "امتحان شامل",
    daily_quiz: "كويز تسميع سريع للحصة",
    homework: "ورقة واجب منزلي",
    vocab_drill: "تدريب كلمات ومفردات",
    remediation: "ورقة علاجية لنقاط الضعف",
  };

  const typeLabels: Record<string, string> = {
    mcq: "اختيار من متعدد",
    definitions: "تعريفات",
    synonyms_antonyms: "مترادفات ومتضادات",
    prepositions: "حروف جر ومتلازمات",
    error_correction: "تصحيح الخطأ",
    fill_blank: "أكمل الفراغ",
    true_false: "صح أم خطأ",
    translation: "ترجمة مقالية",
    essay: "أسئلة مقالية",
    writing_prompt: "كتابة فقرة",
  };

  const mode = String(config.mode || "daily_quiz");
  const easyCount = Math.max(0, Number(config.easyCount) || 0);
  const mediumCount = Math.max(0, Number(config.mediumCount) || 0);
  const hardCount = Math.max(0, Number(config.hardCount) || 0);
  const totalQuestionsTarget = Math.max(1, easyCount + mediumCount + hardCount);

  const dictationCount = Math.max(0, Number(config.dictationCount) || 0);
  const dailyMcqCount = Math.max(0, Number(config.dailyMcqCount) || 0);
  const dailyTranslationCount = Math.max(0, Number(config.dailyTranslationCount) || 0);
  const expectedQuestions =
    mode === "daily_quiz"
      ? Math.max(1, dailyMcqCount + dailyTranslationCount)
      : totalQuestionsTarget;

  const selectedTypes: string[] =
    Array.isArray(config.selectedTypes) && config.selectedTypes.length > 0
      ? config.selectedTypes.map(String)
      : ["mcq"];

  const vocabContext =
    Array.isArray(selectedVocab) && selectedVocab.length > 0
      ? `\nكلمات المعلم المختارة:\n${selectedVocab
          .slice(0, 25)
          .map((v) => `${v.word}=${v.arabicMeaning}`)
          .join(" | ")}`
      : "";

  const dictationDirText =
    config.dictationDirection === "en_to_ar"
      ? "prompt=الكلمة الإنجليزية، answer=المعنى العربي"
      : "prompt=الكلمة العربية، answer=الكلمة الإنجليزية";

  const countSpec =
    mode === "daily_quiz"
      ? `أنشئ حتماً مصفوفتين كاملتين وغير فارغتين:
1) questions: أنشئ بالضبط ${dailyMcqCount} سؤال mcq + ${dailyTranslationCount} سؤال translation (المجموع ${dailyMcqCount + dailyTranslationCount} سؤال).
2) dictationItems: أنشئ بالضبط ${dictationCount} عنصر (${dictationDirText}).`
      : `أنشئ حتماً:
1) questions: أنشئ بالضبط ${totalQuestionsTarget} سؤال (${easyCount} easy، ${mediumCount} medium، ${hardCount} hard) من الأنواع: ${selectedTypes
          .map((t) => `${t}(${typeLabels[t] || t})`)
          .join("، ")}.
2) dictationItems: ${
          dictationCount > 0
            ? `أنشئ بالضبط ${dictationCount} عنصر (${dictationDirText}).`
            : "اجعلها مصفوفة فارغة []."
        }`;

  const customCmd = String(config.customInstruction || "").trim();

  const prompt = `${customCmd ? `أمر المعلم المباشر (له الأولوية في الموضوع والأعداد): ${customCmd}\n` : ""}النوع: ${modeLabels[mode] || mode} | الدرس: ${config.unitTopic || "حسب الطلب"} | اللغة: ${
    config.outputLanguage === "en"
      ? "English"
      : config.outputLanguage === "ar"
      ? "العربية"
      : "ثنائي اللغة"
  }${config.includeTraps ? " | أضف فخاخ امتحان شائعة (isTrap:true)" : ""}${
    config.weakTopicsInput ? ` | نقاط الضعف: ${config.weakTopicsInput}` : ""
  }
${countSpec}${vocabContext}

قواعد الإخراج الصارمة:
- لا تترك مصفوفة questions فارغة أبداً.
- options: 4 خيارات نصية للـ mcq/definitions/synonyms_antonyms/prepositions (بدون أ/ب أو A/B)، أو ["صح","خطأ"]/["True","False"] للـ true_false، أو [] للمقالي والترجمة وأكمل الفراغ.
- correctAnswer: يطابق نص أحد الخيارات حرفياً عند وجود options.
- explanation: سطر واحد قصير جداً (أقل من 10 كلمات) يوضح السبب.
- points: ${Number(config.pointsPerObjective) || 1} للموضوعي و ${Number(config.pointsPerEssay) || 2} للمقالي والترجمة.
- writingLines: 2 للترجمة، 3 للمقالي، 5 للفقرة.

المحتوى:
${String(sourceText).slice(0, 12000) || "اعتمد على الصور أو طلب المعلم مباشرة."}`;

  const schema: Record<string, unknown> = {
    type: "object",
    properties: {
      questions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            type: {
              type: "string",
              enum: [
                "mcq",
                "definitions",
                "synonyms_antonyms",
                "prepositions",
                "error_correction",
                "fill_blank",
                "true_false",
                "translation",
                "essay",
                "writing_prompt",
              ],
            },
            difficulty: { type: "string", enum: ["easy", "medium", "hard"] },
            topic: { type: "string" },
            prompt: { type: "string" },
            underlinedPart: { type: "string" },
            options: { type: "array", items: { type: "string" } },
            correctAnswer: { type: "string" },
            explanation: { type: "string" },
            points: { type: "number" },
            isTrap: { type: "boolean" },
            translationDirection: { type: "string", enum: ["ar_to_en", "en_to_ar"] },
            writingLines: { type: "integer" },
          },
          required: [
            "type",
            "difficulty",
            "topic",
            "prompt",
            "options",
            "correctAnswer",
            "explanation",
            "points",
          ],
        },
      },
      dictationItems: {
        type: "array",
        items: {
          type: "object",
          properties: {
            prompt: { type: "string" },
            answer: { type: "string" },
            points: { type: "number" },
          },
          required: ["prompt", "answer", "points"],
        },
      },
    },
    required: ["questions", "dictationItems"],
  };

  return { prompt, schema, expectedQuestions };
}

const app = express();
app.use(express.json({ limit: "30mb" }));

app.post("/api/extract-vocab", async (req, res) => {
  try {
    const {
      sourceText = "",
      images = [],
      unitTopic = "",
      pageRangeLabel = "",
      outputLanguage = "bilingual",
      count = 16,
    } = req.body ?? {};

    if (
      !String(sourceText).trim() &&
      (!Array.isArray(images) || images.length === 0) &&
      !String(unitTopic).trim()
    ) {
      res.status(400).json({ error: "يرجى إدخال نص الدرس أو اسم الوحدة أو رفع صفحات كتاب أولاً." });
      return;
    }

    const prompt = `استخرج أهم ${Math.min(30, Math.max(8, Number(count) || 16))} كلمة ومفردة أساسية.
الموضوع: ${unitTopic || "غير محدد"} | الصفحات: ${pageRangeLabel || "غير محدد"} | اللغة: ${outputLanguage}
النص:
${String(sourceText).slice(0, 12000) || "استخرج المفردات الأساسية للوحدة المذكورة."}`;

    const interaction = await runInteractionWithRetry({
      model: FAST_MODEL,
      thinkingLevel: "minimal",
      input: buildMultimodalInput(prompt, images),
      system_instruction:
        "استخرج المفردات التربوية بدقة وسرعة في JSON صالح فقط.",
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            vocabulary: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  word: { type: "string" },
                  partOfSpeech: { type: "string" },
                  arabicMeaning: { type: "string" },
                  difficulty: { type: "string", enum: ["easy", "medium", "hard"] },
                },
                required: ["word", "partOfSpeech", "arabicMeaning", "difficulty"],
              },
            },
          },
          required: ["vocabulary"],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{"vocabulary":[]}');
    res.json({ vocabulary: Array.isArray(parsed.vocabulary) ? parsed.vocabulary : [] });
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.post("/api/generate-assessment-stream", async (req, res) => {
  try {
    const {
      sourceText = "",
      images = [],
      config,
      selectedVocab = [],
    } = req.body ?? {};

    if (!config) {
      res.status(400).json({ error: "إعدادات التوليد مفقودة." });
      return;
    }

    const hasImages = Array.isArray(images) && images.length > 0;
    const hasCustomCommand = Boolean(String(config.customInstruction || "").trim());
    const hasTopic = Boolean(String(config.unitTopic || "").trim());

    if (!String(sourceText).trim() && !hasImages && !hasCustomCommand && !hasTopic) {
      res.status(400).json({ error: "يرجى كتابة ما تريد توليده أو إدخال نص الدرس أو رفع صفحات كتاب." });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const ai = getAiClient();
    const { model, thinking_level } = resolveModelAndConfig(config.fastMode !== false);
    const { prompt, schema, expectedQuestions } = buildAssessmentPromptAndSchema({
      sourceText,
      images,
      config,
      selectedVocab,
    });
    const multimodalInput = buildMultimodalInput(prompt, images);

    const stream = await ai.interactions.create({
      model,
      input: multimodalInput,
      system_instruction:
        "أنت مولد اختبارات سريعة ودقيقة للمعلمين. التزم بالأعداد والمخطط JSON دون أي نص إضافي.",
      generation_config: {
        thinking_level,
        max_output_tokens: 8192,
      },
      store: false,
      stream: true,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema,
      },
    });

    let fullText = "";
    for await (const event of stream) {
      if (event.event_type === "step.delta" && event.delta.type === "text" && event.delta.text) {
        fullText += event.delta.text;
        res.write(`data: ${JSON.stringify({ chunk: event.delta.text })}\n\n`);
      }
    }

    let parsed = parseJsonSafely(fullText);
    if (parsed) {
      parsed.questions = parsed.questions.filter(
        (q): q is Record<string, unknown> =>
          Boolean(q && typeof q === "object" && typeof (q as Record<string, unknown>).prompt === "string" && String((q as Record<string, unknown>).prompt).trim())
      );
      parsed.dictationItems = parsed.dictationItems.filter(
        (d): d is Record<string, unknown> =>
          Boolean(d && typeof d === "object" && typeof (d as Record<string, unknown>).prompt === "string" && String((d as Record<string, unknown>).prompt).trim())
      );
    }

    // Guarantee questions are never silently empty or truncated
    if (!parsed || (expectedQuestions > 0 && parsed.questions.length === 0)) {
      const recoveryPrompt =
        parsed && parsed.dictationItems.length > 0 && expectedQuestions > 0
          ? `${prompt}\n\nتنبيه هام: تم توليد كلمات التسميع، والمطلوب الآن توليد مصفوفة questions كاملة (${expectedQuestions} سؤال على الأقل) وعدم تركها فارغة أبداً.`
          : prompt;
      const recovery = await runInteractionWithRetry({
        model,
        thinkingLevel: "low",
        input: buildMultimodalInput(recoveryPrompt, images),
        system_instruction:
          "أنت مولد اختبارات دقيقة للمعلمين. أنشئ مصفوفة questions كاملة ومطابقة للأعداد المطلوبة في JSON صالح.",
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema,
        },
      });
      const recovered = parseJsonSafely(recovery.output_text || "");
      if (recovered) {
        recovered.questions = recovered.questions.filter(
          (q): q is Record<string, unknown> =>
            Boolean(q && typeof q === "object" && typeof (q as Record<string, unknown>).prompt === "string" && String((q as Record<string, unknown>).prompt).trim())
        );
        recovered.dictationItems = recovered.dictationItems.filter(
          (d): d is Record<string, unknown> =>
            Boolean(d && typeof d === "object" && typeof (d as Record<string, unknown>).prompt === "string" && String((d as Record<string, unknown>).prompt).trim())
        );
        parsed = {
          questions: recovered.questions.length > 0 ? recovered.questions : parsed?.questions || [],
          dictationItems:
            recovered.dictationItems.length > 0
              ? recovered.dictationItems
              : parsed?.dictationItems || [],
        };
      }
    }

    if (
      !parsed ||
      (expectedQuestions > 0 && parsed.questions.length === 0) ||
      (parsed.questions.length === 0 && parsed.dictationItems.length === 0)
    ) {
      res.write(
        `data: ${JSON.stringify({ error: "لم يتم توليد أسئلة صالحة، يرجى المحاولة مرة أخرى." })}\n\n`
      );
      res.end();
      return;
    }

    res.write(`data: ${JSON.stringify({ done: true, assessment: parsed })}\n\n`);
    res.end();
  } catch (err) {
    const { status, message } = formatApiError(err);
    if (!res.headersSent) {
      res.status(status).json({ error: message });
    } else {
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
    }
  }
});

app.post("/api/generate-assessment", async (req, res) => {
  try {
    const {
      sourceText = "",
      images = [],
      config,
      selectedVocab = [],
    } = req.body ?? {};

    if (!config) {
      res.status(400).json({ error: "إعدادات التوليد مفقودة." });
      return;
    }

    const hasImages = Array.isArray(images) && images.length > 0;
    const hasCustomCommand = Boolean(String(config.customInstruction || "").trim());
    const hasTopic = Boolean(String(config.unitTopic || "").trim());

    if (!String(sourceText).trim() && !hasImages && !hasCustomCommand && !hasTopic) {
      res.status(400).json({ error: "يرجى كتابة ما تريد توليده أو إدخال نص الدرس أو رفع صفحات كتاب." });
      return;
    }

    const { model, thinking_level } = resolveModelAndConfig(config.fastMode !== false);
    const { prompt, schema, expectedQuestions } = buildAssessmentPromptAndSchema({
      sourceText,
      images,
      config,
      selectedVocab,
    });
    const multimodalInput = buildMultimodalInput(prompt, images);

    const interaction = await runInteractionWithRetry({
      model,
      thinkingLevel: thinking_level,
      input: multimodalInput,
      system_instruction:
        "أنت مولد اختبارات سريعة ودقيقة للمعلمين. التزم بالأعداد والمخطط JSON دون أي نص إضافي.",
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema,
      },
    });

    let parsed = parseJsonSafely(interaction.output_text || "");
    if (parsed) {
      parsed.questions = parsed.questions.filter(
        (q): q is Record<string, unknown> =>
          Boolean(q && typeof q === "object" && typeof (q as Record<string, unknown>).prompt === "string" && String((q as Record<string, unknown>).prompt).trim())
      );
      parsed.dictationItems = parsed.dictationItems.filter(
        (d): d is Record<string, unknown> =>
          Boolean(d && typeof d === "object" && typeof (d as Record<string, unknown>).prompt === "string" && String((d as Record<string, unknown>).prompt).trim())
      );
    }

    if (!parsed || (expectedQuestions > 0 && parsed.questions.length === 0)) {
      const recoveryPrompt =
        parsed && parsed.dictationItems.length > 0 && expectedQuestions > 0
          ? `${prompt}\n\nتنبيه هام: تم توليد كلمات التسميع، والمطلوب الآن توليد مصفوفة questions كاملة (${expectedQuestions} سؤال على الأقل) وعدم تركها فارغة أبداً.`
          : prompt;
      const recovery = await runInteractionWithRetry({
        model,
        thinkingLevel: "low",
        input: buildMultimodalInput(recoveryPrompt, images),
        system_instruction:
          "أنت مولد اختبارات دقيقة للمعلمين. أنشئ مصفوفة questions كاملة ومطابقة للأعداد المطلوبة في JSON صالح.",
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema,
        },
      });
      const recovered = parseJsonSafely(recovery.output_text || "");
      if (recovered) {
        recovered.questions = recovered.questions.filter(
          (q): q is Record<string, unknown> =>
            Boolean(q && typeof q === "object" && typeof (q as Record<string, unknown>).prompt === "string" && String((q as Record<string, unknown>).prompt).trim())
        );
        recovered.dictationItems = recovered.dictationItems.filter(
          (d): d is Record<string, unknown> =>
            Boolean(d && typeof d === "object" && typeof (d as Record<string, unknown>).prompt === "string" && String((d as Record<string, unknown>).prompt).trim())
        );
        parsed = {
          questions: recovered.questions.length > 0 ? recovered.questions : parsed?.questions || [],
          dictationItems:
            recovered.dictationItems.length > 0
              ? recovered.dictationItems
              : parsed?.dictationItems || [],
        };
      }
    }

    if (
      !parsed ||
      (expectedQuestions > 0 && parsed.questions.length === 0) ||
      (parsed.questions.length === 0 && parsed.dictationItems.length === 0)
    ) {
      res.status(502).json({ error: "لم يتم توليد أسئلة صالحة، يرجى المحاولة مرة أخرى." });
      return;
    }

    res.json(parsed);
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.post("/api/regenerate-question", async (req, res) => {
  try {
    const {
      sourceText = "",
      images = [],
      currentQuestion,
      unitTopic = "",
      outputLanguage = "bilingual",
      includeTraps = false,
      existingPrompts = [],
    } = req.body ?? {};

    if (!currentQuestion) {
      res.status(400).json({ error: "بيانات السؤال الحالي غير متوفرة." });
      return;
    }

    const prompt = `استبدل هذا السؤال بسؤال جديد مختلف تماماً، بنفس النوع (${currentQuestion.type}) والصعوبة (${currentQuestion.difficulty}) والدرجة (${currentQuestion.points || 1}).
الموضوع: ${unitTopic || currentQuestion.topic || "الدرس"} | اللغة: ${outputLanguage} | فخاخ: ${includeTraps ? "نعم" : "لا"}
تجنب تكرار: ${currentQuestion.prompt}
${Array.isArray(existingPrompts) ? existingPrompts.slice(0, 8).join(" | ") : ""}
المرجع:
${String(sourceText).slice(0, 8000)}`;

    const interaction = await runInteractionWithRetry({
      model: FAST_MODEL,
      thinkingLevel: "minimal",
      input: buildMultimodalInput(prompt, images),
      system_instruction:
        "أنت معلم خبير تولد سؤالاً بديلاً دقيقاً ومختصراً بصيغة JSON.",
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            question: {
              type: "object",
              properties: {
                type: {
                  type: "string",
                  enum: [
                    "mcq",
                    "definitions",
                    "synonyms_antonyms",
                    "prepositions",
                    "error_correction",
                    "fill_blank",
                    "true_false",
                    "translation",
                    "essay",
                    "writing_prompt",
                  ],
                },
                difficulty: { type: "string", enum: ["easy", "medium", "hard"] },
                topic: { type: "string" },
                prompt: { type: "string" },
                underlinedPart: { type: "string" },
                options: { type: "array", items: { type: "string" } },
                correctAnswer: { type: "string" },
                explanation: { type: "string" },
                points: { type: "number" },
                isTrap: { type: "boolean" },
                translationDirection: { type: "string", enum: ["ar_to_en", "en_to_ar"] },
                writingLines: { type: "integer" },
              },
              required: [
                "type",
                "difficulty",
                "topic",
                "prompt",
                "options",
                "correctAnswer",
                "explanation",
                "points",
              ],
            },
          },
          required: ["question"],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || "{}");
    if (!parsed.question) {
      res.status(500).json({ error: "لم يرجع الذكاء الاصطناعي سؤالاً بديلاً صالحاً." });
      return;
    }
    res.json({ question: parsed.question });
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
