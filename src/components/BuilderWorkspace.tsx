import React, { useRef, useState } from "react";
import {
  BookOpen,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Zap,
} from "lucide-react";
import type {
  AssessmentMode,
  GenerationConfig,
  OutputLanguage,
  PageImagePayload,
  QuestionType,
  VocabItem,
} from "../types";
import {
  MODE_LABELS,
  QUESTION_TYPE_LABELS,
  createId,
} from "../utils/assessmentUtils";
import {
  extractPdfRange,
  loadPdfMetadata,
  readImageFilesAsPayloads,
  type PdfDocumentHandle,
} from "../utils/pdfExtractor";
import { SAMPLE_LESSON_TEXT } from "../utils/storage";

interface BuilderWorkspaceProps {
  sourceText: string;
  setSourceText: (text: string) => void;
  sourceImages: PageImagePayload[];
  setSourceImages: React.Dispatch<React.SetStateAction<PageImagePayload[]>>;
  config: GenerationConfig;
  setConfig: React.Dispatch<React.SetStateAction<GenerationConfig>>;
  vocabList: VocabItem[];
  setVocabList: React.Dispatch<React.SetStateAction<VocabItem[]>>;
  isGenerating: boolean;
  elapsedSeconds: number;
  streamedItemsCount: number;
  onGenerate: (overrideConfig?: GenerationConfig) => void;
  errorMsg: string | null;
}

const ALL_MODES: AssessmentMode[] = [
  "daily_quiz",
  "full_exam",
  "homework",
  "vocab_drill",
  "remediation",
];

const ALL_QUESTION_TYPES: QuestionType[] = [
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
];

export const BuilderWorkspace: React.FC<BuilderWorkspaceProps> = ({
  sourceText,
  setSourceText,
  sourceImages,
  setSourceImages,
  config,
  setConfig,
  vocabList,
  setVocabList,
  isGenerating,
  elapsedSeconds,
  streamedItemsCount,
  onGenerate,
  errorMsg,
}) => {
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const txtInputRef = useRef<HTMLInputElement>(null);

  const [pdfHandle, setPdfHandle] = useState<PdfDocumentHandle | null>(null);
  const [pdfStatus, setPdfStatus] = useState<string>("");
  const [pdfProgress, setPdfProgress] = useState<{ current: number; total: number } | null>(null);
  const [isExtractingPdf, setIsExtractingPdf] = useState(false);

  const [isExtractingVocab, setIsExtractingVocab] = useState(false);
  const [vocabError, setVocabError] = useState<string | null>(null);
  const [newWord, setNewWord] = useState("");
  const [newMeaning, setNewMeaning] = useState("");

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsExtractingPdf(true);
    setPdfStatus("جاري فحص ملف الكتاب وتحديد عدد الصفحات...");
    setPdfProgress(null);
    try {
      const handle = await loadPdfMetadata(file);
      setPdfHandle(handle);
      const defaultTo = Math.min(handle.numPages, 6);
      setConfig((prev) => ({
        ...prev,
        fromPage: 1,
        toPage: defaultTo,
      }));
      setPdfStatus(
        `تم تحميل "${handle.fileName}" (${handle.numPages} صفحة). حدد نطاق الصفحات المطلوب ثم اضغط استخراج.`
      );
    } catch (err) {
      setPdfStatus(
        `تعذر قراءة ملف PDF: ${err instanceof Error ? err.message : "تأكد من سلامة الملف"}`
      );
    } finally {
      setIsExtractingPdf(false);
      e.target.value = "";
    }
  };

  const handleExtractRange = async () => {
    if (!pdfHandle) return;
    setIsExtractingPdf(true);
    setPdfProgress({ current: 0, total: 1 });
    try {
      const result = await extractPdfRange(
        pdfHandle,
        config.fromPage,
        config.toPage,
        (current, total, statusText) => {
          setPdfProgress({ current, total });
          setPdfStatus(statusText);
        }
      );
      if (result.text.trim()) {
        setSourceText(result.text);
      }
      if (result.images.length > 0) {
        setSourceImages(result.images);
      }
      setPdfStatus(
        result.usedOcrFallback
          ? `تم تجهيز ${result.images.length} صفحة مصورة من النطاق (${config.fromPage} إلى ${config.toPage}) للقراءة الذكية.`
          : `تم استخراج النص من ${result.extractedPagesCount} صفحة (${config.fromPage} إلى ${config.toPage}) بنجاح.`
      );
    } catch (err) {
      setPdfStatus(
        `حدث خطأ أثناء الاستخراج: ${err instanceof Error ? err.message : "خطأ غير متوقع"}`
      );
    } finally {
      setIsExtractingPdf(false);
      setPdfProgress(null);
    }
  };

  const handleImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const payloads = await readImageFilesAsPayloads(files);
    setSourceImages((prev) => [...prev, ...payloads].slice(0, 12));
    e.target.value = "";
  };

  const handleTxtUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setSourceText(text);
    e.target.value = "";
  };

  const handleExtractVocabulary = async () => {
    setVocabError(null);
    if (!sourceText.trim() && sourceImages.length === 0) {
      setVocabError("يرجى لصق نص الدرس أو استخراج صفحات من الكتاب أولاً.");
      return;
    }
    setIsExtractingVocab(true);
    try {
      const res = await fetch("/api/extract-vocab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceText,
          images: sourceImages,
          unitTopic: config.unitTopic,
          pageRangeLabel: `من ${config.fromPage} إلى ${config.toPage}`,
          outputLanguage: config.outputLanguage,
          count: Math.max(16, config.dictationCount + 6),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "تعذر استخراج المفردات");
      }
      const items: VocabItem[] = (data.vocabulary || []).map(
        (v: {
          word: string;
          partOfSpeech: string;
          arabicMeaning: string;
          example?: string;
          difficulty?: "easy" | "medium" | "hard";
        }) => ({
          id: createId("voc"),
          word: v.word,
          partOfSpeech: v.partOfSpeech || "word",
          arabicMeaning: v.arabicMeaning,
          example: v.example || "",
          difficulty: v.difficulty || "medium",
          selected: true,
        })
      );
      setVocabList(items);
    } catch (err) {
      setVocabError(err instanceof Error ? err.message : "فشل استخراج المفردات");
    } finally {
      setIsExtractingVocab(false);
    }
  };

  const handleAddManualWord = () => {
    if (!newWord.trim() || !newMeaning.trim()) return;
    setVocabList((prev) => [
      {
        id: createId("voc"),
        word: newWord.trim(),
        partOfSpeech: "custom",
        arabicMeaning: newMeaning.trim(),
        difficulty: "medium",
        selected: true,
      },
      ...prev,
    ]);
    setNewWord("");
    setNewMeaning("");
  };

  const toggleQuestionType = (qt: QuestionType) => {
    setConfig((prev) => {
      const exists = prev.selectedTypes.includes(qt);
      if (exists && prev.selectedTypes.length === 1) return prev;
      return {
        ...prev,
        selectedTypes: exists
          ? prev.selectedTypes.filter((t) => t !== qt)
          : [...prev.selectedTypes, qt],
      };
    });
  };

  const handleModeChange = (mode: AssessmentMode) => {
    setConfig((prev) => {
      if (mode === "daily_quiz") {
        return {
          ...prev,
          mode,
          dictationCount: 10,
          dailyMcqCount: 10,
          dailyTranslationCount: 2,
          easyCount: 4,
          mediumCount: 5,
          hardCount: 3,
          selectedTypes: ["mcq", "translation"],
        };
      }
      if (mode === "vocab_drill") {
        return {
          ...prev,
          mode,
          dictationCount: 12,
          easyCount: 4,
          mediumCount: 6,
          hardCount: 2,
          selectedTypes: ["mcq", "definitions", "synonyms_antonyms", "prepositions", "fill_blank"],
        };
      }
      if (mode === "remediation") {
        return {
          ...prev,
          mode,
          dictationCount: 0,
          easyCount: 3,
          mediumCount: 5,
          hardCount: 2,
          selectedTypes: ["mcq", "error_correction", "fill_blank"],
        };
      }
      if (mode === "homework") {
        return {
          ...prev,
          mode,
          dictationCount: 6,
          easyCount: 4,
          mediumCount: 6,
          hardCount: 4,
          selectedTypes: ["mcq", "fill_blank", "error_correction", "translation"],
        };
      }
      return {
        ...prev,
        mode,
        dictationCount: 0,
        easyCount: 6,
        mediumCount: 8,
        hardCount: 6,
        selectedTypes: ["mcq", "error_correction", "translation", "essay", "writing_prompt"],
      };
    });
  };

  const totalDifficultyQuestions =
    config.mode === "daily_quiz"
      ? config.dailyMcqCount + config.dailyTranslationCount
      : config.easyCount + config.mediumCount + config.hardCount;

  const estimatedTotalScore =
    config.mode === "daily_quiz"
      ? config.dictationCount * config.pointsPerDictation +
        config.dailyMcqCount * config.pointsPerObjective +
        config.dailyTranslationCount * config.pointsPerEssay
      : config.dictationCount * config.pointsPerDictation +
        totalDifficultyQuestions * config.pointsPerObjective;

  const selectedVocabCount = vocabList.filter((v) => v.selected).length;

  return (
    <div className="mx-auto max-w-[1320px] space-y-6">
      {/* Top Hero Summary Strip */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-slate-900">
            إعداد المحتوى وبناء الاختبارات والكويزات
          </h1>
          <p className="text-sm text-slate-600">
            اكتب طلبك مباشرة ليتم تنفيذه في ثوانٍ، أو ارفع كتاباً كبيراً (500+ صفحة) وحدد نطاق الصفحات.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSourceText(SAMPLE_LESSON_TEXT);
              setConfig((prev) => ({
                ...prev,
                unitTopic: "Unit 3: Sustainable Innovation & Modern Careers",
                fromPage: 42,
                toPage: 48,
              }));
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
          >
            <BookOpen className="h-4 w-4 text-teal-700" />
            تجربة درس نموذجي جاهز
          </button>
          <button
            type="button"
            onClick={() => onGenerate()}
            disabled={isGenerating}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                جاري التنفيذ ({elapsedSeconds} ثانية)...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                توليد الورقة الآن
              </>
            )}
          </button>
        </div>
      </div>

      {/* Fast Direct Command Bar */}
      <section className="rounded-xl border border-teal-200 bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-teal-700" />
            <h2 className="font-display text-base font-bold text-slate-900">
              أمر سريع — نفّذ ما تطلبه في ثوانٍ
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            يعمل مباشرة حتى بدون رفع ملف، أو بالاعتماد على المحتوى المرفق بالأسفل
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onGenerate();
          }}
          className="flex flex-col gap-2.5 sm:flex-row"
        >
          <input
            type="text"
            value={config.customInstruction || ""}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, customInstruction: e.target.value }))
            }
            placeholder="اكتب طلبك هنا... مثال: اعملي كويز 10 كلمات تسميع و 10 اختياري وجملتين ترجمة على قاعدة المضارع التام"
            className="flex-1 rounded-lg border border-slate-300 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={isGenerating}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {elapsedSeconds} ث
              </>
            ) : (
              <>
                <Zap className="h-4 w-4" />
                نفّذ فوراً
              </>
            )}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-500">أوامر جاهزة:</span>
          {[
            {
              label: "كويز حصة: 10 كلمات + 10 اختياري + 2 ترجمة",
              cmd: "كويز تسميع سريع للحصة: 10 كلمات تسميع + 10 أسئلة اختيار من متعدد + جملتين ترجمة من الدرس",
              mode: "daily_quiz" as AssessmentMode,
            },
            {
              label: "اختبار سريع على Present Perfect",
              cmd: "كويز على قاعدة المضارع التام Present Perfect: 8 أسئلة اختياري بفخاخ شائعة + 3 تصحيح خطأ",
              mode: "homework" as AssessmentMode,
            },
            {
              label: "تدريب حروف جر ومتلازمات",
              cmd: "تدريب مركز على حروف الجر والمتلازمات اللفظية والمترادفات: 12 سؤال اختيار من متعدد",
              mode: "vocab_drill" as AssessmentMode,
            },
            {
              label: "ورقة علاجية للأخطاء الشائعة",
              cmd: "ورقة علاجية مبسطة لمعالجة أكثر الأخطاء الشائعة في الأزمنة وحروف الجر مع شرح لكل سؤال",
              mode: "remediation" as AssessmentMode,
            },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={isGenerating}
              onClick={() => {
                const nextCfg: GenerationConfig = {
                  ...config,
                  mode: preset.mode,
                  customInstruction: preset.cmd,
                };
                setConfig(nextCfg);
                onGenerate(nextCfg);
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-teal-600 hover:bg-teal-50 hover:text-teal-900 disabled:opacity-50"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {isGenerating && (
          <div className="flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-900">
            <span>
              {streamedItemsCount > 0
                ? `يتم الآن استقبال الأسئلة مباشرة... تم تجهيز ${streamedItemsCount} عنصر حتى الآن`
                : "جاري بدء التوليد الفوري..."}
            </span>
            <span className="font-mono-num">{elapsedSeconds} ث</span>
          </div>
        )}
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
        >
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Right/Main Column: Source Textbook + Vocabulary */}
        <div className="space-y-6 lg:col-span-7">
          {/* 1. Textbook & Source Panel */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  1. مصدر الدرس واستهداف الصفحات
                </h2>
                <p className="text-xs text-slate-500">
                  يدعم ملفات PDF الضخمة (500+ صفحة) دون تجميد المتصفح، والصور الممسوحة، وملفات TXT.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={pdfInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={handlePdfUpload}
                  className="hidden"
                />
                <input
                  ref={imgInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleImagesUpload}
                  className="hidden"
                />
                <input
                  ref={txtInputRef}
                  type="file"
                  accept=".txt,text/plain"
                  onChange={handleTxtUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => pdfInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  رفع كتاب PDF
                </button>
                <button
                  type="button"
                  onClick={() => imgInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  رفع صور صفحات
                </button>
                <button
                  type="button"
                  onClick={() => txtInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <FileText className="h-3.5 w-3.5" />
                  ملف TXT
                </button>
              </div>
            </div>

            {/* Large PDF Range Extractor */}
            {pdfHandle && (
              <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                  <span className="font-semibold text-slate-900">{pdfHandle.fileName}</span>
                  <div className="flex items-center gap-2 text-slate-600 tabular-nums">
                    <span>{pdfHandle.numPages} صفحة</span>
                    <span aria-hidden="true">·</span>
                    <span>{(pdfHandle.fileSizeBytes / (1024 * 1024)).toFixed(1)} MB</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 sm:items-end">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      من صفحة
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={pdfHandle.numPages}
                      value={config.fromPage}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          fromPage: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      إلى صفحة
                    </label>
                    <input
                      type="number"
                      min={config.fromPage}
                      max={pdfHandle.numPages}
                      value={config.toPage}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          toPage: Math.max(prev.fromPage, Number(e.target.value) || prev.fromPage),
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExtractRange}
                      disabled={isExtractingPdf}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
                    >
                      {isExtractingPdf ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Layers className="h-4 w-4" />
                      )}
                      استخراج النطاق المحدد فقط
                    </button>
                  </div>
                </div>

                {pdfProgress && (
                  <div className="space-y-1">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-teal-100">
                      <div
                        className="h-full bg-teal-700 transition-all duration-150"
                        style={{
                          width: `${Math.round((pdfProgress.current / Math.max(1, pdfProgress.total)) * 100)}%`,
                        }}
                      />
                    </div>
                    <p className="text-xs text-teal-800">{pdfStatus}</p>
                  </div>
                )}
                {!pdfProgress && pdfStatus && (
                  <p className="text-xs text-slate-600">{pdfStatus}</p>
                )}
              </div>
            )}

            {/* Topic & Manual Page Range */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-8">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  عنوان الوحدة أو الدرس المستهدف
                </label>
                <input
                  type="text"
                  value={config.unitTopic}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, unitTopic: e.target.value }))
                  }
                  placeholder="مثال: Unit 3 - Grammar & Vocabulary / الفصل الثاني: الكهرباء"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              {!pdfHandle && (
                <>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      من ص
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={config.fromPage}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          fromPage: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      إلى ص
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={config.toPage}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          toPage: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </>
              )}
            </div>

            {/* Uploaded Scan Images Strip */}
            {sourceImages.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>صفحات مصورة مرفقة ({sourceImages.length})</span>
                  <button
                    type="button"
                    onClick={() => setSourceImages([])}
                    className="text-red-600 hover:underline"
                  >
                    مسح جميع الصور
                  </button>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {sourceImages.map((img, idx) => (
                    <div
                      key={idx}
                      className="relative h-20 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                    >
                      <img
                        src={`data:${img.mimeType};base64,${img.data}`}
                        alt={`صفحة ${img.pageNumber || idx + 1}`}
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setSourceImages((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="حذف الصفحة"
                        className="absolute top-1 left-1 rounded bg-slate-900/75 p-0.5 text-white hover:bg-red-600"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Direct Text Area */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  محتوى الدرس النصي (يمكنك اللصق أو التعديل مباشرة)
                </label>
                <span className="text-xs text-slate-500 tabular-nums">
                  {sourceText.length.toLocaleString("en-US")} حرف
                </span>
              </div>
              <textarea
                rows={7}
                value={sourceText}
                onChange={(e) => setSourceText(e.target.value)}
                placeholder="ألصق نص الدرس أو قواعد الوحدة أو فقرة القراءة هنا، أو استخرجها تلقائياً من الكتاب بالأعلى..."
                className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm leading-relaxed focus:border-teal-600 focus:outline-none"
              />
            </div>
          </section>

          {/* 2. Vocabulary Extractor & Editor */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  2. استخراج وإدارة الكلمات والمفردات
                </h2>
                <p className="text-xs text-slate-500">
                  استخرج أهم كلمات الوحدة مع معانيها العربية وعدّلها أو اختر الكلمات المطلوبة في التسميع.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExtractVocabulary}
                disabled={isExtractingVocab}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-white px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-60 whitespace-nowrap"
              >
                {isExtractingVocab ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {vocabList.length > 0 ? "إعادة استخراج الكلمات" : "استخراج كلمات الوحدة"}
              </button>
            </div>

            {vocabError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {vocabError}
              </div>
            )}

            {/* Add custom word quickly */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <input
                type="text"
                dir="ltr"
                value={newWord}
                onChange={(e) => setNewWord(e.target.value)}
                placeholder="إضافة كلمة (مثال: sustainable)"
                className="sm:col-span-5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
              />
              <input
                type="text"
                value={newMeaning}
                onChange={(e) => setNewMeaning(e.target.value)}
                placeholder="المعنى العربي (مثال: مستدام)"
                className="sm:col-span-5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddManualWord}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                إضافة
              </button>
            </div>

            {vocabList.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                لم يتم استخراج كلمات بعد. اضغط على «استخراج كلمات الوحدة» أو أضف كلمات يدوياً لتظهر هنا، أو اترك الذكاء الاصطناعي يختارها أثناء التوليد.
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span className="tabular-nums">
                    المختار للتسميع والأسئلة: {selectedVocabCount} من {vocabList.length} كلمة
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setVocabList((prev) => prev.map((v) => ({ ...v, selected: true })))
                      }
                      className="text-teal-700 hover:underline"
                    >
                      تحديد الكل
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setVocabList((prev) => prev.map((v) => ({ ...v, selected: false })))
                      }
                      className="text-slate-600 hover:underline"
                    >
                      إلغاء التحديد
                    </button>
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
                  <table className="w-full text-right text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="p-2.5 w-9">اختيار</th>
                        <th className="p-2.5">الكلمة / المصطلح</th>
                        <th className="p-2.5">المعنى العربي</th>
                        <th className="p-2.5 w-10">حذف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {vocabList.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/70">
                          <td className="p-2 text-center">
                            <input
                              type="checkbox"
                              checked={item.selected}
                              onChange={() =>
                                setVocabList((prev) =>
                                  prev.map((v) =>
                                    v.id === item.id ? { ...v, selected: !v.selected } : v
                                  )
                                )
                              }
                              className="h-4 w-4 accent-teal-700"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              dir="ltr"
                              value={item.word}
                              onChange={(e) =>
                                setVocabList((prev) =>
                                  prev.map((v) =>
                                    v.id === item.id ? { ...v, word: e.target.value } : v
                                  )
                                )
                              }
                              className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-medium text-slate-900 focus:border-slate-300 focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={item.arabicMeaning}
                              onChange={(e) =>
                                setVocabList((prev) =>
                                  prev.map((v) =>
                                    v.id === item.id
                                      ? { ...v, arabicMeaning: e.target.value }
                                      : v
                                  )
                                )
                              }
                              className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-slate-700 focus:border-slate-300 focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setVocabList((prev) => prev.filter((v) => v.id !== item.id))
                              }
                              className="text-slate-400 hover:text-red-600"
                              aria-label="حذف الكلمة"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Left/Control Column: Mode, Daily Quiz Customizer, Difficulty & Grading */}
        <div className="space-y-6 lg:col-span-5">
          {/* 3. Mode & Language */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <SlidersHorizontal className="h-4 w-4 text-teal-700" />
              <h2 className="font-display text-lg font-bold text-slate-900">
                3. نوع الورقة وتوزيع الأسئلة
              </h2>
            </div>

            <div>
              <label className="mb-2 block text-xs font-semibold text-slate-700">
                اختر الوضع المطلوب
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ALL_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleModeChange(m)}
                    className={`rounded-lg border px-3 py-2.5 text-right text-xs font-semibold transition-colors whitespace-nowrap truncate ${
                      config.mode === m
                        ? "border-teal-700 bg-teal-50 text-teal-900"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {MODE_LABELS[m]}
                  </button>
                ))}
              </div>
            </div>

            {config.mode === "remediation" && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  نقاط الضعف المستهدفة في الورقة العلاجية
                </label>
                <textarea
                  rows={2}
                  value={config.weakTopicsInput || ""}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, weakTopicsInput: e.target.value }))
                  }
                  placeholder="مثال: الفرق بين since و for، حروف الجر مع make و do، تصحيح أخطاء الماضي البسيط..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-600 focus:outline-none"
                />
              </div>
            )}

            {/* Dedicated Daily Session Quiz Customizer */}
            {config.mode === "daily_quiz" ? (
              <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-4 space-y-3">
                <h3 className="text-sm font-bold text-teal-900">
                  مخصص كويز التسميع السريع للحصة
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      كلمات التسميع
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={40}
                      value={config.dictationCount}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          dictationCount: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold tabular-nums focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      اختيار من متعدد
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={config.dailyMcqCount}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setConfig((prev) => ({
                          ...prev,
                          dailyMcqCount: val,
                        }));
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold tabular-nums focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      جمل الترجمة
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={15}
                      value={config.dailyTranslationCount}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          dailyTranslationCount: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold tabular-nums focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    اتجاه جدول التسميع
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({ ...prev, dictationDirection: "ar_to_en" }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                        config.dictationDirection === "ar_to_en"
                          ? "border-teal-700 bg-white text-teal-900"
                          : "border-slate-200 bg-slate-50 text-slate-600"
                      }`}
                    >
                      كلمة عربية ← يكتب الإنجليزية
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({ ...prev, dictationDirection: "en_to_ar" }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                        config.dictationDirection === "en_to_ar"
                          ? "border-teal-700 bg-white text-teal-900"
                          : "border-slate-200 bg-slate-50 text-slate-600"
                      }`}
                    >
                      كلمة إنجليزية ← يكتب العربية
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Optional Dictation Count for other modes */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      كلمات تسميع إضافية (اختياري)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={config.dictationCount}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          dictationCount: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm tabular-nums focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      اتجاه التسميع
                    </label>
                    <select
                      value={config.dictationDirection}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          dictationDirection: e.target.value as "ar_to_en" | "en_to_ar",
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    >
                      <option value="ar_to_en">عربي ← إنجليزي</option>
                      <option value="en_to_ar">إنجليزي ← عربي</option>
                    </select>
                  </div>
                </div>

                {/* Question Types Checklist */}
                <div>
                  <label className="mb-2 block text-xs font-semibold text-slate-700">
                    أنواع الأسئلة المطلوبة
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ALL_QUESTION_TYPES.map((qt) => {
                      const active = config.selectedTypes.includes(qt);
                      return (
                        <button
                          key={qt}
                          type="button"
                          onClick={() => toggleQuestionType(qt)}
                          className={`rounded-lg border px-2.5 py-1.5 text-right text-xs font-medium transition-colors whitespace-nowrap truncate ${
                            active
                              ? "border-teal-700 bg-teal-50 text-teal-900"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {active ? "✓ " : ""}
                          {QUESTION_TYPE_LABELS[qt]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {/* Exact Difficulty Breakdown */}
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  توزيع الصعوبة الدقيق
                </span>
                <span className="text-xs font-semibold text-teal-800 tabular-nums">
                  إجمالي الأسئلة: {totalDifficultyQuestions} سؤال
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-600">
                    أسئلة سهلة
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={config.easyCount}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        easyCount: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-semibold tabular-nums focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-600">
                    أسئلة متوسطة
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={config.mediumCount}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        mediumCount: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-semibold tabular-nums focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-600">
                    أسئلة صعبة
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={config.hardCount}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        hardCount: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-semibold tabular-nums focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Grading & Output Language */}
            <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-3">
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">
                  درجة الكلمة
                </label>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={config.pointsPerDictation}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      pointsPerDictation: Math.max(0.5, Number(e.target.value) || 1),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">
                  درجة السؤال الموضوعي
                </label>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={config.pointsPerObjective}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      pointsPerObjective: Math.max(0.5, Number(e.target.value) || 1),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">
                  درجة المقالي/الترجمة
                </label>
                <input
                  type="number"
                  min={1}
                  step={0.5}
                  value={config.pointsPerEssay}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      pointsPerEssay: Math.max(1, Number(e.target.value) || 2),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <span>الدرجة الكلية المتوقعة للورقة</span>
              <span className="font-mono-num text-sm font-bold text-slate-900">
                {estimatedTotalScore} درجة
              </span>
            </div>

            {/* Output Language & Traps Toggle */}
            <div className="space-y-3 border-t border-slate-100 pt-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  لغة الإخراج
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "bilingual", label: "ثنائي اللغة" },
                      { id: "en", label: "الإنجليزية" },
                      { id: "ar", label: "العربية" },
                    ] as Array<{ id: OutputLanguage; label: string }>
                  ).map((lang) => (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({ ...prev, outputLanguage: lang.id }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                        config.outputLanguage === lang.id
                          ? "border-teal-700 bg-teal-50 text-teal-900"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={config.includeTraps}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, includeTraps: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 accent-teal-700"
                />
                <span className="text-xs leading-relaxed text-slate-700">
                  <strong className="block text-slate-900">
                    أسئلة فخاخ شائعة وتفكير نقدي
                  </strong>
                  تضمين مشتتات ذكية، وأفكار يخطئ فيها الطلاب، وربط بين نقاط الدرس.
                </span>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, fastMode: true }))}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    config.fastMode !== false
                      ? "border-teal-700 bg-teal-50 text-teal-900"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  السرعة الفائقة (ثوانٍ)
                </button>
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, fastMode: false }))}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    config.fastMode === false
                      ? "border-teal-700 bg-teal-50 text-teal-900"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  تحليل أعمق
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onGenerate()}
              disabled={isGenerating}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {streamedItemsCount > 0
                    ? `تم تجهيز ${streamedItemsCount} عنصر (${elapsedSeconds} ث)...`
                    : `جاري البناء السريع (${elapsedSeconds} ثانية)...`}
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  توليد الورقة والانتقال للاستوديو
                </>
              )}
            </button>
          </section>
        </div>
      </div>
    </div>
  );
};
