// hero.ts
import { heroui } from"@heroui/react";
export default heroui(
 {
 themes: {
 light: {
 // ...
 colors: {
 primary:"#f2a62b",
 danger:"#CA0000",
 // ألوان semantic أخرى إذا تحتاج
 },
 },
 dark: {
 // ...
 colors: {
 primary:"#f2a62b",
 danger:"#CA0000",
 },
 },
 // ... custom themes
 },
 }
);