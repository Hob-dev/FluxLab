import type { ProjectVersion } from "./github-project-library.ts";

export type ProjectVersionRow = {
  version: ProjectVersion;
  isLatest: boolean;
  isLoaded: boolean;
  canRestore: boolean;
  restoreLabel: "Restore" | "Restore latest";
};

export const buildProjectVersionRows = (
  versions: ProjectVersion[],
  loadedCommit: string | null,
): ProjectVersionRow[] => versions.map((version, index) => ({
  version,
  isLatest: index === 0,
  isLoaded: version.commit === loadedCommit,
  canRestore: version.commit !== loadedCommit,
  restoreLabel: index === 0 ? "Restore latest" : "Restore",
}));
