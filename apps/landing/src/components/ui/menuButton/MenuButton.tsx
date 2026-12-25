import './MenuButton.css';

type TMenuButton = {
    openNav: boolean;
    setOpenNav: React.Dispatch<React.SetStateAction<boolean>>;
}

const MenuButton = ({ openNav, setOpenNav }: TMenuButton) => {
    const toggleMenuButton = () => {
        setOpenNav((state) => !state);
    };
    return (
        <button
            className='menu-button'
            onClick={toggleMenuButton}
            aria-label={openNav ? 'إغلاق القائمة' : 'فتح القائمة'}
            aria-expanded={openNav}
        >
            <svg aria-hidden="true" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d={openNav ? 'M5 5L19 19M19 5L5 19' : 'M3 5H21M3 12H21M3 19H21'} />
            </svg>
        </button>
    );
};

export default MenuButton;