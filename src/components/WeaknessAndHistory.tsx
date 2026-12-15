import React, { useMemo, useState } from "react";
import {
  Copy,
  FileCheck2,
  FolderOpen,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { GeneratedAssessment, WeaknessRecord } from "../types";
import {
  MODE_LABELS,
  computeAssessmentTotals,
  createId,
} from "../utils/assessmentUtils";

interface WeaknessAndHistoryProps {
  savedAssessments: GeneratedAssessment[];
  weaknessRecords: WeaknessRecord[];
  onOpenAssessment: (assessment: GeneratedAssessment, targetTab: "studio" | "quiz") => void;
  onDuplicateAssessment: (assessment: GeneratedAssessment) => void;
  onDeleteAssessment: (id: string) => void;
  onAddWeaknessRecord: (record: WeaknessRecord) => void;
  onDeleteWeaknessRecord: (id: string) => void;
  onGenerateRemediationFromTopics: (topicsText: string) => void;
}

export const WeaknessAndHistory: React.FC<WeaknessAndHistoryProps> = ({
  savedAssessments,
  weaknessRecords,
  onOpenAssessment,
  onDuplicateAssessment,
  onDeleteAssessment,
  onAddWeaknessRecord,
  onDeleteWeaknessRecord,
  onGenerateRemediationFromTopics,
}) => {
  const [studentName, setStudentName] = useState("");
  const [batchName, setBatchName] = useState("مجموعة السبت والاثنين");
  const [score, setScore] = useState(14);
  const [totalScore, setTotalScore] = useState(20);
  const [topicsInput, setTopicsInput] = useState("");
  const [batchFilter, setBatchFilter] = useState("all");

  const topicStats = useMemo(() => {
    const counts = new Map<string, number>();
    weaknessRecords.forEach((rec) => {
      rec.missedTopics.forEach((t) => {
        const clean = t.trim();
        if (!clean || clean === "لا توجد أخطاء مسجلة") return;
        counts.set(clean, (counts.get(clean) || 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  }, [weaknessRecords]);

  const avgPercent = useMemo(() => {
    if (weaknessRecords.length === 0) return 0;
    const sum = weaknessRecords.reduce(
      (acc, r) => acc + (r.totalScore > 0 ? (r.score / r.totalScore) * 100 : 0),
      0
    );
    return Math.round(sum / weaknessRecords.length);
  }, [weaknessRecords]);

  const uniqueBatches = useMemo(() => {
    const set = new Set<string>();
    savedAssessments.forEach((a) => {
      if (a.branding.batchName) set.add(a.branding.batchName);
    });
    return Array.from(set);
  }, [savedAssessments]);

  const filteredAssessments = useMemo(() => {
    if (batchFilter === "all") return savedAssessments;
    return savedAssessments.filter((a) => a.branding.batchName === batchFilter);
  }, [savedAssessments, batchFilter]);

  // Group saved assessments by batch & date
  const groupedAssessments = useMemo(() => {
    const groups = new Map<string, GeneratedAssessment[]>();
    filteredAssessments.forEach((a) => {
      const key = `${a.branding.batchName || "بدون مجموعة"} — ${a.branding.date || a.createdAt.slice(0, 10)}`;
      const list = groups.get(key) || [];
      list.push(a);
      groups.set(key, list);
    });
    return Array.from(groups.entries());
  }, [filteredAssessments]);

  const handleLogSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentName.trim()) return;
    const missedTopics = topicsInput
      .split(/[،,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    onAddWeaknessRecord({
      id: createId("wk"),
      date: new Date().toISOString().slice(0, 10),
      batchName: batchName.trim() || "عام",
      studentName: studentName.trim(),
      score: Number(score) || 0,
      totalScore: Math.max(1, Number(totalScore) || 20),
      missedTopics: missedTopics.length > 0 ? missedTopics : ["مراجعة عامة"],
    });
    setStudentName("");
    setTopicsInput("");
  };

  const handleOneClickRemediation = () => {
    const topTopics = topicStats.slice(0, 5).map(([topic]) => topic);
    onGenerateRemediationFromTopics(
      topTopics.length > 0
        ? topTopics.join("، ")
        : "الأخطاء الشائعة في القواعد والمفردات"
    );
  };

  return (
    <div className="mx-auto max-w-[1320px] space-y-8">
      {/* Weakness Tracking & Remediation Section */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              متتبع نقاط الضعف والورقة العلاجية
            </h1>
            <p className="text-xs text-slate-500">
              سجّل درجات الطلاب والموضوعات التي أخطأوا فيها لتوليد ورقة علاجية موجهة بضغطة واحدة.
            </p>
          </div>
          <button
            type="button"
            onClick={handleOneClickRemediation}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-800 whitespace-nowrap"
          >
            <Sparkles className="h-4 w-4" />
            توليد ورقة علاجية لأبرز نقاط الضعف
          </button>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-xs text-slate-500">إجمالي التقييمات المسجلة</div>
            <div className="mt-1 font-mono-num text-2xl font-bold text-slate-900">
              {weaknessRecords.length}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-xs text-slate-500">متوسط نسبة التحصيل</div>
            <div className="mt-1 font-mono-num text-2xl font-bold text-teal-800">
              {avgPercent}%
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-xs text-slate-500">أكثر موضوع يحتاج علاجاً</div>
            <div className="mt-1 truncate text-sm font-bold text-slate-900">
              {topicStats[0]?.[0] || "لا توجد بيانات بعد"}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Manual Log Form */}
          <form
            onSubmit={handleLogSubmit}
            className="space-y-3 rounded-lg border border-slate-200 p-4 lg:col-span-5"
          >
            <h2 className="font-display text-sm font-bold text-slate-900">
              تسجيل درجة طالب أو مجموعة
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  اسم الطالب / المجموعة
                </label>
                <input
                  type="text"
                  required
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="مثال: أحمد محمود"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  المجموعة
                </label>
                <input
                  type="text"
                  value={batchName}
                  onChange={(e) => setBatchName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  الدرجة المحققة
                </label>
                <input
                  type="number"
                  min={0}
                  value={score}
                  onChange={(e) => setScore(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  الدرجة الكلية
                </label>
                <input
                  type="number"
                  min={1}
                  value={totalScore}
                  onChange={(e) => setTotalScore(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                الموضوعات أو الأسئلة التي أخطأ فيها (افصل بفاصلة)
              </label>
              <input
                type="text"
                value={topicsInput}
                onChange={(e) => setTopicsInput(e.target.value)}
                placeholder="مثال: حروف الجر، المضارع التام، ترجمة المصطلحات"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              إضافة للسجل
            </button>
          </form>

          {/* Top Weak Areas & Records Table */}
          <div className="space-y-4 lg:col-span-7">
            {topicStats.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3.5 space-y-2">
                <h3 className="text-xs font-bold text-amber-950">
                  أكثر نقاط الضعف تكراراً بين الطلاب
                </h3>
                <div className="divide-y divide-amber-200/70 text-xs">
                  {topicStats.map(([topic, count]) => (
                    <div key={topic} className="flex items-center justify-between py-1.5">
                      <span className="font-medium text-slate-800">{topic}</span>
                      <span className="font-mono-num font-bold text-amber-900">
                        {count} مرات
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {weaknessRecords.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                لا توجد سجلات درجات بعد. يمكنك التسجيل يدوياً من النموذج الجانبي أو تلقائياً بعد تصحيح الاختبار التفاعلي.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
                <table className="w-full text-right text-xs">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="p-2.5">الطالب</th>
                      <th className="p-2.5">المجموعة</th>
                      <th className="p-2.5">الدرجة</th>
                      <th className="p-2.5">نقاط الضعف</th>
                      <th className="p-2.5 w-10">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {weaknessRecords.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="p-2.5 font-semibold text-slate-900">
                          {r.studentName}
                        </td>
                        <td className="p-2.5 text-slate-600">{r.batchName}</td>
                        <td className="p-2.5 font-mono-num font-bold text-slate-900">
                          {r.score}/{r.totalScore}
                        </td>
                        <td className="p-2.5 text-slate-600">
                          {r.missedTopics.join(" · ")}
                        </td>
                        <td className="p-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => onDeleteWeaknessRecord(r.id)}
                            className="text-slate-400 hover:text-red-600"
                            aria-label="حذف السجل"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Saved History Grouped by Batch / Date */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              أرشيف الاختبارات والكويزات المحفوظة محلياً
            </h2>
            <p className="text-xs text-slate-500">
              مرتبة حسب المجموعة والتاريخ لسهولة إعادة الفتح أو التكرار أو الطباعة في أي وقت.
            </p>
          </div>
          {uniqueBatches.length > 0 && (
            <select
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-teal-600 focus:outline-none"
            >
              <option value="all">جميع المجموعات ({savedAssessments.length})</option>
              {uniqueBatches.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          )}
        </div>

        {groupedAssessments.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500">
            لا توجد أوراق عمل محفوظة في الأرشيف بعد. عند توليد ورقة يمكنك حفظها من استوديو الطباعة وستظهر هنا فوراً.
          </div>
        ) : (
          <div className="space-y-5">
            {groupedAssessments.map(([groupLabel, items]) => (
              <div key={groupLabel} className="space-y-2.5">
                <h3 className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <FolderOpen className="h-4 w-4 text-teal-700" />
                  <span>{groupLabel}</span>
                </h3>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {items.map((item) => {
                    const totals = computeAssessmentTotals(item);
                    return (
                      <div
                        key={item.id}
                        className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 p-4 hover:border-slate-300"
                      >
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="font-display text-sm font-bold text-slate-900">
                              {item.branding.title || MODE_LABELS[item.mode]}
                            </h4>
                            <span className="text-xs font-bold text-teal-800 tabular-nums shrink-0">
                              {totals.totalPoints} درجة
                            </span>
                          </div>
                          <div className="text-xs text-slate-500">
                            {MODE_LABELS[item.mode]} · {item.unitTopic || "درس عام"} ·{" "}
                            <span className="tabular-nums">
                              {totals.questionCount} سؤال
                              {totals.dictationCount > 0
                                ? ` + ${totals.dictationCount} تسميع`
                                : ""}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
                          <button
                            type="button"
                            onClick={() => onOpenAssessment(item, "studio")}
                            className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                          >
                            <FileCheck2 className="h-3.5 w-3.5" />
                            فتح للطباعة والتعديل
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenAssessment(item, "quiz")}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Play className="h-3.5 w-3.5" />
                            تفاعلي
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateAssessment(item)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            تكرار
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteAssessment(item.id)}
                            className="mr-auto inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            حذف
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
