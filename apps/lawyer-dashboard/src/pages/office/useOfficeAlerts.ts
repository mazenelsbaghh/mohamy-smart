import { createContext, useContext } from 'react';

export type Alerts = { count?: number | null; tomorrow: number; soon: number; next?: string };
export const OfficeAlertContext = createContext<Alerts | undefined>(undefined);
export const useOfficeAlerts = () => useContext(OfficeAlertContext);
