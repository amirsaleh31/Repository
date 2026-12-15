import React, { useEffect, useState } from "react";
import { Loader2, Printer, Sparkles } from "lucide-react";
import { BuilderWorkspace } from "./components/BuilderWorkspace";
import { InteractiveQuizMode } from "./components/InteractiveQuizMode";
import { PrintStudio } from "./components/PrintStudio";
import { WeaknessAndHistory } from "./components/WeaknessAndHistory";
import type {
  DictationItem,
  GeneratedAssessment,
  GenerationConfig,
  PageImagePayload,
  QuestionItem,
  TeacherBranding,
  VocabItem,
  WeaknessRecord,
} from "./types";
import { MODE_LABELS, createId } from "./utils/assessmentUtils";
import {
  deleteSavedAssessment,
  deleteWeaknessRecord,
  loadSavedAssessments,
  loadSavedBranding,
  loadWeaknessRecords,
  saveAssessmentToHistory,
  saveBranding,
  saveWeaknessRecord,
} from "./utils/storage";
import { extractPdfRange, type PdfDocumentHandle } from "./utils/pdfExtractor";

type ActiveTab = "builder" | "studio" | "quiz" | "weakness";

const DEFAULT_CONFIG: GenerationConfig = {
  mode: "daily_quiz",
  outputLanguage: "bilingual",
  unitTopic: "",
  fromPage: 1,
  toPage: 5,
  easyCount: 4,
  mediumCount: 5,
  hardCount: 3,
  dictationCount: 10,
  dictationDirection: "ar_to_en",
  dailyMcqCount: 10,
  dailyTranslationCount: 2,
  selectedTypes: ["mcq", "translation"],
  includeTraps: false,
  pointsPerDictation: 1,
  pointsPerObjective: 1,
  pointsPerEssay: 2,
  weakTopicsInput: "",
  fastMode: true,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("builder");
  const [sourceText, setSourceText] = useState("");
  const [sourceImages, setSourceImages] = useState<PageImagePayload[]>([]);
  const [config, setConfig] = useState<GenerationConfig>(DEFAULT_CONFIG);
  const [vocabList, setVocabList] = useState<VocabItem[]>([]);
  const [branding, setBranding] = useState<TeacherBranding>(() => loadSavedBranding());

  const [currentAssessment, setCurrentAssessment] = useState<GeneratedAssessment | null>(null);
  const [savedAssessments, setSavedAssessments] = useState<GeneratedAssessment[]>(() =>
    loadSavedAssessments()
  );
  const [weaknessRecords, setWeaknessRecords] = useState<WeaknessRecord[]>(() =>
    loadWeaknessRecords()
  );

  const [isGenerating, setIsGenerating] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [streamedItemsCount, setStreamedItemsCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pdfHandle, setPdfHandle] = useState<PdfDocumentHandle | null>(null);

  useEffect(() => {
    saveBranding(branding);
  }, [branding]);

  useEffect(() => {
    if (!isGenerating) {
      setElapsedSeconds(0);
      setStreamedItemsCount(0);
      return;
    }
    const startedAt = Date.now();
    const timer = setInterval(() => {
      setElapsedSeconds(Number(((Date.now() - startedAt) / 1000).toFixed(1)));
    }, 100);
    return () => clearInterval(timer);
  }, [isGenerating]);

  const handleGenerate = async (overrideConfig?: GenerationConfig) => {
    const activeConfig = overrideConfig || config;
    setErrorMsg(null);

    let effectiveText = sourceText;
    let effectiveImages = sourceImages;

    // If a PDF was uploaded but user clicked Generate directly, auto-extract the selected page range
    if (!effectiveText.trim() && effectiveImages.length === 0 && pdfHandle) {
      setIsGenerating(true);
      try {
        const extracted = await extractPdfRange(
          pdfHandle,
          activeConfig.fromPage,
          activeConfig.toPage
        );
        if (extracted.text.trim()) {
          effectiveText = extracted.text;
          setSourceText(extracted.text);
        }
        if (extracted.images.length > 0) {
          effectiveImages = extracted.images;
          setSourceImages(extracted.images);
        }
      } catch (err) {
        setIsGenerating(false);
        setErrorMsg(
          `تعذر استخراج الصفحات من ملف PDF: ${err instanceof Error ? err.message : "خطأ غير متوقع"}`
        );
        return;
      }
    }

    if (
      !effectiveText.trim() &&
      effectiveImages.length === 0 &&
      !activeConfig.unitTopic.trim() &&
      !(activeConfig.customInstruction || "").trim()
    ) {
      setErrorMsg("اكتب ما تريد توليده في خانة الأمر السريع أو أدخل نص الدرس / اسم الوحدة.");
      setActiveTab("builder");
      return;
    }

    setIsGenerating(true);
    setStreamedItemsCount(0);
    try {
      const selectedVocab = vocabList.filter((v) => v.selected);
      const payloadBody = JSON.stringify({
        sourceText: effectiveText,
        images: effectiveImages,
        config: activeConfig,
        selectedVocab,
      });

      let verifiedData: {
        dictationItems?: Partial<DictationItem>[];
        questions?: Partial<QuestionItem>[];
      } | null = null;

      try {
        const res = await fetch("/api/generate-assessment-stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payloadBody,
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || "تعذر توليد الأسئلة من الخادم");
        }

        const reader = res.body?.getReader();
        if (reader) {
          const decoder = new TextDecoder("utf-8");
          let sseBuffer = "";
          let jsonBuffer = "";

          const processSseLine = (rawLine: string) => {
            const trimmed = rawLine.trim();
            if (!trimmed.startsWith("data:")) return;
            const payloadStr = trimmed.slice(5).trim();
            if (!payloadStr) return;
            const evt = JSON.parse(payloadStr) as {
              chunk?: string;
              done?: boolean;
              assessment?: {
                dictationItems?: Partial<DictationItem>[];
                questions?: Partial<QuestionItem>[];
              };
              error?: string;
            };
            if (evt.error) {
              throw new Error(evt.error);
            }
            if (evt.chunk) {
              jsonBuffer += evt.chunk;
              const matches = jsonBuffer.match(/"prompt"\s*:/g);
              if (matches) {
                setStreamedItemsCount(matches.length);
              }
            }
            if (evt.done && evt.assessment) {
              verifiedData = evt.assessment;
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            sseBuffer += decoder.decode(value, { stream: true });

            const lines = sseBuffer.split("\n");
            sseBuffer = lines.pop() || "";

            for (const line of lines) {
              processSseLine(line);
            }
          }

          if (sseBuffer.trim()) {
            processSseLine(sseBuffer);
          }

          if (!verifiedData && jsonBuffer.trim()) {
            const cleanJson = jsonBuffer
              .trim()
              .replace(/^```json\s*/i, "")
              .replace(/^```\s*/i, "")
              .replace(/```$/i, "")
              .trim();
            verifiedData = JSON.parse(cleanJson);
          }
        }
      } catch (streamErr) {
        // If SSE failed due to proxy buffering or incomplete stream, fall back to direct JSON endpoint
        const msg = streamErr instanceof Error ? streamErr.message : "";
        if (msg.includes("مفتاح") || msg.includes("403") || msg.includes("429")) {
          throw streamErr;
        }
      }

      const expectedQuestionsCount =
        activeConfig.mode === "daily_quiz"
          ? Math.max(1, activeConfig.dailyMcqCount + activeConfig.dailyTranslationCount)
          : Math.max(1, activeConfig.easyCount + activeConfig.mediumCount + activeConfig.hardCount);

      if (
        !verifiedData ||
        (expectedQuestionsCount > 0 &&
          (!verifiedData.questions || verifiedData.questions.length === 0)) ||
        ((!verifiedData.questions || verifiedData.questions.length === 0) &&
          (!verifiedData.dictationItems || verifiedData.dictationItems.length === 0))
      ) {
        const fallbackRes = await fetch("/api/generate-assessment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payloadBody,
        });
        const fallbackData = await fallbackRes.json();
        if (!fallbackRes.ok) {
          throw new Error(fallbackData.error || "تعذر توليد الأسئلة من الخادم");
        }
        verifiedData = fallbackData;
      }

      const resolvedData = verifiedData ?? { dictationItems: [], questions: [] };

      const dictationItems: DictationItem[] = (resolvedData.dictationItems || [])
        .filter((d) => d && typeof d.prompt === "string" && d.prompt.trim().length > 0)
        .map((d: Partial<DictationItem>) => ({
          id: createId("dic"),
          prompt: d.prompt || "",
          answer: d.answer || "",
          partOfSpeech: d.partOfSpeech || "",
          points: Number(d.points) || activeConfig.pointsPerDictation || 1,
        }));

      const questions: QuestionItem[] = (resolvedData.questions || [])
        .filter((q) => q && typeof q.prompt === "string" && q.prompt.trim().length > 0)
        .map((q: Partial<QuestionItem>) => {
          const isSubjective =
            q.type === "translation" ||
            q.type === "essay" ||
            q.type === "writing_prompt";
          return {
            id: createId("q"),
            type: q.type || "mcq",
            difficulty: q.difficulty || "medium",
            topic: q.topic || activeConfig.unitTopic || "موضوع عام",
            prompt: q.prompt || "",
            underlinedPart: q.underlinedPart || "",
            options: Array.isArray(q.options) ? q.options : [],
            correctAnswer: q.correctAnswer || "",
            explanation: q.explanation || "",
            points:
              Number(q.points) ||
              (isSubjective ? activeConfig.pointsPerEssay : activeConfig.pointsPerObjective) ||
              1,
            isTrap: Boolean(q.isTrap),
            translationDirection: q.translationDirection,
            writingLines: q.writingLines || (q.type === "writing_prompt" ? 6 : 2),
          };
        });

      if (questions.length === 0 && dictationItems.length === 0) {
        throw new Error("لم ترجع أي أسئلة صالحة من التوليد. يرجى إعادة المحاولة.");
      }
      if (expectedQuestionsCount > 0 && questions.length === 0) {
        throw new Error("تعذر عرض الأسئلة في هذا الطلب، يرجى الضغط على توليد مرة أخرى.");
      }

      const extractedVocab: VocabItem[] =
        vocabList.length > 0
          ? vocabList
          : dictationItems.map((d) => ({
              id: createId("voc"),
              word: activeConfig.dictationDirection === "en_to_ar" ? d.prompt : d.answer,
              partOfSpeech: "word",
              arabicMeaning: activeConfig.dictationDirection === "en_to_ar" ? d.answer : d.prompt,
              difficulty: "medium",
              selected: true,
            }));

      if (vocabList.length === 0 && extractedVocab.length > 0) {
        setVocabList(extractedVocab);
      }

      const nextTitle =
        branding.title && branding.title !== "كويز الحصة الأسبوعي"
          ? branding.title
          : `${MODE_LABELS[activeConfig.mode]}${activeConfig.unitTopic ? ` - ${activeConfig.unitTopic}` : ""}`;

      const nextAssessment: GeneratedAssessment = {
        id: createId("exam"),
        createdAt: new Date().toISOString(),
        mode: activeConfig.mode,
        outputLanguage: activeConfig.outputLanguage,
        unitTopic: activeConfig.unitTopic || activeConfig.customInstruction?.slice(0, 60) || "الدرس المحدد",
        pageRangeLabel: `من صفحة ${activeConfig.fromPage} إلى ${activeConfig.toPage}`,
        dictationDirection: activeConfig.dictationDirection,
        dictationItems,
        questions,
        branding: {
          ...branding,
          title: nextTitle,
        },
        layoutPreset: activeConfig.mode === "daily_quiz" ? "a5_compact" : "a4_formal",
        vocabList: extractedVocab,
      };

      setCurrentAssessment(nextAssessment);
      setSavedAssessments(saveAssessmentToHistory(nextAssessment));
      setActiveTab("studio");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "حدث خطأ غير متوقع أثناء التوليد."
      );
      setActiveTab("builder");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleUpdateAssessment = (next: GeneratedAssessment) => {
    setCurrentAssessment(next);
    setBranding(next.branding);
  };

  const handleSaveToHistory = (assessment: GeneratedAssessment) => {
    setSavedAssessments(saveAssessmentToHistory(assessment));
  };

  const handleOpenSaved = (
    assessment: GeneratedAssessment,
    targetTab: "studio" | "quiz"
  ) => {
    setCurrentAssessment(assessment);
    setBranding(assessment.branding);
    setActiveTab(targetTab);
  };

  const handleDuplicateSaved = (assessment: GeneratedAssessment) => {
    const copy: GeneratedAssessment = {
      ...assessment,
      id: createId("exam"),
      createdAt: new Date().toISOString(),
      branding: {
        ...assessment.branding,
        title: `${assessment.branding.title} (نسخة)`,
        date: new Date().toISOString().slice(0, 10),
      },
    };
    setSavedAssessments(saveAssessmentToHistory(copy));
    setCurrentAssessment(copy);
    setActiveTab("studio");
  };

  const handleDeleteSaved = (id: string) => {
    setSavedAssessments(deleteSavedAssessment(id));
  };

  const handleAddWeaknessRecord = (record: WeaknessRecord) => {
    setWeaknessRecords(saveWeaknessRecord(record));
  };

  const handleDeleteWeaknessRecord = (id: string) => {
    setWeaknessRecords(deleteWeaknessRecord(id));
  };

  const handleGenerateRemediationFromTopics = (topicsText: string) => {
    setConfig((prev) => ({
      ...prev,
      mode: "remediation",
      weakTopicsInput: topicsText,
      dictationCount: 0,
      easyCount: 3,
      mediumCount: 5,
      hardCount: 2,
      selectedTypes: ["mcq", "error_correction", "fill_blank"],
    }));
    setActiveTab("builder");
  };

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: "builder", label: "إعداد الأسئلة" },
    { id: "studio", label: "المعاينة والطباعة" },
    { id: "quiz", label: "الاختبار التفاعلي" },
    { id: "weakness", label: "الضعف والسجل" },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar (Hidden in Print) */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-8 px-5 py-3.5">
          {/* Zone 1: Single-line Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab("builder")}
            className="font-display text-lg font-extrabold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            مساعد المعلم الذكي
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav
            aria-label="التنقل الرئيسي"
            className="hidden md:flex items-center gap-6 text-sm font-semibold"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? "border-teal-700 text-teal-800"
                      : "border-transparent text-slate-600 hover:text-slate-950"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="shrink-0">
            {activeTab === "studio" && currentAssessment ? (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                <Printer className="h-3.5 w-3.5" />
                طباعة الورقة
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleGenerate()}
                disabled={isGenerating}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isGenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {isGenerating ? `جاري التنفيذ (${elapsedSeconds} ث)` : "توليد الآن"}
              </button>
            )}
          </div>
        </div>

        {/* Mobile Nav Strip */}
        <div className="flex items-center gap-2 overflow-x-auto border-t border-slate-100 px-4 py-2 md:hidden">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                  active
                    ? "bg-teal-50 text-teal-900"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="px-4 py-6 sm:px-6">
        {errorMsg && (
          <div
            role="alert"
            className="no-print mx-auto mb-5 flex max-w-[1320px] items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-900"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="rounded px-2 py-1 text-xs text-red-700 hover:bg-red-100"
            >
              إغلاق
            </button>
          </div>
        )}
        {activeTab === "builder" && (
          <BuilderWorkspace
            sourceText={sourceText}
            setSourceText={setSourceText}
            sourceImages={sourceImages}
            setSourceImages={setSourceImages}
            config={config}
            setConfig={setConfig}
            vocabList={vocabList}
            setVocabList={setVocabList}
            isGenerating={isGenerating}
            elapsedSeconds={elapsedSeconds}
            streamedItemsCount={streamedItemsCount}
            onGenerate={handleGenerate}
            pdfHandle={pdfHandle}
            setPdfHandle={setPdfHandle}
          />
        )}

        {activeTab === "studio" && (
          <PrintStudio
            assessment={currentAssessment}
            onUpdateAssessment={handleUpdateAssessment}
            onSaveToHistory={handleSaveToHistory}
            sourceText={sourceText}
            sourceImages={sourceImages}
            onGoToBuilder={() => setActiveTab("builder")}
          />
        )}

        {activeTab === "quiz" && (
          <InteractiveQuizMode
            assessment={currentAssessment}
            onLogWeakness={handleAddWeaknessRecord}
            onGoToBuilder={() => setActiveTab("builder")}
          />
        )}

        {activeTab === "weakness" && (
          <WeaknessAndHistory
            savedAssessments={savedAssessments}
            weaknessRecords={weaknessRecords}
            onOpenAssessment={handleOpenSaved}
            onDuplicateAssessment={handleDuplicateSaved}
            onDeleteAssessment={handleDeleteSaved}
            onAddWeaknessRecord={handleAddWeaknessRecord}
            onDeleteWeaknessRecord={handleDeleteWeaknessRecord}
            onGenerateRemediationFromTopics={handleGenerateRemediationFromTopics}
          />
        )}
      </main>
    </div>
  );
}
