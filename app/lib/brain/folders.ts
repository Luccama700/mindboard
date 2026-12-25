// The /brain index's sections, derived from the vault itself (the way the
// graph derives its groups in graph.ts): every top-level folder that holds a
// note gets a section, so a new vault folder shows up on the next read instead
// of being hidden. The order list only ranks the folders we know; the rest
// follow alphabetically. Root notes (minus Home.md, which the page renders on
// its own) come first under "root".

const FOLDER_ORDER = [
  "People",
  "Projects",
  "Areas",
  "Topics",
  "Journal",
  "Archive",
];

export function folderSections<T extends { path: string }>(
  folders: Map<string, T[]>,
): (readonly [string, T[]])[] {
  const rootNotes = (folders.get("") ?? []).filter(
    (note) => note.path !== "Home.md",
  );
  const rank = (folder: string) => {
    const index = FOLDER_ORDER.indexOf(folder);
    return index === -1 ? FOLDER_ORDER.length : index;
  };
  const named = [...folders.keys()]
    .filter((folder) => folder !== "" && (folders.get(folder)?.length ?? 0) > 0)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return [
    ...(rootNotes.length > 0 ? [["root", rootNotes] as const] : []),
    ...named.map((folder) => [folder, folders.get(folder) ?? []] as const),
  ];
}
