import { createContext, useContext } from 'react';
import type { MealCameraContext } from './MealCamera';

type OpenAccountCamera = (source: HTMLElement, context?: MealCameraContext) => void;
export const AccountCameraContext = createContext<OpenAccountCamera | null>(null);
export const useAccountCamera = () => useContext(AccountCameraContext);
