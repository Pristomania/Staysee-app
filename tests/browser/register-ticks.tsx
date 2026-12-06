// The real application, opened on the registration form: the ticks are looked at and tapped like a finger would.
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import App from '../../src/App';

createRoot(document.getElementById('root')!).render(<App />);
