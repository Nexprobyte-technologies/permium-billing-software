import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { installFormNavigation } from './lib/formNavigation.ts';

installFormNavigation();

createRoot(document.getElementById('root')!).render(<App />);
