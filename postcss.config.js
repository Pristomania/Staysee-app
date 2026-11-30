import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import scalableTypography from './scripts/scalable-typography.mjs';

export default { plugins: [tailwindcss(), autoprefixer(), scalableTypography()] };
