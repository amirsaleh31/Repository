import type {
  AssessmentMode,
  DifficultyLevel,
  ExamModelVariant,
  GeneratedAssessment,
  PrintLayoutPreset,
  QuestionItem,
  QuestionType,
} from "../types";

export const MODE_LABELS: Record<AssessmentMode, string> = {
  full_exam: "امتحان شامل",
  daily_quiz: "كويز تسميع سريع للحصة",
  homework: "ورقة واجب منزلي",
  vocab_drill: "تدريب كلمات ومفردات",
  remediation: "ورقة علاجية لنقاط الضعف",
};

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  mcq: "اختيار من متعدد",
  definitions: "التعريفات والمفاهيم",
  synonyms_antonyms: "المترادفات والمتضادات",
  prepositions: "حروف الجر والمتلازمات",
  error_correction: "تصحيح الخطأ",
  fill_blank: "أكمل الفراغ",
  true_false: "صح أم خطأ",
  translation: "الترجمة المقالية",
  essay: "أسئلة مقالية",
  writing_prompt: "كتابة فقرة / تعبير",
};

export const DIFFICULTY_LABELS: Record<DifficultyLevel, string> = {
  easy: "سهل",
  medium: "متوسط",
  hard: "صعب",
};

export const LAYOUT_PRESET_LABELS: Record<PrintLayoutPreset, string> = {
  a5_compact: "ورقة كويز مدمجة (نصف صفحة / A5)",
  a4_formal: "تصميم رسمي فاخر (A4)",
  two_column_saver: "تصميم موفر للورق والحبر (عمودين)",
};

export function createId(prefix = "id"): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function isEnglishDominant(text: string): boolean {
  if (!text) return false;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  const arabic = (text.match(/[\u0600-\u06FF]/g) || []).length;
  return latin > arabic * 1.1;
}

export function computeAssessmentTotals(assessment: GeneratedAssessment): {
  dictationCount: number;
  questionCount: number;
  dictationPoints: number;
  questionPoints: number;
  totalPoints: number;
} {
  const dictationPoints = assessment.dictationItems.reduce(
    (sum, item) => sum + (Number(item.points) || 0),
    0
  );
  const questionPoints = assessment.questions.reduce(
    (sum, q) => sum + (Number(q.points) || 0),
    0
  );
  return {
    dictationCount: assessment.dictationItems.length,
    questionCount: assessment.questions.length,
    dictationPoints,
    questionPoints,
    totalPoints: dictationPoints + questionPoints,
  };
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function generateShuffledModels(
  assessment: GeneratedAssessment,
  modelCount: 1 | 2 | 3
): ExamModelVariant[] {
  const labels = ["نموذج أ", "نموذج ب", "نموذج ج"];
  const models: ExamModelVariant[] = [];

  for (let m = 0; m < modelCount; m++) {
    if (m === 0) {
      models.push({
        modelLabel: labels[0],
        dictationItems: assessment.dictationItems.map((d) => ({ ...d })),
        questions: assessment.questions.map((q) => ({
          ...q,
          options: q.options ? [...q.options] : [],
        })),
      });
      continue;
    }

    const shuffledDictation = shuffleArray(assessment.dictationItems).map((d) => ({ ...d }));

    // Keep question types grouped nicely or shuffle within objective vs subjective so structure stays coherent
    const objective = assessment.questions.filter((q) => q.options && q.options.length >= 2);
    const subjective = assessment.questions.filter((q) => !q.options || q.options.length < 2);

    const shuffledObjective: QuestionItem[] = shuffleArray(objective).map((q) => {
      if (q.type === "true_false") {
        return { ...q, options: [...(q.options || [])] };
      }
      const opts = shuffleArray(q.options || []);
      return {
        ...q,
        options: opts,
      };
    });

    const shuffledSubjective: QuestionItem[] = shuffleArray(subjective).map((q) => ({
      ...q,
      options: q.options ? [...q.options] : [],
    }));

    models.push({
      modelLabel: labels[m],
      dictationItems: shuffledDictation,
      questions: [...shuffledObjective, ...shuffledSubjective],
    });
  }

  return models;
}

export function formatAssessmentAsText(
  assessment: GeneratedAssessment,
  includeAnswerKey: boolean,
  model?: ExamModelVariant
): string {
  const lines: string[] = [];
  const itemsDictation = model ? model.dictationItems : assessment.dictationItems;
  const itemsQuestions = model ? model.questions : assessment.questions;
  const totals = computeAssessmentTotals(assessment);

  if (assessment.branding.centerName) lines.push(assessment.branding.centerName);
  if (assessment.branding.teacherName) lines.push(`إعداد: ${assessment.branding.teacherName}`);
  lines.push(
    `${assessment.branding.title || MODE_LABELS[assessment.mode]}${
      model ? ` - (${model.modelLabel})` : ""
    }`
  );
  if (assessment.branding.batchName) lines.push(`المجموعة: ${assessment.branding.batchName}`);
  lines.push(`الدرجة الكلية: ${totals.totalPoints}`);
  lines.push("----------------------------------------");

  if (itemsDictation.length > 0) {
    lines.push(
      `\nأولاً: التسميع والمفردات (${
        assessment.dictationDirection === "en_to_ar" ? "اكتب المعنى العربي" : "اكتب الكلمة بالإنجليزية"
      }):`
    );
    itemsDictation.forEach((item, idx) => {
      lines.push(`${idx + 1}. ${item.prompt} : ........................`);
    });
  }

  if (itemsQuestions.length > 0) {
    lines.push("\nثانياً: الأسئلة:");
    itemsQuestions.forEach((q, idx) => {
      lines.push(`\n${idx + 1}. ${q.prompt} (${q.points} درجة)`);
      if (q.options && q.options.length > 0) {
        const optionLetters = isEnglishDominant(q.prompt)
          ? ["A", "B", "C", "D"]
          : ["أ", "ب", "ج", "د"];
        q.options.forEach((opt, oIdx) => {
          lines.push(`   ${optionLetters[oIdx] || oIdx + 1}) ${opt}`);
        });
      }
    });
  }

  if (includeAnswerKey) {
    lines.push("\n========================================");
    lines.push(`نموذج الإجابة والتفسير${model ? ` (${model.modelLabel})` : ""}:`);
    if (itemsDictation.length > 0) {
      lines.push("\nإجابات التسميع:");
      itemsDictation.forEach((item, idx) => {
        lines.push(`${idx + 1}. ${item.prompt} => ${item.answer}`);
      });
    }
    if (itemsQuestions.length > 0) {
      lines.push("\nإجابات الأسئلة:");
      itemsQuestions.forEach((q, idx) => {
        lines.push(`${idx + 1}. الإجابة: ${q.correctAnswer}`);
        if (q.explanation) {
          lines.push(`   التفسير: ${q.explanation}`);
        }
      });
    }
  }

  return lines.join("\n");
}
