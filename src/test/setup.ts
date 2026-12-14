import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// The default 1s is too short for lazily loaded components when the whole
// suite runs in parallel.
configure({ asyncUtilTimeout: 5000 });
