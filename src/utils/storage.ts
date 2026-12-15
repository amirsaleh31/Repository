import type { GeneratedAssessment, TeacherBranding, WeaknessRecord } from "../types";

const BRANDING_KEY = "smart_teacher_branding_v1";
const SAVED_EXAMS_KEY = "smart_teacher_saved_assessments_v1";
const WEAKNESS_LOGS_KEY = "smart_teacher_weakness_logs_v1";

export function getDefaultBranding(): TeacherBranding {
  const today = new Date().toISOString().slice(0, 10);
  return {
    logoDataUrl: "",
    teacherName: "مستر محمود بكري",
    centerName: "سنتر التفوق التعليمي",
    phoneNote: "01000000000 · للتواصل والاستفسار",
    batchName: "مجموعة السبت والاثنين - الساعة 4",
    title: "كويز الحصة الأسبوعي",
    date: today,
    duration: "20 دقيقة",
    watermarkEnabled: false,
    watermarkText: "مستر محمود بكري",
  };
}

export function loadSavedBranding(): TeacherBranding {
  const defaults = getDefaultBranding();
  try {
    const raw = localStorage.getItem(BRANDING_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<TeacherBranding>;
    const merged: TeacherBranding = { ...defaults, ...parsed };
    if (!merged.teacherName || merged.teacherName === "أ. محمد عبد الرحمن") {
      merged.teacherName = "مستر محمود بكري";
    }
    if (!merged.watermarkText || merged.watermarkText === "أ. محمد عبد الرحمن") {
      merged.watermarkText = "مستر محمود بكري";
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function saveBranding(branding: TeacherBranding): void {
  try {
    localStorage.setItem(BRANDING_KEY, JSON.stringify(branding));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function loadSavedAssessments(): GeneratedAssessment[] {
  try {
    const raw = localStorage.getItem(SAVED_EXAMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveAssessmentToHistory(assessment: GeneratedAssessment): GeneratedAssessment[] {
  const existing = loadSavedAssessments();
  const idx = existing.findIndex((item) => item.id === assessment.id);
  const updated =
    idx >= 0
      ? existing.map((item) => (item.id === assessment.id ? assessment : item))
      : [assessment, ...existing];
  const capped = updated.slice(0, 40);
  try {
    localStorage.setItem(SAVED_EXAMS_KEY, JSON.stringify(capped));
  } catch {
    // Ignore storage quota issues
  }
  return capped;
}

export function deleteSavedAssessment(id: string): GeneratedAssessment[] {
  const updated = loadSavedAssessments().filter((item) => item.id !== id);
  try {
    localStorage.setItem(SAVED_EXAMS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore
  }
  return updated;
}

export function loadWeaknessRecords(): WeaknessRecord[] {
  try {
    const raw = localStorage.getItem(WEAKNESS_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveWeaknessRecord(record: WeaknessRecord): WeaknessRecord[] {
  const updated = [record, ...loadWeaknessRecords()].slice(0, 100);
  try {
    localStorage.setItem(WEAKNESS_LOGS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore
  }
  return updated;
}

export function deleteWeaknessRecord(id: string): WeaknessRecord[] {
  const updated = loadWeaknessRecords().filter((r) => r.id !== id);
  try {
    localStorage.setItem(WEAKNESS_LOGS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore
  }
  return updated;
}

export const SAMPLE_LESSON_TEXT = `Unit 3: Sustainable Innovation & Modern Careers
Key Reading Passage:
In recent decades, renewable energy engineers have transformed how cities generate electricity. Instead of relying solely on fossil fuels, modern grids integrate solar panels, wind turbines, and smart battery storage. To cope with rising demand, young technicians must acquire practical skills in data analysis, maintenance, and teamwork.
A major challenge is balancing initial installation costs with long-term environmental benefits. While critics point out that solar infrastructure requires significant investment, economists emphasize that operational expenses drop dramatically over time. Moreover, governments encourage green startups by offering tax incentives and research grants.

Key Language Notes & Collocations:
- rely on (يعتمد على) / cope with (يتعامل مع / يواكب) / point out (يشير إلى)
- make a significant impact (يحدث تأثيراً كبيراً) / take responsibility for (يتحمل مسؤولية)
- sustainable (مستدام) - synonym: eco-friendly / antonym: unsustainable, harmful
- incentive (حافز) - noun: something that encourages a person to do something
- Grammar focus: Present Perfect vs Past Simple (e.g., "Engineers have developed new batteries since 2020" vs "They installed the first station in 2018").
- Common trap: confusing "since" (followed by a point in time) with "for" (followed by a duration), and confusing "economic" (اقتصادي متعلق بالاقتصاد) with "economical" (موفر / غير مكلف).`;
