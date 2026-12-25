import { createContext, useContext } from 'react';

export type OfficeAccess = {
  canWrite: boolean;
  officeUntil?: string;
  aiUntil?: string;
  required: boolean;
  included: boolean;
};

export const OfficeAccessContext = createContext<{
  canWrite: boolean;
  membership?: OfficeAccess;
  failed: boolean;
  retry: () => void;
}>({canWrite: false, failed: false, retry: () => undefined});

export const useOfficeAccess = () => useContext(OfficeAccessContext);
