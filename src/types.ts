export type AssessmentMode =
  | 'full_exam'
  | 'daily_quiz'
  | 'homework'
  | 'vocab_drill'
  | 'remediation';

export type OutputLanguage = 'ar' | 'en' | 'bilingual';

export type DifficultyLevel = 'easy' | 'medium' | 'hard';

export type QuestionType =
  | 'mcq'
  | 'definitions'
  | 'synonyms_antonyms'
  | 'prepositions'
  | 'error_correction'
  | 'fill_blank'
  | 'true_false'
  | 'translation'
  | 'essay'
  | 'writing_prompt';

export type PrintLayoutPreset =
  | 'a5_compact'
  | 'a4_formal'
  | 'two_column_saver';

export interface VocabItem {
  id: string;
  word: string;
  partOfSpeech: string;
  arabicMeaning: string;
  example?: string;
  difficulty: DifficultyLevel;
  selected: boolean;
}

export interface DictationItem {
  id: string;
  prompt: string;
  answer: string;
  partOfSpeech?: string;
  points: number;
}

export interface QuestionItem {
  id: string;
  type: QuestionType;
  difficulty: DifficultyLevel;
  topic: string;
  prompt: string;
  underlinedPart?: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  points: number;
  isTrap?: boolean;
  translationDirection?: 'ar_to_en' | 'en_to_ar';
  writingLines?: number;
}

export interface TeacherBranding {
  logoDataUrl: string;
  teacherName: string;
  centerName: string;
  phoneNote: string;
  batchName: string;
  title: string;
  date: string;
  duration: string;
  watermarkEnabled: boolean;
  watermarkText: string;
}

export interface GenerationConfig {
  mode: AssessmentMode;
  outputLanguage: OutputLanguage;
  unitTopic: string;
  fromPage: number;
  toPage: number;
  easyCount: number;
  mediumCount: number;
  hardCount: number;
  dictationCount: number;
  dictationDirection: 'ar_to_en' | 'en_to_ar';
  dailyMcqCount: number;
  dailyTranslationCount: number;
  selectedTypes: QuestionType[];
  includeTraps: boolean;
  pointsPerDictation: number;
  pointsPerObjective: number;
  pointsPerEssay: number;
  weakTopicsInput?: string;
  customInstruction?: string;
  fastMode?: boolean;
}

export interface GeneratedAssessment {
  id: string;
  createdAt: string;
  mode: AssessmentMode;
  outputLanguage: OutputLanguage;
  unitTopic: string;
  pageRangeLabel: string;
  dictationDirection: 'ar_to_en' | 'en_to_ar';
  dictationItems: DictationItem[];
  questions: QuestionItem[];
  branding: TeacherBranding;
  layoutPreset: PrintLayoutPreset;
  vocabList: VocabItem[];
}

export interface ExamModelVariant {
  modelLabel: string;
  dictationItems: DictationItem[];
  questions: QuestionItem[];
}

export interface WeaknessRecord {
  id: string;
  date: string;
  batchName: string;
  studentName: string;
  score: number;
  totalScore: number;
  missedTopics: string[];
  notes?: string;
}

export interface PageImagePayload {
  pageNumber?: number;
  mimeType: string;
  data: string; // base64 without data: prefix
}
