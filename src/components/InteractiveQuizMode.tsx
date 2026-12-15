import React, { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  RotateCcw,
  Save,
  XCircle,
} from "lucide-react";
import type { GeneratedAssessment, WeaknessRecord } from "../types";
import {
  MODE_LABELS,
  computeAssessmentTotals,
  createId,
  isEnglishDominant,
} from "../utils/assessmentUtils";

interface InteractiveQuizModeProps {
  assessment: GeneratedAssessment | null;
  onLogWeakness: (record: WeaknessRecord) => void;
  onGoToBuilder: () => void;
}

export const InteractiveQuizMode: React.FC<InteractiveQuizModeProps> = ({
  assessment,
  onLogWeakness,
  onGoToBuilder,
}) => {
  const [studentName, setStudentName] = useState("");
  const [batchName, setBatchName] = useState(assessment?.branding.batchName || "");
  const [dictationAnswers, setDictationAnswers] = useState<Record<string, string>>({});
  const [questionAnswers, setQuestionAnswers] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [loggedNotice, setLoggedNotice] = useState(false);

  if (!assessment) {
    return (
      <div className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-10 text-center space-y-4">
        <h2 className="font-display text-xl font-bold text-slate-900">
          لا يوجد اختبار تفاعلي نشط حالياً
        </h2>
        <p className="text-sm text-slate-600">
          قم بتوليد اختبار أو كويز أولاً أو افتح اختباراً محفوظاً من السجل لتجربته في وضع الطالب التفاعلي.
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

  const normalize = (val: string) =>
    val.trim().toLowerCase().replace(/\s+/g, " ");

  const isDictationCorrect = (id: string, expected: string) => {
    const userVal = normalize(dictationAnswers[id] || "");
    const expVal = normalize(expected);
    if (!userVal) return false;
    // Allow matching any slash-separated synonym e.g. "eco-friendly / sustainable"
    const acceptedParts = expVal.split(/[/،,]/).map((s) => s.trim()).filter(Boolean);
    return userVal === expVal || acceptedParts.includes(userVal);
  };

  const isQuestionCorrect = (qId: string, correctAnswer: string, hasOptions: boolean) => {
    const userVal = normalize(questionAnswers[qId] || "");
    const expVal = normalize(correctAnswer);
    if (!userVal) return false;
    if (hasOptions) return userVal === expVal;
    return userVal === expVal || expVal.includes(userVal) && userVal.length >= 4;
  };

  // Compute live score when submitted
  let earnedPoints = 0;
  const missedTopics: string[] = [];

  if (submitted) {
    assessment.dictationItems.forEach((d) => {
      if (isDictationCorrect(d.id, d.answer)) {
        earnedPoints += d.points;
      } else {
        missedTopics.push(`تسميع: ${d.prompt}`);
      }
    });
    assessment.questions.forEach((q) => {
      const hasOptions = Boolean(q.options && q.options.length > 0);
      if (isQuestionCorrect(q.id, q.correctAnswer, hasOptions)) {
        earnedPoints += q.points;
      } else if (q.topic) {
        missedTopics.push(q.topic);
      }
    });
  }

  const handleReset = () => {
    setDictationAnswers({});
    setQuestionAnswers({});
    setSubmitted(false);
    setLoggedNotice(false);
  };

  const handleSaveToTracker = () => {
    const uniqueTopics = Array.from(new Set(missedTopics));
    onLogWeakness({
      id: createId("wk"),
      date: new Date().toISOString().slice(0, 10),
      batchName: batchName || assessment.branding.batchName || "عام",
      studentName: studentName.trim() || "طالب (اختبار تفاعلي)",
      score: earnedPoints,
      totalScore: totals.totalPoints,
      missedTopics: uniqueTopics.length > 0 ? uniqueTopics : ["لا توجد أخطاء مسجلة"],
      notes: assessment.branding.title || MODE_LABELS[assessment.mode],
    });
    setLoggedNotice(true);
  };

  const percentage =
    totals.totalPoints > 0 ? Math.round((earnedPoints / totals.totalPoints) * 100) : 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Quiz Header */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              الوضع التفاعلي للطالب: {assessment.branding.title || MODE_LABELS[assessment.mode]}
            </h1>
            <p className="text-xs text-slate-500">
              {assessment.unitTopic} · تصحيح فوري تلقائي مع عرض الشرح والتفسير لكل إجابة
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              إعادة المحاولة
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              اسم الطالب
            </label>
            <input
              type="text"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              placeholder="اكتب اسم الطالب..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              المجموعة / الصف
            </label>
            <input
              type="text"
              value={batchName}
              onChange={(e) => setBatchName(e.target.value)}
              placeholder="المجموعة..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Score Result Summary after Submit */}
      {submitted && (
        <section className="rounded-xl border border-teal-200 bg-teal-50/50 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <ClipboardCheck className="h-8 w-8 text-teal-700 shrink-0" />
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  نتيجة التصحيح التلقائي:{" "}
                  <span className="font-mono-num text-teal-800">
                    {earnedPoints} / {totals.totalPoints} ({percentage}%)
                  </span>
                </h2>
                <p className="text-xs text-slate-600">
                  {missedTopics.length === 0
                    ? "أداء ممتاز! جميع الإجابات صحيحة."
                    : `تم رصد ${missedTopics.length} نقاط تحتاج إلى مراجعة وعلاج.`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveToTracker}
              disabled={loggedNotice}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:bg-teal-700"
            >
              <Save className="h-3.5 w-3.5" />
              {loggedNotice
                ? "تم تسجيل النتيجة ونقاط الضعف"
                : "تسجيل النتيجة ونقاط الضعف في المتتبع"}
            </button>
          </div>
        </section>
      )}

      {/* Dictation Interactive Cards */}
      {assessment.dictationItems.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            أولاً: التسميع التفاعلي (
            {assessment.dictationDirection === "en_to_ar"
              ? "اكتب المعنى العربي"
              : "اكتب الكلمة بالإنجليزية"}
            )
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {assessment.dictationItems.map((d, idx) => {
              const correct = submitted && isDictationCorrect(d.id, d.answer);
              const wrong = submitted && !correct;
              return (
                <div
                  key={d.id}
                  className={`rounded-lg border p-3 space-y-2 ${
                    correct
                      ? "border-emerald-300 bg-emerald-50/50"
                      : wrong
                      ? "border-red-300 bg-red-50/50"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span
                      dir={isEnglishDominant(d.prompt) ? "ltr" : "rtl"}
                      className="font-bold text-slate-900"
                    >
                      {idx + 1}. {d.prompt}
                    </span>
                    <span className="text-slate-500 tabular-nums">{d.points} درجة</span>
                  </div>
                  <input
                    type="text"
                    disabled={submitted}
                    dir={assessment.dictationDirection === "ar_to_en" ? "ltr" : "rtl"}
                    value={dictationAnswers[d.id] || ""}
                    onChange={(e) =>
                      setDictationAnswers((prev) => ({ ...prev, [d.id]: e.target.value }))
                    }
                    placeholder="اكتب الإجابة هنا..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-50"
                  />
                  {submitted && (
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      {correct ? (
                        <span className="inline-flex items-center gap-1 text-emerald-800">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          إجابة صحيحة
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-800">
                          <XCircle className="h-3.5 w-3.5" />
                          الإجابة النموذجية: {d.answer}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Interactive Questions */}
      <section className="space-y-4">
        {assessment.questions.map((q, idx) => {
          const hasOptions = Boolean(q.options && q.options.length > 0);
          const english = isEnglishDominant(q.prompt);
          const correct = submitted && isQuestionCorrect(q.id, q.correctAnswer, hasOptions);
          const wrong = submitted && !correct;

          return (
            <div
              key={q.id}
              className={`rounded-xl border p-5 space-y-3 bg-white ${
                correct
                  ? "border-emerald-300"
                  : wrong
                  ? "border-red-300"
                  : "border-slate-200"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  سؤال {idx + 1} · {q.topic}
                </span>
                <span className="tabular-nums font-semibold">{q.points} درجة</span>
              </div>

              <p
                dir={english ? "ltr" : "rtl"}
                className="text-base font-semibold text-slate-900 leading-relaxed"
              >
                {q.prompt}
              </p>

              {hasOptions ? (
                <div
                  dir={english ? "ltr" : "rtl"}
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                >
                  {q.options!.map((opt, oIdx) => {
                    const chosen = questionAnswers[q.id] === opt;
                    const isRightOption = submitted && opt === q.correctAnswer;
                    const isWrongChosen = submitted && chosen && opt !== q.correctAnswer;

                    return (
                      <button
                        key={oIdx}
                        type="button"
                        disabled={submitted}
                        onClick={() =>
                          setQuestionAnswers((prev) => ({ ...prev, [q.id]: opt }))
                        }
                        className={`min-h-[44px] rounded-lg border px-3.5 py-2.5 text-sm font-medium transition-colors flex items-center justify-between gap-2 ${
                          isRightOption
                            ? "border-emerald-600 bg-emerald-50 text-emerald-950"
                            : isWrongChosen
                            ? "border-red-500 bg-red-50 text-red-950"
                            : chosen
                            ? "border-teal-700 bg-teal-50 text-teal-950"
                            : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50"
                        }`}
                      >
                        <span>{opt}</span>
                        {isRightOption && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 shrink-0">
                            <CheckCircle2 className="h-4 w-4" />
                            صحيح
                          </span>
                        )}
                        {isWrongChosen && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700 shrink-0">
                            <XCircle className="h-4 w-4" />
                            اختيارك
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <textarea
                  rows={3}
                  disabled={submitted}
                  dir={english ? "ltr" : "rtl"}
                  value={questionAnswers[q.id] || ""}
                  onChange={(e) =>
                    setQuestionAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                  }
                  placeholder="اكتب إجابتك هنا..."
                  className="w-full rounded-lg border border-slate-300 p-3 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-50"
                />
              )}

              {submitted && (
                <div
                  className={`rounded-lg p-3 text-xs space-y-1 ${
                    correct
                      ? "bg-emerald-50 text-emerald-900"
                      : "bg-amber-50 text-amber-950"
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold">
                    {correct ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                        <span>إجابة صحيحة</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-4 w-4 text-amber-700" />
                        <span>الإجابة النموذجية: {q.correctAnswer}</span>
                      </>
                    )}
                  </div>
                  {q.explanation && (
                    <p className="leading-relaxed text-slate-700">التفسير: {q.explanation}</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {!submitted && (
        <div className="flex justify-center pb-6">
          <button
            type="button"
            onClick={() => setSubmitted(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-8 py-3 text-sm font-bold text-white hover:bg-teal-800"
          >
            <ClipboardCheck className="h-4 w-4" />
            إنهاء الاختبار وعرض النتيجة والتفسير
          </button>
        </div>
      )}
    </div>
  );
};
