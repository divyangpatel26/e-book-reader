export const COLLECTION_COLORS = ["slate", "red", "orange", "amber", "green", "teal", "blue", "indigo", "purple", "pink"] as const;
export const COLLECTION_ICONS = [
  "folder", "book", "bookmark", "code", "cloud", "database", "graduation", "heart", "lightbulb", "star", "clock", "briefcase", "feather", "brain",
] as const;

export type CollectionColor = (typeof COLLECTION_COLORS)[number];
export type CollectionIcon = (typeof COLLECTION_ICONS)[number];

/** Tailwind classes per collection color (kept literal so Tailwind can see them). */
export const COLLECTION_COLOR_CLASSES: Record<CollectionColor, { dot: string; soft: string; text: string }> = {
  slate: { dot: "bg-slate-500", soft: "bg-slate-500/12", text: "text-slate-700 dark:text-slate-300" },
  red: { dot: "bg-red-500", soft: "bg-red-500/12", text: "text-red-700 dark:text-red-300" },
  orange: { dot: "bg-orange-500", soft: "bg-orange-500/12", text: "text-orange-700 dark:text-orange-300" },
  amber: { dot: "bg-amber-500", soft: "bg-amber-500/14", text: "text-amber-800 dark:text-amber-300" },
  green: { dot: "bg-green-600", soft: "bg-green-600/12", text: "text-green-800 dark:text-green-300" },
  teal: { dot: "bg-teal-600", soft: "bg-teal-600/12", text: "text-teal-800 dark:text-teal-300" },
  blue: { dot: "bg-blue-600", soft: "bg-blue-600/12", text: "text-blue-800 dark:text-blue-300" },
  indigo: { dot: "bg-indigo-600", soft: "bg-indigo-600/12", text: "text-indigo-800 dark:text-indigo-300" },
  purple: { dot: "bg-purple-600", soft: "bg-purple-600/12", text: "text-purple-800 dark:text-purple-300" },
  pink: { dot: "bg-pink-600", soft: "bg-pink-600/12", text: "text-pink-800 dark:text-pink-300" },
};
