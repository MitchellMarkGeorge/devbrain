// The projects area: what other areas and the IPC layer import.
export {
  getProject,
  getProjectsByIds,
  getProjectStats,
  listProjects,
  type ProjectRead,
  projectToMarkdown,
} from './queries';
export {
  createProject,
  deleteProject,
  type ProjectWrite,
  updateProject,
  updateProjectStatus,
} from './commands';
export { withProjectListDetails } from './details';
export type { ProjectChange } from './types';
