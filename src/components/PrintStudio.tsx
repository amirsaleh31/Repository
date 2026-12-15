import React, { useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  FilePlus2,
  Grid,
  Loader2,
  Printer,
  RefreshCw,
  Save,
  Shuffle,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  DictationItem,
  ExamModelVariant,
  GeneratedAssessment,
  PageImagePayload,
  PrintLayoutPreset,
  QuestionItem,
  TeacherBranding,
} from "../types";
import {
  DIFFICULTY_LABELS,
  LAYOUT_PRESET_LABELS,
  MODE_LABELS,
  QUESTION_TYPE_LABELS,
  computeAssessmentTotals,
  createId,
  formatAssessmentAsText,
  generateShuffledModels,
  isEnglishDominant,
} from "../utils/assessmentUtils";

interface PrintStudioProps {
  assessment: GeneratedAssessment | null;
  onUpdateAssessment: (next: GeneratedAssessment) => void;
  onSaveToHistory: (assessment: GeneratedAssessment) => void;
  sourceText: string;
  sourceImages: PageImagePayload[];
  onGoToBuilder: () => void;
}

export const PrintStudio: React.FC<PrintStudioProps> = ({
  assessment,
  onUpdateAssessment,
  onSaveToHistory,
  sourceText,
  sourceImages,
  onGoToBuilder,
}) => {
  const logoInputRef = useRef<HTMLInputElement>(null);

  const [modelCount, setModelCount] = useState<1 | 2 | 3>(1);
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [showAnswerKey, setShowAnswerKey] = useState(true);
  const [showBubbleSheet, setShowBubbleSheet] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [paperFontSize, setPaperFontSize] = useState<"normal" | "large" | "xlarge">("large");
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [copiedState, setCopiedState] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);

  const models: ExamModelVariant[] = useMemo(() => {
    if (!assessment) return [];
    // Include shuffleSeed to trigger clean re-shuffle on click
    void shuffleSeed;
    return generateShuffledModels(assessment, modelCount);
  }, [assessment, modelCount, shuffleSeed]);

  if (!assessment) {
    return (
      <div className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-10 text-center space-y-4">
        <h2 className="font-display text-xl font-bold text-slate-900">
          لا توجد ورقة عمل مولدة للعرض حالياً
        </h2>
        <p className="text-sm text-slate-600">
          انتقل إلى «إعداد المحتوى والأسئلة» لتحميل درس أو كتاب وتوليد أول اختبار أو كويز تسميع.
        </p>
        <button
          type="button"
          onClick={onGoToBuilder}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
        >
          الذهاب لإعداد الأسئلة
        </button>
      </div>
    );
  }

  const totals = computeAssessmentTotals(assessment);

  const updateBranding = (patch: Partial<TeacherBranding>) => {
    onUpdateAssessment({
      ...assessment,
      branding: { ...assessment.branding, ...patch },
    });
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      updateBranding({ logoDataUrl: String(reader.result || "") });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const updateDictation = (id: string, patch: Partial<DictationItem>) => {
    onUpdateAssessment({
      ...assessment,
      dictationItems: assessment.dictationItems.map((d) =>
        d.id === id ? { ...d, ...patch } : d
      ),
    });
  };

  const deleteDictation = (id: string) => {
    onUpdateAssessment({
      ...assessment,
      dictationItems: assessment.dictationItems.filter((d) => d.id !== id),
    });
  };

  const addDictationItem = () => {
    onUpdateAssessment({
      ...assessment,
      dictationItems: [
        ...assessment.dictationItems,
        {
          id: createId("dic"),
          prompt: "كلمة جديدة",
          answer: "New word",
          points: 1,
        },
      ],
    });
  };

  const updateQuestion = (id: string, patch: Partial<QuestionItem>) => {
    onUpdateAssessment({
      ...assessment,
      questions: assessment.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    });
  };

  const moveQuestion = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= assessment.questions.length) return;
    const next = [...assessment.questions];
    [next[index], next[target]] = [next[target], next[index]];
    onUpdateAssessment({ ...assessment, questions: next });
  };

  const deleteQuestion = (id: string) => {
    onUpdateAssessment({
      ...assessment,
      questions: assessment.questions.filter((q) => q.id !== id),
    });
  };

  const addManualQuestion = () => {
    const newQ: QuestionItem = {
      id: createId("q"),
      type: "mcq",
      difficulty: "medium",
      topic: assessment.unitTopic || "موضوع إضافي",
      prompt: "اكتب نص السؤال الجديد هنا...",
      options: ["الخيار الأول", "الخيار الثاني", "الخيار الثالث", "الخيار الرابع"],
      correctAnswer: "الخيار الأول",
      explanation: "أضف التفسير العلمي هنا.",
      points: 1,
    };
    onUpdateAssessment({
      ...assessment,
      questions: [...assessment.questions, newQ],
    });
    setEditMode(true);
  };

  const handleRegenerateSingleQuestion = async (q: QuestionItem) => {
    setRegenError(null);
    setRegeneratingId(q.id);
    try {
      const res = await fetch("/api/regenerate-question", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceText,
          images: sourceImages,
          currentQuestion: q,
          unitTopic: assessment.unitTopic,
          outputLanguage: assessment.outputLanguage,
          includeTraps: Boolean(q.isTrap),
          existingPrompts: assessment.questions.map((item) => item.prompt),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "تعذر تغيير السؤال");
      }
      const nextQ: QuestionItem = {
        ...data.question,
        id: q.id,
        points: q.points,
      };
      onUpdateAssessment({
        ...assessment,
        questions: assessment.questions.map((item) => (item.id === q.id ? nextQ : item)),
      });
    } catch (err) {
      setRegenError(err instanceof Error ? err.message : "فشل تغيير السؤال");
    } finally {
      setRegeneratingId(null);
    }
  };

  const handleCopyText = async () => {
    const text = formatAssessmentAsText(assessment, showAnswerKey, models[0]);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedState(true);
      setTimeout(() => setCopiedState(false), 2200);
    } catch {
      // Fallback ignored
    }
  };

  const handleSave = () => {
    onSaveToHistory(assessment);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2200);
  };

  const handlePrint = () => {
    window.print();
  };

  const layout = assessment.layoutPreset;
  const isCompactA5 = layout === "a5_compact";
  const isTwoCol = layout === "two_column_saver";

  return (
    <div className="mx-auto max-w-[1380px] space-y-5">
      {/* Studio Action Bar (Hidden in Print) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="font-display text-base font-bold text-slate-900">
            {assessment.branding.title || MODE_LABELS[assessment.mode]}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {totals.dictationCount > 0 ? `${totals.dictationCount} كلمة تسميع · ` : ""}
            {totals.questionCount} سؤال
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-semibold text-teal-800 tabular-nums">
            الدرجة الكلية: {totals.totalPoints}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              editMode
                ? "border-amber-600 bg-amber-50 text-amber-900"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Edit3 className="h-3.5 w-3.5" />
            {editMode ? "إنهاء التحرير" : "تحرير الأسئلة والدرجات"}
          </button>

          <button
            type="button"
            onClick={() => setShowAnswerKey((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              showAnswerKey
                ? "border-teal-700 bg-teal-50 text-teal-900"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {showAnswerKey ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {showAnswerKey ? "إخفاء نموذج الإجابة" : "إظهار نموذج الإجابة"}
          </button>

          <button
            type="button"
            onClick={() => setShowBubbleSheet((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              showBubbleSheet
                ? "border-teal-700 bg-teal-50 text-teal-900"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Grid className="h-3.5 w-3.5" />
            ورقة البابل شيت
          </button>

          <button
            type="button"
            onClick={handleCopyText}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            {copiedState ? (
              <>
                <Check className="h-3.5 w-3.5 text-teal-700" />
                تم النسخ
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                نسخ للمشاركة
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            {savedNotice ? (
              <>
                <Check className="h-3.5 w-3.5 text-teal-700" />
                تم الحفظ
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" />
                حفظ بالسجل
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            طباعة / تصدير PDF
          </button>
        </div>
      </div>

      {regenError && (
        <div className="no-print rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
          {regenError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Sidebar: Branding, Watermark, Presets & Anti-cheating Models (Hidden in Print) */}
        <aside className="no-print space-y-5 lg:col-span-4">
          {/* Print Layout Presets */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-slate-900">
              قالب الطباعة وتوفير الورق والحبر
            </h3>
            <div className="space-y-2">
              {(["a5_compact", "a4_formal", "two_column_saver"] as PrintLayoutPreset[]).map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      onUpdateAssessment({ ...assessment, layoutPreset: preset })
                    }
                    className={`w-full rounded-lg border px-3 py-2 text-right text-xs font-semibold transition-colors ${
                      assessment.layoutPreset === preset
                        ? "border-teal-700 bg-teal-50 text-teal-900"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {LAYOUT_PRESET_LABELS[preset]}
                  </button>
                )
              )}
            </div>
            <div className="border-t border-slate-100 pt-3">
              <div className="mb-1.5 text-xs font-semibold text-slate-700">
                حجم خط الورقة المطبوعة
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "normal", label: "متوسط" },
                    { id: "large", label: "كبير" },
                    { id: "xlarge", label: "كبير جداً" },
                  ] as const
                ).map((sz) => (
                  <button
                    key={sz.id}
                    type="button"
                    onClick={() => setPaperFontSize(sz.id)}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors ${
                      paperFontSize === sz.id
                        ? "border-teal-700 bg-teal-50 text-teal-900"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {sz.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Anti-Cheating Multi-Models */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">
                تعدد النماذج لمكافحة الغش
              </h3>
              {modelCount > 1 && (
                <button
                  type="button"
                  onClick={() => setShuffleSeed((s) => s + 1)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  إعادة خلط
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {([1, 2, 3] as Array<1 | 2 | 3>).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => {
                    setModelCount(cnt);
                    setShuffleSeed((s) => s + 1);
                  }}
                  className={`rounded-lg border px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    modelCount === cnt
                      ? "border-teal-700 bg-teal-50 text-teal-900"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {cnt === 1 ? "نموذج واحد" : cnt === 2 ? "نموذجان (أ، ب)" : "3 نماذج (أ، ب، ج)"}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              يتم تبديل ترتيب الأسئلة والخيارات تلقائياً مع تحديث نموذج الإجابة والبابل شيت لكل نموذج.
            </p>
          </section>

          {/* Branding & Watermark */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-slate-900">
              بيانات المعلم والسنتر والعلامة المائية
            </h3>

            {/* Logo Upload */}
            <div className="flex items-center gap-3">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                onChange={handleLogoUpload}
                className="hidden"
              />
              {assessment.branding.logoDataUrl ? (
                <img
                  src={assessment.branding.logoDataUrl}
                  alt="شعار المعلم"
                  className="h-12 w-12 rounded-lg border border-slate-200 object-contain bg-white p-1"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-[10px] text-slate-400">
                  شعار
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  رفع شعار
                </button>
                {assessment.branding.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => updateBranding({ logoDataUrl: "" })}
                    className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs text-red-700 hover:bg-red-50"
                  >
                    إزالة
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  عنوان الامتحان / الكويز
                </label>
                <input
                  type="text"
                  value={assessment.branding.title}
                  onChange={(e) => updateBranding({ title: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    اسم المدرس
                  </label>
                  <input
                    type="text"
                    value={assessment.branding.teacherName}
                    onChange={(e) => updateBranding({ teacherName: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    المدرسة / السنتر
                  </label>
                  <input
                    type="text"
                    value={assessment.branding.centerName}
                    onChange={(e) => updateBranding({ centerName: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    المجموعة / الشعبة
                  </label>
                  <input
                    type="text"
                    value={assessment.branding.batchName}
                    onChange={(e) => updateBranding({ batchName: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    رقم الهاتف / ملاحظة
                  </label>
                  <input
                    type="text"
                    value={assessment.branding.phoneNote}
                    onChange={(e) => updateBranding({ phoneNote: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    التاريخ
                  </label>
                  <input
                    type="text"
                    value={assessment.branding.date}
                    onChange={(e) => updateBranding({ date: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    الزمن / المدة
                  </label>
                  <input
                    type="text"
                    value={assessment.branding.duration}
                    onChange={(e) => updateBranding({ duration: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Watermark */}
              <div className="border-t border-slate-100 pt-2.5 space-y-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={assessment.branding.watermarkEnabled}
                    onChange={(e) =>
                      updateBranding({ watermarkEnabled: e.target.checked })
                    }
                    className="h-4 w-4 accent-teal-700"
                  />
                  إظهار علامة مائية مائلة على الورقة
                </label>
                {assessment.branding.watermarkEnabled && (
                  <input
                    type="text"
                    value={assessment.branding.watermarkText}
                    onChange={(e) =>
                      updateBranding({ watermarkText: e.target.value })
                    }
                    placeholder="نص العلامة المائية..."
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                )}
              </div>
            </div>
          </section>
        </aside>

        {/* Main Paper Preview & Inline Editor */}
        <div className="lg:col-span-8 print-container space-y-8">
          {models.map((model, modelIdx) => {
            const objectiveQuestions = model.questions.filter(
              (q) => q.options && q.options.length >= 2
            );

            return (
              <React.Fragment key={model.modelLabel}>
                {/* Exam / Quiz Sheet */}
                <article
                  className={`print-sheet relative rounded-xl border border-slate-300 bg-white text-slate-900 shadow-sm ${
                    isCompactA5 ? "mx-auto max-w-[680px] p-5" : isTwoCol ? "p-6" : "p-8"
                  } ${
                    paperFontSize === "xlarge"
                      ? isTwoCol
                        ? "text-[16px]"
                        : "text-[17px]"
                      : paperFontSize === "large"
                      ? isTwoCol
                        ? "text-[14.5px]"
                        : "text-[15.5px]"
                      : isTwoCol
                      ? "text-[13px]"
                      : "text-[14px]"
                  }`}
                >
                  {/* Optional Diagonal Print Watermark */}
                  {assessment.branding.watermarkEnabled &&
                    assessment.branding.watermarkText.trim() && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden select-none"
                      >
                        <span className="-rotate-35 font-display text-5xl font-extrabold tracking-wide text-slate-900/[0.06]">
                          {assessment.branding.watermarkText}
                        </span>
                      </div>
                    )}

                  {/* Sheet Header */}
                  <header
                    className={`relative z-10 border-b-2 border-slate-900 pb-3 ${
                      isCompactA5 ? "mb-3" : "mb-5"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-3">
                        {assessment.branding.logoDataUrl && (
                          <img
                            src={assessment.branding.logoDataUrl}
                            alt="الشعار"
                            className={`${
                              isCompactA5 ? "h-10 w-10" : "h-14 w-14"
                            } object-contain`}
                          />
                        )}
                        <div>
                          {assessment.branding.centerName && (
                            <div className="text-xs font-bold text-slate-700">
                              {assessment.branding.centerName}
                            </div>
                          )}
                          <h2
                            className={`font-display font-extrabold text-slate-950 ${
                              isCompactA5 ? "text-base" : "text-xl"
                            }`}
                          >
                            {assessment.branding.title || MODE_LABELS[assessment.mode]}
                            {models.length > 1 ? ` — (${model.modelLabel})` : ""}
                          </h2>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                            {assessment.branding.teacherName && (
                              <span>{assessment.branding.teacherName}</span>
                            )}
                            {assessment.branding.phoneNote && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{assessment.branding.phoneNote}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="text-left text-[11px] text-slate-700 space-y-0.5 shrink-0 tabular-nums">
                        {assessment.branding.date && (
                          <div>التاريخ: {assessment.branding.date}</div>
                        )}
                        {assessment.branding.duration && (
                          <div>الزمن: {assessment.branding.duration}</div>
                        )}
                        <div className="font-bold text-slate-950">
                          الدرجة: {totals.totalPoints}
                        </div>
                      </div>
                    </div>

                    {/* Student Info Line */}
                    {isCompactA5 ? (
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-300 pt-2 text-xs font-semibold text-slate-800">
                        <span>الاسم: ...........................................</span>
                        <span>
                          المجموعة: {assessment.branding.batchName || "..................."}
                        </span>
                        <span className="tabular-nums">
                          الدرجة: ....... / {totals.totalPoints}
                        </span>
                      </div>
                    ) : (
                      <div className="mt-3 grid grid-cols-3 gap-3 rounded-lg border border-slate-400 bg-slate-50/60 px-3 py-2 text-xs font-semibold text-slate-800">
                        <div>اسم الطالب: ...................................</div>
                        <div>
                          المجموعة: {assessment.branding.batchName || "......................"}
                        </div>
                        <div className="text-left tabular-nums">
                          الدرجة المستحقة: ......... / {totals.totalPoints}
                        </div>
                      </div>
                    )}
                  </header>

                  {/* Body Content */}
                  <div className={`relative z-10 ${isTwoCol ? "print-two-col md:columns-2 md:gap-6" : "space-y-5"}`}>
                    {/* Vocabulary Dictation Table */}
                    {model.dictationItems.length > 0 && (
                      <section className="print-avoid-break mb-4">
                        <div className="mb-2 flex items-center justify-between">
                          <h3 className="font-display text-base font-bold text-slate-950">
                            أولاً: التسميع والمفردات (
                            {assessment.dictationDirection === "en_to_ar"
                              ? "اكتب المعنى العربي المقابل"
                              : "اكتب الكلمة الإنجليزية المقابلة"}
                            )
                          </h3>
                          {editMode && modelIdx === 0 && (
                            <button
                              type="button"
                              onClick={addDictationItem}
                              className="no-print inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-xs font-semibold hover:bg-slate-100"
                            >
                              + كلمة
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 gap-x-4 gap-y-0 sm:grid-cols-2">
                          {model.dictationItems.map((item, dIdx) => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 border-b border-slate-300 py-1.5 text-sm"
                            >
                              {editMode && modelIdx === 0 ? (
                                <div className="flex w-full items-center gap-1.5">
                                  <span className="font-mono-num text-[11px] text-slate-500">
                                    {dIdx + 1}.
                                  </span>
                                  <input
                                    type="text"
                                    value={item.prompt}
                                    onChange={(e) =>
                                      updateDictation(item.id, { prompt: e.target.value })
                                    }
                                    className="w-1/2 rounded border border-slate-300 px-1.5 py-0.5 text-xs"
                                  />
                                  <input
                                    type="text"
                                    value={item.answer}
                                    onChange={(e) =>
                                      updateDictation(item.id, { answer: e.target.value })
                                    }
                                    className="w-1/2 rounded border border-slate-300 px-1.5 py-0.5 text-xs"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => deleteDictation(item.id)}
                                    className="text-red-600 hover:text-red-800"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <span
                                    dir={isEnglishDominant(item.prompt) ? "ltr" : "rtl"}
                                    className="font-semibold text-slate-900 shrink-0"
                                  >
                                    <span className="font-mono-num text-slate-500 ml-1">
                                      {dIdx + 1}.
                                    </span>
                                    {item.prompt}
                                  </span>
                                  <span className="flex-1 border-b border-dotted border-slate-500 h-4" />
                                </>
                              )}
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {/* Questions Section */}
                    {model.questions.length === 0 ? (
                      <div className="no-print rounded-lg border border-dashed border-amber-300 bg-amber-50/60 p-4 text-center text-xs text-amber-900 space-y-2">
                        <p>لا توجد أسئلة اختيارية أو مقالية مضافة في هذا الجزء بعد.</p>
                        {modelIdx === 0 && (
                          <button
                            type="button"
                            onClick={addManualQuestion}
                            className="inline-flex items-center gap-1 rounded border border-teal-700 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50"
                          >
                            <FilePlus2 className="h-3.5 w-3.5" />
                            إضافة سؤال يدوي
                          </button>
                        )}
                      </div>
                    ) : (
                      <section className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="font-display text-sm font-bold text-slate-950">
                            {model.dictationItems.length > 0 ? "ثانياً: الأسئلة" : "الأسئلة"}
                          </h3>
                          {editMode && modelIdx === 0 && (
                            <button
                              type="button"
                              onClick={addManualQuestion}
                              className="no-print inline-flex items-center gap-1 rounded border border-teal-700 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-50"
                            >
                              <FilePlus2 className="h-3.5 w-3.5" />
                              إضافة سؤال يدوي
                            </button>
                          )}
                        </div>

                        <div className={isCompactA5 ? "space-y-2.5" : "space-y-3.5"}>
                          {model.questions.map((q, qIdx) => {
                            const english = isEnglishDominant(q.prompt);
                            const optionLetters = english
                              ? ["A", "B", "C", "D"]
                              : ["أ", "ب", "ج", "د"];
                            const hasOptions = q.options && q.options.length > 0;
                            const isSubjective =
                              !hasOptions ||
                              q.type === "translation" ||
                              q.type === "essay" ||
                              q.type === "writing_prompt";

                            return (
                              <div
                                key={q.id}
                                className={`print-avoid-break rounded-lg ${
                                  editMode && modelIdx === 0
                                    ? "border border-slate-300 bg-slate-50/70 p-3 space-y-2.5"
                                    : "pb-1"
                                }`}
                              >
                                {editMode && modelIdx === 0 ? (
                                  /* Inline Editor Controls */
                                  <div className="space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                                      <div className="flex items-center gap-2">
                                        <span className="font-bold text-slate-900">
                                          سؤال {qIdx + 1}
                                        </span>
                                        <span>·</span>
                                        <span>{QUESTION_TYPE_LABELS[q.type]}</span>
                                        <span>·</span>
                                        <span>{DIFFICULTY_LABELS[q.difficulty]}</span>
                                      </div>

                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => handleRegenerateSingleQuestion(q)}
                                          disabled={regeneratingId === q.id}
                                          className="inline-flex items-center gap-1 rounded border border-teal-700 bg-white px-2 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-60"
                                        >
                                          {regeneratingId === q.id ? (
                                            <Loader2 className="h-3 w-3 animate-spin" />
                                          ) : (
                                            <RefreshCw className="h-3 w-3" />
                                          )}
                                          تغيير هذا السؤال
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => moveQuestion(qIdx, -1)}
                                          disabled={qIdx === 0}
                                          className="rounded border border-slate-300 bg-white p-1 hover:bg-slate-100 disabled:opacity-40"
                                          title="تحريك لأعلى"
                                        >
                                          <ArrowUp className="h-3 w-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => moveQuestion(qIdx, 1)}
                                          disabled={qIdx === model.questions.length - 1}
                                          className="rounded border border-slate-300 bg-white p-1 hover:bg-slate-100 disabled:opacity-40"
                                          title="تحريك لأسفل"
                                        >
                                          <ArrowDown className="h-3 w-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => deleteQuestion(q.id)}
                                          className="rounded border border-red-200 bg-white p-1 text-red-600 hover:bg-red-50"
                                          title="حذف السؤال"
                                        >
                                          <Trash2 className="h-3 w-3" />
                                        </button>
                                      </div>
                                    </div>

                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                                      <textarea
                                        rows={2}
                                        dir={english ? "ltr" : "rtl"}
                                        value={q.prompt}
                                        onChange={(e) =>
                                          updateQuestion(q.id, { prompt: e.target.value })
                                        }
                                        className="sm:col-span-10 rounded border border-slate-300 bg-white p-2 text-xs"
                                      />
                                      <div className="sm:col-span-2">
                                        <label className="mb-0.5 block text-[10px] text-slate-500">
                                          الدرجة
                                        </label>
                                        <input
                                          type="number"
                                          min={0.5}
                                          step={0.5}
                                          value={q.points}
                                          onChange={(e) =>
                                            updateQuestion(q.id, {
                                              points: Math.max(0.5, Number(e.target.value) || 1),
                                            })
                                          }
                                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                                        />
                                      </div>
                                    </div>

                                    {q.options && q.options.length > 0 && (
                                      <div className="grid grid-cols-2 gap-1.5">
                                        {q.options.map((opt, oIdx) => (
                                          <input
                                            key={oIdx}
                                            type="text"
                                            dir={isEnglishDominant(opt) ? "ltr" : "rtl"}
                                            value={opt}
                                            onChange={(e) => {
                                              const nextOpts = [...(q.options || [])];
                                              const oldVal = nextOpts[oIdx];
                                              nextOpts[oIdx] = e.target.value;
                                              updateQuestion(q.id, {
                                                options: nextOpts,
                                                correctAnswer:
                                                  q.correctAnswer === oldVal
                                                    ? e.target.value
                                                    : q.correctAnswer,
                                              });
                                            }}
                                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                          />
                                        ))}
                                      </div>
                                    )}

                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                      <div>
                                        <label className="mb-0.5 block text-[10px] text-slate-600">
                                          الإجابة الصحيحة
                                        </label>
                                        {q.options && q.options.length > 0 ? (
                                          <select
                                            value={q.correctAnswer}
                                            onChange={(e) =>
                                              updateQuestion(q.id, {
                                                correctAnswer: e.target.value,
                                              })
                                            }
                                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                          >
                                            {q.options.map((opt, idx) => (
                                              <option key={idx} value={opt}>
                                                {opt}
                                              </option>
                                            ))}
                                          </select>
                                        ) : (
                                          <input
                                            type="text"
                                            value={q.correctAnswer}
                                            onChange={(e) =>
                                              updateQuestion(q.id, {
                                                correctAnswer: e.target.value,
                                              })
                                            }
                                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                          />
                                        )}
                                      </div>
                                      <div>
                                        <label className="mb-0.5 block text-[10px] text-slate-600">
                                          التفسير التعليمي
                                        </label>
                                        <input
                                          type="text"
                                          value={q.explanation}
                                          onChange={(e) =>
                                            updateQuestion(q.id, { explanation: e.target.value })
                                          }
                                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                        />
                                      </div>
                                    </div>
                                  </div>
                                ) : (
                                  /* Clean Student Exam Rendering */
                                  <div>
                                    <div
                                      dir={english ? "ltr" : "rtl"}
                                      className="flex items-baseline justify-between gap-2 font-medium text-slate-950"
                                    >
                                      <p className="leading-relaxed">
                                        <span className="font-mono-num font-bold ml-1.5 mr-1">
                                          {qIdx + 1}.
                                        </span>
                                        {q.prompt}
                                      </p>
                                      <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                                        ({q.points})
                                      </span>
                                    </div>

                                    {q.type === "error_correction" && q.underlinedPart && (
                                      <div
                                        dir={english ? "ltr" : "rtl"}
                                        className="mt-1 text-xs text-slate-700"
                                      >
                                        تصحيح الكلمة/الجزء:{" "}
                                        <span className="underline font-semibold">
                                          {q.underlinedPart}
                                        </span>{" "}
                                        ← ........................................
                                      </div>
                                    )}

                                    {hasOptions && (
                                      <div
                                        dir={english ? "ltr" : "rtl"}
                                        className={`mt-1.5 grid gap-x-4 gap-y-1 ${
                                          q.options!.every((o) => o.length < 22)
                                            ? "grid-cols-2 sm:grid-cols-4"
                                            : "grid-cols-1 sm:grid-cols-2"
                                        }`}
                                      >
                                        {q.options!.map((opt, oIdx) => (
                                          <div
                                            key={oIdx}
                                            className="flex items-baseline gap-1.5 text-slate-800"
                                          >
                                            <span className="font-mono-num font-semibold text-slate-900">
                                              {optionLetters[oIdx] || oIdx + 1})
                                            </span>
                                            <span>{opt}</span>
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    {isSubjective && (
                                      <div
                                        className="ruled-lines mt-2 w-full"
                                        style={{
                                          height: `${Math.max(2, q.writingLines || 2) * 28}px`,
                                        }}
                                      />
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}
                  </div>
                </article>

                {/* Optional Printable Bubble Sheet */}
                {showBubbleSheet && objectiveQuestions.length > 0 && (
                  <section className="print-sheet rounded-xl border border-slate-300 bg-white p-6 text-slate-900 shadow-sm">
                    <div className="mb-4 flex items-center justify-between border-b-2 border-slate-900 pb-3">
                      <div>
                        <h3 className="font-display text-lg font-bold">
                          ورقة الإجابة الآلية (Bubble Sheet) — {model.modelLabel}
                        </h3>
                        <p className="text-xs text-slate-600">
                          {assessment.branding.title} · ظلل الدائرة بالكامل بالقلم الجاف أو الرصاص
                        </p>
                      </div>
                      <div className="text-xs font-semibold">
                        الاسم: ......................................
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-x-8 gap-y-2 sm:grid-cols-3 md:grid-cols-4">
                      {objectiveQuestions.map((q, idx) => {
                        const letters = isEnglishDominant(q.prompt)
                          ? ["A", "B", "C", "D"]
                          : ["أ", "ب", "ج", "د"];
                        const count = Math.min(4, q.options?.length || 4);
                        return (
                          <div
                            key={q.id}
                            className="flex items-center justify-between rounded border border-slate-200 px-2.5 py-1.5 text-xs"
                          >
                            <span className="font-mono-num font-bold text-slate-900">
                              {idx + 1}
                            </span>
                            <div className="flex items-center gap-2" dir="ltr">
                              {letters.slice(0, count).map((ltr) => (
                                <span
                                  key={ltr}
                                  className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-700 font-mono-num text-[10px] font-bold text-slate-800"
                                >
                                  {ltr}
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Toggleable / Separate Answer Key & Justification */}
                {showAnswerKey && (
                  <section className="print-sheet rounded-xl border border-slate-300 bg-white p-6 text-slate-900 shadow-sm">
                    <div className="mb-4 flex items-center justify-between border-b-2 border-slate-900 pb-3">
                      <div>
                        <h3 className="font-display text-lg font-bold text-slate-950">
                          نموذج الإجابة والتفسير — {model.modelLabel}
                        </h3>
                        <p className="text-xs text-slate-600">
                          {assessment.branding.title} · {assessment.unitTopic}
                        </p>
                      </div>
                      <span className="text-xs font-bold tabular-nums">
                        إجمالي الدرجات: {totals.totalPoints}
                      </span>
                    </div>

                    {model.dictationItems.length > 0 && (
                      <div className="mb-5">
                        <h4 className="mb-2 text-xs font-bold text-slate-800">
                          إجابات التسميع والمفردات
                        </h4>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {model.dictationItems.map((d, idx) => (
                            <div
                              key={d.id}
                              className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                            >
                              <span className="font-mono-num font-bold text-slate-500 ml-1">
                                {idx + 1}.
                              </span>
                              <span className="font-semibold text-slate-900">{d.prompt}</span>
                              <span className="mx-1 text-slate-400">←</span>
                              <span className="font-bold text-teal-800">{d.answer}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-800">
                        إجابات الأسئلة والتفسير التربوي
                      </h4>
                      <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                        {model.questions.map((q, idx) => (
                          <div key={q.id} className="p-3 text-xs space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                س{idx + 1}: <span className="text-teal-800">{q.correctAnswer}</span>
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {q.topic} · {DIFFICULTY_LABELS[q.difficulty]}
                              </span>
                            </div>
                            {q.explanation && (
                              <p className="text-slate-600 leading-relaxed">{q.explanation}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </section>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
};
