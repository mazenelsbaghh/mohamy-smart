import { createContext, useContext } from 'react';

export const sidebarMobileQuery = '(max-width: 1023px)';
export const sidebarId = 'office-sidebar';

type SidebarContextValue = {
    isOpen: boolean;
    setIsOpen: (open: boolean) => void;
    toggle: () => void;
};

export const SidebarContext = createContext<SidebarContextValue>({
    isOpen: false,
    setIsOpen: () => {},
    toggle: () => {},
});

export const useSidebar = () => useContext(SidebarContext);
