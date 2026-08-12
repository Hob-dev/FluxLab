import type { FluxLabProjectFile } from "./project-file.ts";

export type ProjectLibraryStatus = {
  connected: boolean;
  authenticated: boolean;
  github_login: string | null;
  repository: string | null;
  repository_url: string | null;
  branch: string | null;
  ahead: number;
  behind: number;
  auth_checked?: boolean;
  error?: string;
};

export type ProjectVersion = {
  commit: string;
  created_at: string;
  message: string;
};

export type LibraryProject = {
  project_id: string;
  name: string;
  saved_at: string | null;
};

export type ProjectCheckpointResult = {
  created: boolean;
  commit: string | null;
  saved_at: string | null;
  pushed: boolean;
  warning: string | null;
};

const responseJson = async <T>(response: Response): Promise<T> => {
  const payload = await response.json().catch(() => null) as { detail?: string } | null;
  if (!response.ok) throw new Error(payload?.detail || `Project library request failed (${response.status}).`);
  return payload as T;
};

export const getProjectLibraryStatus = async (api: string, detail: "local" | "full" = "full") => responseJson<ProjectLibraryStatus>(
  await fetch(`${api}/api/project-library/status?mode=${detail}`),
);

export const connectProjectLibrary = async (
  api: string,
  repository: string,
  createIfMissing: boolean,
) => responseJson<ProjectLibraryStatus>(await fetch(`${api}/api/project-library/connect`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ repository, create_if_missing: createIfMissing }),
}));

export const disconnectProjectLibrary = async (api: string) => responseJson<ProjectLibraryStatus>(
  await fetch(`${api}/api/project-library/disconnect`, { method: "POST" }),
);

export const checkpointProject = async (
  api: string,
  projectId: string,
  projectName: string,
  project: FluxLabProjectFile,
) => responseJson<ProjectCheckpointResult>(await fetch(`${api}/api/project-library/checkpoint`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    project_id: projectId,
    project_name: projectName,
    project,
    push: true,
  }),
}));

export const getProjectHistory = async (api: string, projectId: string) => {
  const result = await responseJson<{ versions: ProjectVersion[] }>(
    await fetch(`${api}/api/project-library/history/${encodeURIComponent(projectId)}`),
  );
  return result.versions;
};

export const getLibraryProjects = async (api: string) => {
  const result = await responseJson<{ projects: LibraryProject[] }>(
    await fetch(`${api}/api/project-library/projects`),
  );
  return result.projects;
};

export const openLibraryProject = async (api: string, projectId: string) => {
  const result = await responseJson<{ project: unknown }>(
    await fetch(`${api}/api/project-library/projects/${encodeURIComponent(projectId)}`),
  );
  return result.project;
};

export const restoreProjectVersion = async (api: string, projectId: string, commit: string) => {
  const result = await responseJson<{ project: unknown }>(await fetch(`${api}/api/project-library/restore`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ project_id: projectId, commit }),
  }));
  return result.project;
};

export const pushProjectLibrary = async (api: string) => responseJson<ProjectLibraryStatus>(
  await fetch(`${api}/api/project-library/push`, { method: "POST" }),
);

export const syncProjectLibrary = async (api: string) => responseJson<ProjectLibraryStatus>(
  await fetch(`${api}/api/project-library/sync`, { method: "POST" }),
);
