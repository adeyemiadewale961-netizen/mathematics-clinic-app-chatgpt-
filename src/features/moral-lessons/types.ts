export type MoralLessonRole = 'parent' | 'teacher' | 'student' | string;

export interface MoralLessonUser {
  id: string;
  name?: string;
  role: MoralLessonRole;
}

export interface MoralLessonSupportingPoint {
  code: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  title: string;
  detail: string;
}

export interface MoralLessonTopic {
  id: number;
  categoryId: string;
  categoryTitle: string;
  title: string;
  supportingPoints: MoralLessonSupportingPoint[];
}

export interface MoralLessonCategory {
  id: string;
  title: string;
  description: string;
  topicNumbers: number[];
}

export interface MoralLessonVideoInfo {
  topicId: number;
  youtubeId?: string | null;
  youtubeUrl?: string | null;
  title?: string;
  durationLabel?: string;
  isConfigured?: boolean;
  notes?: string;
}

export type MoralLessonVideoMap = Record<number, MoralLessonVideoInfo>;

export interface MoralLessonProgressRecord {
  watched: boolean;
  watchedAt: string | null;
  updatedAt: string;
}

export type MoralLessonProgressMap = Record<number, MoralLessonProgressRecord>;

export interface MoralLessonPersistenceAdapter {
  loadProgress: (userId: string) => Promise<MoralLessonProgressMap> | MoralLessonProgressMap;
  saveProgress: (
    userId: string,
    topicId: number,
    record: MoralLessonProgressRecord,
    fullMap: MoralLessonProgressMap
  ) => Promise<void> | void;
}

export interface MoralLessonsProps {
  currentUser: MoralLessonUser | null | undefined;
  userRole?: MoralLessonRole | null;
  videosByTopicId?: MoralLessonVideoMap;
  onSelectVideo?: (topic: MoralLessonTopic, video?: MoralLessonVideoInfo) => void;
  initialProgress?: MoralLessonProgressMap;
  watchedTopicIds?: number[];
  onWatchedChange?: (
    topicId: number,
    watched: boolean,
    nextProgressMap: MoralLessonProgressMap
  ) => void;
  onSaveProgress?: (
    nextProgressMap: MoralLessonProgressMap,
    changedTopicId: number,
    watched: boolean
  ) => Promise<void> | void;
  persistenceAdapter?: MoralLessonPersistenceAdapter;
  storageNamespace?: string;
  title?: string;
  subtitle?: string;
  className?: string;
}
