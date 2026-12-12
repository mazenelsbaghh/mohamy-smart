import { createContext } from 'react';

export type DraftExitGuard = (leave: () => void) => void;

export type WorkflowDraftExit = {
  register: (guard: DraftExitGuard) => () => void;
  request: DraftExitGuard;
};

export const WorkflowDraftExitContext = createContext<WorkflowDraftExit | undefined>(undefined);
